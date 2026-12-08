#!/bin/sh
# Revisão PM 06/12, ponto 5 — ensaio da réplica em espera e da promoção, em contentores
# descartáveis. Não toca em nenhuma base real.
#
#   1. primário com os parâmetros de produção (wal_level, max_wal_senders, slots limitados);
#   2. papel de replicação e réplica arrancada com scripts/iniciar-replica.sh (pg_basebackup + slot);
#   3. prova do streaming: o que se escreve no primário aparece na réplica em segundos, e a
#      réplica recusa escritas; a password não fica em claro no PGDATA;
#   4. promover com o primário vivo é RECUSADO (split brain);
#   5. o primário morre; scripts/promover-replica.sh promove; mede-se o RTO;
#   6. prova: nada do que o primário confirmou se perdeu, a nova base aceita escritas e
#      continua primário depois de reiniciar.
#
# Uso: ./scripts/ensaio-replica.sh        Requer: docker. Corre em CI (workflow ensaio-dr.yml).

set -eu

SCRIPT_DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
IMAGEM_PG="${IMAGEM_PG:-postgres:16-alpine@sha256:aa6cb33cf4c19c765cefcf48d96176258800870a9a1e930ad126200f9d825139}"
ID="ensaio-replica-$$"
REDE="$ID"; PRIM="$ID-primario"; REPL="$ID-replica"
V_PRIM="$ID-dados-p"; V_REPL="$ID-dados-r"; V_REPO="$ID-repo"
PASS_REPL="ensaio-$(date +%s)-replicacao"

limpar() {
  docker rm -f "$PRIM" "$REPL" >/dev/null 2>&1 || true
  docker volume rm "$V_PRIM" "$V_REPL" "$V_REPO" >/dev/null 2>&1 || true
  docker network rm "$REDE" >/dev/null 2>&1 || true
}
trap limpar EXIT

falhar() { echo "FALHOU: $*"; docker logs --tail 30 "$REPL" 2>&1 | sed 's/^/      réplica: /'; exit 1; }
sql_p() { docker exec "$PRIM" psql -U curasphere -d enfermaria -v ON_ERROR_STOP=1 -tAc "$1"; }
sql_r() { docker exec "$REPL" psql -U curasphere -d enfermaria -v ON_ERROR_STOP=1 -tAc "$1"; }
esperar() { for _ in $(seq 1 "$2"); do eval "$1" >/dev/null 2>&1 && return 0; sleep 1; done; return 1; }

echo "== Ensaio da réplica em espera e da promoção =="
docker network create "$REDE" >/dev/null
for v in "$V_PRIM" "$V_REPL" "$V_REPO"; do docker volume create "$v" >/dev/null; done
# Scripts e pg_hba.conf entram por stdin (sem bind mounts: igual em Linux, CI e Docker Desktop).
tar -C "$SCRIPT_DIR/.." -cf - scripts postgres | docker run -i --rm -v "$V_REPO":/s --entrypoint tar "$IMAGEM_PG" -xf - -C /s

echo "[1/6] Primário com os parâmetros de replicação de produção..."
docker run -d --name "$PRIM" --network "$REDE" -e POSTGRES_USER=curasphere -e POSTGRES_PASSWORD=ensaio \
  -e POSTGRES_DB=enfermaria -v "$V_PRIM":/var/lib/postgresql/data -v "$V_REPO":/repo:ro \
  "$IMAGEM_PG" postgres -c hba_file=/repo/postgres/pg_hba.conf -c wal_level=replica \
  -c max_wal_senders=3 -c max_slot_wal_keep_size=1GB >/dev/null
esperar "sql_p 'SELECT 1'" 60 || falhar "o primário não arrancou"
sql_p "CREATE TABLE registo (id bigserial PRIMARY KEY, fase text NOT NULL, criado timestamptz DEFAULT now())"
sql_p "INSERT INTO registo (fase) SELECT 'antes-da-replica' FROM generate_series(1, 5000)"
# O mesmo papel que o migrate cria em produção (apply-audit-triggers.mjs): só REPLICATION.
sql_p "CREATE ROLE curasphere_replicacao LOGIN REPLICATION PASSWORD '$PASS_REPL'"

