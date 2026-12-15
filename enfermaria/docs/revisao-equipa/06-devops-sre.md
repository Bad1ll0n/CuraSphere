# Revisão DevOps / SRE: operação, fiabilidade e performance (Pedro, Principal SRE)

## 1. Resumo

A base de operação está muito acima da média de um produto desta dimensão. Há deploy em rolamento ensaiado, PITR com WAL cifrado fora do host e réplica em espera com promoção ensaiada. Há também alertas com runbook, segredos por ficheiro, hardening dos contentores e uma documentação de DR honesta sobre o que não foi provado. A latência medida é boa: p95 abaixo de 110 ms em todos os ecrãs do turno. Mas o teste com o Redis em baixo mostrou um defeito grave. Depois de um corte de ~17 s, o adaptador Socket.IO **não volta a ligar-se**, e o primeiro *broadcast* **derruba a réplica da API** (verificado ao vivo). Enquanto isso não acontece, os alertas SOS e de sépsis não passam entre réplicas, e o `/health` diz `ok`. Há mais três falhas de observabilidade. Em produção os logs da API e do web não chegam ao Loki, por causa do nome do projeto compose. A monitorização vive no mesmo host que vigia. E a CI agendada está vermelha há seis semanas, com o alerta ignorado. O caminho de release (tag, assinatura, staging) **nunca correu uma única vez**.

**Nota: 6,5/10.** A arquitetura e os procedimentos valem 8. Desce por uma falha de disponibilidade com impacto clínico direto e por várias garantias que existem no papel mas nunca foram exercitadas em condições reais: release, restauro de backups de produção, teste de carga e logs em produção.

## 2. Achados

### Críticos

**OPS-01 · Crítico · Bug: depois de um corte do Redis, o tempo real entre réplicas fica partido para sempre, e o primeiro *broadcast* derruba a API**
- Onde: `apps/api/src/app/gateway/redis-io.adapter.ts:22-28` (`retryStrategy` desiste ao fim de 3 tentativas, ~1,2 s; `enableOfflineQueue: false`), `apps/api/src/main.ts:90-92`. Nenhum `process.on('unhandledRejection')` em `apps/api/src`. `@socket.io/redis-adapter` 8.3.0 `broadcast()` chama `pubClient.publish()` sem `catch`.
- Reprodução (feita na instalação local, 14/12):
  1. Antes: em `CLIENT LIST` do Redis, 6 ligações por réplica, incluindo o par do Socket.IO (`sub=6 psub=2`). `PUBSUB CHANNELS` tem os canais `socket.io-request#/ws#`…
  2. `docker stop curasphere-redis` às 16:57:45. A API continua a servir (login, `/doentes`, `/medicacao/mar`, MAR do web: todos 200, p95 < 90 ms). `/health/ready` fica `degraded`, o que está correto.
  3. `docker start curasphere-redis` às 16:58:02. Os clientes Socket.IO **não voltam**: ficam 4 ligações por réplica e não há canais `socket.io-*`. `/v1/health/ready` responde `{"status":"ok"}`.
  4. Às 16:58:53 a réplica `api-2` **morreu**: `Error: Connection is closed.` em `RedisAdapter.broadcast` ← `EventsGateway.emitirSLAExcedido` ← `UrgenciaService.verificarSLAs` (cron), com `Node.js v26.13.0` e saída do processo. O Docker reiniciou-a (`RestartCount=1`). A `api-1` ficou com o adaptador morto, à espera do próximo *broadcast* para cair também. Reinicei-a para repor.
- Porque importa:
  - Qualquer reinício do Redis derruba as réplicas da API em cascata no primeiro evento de tempo real, a cortar os pedidos em curso e todos os WebSockets: atualização da imagem, OOM, `docker restart` ou reinício do Docker.
  - Se o Redis estiver em baixo quando a API arranca, o adaptador fica desligado (fail-safe) e **não volta a ligar-se** quando o Redis regressa. A partir daí, um SOS ou um alerta de sépsis emitido numa réplica só chega aos postos ligados a essa réplica: com 2 réplicas, metade dos enfermeiros não o recebe. Nada o mostra: o `/health` diz `ok` e o `RedisEmBaixo` já resolveu.
  - O `ALTA-DISPONIBILIDADE.md` §2.1 descreve esta situação como "degrada", sem dizer que é permanente nem que derruba o processo.
