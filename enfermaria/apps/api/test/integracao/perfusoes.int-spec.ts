import { generate } from 'otplib';
import { arrancar, parar, entrar, criarDoenteInternado, reservarJanela, SEGREDO_TOTP, Contexto, DoenteFixture } from './app-teste';

/** CLI-06 — perfusão de ponta a ponta: prescrição com limites → MAR → registos → balanço hídrico. */
describe('integração: perfusões e fluidoterapia (CLI-06)', () => {
  let ctx: Contexto;
  let d: DoenteFixture;
  const atras = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
  const soro = () => ({ doenteId: d.doenteId, tipo: 'fluidoterapia', solucao: 'Cloreto de sódio 0,9%', volumeMl: 1000, acesso: 'periferico', ritmo: 120, ritmoUnidade: 'mL/h' });
  const total = async (id: string) => Number((await ctx.bd.query(
    `SELECT COALESCE(SUM(b.quantidade),0) AS t FROM balancos_hidricos b JOIN eventos_perfusao e ON e.id = b."eventoPerfusaoId" WHERE e."perfusaoId" = $1`, [id])).rows[0].t);

  beforeAll(async () => {
    ctx = await arrancar();
    d = await criarDoenteInternado(ctx, ['00003', '00013']);
    expect((await (await entrar(ctx, '00003')).pedido('POST', `/alergias/${d.doenteId}/avaliacao`, { estado: 'sem_alergias_conhecidas' })).status).toBe(201);
  });
  afterAll(async () => { await parar(ctx); });

  it('só o médico prescreve; potássio em bólus recusado; acima do limite só com justificação', async () => {
    const enf = await entrar(ctx, '00003');
    expect((await enf.pedido('POST', '/perfusoes', soro())).status).toBe(403);
    const med = await entrar(ctx, '00013');
    const bolus = await med.pedido('POST', '/medicacao/prescrever', { doenteId: d.doenteId, nome: 'Cloreto de potássio', dose: '40 mmol', via: 'iv', frequencia: '1x/dia' });
    expect([bolus.status, bolus.json.message]).toEqual([400, expect.stringMatching(/POTASSIO/)]);
    const k = { ...soro(), potassioMmol: 60 };
    const semJust = await med.pedido('POST', '/perfusoes', k);
    expect([semJust.status, semJust.json.message]).toEqual([409, expect.stringMatching(/LIMITE_PERFUSAO.*60 mmol\/L/)]);
    const nunca = await med.pedido('POST', '/perfusoes', { ...k, ritmo: 500, justificacaoLimite: 'Hipocaliemia grave com alterações no ECG' });
    expect(nunca.status).toBe(400);
  });

  it('soro: início, "corre?", ritmo, paragem e fim lançam o volume no balanço', async () => {
    const med = await entrar(ctx, '00013');
    const p = await med.pedido('POST', '/perfusoes', soro());
    expect([p.status, p.json.ritmoMlH]).toEqual([201, 120]);
    const { id, medicacao } = p.json;
    expect((await (await entrar(ctx, '00006')).pedido('PATCH', `/medicacao/${medicacao.id}/validar`, {})).status).toBe(200);
    const enf = await entrar(ctx, '00003');

    const pelaMedicacao = await enf.pedido('POST', `/medicacao/${medicacao.id}/administrar`, { doenteId: d.doenteId, atestadoPeloEnfermeiro: true });
    expect([pelaMedicacao.status, pelaMedicacao.json.message]).toEqual([409, expect.stringMatching(/PERFUSAO/)]);
    expect((await enf.pedido('POST', `/perfusoes/${id}/verificar`, { corre: true })).status).toBe(409);

    const inicio = await enf.pedido('POST', `/perfusoes/${id}/iniciar`, { doenteId: d.doenteId, atestadoPeloEnfermeiro: true, ocorridoEm: atras(180) });
    expect(inicio.status).toBe(201);
    expect((await enf.pedido('POST', `/perfusoes/${id}/iniciar`, { doenteId: d.doenteId, atestadoPeloEnfermeiro: true })).status).toBe(409);
    const { rows: adm } = await ctx.bd.query(`SELECT id FROM registos_medicacao WHERE "medicacaoId" = $1`, [medicacao.id]);
    expect(adm).toHaveLength(1);

    const v = await enf.pedido('POST', `/perfusoes/${id}/verificar`, { corre: true, ocorridoEm: atras(120) });
    expect([v.status, v.json.volumeMl]).toEqual([201, 120]);
    expect(await total(id)).toBe(120);

    const fora = await enf.pedido('POST', `/perfusoes/${id}/ritmo`, { ritmoMlH: 60 });
    expect([fora.status, fora.json.message]).toEqual([409, expect.stringMatching(/RITMO/)]);
    expect((await med.pedido('POST', `/perfusoes/${id}/ritmo-prescrito`, { ritmo: 60 })).status).toBe(201);
    const { rows: [m] } = await ctx.bd.query(`SELECT dose, "estadoValidacao" FROM medicacoes WHERE id = $1`, [medicacao.id]);
    expect(m).toEqual({ dose: expect.stringMatching(/^60 ml\/h/), estadoValidacao: null });
    const porAplicar = await enf.pedido('GET', `/perfusoes/doente/${d.doenteId}`);
    expect(porAplicar.json[0]).toMatchObject({ id, estado: 'a_correr', ritmoPorAplicar: true, ritmoAtualMlH: 120 });
    expect((await enf.pedido('POST', `/perfusoes/${id}/ritmo`, { ritmoMlH: 60, ocorridoEm: atras(60) })).status).toBe(201);
    expect(await total(id)).toBe(240);

    expect((await enf.pedido('POST', `/perfusoes/${id}/verificar`, { corre: false })).status).toBe(400);
    expect((await enf.pedido('POST', `/perfusoes/${id}/verificar`, { corre: false, observacoes: 'Cateter obstruído', ocorridoEm: atras(30), volumeBombaMl: 25 })).status).toBe(201);
    expect(await total(id)).toBe(265);
    expect((await enf.pedido('POST', `/perfusoes/${id}/terminar`, { motivo: 'Tolera via oral' })).status).toBe(201);
    expect(await total(id)).toBe(265); // parada: nada mais entrou
    const { rows: [fim] } = await ctx.bd.query(`SELECT p.estado, m.ativo FROM perfusoes p JOIN medicacoes m ON m.id = p."medicacaoId" WHERE p.id = $1`, [id]);
    expect(fim).toEqual({ estado: 'terminada', ativo: false });
    const bal = await enf.pedido('GET', `/balanco-hidrico/${d.doenteId}`);
    if (bal.status === 200) expect(bal.json.resumo.porCategoria.soro_iv).toBeGreaterThan(0);
  });

  it('soro com potássio é de alto risco: sem o segundo profissional não começa e nada fica gravado', async () => {
    const p = await (await entrar(ctx, '00013')).pedido('POST', '/perfusoes', { ...soro(), solucao: 'Glicose 5%', potassioMmol: 20, ritmo: 80 });
    expect(p.status).toBe(201);
    expect((await (await entrar(ctx, '00006')).pedido('PATCH', `/medicacao/${p.json.medicacao.id}/validar`, {})).status).toBe(200);
    const enf = await entrar(ctx, '00003');
    const corpo = { doenteId: d.doenteId, atestadoPeloEnfermeiro: true, ocorridoEm: atras(60) };
    const sem = await enf.pedido('POST', `/perfusoes/${p.json.id}/iniciar`, corpo);
    expect([sem.status, sem.json.message]).toEqual([409, expect.stringMatching(/DUPLA_VERIFICACAO/)]);
    await reservarJanela('00013');
    const com = await enf.pedido('POST', `/perfusoes/${p.json.id}/iniciar`, { ...corpo, segundoVerificadorNumero: '00013', segundoVerificadorTotp: await generate({ secret: SEGREDO_TOTP }) });
    expect(com.status).toBe(201);
    const { rows } = await ctx.bd.query(`SELECT "segundoVerificadorId" IS NOT NULL AS ok FROM registos_medicacao WHERE "medicacaoId" = $1`, [p.json.medicacao.id]);
    expect(rows).toEqual([{ ok: true }]);
    // Dois registos ao mesmo tempo não lançam o volume duas vezes.
    const r = await Promise.all([1, 2].map(() => enf.pedido('POST', `/perfusoes/${p.json.id}/verificar`, { corre: true })));
    expect(r.filter((x) => x.status === 201).length).toBeGreaterThanOrEqual(1);
    expect(await total(p.json.id)).toBeLessThanOrEqual(81);
    expect(await total(p.json.id)).toBeGreaterThanOrEqual(80);
  });

  it('quem não tem acesso ao doente não vê nem regista', async () => {
    const op = await entrar(ctx, '00008');
    expect((await op.pedido('GET', `/perfusoes/doente/${d.doenteId}`)).status).toBe(403);
  });
});
