import axios, { AxiosError, type InternalAxiosRequestConfig } from 'axios';
import api from './api';

// O 401 antes de haver sessão (código MFA ou passkey recusados) tem de chegar ao ecrã de login.
// Antes tentava renovar a sessão, falhava e recarregava o /login sem mostrar o erro.
describe('api — 401 e renovação da sessão', () => {
  const adaptadorOriginal = api.defaults.adapter;
  let renovar: jest.SpyInstance;
  let pedidos: number;

  beforeEach(() => {
    pedidos = 0;
    jest.spyOn(axios, 'get').mockResolvedValue({ data: { token: 'csrf' } });
    renovar = jest.spyOn(axios, 'post').mockResolvedValue({ data: {} });
    api.defaults.adapter = async (config: InternalAxiosRequestConfig) => {
      pedidos += 1;
      throw new AxiosError('401', undefined, config, null, {
        status: 401, statusText: 'Unauthorized', data: {}, headers: {}, config,
      });
    };
  });

  afterEach(() => {
    api.defaults.adapter = adaptadorOriginal;
    jest.restoreAllMocks();
  });

  it.each(['/auth/login', '/auth/mfa/verificar', '/auth/webauthn/auth/verify'])(
    '%s: o erro chega ao ecrã, sem renovar nem repetir o pedido',
    async (url) => {
      await expect(api.post(url, {})).rejects.toMatchObject({ response: { status: 401 } });
      expect(renovar).not.toHaveBeenCalled();
      expect(pedidos).toBe(1);
    },
  );

  it('os outros pedidos continuam a renovar a sessão e a repetir uma vez', async () => {
    await expect(api.get('/doentes')).rejects.toMatchObject({ response: { status: 401 } });
    expect(renovar).toHaveBeenCalledWith(expect.stringContaining('/v1/auth/refresh'), {}, { withCredentials: true });
    expect(pedidos).toBe(2);
  });
});
