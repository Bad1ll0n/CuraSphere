import api from './api';
import {
  _reporFila, definirDonoFila, dispensarFalhado, pendentesDe, eFalhaTransitoria, enviarRegisto, lerFila, novaChaveIdempotencia, reenviarPendentes,
} from './envio-clinico';

jest.mock('./api', () => ({ __esModule: true, default: { post: jest.fn() } }));
const post = api.post as jest.Mock;

const semResposta = () => Object.assign(new Error('Network Error'), { response: undefined });
const http = (status: number, message = `HTTP ${status}`) => Object.assign(new Error(message), { response: { status, data: { message } } });

beforeEach(() => { _reporFila(); definirDonoFila('enf-a'); post.mockReset(); });
afterAll(() => _reporFila());

describe('envio de registos clínicos (revisão PM 06/12, ponto 4)', () => {
  it('envia com a Idempotency-Key do ato', async () => {
    post.mockResolvedValue({ data: { id: 'a1' } });
    const r = await enviarRegisto('/medicacao/m1/administrar', { doenteId: 'd1' }, { chave: 'k1', descricao: 'Paracetamol' });
    expect(r).toEqual({ estado: 'enviado', dados: { id: 'a1' } });
    expect(post).toHaveBeenCalledWith('/medicacao/m1/administrar', { doenteId: 'd1' }, { headers: { 'Idempotency-Key': 'k1' } });
    expect(lerFila().pendentes).toHaveLength(0);
  });

  it('com a API em baixo fica em fila e o reenvio leva a MESMA chave', async () => {
    post.mockRejectedValueOnce(semResposta());
    expect(await enviarRegisto('/medicacao/m1/administrar', { doenteId: 'd1' }, { chave: 'k1', descricao: 'Paracetamol' }))
      .toEqual({ estado: 'em-fila' });
    expect(lerFila().pendentes.map((p) => p.chave)).toEqual(['k1']);

    post.mockResolvedValueOnce({ data: {} });
    await reenviarPendentes();
    expect(post).toHaveBeenLastCalledWith('/medicacao/m1/administrar', { doenteId: 'd1' }, { headers: { 'Idempotency-Key': 'k1' } });
    expect(lerFila().pendentes).toHaveLength(0);
    expect(lerFila().falhados).toHaveLength(0);
  });

  it('um 502/503 também é falha do servidor: fica em fila', async () => {
    post.mockRejectedValueOnce(http(502)).mockRejectedValueOnce(http(503));
    await enviarRegisto('/a', {}, { chave: 'k1', descricao: 'A' });
    await enviarRegisto('/b', {}, { chave: 'k2', descricao: 'B' });
    expect(lerFila().pendentes.map((p) => p.chave)).toEqual(['k1', 'k2']);
  });

  it('erros de validação, SOS e 401 vão para o ecrã, nunca para a fila', async () => {
    for (const e of [http(400), http(401), http(403), http(409, 'SOS: intervalo mínimo')]) {
      post.mockRejectedValueOnce(e);
      await expect(enviarRegisto('/a', {}, { chave: 'k', descricao: 'A' })).rejects.toBe(e);
    }
    expect(lerFila().pendentes).toHaveLength(0);
  });

  it('clicar duas vezes no mesmo ato não o põe duas vezes na fila', async () => {
    post.mockRejectedValue(semResposta());
    await enviarRegisto('/a', {}, { chave: 'k1', descricao: 'A' });
    await enviarRegisto('/a', {}, { chave: 'k1', descricao: 'A' });
    expect(lerFila().pendentes).toHaveLength(1);
  });

  it('recusado no reenvio: sai da fila e fica à vista com o motivo, até ser dispensado', async () => {
    post.mockRejectedValueOnce(semResposta());
    await enviarRegisto('/a', {}, { chave: 'k1', descricao: 'Paracetamol — Maria' });
    post.mockRejectedValueOnce(http(400, 'A hora do ato tem mais de 12 h'));
    await reenviarPendentes();
    expect(lerFila().pendentes).toHaveLength(0);
    expect(lerFila().falhados).toEqual([{ chave: 'k1', descricao: 'Paracetamol — Maria', motivo: 'A hora do ato tem mais de 12 h' }]);
    dispensarFalhado('k1');
    expect(lerFila().falhados).toHaveLength(0);
  });

  it('servidor ainda em baixo: mantém tudo e não martela os seguintes', async () => {
    post.mockRejectedValue(semResposta());
    await enviarRegisto('/a', {}, { chave: 'k1', descricao: 'A' });
    await enviarRegisto('/b', {}, { chave: 'k2', descricao: 'B' });
    post.mockClear();
    await reenviarPendentes();
    expect(post).toHaveBeenCalledTimes(1);
    expect(lerFila().pendentes.map((p) => [p.chave, p.tentativas])).toEqual([['k1', 2], ['k2', 1]]);
  });

  it('reenvios simultâneos (temporizador + botão + volta da rede) não duplicam o envio', async () => {
    post.mockRejectedValueOnce(semResposta());
    await enviarRegisto('/a', {}, { chave: 'k1', descricao: 'A' });
    post.mockClear();
    post.mockResolvedValue({ data: {} });
    await Promise.all([reenviarPendentes(), reenviarPendentes(), reenviarPendentes()]);
    expect(post).toHaveBeenCalledTimes(1);
  });

  it('classifica as falhas: só servidor/rede e o 409 da idempotência são transitórias', () => {
    expect(eFalhaTransitoria(semResposta())).toBe(true);
    expect(eFalhaTransitoria(http(500))).toBe(true);
    expect(eFalhaTransitoria(http(429))).toBe(true);
    expect(eFalhaTransitoria(http(409, 'Pedido com a mesma Idempotency-Key ainda em processamento'))).toBe(true);
    expect(eFalhaTransitoria(http(409, 'justificacaoNaoValidada'))).toBe(false);
    expect(eFalhaTransitoria(http(422))).toBe(false);
  });

  it('gera chaves diferentes por ato', () => {
    const a = novaChaveIdempotencia();
    expect(a).toMatch(/^[0-9a-f-]{32,36}$/);
    expect(novaChaveIdempotencia()).not.toBe(a);
  });
});

