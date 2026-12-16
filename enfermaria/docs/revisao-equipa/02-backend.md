# Revisão Backend — API, libs/shared e modelo de dados (Rui, Principal Software Engineer)

Data: 14/12/2026 · Ambiente: https://localhost (2 réplicas da API, Postgres `curasphere-db`) · Método: leitura do código (`apps/api`, `libs/shared`, `prisma/schema.prisma` e 36 migrações), SQL só de leitura na BD local, testes unitários (`pnpm nx run @org/api:test`: 206 suites, 1949 testes, todos verdes) e reprodução pela API com sessões reais (médico 00002, farmacêutico 00006, administrativo 00007).

## 1. Resumo

A infraestrutura de dados é bastante melhor do que a média. Há transações `Serializable` com retentativa automática do 40001 e a autoria dos triggers de auditoria vai por GUC. A idempotência vive na BD e os crons elegem líder entre as 2 réplicas. O dia clínico tem um helper com fuso explícito e a cifragem tem rotação de chave. Os 1949 testes unitários passam. O problema está **acima** dessa base, nas regras de domínio. Há fluxos clínicos inteiros sem máquina de estados nem validação do lado do servidor: transfusão (componente), quimioterapia, resultados de exames e alta concorrente. Aí a API aceita o que o cliente mandar. Reproduzi um achado crítico: a API regista como "compatível" a **transfusão de concentrado de eritrócitos AB a um doente sem grupo tipado, num pedido de plasma**. Reproduzi também cinco altos: três altas em paralelo dão 3 episódios e 3 ADT A03; um plano de quimioterapia com 43 g de cisplatina e um ciclo readministrado que apaga a toxicidade; resultados de exames sobrescritos pelo administrativo; e "1.000 mg" lido como 1 mg. Encontrei ainda um MAR que fica vazio nos primeiros 30 min de cada turno (e 1 h desfasado no verão), por causa de cópias da regra de turno que o UX-12 devia ter eliminado.

**Nota: 6/10.** A fundação (transações, auditoria, idempotência, coordenação entre réplicas, testes) vale 8. Mas um 10/10 num registo clínico exige que **cada** transição de estado clínico seja validada no servidor, de forma atómica e testada. Hoje isso só acontece no circuito do medicamento (e mesmo aí com as falhas da QA-03/04/05). Transfusão, quimioterapia, exames e alta ainda confiam no cliente.

> Registos de teste criados (só dados fictícios, com "TESTE REVISAO BE" no texto): no Fausto (CEN-06), 1 bolsa `REVBE-EC-AB-…` (farmacêutico), 1 pedido de plasma e 1 registo de transfusão; 1 plano de quimioterapia "TESTE REVISAO BE (nao real)" com 3 ciclos (sem endpoint para o suspender, fica `ativo`), que gerou um alerta de toxicidade grau 3; 1 exame "TESTE REVISAO BE", agora `em_progresso`, com um episódio de faturação automático; Amoxicilina, já descontinuada. Na Elvira, Tramadol "1.000 mg", já descontinuado. Doente novo "Revbe Teste Altadupla" (admitido e com 3 altas). Não apaguei nada.

## 2. Achados

### Críticos

**BE-01 · Crítico · Bug — Transfusão: a API não confere o componente nem o estado da bolsa. Eritrócitos AB passam como "compatíveis" num pedido de plasma a um doente sem grupo**
- Onde: `transfusao/transfusao.service.ts:245-293` (`administrar`). A compatibilidade (`verificarCompatibilidade`, `:52-82`) usa a tabela do **componente do pedido** (`pedido.componente`), nunca `bolsa.componente`. Do estado da bolsa só se recusa `transfundida` (`:251`). Uma bolsa `descartada`, ou `reservada` para outro doente (`reservadaParaId ≠ pedidoId`), é aceite. O `reservarBolsa` (`:187-212`) também não compara o componente. Só a lista `bolsasCompativeis` filtra por componente, e é só uma sugestão ao cliente.
- Reproduzir (feito): o farmacêutico cria a bolsa `concentrado_eritrocitos AB+` (201). O médico cria um pedido `plasma_fresco_congelado` em emergência para o Fausto, que não tem grupo tipado (201). `POST /transfusao/pedido/:id/administrar {bolsaId: <a bolsa AB de eritrócitos>, segundoVerificadorId: …}` → **201**, `compativel: true`. Num doente sem grupo, a regra de plasma aceita AB (dador universal de plasma). Para eritrócitos, AB é o recetor universal, não o dador: é a reação hemolítica aguda clássica.
- Porque importa: é o erro transfusional mais grave que existe, e o sistema regista-o como verificado. O BA-05 anterior fechou o grupo do doente, mas o componente ficou aberto. A dupla verificação humana existe, mas o servidor devia ser a última barreira, como é no medicamento.
- Recomendação: em `administrar` e `reservarBolsa`, exigir `bolsa.componente === pedido.componente` (ou um mapa explícito de equivalências: `sangue_total` ↔ eritrócitos), `bolsa.estado ∈ {disponivel, reservada}` e, se reservada, `reservadaParaId === pedidoId`. Calcular a compatibilidade com `bolsa.componente`. Recusar quando o pedido já está `administrado` ou já atingiu `numeroUnidades`. Pôr `CHECK` em `bolsas_sangue.estado`. Testes: um por componente (eritrócitos AB num pedido de plasma deve dar 400), bolsa descartada, bolsa reservada para outro pedido.
- Esforço: S

