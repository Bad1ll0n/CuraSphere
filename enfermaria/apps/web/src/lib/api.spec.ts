import axios, { AxiosError, type InternalAxiosRequestConfig } from 'axios';
import api, { aoEscrever, definirAoExpirarSessao } from './api';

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

  it('os outros pedidos renovam a sessão (pela instância, com CSRF) e repetem uma vez', async () => {
    const expirou = jest.fn();
    definirAoExpirarSessao(expirou);
    const urls: string[] = [];
    api.defaults.adapter = async (config: InternalAxiosRequestConfig) => {
      urls.push(String(config.url));
      throw new AxiosError('401', undefined, config, null, { status: 401, statusText: 'Unauthorized', data: {}, headers: {}, config });
    };
    await expect(api.get('/doentes')).rejects.toMatchObject({ response: { status: 401 } });
    expect(urls).toEqual(['/doentes', '/auth/refresh']);
    expect(renovar).not.toHaveBeenCalled(); // já não é o axios.post direto (sem CSRF)
    expect(expirou).toHaveBeenCalledTimes(1);
  });
});

// FE-01 (revisão da equipa, 14/12): a renovação saía por `axios.post` sem X-CSRF-Token, a API
// respondia 403 e o enfermeiro ia parar ao /login ao fim de 15 minutos de trabalho.
describe('api — renovação da sessão com CSRF (FE-01)', () => {
  const adaptadorOriginal = api.defaults.adapter;
  afterEach(() => { api.defaults.adapter = adaptadorOriginal; jest.restoreAllMocks(); });

  it('o refresh leva o X-CSRF-Token e o pedido original é repetido com sucesso', async () => {
    jest.spyOn(axios, 'get').mockResolvedValue({ data: { token: 'csrf' } });
    let renovada = false;
    api.defaults.adapter = async (config: InternalAxiosRequestConfig) => {
      const ok = (data: unknown) => ({ data, status: 200, statusText: 'OK', headers: {}, config });
      if (config.url === '/auth/refresh') {
        if (config.headers['X-CSRF-Token'] !== 'csrf') throw new AxiosError('403', undefined, config, null, { status: 403, statusText: 'Forbidden', data: {}, headers: {}, config });
        renovada = true;
        return ok({});
      }
      if (!renovada) throw new AxiosError('401', undefined, config, null, { status: 401, statusText: 'Unauthorized', data: {}, headers: {}, config });
      return ok({ mar: [] });
    };
    await expect(api.get('/medicacao/mar')).resolves.toMatchObject({ data: { mar: [] } });
  });

  it('o /auth/me sem sessão não manda para o /login (é só "não há sessão")', async () => {
    jest.spyOn(axios, 'get').mockResolvedValue({ data: { token: 'csrf' } });
    const expirou = jest.fn();
    definirAoExpirarSessao(expirou);
    api.defaults.adapter = async (config: InternalAxiosRequestConfig) => {
      throw new AxiosError('401', undefined, config, null, { status: 401, statusText: 'Unauthorized', data: {}, headers: {}, config });
    };
    await expect(api.get('/auth/me')).rejects.toMatchObject({ response: { status: 401 } });
    expect(expirou).not.toHaveBeenCalled();
  });
});

// FE-05: sem tempo máximo, uma rede que aceita a ligação e não responde deixava o pedido pendurado.
describe('api — tempo máximo dos pedidos', () => {
  const adaptadorOriginal = api.defaults.adapter;
  let visto: InternalAxiosRequestConfig | null = null;
  beforeEach(() => {
    jest.spyOn(axios, 'get').mockResolvedValue({ data: { token: 'csrf' } });
    api.defaults.adapter = async (config: InternalAxiosRequestConfig) => {
      visto = config;
      return { data: {}, status: 200, statusText: 'OK', headers: {}, config };
    };
  });
  afterEach(() => { api.defaults.adapter = adaptadorOriginal; jest.restoreAllMocks(); });

  it('escritas desistem aos 15 s, leituras aos 8 s, ficheiros aos 2 min', async () => {
    await api.post('/x', { a: 1 });
    expect(visto?.timeout).toBe(15_000);
    await api.get('/x');
    expect(visto?.timeout).toBe(8_000);
    await api.post('/x', new FormData());
    expect(visto?.timeout).toBe(120_000);
  });
});

// UX-06: a faixa e o NEWS2 do cabeçalho relêem-se depois de qualquer escrita bem-sucedida.
describe('api — aviso de escrita (UX-06)', () => {
  const adaptadorOriginal = api.defaults.adapter;
  afterEach(() => { api.defaults.adapter = adaptadorOriginal; jest.restoreAllMocks(); });

  it('avisa nas escritas bem-sucedidas e não nas leituras nem nos erros', async () => {
    jest.spyOn(axios, 'get').mockResolvedValue({ data: { token: 'csrf' } });
    api.defaults.adapter = async (config: InternalAxiosRequestConfig) => {
      if (config.url === '/falha') {
        throw new AxiosError('400', undefined, config, null, { status: 400, statusText: 'Bad', data: {}, headers: {}, config });
      }
      return { data: {}, status: 200, statusText: 'OK', headers: {}, config };
    };
    const vistos: string[] = [];
    const cancelar = aoEscrever((url) => vistos.push(url));
    await api.get('/resumo/doente/d1/faixa');
    await api.post('/sinais-vitais/d1', {});
    await api.patch('/alergias/a1', {});
    await expect(api.post('/falha', {})).rejects.toBeTruthy();
    cancelar();
    await api.post('/depois', {});
    expect(vistos).toEqual(['/sinais-vitais/d1', '/alergias/a1']);
  });
});
