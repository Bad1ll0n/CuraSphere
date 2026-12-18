import { generate } from 'otplib';
import { arrancar, parar, entrar, criarDoenteInternado, idDe, reservarJanela, SEGREDO_TOTP, Contexto, DoenteFixture } from './app-teste';

/**
 * CLI-02 (revisão da equipa, 14/12) — glicemia capilar e insulina por esquema de correção, de
 * ponta a ponta: prescrição com esquema → farmácia → glicemia → dose calculada → administração
 * (só a dose do esquema passa) → hipoglicemia com alerta, tarefa de reavaliação e indicador.
 */
describe('integração: glicemia capilar e insulina por esquema (CLI-02)', () => {
  let ctx: Contexto;
  let d: DoenteFixture;
  const ESQUEMA = { faixas: [{ min: 70, max: 149, unidades: 0 }, { min: 150, max: 199, unidades: 2 }, { min: 200, max: 249, unidades: 4 }, { min: 250, max: 349, unidades: 6 }] };

  beforeAll(async () => {
    ctx = await arrancar();
    d = await criarDoenteInternado(ctx, ['00003', '00013']);
    const enf = await entrar(ctx, '00003');
    expect((await enf.pedido('POST', `/alergias/${d.doenteId}/avaliacao`, { estado: 'sem_alergias_conhecidas' })).status).toBe(201);
  });
  afterAll(async () => { await parar(ctx); });

  it('esquema inválido ou num fármaco que não é insulina → 400', async () => {
    const med = await entrar(ctx, '00013');
    const base = { doenteId: d.doenteId, via: 'sc', frequencia: '3x/dia' };
    expect((await med.pedido('POST', '/medicacao/prescrever', { ...base, nome: 'Paracetamol', esquemaInsulina: ESQUEMA })).status).toBe(400);
    const mau = await med.pedido('POST', '/medicacao/prescrever', { ...base, nome: 'Insulina rápida', esquemaInsulina: { faixas: [{ min: 150, max: 199, unidades: 2 }, { min: 220, max: 260, unidades: 4 }] } });
    expect(mau.status).toBe(400);
    expect(mau.json.message).toMatch(/contígua/);
  });

  it('a dose de cada toma sai da glicemia; outra dose é recusada; o cálculo fica no registo', async () => {
    const med = await entrar(ctx, '00013');
    const p = await med.pedido('POST', '/medicacao/prescrever', { doenteId: d.doenteId, nome: 'Insulina rápida', via: 'sc', frequencia: '3x/dia', esquemaInsulina: ESQUEMA });
    expect(p.status).toBe(201);
    const { rows: [m] } = await ctx.bd.query(`SELECT dose, "esquemaInsulina" FROM medicacoes WHERE id = $1`, [p.json.id]);
    expect(m).toEqual({ dose: '6 UI', esquemaInsulina: ESQUEMA }); // a dose guarda o máximo do esquema
    expect((await (await entrar(ctx, '00006')).pedido('PATCH', `/medicacao/${p.json.id}/validar`, {})).status).toBe(200);

    const enf = await entrar(ctx, '00003');
    const semGlicemia = await enf.pedido('GET', `/glicemias/dose-insulina/${p.json.id}`);
    expect([semGlicemia.status, semGlicemia.json.message]).toEqual([409, expect.stringMatching(/SEM_GLICEMIA/)]);

    expect((await enf.pedido('POST', '/glicemias', { doenteId: d.doenteId, valor: 231, momento: 'pre_almoco' })).status).toBe(201);
    const dose = await enf.pedido('GET', `/glicemias/dose-insulina/${p.json.id}`);
    expect(dose.json).toMatchObject({ unidades: 4, glicemia: { valor: 231 } });

    const errada = await enf.pedido('POST', `/medicacao/${p.json.id}/administrar`, { doenteId: d.doenteId, atestadoPeloEnfermeiro: true, dose: '6 UI' });
    expect([errada.status, errada.json.message]).toEqual([409, expect.stringMatching(/DOSE_ESQUEMA.*4 UI/)]);
    // FE-03: a insulina é de alto risco — sem um segundo profissional autenticado, não grava.
    const corpo = { doenteId: d.doenteId, atestadoPeloEnfermeiro: true, dose: '4 UI' };
    const semDupla = await enf.pedido('POST', `/medicacao/${p.json.id}/administrar`, corpo);
    expect([semDupla.status, semDupla.json.message]).toEqual([409, expect.stringMatching(/DUPLA_VERIFICACAO/)]);
    const proprio = await enf.pedido('POST', `/medicacao/${p.json.id}/administrar`, { ...corpo, segundoVerificadorNumero: '00003', segundoVerificadorTotp: '123456' });
    expect(proprio.status).toBe(400);
    const codigoErrado = await enf.pedido('POST', `/medicacao/${p.json.id}/administrar`, { ...corpo, segundoVerificadorNumero: '00013', segundoVerificadorTotp: '000000' });
    expect(codigoErrado.status).toBe(403);

    await reservarJanela('00013');
    const codigo = await generate({ secret: SEGREDO_TOTP });
    const certa = await enf.pedido('POST', `/medicacao/${p.json.id}/administrar`, { ...corpo, segundoVerificadorNumero: '00013', segundoVerificadorTotp: codigo });
    expect(certa.status).toBe(201);
    const { rows: [reg] } = await ctx.bd.query(`SELECT observacoes, "segundoVerificadorId" FROM registos_medicacao WHERE id = $1`, [certa.json.id]);
    expect(reg.observacoes).toMatch(/glicemia 231 mg\/dL.*→ 4 UI/);
    expect(reg.observacoes).toMatch(/dupla verificação/);
    expect(reg.segundoVerificadorId).toBe(await idDe(ctx, '00013'));
    // O mesmo código não serve uma segunda vez (anti-replay).
    const repetido = await enf.pedido('POST', `/medicacao/${p.json.id}/administrar`, { ...corpo, segundoVerificadorNumero: '00013', segundoVerificadorTotp: codigo });
    expect([repetido.status, repetido.json.message]).toEqual([403, expect.stringMatching(/já utilizado/)]);
  });

  it('basal e prandial convivem com regras próprias; a dose da refeição soma a correção', async () => {
    const med = await entrar(ctx, '00013');
    const basal = { doenteId: d.doenteId, nome: 'Insulina glargina', via: 'sc', frequencia: 'ao deitar', doseValor: 20, doseUnidade: 'UI', regimeInsulina: 'basal' };
    const b = await med.pedido('POST', '/medicacao/prescrever', basal);
    expect(b.status).toBe(201);
    const outra = await med.pedido('POST', '/medicacao/prescrever', { ...basal, nome: 'Insulina degludec' });
    expect([outra.status, outra.json.message]).toEqual([409, expect.stringMatching(/^DUPLICACAO/)]);
    expect((await med.pedido('POST', '/medicacao/prescrever', { ...basal, nome: 'Insulina lispro' })).status).toBe(400);

    // A correção da prescrição anterior e a desta somavam-se: só com justificação.
    const prandial = { doenteId: d.doenteId, nome: 'Insulina aspártico', via: 'sc', frequencia: 'às refeições', doseValor: 6, doseUnidade: 'UI', regimeInsulina: 'prandial' };
    const dupla = await med.pedido('POST', '/medicacao/prescrever', { ...prandial, esquemaInsulina: ESQUEMA });
    expect([dupla.status, dupla.json.message]).toEqual([409, expect.stringMatching(/^DUPLICACAO/)]);
    const p = await med.pedido('POST', '/medicacao/prescrever', { ...prandial, esquemaInsulina: ESQUEMA, forcarDuplicacao: true, justificativaDuplicacao: 'A correção anterior vai ser suspensa hoje.' });
    expect(p.status).toBe(201);

    const enf = await entrar(ctx, '00003');
    expect((await enf.pedido('POST', '/glicemias', { doenteId: d.doenteId, valor: 231, momento: 'pre_jantar' })).status).toBe(201);
    expect((await enf.pedido('GET', `/glicemias/dose-insulina/${p.json.id}`)).json).toMatchObject({ unidades: 10, fixa: 6, correcao: 4, regime: 'prandial' });
    expect((await enf.pedido('GET', `/glicemias/dose-insulina/${p.json.id}?semRefeicao=1`)).json).toMatchObject({ unidades: 4, fixa: 0 });
    expect((await enf.pedido('GET', `/glicemias/dose-insulina/${b.json.id}`)).json).toMatchObject({ unidades: 20, regime: 'basal' });
    const errada = await enf.pedido('POST', `/medicacao/${p.json.id}/administrar`, { doenteId: d.doenteId, atestadoPeloEnfermeiro: true, dose: '6 UI' });
    expect([errada.status, errada.json.message]).toEqual([409, expect.stringMatching(/DOSE_ESQUEMA.*10 UI/)]);

    const mar = (await enf.pedido('GET', '/medicacao/mar')).json.find((l: any) => l.id === p.json.id);
    if (mar) expect(mar).toMatchObject({ dose: '6 UI + correção', insulina: { regime: 'prandial', unidades: 6 } });
  });

  it('hipoglicemia de 48: alerta crítico à equipa, protocolo 15/15, tarefa aos 15 min e conta no indicador', async () => {
    const enf = await entrar(ctx, '00003');
    const r = await enf.pedido('POST', '/glicemias', { doenteId: d.doenteId, valor: 48, momento: 'madrugada' });
    expect(r.status).toBe(201);
    expect(r.json.alerta).toMatchObject({ tipo: 'hipoglicemia', grave: true });
    expect(r.json.protocolo.length).toBe(4);
    const { rows: [a] } = await ctx.bd.query(`SELECT severidade, urgencia FROM alertas_clinicos WHERE "doenteId" = $1 AND tipo = 'hipoglicemia'`, [d.doenteId]);
    expect(a).toEqual({ severidade: 4, urgencia: true });
    const { rows: [t] } = await ctx.bd.query(`SELECT prioridade, estado, EXTRACT(EPOCH FROM (prazo - now()))/60 AS min FROM tarefas WHERE "doenteId" = $1 AND descricao LIKE 'Reavaliar glicemia%'`, [d.doenteId]);
    expect(t).toMatchObject({ prioridade: 'urgente', estado: 'pendente' });
    expect(Number(t.min)).toBeGreaterThan(13);

    const lista = await enf.pedido('GET', `/glicemias/doente/${d.doenteId}`);
    expect(lista.json.map((g: any) => g.valor)).toEqual([48, 231, 231]);

    const ind = await (await entrar(ctx, '00013')).pedido('GET', '/glicemias/indicadores?dias=1');
    expect(ind.status).toBe(200);
    expect(ind.json.hipoglicemiasGraves).toBeGreaterThanOrEqual(1);
    // Uma conta sem acesso ao doente não regista glicemias nele.
    expect((await (await entrar(ctx, '00006')).pedido('POST', '/glicemias', { doenteId: d.doenteId, valor: 100, momento: 'jejum' })).status).toBe(403);
  });
});