### Altos

**BE-02 · Alto · Bug — Altas concorrentes: 3 pedidos dão 3 episódios, 3 sumários e 3 ADT A03 (todos 201)**
- Onde: `doentes/alta.service.ts:93-97`. O `doente.ativo` lê-se **fora** da transação. A transação começa em `:136`. `episodios/episodios.core.ts:63-79`: sem episódio ativo, o `fecharEpisodio` **cria um episódio novo e fecha-o**. `prisma/prisma.service.ts:95`: o conflito `Serializable` repete só o *callback*, e a verificação de fora não se repete. Falta um índice único parcial "um episódio ativo por doente".
- Reproduzir (feito): admitir "Revbe Teste Altadupla" e fazer 3 × `POST /doentes/:id/alta-estruturada` em paralelo → 3 × **201**. Na BD ficam 3 `episodios_internamento` (n.º 1, 2 e 3, todos `alta`, a mesma `dataAdmissao`), 3 `sumarios_alta` e 3 `ADT^A03` na fila HL7 de saída. Os efeitos fora da transação também se triplicam (follow-ups, carta por IA, webhook).
- Porque importa: o episódio é a unidade de faturação, de indicadores (demora média, readmissões) e de RNU. O HIS recebe três altas. Um duplo clique ou um reenvio da fila móvel chega para isto. O mesmo padrão (ler fora e escrever dentro) existe noutros fluxos (BE-09).
- Recomendação: reler `doente.ativo` e o episódio ativo **dentro** da transação, com `SELECT … FOR UPDATE` na linha do doente. O `fecharEpisodio` não deve criar episódios em silêncio: sem episódio ativo, 409. Criar `CREATE UNIQUE INDEX … ON episodios_internamento("doenteId") WHERE estado = 'ativo'`. Aceitar `Idempotency-Key` na alta. Teste de integração com 3 altas em paralelo (1×201, 2×409).
- Esforço: S

**BE-03 · Alto · Bug — Quimioterapia sem máquina de estados nem plausibilidade: o farmacêutico "prescreve", 43 g de cisplatina sem aviso, e a readministração apaga a toxicidade**
- Onde: `oncologia/oncologia.service.ts:36-54` (`criarPlano`), `:79-86` (`agendarCiclo`), `:88-123` (`administrarCiclo`, sem leitura de estado e sem transação); `oncologia.controller.ts:29` (`@Roles('medico','farmaceutico')` para criar o plano); `dto/criar-plano.dto.ts` (`farmacos` sem `ValidateNested` nem limites); `schema.prisma` `CicloQuimioterapia` (sem `@@unique([planoId, numero])`).
- Reproduzir (feito, Fausto): o farmacêutico cria o plano com `pesoKg: 900, alturaCm: 300` e Cisplatina `5000 mg/m²` → **201**, BSA **8,66 m²**, dose calculada **43 300 mg** (`limitada: false`). O médico agenda o ciclo n.º 1 duas vezes e o ciclo n.º 7 num plano de 1 ciclo → 3 × 201. Administra o ciclo 1 com toxicidade **3** → 201. Volta a administrá-lo com toxicidade **0** → 201. O registo é **sobrescrito** (hora, autor e toxicidade 3 perdidos). O aviso diz "0d após o anterior", porque se compara consigo próprio.
- Porque importa: os citostáticos são medicação de alto risco, onde os erros de 10× (vírgula decimal, peso trocado) matam. Aqui não há limite de mg/m² nem de BSA. Não há validação farmacêutica nem dupla verificação, e não fica registada a dose realmente administrada. Um papel não prescritor cria o plano. Nenhum dos testes (unitários ou de integração) cobre isto.
- Recomendação: máquina de estados para o ciclo (`agendado → validado(farmácia) → administrado | adiado | cancelado`) com `updateMany where estado = …` e 409. Imutável depois de `administrado`: correções por adenda. Plano só por médico, com validação farmacêutica. `@@unique([planoId, numero])`, `numero ≤ ciclosPrevistos`. Plausibilidade: BSA 0,3–3,0 m², mg/m² máximo por fármaco (catálogo) com override justificado, e um aviso se o peso diferir mais de 10 % do último peso registado. Gravar a dose administrada por fármaco. Endpoints para suspender e concluir o plano.
- Esforço: M

