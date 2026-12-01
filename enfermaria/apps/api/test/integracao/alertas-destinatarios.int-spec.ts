import { randomUUID } from 'crypto';
import { arrancar, parar, entrar, idDe, criarDoenteInternado, Contexto } from './app-teste';
import { turnoEmCurso } from '../../src/app/common/clinico/turno-em-curso';
import { EscalacaoAlertasService } from '../../src/app/alertas/escalacao-alertas.service';

/**
 * Quem recebe os alertas clínicos quando os doentes estão atribuídos só pela ESCALA
 * (`atribuicoes_horario_turno`), sem turno aberto à mão. Os enfermeiros só eram procurados em
 * `atribuicoes_doente`: com a tabela vazia, o alerta ia para o médico e mais ninguém.
 */
describe('integração: destinatários dos alertas clínicos com atribuições só pela escala', () => {
  let ctx: Contexto;
  const escalas: string[] = [];

  beforeAll(async () => {
    ctx = await arrancar();
    // Sem turnos abertos à mão (os outros ficheiros criam os seus).
    await ctx.bd.query(`UPDATE turnos SET "dataFim" = now() - interval '1 minute' WHERE "dataFim" > now()`);
  });
  afterAll(async () => {
    // A base é comum a todos os ficheiros e a ordem varia: estas atribuições no turno em curso
    // contavam na "carga do turno" de outro ficheiro. Apagar a escala apaga os turnos e atribuições.
    await ctx?.bd.query('DELETE FROM escalas WHERE id = ANY($1)', [escalas]);
    await parar(ctx);
  });

  /** Doente internado, atribuído a estas contas no turno de escala em curso (mais `dias`). */
  async function doenteNaEscala(contas: string[], dias = 0): Promise<string> {
    const { doenteId, turnoId } = await criarDoenteInternado(ctx);
    await ctx.bd.query('DELETE FROM turnos WHERE id = $1', [turnoId]);
    await atribuir(doenteId, contas, dias);
    return doenteId;
  }

  async function atribuir(doenteId: string, contas: string[], dias = 0): Promise<void> {
    const { tipo, data } = turnoEmCurso();
    const dia = new Date(data.gte.getTime() + dias * 86_400_000);
    const chefe = await idDe(ctx, '00015');
    const escalaId = randomUUID(), horarioId = randomUUID();
    escalas.push(escalaId);
    await ctx.bd.query(`INSERT INTO escalas (id, mes, ano, servico, "criadaPorId") VALUES ($1, $2, $3, $4, $5)`,
      [escalaId, dia.getUTCMonth() + 1, dia.getUTCFullYear(), `INT-${escalaId.slice(0, 8)}`, chefe]);
    await ctx.bd.query(`INSERT INTO horarios_turno (id, tipo, data, "escalId") VALUES ($1, $2::"TipoTurno", $3, $4)`,
      [horarioId, tipo, dia.toISOString().replace('Z', ''), escalaId]);
    for (const n of contas) {
      await ctx.bd.query(
        `INSERT INTO atribuicoes_horario_turno (id, "horarioTurnoId", "doenteId", "utilizadorId", "atribuidoPorId") VALUES ($1, $2, $3, $4, $5)`,
        [randomUUID(), horarioId, doenteId, await idDe(ctx, n), chefe],
      );
    }
  }

  /** Contas com notificação deste doente. O envio não é aguardado pela API: espera até haver alguma. */
  async function avisados(doenteId: string, titulo = '%'): Promise<string[]> {
    for (let i = 0; i < 25; i++) {
      const r = await ctx.bd.query(
        `SELECT DISTINCT u."numeroFuncionario" n FROM notificacoes_inapp x JOIN utilizadores u ON u.id = x."utilizadorId"
          WHERE x."dadosExtra"->>'doenteId' = $1 AND x.titulo LIKE $2 ORDER BY 1`, [doenteId, titulo]);
      if (r.rows.length) {
        if (i > 0) return r.rows.map((l) => l.n);
        await new Promise((ok) => setTimeout(ok, 500)); // dá tempo às restantes
        continue;
      }
      await new Promise((ok) => setTimeout(ok, 200));
    }
    return [];
  }

  // O protocolo de sépsis avisa todos os médicos, por outro caminho: aqui só conta o alerta clínico.
  const CLINICO = '%Alerta Clínico%';
  const GRAVES = { frequenciaRespiratoria: 24, saturacaoO2: 93, o2Suplementar: true, temperatura: 38.6, pressaoSistolica: 102, pressaoDiastolica: 60, pulso: 114, avpu: 'A' };

  it('sinais vitais graves: avisa o enfermeiro e o médico do turno, e não o auxiliar nem quem só está escalado para depois', async () => {
    const doenteId = await doenteNaEscala(['00003', '00002', '00004']);
    await atribuir(doenteId, ['00014', '00012'], 7);
    const enf = await entrar(ctx, '00003');
    const r = await enf.pedido('POST', `/sinais-vitais/${doenteId}`, GRAVES);
    expect({ status: r.status, erro: r.json?.message }).toEqual({ status: 201, erro: undefined });
    expect(r.json.news2).toBeGreaterThanOrEqual(7);
    expect(await avisados(doenteId, CLINICO)).toEqual(['00002', '00003']);
  });

  it('sem enfermeiro atribuído, avisa também a chefia (antes ficava só o médico)', async () => {
    const doenteId = await doenteNaEscala(['00002']);
    const med = await entrar(ctx, '00002');
    expect((await med.pedido('POST', `/sinais-vitais/${doenteId}`, GRAVES)).status).toBe(201);
    expect(await avisados(doenteId, CLINICO)).toEqual(['00002', '00015']);
  });

  it('SOS: a notificação chega também ao enfermeiro do doente e à chefia', async () => {
    const doenteId = await doenteNaEscala(['00003', '00002']);
    const med = await entrar(ctx, '00002');
    expect((await med.pedido('POST', `/alertas/${doenteId}/sos`)).status).toBe(201);
    expect(await avisados(doenteId, '%SOS%')).toEqual(expect.arrayContaining(['00002', '00003', '00015']));
  });

  it('alerta urgente sem resposta há mais de 30 minutos: avisa a chefia mesmo sem turno aberto à mão', async () => {
    const doenteId = await doenteNaEscala(['00003']);
    const id = randomUUID();
    await ctx.bd.query(
      `INSERT INTO alertas_clinicos (id, "doenteId", tipo, mensagem, severidade, urgencia, "criadoEm") VALUES ($1, $2, 'news2_critico', 'NEWS2 9', 4, true, now() - interval '40 minutes')`,
      [id, doenteId],
    );
    await ctx.bd.query(`DELETE FROM cron_locks WHERE nome LIKE '%escalar-alertas%'`);
    await ctx.bd.query(`DELETE FROM notificacoes_inapp WHERE titulo LIKE '%Escalação%'`);
    await ctx.app.get(EscalacaoAlertasService, { strict: false }).escalarAlertasNaoRespondidos();
    expect((await ctx.bd.query('SELECT "escaladoEm" FROM alertas_clinicos WHERE id = $1', [id])).rows[0].escaladoEm).not.toBeNull();
    const r = await ctx.bd.query(
      `SELECT DISTINCT u."numeroFuncionario" n FROM notificacoes_inapp x JOIN utilizadores u ON u.id = x."utilizadorId" WHERE x.titulo LIKE '%Escalação%'`);
    expect(r.rows.map((l) => l.n)).toContain('00015');
  });
});
