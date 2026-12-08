import React from 'react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import pt from '../src/messages/pt.json';
import en from '../src/messages/en.json';

// next-intl é ESM e não carrega no Jest: as mensagens são as reais (pt.json), com {variáveis}.
jest.mock('next-intl', () => ({
  useTranslations: (ns: string) => (chave: string, vars: Record<string, unknown> = {}) =>
    String(`${ns}.${chave}`.split('.').reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], pt) ?? `${ns}.${chave}`)
      .replace(/\{(\w+)\}/g, (_m, k: string) => String(vars[k] ?? '')),
}));
jest.mock('@/lib/api', () => ({ __esModule: true, default: { get: jest.fn() } }));
const desligados = new Set<string>();
jest.mock('@/lib/hooks/use-modulos', () => ({ useModulosDesligados: () => desligados }));

import api from '@/lib/api';
import PendentesPage from '../src/app/(dashboard)/pendentes/page';

const get = api.get as jest.Mock;
const item = (extra: object) => ({ id: '1', tipo: 'tarefa', titulo: 'Colher sangue', detalhe: 'Ana', prioridade: 'media', prazo: null, atrasado: false, href: '/tarefas', ...extra });
const VAZIO = 'Não tem nada pendente';

function mostrar(r: object) {
  get.mockResolvedValue({ data: { itens: [], indisponiveis: [], haMais: [], ...r } });
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><PendentesPage /></QueryClientProvider>);
}

describe('Os meus pendentes', () => {
  beforeEach(() => { get.mockReset(); desligados.clear(); });

  it('separa o que está em atraso ou é urgente, e cada linha abre o sítio onde se resolve', async () => {
    mostrar({ itens: [
      item({ id: 'a', titulo: 'Atrasada', atrasado: true }), item({ id: 'u', titulo: 'Urgente já', prioridade: 'urgente' }),
      item({ id: 'p', tipo: 'pedidoInterno', titulo: 'Levar maca', href: '/pedidos-internos' }),
    ] });
    const primeiro = await screen.findByRole('region', { name: 'Em atraso ou urgente' });
    expect(within(primeiro).getAllByRole('link')).toHaveLength(2);
    const link = within(screen.getByRole('region', { name: 'Por fazer' })).getByRole('link');
    expect(link.getAttribute('href')).toBe('/pedidos-internos');
    expect(link.textContent).toContain('Levar maca');
  });

  it('filtra por tipo', async () => {
    mostrar({ itens: [item({}), item({ id: '2', tipo: 'pedidoInterno', titulo: 'Levar maca' })] });
    fireEvent.click(await screen.findByRole('button', { name: 'Pedidos internos (1)' }));
    expect(screen.queryByText('Colher sangue')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Todos (2)' }));
    expect(screen.getByText('Colher sangue')).toBeTruthy();
  });

  it('só diz que não há nada quando verificou tudo', async () => {
    mostrar({});
    expect(await screen.findByText(VAZIO)).toBeTruthy();
  });

  it('se faltar uma fonte, diz qual e não afirma que não há nada', async () => {
    mostrar({ indisponiveis: ['interconsulta'] });
    expect((await screen.findByRole('alert')).textContent).toContain('Interconsultas');
    expect(screen.queryByText(VAZIO)).toBeNull();
  });

  it('se o pedido falhar, mostra o erro', async () => {
    get.mockRejectedValue(new Error('rede'));
    render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><PendentesPage /></QueryClientProvider>);
    expect((await screen.findByRole('alert')).textContent).toContain('Não foi possível');
    expect(screen.queryByText(VAZIO)).toBeNull();
  });

  it('não mostra pendentes de um módulo desligado', async () => {
    desligados.add('ti');
    mostrar({ itens: [item({}), item({ id: '2', tipo: 'incidenteTI', titulo: 'Impressora', href: '/incidentes-ti' })] });
    expect(await screen.findByText('Colher sangue')).toBeTruthy();
    expect(screen.queryByText('Impressora')).toBeNull();
  });

  it('todos os tipos da API têm nome em português e em inglês', () => {
    const src = readFileSync(join(__dirname, '../../api/src/app/pendencias/meus-pendentes.service.ts'), 'utf8');
    const tipos = [...src.matchAll(/\{ tipo: '(\w+)', rota:/g)].map((m) => m[1]).sort();
    expect(tipos.length).toBeGreaterThan(20);
    expect(Object.keys(pt.pending.type).sort()).toEqual(tipos);
    expect(Object.keys(en.pending.type).sort()).toEqual(tipos);
  });
});
