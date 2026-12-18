import { registarAto, type Perguntas } from './registo-clinico';
import { clearQueue, definirDonoDaFila, getQueue } from './mutation-queue';
import { chamadas, falharCom, limpar } from '../test-doubles/api';
import AsyncStorage from '../test-doubles/async-storage';
import * as SecureStore from '../test-doubles/secure-store';

const http = (status: number, message: string) => Object.assign(new Error(message), { response: { status, data: { message } } });
const DUPLA = 'DUPLA_VERIFICACAO: Morfina é de alto risco — um segundo profissional confirma com o número de funcionário e o código do autenticador.';
const NAO_VALIDADA = 'NAO_VALIDADA: a farmácia ainda não validou. Para a 1.ª dose, envie justificacaoNaoValidada.';
const ato = { url: '/medicacao/m1/administrar', corpo: { doenteId: 'd1' }, nome: 'Morfina' };
const codigos = (...c: string[]) => jest.fn(async () => { const x = c.shift(); return x ? { segundoVerificadorNumero: '00013', segundoVerificadorTotp: x } : null; });
const perguntas = (o: Partial<Perguntas> = {}): Perguntas => ({ online: () => true, pedirCodigo: codigos('111111'), pedirJustificacao: jest.fn(async () => 'Dor intensa, sem alternativa'), ...o });
/** Cada envio recebe o erro seguinte da lista; `null` é sucesso. */
const respostas = (...r: unknown[]) => falharCom(() => r.shift() ?? null);
const codigoEnviado = (i: number) => (chamadas[i].body as { segundoVerificadorTotp?: string }).segundoVerificadorTotp;

beforeEach(async () => {
  limpar();
  (AsyncStorage as any).__limpar();
  SecureStore.__limpar();
  await clearQueue();
  await definirDonoDaFila('enf-a');
});

describe('registo clínico com dupla verificação', () => {
  it('alto risco: pede o colega antes de enviar e envia uma vez', async () => {
    const p = perguntas();
    expect((await registarAto({ ...ato, altoRisco: true }, p)).estado).toBe('enviado');
    expect(chamadas).toHaveLength(1);
    expect(chamadas[0].body).toMatchObject({ doenteId: 'd1', segundoVerificadorNumero: '00013', segundoVerificadorTotp: '111111' });
  });

  it('o servidor é que sabe que é de alto risco: pede o colega e repete com a mesma chave', async () => {
    respostas(http(409, DUPLA), null);
    expect((await registarAto(ato, perguntas())).estado).toBe('enviado');
    expect(codigoEnviado(0)).toBeUndefined();
    expect(codigoEnviado(1)).toBe('111111');
    expect(chamadas[1].idempotencyKey).toBe(chamadas[0].idempotencyKey);
  });

  it('código errado: volta a pedir e mostra porquê', async () => {
    respostas(http(403, 'Código TOTP inválido'), null);
    const pedirCodigo = codigos('000000', '222222');
    expect((await registarAto({ ...ato, altoRisco: true }, perguntas({ pedirCodigo }))).estado).toBe('enviado');
    expect(pedirCodigo).toHaveBeenLastCalledWith({ nome: 'Morfina', aviso: { tipo: 'recusado', texto: 'Código TOTP inválido' } });
  });

  it('falta uma justificação: o código já foi gasto, pede-se outro', async () => {
    respostas(http(409, NAO_VALIDADA), null);
    const pedirCodigo = codigos('111111', '222222');
    expect((await registarAto({ ...ato, altoRisco: true }, perguntas({ pedirCodigo }))).estado).toBe('enviado');
    expect(pedirCodigo).toHaveBeenLastCalledWith({ nome: 'Morfina', aviso: { tipo: 'codigo-usado' } });
    expect(chamadas[1].body).toMatchObject({ justificacaoNaoValidada: 'Dor intensa, sem alternativa', segundoVerificadorTotp: '222222' });
  });

  it('sem rede nunca vai para a fila nem chega a pedir o código', async () => {
    const p = perguntas({ online: () => false });
    expect(await registarAto({ ...ato, altoRisco: true }, p)).toEqual({ estado: 'sem-ligacao', incerto: false });
    expect(p.pedirCodigo).not.toHaveBeenCalled();
    expect(await getQueue()).toEqual([]);
  });

  it('o servidor não respondeu: repete com a mesma chave; desistir diz que pode ter ficado gravado', async () => {
    respostas(new Error('timeout'), new Error('timeout'));
    const r = await registarAto({ ...ato, altoRisco: true }, perguntas({ pedirCodigo: codigos('111111', '222222') }));
    expect(r).toEqual({ estado: 'cancelado', incerto: true });
    expect(new Set(chamadas.map((c) => c.idempotencyKey)).size).toBe(1);
    expect(await getQueue()).toEqual([]);
  });
});

describe('registo clínico sem alto risco', () => {
  it('sem rede fica na fila; com o servidor em baixo também, com a mesma chave', async () => {
    expect((await registarAto(ato, perguntas({ online: () => false }))).estado).toBe('em-fila');
    respostas(http(503, 'em manutenção'));
    expect((await registarAto(ato, perguntas())).estado).toBe('em-fila');
    const fila = await getQueue();
    expect(fila).toHaveLength(2);
    expect(fila[1].id).toBe(chamadas[0].idempotencyKey);
  });

  it('a mesma justificação não se pede duas vezes: a recusa chega ao ecrã', async () => {
    respostas(http(409, NAO_VALIDADA), http(409, NAO_VALIDADA));
    const p = perguntas();
    expect((await registarAto(ato, p)).estado).toBe('erro');
    expect(p.pedirJustificacao).toHaveBeenCalledTimes(1);
  });

  it('um ato que exige rede não entra na fila', async () => {
    expect((await registarAto({ ...ato, exigeRede: true }, perguntas({ online: () => false }))).estado).toBe('sem-ligacao');
    respostas(http(502, 'x'));
    expect(await registarAto({ ...ato, exigeRede: true }, perguntas())).toMatchObject({ estado: 'erro', incerto: true });
    expect(await getQueue()).toEqual([]);
  });
});
