# Revisão de Segurança Aplicacional e Proteção de Dados (Sofia, Head of AppSec & Privacy)

Data: 14/12/2026 · Ambiente: https://localhost (compose `curasphere-local`, 2 réplicas da API) · Método: teste autorizado só contra localhost. Fiz um inventário automático dos 685 handlers dos 108 controladores (guards, `@Roles`, `@AcessoDoentePor`) e uma matriz de acesso pela API com sessões reais (MFA) de 13 personas. Testei 66 rotas por doente × 8 papéis × 2 doentes, e 158 listagens × 7 papéis. Testei ainda o portal do doente, li o código (auth, CSRF, SSRF, uploads, cifragem, gateway, nginx, compose), corri SQL só de leitura na BD local, o `pnpm audit` e uma pesquisa de segredos no histórico git (sem mostrar valores).

> Registos de teste criados (dados fictícios): 1 interconsulta no Fausto (CEN-06) com motivo e resposta "TESTE REVISAO SEC", aceite e respondida pelo neurologista 00013 no teste SEC-02; 1 turno de manhã de 13/12 (passado, sem passagens) criado pelo enfermeiro 00003 para o teste do PDF; 1 sessão do portal (login e logout). Nada apagado. Ficheiros temporários de SQL no contentor da BD removidos.

## 1. Resumo

A autenticação está ao nível de um sistema hospitalar sério. Tem ES256 com audiências separadas, MFA obrigatório por papel, refresh rotativo com deteção de reutilização, bloqueio de conta na BD, CSRF de duplo envio e CSP com nonce e `strict-dynamic`. Também não encontrei injeção SQL nem XSS, e os uploads verificam os *magic bytes*. O SSRF tem guarda por IP. Os contentores correm sem root, `read_only` e com `cap_drop`, e não há segredos reais no histórico git. O problema está na **autorização**, que falha aberta em duas classes de rotas. (1) Rotas sem `@Roles`: o `RolesGuard` deixa passar qualquer papel, e há 148 destas rotas com JWT. (2) Listagens e rotas por id de entidade sem `@AcessoDoentePor`: o interceptor global só vê `doenteId`. Daí vem que o TI, que por desenho não tem acesso clínico, lê diagnósticos, culturas MRSA e cirurgias de todos os internados. Qualquer médico responde a interconsultas de doentes que não pode abrir, e qualquer conta descarrega o relatório de turno em PDF. Nenhuma destas leituras fica no registo "quem viu". É a mesma causa da QA-01, da QA-07 e da QA-10. Fora do código, a replicação do Postgres entre hosts corre **sem TLS**. Faltam ainda os documentos de conformidade (AIPD, RAT, procedimento de violação/NIS2) sem os quais um hospital português não pode aceitar o sistema.

**Nota: 6/10.** A autenticação e a higiene técnica valem 8. A autorização por defeito aberta, exposta em várias dezenas de rotas, a replicação em claro e a ausência do pacote RGPD/NIS2 puxam a nota para baixo. Para um 10/10 falta que nenhuma rota nova possa nascer aberta: autorização *fail-closed* verificada por teste estrutural e por matriz papel × rota no CI.

### Matriz resumida papel × recurso sensível (observado pela API)

| Recurso | Operacional 00008 | TI 00009 | Auxiliar 00004 | Administrativo 00007 | Téc. saúde / TAE / Radiologia | Enfermeiro sem atribuição | Médico de outra especialidade | Portal | Link de família |
|---|---|---|---|---|---|---|---|---|---|
| Processo por doente (66 rotas `/:doenteId`) | 403 | 403 | 200 nos atribuídos: **tudo** (medicação, exames, alertas, MAR) (SEC-06) | só administrativos (contactos, pulseira, consentimentos, faturação) | 403 | 403 | 403 | só o próprio | estado resumido |
| Lista de doentes com diagnóstico/DNR | 200 (QA-07) | só identificação | atribuídos | só identificação | 200 (QA-07) | atribuídos | atribuídos | — | — |
| `/camas` (nome + diagnóstico + estado) | **200** | **200** | 200 | 200 | **200** | 200 | 200 | — | — |
| `/iacs/culturas` e `/iacs/dashboard` (nome + agente, ex.: MRSA) | **200** | **200** | 200 | 200 | **200** | 200 | 200 | — | — |
| `/bloco/agenda` (nome, processo, cirurgia) | **200** | **200** | 200 | 200 | **200** | 200 | 200 | — | — |
| `/sala-espera` (nome, motivo) | **200** | **200** | 200 | 200 | **200** | 200 | 200 | — | — |
| Interconsultas pendentes | 200 (QA-10) | 200 | 200 | 200 | 200 | 200 | 200 | — | — |
| Exame + laudo radiológico por id | — | — | — | — | — | **200** (SEC-02) | **200** | — | — |
| Aceitar/responder interconsulta | — | — | — | — | — | — | **200** sem acesso ao doente | — | — |
| PDF do relatório de turno | **200** | **200** | 200 | 200 | 200 | 200 | 200 | — | — |
| Acusar alerta crítico | 200 (QA-01) | 200 (QA-01) | | | | | | — | — |
| Registar/sobrescrever resultado de exame | | | | 200 (BE-05) | | | | — | — |

