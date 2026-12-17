import { randomUUID } from 'crypto';
import { arrancar, parar, entrar, idDe, criarDoenteInternado, Contexto, DoenteFixture } from './app-teste';
import { EscalacaoAlertasService } from '../../src/app/alertas/escalacao-alertas.service';

/**
 * CLI-01 (revisão da equipa, 14/12) — resultados críticos do laboratório pelo HL7, de ponta a ponta:
 * alerta à equipa (sem IA), confirmação de leitura, escalada sem confirmação, microbiologia
 * textual guardada e o pedido fechado pelo OBR.
 */
describe('integração: resultados críticos do laboratório (CLI-01)', () => {
  let ctx: Contexto;
  let d: DoenteFixture;
  let exameId: string;
  const his = `LAB${Date.now()}`;

  beforeAll(async () => {
    ctx = await arrancar();
    d = await criarDoenteInternado(ctx, ['00003']);
    await ctx.bd.query(`UPDATE doentes SET "identificadorHis" = $1 WHERE id = $2`, [his, d.doenteId]);
    exameId = randomUUID();
    await ctx.bd.query(`INSERT INTO exames (id, "doenteId", "solicitadoPorId", tipo, descricao) VALUES ($1, $2, $3, 'analise_clinica', 'Ionograma e hemocultura')`,
      [exameId, d.doenteId, await idDe(ctx, '00013')]);
  });
  afterAll(async () => { await parar(ctx); });

  const oru = (ctl: string, ...seg: string[]) => fetch(`${ctx.url}/hl7/receive`, {
    method: 'POST', headers: { 'Content-Type': 'text/plain', 'x-hl7-token': 'token-hl7-de-integracao' },
    body: [`MSH|^~\\&|LAB|HOSP|CURASPHERE|HOSP|20261216030000||ORU^R01|${ctl}|P|2.5`, `PID|1||${his}^^^HIS^PI||Doente^Lab`, ...seg].join('\r'),
  }).then(async (r) => ({ status: r.status, json: (await r.json()) as any }));

  it('K+ 7,1 e hemocultura positiva às 03:00 → alertas críticos à equipa; o pedido fecha', async () => {
    const r = await oru('L1',
      `OBR|1|${exameId}|L-889|ION^Ionograma|||||||||||||||||||||F`,
      'OBX|1|NM|2823-3^Potássio||7,1|mmol/L|3.5-5.1|H',
      'OBX|2|ST|600-7^Hemocultura||Staphylococcus aureus isolado||||||F',
      'OBX|3|NM|2951-2^Sódio||139|mmol/L|135-145|N');
    expect(r.json).toMatchObject({ processado: true });
    expect(r.json.efeito).toMatch(/3 resultado.*2 crítico.*1 pedido/);

    const res = await ctx.bd.query(`SELECT parametro, valor, "valorTexto", critico FROM resultados_analise WHERE "doenteId" = $1 ORDER BY parametro`, [d.doenteId]);
    expect(res.rows).toEqual([
      { parametro: 'Hemocultura', valor: null, valorTexto: 'Staphylococcus aureus isolado', critico: true },
      { parametro: 'Potássio', valor: 7.1, valorTexto: null, critico: true },
      { parametro: 'Sódio', valor: 139, valorTexto: null, critico: false },
    ]);
    const alertas = await ctx.bd.query(`SELECT tipo, severidade, urgencia FROM alertas_clinicos WHERE "doenteId" = $1 ORDER BY tipo`, [d.doenteId]);
    expect(alertas.rows).toEqual([
      { tipo: 'lab_critico', severidade: 4, urgencia: true },
      { tipo: 'micro_positiva', severidade: 4, urgencia: true },
    ]);
    const avisados = await ctx.bd.query(
      `SELECT DISTINCT u."numeroFuncionario" n FROM notificacoes_inapp x JOIN utilizadores u ON u.id = x."utilizadorId" WHERE x.corpo LIKE '%Potássio%' AND x."dadosExtra"->>'doenteId' = $1`, [d.doenteId]);
    expect(avisados.rows.map((l) => l.n)).toContain('00003');
    const exame = await ctx.bd.query(`SELECT estado, resultado FROM exames WHERE id = $1`, [exameId]);
    expect(exame.rows[0]).toMatchObject({ estado: 'resultado_disponivel', resultado: expect.stringContaining('Potássio: 7.1 mmol/L') });
  });

  it('confirmar a leitura ("li e atuei") conta no indicador; sem confirmação, sobe à chefia', async () => {
    const { rows: [lab] } = await ctx.bd.query(`SELECT id FROM alertas_clinicos WHERE "doenteId" = $1 AND tipo = 'lab_critico'`, [d.doenteId]);
    const enf = await entrar(ctx, '00003');
    expect((await enf.pedido('PATCH', `/alertas/${lab.id}/acusar`, {})).status).toBe(200);

    const { rows: [micro] } = await ctx.bd.query(
      `UPDATE alertas_clinicos SET "criadoEm" = now() - interval '40 minutes' WHERE "doenteId" = $1 AND tipo = 'micro_positiva' RETURNING id`, [d.doenteId]);
    await ctx.bd.query(`DELETE FROM cron_locks WHERE nome LIKE '%escalar-alertas%'`);
    await ctx.app.get(EscalacaoAlertasService, { strict: false }).escalarAlertasNaoRespondidos();
    expect((await ctx.bd.query('SELECT "escaladoEm" FROM alertas_clinicos WHERE id = $1', [micro.id])).rows[0].escaladoEm).not.toBeNull();

    const med = await entrar(ctx, '00013');
    const ind = await med.pedido('GET', '/alertas/indicadores/resultados-criticos?dias=1');
    expect(ind.status).toBe(200);
    expect(ind.json.confirmados).toBeGreaterThanOrEqual(1);
    expect(ind.json.escalados).toBeGreaterThanOrEqual(1);
    expect(ind.json.minutosAteConfirmacao.mediana).not.toBeNull();
  });
});
