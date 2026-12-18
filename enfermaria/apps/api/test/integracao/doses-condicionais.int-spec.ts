import { randomUUID } from 'crypto';
import { arrancar, parar, entrar, criarDoenteInternado, idDe, Contexto, DoenteFixture } from './app-teste';

/** CLI-06 — dose condicional e toma em perfusão curta: prescrição → MAR → administração → balanço. */
describe('integração: doses condicionais e perfusões curtas (CLI-06)', () => {
  let ctx: Contexto;
  let d: DoenteFixture;
  const escala = randomUUID();
  const certos = () => ({ doenteId: d.doenteId, atestadoPeloEnfermeiro: true });
  const prescrever = async (corpo: object) => (await entrar(ctx, '00013')).pedido('POST', '/medicacao/prescrever', { doenteId: d.doenteId, ...corpo });
  const validar = async (id: string) => expect((await (await entrar(ctx, '00006')).pedido('PATCH', `/medicacao/${id}/validar`, {})).status).toBe(200);

  beforeAll(async () => {
    ctx = await arrancar();
    d = await criarDoenteInternado(ctx, ['00003', '00013']);
    expect((await (await entrar(ctx, '00003')).pedido('POST', `/alergias/${d.doenteId}/avaliacao`, { estado: 'sem_alergias_conhecidas' })).status).toBe(201);
    // O MAR mostra os doentes da escala: todos os turnos de ontem a amanhã, para a hora do teste não contar.
    const autor = await idDe(ctx, '00015');
    await ctx.bd.query(`INSERT INTO escalas (id, mes, ano, servico, "criadaPorId") VALUES ($1, 1, 2099, $2, $3)`, [escala, `CLI06-${escala.slice(0, 6)}`, autor]);
    for (const desvio of [-1, 0, 1]) for (const tipo of ['manha', 'tarde', 'noite']) {
      const turno = randomUUID();
      await ctx.bd.query(`INSERT INTO horarios_turno (id, tipo, data, "escalId") VALUES ($1, $2, now() + ($3 || ' day')::interval, $4)`, [turno, tipo, String(desvio), escala]);
      await ctx.bd.query(`INSERT INTO atribuicoes_horario_turno (id, "horarioTurnoId", "doenteId", "utilizadorId", "atribuidoPorId") VALUES ($1, $2, $3, $4, $5)`,
        [randomUUID(), turno, d.doenteId, await idDe(ctx, '00003'), autor]);
    }
  });
  afterAll(async () => {
    // A base é comum a todos os ficheiros: sem isto, o doente contava na "carga do turno" de outro teste.
    await ctx?.bd.query('DELETE FROM escalas WHERE id = $1', [escala]);
    await parar(ctx);
  });

  it('"não dar se FC < 50": sem medição pede-a, com 45 exige justificação, com 70 dá-se', async () => {
    const base = { nome: 'Bisoprolol', dose: '5 mg', via: 'oral', frequencia: 'SOS', intervaloMinimoH: 1 };
    const fc = { tipo: 'nao_dar_se', parametro: 'pulso', operador: '<', valor: 50 };
    expect((await prescrever({ ...base, condicoes: [{ ...fc, valor: 5 }] })).status).toBe(400);
    expect((await prescrever({ ...base, condicoes: [{ ...fc, parametro: 'humor' }] })).status).toBe(400);
    const p = await prescrever({ ...base, condicoes: [fc] });
    expect(p.status).toBe(201);
    await validar(p.json.id);

    const enf = await entrar(ctx, '00003');
    const dar = (extra = {}) => enf.pedido('POST', `/medicacao/${p.json.id}/administrar`, { ...certos(), ...extra });
    const sem = await dar();
    expect([sem.status, sem.json.message]).toEqual([409, expect.stringMatching(/^CONDICAO:.*sem registo/)]);
    expect((await enf.pedido('POST', `/sinais-vitais/${d.doenteId}`, { pulso: 45 })).status).toBe(201);
    expect((await dar()).json.message).toMatch(/último valor 45 bpm/);
    const mar = await enf.pedido('GET', '/medicacao/mar');
    expect(mar.json.find((l: { id: string }) => l.id === p.json.id).avaliacaoCondicoes).toMatchObject({ podeDar: false, condicoes: [{ medido: 45, resultado: 'impede' }] });
    expect((await dar({ justificacaoCondicao: 'Cardiologia contactada, dar na mesma' })).status).toBe(201);
    const { rows: [r] } = await ctx.bd.query(`SELECT "justificacaoCondicao" AS j, "condicoesAvaliadas" AS c FROM registos_medicacao WHERE "medicacaoId" = $1`, [p.json.id]);
    expect(r).toMatchObject({ j: 'Cardiologia contactada, dar na mesma', c: [{ parametro: 'pulso', medido: 45 }] });

    expect((await enf.pedido('POST', `/sinais-vitais/${d.doenteId}`, { pulso: 70 })).status).toBe(201);
    expect((await dar({ justificacaoSOS: 'Segunda toma pedida pelo médico' })).status).toBe(201);
  });

  it('antibiótico em 100 mL, 30 min: ritmo calculado, MAR com a diluição e volume no balanço', async () => {
    const infusao = { solucao: 'Cloreto de sódio 0,9%', volumeMl: 100, duracaoMin: 30, acesso: 'periferico' };
    const ceft = { nome: 'Ceftriaxona', dose: '1 g', via: 'iv', frequencia: '1x/dia' };
    expect((await prescrever({ ...ceft, via: 'oral', infusao })).status).toBe(400);
    expect((await prescrever({ ...ceft, infusao: { ...infusao, duracaoMin: 0 } })).status).toBe(400);
    const p = await prescrever({ ...ceft, infusao });
    expect([p.status, p.json.infusao.ritmoMlH]).toEqual([201, 200]);
    await validar(p.json.id);

    const enf = await entrar(ctx, '00003');
    const linha = (await enf.pedido('GET', '/medicacao/mar')).json.find((l: { id: string }) => l.id === p.json.id);
    expect(linha.infusao).toMatchObject({ volumeMl: 100, duracaoMin: 30, ritmoMlH: 200 });
    const demais = await enf.pedido('POST', `/medicacao/${p.json.id}/administrar`, { ...certos(), volumeInfundidoMl: 150 });
    expect(demais.status).toBe(400);
    const { rows: nada } = await ctx.bd.query(`SELECT id FROM registos_medicacao WHERE "medicacaoId" = $1`, [p.json.id]);
    expect(nada).toHaveLength(0); // a recusa desfaz também a administração
    expect((await enf.pedido('POST', `/medicacao/${p.json.id}/administrar`, certos())).status).toBe(201);
    const { rows } = await ctx.bd.query(
      `SELECT b.quantidade, b.categoria FROM balancos_hidricos b JOIN registos_medicacao r ON r.id = b."registoMedicacaoId" WHERE r."medicacaoId" = $1`, [p.json.id]);
    expect(rows).toEqual([{ quantidade: 100, categoria: 'soro_iv' }]);
  });

  it('a proposta de enfermagem em SOS guarda o intervalo mínimo e o máximo diário', async () => {
    const p = await (await entrar(ctx, '00003')).pedido('POST', '/medicacao/propor', { doenteId: d.doenteId, nome: 'Metoclopramida', dose: '10 mg', via: 'oral', frequencia: 'SOS', intervaloMinimoH: 8, maxDosesDia: 3 });
    expect(p.status).toBe(201);
    const { rows } = await ctx.bd.query(`SELECT "intervaloMinimoH" AS i, "maxDosesDia" AS m FROM medicacoes WHERE id = $1`, [p.json.id]);
    expect(rows).toEqual([{ i: 8, m: 3 }]);
  });
});
