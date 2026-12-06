import React from 'react';
import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import pt from '../src/messages/pt.json';

// next-intl é ESM e não carrega no Jest: as mensagens são as reais (pt.json). Só o essencial do ICU.
function formatar(msg: string, vars: Record<string, unknown>): string {
  return msg
    .replace(/\{(\w+), (plural|select), ((?:[^{}]|\{(?:[^{}]|\{[^{}]*\})*\})*)\}/g, (_m, k: string, tipo: string, casos: string) => {
      const v = vars[k];
      const opcoes = Object.fromEntries([...casos.matchAll(/(=?\w+) \{((?:[^{}]|\{[^{}]*\})*)\}/g)].map((c) => [c[1], c[2]]));
      const escolhido = tipo === 'plural' ? (opcoes[`=${v}`] ?? (v === 1 ? opcoes.one : undefined) ?? opcoes.other) : (opcoes[String(v)] ?? opcoes.other);
      return formatar(String(escolhido ?? '').replace(/#/g, String(v)), vars);
    })
    .replace(/\{(\w+)\}/g, (_m, k: string) => String(vars[k] ?? ''));
}
jest.mock('next-intl', () => ({
  useTranslations: (ns: string) => (chave: string, vars: Record<string, unknown> = {}) => {
    const msg = `${ns}.${chave}`.split('.').reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], pt);
    return typeof msg === 'string' ? formatar(msg, vars) : `${ns}.${chave}`;
  },
}));
jest.mock('@/lib/api', () => ({ __esModule: true, default: { get: jest.fn() } }));
jest.mock('next/link', () => ({ __esModule: true, default: ({ href, children, ...r }: any) => <a href={href} {...r}>{children}</a> }));

import api from '@/lib/api';
import { AgoraNoTurno, sinaisDeAtencao } from '../src/components/dashboard/agora';

const get = (api as unknown as { get: jest.Mock }).get;
const hora = (deltaMin: number) => new Date(Date.now() + deltaMin * 60_000).toISOString();
const linha = (nome: string, extra: Record<string, unknown> = {}) => ({
  doente: { id: nome, nome, cama: { numero: '3', quarto: 'A' } },
  medicacao: { devidas: 0, emAtraso: 0 }, observacoesEmAtraso: [], news2: null, tarefas: { pendentes: 0, urgentes: 0 }, ...extra,
});

function abrir(role: string, respostas: Record<string, unknown>) {
  get.mockImplementation((url: string) => {
    const chave = Object.keys(respostas).find((k) => url.startsWith(k));
    return chave ? Promise.resolve({ data: respostas[chave] }) : Promise.reject(new Error(`sem mock: ${url}`));
  });
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><AgoraNoTurno utilizador={{ role }} /></QueryClientProvider>);
}

describe('sinaisDeAtencao()', () => {
  it('NEWS2 ≥ 5 (ou ≥ 3 a subir), tomas e observações em atraso e tarefas urgentes', () => {
    expect(sinaisDeAtencao(linha('a') as any)).toEqual([]);
    expect(sinaisDeAtencao(linha('a', { news2: { valor: 3, tendencia: 'igual' } }) as any)).toEqual([]);
    expect(sinaisDeAtencao(linha('a', { news2: { valor: 3, tendencia: 'sobe' } }) as any).map((s) => s.chave)).toEqual(['news2']);
    expect(sinaisDeAtencao(linha('a', { news2: { valor: 7, tendencia: null }, medicacao: { devidas: 1, emAtraso: 2 }, observacoesEmAtraso: [{}], tarefas: { pendentes: 1, urgentes: 1 } }) as any))
      .toEqual([{ chave: 'news2', n: 7, grave: true }, { chave: 'medLate', n: 2, grave: true }, { chave: 'obsLate', n: 1, grave: false }, { chave: 'urgentTasks', n: 1, grave: true }]);
  });
});

describe('dashboard — bloco "Agora"', () => {
  beforeEach(() => get.mockReset());

  it('enfermeiro em turno: o turno com o chefe, só os doentes com alertas e os pendentes', async () => {
    abrir('enfermeiro', {
      '/dashboard/o-meu-turno': {
        agora: { tipo: 'tarde', dia: '2026-12-10', servico: 'internamento', inicio: hora(-60), fim: hora(130), emPassagem: false,
          chefe: { id: 'r', nome: 'Rui Costa', role: 'enfermeiro' }, equipa: [{ id: 'r', nome: 'Rui Costa', role: 'enfermeiro' }, { id: 'eu', nome: 'Ana Silva', role: 'enfermeiro' }] },
        proximo: null,
      },
      '/resumo/meu-turno': { doentes: [linha('Maria'), linha('João', { medicacao: { devidas: 0, emAtraso: 2 } })] },
      '/pendentes/meus': { itens: [{ id: '1', tipo: 'tarefa', titulo: 'Pensar ferida', detalhe: 'João', prioridade: 'urgente', atrasado: false, href: '/tarefas' }], indisponiveis: [] },
    });
    expect(await screen.findByText('Tarde · 16h–24h')).toBeTruthy();
    expect(screen.getByText('internamento')).toBeTruthy();
    expect(screen.getByText('Rui Costa')).toBeTruthy();
    expect(screen.getByText(/Termina às .* \(falta 2 h 1\d min\)/)).toBeTruthy();
    expect(await screen.findByText('Os meus doentes (2)')).toBeTruthy();
    expect(screen.getByText('João')).toBeTruthy();
    expect(screen.getByText('2 tomas em atraso')).toBeTruthy();
    expect(screen.queryByText('Maria')).toBeNull();
    expect(await screen.findByText('Pensar ferida')).toBeTruthy();
    expect(screen.getByText('1 urgente')).toBeTruthy();
  });

  it('de folga: diz que não está de turno e qual é o próximo', async () => {
    abrir('enfermeiro', {
      '/dashboard/o-meu-turno': { agora: null, proximo: { tipo: 'noite', dia: '2026-12-11', servico: '', inicio: '2026-12-12T00:00:00.000Z', fim: '2026-12-12T08:00:00.000Z' } },
      '/resumo/meu-turno': { doentes: [] },
      '/pendentes/meus': { itens: [], indisponiveis: [] },
    });
    expect(await screen.findByText('Não está de turno agora.')).toBeTruthy();
    expect(screen.getByText(/Próximo turno: Noite · 00h–08h, .*Escala geral/)).toBeTruthy();
    expect(await screen.findByText('Sem doentes atribuídos neste turno')).toBeTruthy();
    expect(screen.getByText('Nada pendente. Bom trabalho!')).toBeTruthy();
  });

  it('TI sem escala: sem cartão do turno nem de doentes, só os pendentes', async () => {
    abrir('ti', { '/dashboard/o-meu-turno': { agora: null, proximo: null }, '/pendentes/meus': { itens: [], indisponiveis: [] } });
    expect(await screen.findByText('Nada pendente. Bom trabalho!')).toBeTruthy();
    expect(screen.queryByText('O meu turno')).toBeNull();
    expect(get.mock.calls.map(([u]) => u)).not.toContain('/resumo/meu-turno');
  });

  it('uma falha não passa por "está tudo bem"', async () => {
    abrir('enfermeiro', { '/dashboard/o-meu-turno': { agora: null, proximo: null } });
    expect((await screen.findAllByText('Não foi possível carregar. Tente atualizar a página.')).length).toBe(2);
    expect(screen.queryByText('Nada pendente. Bom trabalho!')).toBeNull();
  });
});