**BE-04 · Alto · Bug (UX-12 da revisão anterior só parcial) — O MAR do enfermeiro fica vazio nos primeiros 30 min de cada turno e, no verão, desfasado 1 h**
- Onde: ainda há 4 cópias da regra de turno, todas com `agora.getHours()` (relógio do **servidor**) e com as fronteiras antigas (manhã até às 16:30, tarde 16:00–23:30, noite a partir das 23:30): `medicacao/medicacao.service.ts:672-678` (`mar`, usado pela web e pelo móvel), `doentes/doentes.service.ts:441-449` (`resolverResponsavel`), `tarefas/tarefas.service.ts:89-97` (`listarPorResponsavel`, usado em "Os meus pendentes") e `contingencia/contingencia.service.ts:44-51`. A regra única está em `libs/shared/src/lib/turnos.ts` (manhã 08–16, tarde 16–24, noite 00–08, passagem de 30 min) e em `common/clinico/turno-em-curso.ts`, com hora de Lisboa. Os contentores correm em **UTC** (`date` nas réplicas: UTC).
- Observado (código): entre as 08:00 e as 08:30, o `mar()` devolve o turno `noite` da véspera. O enfermeiro da manhã tem o MAR **vazio exatamente na toma das 08:00** (a âncora dos horários-padrão, `posologia.ts:14`). O mesmo acontece às 16:00–16:30. A tarde perde o MAR às 23:30, meia hora antes do fim do seu turno. No horário de verão (UTC+1), com o servidor em UTC, tudo isto desloca-se 1 h: das 08:00 às 09:30 de Lisboa o MAR mostra a noite. O `turnoEmCurso()` partilhado já resolve as duas coisas, mas estes 4 sítios não o usam. Os crons também não têm `timeZone`: o relatório da passagem (`relatorios-agendados.service.ts:15`, `'0 7 * * 1-5'`) sai às 08:00 no verão.
- Porque importa: o MAR é o ecrã da administração. Vazio na hora da toma, o enfermeiro trabalha de memória ou atrasa a medicação. As tarefas e o "responsável" de um pedido caem na pessoa errada.
- Recomendação: substituir as 4 cópias por `filtroHorarioTurnoAtivo()` / `turnoEmCurso()` (o enfermeiro que sai continua a ver os seus doentes durante a passagem). Pôr `timeZone: 'Europe/Lisbon'` em todos os `@Cron` (ou `TZ` na imagem). Uma regra ESLint a proibir `getHours()`/`setHours()` em `apps/api` (há 78 usos de `setHours`/`getHours`/`toISOString().slice(0,10)`). Testes com relógio falso em julho e às 08:10.
- Esforço: S

**BE-05 · Alto · Bug — Resultados de exames: o administrativo regista e sobrescreve resultados, e o estado é livre (resultado → solicitado, cancelado → em progresso)**
- Onde: `exames/exames.controller.ts:39-49`. O `PATCH :id/resultado` aceita `administrativo` e `farmaceutico`. O `PATCH :id/estado` recebe `@Body('estado') estado: string`, sem DTO. `exames.service.ts:27-35` (`registarResultado` não lê o estado nem guarda a versão anterior) e `:75-78` (`atualizarEstado` grava `estado as any`).
- Reproduzir (feito): o médico pede um exame. O administrativo 00007 regista "K+ 3.9" → 200 `resultado_disponivel`. O mesmo administrativo regista "K+ 6.8" → 200 (o primeiro resultado desaparece do registo). O médico muda o estado para `solicitado` → 200. `estado: "xyz"` → **500**. O administrativo cancela → 200. O médico muda para `em_progresso` → 200 (exame cancelado reaberto). A faturação automática é *check-then-insert* fora da transação (`:39-41`) e pode duplicar sob concorrência.
- Porque importa: um resultado laboratorial alterado sem rasto clínico visível e por quem não é técnico nem clínico é um risco direto (potássio 3,9 vs 6,8). É também um problema médico-legal. A auditoria por trigger guarda a escrita, mas a ficha mostra só o último valor.
- Recomendação: o resultado só por `tecnico_saude` (ou integração LIS) e médico; correção por adenda com motivo, mantendo a versão anterior visível. `estado` por DTO `@IsIn` e transições explícitas com `updateMany where estado`, 409 nas inválidas. O mesmo para `bloco.controller.ts:51`, `faturacao.controller.ts:72` e `sala-espera.controller.ts:38` (também `@Body('estado')` sem validação). Faturação automática com `upsert` numa chave única (`notas` → `origemId` único).
- Esforço: S–M

