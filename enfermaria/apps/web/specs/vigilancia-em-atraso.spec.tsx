import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import pt from '../src/messages/pt.json';

// next-intl é ESM e não carrega no Jest: as mensagens são as reais (pt.json), com {variáveis}.
jest.mock('next-intl', () => ({
  useTranslations: (ns: string) => (chave: string, vars: Record<string, unknown> = {}) =>
    String(`${ns}.${chave}`.split('.').reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], pt) ?? `${ns}.${chave}`)
      .replace(/\{(\w+)\}/g, (_m, k: string) => String(vars[k] ?? '')),
}));
jest.mock('@/lib/api', () => ({ __esModule: true, default: { get: jest.fn() } }));

import api from '@/lib/api';
import { VigilanciaEmAtraso } from '../src/components/vigilancia-em-atraso';

const get = api.get as jest.Mock;
const EM_DIA = 'Todas as observações dos doentes estão em dia.';
const observacao = { doenteId: 'd1', doente: 'Ana', cama: '1/2', tipo: 'braden', motivo: 'Avaliação inicial em falta', atrasoMinutos: 90 };

function mostrar() {
  const cliente = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={cliente}><VigilanciaEmAtraso /></QueryClientProvider>);
  return cliente;
}

describe('VigilanciaEmAtraso', () => {
  beforeEach(() => get.mockReset());

  it('com doentes e sem atrasos, diz que está tudo em dia', async () => {
    get.mockResolvedValue({ data: { ambito: 'meus', totalDoentes: 6, observacoes: [] } });
    mostrar();
    expect(await screen.findByText(EM_DIA)).toBeTruthy();
    expect(screen.getByText('0')).toBeTruthy();
  });

  it.each([
    ['meus', 'Não tem doentes internados atribuídos neste turno.'],
    ['servico', 'Não há doentes internados.'],
  ])('sem doentes (%s), di-lo e não afirma que está tudo em dia', async (ambito, texto) => {
    get.mockResolvedValue({ data: { ambito, totalDoentes: 0, observacoes: [] } });
    mostrar();
    expect(await screen.findByText(texto)).toBeTruthy();
    expect(screen.queryByText(EM_DIA)).toBeNull();
    expect(screen.queryByText('0')).toBeNull();
  });

  it('mostra os atrasos', async () => {
    get.mockResolvedValue({ data: { ambito: 'meus', totalDoentes: 6, observacoes: [observacao] } });
    mostrar();
    expect(await screen.findByText('Ana')).toBeTruthy();
    expect(screen.getByText('+1 h 30 min')).toBeTruthy();
    expect(screen.queryByText(EM_DIA)).toBeNull();
  });

  it('se o pedido falhar, mostra o erro e permite tentar outra vez', async () => {
    get.mockRejectedValueOnce(new Error('rede')).mockResolvedValueOnce({ data: { ambito: 'meus', totalDoentes: 6, observacoes: [observacao] } });
    mostrar();
    expect((await screen.findByRole('alert')).textContent).toContain('Não foi possível verificar');
    expect(screen.queryByText(EM_DIA)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Tentar novamente' }));
    expect(await screen.findByText('Ana')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('se a atualização falhar, mantém os atrasos conhecidos com um aviso', async () => {
    get.mockResolvedValueOnce({ data: { ambito: 'meus', totalDoentes: 6, observacoes: [observacao] } }).mockRejectedValue(new Error('rede'));
    const cliente = mostrar();
    await screen.findByText('Ana');
    await cliente.refetchQueries();
    expect((await screen.findByRole('alert')).textContent).toContain('podem estar desatualizados');
    expect(screen.getByText('Ana')).toBeTruthy();
  });

  it('se estava tudo em dia e a atualização falhar, deixa de o afirmar', async () => {
    get.mockResolvedValueOnce({ data: { ambito: 'meus', totalDoentes: 6, observacoes: [] } }).mockRejectedValue(new Error('rede'));
    const cliente = mostrar();
    await screen.findByText(EM_DIA);
    await cliente.refetchQueries();
    expect((await screen.findByRole('alert')).textContent).toContain('Não foi possível verificar');
    expect(screen.queryByText(EM_DIA)).toBeNull();
  });
});
