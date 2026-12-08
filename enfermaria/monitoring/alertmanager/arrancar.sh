#!/bin/sh
# Revisão PM 06/12, ponto 5 — alertas críticos que acordam alguém, não só email.
#
# Gera a configuração do Alertmanager a partir de alertmanager.yml, juntando ao receiver
# `on-call` os canais cujo segredo existe em segredos/ (fora do git):
#   segredos/pagerduty_routing_key  → PagerDuty (Events API v2): SMS, chamada e escalonamento
#                                     segundo a política de on-call configurada no PagerDuty;
#   segredos/sms_webhook_url        → webhook para o gateway de SMS do hospital (formato JSON
#                                     do Alertmanager; o gateway, ou um adaptador, envia o SMS).
# Sem nenhum dos dois, fica como antes (só email). Um canal que falhe a entregar dispara o alerta
# AlertasNaoEntregues pelos outros canais (prometheus/alertas.yml).
#
# GERAR_APENAS=1 escreve a configuração em $SAIDA e sai (usado pelo CI para a validar com amtool).

set -eu

DIR="${DIR_ALERTMANAGER:-/etc/alertmanager}"
SEG="$DIR/segredos"
SAIDA="${SAIDA:-/alertmanager/alertmanager-gerado.yml}"

CANAIS=""
if [ -s "$SEG/pagerduty_routing_key" ]; then
  CANAIS="$CANAIS
    pagerduty_configs:
      - routing_key_file: $SEG/pagerduty_routing_key
        send_resolved: true
        severity: critical
        description: '{{ .CommonLabels.alertname }}: {{ .CommonAnnotations.resumo }}'"
  echo "on-call: PagerDuty ativo"
fi
if [ -s "$SEG/sms_webhook_url" ]; then
  CANAIS="$CANAIS
    webhook_configs:
      - url_file: $SEG/sms_webhook_url
        send_resolved: true
        max_alerts: 5"
  echo "on-call: webhook de SMS ativo"
fi
[ -n "$CANAIS" ] || echo "on-call: só email (sem segredos de PagerDuty nem de SMS)"

# O marcador fica no fim do receiver on-call, em alertmanager.yml.
grep -q '# @CANAIS_ONCALL@' "$DIR/alertmanager.yml" || { echo "ERRO: falta o marcador @CANAIS_ONCALL@"; exit 1; }
CANAIS="$CANAIS" awk '/# @CANAIS_ONCALL@/ { if (ENVIRON["CANAIS"] != "") print substr(ENVIRON["CANAIS"], 2); next } { print }' \
  "$DIR/alertmanager.yml" > "$SAIDA"

[ "${GERAR_APENAS:-0}" = "1" ] && exit 0
exec /bin/alertmanager --config.file="$SAIDA" --storage.path=/alertmanager