**BE-06 · Alto · Bug — "1.000 mg" é lido como 1 mg: o separador de milhares português desliga a dose máxima**
- Onde: `medicacao/limites-dose.ts:36-45` (`parsearDose`: o regex `(\d+(?:[.,]\d+)?)` trata `.` e `,` como decimal).
- Reproduzir (feito, Elvira): `prescrever {nome:'Tramadol', dose:'1000 mg', 8/8h}` → **409 DOSE** (certo). `dose: '1.000 mg'` → **201**, gravado "1.000 mg", e o MAR mostra "1.000 mg" (que em PT se lê mil).
- Porque importa: em PT-PT o ponto separa os milhares. O caso mais perigoso (1 g escrito "1.000 mg") passa por 1 mg na verificação de dose máxima e de dose por 24 h. A dose estruturada (UX-17) existe, mas `doseValor` fica `null` quando vem só o texto.
- Recomendação: recusar com 400 os números ambíguos (`\d{1,3}\.\d{3}` sem unidade de volume), aceitar só a vírgula como decimal e exigir `doseValor` + `doseUnidade` na API (o texto passa a ser composto, nunca interpretado). Testes de tabela: "1.000 mg", "1,5 g", "0,5 mg", "μg" grego (hoje dá 400 "ilegível").
- Esforço: S

### Médios

**BE-07 · Médio · Bug — O nome do doente está cifrado em `doentes`, mas fica em claro noutras 3 tabelas. A anonimização RGPD não as limpa**
- Onde: `notificacoes_inapp.titulo/corpo` (107 linhas com nomes de doentes, por exemplo "🔴 NEWS2 CRÍTICO — Fausto Teste Neves"), `alertas_clinicos.mensagem` ("ALERTA SÉPSIS — …") e `hl7_mensagens.conteudoRaw`. O segmento PID leva o nome, a data de nascimento e o n.º SNS em claro (`hl7/hl7-saida.service.ts:30-40`). A anonimização (`rgpd/rgpd.service.ts:96-114`) não toca em nenhuma destas tabelas.
- Verificado por SQL só de leitura. `doentes.nome` = `enc:…`, mas `SELECT … FROM notificacoes_inapp WHERE titulo ~ 'Teste'` → 107.
- Porque importa: a cifragem do nome (ARQ-01/S-14) promete uma proteção que um `pg_dump` destas tabelas anula. Um processo "anonimizado" continua identificável pelas notificações e pelo HL7.
- Recomendação: notificações e alertas guardam `doenteId` e compõem o nome na leitura (ou cifram `titulo`/`corpo`). `conteudoRaw` cifrado e purgado depois da entrega confirmada (por exemplo, 30 dias). A anonimização percorre todas as tabelas com `doenteId` e texto livre (há já a lista da exportação RGPD).
- Esforço: M

**BE-08 · Médio · Melhoria — Crescimento sem retenção: auditoria por trigger em 160 tabelas (incluindo as técnicas), sem particionamento e sem purga das tabelas de volume**
- Onde: `information_schema.triggers` tem auditoria em 160 tabelas. Entre elas estão `notificacoes_inapp` (o 2.º maior emissor de linhas de auditoria, 1550 em ~1 dia de teste), `presenca_online`, `desafios_mfa`, `refresh_tokens`, `acessos_leitura` (a auditoria de leituras auditada) e `leituras_monitor`. `audit_logs` e `acessos_leitura` não são particionadas. Não há purga para `notificacoes_inapp`, `acessos_leitura`, `hl7_mensagens` nem `leituras_monitor` (só `chaves_idempotencia`, `desafios_mfa` e o quiosque).
- Porque importa: com monitores ligados (1 leitura/min/cama) e a fadiga de notificações da QA-12, são dezenas de milhões de linhas por ano em `leituras_monitor`, `notificacoes_inapp` e `audit_logs`, mais a sua auditoria. Os índices crescem, o VACUUM e os backups (RPO/RTO do OPS-02) pioram, e uma retenção de 6 anos sem partições não se consegue cumprir nem purgar.
- Recomendação: tirar a auditoria de linha das tabelas técnicas (notificações, presença, MFA, tokens, acessos). Particionar `audit_logs`, `acessos_leitura` e `leituras_monitor` por mês (`pg_partman`) e arquivar as partições antigas (WORM em armazenamento frio). Definir retenção por tabela em `docs/RGPD` e num cron com líder. Medir com o `seed-volume` (PERF-09).
- Esforço: M