- Recomendação:
  - (1) Tirar o `retryStrategy` que desiste (reconexão infinita com *backoff*, como os outros clientes). Pôr um `catch` no `publish` (subclasse do adaptador ou `pubClient.on('error')` com envolvimento do `publish`).
  - (2) Pôr um handler global de `unhandledRejection` que regista o erro e incrementa `curasphere_falhas_tratadas_total`, sem sair.
  - (3) Na prontidão, contar o estado do adaptador (`pubClient.status === 'ready'`) e uma métrica `curasphere_socketio_adaptador_ativo`, com um alerta **crítico** se for 0 com mais de uma réplica.
  - (4) Ensaio no CI: parar o Redis 20 s, voltar a ligá-lo e provar que um evento emitido na réplica A chega a um cliente ligado à réplica B.
- Esforço: S.

### Altos

**OPS-02 · Alto · Bug: em produção, os logs da API e do web não chegam ao Loki, e os alertas baseados em logs e em reinícios não veem as réplicas**
- Onde:
  - `monitoring/alloy/config.alloy:8` (`filter name = "curasphere-"`) e `:18` (`regex "/?curasphere-(.*)" → servico`);
  - `monitoring/loki/regras/fake/curasphere.yml` (`{servico="api"}`);
  - `monitoring/prometheus/alertas.yml:82` (`ContentorReiniciado`, `name=~"curasphere-.*"`);
  - `docs/MONITORIZACAO.md` (pesquisas `{servico="api"}`).
- O que se observa (lido no código e confirmado com os nomes reais dos contentores):
  - Desde o OPS-09, `api` e `web` não têm `container_name`, por isso os contentores chamam-se `<projeto>-api-1`. O `docker-compose.prod.yml` não tem `name:`, nem o `.env.example` define `COMPOSE_PROJECT_NAME`. O Ansible faz o deploy a partir de `/opt/curasphere/enfermaria`. Em produção, o projeto chama-se `enfermaria` e os contentores `enfermaria-api-1` e `enfermaria-web-1`.
  - O filtro do Alloy (substring `curasphere-`) **exclui-os**. Os logs da API e do web, que são precisamente os que interessam, nunca chegam ao Loki e perdem-se a cada deploy (o problema que o OPS-07 resolveu volta a existir).
  - Mesmo com o projeto a começar por `curasphere`, a etiqueta fica `servico="api-1"` (aqui: `local-api-1`). `{servico="api"}` não apanha nada, por isso os alertas `CronFalhou` e `ErrosApiEmRajada` nunca disparam.
  - O `ContentorReiniciado` também não vê a API nem o web, que são os contentores que o `autoheal` e o crash do OPS-01 reiniciam.
- Porque importa: num incidente não há logs da API para o explicar, e as falhas dos `@Cron` (alertas de SLA, *watchdog*, retenção) voltam a ser silenciosas.
- Recomendação:
  - Fixar o nome do projeto com `name: curasphere` no `docker-compose.prod.yml`. Isto obriga a uma migração única dos volumes já existentes, ou a manter `name: enfermaria` e ajustar o resto.
  - No Alloy, etiquetar por `__meta_docker_container_label_com_docker_compose_service` (`servico="api"`), e não pelo nome do contentor.
  - No Prometheus, usar `container_label_com_docker_compose_service`.
  - Ensaio: o `ambiente-efemero.sh` sobe o perfil `monitoring` e confirma que `{servico="api"}` devolve linhas.
- Esforço: S.

