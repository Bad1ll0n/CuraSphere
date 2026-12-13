import { randomUUID } from 'crypto';
import { arrancar, parar, entrar, criarDoenteInternado, Contexto, DoenteFixture } from './app-teste';
import { IdempotenciaStore, TTL_EM_CURSO_MS } from '../../src/app/common/infra/idempotencia.store';

/**
 * Ponto 4: a Idempotency-Key vive na BD. A integração corre sem Redis — é precisamente o cenário em
 * que, antes, o reenvio da fila gravava o registo clínico duas vezes.
 */
describe('integração: Idempotency-Key guardada na BD (sem Redis)', () => {
  let ctx: Contexto;
  let d: DoenteFixture;
  let store: IdempotenciaStore;

  beforeAll(async () => {
    ctx = await arrancar();
    d = await criarDoenteInternado(ctx, ['00003']);
    store = ctx.app.get(IdempotenciaStore);
  });
  afterAll(async () => {
    await ctx?.bd.query(`DELETE FROM chaves_idempotencia WHERE chave LIKE 'teste-int:%'`);
    await parar(ctx);
  });

  it('o reenvio com a mesma chave devolve a mesma resposta e não grava outra vez', async () => {
    const enf = await entrar(ctx, '00003');
    const chave = randomUUID();
    const corpo = { pulso: 82, medidoEm: new Date().toISOString() };

    const a = await enf.pedido('POST', `/sinais-vitais/${d.doenteId}`, corpo, { 'Idempotency-Key': chave });
    const b = await enf.pedido('POST', `/sinais-vitais/${d.doenteId}`, corpo, { 'Idempotency-Key': chave });

    expect(a.status).toBe(201);
    expect(b.status).toBe(201);
    expect(b.json.id).toBe(a.json.id);
    const n = await ctx.bd.query('SELECT count(*)::int AS n FROM sinais_vitais WHERE "doenteId" = $1', [d.doenteId]);
    expect(n.rows[0].n).toBe(1);
    // Infra: a tabela não tem trigger de auditoria (copiava o corpo para o trilho imutável).
    const t = await ctx.bd.query(
      `SELECT count(*)::int AS n FROM information_schema.triggers WHERE event_object_table = 'chaves_idempotencia'`,
    );
    expect(t.rows[0].n).toBe(0);
  });

  it('dois pedidos em simultâneo com a mesma chave: só um reserva', async () => {
    const chave = `teste-int:${randomUUID()}`;
    const r = await Promise.all(Array.from({ length: 8 }, () => store.reservar(chave)));
    expect(r.filter((x) => x === 'nova')).toHaveLength(1);
    expect(r.filter((x) => x === 'existe')).toHaveLength(7);
  });

  it('uma reserva abandonada (API morreu a meio) expira e deixa o reenvio executar', async () => {
    const chave = `teste-int:${randomUUID()}`;
    const t0 = new Date();
    expect(await store.reservar(chave, t0)).toBe('nova');
    expect(await store.reservar(chave, new Date(t0.getTime() + 60_000))).toBe('existe');
    expect(await store.reservar(chave, new Date(t0.getTime() + TTL_EM_CURSO_MS + 1_000))).toBe('nova');
  });

  it('uma resposta guardada fica 24 h e o pedido falhado é libertado', async () => {
    const guardada = `teste-int:${randomUUID()}`;
    await store.reservar(guardada);
    await store.guardar(guardada, { id: 'x', em: new Date('2026-12-12T10:00:00Z') });
    expect(await store.ler(guardada)).toEqual({ corpo: { id: 'x', em: '2026-12-12T10:00:00.000Z' } });
    expect(await store.reservar(guardada, new Date(Date.now() + 23 * 3_600_000))).toBe('existe');
    await store.libertar(guardada); // não apaga uma resposta já guardada
    expect(await store.ler(guardada)).toBeDefined();

    const falhada = `teste-int:${randomUUID()}`;
    await store.reservar(falhada);
    await store.libertar(falhada);
    expect(await store.reservar(falhada)).toBe('nova');
  });
});
