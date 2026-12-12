import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import pt from '../src/messages/pt.json';

// next-intl é ESM e não carrega no Jest: as mensagens são as reais (pt.json), com {variáveis}.
jest.mock('next-intl', () => ({
  useTranslations: (ns: string) => (chave: string, vars: Record<string, unknown> = {}) =>
    String(`${ns}.${chave}`.split('.').reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], pt) ?? `${ns}.${chave}`)
      .replace(/\{(\w+)\}/g, (_m, k: string) => String(vars[k] ?? '')),
}));
jest.mock('@/lib/api', () => ({ __esModule: true, default: { get: jest.fn(), post: jest.fn(), patch: jest.fn(), put: jest.fn(), delete: jest.fn() } }));
jest.mock('@/lib/auth-context', () => ({ useAuth: () => ({ utilizador: { id: 'chefe', role: 'enfermeiro', subRole: 'chefe_enfermeiros' } }) }));
const mockErro = jest.fn();
jest.mock('@/components/toast', () => ({ useToast: () => ({ error: mockErro, success: jest.fn() }) }));
jest.mock('@tanstack/react-query', () => ({
  useQuery: () => ({ data: [] }), useQueryClient: () => ({ invalidateQueries: jest.fn() }), useMutation: () => ({ mutate: jest.fn() }),
}));

import api from '@/lib/api';
import HorariosPagina from '../src/app/(dashboard)/(gestao)/horarios/page';
import TrocasPagina from '../src/app/(dashboard)/(gestao)/trocas/page';

const http = api as unknown as Record<'get' | 'post' | 'patch', jest.Mock>;
const hoje = new Date();

describe('a mesma pessoa em duas escalas — ecrãs', () => {
  beforeEach(() => { [http.get, http.post, http.patch, mockErro].forEach((m) => m.mockReset()); });

  it('"Gerar Turnos Automáticos" mostra os turnos que ficaram por preencher', async () => {
    const escala = { id: 'e1', servico: '', mes: hoje.getMonth() + 1, ano: hoje.getFullYear(), turnos: [] };
    http.get.mockImplementation((url: string) => Promise.resolve({
      data: url.startsWith('/horarios/escalas') ? [escala] : url.startsWith('/horarios/mes') ? escala : [],
    }));
    http.post.mockResolvedValue({ data: {
      turnosCriados: 5, profissionaisUsados: 2, diasGerados: 30, escala: { servico: '' },
      faltas: [{ data: '2032-05-20', tipo: 'manha', motivo: 'enfermeiro: 0 de 2' }],
    } });
    render(<HorariosPagina />);
    fireEvent.click(await screen.findByRole('button', { name: /Gerar Turnos Automáticos/ }));
    expect(await screen.findByText(/2032-05-20 · Manhã — enfermeiro: 0 de 2/)).toBeTruthy();
    expect(screen.getByText(/Escala de todos os serviços/)).toBeTruthy();
  });

  it('se a aprovação da troca for recusada, diz porquê (antes, o botão não fazia nada)', async () => {
    const motivo = 'Já no turno da manhã de 25/05/2032: Rui (escala cirurgia)';
    http.get.mockResolvedValue({ data: [{
      id: 'p1', estado: 'pendente_chefe', criadoEm: hoje.toISOString(), podeAprovar: true,
      solicitante: { id: 'a', nome: 'Ana', role: 'enfermeiro' }, destinatario: { id: 'r', nome: 'Rui', role: 'enfermeiro' },
      turno: { id: 't1', tipo: 'manha', data: '2032-05-25T00:00:00.000Z' },
    }] });
    http.patch.mockRejectedValue({ response: { data: { message: motivo } } });
    render(<TrocasPagina />);
    fireEvent.click(await screen.findByRole('button', { name: 'Aprovar' }));
    await waitFor(() => expect(mockErro).toHaveBeenCalledWith(motivo));
    expect(http.get).toHaveBeenCalledTimes(2);
  });
});
