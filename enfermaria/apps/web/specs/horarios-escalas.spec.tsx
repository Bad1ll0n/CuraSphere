import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { escalaEscolhida, turnosDoProfissional } from '@org/shared';
import pt from '../src/messages/pt.json';

// next-intl é ESM e não carrega no Jest: as mensagens são as reais (pt.json), com {variáveis}.
jest.mock('next-intl', () => ({
  useTranslations: (ns: string) => (chave: string, vars: Record<string, unknown> = {}) =>
    String(`${ns}.${chave}`.split('.').reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], pt) ?? `${ns}.${chave}`)
      .replace(/\{(\w+)\}/g, (_m, k: string) => String(vars[k] ?? '')),
}));
jest.mock('@/lib/api', () => ({ __esModule: true, default: { get: jest.fn(), post: jest.fn(), patch: jest.fn(), delete: jest.fn() } }));
const sessao: { utilizador: Record<string, string> } = { utilizador: {} };
jest.mock('@/lib/auth-context', () => ({ useAuth: () => sessao }));
jest.mock('../src/app/(dashboard)/(gestao)/horarios/dotacao-panel', () => ({
  DotacaoPanel: ({ onGerada }: { onGerada: (s: string) => void }) => <button onClick={() => onGerada('cirurgia')}>gerar cirurgia</button>,
}));

import api from '@/lib/api';
import HorariosPagina from '../src/app/(dashboard)/(gestao)/horarios/page';

const http = api as unknown as Record<'get' | 'post', jest.Mock>;
const pessoa = (id: string, nome = id) => ({ utilizadorId: id, utilizador: { id, nome, role: 'enfermeiro', servico: 'internamento' } });
const hoje = new Date();
const dia = new Date(Date.UTC(hoje.getFullYear(), hoje.getMonth(), 10)).toISOString();
const turno = (id: string, tipo: string, ...ids: string[]) => ({ id, tipo, data: dia, profissionais: ids.map((i) => pessoa(i)) });
const escala = (servico: string, ...turnos: ReturnType<typeof turno>[]) => ({ id: `e-${servico || 'geral'}`, servico, mes: hoje.getMonth() + 1, ano: hoje.getFullYear(), turnos });

describe('escalaEscolhida()', () => {
  const geral = escala(''), int = escala('internamento');
  it('sem escolha: a geral ou, se não existir, a primeira', () => {
    expect(escalaEscolhida([int, geral], null)).toBe(geral);
    expect(escalaEscolhida([int], null)).toBe(int);
    expect(escalaEscolhida([], null)).toBeNull();
  });
  it('respeita a escolha; um serviço sem escala neste mês volta à de omissão', () => {
    expect(escalaEscolhida([geral, int], 'internamento')).toBe(int);
    expect(escalaEscolhida([geral, int], 'cirurgia')).toBe(geral);
  });
  it('escolher a geral quando não existe devolve null (para a criar)', () => {
    expect(escalaEscolhida([int], '')).toBeNull();
  });
});

describe('turnosDoProfissional()', () => {
  it('junta a geral e as escalas em que tem turnos, com os seus primeiro', () => {
    const r = turnosDoProfissional([
      escala('', turno('colega', 'manha', 'outro')),
      escala('internamento', turno('meu', 'manha', 'eu'), turno('mesmo-servico', 'tarde', 'outro')),
      escala('cirurgia', turno('alheio', 'noite', 'outro')),
    ], 'eu');
    expect(r.map((t) => t.id)).toEqual(['meu', 'colega', 'mesmo-servico']);
  });
});

describe('ecrã Horários', () => {
  const abrir = (subRole: string, escalas: unknown[] | Error) => {
    sessao.utilizador = { id: 'eu', role: 'enfermeiro', subRole, servico: 'internamento' };
    http.get.mockImplementation((url: string) => {
      if (url.startsWith('/horarios/escalas')) return escalas instanceof Error ? Promise.reject(escalas) : Promise.resolve({ data: escalas });
      return Promise.resolve({ data: [] });
    });
    http.post.mockResolvedValue({ data: {} });
    return render(<HorariosPagina />);
  };
  const seletor = () => screen.findByRole('combobox', { name: 'Escala a mostrar' }) as Promise<HTMLSelectElement>;
  beforeEach(() => { http.get.mockReset(); http.post.mockReset(); });

  it('o enfermeiro vê os seus turnos quando só há uma escala de serviço (antes, o calendário ficava vazio)', async () => {
    abrir('generalista', [escala('internamento', turno('t1', 'tarde', 'eu', 'ana'))]);
    expect(await screen.findByText('Tarde · 2')).toBeTruthy();
    expect(screen.queryByRole('combobox', { name: 'Escala a mostrar' })).toBeNull();
  });

  it('com um turno do mesmo tipo em duas escalas, aparece o do próprio', async () => {
    abrir('generalista', [escala('', turno('colega', 'manha', 'ana')), escala('internamento', turno('meu', 'manha', 'eu', 'rui', 'zé'))]);
    expect(await screen.findByText('Manhã · 3')).toBeTruthy();
    expect(screen.queryByText('Manhã · 1')).toBeNull();
  });

  it('sem turnos, di-lo', async () => {
    abrir('generalista', []);
    expect(await screen.findByText('Não há turnos para mostrar neste mês.')).toBeTruthy();
  });

  it('se o pedido falhar, mostra o erro e não propõe criar uma escala', async () => {
    abrir('chefe_enfermeiros', new Error('rede'));
    expect(await screen.findByText('Erro ao carregar horários')).toBeTruthy();
    expect(screen.queryByText('Criar Escala Vazia')).toBeNull();
  });

  it('a chefia vê a escala do serviço e pode mudar de escala', async () => {
    abrir('chefe_enfermeiros', [escala('cirurgia', turno('c', 'noite', 'ana')), escala('internamento', turno('i', 'tarde', 'eu', 'rui'))]);
    expect((await seletor()).value).toBe('cirurgia');
    expect(screen.getByText('Noite · 1')).toBeTruthy();
    fireEvent.change(await seletor(), { target: { value: 'internamento' } });
    expect(screen.getByText('Tarde · 2')).toBeTruthy();
    expect(screen.queryByText('Noite · 1')).toBeNull();
  });

  it('para criar a geral, avisa das que já existem', async () => {
    abrir('chefe_enfermeiros', [escala('internamento')]);
    fireEvent.change(await seletor(), { target: { value: '' } });
    expect(screen.getByRole('alert').textContent).toContain('Já existem escalas neste mês: internamento');
    expect(screen.getByText('Criar Escala Vazia')).toBeTruthy();
  });

  it('gerar turnos usa o serviço da escala que está aberta', async () => {
    abrir('chefe_enfermeiros', [escala('internamento')]);
    await seletor();
    fireEvent.click(screen.getByRole('button', { name: /^Gerar (?!cirurgia)/ }));
    await waitFor(() => expect(http.post).toHaveBeenCalledWith('/horarios/gerar-automatico', expect.objectContaining({ servico: 'internamento' })));
  });

  it('depois de gerar a escala de um serviço no painel de dotação, abre-a', async () => {
    const escalas = [escala('')];
    abrir('chefe_enfermeiros', escalas);
    expect((await seletor()).value).toBe('');
    escalas.push(escala('cirurgia', turno('c', 'noite', 'ana')));
    fireEvent.click(screen.getByText('gerar cirurgia'));
    expect(await screen.findByText('Noite · 1')).toBeTruthy();
    expect((await seletor()).value).toBe('cirurgia');
  });
});
