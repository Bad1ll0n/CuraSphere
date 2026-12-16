import { arrancar, parar, entrar, criarDoenteInternado, Contexto, DoenteFixture } from './app-teste';

/**
 * QA-02 (revisão da equipa, 14/12): um registo parcial de sinais vitais (só o pulso, registado pelo
 * auxiliar um segundo depois) fazia desaparecer um NEWS2 de 19 do risco clínico, dos scores, da
 * tendência, do "O meu turno" e da sugestão ISBAR. O NEWS2 atual é o do último registo COM score.
 */
describe('integração: NEWS2 atual com registos parciais', () => {
  let ctx: Contexto;
  let d: DoenteFixture;

  beforeAll(async () => {
    ctx = await arrancar();
    d = await criarDoenteInternado(ctx, ['00003', '00002', '00004']);
    const enf = await entrar(ctx, '00003');
    const grave = await enf.pedido('POST', `/sinais-vitais/${d.doenteId}`, {
      pressaoSistolica: 88, pressaoDiastolica: 50, pulso: 135, temperatura: 39.4, saturacaoO2: 89,
      frequenciaRespiratoria: 28, avpu: 'V', o2Suplementar: false,
    });
    expect(grave.status).toBe(201);
    expect(grave.json.news2).toBeGreaterThanOrEqual(15);
    // Um segundo depois, só o pulso: um registo legítimo, mas sem NEWS2.
    const aux = await entrar(ctx, '00004');
    const parcial = await aux.pedido('POST', `/sinais-vitais/${d.doenteId}`, { pulso: 82 });
    expect(parcial.status).toBe(201);
  });
  afterAll(async () => {
    await ctx?.bd.query(`DELETE FROM sinais_vitais WHERE "doenteId" = $1`, [d?.doenteId]).catch(() => undefined);
    await parar(ctx);
  });

  it('o último registo mostra os seus valores, mas o NEWS2 é o último calculado', async () => {
    const enf = await entrar(ctx, '00003');
    const r = await enf.pedido('GET', `/sinais-vitais/${d.doenteId}/ultimo`);
    expect(r.status).toBe(200);
    expect(r.json.pulso).toBe(82);
    expect(r.json.news2).toBeGreaterThanOrEqual(15);
    expect(r.json.news2Em).toBeTruthy();
  });

  it('scores e tendência continuam a dar o NEWS2 grave', async () => {
    const med = await entrar(ctx, '00002');
    const scores = await med.pedido('GET', `/sinais-vitais/${d.doenteId}/scores`);
    expect(scores.json.news2Atual).toBeGreaterThanOrEqual(15);
    const tendencia = await med.pedido('GET', `/sinais-vitais/${d.doenteId}/tendencia`);
    expect(tendencia.json.news2Atual).toBeGreaterThanOrEqual(15);
    expect(tendencia.json.risco).toBe('alto');
  });

  it('risco clínico, "O meu turno" e a sugestão ISBAR não perdem o doente grave', async () => {
    const med = await entrar(ctx, '00002');
    const risco = await med.pedido('GET', '/doentes/risco-clinico');
    expect(risco.json.find((x: { id: string }) => x.id === d.doenteId)?.news2).toBeGreaterThanOrEqual(15);

    const enf = await entrar(ctx, '00003');
    const turno = await enf.pedido('GET', '/resumo/meu-turno');
    const meu = turno.json.doentes.find((x: { doente: { id: string } }) => x.doente.id === d.doenteId);
    expect(meu?.news2?.valor).toBeGreaterThanOrEqual(15);

    const isbar = await enf.pedido('GET', `/passagem-isbar/doente/${d.doenteId}/sugestao`);
    expect(isbar.status).toBe(200);
    expect(isbar.json.situacao).toMatch(/NEWS2 (1[5-9]|20)/);
  });
});
