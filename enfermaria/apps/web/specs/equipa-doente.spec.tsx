import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import pt from '../src/messages/pt.json';

// next-intl é ESM e não carrega no Jest: as mensagens são as reais (pt.json).
jest.mock('next-intl', () => ({
  useTranslations: (ns: string) => (chave: string) =>
    String(`${ns}.${chave}`.split('.').reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], pt) ?? `${ns}.${chave}`),
}));
jest.mock('@/lib/api', () => ({ __esModule: true, default: { get: jest.fn() } }));

import api from '@/lib/api';
import { EquipaDoente, type AtribuicaoTurno } from '../src/app/(dashboard)/(clinico)/doentes/[id]/components/equipa-doente';

const get = api.get as jest.Mock;

const atribuicao = (id: string, nome: string, role: string, tipo = 'tarde'): AtribuicaoTurno =>
  ({ utilizador: { id, nome, role }, horarioTurno: { tipo, data: '2026-11-30T00:00:00.000Z' } });

function mostrar(atribuicoes: AtribuicaoTurno[]) {
  const cliente = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={cliente}><EquipaDoente doenteId="d1" atribuicoes={atribuicoes} /></QueryClientProvider>,
  );
}

describe('EquipaDoente', () => {
  beforeEach(() => get.mockReset());

  it('agrupa a equipa atual por categoria e não pede o histórico antes de o abrirem', () => {
    mostrar([
      atribuicao('m', 'Rui', 'medico'), atribuicao('e', 'Ana', 'enfermeiro'),
      atribuicao('x', 'Zé', 'auxiliar'), atribuicao('f', 'Eva', 'farmaceutico'),
    ]);
    for (const [categoria, nome] of [['Médicos', 'Rui'], ['Enfermagem', 'Ana'], ['Auxiliares', 'Zé'], ['Outros', 'Eva']]) {
      expect(within(screen.getByRole('region', { name: categoria })).getByText(nome)).toBeTruthy();
    }
    expect(get).not.toHaveBeenCalled();
  });

  it('na passagem, quem está nos dois turnos aparece uma vez, no turno em curso', () => {
    mostrar([atribuicao('e', 'Ana', 'enfermeiro', 'tarde'), atribuicao('e', 'Ana', 'enfermeiro', 'manha')]);
    expect(screen.getAllByText('Ana')).toHaveLength(1);
    expect(screen.getByText('Tarde')).toBeTruthy();
    expect(screen.queryByText('Manhã')).toBeNull();
  });

  it('sem ninguém no turno, diz isso e mantém o histórico disponível', () => {
    mostrar([]);
    expect(screen.getByText('Ninguém atribuído neste turno')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Histórico' })).toBeTruthy();
  });

  it('o histórico mostra os turnos anteriores e carrega mais', async () => {
    const pagina = (id: string, nome: string, data: string, temMais: boolean) =>
      ({ data: { turnos: [{ id, tipo: 'manha', data, profissionais: [{ id: 'p', nome, role: 'medico' }] }], temMais } });
    get.mockResolvedValueOnce(pagina('t1', 'Rui', '2026-11-30T00:00:00.000Z', true))
      .mockResolvedValueOnce(pagina('t2', 'Marta', '2026-11-29T00:00:00.000Z', false));
    mostrar([]);
    fireEvent.click(screen.getByRole('button', { name: 'Histórico' }));
    expect(await screen.findByText('Manhã · 30/11')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Ver mais' }));
    expect(await screen.findByText('Manhã · 29/11')).toBeTruthy();
    expect(screen.getByText('Manhã · 30/11')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Ver mais' })).toBeNull();
    expect(get.mock.calls.map(([url, o]) => [url, o.params.pagina])).toEqual([
      ['/doentes/d1/equipa/historico', 1], ['/doentes/d1/equipa/historico', 2],
    ]);
  });

  it('se o pedido falhar, mostra o erro e permite tentar outra vez', async () => {
    get.mockRejectedValueOnce(new Error('rede')).mockResolvedValueOnce({ data: { turnos: [], temMais: false } });
    mostrar([]);
    fireEvent.click(screen.getByRole('button', { name: 'Histórico' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Tentar novamente' }));
    expect(await screen.findByText('Ainda não há turnos anteriores.')).toBeTruthy();
  });
});