**BE-09 · Médio · Bug — Leituras e escritas separadas fora de transação, sem concorrência otimista (causa da QA-04 e de outras corridas)**
- Onde: o padrão `findUnique → if (estado) → update({ where: { id } })` está em `medicacao.service.ts:723-741` (validar/rejeitar: é a **causa da QA-04**, porque o `where` não tem o estado esperado), `:820` (`aprovarPrescricaoMedico`, **causa da QA-03**), `notas-clinicas.service.ts:42-54` (editar uma nota que acabou de ser assinada), `transfusao.service.ts:122-137` (`cancelarPedido`: verifica `administrado` fora da transação, que corre no isolamento por omissão, e pode cancelar um pedido entretanto administrado), `exames.service.ts`, `faturacao.service.ts:152-163`, `bloco.service.ts:79-88`. O bloqueio de edição de notas no Redis faz `get` seguido de `set` (`gateway/events.gateway.ts:322-328`), e não `SET NX`. Em toda a API não há nenhum `updatedAt`/versão usado como condição de escrita.
- Porque importa: entre a leitura e a escrita, outro utilizador (ou a outra réplica) muda o estado, e a transição inválida passa. É exatamente o que a QA viu na validação farmacêutica.
- Recomendação: um helper `transitar(tx, modelo, id, de: Estado[], para, dados)` que faz `updateMany({ where: { id, estado: { in: de } } })` e lança 409 com `count === 0`, usado em todas as máquinas de estado. Adotar `If-Match`/`versao` nas edições de texto clínico (notas, planos). `SET key val NX EX 300` no bloqueio.
- Esforço: M

**BE-10 · Médio · Melhoria — Efeitos laterais sem *outbox* transacional (HL7, webhooks, follow-ups, IA)**
- Onde: `alta.service.ts:158-170`, `webhooks.service.ts:46-83`, `medicacao.service.ts:565`. Tudo corre depois do `commit`, em *fire-and-forget*. O ADT vai para `hl7_mensagens` numa escrita separada e os webhooks não têm retentativa nem persistência. Não há fila durável (nem BullMQ nem tabela de outbox).
- Porque importa: um restart a meio do deploy (OPS-09) ou um erro transitório perde a mensagem para o HIS ou o webhook, sem rasto. Em corridas, os efeitos multiplicam-se (BE-02: 3 × A03).
- Recomendação: tabela `outbox` escrita **na mesma transação** do ato clínico, com um *worker* (com líder) que entrega com retentativa, *backoff* e *dead letter*. O HL7 de saída passa a ser uma vista dessa outbox.
- Esforço: M

**BE-11 · Médio · Bug (ARQ-07 da revisão anterior só parcial) — Erros engolidos que aparecem ao clínico como "sem dados"**
- Onde: `doentes/doentes.service.ts:562,568` (`gerarResumoAlta`: com erro na BD, as notas clínicas e os exames passam a `[]`, e é este resumo que alimenta o sumário e a carta de alta), `:870,888` (`timeline`), `dashboard/dashboard.service.ts:202-204` (urgência, bloco e ausências passam a 0), `outcomes/outcomes.service.ts:68,77` (a taxa de readmissão passa a 0 %). São 34 `.catch(() => …)` sem log, fora das retentativas de Redis.
- Porque importa: um resumo de alta sem exames, ou uma readmissão de 0 %, parecem dados verdadeiros. Os sítios do ARQ-07 usam o `registarFalha`, mas estes ficaram de fora e o `estrutura.spec` não os apanha.
- Recomendação: usar `registarFalha(...)` e devolver a secção com `indisponivel: true`, para a UI mostrar "não foi possível carregar". Alargar a guarda do `estrutura.spec` a `.catch(() =>` sem log.
- Esforço: S

**BE-12 · Médio · Bug (ARQ-06 da revisão anterior só parcial) — Cinco clientes Anthropic fora do `IaNucleoService`, sem *timeout*. A prescrição fica à espera do LLM**
- Onde: `new Anthropic()` em `medicacao.service.ts:83`, `feridas.service.ts:22`, `guidelines.service.ts:30`, `stewardship.service.ts:39` e `triagem-portal.service.ts:22`. O núcleo afirma que "todas as chamadas ao LLM passam por `callAI`" (`ia-nucleo.service.ts:37-41`). Em `prescrever`, `await this.explicarInteracoesIA(...)` (`medicacao.service.ts:322`) corre **depois** do commit e com o *timeout* por omissão do SDK (10 min, 2 retentativas).
- Porque importa: estas chamadas escapam às métricas, ao orçamento (`ai-budget`), ao registo `aiDecisao` e ao portão único. Com o fornecedor lento, o médico vê a prescrição "pendurada" e reenvia. Esse reenvio é travado pela verificação de duplicação (409), mas confunde.
- Recomendação: um único cliente injetável com `timeout` de 8–15 s e `maxRetries: 1`. Todas as funções passam por `callAI`. A explicação das interações vai em segundo plano (via *socket* ou *polling*) e não no caminho da resposta.
- Esforço: S–M