// FE-02 (revisão da equipa, 14/12): a fila não tinha dono. Depois de um logout no mesmo posto, as
// administrações em fila eram reenviadas com a sessão do enfermeiro seguinte.
describe('fila de registos com dono (FE-02)', () => {
  it('não envia os registos de A com a sessão de B, e envia-os quando A volta', async () => {
    post.mockRejectedValueOnce(semResposta());
    await enviarRegisto('/medicacao/m1/administrar', { doenteId: 'd1' }, { chave: 'kA', descricao: 'Paracetamol' });
    expect(pendentesDe('enf-a')).toBe(1);

    definirDonoFila(null);          // A sai
    definirDonoFila('enf-b');       // B entra no mesmo separador
    expect(lerFila().pendentes).toHaveLength(0); // B não vê nem envia os de A
    post.mockResolvedValue({ data: {} });
    await reenviarPendentes();
    expect(post).toHaveBeenCalledTimes(1); // só a tentativa original de A

    definirDonoFila('enf-a');       // A volta: os seus registos seguem
    await reenviarPendentes();
    expect(post).toHaveBeenLastCalledWith('/medicacao/m1/administrar', { doenteId: 'd1' }, { headers: { 'Idempotency-Key': 'kA' } });
    expect(pendentesDe('enf-a')).toBe(0);
  });

  it('sem sessão nada é enviado', async () => {
    post.mockRejectedValueOnce(semResposta());
    await enviarRegisto('/x', {}, { chave: 'k1', descricao: 'x' });
    definirDonoFila(null);
    post.mockResolvedValue({ data: {} });
    await reenviarPendentes();
    expect(post).toHaveBeenCalledTimes(1);
    expect(pendentesDe('enf-a')).toBe(1);
  });
});

// O getSnapshot do useSyncExternalStore tem de ser estável: um objeto novo a cada leitura deixava
// o React em ciclo infinito (erro #185) e o dashboard caía logo após o login.
describe('lerFila — vista estável para o useSyncExternalStore', () => {
  it('devolve o mesmo objeto enquanto nada muda, e um novo quando a fila ou o dono mudam', async () => {
    const a = lerFila();
    expect(lerFila()).toBe(a);
    post.mockRejectedValueOnce(semResposta());
    await enviarRegisto('/x', {}, { chave: 'k1', descricao: 'x' });
    const b = lerFila();
    expect(b).not.toBe(a);
    expect(lerFila()).toBe(b);
    definirDonoFila('enf-b');
    const c = lerFila();
    expect(c).not.toBe(b);
    expect(c.pendentes).toHaveLength(0);
    expect(lerFila()).toBe(c);
  });
});