## 2. Achados

### Altos

**SEC-01 · Alto · Bug — Listagens sem `@Roles` nem filtro de âmbito: o TI e o operacional leem diagnósticos, culturas MRSA, cirurgias e a sala de espera de todos os doentes, sem rasto (alarga QA-07 e QA-10, com a causa comum)**
- Onde: `camas/camas.controller.ts:18` (`GET /camas`, e o SSE `:28` `/camas/eventos`), `iacs/iacs.controller.ts:19,30,51` (dashboard, culturas, surtos), `bloco/bloco.controller.ts:27,32,41` (estado das salas, agenda, agenda do mês), `sala-espera/sala-espera.controller.ts:16`, `interconsultas/interconsultas.controller.ts:35` (QA-10). A causa está em `auth/roles.guard.ts` (`if (!requiredRoles && !requiredSubRoles) return true`) e em `doentes/acesso-doente.interceptor.ts:110` (sem `doenteId` nem `@AcessoDoentePor`, a rota passa sem verificação e **sem registo de leitura**). Inventário: 148 rotas com JWT e sem `@Roles`, das quais 59 são listagens `GET` sem parâmetros.
- Reproduzir (feito): com o TI 00009, que segundo `assertAcessoDoente` "não tem acesso clínico, nem por break-glass", `GET /camas` → 200: 12 doentes com nome, `diagnosticoPrincipal`, estado e data de alta. `GET /iacs/culturas` → 200: "Jacinto Teste Melo — Staphylococcus aureus (MRSA), exsudado de ferida". `GET /bloco/agenda` → 200: nome, n.º de processo e "Colecistectomia laparoscópica". `GET /sala-espera` → 200. O operacional 00008 e os técnicos 00005/00016/00017 obtêm o mesmo. Depois destes pedidos, `acessos_leitura` não tem nenhuma linha com estas rotas (SQL só de leitura).
- Porque importa: o diagnóstico, uma infeção multirresistente ou uma cirurgia são dados de saúde (art.º 9.º RGPD). Ficam acessíveis a qualquer conta da instituição, incluindo contas não clínicas e de prestadores. Nada fica registado, por isso o hospital não consegue responder a um pedido de acesso nem investigar uma fuga. A QA-07 e a QA-10 são dois casos desta classe, e corrigi-los um a um não fecha os outros.
- Recomendação: (1) inverter o `RolesGuard` para **falhar fechado**: sem `@Roles`, recusa; as rotas para qualquer profissional declaram `@TodosOsProfissionais()`. (2) Todas as listagens com dados de doentes recebem um "filtro de âmbito" obrigatório: os clínicos veem só os doentes atribuídos ou do serviço, os não clínicos uma visão sem campos clínicos (`visaoAdministrativa`). Registam também em `acessos_leitura` os doentes devolvidos (registo agregado por pedido). (3) Teste estrutural em `estrutura.spec.ts`: nenhuma rota sem `@Roles`/declaração explícita. (4) Um teste de integração que percorra todos os papéis de `RoleConfig` contra as listagens e procure campos clínicos (a QA-16 pede a matriz; isto é o caso concreto).
- Esforço: M