**BE-13 · Médio · Melhoria — A pesquisa de doentes pelo nome faz *seq scan* (`LIKE '%token%'` sem índice)**
- Onde: `prisma/encryption.middleware.ts:274` (`nomeBusca: { contains: ' <hmac> ' }`). Em `pg_indexes` não há nenhum índice em `doentes."nomeBusca"` e o `pg_trgm` não está instalado.
- Porque importa: a pesquisa (PERF-05) corre a cada tecla na admissão e nos seletores. Com o índice mestre de um hospital (centenas de milhares de processos), cada pesquisa lê a tabela toda e decifra lotes.
- Recomendação: guardar os tokens como `text[]` (`nomeBuscaTokens`) com um índice **GIN** e pesquisar com `@>`, que é igualdade exata de tokens e não precisa de LIKE. Validar com `EXPLAIN` no `seed-volume`.
- Esforço: S

**BE-14 · Médio · Melhoria — Contratos HTTP inconsistentes e OpenAPI quase vazio**
- Onde: zero `@ApiResponse`/`@ApiOkResponse` em toda a API, e `@ApiTags` em 2 de 108 controladores. A paginação tem três formatos: `/doentes` → `{data,total,page,limit,totalPaginas}`; `/notificacoes` → `{total,naoLidas,pagina,totalPaginas,notificacoes}`; `/alertas`, `/camas`, `/consultas` e `/medicacao/prescricoes-ativas` → array simples. Há 13 `@Body('campo')` primitivos que fogem ao `ValidationPipe` (ver BE-05). `libs/shared/src/lib/contratos` tem só `clinico.ts`.
- Porque importa: a web, o móvel e as integrações (HIS, FHIR) não têm um contrato verificável. As diferenças de forma geram erros na UI e o OpenAPI não serve para integrar parceiros.
- Recomendação: um envelope único `{ data, meta: { total, pagina, limite } }`. DTOs de resposta em `libs/shared` usados nos controladores (com `@ApiOkResponse({ type })`). Gerar o `openapi.json` no CI (mesmo com o Swagger desligado em produção) e fazer *diff* de quebras nos PRs. Proibir `@Body('x')` por lint.
- Esforço: M

**BE-15 · Médio · Melhoria — Os dois maiores serviços concentram as regras mais críticas**
- Onde: `medicacao/medicacao.service.ts` com **1306** linhas e 7 dependências. Junta prescrição, administração (5 certos e BCMA), MAR, validação farmacêutica, propostas, *timeline*, etiquetas/QR, ajuste renal e IA. `doentes/doentes.service.ts` com **1018** linhas: risco clínico, resumo de alta, *timeline*, follow-ups (cron), problemas, ficheiro pessoal, isolamento e responsável. Seguem-se `ai-clinico.service.ts` (655), `auth.service.ts` (581) e `sinais-vitais.service.ts` (553). Total da API: 45 082 linhas não-teste em 628 ficheiros.
- Porque importa: é nestes ficheiros que vivem os achados de estado (QA-03/04/05, BE-04). Com responsabilidades misturadas, a cobertura por ficheiro (57 % dos ramos na medicação) esconde fluxos sem teste nenhum.
- Recomendação: partir a medicação em `PrescricaoService`, `AdministracaoService`, `ValidacaoService` (com a máquina de estados do BE-09), `MarService` e `EtiquetaService`. Partir os doentes em `RiscoClinicoService`, `ResumoDoenteService` e `FollowUpService`. Mínimos de cobertura por ficheiro novo.
- Esforço: M

**BE-16 · Médio · Melhoria — Testes: muitos e verdes, mas nenhum cobre corridas nem as transições destes fluxos**
- Observado: 206 suites e 1949 testes passam. São fortemente baseados em *mocks* (1837 `jest.mock`/`mockResolvedValue`), por isso nenhuma corrida nem nenhum isolamento são testados em unitário. Os mínimos globais são baixos (30 % dos ramos). Há 33 ficheiros de integração: a concorrência só aparece em 3 (idempotência, segurança clínica, turnos). Faltam testes de integração (para além dos que a QA-16 já lista) para: oncologia (0), exames (0), transfusão com componente ou bolsa errados, alta concorrente, turno/MAR com relógio de verão, e `parsearDose` com separador de milhares. O CI corre em UTC, por isso os erros de fuso do BE-04 passam.
- Recomendação: correr a suite também com `TZ=Europe/Lisbon` e um relógio falso em julho. Criar uma pasta `int-spec/concorrencia` com `Promise.all` nos fluxos de estado (alta, validação, transfusão, ciclo). Testes de transição gerados a partir da tabela de estados de cada domínio. Subir os mínimos de ramos dos ficheiros críticos a cada PR.
- Esforço: M

