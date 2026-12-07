#!/bin/sh
# Revisão PM 06/12, ponto 5 — promover a réplica em espera a primário (failover manual).
#
# Corre-se no host da RÉPLICA quando o primário morreu. Recusa promover se o primário ainda
# responder: duas bases a aceitar escritas ao mesmo tempo (split brain) divergem, e juntar o
# registo clínico das duas depois é trabalho manual e arriscado.
#
# Uso: ./scripts/promover-replica.sh            (FORCAR=1 promove mesmo com o primário a responder,
#                                               só depois de o isolar: parado, desligado da rede)
# Variáveis: CONTENTOR (curasphere-db-replica), DB_USER (do .env.replica), PRIMARIO_HOST/PORTA.
# Depois: apontar a API para este host (DB_HOST no .env.prod dos hosts da aplicação) e fazer o
# deploy; o primário antigo NUNCA volta a arrancar como primário — reconstrói-se como réplica.

set -eu

ENV_FILE="${ENV_FILE:-.env.replica}"
if [ -f "$ENV_FILE" ]; then
  set -a
  # shellcheck disable=SC1090
  case "$ENV_FILE" in */*) . "$ENV_FILE" ;; *) . "./$ENV_FILE" ;; esac
  set +a
fi
CONTENTOR="${CONTENTOR:-curasphere-db-replica}"
DB_USER="${DB_USER:?DB_USER em falta (o superuser da BD, o mesmo do primário)}"
PRIMARIO_HOST="${PRIMARIO_HOST:?PRIMARIO_HOST em falta}"
PRIMARIO_PORTA="${PRIMARIO_PORTA:-5432}"

sql() { docker exec "$CONTENTOR" psql -U "$DB_USER" -d postgres -v ON_ERROR_STOP=1 -tAc "$1"; }

if [ "$(sql 'SELECT pg_is_in_recovery()')" != "t" ]; then
  echo "Esta instância já é primário (não está em recuperação). Nada a fazer."
  exit 0
fi

if docker exec "$CONTENTOR" pg_isready -q -h "$PRIMARIO_HOST" -p "$PRIMARIO_PORTA" -t 5; then
  if [ "${FORCAR:-0}" != "1" ]; then
    echo "ERRO: o primário $PRIMARIO_HOST:$PRIMARIO_PORTA ainda responde. Promover agora criava"
    echo "      duas bases a aceitar escritas. Pare-o (ou desligue-o da rede) e repita;"
    echo "      FORCAR=1 só depois de garantir que já não recebe escritas."
    exit 1
  fi
  echo "AVISO: o primário ainda responde; a promover por FORCAR=1."
fi

ATRASO=$(sql "SELECT coalesce(round(extract(epoch FROM now() - pg_last_xact_replay_timestamp()))::text, '?')")
echo "Última transação recebida do primário: há ${ATRASO} s. O que o primário tenha confirmado depois disso não chegou aqui."

INICIO=$(date +%s)
sql "SELECT pg_promote(wait => true, wait_seconds => 60)" >/dev/null
if [ "$(sql 'SELECT pg_is_in_recovery()')" != "f" ]; then
  echo "ERRO: a promoção não terminou em 60 s. Ver: docker logs $CONTENTOR"
  exit 1
fi
echo "OK: réplica promovida a primário em $(( $(date +%s) - INICIO )) s; aceita escritas."
echo
echo "Próximos passos (DR-RUNBOOK.md §8):"
echo "  1. Nos hosts da aplicação: DB_HOST=<este host> no .env.prod e ./scripts/deploy.sh <versão>."
echo "  2. O primário antigo NÃO volta a arrancar como primário: apagar o volume e reconstruí-lo"
echo "     como réplica deste (docker-compose.replica.yml com PRIMARIO_HOST=<este host>)."
echo "  3. Backups e arquivo de WAL passam a correr aqui (docker-compose.prod.yml neste host)."