**SEC-02 · Alto · Bug — Rotas por id de entidade sem verificação de acesso ao doente: radiologia, interconsultas, atos de consulta e relatório de turno**
- Onde: `radiologia/radiologia.controller.ts:23-40` (`GET/POST exame/:exameId/laudo`, `POST laudo/:laudoId/assinar`: só `@Roles('medico','enfermeiro')`; o comentário assume que todos os médicos são radiologistas). `interconsultas/interconsultas.controller.ts:45-58` e `interconsultas.service.ts:64-91` (`aceitar`/`responder`: qualquer médico, sem especialidade nem acesso; `aceitar` reescreve `medicoRespostaId` de uma já aceite). `consultas/consultas.controller.ts:115-131` (`GET/POST/DELETE :id/atos`: enfermeiro, técnico e administrativo em qualquer consulta). `turnos/turnos.controller.ts:88-92` (`GET :id/relatorio/pdf` **sem `@Roles`**; um id inexistente dá 500). `doentes/doentes.controller.ts:456-460` (`followup/:followUpId/concluir`). Nenhuma tem `@AcessoDoentePor`.
- Reproduzir (feito): o enfermeiro 00003 abre `GET /doentes/<Glória>` → 403, mas `GET /radiologia/exame/<RX da anca da Glória>/laudo` → **200** (exame, resultado e nome); `GET /radiologia/worklist` → 200 com doentes não atribuídos. O médico 00002 cria uma interconsulta de cardiologia no Fausto. O **neurologista 00013**, para quem `GET /doentes/<Fausto>` e `GET /interconsultas/doente/<Fausto>` dão 403, faz `PATCH …/aceitar` → 200 e `PATCH …/responder` → **200**, e o texto fica no processo. O operacional 00008 descarrega `GET /turnos/<id>/relatorio/pdf` → **200 `%PDF`** (o relatório inclui nome, diagnóstico, cama e tarefas pendentes de cada doente da passagem).
- Porque importa: escreve-se no processo clínico (resposta de interconsulta, laudo assinado que "alimenta o resultado do exame") sem relação com o doente. Lê-se o processo sem rasto. A ficha diz "não", e a rota ao lado diz "sim". É o mesmo padrão da QA-01 (`alertas/:id/acusar`).
- Recomendação: `@AcessoDoentePor('exame','exameId')`, `@AcessoDoentePor('laudoRadiologico','laudoId','exame.doenteId')`, `@AcessoDoentePor('interconsulta')`, `@AcessoDoentePor('consulta')`, `@AcessoDoentePor('followUpAgendado','followUpId')`. A radiologia e a resposta a interconsultas são exceções legítimas à atribuição. Para elas, criar um acesso funcional explícito (sub-papel `radiologista`; médico da `especialidadeAlvo`), registado em `acessos_leitura`, e não "qualquer médico". No turno: `@Roles` de chefias/enfermagem e `NotFoundException` em vez de `Error`. Teste estrutural: **toda** a rota com parâmetro `:id`/`:xxxId` declara `@AcessoDoentePor`, `@SemDoente('motivo')` ou verifica no handler.
- Esforço: S–M