**BE-17 · Médio · Melhoria (não verificado em carga) — Cada escrita direta vira uma transação interativa, e o *fan-out* de notificações pode esgotar o pool**
- Onde: `prisma/prisma.service.ts:109-140`. O proxy de escrita (ARQ-02) embrulha **cada** `create`/`update` direto em `$transaction` com `set_config`: são 4 idas à BD em vez de 1 e uma ligação presa durante esse tempo. `notificacoes.service.ts:176-181`: o `enviarParaRole` faz `Promise.all` de N `enviarParaUtilizador` (1 transação + 1 consulta de dispositivos por utilizador). Na alta (`alta.service.ts:163`) notifica **todas** as auxiliares do hospital. O pool é de 20 (`DB_POOL_MAX`) por réplica.
- Porque importa: com 200 auxiliares, uma alta abre 400 operações concorrentes contra 20 ligações. Os pedidos clínicos esperam (`pool_timeout` 10 s) ou falham.
- Recomendação: `createMany` para as notificações (uma transação) e destinatários por serviço/cama, não por papel. No proxy, agrupar o `set_config` e a escrita numa única instrução (`WITH ctx AS (SELECT set_config(...)) INSERT …`) ou usar `SET LOCAL` só nas tabelas auditadas. Medir com o teste de carga (PERF-09).
- Esforço: M

### Baixos

**BE-18 · Baixo · Melhoria — Integridade declarativa incompleta**
- Os 24 `CHECK … NOT VALID` do ARQ-22 nunca foram validados (`VALIDATE CONSTRAINT` não existe em nenhuma migração). Faltam domínios em `bolsas_sangue.estado`, `pedidos_transfusao.estado` e no estado de exames por API (BE-05). Falta `@@unique([planoId, numero])` nos ciclos e o índice único parcial do episódio ativo (BE-02). Há duas migrações com o mesmo nome (`20261107211138_alta_unica_isbar` e `…211205_alta_unica_isbar`, esta vazia). Para a QA-02, falta o índice parcial `sinais_vitais("doenteId", data DESC) WHERE news2 IS NOT NULL`, que torna barato o "último NEWS2 calculado".
- Recomendação: migração que corrige dados e faz `VALIDATE CONSTRAINT`. Acrescentar os `CHECK`/`UNIQUE` em falta. Apagar a migração vazia antes da próxima instalação nova.
- Esforço: S

**BE-19 · Baixo · Bug (ARQ-03 da revisão anterior só parcial) — Ainda há `ON DELETE CASCADE` em registos clínicos filhos**
- Onde: `RegistoMedicacao ← Medicacao`, `RegistoTransfusao ← PedidoTransfusao`, `ReacaoTransfusional ← RegistoTransfusao`, `LaudoRadiologico`/`FicheiroExame ← Exame`, `Parto`/`RegistoPartograma ← Gravidez`, `CicloQuimioterapia ← PlanoQuimioterapia`, `FotoFerida ← AvaliacaoFerida`, `NotaClinicaAdenda ← NotaClinica` (46 cascatas no total). Hoje os pais só se removem logicamente, mas um `DELETE` manual ou de script apaga administrações, transfusões e partos.
- Recomendação: `Restrict` em todos os filhos clínicos. Um trigger `BEFORE DELETE` que recuse nas tabelas clínicas (como no WORM de `acessos_leitura`).
- Esforço: S

**BE-20 · Baixo · Bug — A alta apaga as atribuições do turno corrente e descontinua a medicação sem autor nem motivo**
- Onde: `alta.service.ts:153-155` (`deleteMany` em `atribuicoes_doente`/`atribuicoes_horario_turno` desde a meia-noite **local do servidor**, com `new Date(agora.toDateString())`) e `:152` (`medicacao.updateMany` sem `descontinuadoPorId`/`motivoDescontinuacao`, os campos que o QA-14 anterior criou).
- Porque importa: perde-se quem cuidou do doente no próprio dia da alta (indicadores, investigação de eventos adversos), e as prescrições terminam sem rasto de quem as fechou.
- Recomendação: fechar as atribuições (com `fimEm`) em vez de as apagar. Na alta, `descontinuadoPorId = utilizador.sub` e `motivoDescontinuacao = 'Alta (episódio n.º X)'`.
- Esforço: S

