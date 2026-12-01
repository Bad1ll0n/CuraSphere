import { randomUUID } from 'crypto';
import { arrancar, parar, entrar, idDe, Contexto } from './app-teste';

/**
 * A mesma pessoa não pode ficar, no mesmo turno, em duas escalas (geral e de serviço, ou de dois
 * serviços): ao acrescentar, ao editar, ao gerar e ao trocar, contra a BD real.
 */
describe('integração: a mesma pessoa não fica em duas escalas no mesmo turno', () => {
  let ctx: Contexto;
  let chefe: Awaited<ReturnType<typeof entrar>>;
  let ana: string, rui: string;
  const mes = 5, ano = 2032; // um mês sem escalas de outros testes
  const A = `INT-REP-A-${Date.now()}`;
  const B = `INT-REP-B-${Date.now()}`;
  const escala: Record<string, string> = {};
  const pessoal: string[] = [];
  const dia = (n: number) => `${ano}-05-${String(n).padStart(2, '0')}`;

  beforeAll(async () => {
    ctx = await arrancar();
    chefe = await entrar(ctx, '00015');
    ana = await idDe(ctx, '00003');
    rui = await idDe(ctx, '00004');
    for (const s of ['', A]) {
      const r = await chefe.pedido('POST', '/horarios', { mes, ano, servico: s });
      expect(r.status).toBe(201);
      escala[s] = r.json.id;
    }
  });
  afterAll(async () => {
    await ctx?.bd.query('DELETE FROM pedidos_troca_turno WHERE "turnoId" IN (SELECT t.id FROM horarios_turno t JOIN escalas e ON e.id = t."escalId" WHERE e.mes = $1 AND e.ano = $2)', [mes, ano]);
    await ctx?.bd.query('DELETE FROM escalas WHERE mes = $1 AND ano = $2', [mes, ano]);
    await ctx?.bd.query('DELETE FROM utilizadores WHERE id = ANY($1)', [pessoal]);
    await parar(ctx);
  });

  const juntar = (s: string, n: number, tipo: string, ...ids: string[]) =>
    chefe.pedido('POST', `/horarios/${escala[s]}/turno`, { tipo, data: dia(n), profissionaisIds: ids });
  const pessoasDe = async (turnoId: string) =>
    (await ctx.bd.query('SELECT "utilizadorId" u FROM horarios_turno_profissionais WHERE "horarioTurnoId" = $1 ORDER BY 1', [turnoId])).rows.map((l) => l.u);
  /** Um repetido antigo, posto diretamente na base (a API já não o deixa criar). */
  const porDireto = (turnoId: string, id: string) =>
    ctx.bd.query('INSERT INTO horarios_turno_profissionais ("horarioTurnoId", "utilizadorId") VALUES ($1, $2)', [turnoId, id]);

  it('acrescentar: recusa o mesmo turno noutra escala e diz em qual; outro turno ou outra pessoa pode', async () => {
    expect((await juntar('', 10, 'manha', ana)).status).toBe(201);
    const r = await juntar(A, 10, 'manha', ana, rui);
    expect(r.status).toBe(400);
    expect(JSON.stringify(r.json)).toContain('(escala geral)');
    expect(JSON.stringify(r.json)).toContain('10/05/2032');
    expect((await juntar(A, 10, 'tarde', ana)).status).toBe(201);
    expect((await juntar(A, 10, 'manha', rui)).status).toBe(201);
  });

  it('editar: recusa juntar a pessoa ou mudar para o turno repetido, e não altera nada', async () => {
    expect((await juntar('', 11, 'manha', ana)).status).toBe(201);
    const t = (await juntar(A, 11, 'manha', rui)).json.id;
    expect((await chefe.pedido('PATCH', `/horarios/turno/${t}`, { profissionaisIds: [rui, ana] })).status).toBe(400);
    expect(await pessoasDe(t)).toEqual([rui]);

    const tarde = (await juntar(A, 11, 'tarde', ana)).json.id;
    await ctx.bd.query('DELETE FROM horarios_turno WHERE id = $1', [t]); // livre em A; a Ana está de manhã na geral
    expect((await chefe.pedido('PATCH', `/horarios/turno/${tarde}`, { tipo: 'manha' })).status).toBe(400);
    expect((await ctx.bd.query('SELECT tipo FROM horarios_turno WHERE id = $1', [tarde])).rows[0].tipo).toBe('tarde');
  });

  it('um repetido antigo não impede editar o resto do turno', async () => {
    expect((await juntar('', 12, 'manha', ana)).status).toBe(201);
    const t = (await juntar(A, 12, 'manha', rui)).json.id;
    await porDireto(t, ana);
    expect((await chefe.pedido('PATCH', `/horarios/turno/${t}`, { tipo: 'manha', profissionaisIds: [ana] })).status).toBe(200);
    expect(await pessoasDe(t)).toEqual([ana]);
  });

  it('dois pedidos em simultâneo, um por escala: só um fica', async () => {
    const r = await Promise.all([juntar('', 13, 'noite', ana), juntar(A, 13, 'noite', ana)]);
    expect(r.filter((x) => x.status === 201)).toHaveLength(1);
    expect([400, 409]).toContain(r.find((x) => x.status !== 201)?.status);
    const n = await ctx.bd.query(
      `SELECT count(*)::int n FROM horarios_turno_profissionais p JOIN horarios_turno t ON t.id = p."horarioTurnoId" WHERE p."utilizadorId" = $1 AND t.tipo = 'noite' AND t.data::date = $2`,
      [ana, dia(13)]);
    expect(n.rows[0].n).toBe(1);
  });

  it('gerar: conta os turnos das outras escalas e indica o que ficou por preencher', async () => {
    for (let i = 0; i < 2; i++) {
      const id = randomUUID();
      pessoal.push(id);
      await ctx.bd.query(
        `INSERT INTO utilizadores (id, "numeroFuncionario", nome, "passwordHash", role, unidade, competencias, "atualizadoEm") VALUES ($1, $2, $3, 'x', 'enfermeiro', $4, '{}', now())`,
        [id, `R${randomUUID().slice(0, 10)}`, `Enf ${B} ${i}`, B]);
    }
    expect((await juntar('', 20, 'manha', ...pessoal)).status).toBe(201);
    const g = await chefe.pedido('POST', '/horarios/gerar-automatico', { mes, ano, servico: B });
    expect(g.status).toBe(201);
    expect(g.json.turnosCriados).toBeGreaterThan(0);
    expect(g.json.faltas).toEqual(expect.arrayContaining([expect.objectContaining({ data: dia(20), tipo: 'manha', motivo: 'enfermeiro: 0 de 2' })]));
    const turnos = await ctx.bd.query(
      `SELECT p."utilizadorId" u, t.data::date::text d, t.tipo FROM horarios_turno_profissionais p JOIN horarios_turno t ON t.id = p."horarioTurnoId" WHERE p."utilizadorId" = ANY($1)`, [pessoal]);
    const porDia = turnos.rows.map((l) => `${l.u}_${l.d}`);
    expect(new Set(porDia).size).toBe(porDia.length); // um turno por dia, somando as escalas
    // Descanso: quem está de manhã a 20 na geral não faz a noite de 19 em B.
    expect(turnos.rows.filter((l) => l.d === dia(19) && l.tipo === 'noite')).toEqual([]);
  });

  it('troca: recusa o pedido e, se a pessoa for escalada entretanto, a aprovação', async () => {
    const enfA = await entrar(ctx, '00003');
    const enfB = await entrar(ctx, '00004');
    const livre = (await juntar('', 25, 'manha', ana)).json.id;
    const ocupado = (await juntar('', 26, 'manha', ana)).json.id;
    expect((await juntar(A, 26, 'manha', rui)).status).toBe(201);

    const recusado = await enfA.pedido('POST', '/trocas', { turnoId: ocupado, destinatarioId: rui });
    expect(recusado.status).toBe(400);
    expect(JSON.stringify(recusado.json)).toContain(`escala ${A}`);

    const p = await enfA.pedido('POST', '/trocas', { turnoId: livre, destinatarioId: rui });
    expect(p.status).toBe(201);
    expect((await enfB.pedido('PATCH', `/trocas/${p.json.id}/responder`, { aceitar: true })).status).toBe(200);
    const entretanto = (await juntar(A, 25, 'manha', rui)).json.id;
    // A Ana é a única do turno, logo é quem aprova.
    expect((await enfA.pedido('PATCH', `/trocas/${p.json.id}/aprovar`, { aprovar: true })).status).toBe(400);
    expect(await pessoasDe(livre)).toEqual([ana]);

    expect((await chefe.pedido('DELETE', `/horarios/turno/${entretanto}`)).status).toBe(200);
    expect((await enfA.pedido('PATCH', `/trocas/${p.json.id}/aprovar`, { aprovar: true })).status).toBe(200);
    expect(await pessoasDe(livre)).toEqual([rui]);
  });
});