echo "[2/6] Réplica arrancada com scripts/iniciar-replica.sh..."
docker run -d --name "$REPL" --network "$REDE" -e PRIMARIO_HOST="$PRIM" -e REPLICACAO_PASSWORD="$PASS_REPL" \
  -e REPLICA_SLOT=replica_ensaio -e HBA_FILE=/repo/postgres/pg_hba.conf -e PG_SHARED_BUFFERS=128MB \
  -e PG_EFFECTIVE_CACHE_SIZE=256MB -v "$V_REPL":/var/lib/postgresql/data -v "$V_REPO":/repo:ro \
  --entrypoint sh "$IMAGEM_PG" /repo/scripts/iniciar-replica.sh >/dev/null
esperar "sql_r 'SELECT 1'" 120 || falhar "a réplica não arrancou"
[ "$(sql_r 'SELECT pg_is_in_recovery()')" = "t" ] || falhar "a réplica não está em espera"
[ "$(sql_p "SELECT active FROM pg_replication_slots WHERE slot_name='replica_ensaio'")" = "t" ] || falhar "slot de replicação inativo"
echo "OK   réplica em espera, com slot ativo no primário"

echo "[3/6] Streaming: escritas no primário aparecem na réplica..."
sql_p "INSERT INTO registo (fase) SELECT 'em-servico' FROM generate_series(1, 2000)"
ESPERADO=$(sql_p "SELECT count(*) FROM registo")
INICIO=$(date +%s)
esperar "[ \"\$(sql_r 'SELECT count(*) FROM registo')\" = \"$ESPERADO\" ]" 30 || falhar "a réplica não apanhou o primário em 30 s"
echo "OK   $ESPERADO linhas na réplica ($(( $(date +%s) - INICIO )) s depois da escrita)"
if sql_r "INSERT INTO registo (fase) VALUES ('na-replica')" >/dev/null 2>&1; then falhar "a réplica aceitou uma escrita"; fi
echo "OK   a réplica recusa escritas (só leitura)"
if docker exec "$REPL" grep -rqs "$PASS_REPL" /var/lib/postgresql/data; then falhar "a password de replicação está em claro no PGDATA"; fi
echo "OK   a password de replicação não está no PGDATA (fica num .pgpass)"

echo "[4/6] Promover com o primário vivo é recusado (split brain)..."
if CONTENTOR="$REPL" DB_USER=curasphere PRIMARIO_HOST="$PRIM" ENV_FILE=/nao-existe sh "$SCRIPT_DIR/promover-replica.sh" >/dev/null 2>&1; then
  falhar "promoveu com o primário a responder"
fi
[ "$(sql_r 'SELECT pg_is_in_recovery()')" = "t" ] || falhar "a réplica saiu de espera"
echo "OK   recusado; a réplica continua em espera"

echo "[5/6] Desastre: o primário morre; promoção com scripts/promover-replica.sh..."
sql_p "INSERT INTO registo (fase) SELECT 'ultimo-confirmado' FROM generate_series(1, 300)"
ESPERADO=$(sql_p "SELECT count(*) FROM registo")
esperar "[ \"\$(sql_r 'SELECT count(*) FROM registo')\" = \"$ESPERADO\" ]" 30 || falhar "a réplica não apanhou as últimas escritas"
INICIO=$(date +%s)
docker rm -f "$PRIM" >/dev/null
CONTENTOR="$REPL" DB_USER=curasphere PRIMARIO_HOST="$PRIM" ENV_FILE=/nao-existe sh "$SCRIPT_DIR/promover-replica.sh" | sed 's/^/      /'
sql_r "INSERT INTO registo (fase) VALUES ('depois-da-promocao')" >/dev/null || falhar "a nova base não aceita escritas"
RTO=$(( $(date +%s) - INICIO ))

echo "[6/6] Prova..."
[ "$(sql_r "SELECT count(*) FROM registo WHERE fase <> 'depois-da-promocao'")" = "$ESPERADO" ] || falhar "perderam-se linhas confirmadas pelo primário"
echo "OK   as $ESPERADO linhas confirmadas pelo primário estão todas na nova base (RPO observado: 0)"
docker restart "$REPL" >/dev/null
esperar "sql_r 'SELECT 1'" 60 || falhar "a nova base não voltou depois de reiniciar"
[ "$(sql_r 'SELECT pg_is_in_recovery()')" = "f" ] || falhar "depois de reiniciar voltou a ser réplica"
echo "OK   continua primário depois de reiniciar"
echo "RTO (primário morto → nova base a aceitar escritas): ${RTO} s"
