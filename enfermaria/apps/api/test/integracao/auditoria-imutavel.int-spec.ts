import { execFileSync } from 'child_process';
import { randomBytes } from 'crypto';
import { join } from 'path';
import { Pool } from 'pg';
import { URL_BD_INTEGRACAO } from './ambiente';

/**
 * A3 — o trilho de auditoria é imutável para o papel da app, visto na BASE DE DADOS:
 *  - a app liga-se com um papel sem superuser (criado pelo script do deploy);
 *  - esse papel lê e escreve nas tabelas de negócio, mas no trilho só acrescenta;
 *  - declarar a "retenção autorizada" (set_config) já não abre a porta a quem não é
 *    membro de `curasphere_retencao`;
 *  - o trilho de leituras (acessos_leitura) também é só de acrescentar, até para o dono.
 */
describe('integração: auditoria imutável (A3)', () => {
  const PAPEL = 'curasphere_app_integracao';
  const PASSWORD = randomBytes(18).toString('hex');
  let dono: Pool;
  let app: Pool;

  beforeAll(() => {
    execFileSync('node', [join(__dirname, '..', '..', 'scripts', 'apply-audit-triggers.mjs')], {
      env: { ...process.env, DATABASE_URL: URL_BD_INTEGRACAO, DB_APP_USER: PAPEL, DB_APP_PASSWORD: PASSWORD },
      stdio: 'pipe',
    });
    dono = new Pool({ connectionString: URL_BD_INTEGRACAO, max: 2 });
    const url = new URL(URL_BD_INTEGRACAO);
    url.username = PAPEL;
    url.password = PASSWORD;
    app = new Pool({ connectionString: url.toString(), max: 2 });
  });

  afterAll(async () => {
    await app.end();
    // Os papéis são do servidor inteiro, não da BD: o de teste não fica para trás.
    await dono.query(`DROP OWNED BY ${PAPEL}`);
    await dono.query(`DROP ROLE IF EXISTS ${PAPEL}`);
    await dono.end();
  });

  it('o papel da app não é superuser nem membro da retenção', async () => {
    const r = await dono.query(
      `SELECT rolsuper, rolcreaterole, pg_has_role($1, 'curasphere_retencao', 'MEMBER') AS retencao FROM pg_roles WHERE rolname = $1`,
      [PAPEL],
    );
    expect(r.rows[0]).toEqual({ rolsuper: false, rolcreaterole: false, retencao: false });
  });

  it('a password chega ao Postgres como verificador SCRAM calculado pelo script (e a app entra com ela)', async () => {
    const r = await dono.query('SELECT rolpassword FROM pg_authid WHERE rolname = $1', [PAPEL]);
    expect(r.rows[0].rolpassword).toMatch(/^SCRAM-SHA-256\$4096:/);
    await expect(app.query('SELECT current_user AS u')).resolves.toMatchObject({ rows: [{ u: PAPEL }] });
  });

  it('lê e escreve nas tabelas de negócio, e acrescenta ao trilho', async () => {
    await expect(app.query('SELECT count(*) FROM utilizadores')).resolves.toBeTruthy();
    await expect(app.query(
      `INSERT INTO acessos_leitura (id, "entidadeTipo", resultado) VALUES (gen_random_uuid(), 'teste_a3', 'concedido')`,
    )).resolves.toBeTruthy();
  });

  it.each([
    ['DELETE FROM audit_logs WHERE seq = (SELECT max(seq) FROM audit_logs)'],
    [`UPDATE audit_logs SET "acao" = 'x' WHERE seq = (SELECT max(seq) FROM audit_logs)`],
    ['TRUNCATE audit_checkpoints'],
    [`DELETE FROM acessos_leitura WHERE "entidadeTipo" = 'teste_a3'`],
    ['TRUNCATE acessos_leitura'],
  ])('a app não altera o trilho: %s', async (sql) => {
    await expect(app.query(sql)).rejects.toThrow();
  });

  it('declarar a retenção autorizada não chega a quem não é membro de curasphere_retencao', async () => {
    // Mesmo com DELETE concedido (para provar que é o trigger, e não o grant, que recusa).
    const c = await dono.connect();
    try {
      await c.query('BEGIN');
      await c.query(`GRANT DELETE ON acessos_leitura TO ${PAPEL}`);
      await c.query(`SET LOCAL ROLE ${PAPEL}`);
      await c.query(`SELECT set_config('curasphere.retencao_autorizada', 'sim', true)`);
      await expect(c.query(`DELETE FROM acessos_leitura WHERE "entidadeTipo" = 'teste_a3'`)).rejects.toThrow(/append-only/);
    } finally {
      await c.query('ROLLBACK');
      c.release();
    }
  });

  it('o trilho de leituras é só de acrescentar até para o dono da BD (sem retenção declarada)', async () => {
    await expect(dono.query(`DELETE FROM acessos_leitura WHERE "entidadeTipo" = 'teste_a3'`)).rejects.toThrow(/append-only/);
  });
});
