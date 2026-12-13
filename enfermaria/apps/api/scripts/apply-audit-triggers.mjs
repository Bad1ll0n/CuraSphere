#!/usr/bin/env node
// Aplica a auditoria por triggers a TODAS as tabelas base (menos a deny-list de infra).
// Idempotente — re-executar após cada `prisma db push`. Uso:
//   DATABASE_URL=postgresql://... node apps/api/scripts/apply-audit-triggers.mjs
//
// A3 — com DB_APP_USER e DB_APP_PASSWORD, cria/atualiza também o papel com que a app se liga
// em produção: sem superuser, com leitura/escrita nas tabelas de negócio e só INSERT/SELECT no
// trilho de auditoria. Corre como o dono da BD (o DATABASE_URL deste script), não como a app.
import { readFileSync } from 'fs';
import { createHash, createHmac, pbkdf2Sync, randomBytes } from 'crypto';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import pg from 'pg';

const dir = dirname(fileURLToPath(import.meta.url));
const DB = process.env.DATABASE_URL;
if (!DB) { console.error('DATABASE_URL em falta'); process.exit(1); }

// Nunca auditar as próprias tabelas de auditoria (recursão) nem o trilho de leituras.
// totp_consumidos é infra de auth de alta-escrita (1 linha por login) sem valor de auditoria —
// auditá-la duplicaria escritas e poluiria o trilho. Fica de fora, como as próprias tabelas de auditoria.
// chaves_idempotencia guarda por 24 h a resposta de cada registo clínico com Idempotency-Key: o registo
// em si é auditado na sua tabela; auditar esta copiava esses corpos para o trilho imutável, para sempre.
const DENY = new Set(['audit_logs', 'audit_checkpoints', 'acessos_leitura', 'totp_consumidos', 'cron_locks', 'chaves_idempotencia']);

async function main() {
  const pool = new pg.Pool({ connectionString: DB });

  // 1) Função de auditoria (idempotente: CREATE OR REPLACE).
  await pool.query(readFileSync(join(dir, '..', 'prisma', 'audit-triggers.sql'), 'utf8'));

  // 1b) O próprio trilho é imutável para TODOS os papéis, superuser incluído (WORM).
  await pool.query(readFileSync(join(dir, '..', 'prisma', 'audit-imutavel.sql'), 'utf8'));

  // 2) Tabelas base do schema public (exclui vistas e a deny-list).
  const { rows } = await pool.query(
    "SELECT table_name FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE' ORDER BY table_name",
  );
  const tabelas = rows.map((r) => r.table_name).filter((t) => !DENY.has(t));

  let aplicadas = 0;
  for (const t of tabelas) {
    // Idempotente: DROP IF EXISTS + CREATE.
    await pool.query(`DROP TRIGGER IF EXISTS curasphere_audit ON "${t}"`);
    await pool.query(
      `CREATE TRIGGER curasphere_audit AFTER INSERT OR UPDATE OR DELETE ON "${t}" FOR EACH ROW EXECUTE FUNCTION curasphere_fn_audit()`,
    );
    aplicadas++;
  }

  if (process.env.DB_APP_USER || process.env.DB_APP_PASSWORD) {
    await configurarPapelApp(pool, process.env.DB_APP_USER, process.env.DB_APP_PASSWORD);
  }
  if (process.env.DB_REPLICACAO_PASSWORD) {
    await configurarPapelReplicacao(pool, process.env.DB_REPLICACAO_PASSWORD);
  }

  const total = (await pool.query("SELECT count(*) FROM information_schema.triggers WHERE trigger_name='curasphere_audit'")).rows[0].count;
  console.log(`Triggers de auditoria aplicados a ${aplicadas} tabelas (deny-list: ${[...DENY].join(', ')}).`);
  console.log(`Total de triggers curasphere_audit na BD: ${total}`);
  console.log('Trilho de auditoria imutável (audit_logs, audit_checkpoints, acessos_leitura): UPDATE/DELETE/TRUNCATE recusados.');
  await pool.end();
}

/** Verificador SCRAM-SHA-256 no formato do Postgres (RFC 5802/7677): `SCRAM-SHA-256$i:sal$StoredKey:ServerKey`. */
function verificadorScram(password, iteracoes = 4096) {
  const sal = randomBytes(16);
  const salgada = pbkdf2Sync(password, sal, iteracoes, 32, 'sha256');
  const hmac = (chave, texto) => createHmac('sha256', chave).update(texto).digest();
  const storedKey = createHash('sha256').update(hmac(salgada, 'Client Key')).digest();
  const serverKey = hmac(salgada, 'Server Key');
  return `SCRAM-SHA-256$${iteracoes}:${sal.toString('base64')}$${storedKey.toString('base64')}:${serverKey.toString('base64')}`;
}

