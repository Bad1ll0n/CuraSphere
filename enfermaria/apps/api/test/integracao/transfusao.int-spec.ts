import { randomUUID } from 'crypto';
import { arrancar, parar, entrar, idDe, criarDoenteInternado, Contexto, DoenteFixture } from './app-teste';

/**
 * Administração de uma transfusão por HTTP, como o web a faz. O serviço exigia `segundoVerificadorId`
 * mas o DTO não o tinha e o ValidationPipe usa forbidNonWhitelisted: sem o campo, 400 do serviço;
 * com o campo, 400 da validação. Nenhum cliente conseguia administrar.
 */
describe('integração: administrar transfusão com dupla-verificação', () => {
  let ctx: Contexto;
  let d: DoenteFixture;

  beforeAll(async () => {
    ctx = await arrancar();
    d = await criarDoenteInternado(ctx, ['00003', '00002']);
  });
  afterAll(async () => {
    await ctx?.bd.query(`DELETE FROM registos_transfusao WHERE "doenteId" = $1`, [d?.doenteId]).catch(() => undefined);
    await parar(ctx);
  });

  /** Pedido de emergência (dispensa o consentimento) e uma bolsa O- (dador universal). */
  async function pedidoComBolsa(): Promise<{ pedidoId: string; bolsaId: string }> {
    const med = await entrar(ctx, '00002');
    const pedido = await med.pedido('POST', `/transfusao/doente/${d.doenteId}/pedido`, {
      componente: 'concentrado_eritrocitos', numeroUnidades: 1, urgencia: 'emergencia', indicacao: 'Hemorragia aguda',
    });
    expect(pedido.status).toBe(201);
    const farm = await entrar(ctx, '00006');
    const bolsa = await farm.pedido('POST', '/transfusao/banco', {
      numeroUnidade: `INT-${randomUUID().slice(0, 8)}`, componente: 'concentrado_eritrocitos', grupoABO: 'O', rhD: 'negativo',
      dataValidade: new Date(Date.now() + 20 * 86_400_000).toISOString(),
    });
    expect(bolsa.status).toBe(201);
    return { pedidoId: pedido.json.id, bolsaId: bolsa.json.id };
  }

  const certos = { verificacaoABO: true, verificacaoUnidade: true, verificacaoValidade: true };

  it('o enfermeiro escolhe o segundo verificador da lista e a transfusão fica registada com os dois', async () => {
    const { pedidoId, bolsaId } = await pedidoComBolsa();
    const enf = await entrar(ctx, '00003');

    const lista = await enf.pedido('GET', `/transfusao/pedido/${pedidoId}/verificadores`);
    expect(lista.status).toBe(200);
    const ids = lista.json.map((u: any) => u.id);
    expect(ids).not.toContain(await idDe(ctx, '00003')); // quem administra não se verifica a si próprio
    expect(ids).not.toContain(await idDe(ctx, '00007')); // administrativo não é verificador
    const segundo = await idDe(ctx, '00014');
    expect(ids).toContain(segundo);

    const r = await enf.pedido('POST', `/transfusao/pedido/${pedidoId}/administrar`, { bolsaId, ...certos, segundoVerificadorId: segundo });
    expect(r.status).toBe(201);
    const reg = await ctx.bd.query('SELECT "administradoPorId", "segundoVerificadorId" FROM registos_transfusao WHERE id = $1', [r.json.id]);
    expect(reg.rows[0]).toEqual({ administradoPorId: await idDe(ctx, '00003'), segundoVerificadorId: segundo });
  });

  it('sem segundo verificador, ou com um não clínico, recusa com a razão do serviço', async () => {
    const { pedidoId, bolsaId } = await pedidoComBolsa();
    const enf = await entrar(ctx, '00003');

    const sem = await enf.pedido('POST', `/transfusao/pedido/${pedidoId}/administrar`, { bolsaId, ...certos });
    expect(sem.status).toBe(400);
    expect(JSON.stringify(sem.json)).toContain('segundo profissional');

    const adm = await enf.pedido('POST', `/transfusao/pedido/${pedidoId}/administrar`, { bolsaId, ...certos, segundoVerificadorId: await idDe(ctx, '00007') });
    expect(adm.status).toBe(400);
    expect(JSON.stringify(adm.json)).toContain('médico ou enfermeiro');
  });
});