**OPS-03 · Alto · Melhoria: a monitorização corre no mesmo host que vigia e não tem *dead man's switch*. Se o host morrer, ninguém é avisado**
- Onde: `docker-compose.prod.yml` (perfil `monitoring`: prometheus, alertmanager, blackbox, todos no mesmo host). `monitoring/prometheus/alertas.yml:21` (`SitePublicoEmBaixo` sondado pelo `blackbox` desse host). Não há regra `Watchdog`/heartbeat.
- O que se observa:
  - A sonda "por fora" corre dentro do próprio host. Uma falha de energia, um kernel panic, um disco cheio no `/var/lib/docker` ou um Docker parado levam juntos a aplicação, o Prometheus e o Alertmanager.
  - O `AlertasNaoEntregues` só existe enquanto o Alertmanager estiver vivo.
  - É o modo de falha mais provável numa instalação de um só host. Nesta revisão aconteceu: o Docker Desktop parou e o ambiente inteiro foi abaixo.
- Porque importa: o primeiro a saber que o sistema caiu volta a ser o enfermeiro do turno da noite, que é o que o OPS-05 anterior queria evitar.
- Recomendação:
  - (1) Regra `Watchdog` sempre ativa, enviada para um serviço de *heartbeat* externo (Healthchecks.io, Dead Man's Snitch, PagerDuty heartbeat) que alerta quando o sinal **deixa** de chegar.
  - (2) Uma sonda sintética **fora** do host: o segundo host, o host da réplica ou um serviço gerido, contra `/api/v1/health/ready` e o login do portal.
  - (3) Pôr o Alertmanager (ou uma segunda instância em cluster) no host da réplica.
- Esforço: S.

**OPS-04 · Alto · Melhoria: nenhum backup de produção é alguma vez restaurado automaticamente. Com `age`, o modo recomendado, o conteúdo nunca é verificado**
- Onde: `scripts/backup-db.sh:69-76`, `scripts/backup-all.sh:94-100` (com `age` sem chave privada no host só se valida o **cabeçalho**). `.github/workflows/ensaio-dr.yml` (o ensaio mensal usa dados sintéticos do CI). `DR-RUNBOOK.md` §6 (o restauro do backup real é manual e trimestral, e o último foi feito contra a base de **desenvolvimento** de 2 MB).
- O que se observa:
  - O mecanismo (PITR) está provado em CI.
  - Os ficheiros de produção (dump diário, base backup semanal, WAL no bucket) nunca são decifrados nem restaurados por nenhum processo automático.
  - Não existe métrica nem alerta "último restauro bem-sucedido".
  - O RTO declarado (53 s) vem de 5 M linhas sintéticas. O próprio runbook diz que o RTO real não é conhecido.
- Porque importa: em DR, um backup que nunca foi restaurado não conta como backup. Um `age` mal configurado, uma chave privada perdida, um bucket com *lifecycle* errado ou um WAL em falta só se descobririam no dia do desastre.
- Recomendação:
  - Criar um trabalho semanal no host da réplica (ou numa VM de DR) que:
    1. descarrega do bucket o último base backup e o WAL;
    2. decifra com a identidade `age`, que fica **só** nesse host;
    3. restaura até "agora − 1 h";
    4. corre o checklist do §5 (contagens, triggers, `audit_checkpoints` válidos, decifrar 10 nomes com a `ENCRYPTION_KEY`);
    5. escreve `curasphere_restauro_ultimo_sucesso_timestamp_segundos` e a duração (RTO real).
  - Alertas `RestauroAtrasado` (> 8 dias) e `RtoAcimaDoObjectivo`.
- Esforço: M.

**OPS-05 · Alto · Bug (OPS-11 e OPS-15 da revisão anterior só parciais): o caminho de release nunca correu, e a verificação da assinatura falha aberta**
- Onde: `.github/workflows/release.yml`, `.github/workflows/staging.yml`, `scripts/deploy.sh:182`.
- O que se observa (14/12):
  - `git tag` → 0 tags. `gh run list --workflow release.yml` e `--workflow staging.yml` → **0 execuções**.
  - O build no GHCR, o Trivy bloqueante, a SBOM, o `cosign sign`, a GitHub Release e a instalação em staging nunca foram exercitados. A instalação a correr é `curasphere-*:local` (`versao: "desconhecida"` no `/health/live`).
  - No `deploy.sh`, sem o binário `cosign` no servidor o deploy mostra um AVISO e **continua** com imagens não verificadas. O Ansible (`roles/docker`) não instala o `cosign`.
- Porque importa: no primeiro release real vão aparecer problemas que nunca se viram: permissões do GHCR, environment `producao` sem variáveis, regex da identidade do cosign, Trivy a bloquear. Vão aparecer no dia em que é preciso pôr uma correção em produção. Uma verificação de assinatura opcional não protege a cadeia de fornecimento.
- Recomendação:
  - Cortar já uma `v0.1.0-rc.1` e uma `v0.1.0` de ensaio, e instalá-las no staging (ou no ambiente efémero) com o `deploy.sh`.
  - Instalar o `cosign` no papel Ansible `docker`.
  - Tornar a verificação obrigatória (falhar sem `cosign`, a menos que `PERMITIR_SEM_ASSINATURA=1` num incidente documentado).
  - Usar `--certificate-identity` com a tag exata.
- Esforço: S.

**OPS-06 · Alto · Bug (OPS-14 e PERF-09 da revisão anterior só parciais): a CI agendada está vermelha há seis semanas e o alerta é ignorado. O teste de carga nunca passou**
- Onde: `.github/workflows/ci.yml` (job "E2E Playwright (informativo)" na execução noturna), `.github/workflows/load.yml`.
- O que se observa:
  - **E2E noturno:** 0 sucessos nas últimas ~40 execuções agendadas (de 04/11 a 14/12). O passo "Seed de utilizadores de teste" falha com `Error: ENCRYPTION_KEY is required but not configured or invalid`. A issue de alerta #153 ("E2E nocturno a falhar", etiqueta `e2e-nocturno`) está **aberta desde 28/11 com 15 comentários automáticos** e ninguém lhe pegou.
  - **k6:** 5 de 5 execuções semanais falharam (`ERR_PNPM_RECURSIVE_EXEC_FIRST_FAIL Command "prisma" not found`, no passo do `prisma migrate deploy` na raiz do workspace). Desde que o PERF-09 foi dado como feito, **nunca** houve uma medição de carga.
- Porque importa:
  - Os testes ponta a ponta (login, MAR, sinais vitais) não correm há seis semanas, numa altura de muitas alterações (#158–#213).
  - A capacidade para 300 camas não está demonstrada (ver §2.1).
  - Um alarme que toca todos os dias sem consequência treina a equipa a ignorar alarmes.
- Recomendação:
  - Corrigir as duas falhas: definir `ENCRYPTION_KEY` no job de E2E e usar `pnpm --filter @org/api exec prisma …` no `load.yml`.
  - Tornar o E2E noturno **bloqueante para o release** (o `release.yml` exige o último noturno verde).
  - Atribuir a issue ao on-call da semana.
  - Correr o `ramp` com 500 doentes e guardar o resultado como linha de base.
- Esforço: S.

### Médios

**OPS-07 · Médio · Bug: a API não termina com SIGTERM. Cada paragem é um SIGKILL ao fim de 30 s**
- Onde: `apps/api/src/main.ts:98` (`enableShutdownHooks`), `docker-compose.prod.yml` (`stop_grace_period: 30s`), `scripts/lib-rolamento.sh` (`docker stop -t 30`).
- Reprodução: com 5 pedidos/s ao `/medicacao/mar`, `docker stop -t 30 curasphere-local-api-2` demorou **31 s**, terminou com `ExitCode 137` (SIGKILL) e não deixou nenhuma linha de encerramento no log. O nginx deixou de lhe mandar pedidos logo a seguir ao SIGTERM, por isso houve 0 erros (241/241 com 200). Algum *hook* fica pendurado: candidatos são o `quit()` de um cliente Redis, o `io.close()` ou o pool do `pg` (não isolado).
- Porque importa:
  - Cada rolamento leva +30 s por réplica.
  - Tudo o que corre depois do *hook* pendurado não corre: o *flush* final das filas de auditoria (`audit.service.ts:118`) e de acessos de leitura (`acesso-leitura.service.ts:39`). A auditoria ainda em memória perde-se a cada deploy.
- Recomendação:
  - Registar o início e o fim de cada fase do encerramento.
  - Pôr *timeouts* explícitos nos `onModuleDestroy` (Redis `disconnect()` ao fim de 2 s).
  - Fazer o *flush* da auditoria em `beforeApplicationShutdown`, antes de fechar o resto.
  - Ensaio que exige saída com código 0 em menos de 10 s.
- Esforço: S.

**OPS-08 · Médio · Bug: migrações sem disciplina de expandir/contrair. Já existe um `RENAME COLUMN` que parte o rolamento e o rollback**
- Onde: `apps/api/prisma/migrations/20261122100000_plano_alta_afebril_latino/migration.sql:3` (`ALTER TABLE "planos_alta" RENAME COLUMN …`). Nenhuma migração usa `lock_timeout` nem `CREATE INDEX CONCURRENTLY` (0 em 36). A CI só verifica se as migrações batem certo com o schema.
- O que se observa: `ALTA-DISPONIBILIDADE.md` diz que as alterações têm de ser aditivas, mas nada o impõe. Durante o rolamento as réplicas antigas continuam a servir já com a migração aplicada, e um `RENAME`/`DROP` dá-lhes 500 nessa tabela. O rollback do `deploy.sh` não desfaz o schema. Sem `lock_timeout`, um `ALTER TABLE` numa tabela grande e movimentada (por exemplo `audit_logs` ou `registos_medicacao`) fica à espera de um lock e bloqueia todas as escritas atrás dele.
- Porque importa: um deploy "sem paragem" pode, sem ninguém notar, ter erros durante minutos e deixar de ter caminho de volta.
- Recomendação:
  - Pôr um linter de migrações na CI (Squawk, ou uma regra simples por grep) que recusa `DROP`, `RENAME`, `ALTER … TYPE`, `SET NOT NULL` sem `NOT VALID` e `CREATE INDEX` sem `CONCURRENTLY`, salvo com a etiqueta `contract-ok` no PR.
  - Pôr `SET lock_timeout = '5s'` no início de cada migração.
  - Documentar o padrão em `MIGRACOES.md`.
- Esforço: S.

**OPS-09 · Médio · Melhoria: o deploy espera por um backup lógico completo. Com dados reais, isso e o base backup semanal empurram o RTO e a janela de deploy para horas**
- Onde: `scripts/deploy.sh:194` (passo 5: `backup-all.sh` completo = `pg_dump` + `tar` de todos os uploads + envio para o bucket). `docker-compose.prod.yml` (contentor `backup` com `cpus: 0.25`, `memory: 256M`). `basebackup.sh` corre ao domingo.
- O que se observa:
  - Antes de cada migração faz-se um dump gzip-6 da base inteira e um tar de todos os anexos (DICOM, fotografias), decifrados e verificados duas vezes, com 0,25 CPU. Hoje são segundos (28 MB).
  - Para 300 camas (estimativa abaixo: 30–60 GB/ano de base com o trilho de auditoria, e dezenas de GB de anexos), passa a uma ou várias horas, e cada deploy ou correção urgente fica à espera.
  - Com base backup semanal, o restauro PITR de sábado reproduz até 7 dias de WAL. O RTO de 60 min fica por provar (ver OPS-04).
- Recomendação:
  - Antes da migração, chega `SELECT pg_create_restore_point('deploy-vX.Y.Z')` mais a confirmação de que o WAL está arquivado e enviado. O PITR já cobre o caso.
  - O dump lógico fica só no cron diário.
  - Base backup diário (ou incremental com o `pg_basebackup --incremental` do PG17, ou pgBackRest).
  - Dar ao contentor de backup 1 CPU durante a janela noturna.
- Esforço: S/M.

**OPS-10 · Médio · Funcionalidade nova: a contingência depende de imprimir com o sistema no ar. A "folha de reserva a partir do backup" só existe no papel**
- Onde: `docs/CONTINGENCIA-CLINICA.md` §2–3 ("a chefia pede à TI a folha de reserva do serviço gerada a partir da última cópia de segurança"). Não há script, rota nem procedimento que a gere (grep em todo o repositório).
- O que se observa:
  - A folha de contingência é ótima, mas só existe se cada enfermeiro a imprimir no início do turno.
  - Se a falha ocorrer antes da impressão (por exemplo às 07:55, numa troca de turno), ou durar mais de 24 h, a "folha de reserva" exige restaurar um backup cifrado com `age` numa máquina com a aplicação. São horas, com a TI sob pressão.
  - Não há posto de contingência (*downtime workstation*, o equivalente ao "BCA" dos HIS comerciais).
- Recomendação:
  - Um trabalho a cada 1–2 h que gera o PDF da folha de cada serviço e o grava cifrado num posto de contingência por piso, com impressora local e UPS, fora do host da aplicação.
  - Ensaiar uma vez por trimestre "sistema em baixo às 07:55".
  - Acrescentar ao procedimento o que fazer quando o tempo real cai mas a API responde (o OPS-01 é exatamente esse caso).
- Esforço: M.

**OPS-11 · Médio · Melhoria (não verificado na rede real): limite de logins por IP no nginx. Atrás de NAT, VDI ou proxy, a troca de turno bloqueia**
- Onde: `nginx/templates/nginx.conf.template:61,224` (`zone=login rate=5r/m burst=3`, chave `$binary_remote_addr`).
- O que se observa: são 5 logins/min por IP, mais 3 de *burst*. Muitos hospitais do SNS servem os postos por Citrix/VDI ou saem por um proxy: todos os profissionais aparecem com 1 a 3 IPs. Às 08:00, com 40–60 enfermeiros a entrar, a fila de 429 dura 8–12 min. Nesta revisão bastou um teste para esgotar o limite.
- Recomendação:
  - Confirmar a topologia com a TI do hospital antes de entrar em produção.
  - Se houver NAT/VDI, limitar por `numeroFuncionario` na API (o throttler já está no Redis) e manter no nginx só um teto alto por IP (por exemplo 60r/m).
  - Lista de IPs de VDI com limite próprio.
- Esforço: S.

**OPS-12 · Médio · Melhoria (OPS-09 da revisão anterior: passo 2 por fazer): um só host aplicacional e o nginx como ponto único de falha, sem procedimento de manutenção do host**
- Onde: `docs/ALTA-DISPONIBILIDADE.md` §2–3 (documentado, decisão adiada). `docker-compose.prod.yml` (`curasphere-nginx` com nome fixo e portas do host).
- O que se observa:
  - O SLO declarado é 99,9 % (43 min/mês). Só os *patches* de kernel e do Docker do host (mensais, com reinício) e a atualização da imagem do nginx (recria o contentor, cortando todos os WebSockets) já consomem uma boa parte.
  - Não há runbook de "manutenção planeada do host": aviso aos serviços, impressão das folhas, janela de manutenção.
- Recomendação:
  - Segundo host aplicacional com keepalived/VRRP (ou o balanceador do hospital), já que a aplicação está pronta para isso.
  - Até lá, um runbook de manutenção planeada com janela às 03:00–04:00, folhas impressas e o modo de manutenção do nginx (página estática com a hora de regresso).
  - Medir a disponibilidade real (SLO) e não só a declarada.
- Esforço: M (runbook: S).

### Baixos

**OPS-13 · Baixo · Melhoria: com uma réplica parada, um pedido em cada ~6 s demora 2 s**
- Reprodução: com `api-2` parada e 5 pedidos/s, todos os pedidos deram 200, mas houve picos de **2013 ms** às 17:00:51, 17:00:59 e 17:01:07. O nginx volta a tentar a réplica morta a cada `fail_timeout=5s` e espera o `proxy_connect_timeout 2s` (o IP desaparecido não responde com RST).
- Recomendação: `proxy_connect_timeout 500ms` (os contentores estão no mesmo host), `max_fails=2 fail_timeout=30s`, e em alternativa uma verificação ativa (nginx plus/angie, ou HAProxy).
- Esforço: S.

**OPS-14 · Baixo · Bug: o Redis expulsa chaves de segurança com `allkeys-lru`**
- Onde: `docker-compose.prod.yml` (redis `--maxmemory 256mb --maxmemory-policy allkeys-lru`).
- O que se observa: o mesmo Redis guarda caches (descartáveis) e estado de segurança com TTL: o anti-replay SAML, o desafio WebAuthn e os bloqueios do throttler. Sob pressão de memória, o LRU pode apagar uma marca de anti-replay ou de bloqueio antes do TTL. Há ainda um cliente ioredis sem *handler* de erro (`[ioredis] Unhandled error event` no stderr, fora do JSON do pino), visto no teste do OPS-01.
- Recomendação: `volatile-lru` e TTL em todas as caches. Ou duas bases/instâncias: cache com LRU, estado com `noeviction`. Mais um *handler* `on('error')` em todos os clientes.
- Esforço: S.

**OPS-15 · Baixo · Melhoria: o exporter e o backup ligam-se como superuser**
- Onde: `docker-compose.prod.yml` (`postgres-exporter` `DATA_SOURCE_NAME` com `DB_USER`, contentor `backup` com `POSTGRES_USER`).
- Recomendação: papel `curasphere_monitor` (`pg_monitor`), papel `curasphere_backup` (`pg_read_all_data` + `REPLICATION` só para o `pg_basebackup`) e `sslmode` no exporter quando a BD estiver noutro host.
- Esforço: S.

**OPS-16 · Baixo · Melhoria: o RPO real ultrapassa o declarado, e os SLO não têm alertas de consumo**
- O que se observa:
  - Com `archive_timeout=300` e o envio para fora do host por cron `*/5`, o pior caso na perda do host **sem réplica** é ~10 min, não os 5 min do `DR-RUNBOOK.md` §1. O `WalSemCopiaExterna` só dispara aos 30 min.
  - Os SLO (99,9 %, p95 < 1 s) estão escritos, mas os alertas são de limiar fixo. Não há *burn-rate* nem painel de orçamento de erro, e o SLO não tem indicador por jornada clínica (registar uma administração, por exemplo).
- Recomendação: declarar RPO ≤ 10 min (ou segundos com a réplica ligada), alertar o `WalSemCopiaExterna` aos 15 min, regras de *burn-rate* multi-janela (1 h/6 h) e um SLI para `POST /medicacao/*/administrar`.
- Esforço: S.

### Contagem
Crítico 1 · Alto 5 · Médio 6 · Baixo 4 (16 achados).

### 2.1 Performance e capacidade (medido a 14/12, instalação local, 30 pedidos sequenciais por endpoint)

| Endpoint (enfermeiro 00003) | p50 | p95 | Tamanho |
|---|---|---|---|
| `GET /doentes` | 16 ms | 38 ms | 9,7 KB |
| `GET /doentes/:id` | 17 ms | 69 ms | 5,4 KB |
| `GET /medicacao/mar` | 10 ms | 36 ms | 13 KB |
| `GET /resumo/meu-turno` | 42 ms | 84 ms | 4,1 KB |
| `GET /dashboard/news2?ambito=meus` | 14 ms | 24 ms | 0,1 KB |
| Web `/meu-turno` (SSR com dados) | 70 ms | 108 ms | 98 KB |
| Web `/mar`, `/doentes` | 23–24 ms | 48–55 ms | ~111 KB |
| `GET /dashboard/executivo` / `qualidade` (direção) | 6 / 13 ms | 14 / 26 ms | 1,7 / 5,4 KB |

- Sem Redis, os mesmos endpoints mantêm p95 < 90 ms (as caches caem para a BD sem custo visível a esta escala).
- Recursos (`docker stats`, em repouso): API 223–229 MiB de 1 GiB, web 138 MiB, Postgres 84 MiB de 2 GiB, Redis 8 MiB e nginx 17 MiB. Há margem larga.
- A base tem 28 MB, 163 tabelas e o `pg_stat_statements` ativo. As consultas que mais pesam são **escritas**: `INSERT notificacoes_inapp` (299 chamadas, média de 15 ms) e `INSERT alertas_clinicos` (média de 73 ms), por causa do trigger de auditoria por linha e do *fan-out* (confirma o BE-08, o BE-17 e o QA-12, sem achado novo). O pool está bem: 17 ligações `idle` da app, `max_connections` 150 para 2 × 20.
- Estimativa para **300 camas** (não verificada em carga, porque o k6 está partido; ver OPS-06):
  - ~150 sessões em simultâneo na troca de turno e 5–15 pedidos/s em regime, com picos de 50/s.
  - Os tempos acima, feitos com 16 doentes, chegam com folga para os endpoints com âmbito (o enfermeiro vê 6–10 doentes). Os de serviço inteiro (`?todos=true`, risco clínico, dashboards) precisam de ser medidos com 300–500 doentes.
  - O crescimento é dominado pelo trilho de auditoria. ~800 B por linha × ~150–300 mil linhas/dia (trigger em 160 tabelas, mais notificações) dá **~40–90 GB/ano** só em `audit_logs`, mais WAL proporcional. Daí a urgência do particionamento (BE-08) e do OPS-09.
  - Host recomendado: 8 vCPU, 32 GB, NVMe de 500 GB para a BD, mais o host da réplica igual.

## 3. Top 5 (o que fazer primeiro)

1. **OPS-01**: reconexão infinita do adaptador Socket.IO, `catch` no `publish` e alerta crítico com o adaptador desligado. O tempo real dos alertas clínicos não pode depender da sorte.
2. **OPS-02 + OPS-03**: nome do projeto compose e etiquetas por serviço no Alloy e no Prometheus; *heartbeat* externo e sonda fora do host. Sem isto, os incidentes não se veem nem se explicam.
3. **OPS-06**: pôr a CI agendada a verde (2 correções de uma linha), tornar o E2E noturno bloqueante para o release e obter a primeira linha de base k6 com 500 doentes.
4. **OPS-05**: cortar a primeira release real, com `cosign` obrigatório e instalação em staging.
5. **OPS-04**: restauro semanal automático de um backup de produção num host de DR, com métrica e RTO real.

## 4. O que está bem (não mexer)

- **Deploy em rolamento** (`lib-rolamento.sh`): contentores novos fora da rede de balanceamento até estarem prontos, prontidão ≠ liveness, recargas graciosas do nginx. Verificado: uma réplica parada sob carga deu 0 erros em 241 pedidos.
- **PITR com WAL** cifrado (`age`), enviado com `--immutable`, mais **réplica em espera** com recusa de *split brain* e ensaios no CI.
- **Alertas com ação e runbook**, `AlertasNaoEntregues`, inibição com a BD em baixo e `promtool test` na CI.
- **Hardening**: `cap_drop ALL`, `read_only`, `no-new-privileges`, imagens fixadas por *digest*, redes separadas (o nginx não vê a BD), segredos por ficheiro com rotação da `ENCRYPTION_KEY`.
- **Degradação sem Redis bem pensada** (fora o OPS-01): login, MAR e idempotência continuam a funcionar, como foi observado.
- **Documentação honesta** (`ALTA-DISPONIBILIDADE.md`, `DR-RUNBOOK.md` §6.1 "o que este drill NÃO provou"). É raro e vale muito.
- **Folha de contingência** e o procedimento clínico de falha e regresso.

---
*Ambiente: o teste do Redis (paragem às 16:57:45, arranque às 16:58:02) e a paragem da `api-2` (17:00:18–17:01:22) foram feitos a 14/12. A `api-1`, que ficou com o adaptador morto, foi reiniciada às 16:59:52. A 15/12, depois do reinício do Docker Desktop, confirmei: 6 contentores `healthy`, `https://localhost/api/v1/health/ready` → 200, e o adaptador Socket.IO ligado nas duas réplicas (`psub=2` × 2).*