**BE-21 · Baixo · Bug (lido no código) — A `Idempotency-Key` não está ligada ao corpo do pedido**
- Onde: `common/infra/idempotency.interceptor.ts:56`. A chave é `ator + método + rota + chave do cliente`, sem *hash* do corpo.
- Porque importa: um cliente com um erro (a mesma chave em duas administrações diferentes da mesma rota) recebe a resposta da primeira e a segunda **não é gravada**, sem erro nenhum.
- Recomendação: guardar o SHA-256 do corpo com a reserva. Com a mesma chave e outro corpo, responder 422 (como a especificação IETF de *Idempotency-Key*).
- Esforço: S

**BE-22 · Baixo · Funcionalidade nova — NEWS2 sem a escala 2 de SpO₂ (doentes hipercápnicos)**
- Onde: `libs/shared/src/lib/news2.ts:103-108` (só a escala 1). O comentário de `o2Suplementar` no `schema.prisma` chama-lhe "Scale 2", o que está errado.
- Porque importa: num DPOC com alvo de 88–92 %, uma SpO₂ de 89 % dá 3 pontos e gera alertas falsos crónicos, o que agrava a fadiga de alertas da QA-12.
- Recomendação: um campo `escalaSpO2` por doente (decisão médica registada) e a tabela da escala 2 do RCP no helper partilhado.
- Esforço: S

## 3. Causas no código de achados da QA (só o que é novo)
- **QA-04**: `medicacao.service.ts:723-741`. O `update` usa `where: { id }`, sem o estado de origem, e o mesmo padrão repete-se fora da medicação (BE-09). A correção estrutural é o helper `transitar(...)` com `updateMany` condicionado.
- **QA-03**: `medicacao.service.ts:820` (`aprovarPrescricaoMedico`) cai no mesmo padrão. Vale a pena corrigir as duas juntas, com uma única tabela de transições.
- **QA-02**: falta o índice parcial em `sinais_vitais` (BE-18). Sem ele, o helper "último NEWS2 calculado" obriga a percorrer o histórico do doente.
- **QA-11** (duplicados sem SNS): o mesmo problema estrutural do BE-02. Não há chave natural nem `Idempotency-Key` na admissão nem na alta.

## 4. Top 5 (o que fazer primeiro)
1. **BE-01**: na transfusão, conferir o componente e o estado da bolsa (incluindo a reserva para o pedido certo) e calcular a compatibilidade pela bolsa, com testes (S).
2. **BE-09 + QA-03/04 + BE-05 + BE-03**: um helper único de transições (`updateMany where estado`, 409), aplicado à validação, à proposta, a exames, à quimioterapia, à faturação e ao bloco. Resultados de exames imutáveis e ciclos de quimioterapia com validação e plausibilidade (M).
3. **BE-02**: alta atómica (verificações dentro da transação, `FOR UPDATE`, índice único parcial do episódio ativo, sem episódio criado em silêncio) e `Idempotency-Key` na alta e na admissão (S).
4. **BE-04**: acabar com as 4 cópias da regra de turno (MAR, tarefas, responsável, contingência), pôr `timeZone` nos crons e testar com `TZ=Europe/Lisbon` no verão (S).
5. **BE-06 + BE-07**: dose sem ambiguidade (estruturada obrigatória, "1.000 mg" recusado) e PII fora das notificações, dos alertas e do HL7, com a anonimização completa (S–M).

## 5. O que está bem (não mexer)
- `PrismaService.$transaction`: retentativa automática de 40001/`TransactionWriteConflict` nas `Serializable`, autoria por GUC `SET LOCAL` para os triggers e cifragem também dentro do `tx`.
- `tryBecomeLeader` (advisory lock + *lease* em `cron_locks`) usado em **todos** os 15 crons, e a idempotência guardada na BD com reserva atómica (`INSERT … ON CONFLICT … WHERE expirado`) e expiração da reserva.
- `dia-clinico.helper.ts` e `turno-em-curso.ts` (fuso explícito com `Intl`, verão tratado). O problema é só não serem usados em todo o lado.
- O motor de prescrição (alergia por classe e por marca, duplicação por DCI, interações com fonte e versão, override justificado e persistido) e a administração com os 5 certos verificados no servidor e o BCMA.
- `ValidationPipe` global com `whitelist` + `forbidNonWhitelisted` e DTOs em quase todos os 253 `@Body()`. Os *caps* de paginação funcionam (`limit=100000` passa a 100).
- A cifragem com rotação de chave e índice cego, a cache de sessão com difusão entre réplicas e os 1949 testes verdes com mínimos de cobertura por ficheiro crítico.
