import { randomUUID } from 'node:crypto';
import { arrancar, parar, entrar, criarDoenteInternado, Contexto, DoenteFixture } from './app-teste';

/**
 * Revisão da equipa (14/12) — QA-01, QA-07, QA-10 e SEC-01, contra a BD real.
 *
 * - QA-01: acusar um alerta pára a escalação; o TI e o operacional acusavam a sépsis de qualquer
 *   doente. Agora só médico/enfermeiro com acesso ao doente.
 * - QA-07: a lista de doentes era por exclusão e entregava diagnóstico e decisão de não reanimar
 *   ao operacional e aos técnicos (que recebem 403 na ficha).
 * - SEC-01/QA-10: listagens sem `@Roles` (camas, IACS, bloco, sala de espera, interconsultas
 *   pendentes) abertas a qualquer conta.
 */
describe('integração: acessos a alertas e listagens (QA-01, QA-07, SEC-01)', () => {
  let ctx: Contexto;
  let d: DoenteFixture;

  const novoAlerta = async () => {
    const id = randomUUID();
    await ctx.bd.query(
      `INSERT INTO alertas_clinicos (id, "doenteId", tipo, mensagem, severidade, urgencia) VALUES ($1, $2, 'sepsis', 'ALERTA SÉPSIS (integração)', 4, true)`,
      [id, d.doenteId],
    );
    return id;
  };
  const acusado = async (id: string) =>
    (await ctx.bd.query('SELECT lido, "acusadoPorId" FROM alertas_clinicos WHERE id = $1', [id])).rows[0];

  beforeAll(async () => {
    ctx = await arrancar();
    d = await criarDoenteInternado(ctx, ['00003']);
  });
  afterAll(async () => { await parar(ctx); });

  it('QA-01: TI, operacional e administrativo não acusam alertas; o alerta continua por acusar', async () => {
    const id = await novoAlerta();
    for (const n of ['00009', '00008', '00007', '00005']) {
      const s = await entrar(ctx, n);
      expect([n, (await s.pedido('PATCH', `/alertas/${id}/acusar`)).status]).toEqual([n, 403]);
    }
    expect(await acusado(id)).toMatchObject({ lido: false, acusadoPorId: null });
  });

  it('QA-01: o enfermeiro atribuído acusa', async () => {
    const id = await novoAlerta();
    const enf = await entrar(ctx, '00003');
    expect((await enf.pedido('PATCH', `/alertas/${id}/acusar`)).status).toBe(200);
    expect((await acusado(id)).acusadoPorId).not.toBeNull();
  });

  it('QA-07: operacional e técnicos recebem a lista de doentes sem campos clínicos', async () => {
    for (const n of ['00008', '00005', '00016', '00017']) {
      const s = await entrar(ctx, n);
      const r = await s.pedido('GET', '/doentes?limit=100');
      if (r.status === 403) continue;
      expect([n, r.status]).toEqual([n, 200]);
      for (const doente of r.json.data) {
        expect([n, doente.diagnosticoPrincipal, doente.decisaoNaoReanimar, doente.grupoSanguineo])
          .toEqual([n, undefined, undefined, undefined]);
      }
    }
  });

  it('SEC-01/QA-10: listagens com dados de doentes recusadas a papéis não clínicos', async () => {
    const rotas = ['/camas', '/iacs/culturas', '/iacs/surtos', '/iacs/dashboard', '/bloco/agenda', '/bloco/salas/status', '/sala-espera', '/interconsultas/pendentes'];
    for (const n of ['00009', '00008', '00017']) {
      const s = await entrar(ctx, n);
      for (const rota of rotas) {
        expect([n, rota, (await s.pedido('GET', rota)).status]).toEqual([n, rota, 403]);
      }
    }
  });

  it('SEC-01: quem trabalha com camas continua a vê-las; o administrativo sem o diagnóstico', async () => {
    const enf = await entrar(ctx, '00003');
    const rEnf = await enf.pedido('GET', '/camas');
    expect(rEnf.status).toBe(200);
    expect(rEnf.json.find((c: any) => c.id === d.camaId)?.doente?.diagnosticoPrincipal).toBe('Pneumonia');

    const adm = await entrar(ctx, '00007');
    const rAdm = await adm.pedido('GET', '/camas');
    expect(rAdm.status).toBe(200);
    const cama = rAdm.json.find((c: any) => c.id === d.camaId);
    expect(cama?.doente?.id).toBe(d.doenteId);
    expect(cama?.doente?.diagnosticoPrincipal).toBeUndefined();

    const med = await entrar(ctx, '00002');
    expect((await med.pedido('GET', '/interconsultas/pendentes')).status).toBe(200);
    expect((await med.pedido('GET', '/iacs/culturas')).status).toBe(200);
  });
});
