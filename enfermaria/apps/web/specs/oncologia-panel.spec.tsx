import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import pt from '../src/messages/pt.json';

// next-intl é ESM e não carrega no Jest: as mensagens são as reais (pt.json).
jest.mock('next-intl', () => ({
  useTranslations: (ns: string) => (chave: string) =>
    String(`${ns}.${chave}`.split('.').reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], pt) ?? `${ns}.${chave}`),
}));
jest.mock('@/lib/api', () => ({ __esModule: true, default: { get: jest.fn(), post: jest.fn() } }));
jest.mock('@/components/toast', () => ({ useToast: () => ({ success: jest.fn(), error: jest.fn(), warning: jest.fn() }) }));

import api from '@/lib/api';
import { OncologiaPanel } from '../src/app/(dashboard)/(clinico)/doentes/[id]/components/oncologia-panel';

const get = api.get as jest.Mock;
const medico = { id: 'u1', role: 'medico', nome: 'Rui' };
const plano = {
  id: 'p1', protocoloNome: 'FOLFOX', ciclosPrevistos: 6, intervaloDias: 14, superficieCorporalM2: 1.8,
  estado: 'ativo', farmacos: [], doses: [], ciclos: [],
};

describe('OncologiaPanel — falha a carregar (F-08)', () => {
  beforeEach(() => get.mockReset());

  it('sem resposta do servidor, não diz "sem plano" nem oferece registar outro', async () => {
    get.mockRejectedValue(new Error('Network Error'));
    render(<OncologiaPanel doenteId="d1" utilizador={medico} />);

    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.queryByText(/Sem plano de quimioterapia ativo/)).toBeNull();
    expect(screen.queryByText('Registar plano')).toBeNull();
  });

  it('tentar de novo volta a pedir e mostra o plano', async () => {
    get.mockRejectedValueOnce(new Error('Network Error')).mockResolvedValueOnce({ data: plano });
    render(<OncologiaPanel doenteId="d1" utilizador={medico} />);

    fireEvent.click(await screen.findByRole('button', { name: /tentar/i }));
    expect(await screen.findByText(/FOLFOX/)).toBeTruthy();
    expect(get).toHaveBeenCalledTimes(2);
  });

  it('se a releitura falha depois de já ter o plano, continua a mostrá-lo', async () => {
    get.mockResolvedValueOnce({ data: plano });
    const { rerender } = render(<OncologiaPanel doenteId="d1" utilizador={medico} />);
    expect(await screen.findByText(/FOLFOX/)).toBeTruthy();

    get.mockRejectedValueOnce(new Error('Network Error'));
    await act(async () => { rerender(<OncologiaPanel doenteId="d2" utilizador={medico} />); });
    expect(screen.getByText(/FOLFOX/)).toBeTruthy();
  });
});
