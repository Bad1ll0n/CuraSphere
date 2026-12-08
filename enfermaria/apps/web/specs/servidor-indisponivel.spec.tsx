import React from 'react';
import { act, render, screen, fireEvent } from '@testing-library/react';
import pt from '../src/messages/pt.json';

// next-intl é ESM e não carrega no Jest: as mensagens são as reais (pt.json), com {variáveis}.
jest.mock('next-intl', () => ({
  useTranslations: (ns: string) => (chave: string, vars: Record<string, unknown> = {}) => {
    const txt = chave.split('.').reduce((o: any, k) => o?.[k], (pt as any)[ns]) ?? `${ns}.${chave}`;
    return String(txt).replace(/\{(\w+)\}/g, (_m: string, k: string) => String(vars[k] ?? ''));
  },
}));

import {
  _reporLigacao, lerLigacao, registarFalha, registarSucesso, verificarServidor,
} from '../src/lib/estado-ligacao';
import { EcraServidorIndisponivel, IndicadorDirecto, ServidorIndisponivelBanner } from '../src/components/servidor-indisponivel';

const fetchMock = jest.fn();
const saude = (ok: boolean) => fetchMock.mockResolvedValue({ ok, status: ok ? 200 : 503 });
const semRede = () => fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
const esperar = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });

beforeEach(() => {
  _reporLigacao();
  fetchMock.mockReset();
  (globalThis as any).fetch = fetchMock;
});
afterAll(() => _reporLigacao());

describe('estado da ligação ao servidor', () => {
  it('sem resposta da API e /health sem rede → servidor em baixo, com a hora da falha', async () => {
    semRede();
    registarFalha({});
    await esperar();
    expect(lerLigacao().emBaixo).toBe(true);
    expect(lerLigacao().desde).toEqual(expect.any(Number));
  });

  it('um 500 de um pedido só conta se o /health também falhar (base de dados em baixo → 503)', async () => {
    saude(true);
    registarFalha({ response: { status: 500 } });
    await esperar();
    expect(lerLigacao().emBaixo).toBe(false);

    saude(false);
    registarFalha({ response: { status: 500 } });
    await esperar();
    expect(lerLigacao().emBaixo).toBe(true);
    expect(fetchMock).toHaveBeenLastCalledWith(expect.stringMatching(/\/v1\/health$/), expect.anything());
  });

  it('4xx é resposta normal do servidor: não dá falha e repõe o estado', async () => {
    semRede();
    registarFalha({});
    await esperar();
    expect(lerLigacao().emBaixo).toBe(true);
    registarFalha({ response: { status: 404 } });
    expect(lerLigacao().emBaixo).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('um pedido com sucesso ou um /health bom acabam com o aviso', async () => {
    semRede();
    await verificarServidor();
    expect(lerLigacao().emBaixo).toBe(true);
    registarSucesso();
    expect(lerLigacao().emBaixo).toBe(false);

    semRede();
    await verificarServidor();
    saude(true);
    await expect(verificarServidor()).resolves.toBe(true);
    expect(lerLigacao().emBaixo).toBe(false);
  });

  it('várias falhas ao mesmo tempo fazem um só pedido ao /health', async () => {
    saude(false);
    registarFalha({});
    registarFalha({});
    registarFalha({ response: { status: 503 } });
    await esperar();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe('avisos na interface', () => {
  it('a barra só aparece com o servidor em baixo, diz desde quando e que nada fica gravado', async () => {
    const { container } = render(<ServidorIndisponivelBanner />);
    expect(container.innerHTML).toBe('');
    semRede();
    await act(async () => { await verificarServidor(); });
    const barra = screen.getByRole('alert');
    expect(barra.textContent).toMatch(/Sem ligação ao servidor desde as \d{2}:\d{2}/);
    expect(barra.textContent).toMatch('não fica gravado');
    expect(barra.textContent).toMatch('contingência');

    saude(true);
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Verificar agora' })); });
    await esperar();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('o ecrã de servidor indisponível diz o que fazer em vez de "A carregar..."', () => {
    render(<EcraServidorIndisponivel />);
    expect(screen.getByRole('heading', { name: 'Servidor indisponível' })).toBeTruthy();
    expect(screen.getByText(/não precisa de voltar a entrar/)).toBeTruthy();
    expect(screen.getByText(/registe em papel/)).toBeTruthy();
    expect(screen.getByText(/folha de contingência do turno/)).toBeTruthy();
  });

  it('"Em directo" passa a "Sem ligação" com o servidor em baixo, mesmo com o canal aberto', async () => {
    const { rerender } = render(<IndicadorDirecto conectado />);
    expect(screen.getByText('Em directo')).toBeTruthy();
    semRede();
    await act(async () => { await verificarServidor(); });
    rerender(<IndicadorDirecto conectado />);
    expect(screen.queryByText('Em directo')).toBeNull();
    expect(screen.getByRole('status').textContent).toMatch('Sem ligação');
  });

  it('sem canal e com servidor: não mostra nada', () => {
    const { container } = render(<IndicadorDirecto conectado={false} />);
    expect(container.innerHTML).toBe('');
  });
});