**SEC-03 · Alto · Bug — Replicação do Postgres entre hosts sem TLS e aceite de qualquer origem**
- Onde: `postgres/pg_hba.conf` (`host replication all all scram-sha-256` e `host all all all scram-sha-256`, sem `hostssl`); `SHOW ssl` → `off` na BD; `scripts/iniciar-replica.sh:57` (`primary_conninfo` sem `sslmode`); `docker-compose.primario.yml` publica a 5432 no IP privado do host; `docker-compose.prod.yml:796` (`sslmode=disable` no exporter).
- Observado: o fluxo WAL entre o primário e a réplica no segundo host (ALTA-DISPONIBILIDADE, #203) leva **toda a BD**: diagnósticos, notas, medicação e resultados, que não estão cifrados por coluna (só o nome, os contactos e o NIF estão). Vai em claro na rede do hospital. A autenticação SCRAM protege a password, não os dados. A defesa depende só de uma regra de *firewall* descrita num comentário.
- Porque importa: o art.º 32.º do RGPD e a NIS2 (art.º 21.º, cifragem) exigem cifragem em trânsito para dados de saúde. Quem estiver na mesma VLAN (um posto comprometido, um equipamento médico mal segmentado) copia a base inteira.
- Recomendação: `ssl=on` com certificado da CA interna; `hostssl` no `pg_hba.conf` para a replicação e para a aplicação, limitado ao IP da réplica e à rede da API (nunca `all`); `sslmode=verify-full` no `primary_conninfo` e no `DATABASE_URL`. Acrescentar ao `ensaio-replica.sh` uma verificação de `pg_stat_ssl` (`ssl = t`).
- Esforço: S

**SEC-04 · Alto · Funcionalidade nova — Falta o pacote de conformidade que um hospital português exige antes de aceitar o sistema (AIPD, RAT, violação de dados, NIS2, papel do fabricante)**
- Onde: `docs/`. `SUBPROCESSADORES.md` pede uma "AIPD", mas ela não existe. Não há registo de atividades de tratamento (art.º 30.º), nem procedimento de notificação de violação (72 h à CNPD; 24 h/72 h/1 mês ao CNCS pela NIS2 / DL 125/2025), nem política de segurança ou análise de risco. Também não há matriz de perfis aprovada pelo DPO, nem modelo de DPA, nem plano de continuidade ligado à NIS2. `REGISTO-IA.md` reconhece que várias funções são dispositivo médico (MDR, Regra 11) e "alto risco" no AI Act. A `triagem-portal` é um endpoint **público** que, ligada, envia o texto livre do doente para os EUA. Não há requisitos SPMS/RSE (interoperabilidade certificada, autenticação com Cartão de Cidadão/Chave Móvel Digital no portal, registo na SPMS).
- Porque importa: sem a AIPD (obrigatória: tratamento em larga escala de dados de saúde, art.º 35.º) e sem o RAT, o DPO do hospital não pode aprovar a entrada em produção, e a CNPD pode sancionar. Um hospital é entidade essencial na NIS2: o fornecedor tem de demonstrar gestão de vulnerabilidades, notificação de incidentes e segurança da cadeia de fornecimento.
- Recomendação: produzir em `docs/conformidade/`: (1) AIPD com os riscos concretos deste relatório e da QA/BE; (2) RAT por finalidade (cuidados, portal, família, IA, faturação, investigação), com bases legais (art.º 9.º/2/h; Lei 58/2019, art.º 29.º; Lei 12/2005), prazos e destinatários; (3) modelo de DPA (art.º 28.º) e lista de subcontratantes ulteriores; (4) procedimento de violação (deteção a partir de `acessos_leitura`/alertas, avaliação, 72 h, comunicação aos titulares) e o plano NIS2 de incidentes; (5) matriz papel × dado aprovada pelo DPO, que alimenta o teste do SEC-01; (6) decisão escrita sobre MDR/AI Act (manter as funções de decisão desligadas em produção, ou iniciar a marcação CE). Para a SPMS: plano de autenticação forte no portal (CMD) e de certificação da interoperabilidade.
- Esforço: L

### Médios

**SEC-05 · Médio · Bug — A sessão do portal do doente não se revoga: o token continua válido 8 h depois do logout e da redefinição da password; o portal não tem segundo fator**
- Onde: `portal-doente/portal-doente.controller.ts:87-91` (o `logout` só apaga o cookie); `portal-jwt.strategy.ts:28-35` (verifica só `ativo`, sem versão de sessão); `portal-recuperacao.service.ts:78-90` (`redefinir` não invalida sessões).
- Reproduzir (feito): login no portal → cookie `portal_token` (HttpOnly, Secure, SameSite=Strict, 8 h). `POST /portal/logout` → 201. Com o cookie copiado antes do logout: `GET /portal/me` → **200** e `GET /portal/exportar/json` → **200** (o processo exportável inteiro).
- Porque importa: um token levado de um computador partilhado (biblioteca, lar, telemóvel de um familiar) dá 8 h de acesso ao processo, e o doente não o consegue cortar, nem mudando a password. O pessoal já tem `versaoSessao` (SEC-04); o portal ficou de fora. O portal expõe o processo exportável e só pede email e password.
- Recomendação: `versaoSessao` em `PortalDoente`, incrementada no logout, na redefinição, na recriação do acesso e na revogação do consentimento, e verificada no `validate`. Token de 30–60 min com renovação. Segundo fator opcional no portal (TOTP ou código por email), e a médio prazo autenticação por Chave Móvel Digital (SEC-04).
- Esforço: S

**SEC-06 · Médio · Melhoria — Minimização: o auxiliar atribuído recebe o processo clínico inteiro (medicação, resultados de exames, MAR, alertas, histórico da equipa)**
- Onde: `doentes/doentes.service.ts:94-125` (a atribuição dá acesso a todas as rotas do doente, seja qual for o papel); `medicacao.controller.ts` (`GET doente/:doenteId` sem `@Roles`); `GET /medicacao/mar` sem `@Roles`; `exames.controller.ts:35`.
- Reproduzir (feito): o auxiliar 00004, atribuído a 12 doentes, recebe 200 em `GET /medicacao/doente/<Fausto>` (lista de prescrições com dose e indicação), `GET /exames/<Fausto>` (resultado "K+ 6.8"), `GET /alertas/<doente>` (17 KB), `GET /medicacao/mar` (MAR de 9 doentes) e `GET /doentes/:id/equipa/historico`. A matriz mostra o mesmo em 30 das 66 rotas por doente.
- Porque importa: o assistente operacional precisa de dieta, mobilidade, isolamento, risco de queda e tarefas. Resultados laboratoriais e terapêutica estão fora da necessidade de conhecer (art.º 5.º/1/c RGPD; Lei 58/2019, art.º 29.º, sigilo). A AIPD vai pedir esta separação.
- Recomendação: acrescentar à regra de acesso uma dimensão de **categoria de dado** por papel (identificação, cuidados básicos, clínico, terapêutica, resultados), declarada por rota (`@CategoriaDados('terapeutica')`) e verificada no interceptor. Começar pelo auxiliar e pelos técnicos. Vale a mesma matriz do SEC-04 (5).
- Esforço: M

**SEC-07 · Médio · Bug — Dados em repouso: identificadores ainda em claro fora de `doentes` (além do BE-07), anexos clínicos sem cifra e sem cifra de disco exigida**
- Onde (SQL só de leitura): `checkins_sala_espera.nomeDoente` / `dataNascimento` / `numeroUtente` (2/2 em claro); `portal_doentes.email` (1/1 em claro); `acessos_familiares.email` / `nomeContacto` (1/1 em claro); `fichas_pessoais_doente.numeroSNS` (2/2 em claro: é o identificador nacional do utente); `consultas.nomeDoente` (o campo existe, hoje vazio). `common/infra/storage.service.ts:64-78`: documentos, fotografias de feridas e anexos gravados em claro no volume (`local`) ou no S3 sem `ServerSideEncryption`. A foto do doente recebe um URL assinado de **365 dias** (`doentes.service.ts:349`; o S3 aceita no máximo 7, e no modo local o URL `/v1/storage/local/…` nem tem rota). `docs/` não exige cifra de disco (LUKS) nos hosts da BD, dos uploads e da réplica, e a `ENCRYPTION_KEY` vive no mesmo host que os dados.
- Porque importa: `RGPD-DIREITOS-E-RETENCAO.md` afirma que "e-mail… [é] cifrado". Para o portal e para a família não é. O n.º SNS em claro, a data de nascimento e o nome na sala de espera identificam o doente num `pg_dump`, tal como as tabelas do BE-07. As fotografias de feridas e os documentos são o dado mais sensível e o menos protegido.
- Recomendação: juntar estes campos a `ENCRYPTED_FIELDS` (índice cego para o SNS e para o email do portal, que são chaves de pesquisa) e correr `cifrar-dados-existentes.mjs`. Cifrar os ficheiros com a mesma chave (AES-GCM por ficheiro, ou SSE-KMS no S3). Tirar o URL assinado da BD e servir a foto por rota autenticada, como os anexos. Exigir LUKS nos três hosts e documentá-lo. A prazo, pôr a chave mestra num KMS/HSM (ou Vault) fora do host.
- Esforço: M

**SEC-08 · Médio · Melhoria — Uploads sem antivírus e com documentos Office aceites (macros)**
- Onde: `comunicacao/comunicacao.controller.ts:41-48` (aceita `.doc`, `.docx`, `.xls`, `.xlsx`: a verificação é só "começa por PK" ou "D0CF11E0", e um `.docm`/`.xlsm` com macros passa); `documentos-saude.controller.ts:17-22` (aceita `application/octet-stream`, que depois cai no `default: false`); não há ClamAV nem outro motor em lado nenhum.
- Porque importa: as mensagens internas circulam entre postos clínicos. Um anexo malicioso aberto num posto Windows do hospital é o vetor clássico de *ransomware* em saúde. A NIS2 e a ISO 27799 pedem proteção contra *malware* nos pontos de entrada.
- Recomendação: digitalizar todos os uploads num contentor ClamAV (`clamd`) antes de gravar, com quarentena e alerta. Recusar Office com macros (`vbaProject.bin`) ou converter para PDF. Tirar `octet-stream` da lista.
- Esforço: S–M

**SEC-09 · Médio · Bug — O seed de teste não tem guarda de produção: apaga todos os utilizadores e cria contas com password e TOTP conhecidos, incluindo TI e direção**
- Onde: `apps/api/src/prisma/seed-test-users.ts:1-30` ("Apaga TODOS os utilizadores existentes…"; password e segredo TOTP fixos; nenhuma verificação de `NODE_ENV`, do nome da BD ou de uma variável de confirmação). Corre-se com `npx ts-node` dentro do contentor `migrate` (`scripts/ambiente-efemero.sh:97`), que existe também em produção.
- Porque importa: um engano de terminal em produção destrói as contas reais e deixa 17 contas com credenciais e 2.º fator **públicos** (o repositório é público, SEC-17). É uma porta das traseiras total, incluindo o papel de TI.
- Recomendação: abortar se `NODE_ENV=production`, se o nome da BD não for de teste, ou sem `PERMITIR_SEED_TESTE=sim`. Excluir o ficheiro da imagem de produção (`.dockerignore`/etapa de build). Um alerta de arranque se existir um utilizador com o segredo TOTP de teste.
- Esforço: S

**SEC-10 · Médio · Melhoria — Posto partilhado: o bloqueio do ecrã contorna-se num separador novo, e a sessão não tem limite absoluto**
- Onde: `apps/web/src/components/sessao-posto.tsx:18-36` (estado do bloqueio em `sessionStorage`, por separador; o próprio comentário diz "não é uma fronteira de segurança"); `auth.service.ts:418-447` (cada refresh emite um novo refresh de 7 dias: a sessão desliza sem fim e nunca volta a pedir MFA); `auth.controller.ts:48` (cookie do access de 60 min para um token de 15 min).
- Porque importa: no posto de enfermagem, quem chega a um ecrã bloqueado abre `Ctrl+T` → `/doentes` e tem a sessão do colega, com as ações registadas em nome dele. Uma sessão móvel usada uma vez por semana nunca expira. A UX-14 trata os vestígios no `localStorage`; isto é a sessão em si.
- Recomendação: guardar o estado "bloqueado" no servidor (marca na sessão, com o `JwtAuthGuard` a recusar exceto `/auth/desbloquear` e `/auth/logout`), ou pelo menos num `BroadcastChannel` + `localStorage` partilhado entre separadores. Limite absoluto de 12 h (um turno) por cadeia de refresh (`sessaoIniciadaEm` no `RefreshToken`), com MFA no fim. Tolerância de poucos segundos na deteção de reutilização, para dois separadores a renovar ao mesmo tempo não terminarem todas as sessões.
- Esforço: S–M

**SEC-11 · Médio · Melhoria (não verificado com o RNU real) — Consulta ao RNU/SPMS por qualquer n.º de utente, sem relação com o doente, sem finalidade e sem registo de leitura**
- Onde: `fhir/fhir.controller.ts:43-48` (`GET doentes/lookup-sns`, com `ti` e `direcao` em `@Roles`) e `:60-65` (`GET spms/:nsns`, médico/enfermeiro, qualquer número); `fhir.service.ts:241-300` (com `SPMS_API_KEY` definida faz o pedido; a cache em memória guarda os dados do utente em claro).
- Porque importa: o acesso ao RNU é condicionado pela SPMS à finalidade e auditado. Assim, qualquer enfermeiro consulta morada e dados de qualquer cidadão, e o hospital não tem registo de quem consultou quem. Hoje está desligado (`RNU_MODO`), mas é o código que vai ser ligado.
- Recomendação: só no fluxo de admissão/identificação (com o `doenteId` ou o episódio de urgência como contexto) e com papéis administrativos/clínicos de admissão (tirar `ti`). Registar cada consulta em `acessos_leitura` (`entidadeTipo: 'rnu'`, com o n.º em hash). Cache só no Redis cifrado.
- Esforço: S

### Baixos

**SEC-12 · Baixo · Bug — O portal confirma que um email tem conta: mensagem de bloqueio e tempo da recuperação**
- Onde: `portal-doente.service.ts:80-95` (à 5.ª falha responde "Conta temporariamente bloqueada"; um email sem conta responde sempre "Credenciais inválidas"); `portal-recuperacao.service.ts:36-66` (`await this.mailer.enviar(...)` só quando a conta existe: a resposta demora mais).
- Porque importa: o próprio código diz que "o email de um doente é dado de saúde neste contexto". Seis tentativas chegam para saber se uma pessoa é doente do hospital.
- Recomendação: a mesma mensagem e o mesmo contador para emails sem conta (bloqueio "fantasma" em Redis); envio do email em segundo plano (fila) e resposta com tempo constante.
- Esforço: S

**SEC-13 · Baixo · Bug — Cabeçalhos de segurança duplicados e contraditórios; CSP da API com `report-uri` para `http://localhost:3333`**
- Observado (`curl -I`): a web devolve `X-Frame-Options: DENY` e `SAMEORIGIN`, `Strict-Transport-Security` duas vezes (com e sem `preload`) e `X-Powered-By: Next.js`. A API devolve a CSP do helmet com `report-uri http://localhost:3333/csp-report`, que em produção vai para um endereço inexistente e em HTTP. `GET /api/v1/health` é público e diz a última migração aplicada.
- Recomendação: definir os cabeçalhos num só sítio (nginx) e tirá-los do Next/helmet, ou o contrário. `poweredByHeader: false`. `report-uri` relativo (`/api/v1/csp-report`). `/health` detalhado só na rede interna (o `/health/live` chega ao balanceador).
- Esforço: S

**SEC-14 · Baixo · Bug — As leituras pelo link da família não ficam no registo de acessos nem aparecem ao doente em "Quem acedeu"**
- Onde: `familia/familia.service.ts:54-108` (`portalDoente` não chama `AcessoLeituraService`); o interceptor não tem utilizador nesta rota pública.
- Porque importa: o link é uma credencial ao portador válida 7 dias. Se for reencaminhado, o doente e o DPO não têm como saber quantas vezes e de onde foi usado.
- Recomendação: registar cada leitura (`utilizadorRole: 'familia'`, id do acesso, IP) e mostrá-la em `/portal/acessos`. Um limite de usos por dia, com alerta.
- Esforço: S

**SEC-15 · Baixo · Bug — Webhooks: a validação do destino e o `fetch` resolvem o DNS duas vezes (DNS *rebinding*), e não há *allowlist* de saída**
- Onde: `webhooks.service.ts:62-80` (`assertUrlDestinoPublico` faz `lookup`, e o `fetch` resolve outra vez); a mesma forma em `sistemas-externos.service.ts:76`.
- Recomendação: ligar ao IP validado (um `Agent` do `undici` com `lookup` fixado, ou `connect` ao IP com o cabeçalho `Host`) e restringir a saída da rede da API a uma lista de destinos (proxy de saída), que é também um controlo da NIS2.
- Esforço: S

**SEC-16 · Baixo · Melhoria — Segregação de funções do TI: gere agendas de consultas e vê a produtividade individual de cada profissional**
- Onde: `consultas.controller.ts:27-45` (`POST/PATCH/DELETE agenda` com `ti`); `relatorios.controller.ts` (`GET /relatorios/produtividade` com `ti`, por nome de profissional).
- Porque importa: o TI pode desmarcar a agenda de um médico. A produtividade nominal é tratamento de dados de trabalhadores (Lei 58/2019, art.º 28.º) e não é função do TI.
- Recomendação: tirar `ti` destas rotas e deixar a produtividade nominal à direção/RH, com informação aos trabalhadores.
- Esforço: S

**SEC-17 · Baixo · Melhoria (OPS-13 da revisão anterior só parcial) — O repositório continua público**
- Observado: `gh api repos/…` → `visibility: public`. A proteção da `main` (ruleset), o Dependabot e o *secret scanning* com *push protection* estão ativos. Isso foi feito. Mas o código, a arquitetura de segurança, o `docs/` e as credenciais e o TOTP do seed (SEC-09) continuam à vista de todos.
- Recomendação: tornar o repositório privado, ou registar a decisão de o manter público (com o SEC-09 resolvido e sem dados de configuração de clientes) na AIPD/análise de risco.
- Esforço: S

## 3. Confirmações e causa comum de achados já reportados (só o que é novo)
- **QA-01, QA-07, QA-10 e BE-05** são todos instâncias de duas regras que falham abertas. (a) `RolesGuard` sem metadados → passa. (b) `AcessoDoenteInterceptor` sem `doenteId` nem `@AcessoDoentePor` → passa e não regista. O inventário dá 148 rotas sem `@Roles` e dezenas de rotas `:id` sem resolução para o doente. A correção estrutural está no SEC-01 (fail-closed + teste estrutural) e no SEC-02 (declaração obrigatória para parâmetros de id). Sem isto, cada revisão vai continuar a encontrar "mais uma".
- **QA-07**: confirmado, e alargado aos técnicos de radiologia (00017). O TI recebe a lista só com identificação (correto), mas obtém os diagnósticos por `/camas` (SEC-01).
- **BE-07**: confirmado, e alargado a `checkins_sala_espera`, `portal_doentes.email`, `acessos_familiares` e ao n.º SNS (SEC-07).
- **UX-14** (nomes no `localStorage` depois do logout): confirmado no código. A sessão em si fica no SEC-10.
- **SEC-17 / OPS-07 da revisão anterior** (tokens nos logs do nginx): está bem. O caminho é registado sem query string e o token da família é mascarado.

## 4. Top 5 (o que fazer primeiro)
1. **SEC-01 + SEC-02 (+ QA-01/07/10)**: autorização *fail-closed*: `RolesGuard` recusa sem `@Roles`, declaração obrigatória para listagens e para parâmetros `:id`, e um teste estrutural mais a matriz papel × rota no CI (M).
2. **SEC-03**: TLS no Postgres (`hostssl`, `verify-full`) para a replicação e para a aplicação, e o `pg_hba` limitado por IP (S).
3. **SEC-04**: AIPD, RAT, DPA, procedimento de violação/NIS2 e matriz de perfis aprovada pelo DPO. Sem isto não há aceitação (L, mas começa já).
4. **SEC-05 + SEC-10**: revogação real das sessões do portal e limite absoluto/bloqueio de posto no servidor para o pessoal (S–M).
5. **SEC-07 + SEC-08 + SEC-09**: identificadores e ficheiros cifrados, antivírus nos uploads e guarda de produção no seed (M).

## 5. O que está bem (não mexer)
- **Autenticação de pessoal**: ES256 com chave privada só na API, audiências separadas (pessoal, portal, socket, MFA), MFA obrigatório por papel e no SSO, bloqueio de conta na BD, refresh em SHA-256 com rotação e deteção de reutilização, `versaoSessao` para terminar sessões, *throttle* por utilizador e por IP com Redis.
- **CSRF** de duplo envio com comparação em tempo constante; cookies `HttpOnly; Secure; SameSite=Strict`; CORS com *allowlist* e cabeçalhos explícitos.
- **CSP da web** com nonce e `strict-dynamic`, `frame-ancestors 'none'`, HSTS com *preload*; nenhum `dangerouslySetInnerHTML` com dados; emails com `escaparHtml`.
- **Sem injeção SQL**: os `$queryRawUnsafe` só têm constantes e parâmetros posicionais, e o resto usa `Prisma.sql`.
- **Uploads**: nome aleatório criptográfico, *magic bytes*, entrega por rota autenticada com `attachment`, `nosniff` e CSP `sandbox`.
- **SSRF**: guarda por IP com IPv6 mapeado, NAT64, 6to4 e sem redirecionamentos; webhooks com HMAC e sem dados pessoais.
- **Interceptor de acesso ao doente** e o `acessos_leitura` WORM (trigger de imutabilidade), break-glass com justificação e revisão, portal isolado por `doenteId` da sessão.
- **Cadeia de fornecimento**: `pnpm audit` sem vulnerabilidades altas em runtime (15 moderadas, todas da *toolchain* de desenvolvimento/móvel; 1 alta ignorada com justificação no `.trivyignore`); nenhum segredo real no histórico git (os 6 commits com `*_KEY=` têm só exemplos); imagens com utilizador não-root, `read_only`, `cap_drop: [ALL]`, `no-new-privileges` e *digests* fixos; logs sem PII (verificado nos logs da API) e nginx sem query string.
- **Push** com conteúdo genérico por omissão; IA com pseudonimização, funções de decisão desligadas e oposição do doente respeitada.
