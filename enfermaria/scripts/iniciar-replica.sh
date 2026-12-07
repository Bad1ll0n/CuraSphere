#!/bin/sh
# Revisão PM 06/12, ponto 5 — réplica em espera (hot standby) do PostgreSQL noutro host.
#
# Entrypoint do serviço `postgres-replica` (docker-compose.replica.yml). Na primeira vez, com o
# volume vazio, copia a base do primário (pg_basebackup, com slot de replicação) e fica em
# streaming: recebe cada transação em segundos e serve leituras. Depois de promovida
# (scripts/promover-replica.sh) deixa de ter standby.signal e arranca como primário.
#
# Variáveis: PRIMARIO_HOST, PRIMARIO_PORTA (5432), REPLICACAO_USER (curasphere_replicacao),
#            REPLICACAO_PASSWORD, REPLICA_SLOT (replica_1).
# O papel de replicação cria-o o migrate no primário (apply-audit-triggers.mjs, com
# DB_REPLICACAO_PASSWORD). Ver docs/ALTA-DISPONIBILIDADE.md §4.

set -eu

: "${PRIMARIO_HOST:?PRIMARIO_HOST em falta (endereço do primário na rede privada)}"
: "${REPLICACAO_PASSWORD:?REPLICACAO_PASSWORD em falta (o mesmo DB_REPLICACAO_PASSWORD do primário)}"
PRIMARIO_PORTA="${PRIMARIO_PORTA:-5432}"
REPLICACAO_USER="${REPLICACAO_USER:-curasphere_replicacao}"
SLOT="${REPLICA_SLOT:-replica_1}"
PGDATA="${PGDATA:-/var/lib/postgresql/data}"
HBA="${HBA_FILE:-/etc/postgresql/pg_hba.conf}"

case "$SLOT" in *[!a-z0-9_]*|"") echo "REPLICA_SLOT inválido: $SLOT (só a-z, 0-9 e _)"; exit 1 ;; esac

mkdir -p "$PGDATA"
chown postgres:postgres "$PGDATA"
chmod 700 "$PGDATA"

if [ ! -s "$PGDATA/PG_VERSION" ]; then
  echo "Réplica vazia: à espera do primário $PRIMARIO_HOST:$PRIMARIO_PORTA..."
  until pg_isready -q -h "$PRIMARIO_HOST" -p "$PRIMARIO_PORTA"; do sleep 2; done

  # A password vai num .pgpass (fora do PGDATA), nunca na linha de comandos nem no postgresql.auto.conf.
  PASSFILE=/var/lib/postgresql/.pgpass-replicacao
  printf '%s:%s:replication:%s:%s\n' "$PRIMARIO_HOST" "$PRIMARIO_PORTA" "$REPLICACAO_USER" "$REPLICACAO_PASSWORD" > "$PASSFILE"
  chown postgres:postgres "$PASSFILE"
  chmod 600 "$PASSFILE"

  copiar() {
    su-exec postgres env PGPASSFILE="$PASSFILE" pg_basebackup \
      -h "$PRIMARIO_HOST" -p "$PRIMARIO_PORTA" -U "$REPLICACAO_USER" \
      -D "$PGDATA" -X stream --checkpoint=fast -R -S "$SLOT" "$@"
  }
  echo "Cópia de base do primário (slot $SLOT)..."
  # -C cria o slot. Se já existir (réplica reconstruída com o mesmo nome), usa-se o existente.
  if ! copiar -C 2>/tmp/basebackup.err; then
    if grep -q 'already exists' /tmp/basebackup.err; then
      find "$PGDATA" -mindepth 1 -delete
      copiar
    else
      cat /tmp/basebackup.err >&2
      exit 1
    fi
  fi
  # O -R escreve primary_conninfo; aponta-o para o .pgpass em vez de depender do ambiente.
  echo "primary_conninfo = 'host=$PRIMARIO_HOST port=$PRIMARIO_PORTA user=$REPLICACAO_USER passfile=$PASSFILE application_name=$SLOT'" \
    >> "$PGDATA/postgresql.auto.conf"
  echo "Cópia concluída: a réplica fica em espera (streaming)."
fi

if [ -f "$PGDATA/standby.signal" ]; then
  echo "Modo: réplica em espera de $PRIMARIO_HOST (só leitura)."
else
  echo "AVISO: sem standby.signal — esta instância foi PROMOVIDA e serve como primário."
fi

# Os mesmos parâmetros de replicação do primário: depois de promovida pode alimentar uma réplica nova.
exec su-exec postgres postgres \
  -c hba_file="$HBA" \
  -c hot_standby=on \
  -c hot_standby_feedback=on \
  -c wal_level=replica \
  -c max_wal_senders=3 \
  -c max_slot_wal_keep_size="${PG_MAX_SLOT_WAL_KEEP:-10GB}" \
  -c shared_buffers="${PG_SHARED_BUFFERS:-512MB}" \
  -c effective_cache_size="${PG_EFFECTIVE_CACHE_SIZE:-1536MB}" \
  -c max_connections="${PG_MAX_CONNECTIONS:-150}" \
  -c idle_in_transaction_session_timeout=60s \
  -c log_min_duration_statement="${PG_LOG_LENTAS_MS:-500}"