/** Trilho de auditoria: a app só acrescenta e lê. */
const TRILHO = ['audit_logs', 'audit_checkpoints', 'acessos_leitura'];

/**
 * A3 — o papel da app. Um superuser ignora grants e pode desligar triggers, e é membro de
 * `curasphere_retencao`: com a app ligada como superuser a imutabilidade era só nominal.
 */
async function configurarPapelApp(pool, utilizador, password) {
  if (!utilizador || !password) throw new Error('DB_APP_USER e DB_APP_PASSWORD vêm juntos (falta um).');
  if (!/^[a-z_][a-z0-9_]{0,62}$/.test(utilizador)) throw new Error(`DB_APP_USER inválido: ${utilizador}`);
  if (password.length < 16) throw new Error('DB_APP_PASSWORD tem de ter pelo menos 16 caracteres.');
  // ASCII imprimível: o verificador SCRAM calcula-se aqui, e o Postgres aplica SASLprep (que só
  // mexe em caracteres fora do ASCII) — assim os dois lados chegam à mesma chave.
  if (!/^[\x21-\x7e]+$/.test(password)) throw new Error('DB_APP_PASSWORD: só caracteres ASCII imprimíveis, sem espaços.');
  const c = await pool.connect();
  try {
    const dono = (await c.query('SELECT current_user AS u')).rows[0].u;
    if (dono === utilizador) throw new Error('DB_APP_USER tem de ser diferente do dono da BD (DB_USER).');
    const papel = `"${utilizador}"`;
    const existe = (await c.query('SELECT rolsuper FROM pg_roles WHERE rolname = $1', [utilizador])).rows[0];
    if (!existe) await c.query(`CREATE ROLE ${papel} LOGIN`);
    // Sempre: tira privilégios que alguém lhe tenha dado à mão e roda a password.
    // Vai o verificador SCRAM, nunca a password: o Postgres regista o texto das instruções lentas
    // (log_min_duration_statement) e das que falham — a password ia parar aos logs em claro.
    await c.query(`ALTER ROLE ${papel} LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD ${c.escapeLiteral(verificadorScram(password))}`);
    await c.query(`REVOKE curasphere_retencao FROM ${papel}`);
    const bd = (await c.query('SELECT current_database() AS d')).rows[0].d;
    await c.query(`GRANT CONNECT ON DATABASE "${bd}" TO ${papel}`);
    await c.query(`GRANT USAGE ON SCHEMA public TO ${papel}`);
    await c.query(`GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO ${papel}`);
    await c.query(`GRANT USAGE, SELECT, UPDATE ON ALL SEQUENCES IN SCHEMA public TO ${papel}`);
    await c.query(`GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO ${papel}`);
    for (const t of TRILHO) {
      await c.query(`REVOKE UPDATE, DELETE, TRUNCATE ON "${t}" FROM ${papel}`);
    }
    console.log(`Papel da app ${utilizador}: sem superuser; DML nas tabelas; trilho de auditoria só INSERT/SELECT.`);
  } finally {
    c.release();
  }
}
/** Mesmas regras da password do papel da app: o verificador SCRAM calcula-se aqui. */
function validarPassword(nome, password) {
  if (password.length < 16) throw new Error(`${nome} tem de ter pelo menos 16 caracteres.`);
  if (!/^[\x21-\x7e]+$/.test(password)) throw new Error(`${nome}: só caracteres ASCII imprimíveis, sem espaços.`);
}

/**
 * Ponto 5 — o papel com que a réplica em espera (docker-compose.replica.yml) copia a base e
 * recebe o WAL. Só REPLICATION, sem privilégios nas tabelas. ATENÇÃO: a replicação física copia
 * a base inteira — quem tem esta password e chega à porta do primário leva todos os dados. Guarda-se
 * como a DB_PASSWORD, e a porta só se publica na rede privada entre os hosts (DB_REPLICACAO_IP).
 */
const PAPEL_REPLICACAO = 'curasphere_replicacao';
async function configurarPapelReplicacao(pool, password) {
  validarPassword('DB_REPLICACAO_PASSWORD', password);
  const c = await pool.connect();
  try {
    const existe = (await c.query('SELECT 1 FROM pg_roles WHERE rolname = $1', [PAPEL_REPLICACAO])).rows[0];
    if (!existe) await c.query(`CREATE ROLE ${PAPEL_REPLICACAO} LOGIN REPLICATION`);
    // Sempre: repõe os atributos e roda a password (verificador SCRAM, nunca o texto — ver o papel da app).
    await c.query(`ALTER ROLE ${PAPEL_REPLICACAO} LOGIN REPLICATION NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS PASSWORD ${c.escapeLiteral(verificadorScram(password))}`);
    console.log(`Papel de replicação ${PAPEL_REPLICACAO}: só REPLICATION (para a réplica em espera).`);
  } finally {
    c.release();
  }
}
main().catch((e) => { console.error(e); process.exit(1); });
