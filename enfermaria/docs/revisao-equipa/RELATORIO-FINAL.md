# CuraSphere: relatório final da revisão completa

**Project manager:** revisão de 14 e 15 de dezembro de 2026, sobre a versão de produção instalada localmente (`https://localhost`), com dados fictícios.
**Equipa:**
- Marta (QA);
- Rui (backend);
- Inês (frontend e mobile);
- Tiago (UX/UI);
- Sofia (segurança e RGPD);
- Pedro (DevOps/SRE);
- Dra. Helena com o Enf. Carlos (clínica e produto).

Os relatórios de cada área estão nesta pasta (`01-qa.md` a `07-clinico-produto.md`), com a reprodução, o ficheiro e a linha, e a recomendação de cada achado. Este documento junta tudo, ordena por prioridade e diz o que fazer para chegar a um 10/10.

---

## 1. Sumário executivo

**Nota global: 6/10.**
- A fundação técnica é boa e vale cerca de 8:
  - transações robustas, auditoria imutável por trigger, idempotência, cifragem de dados pessoais, 2FA;
  - duas réplicas da API, monitorização e quase 2 000 testes verdes;
  - tempos de resposta excelentes (p95 abaixo de 100 ms).
- A nota baixa por quatro razões que se repetem em todas as áreas:
  1. **Autorização "falha aberta".** Uma rota sem `@Roles` deixa passar qualquer conta, e há 148 assim. O operacional, o TI e o administrativo veem diagnósticos e culturas, e acusam alertas de sépsis, de doentes que não são deles.
  2. **Fluxos clínicos sem máquina de estados no servidor.** Medicação, transfusão, quimioterapia, exames e alta aceitam transições impossíveis: uma prescrição rejeitada pode ser aprovada, uma bolsa de eritrócitos passa num pedido de plasma, e três altas em simultâneo criam três episódios.
  3. **Sinais clínicos incoerentes.** O ecrã diz "vigiar de 4 em 4 h" quando o protocolo pede de hora a hora. Um registo parcial apaga um NEWS2 de 19. Há 4 cópias diferentes da regra de turno. Os alertas multiplicam-se: 99 % dos alertas por ler são repetições, e o que importa perde-se.
  4. **Garantias nunca postas à prova.** Nunca se fez uma release real. Nunca se restaurou automaticamente um backup. A CI noturna está vermelha há seis semanas. O teste de carga nunca passou.
- **Não está pronto para doentes reais.** Está perto de estar pronto para um **piloto num serviço de Medicina**: os bloqueadores são conhecidos, concretos e, na maioria, de esforço pequeno (S).

## 2. Notas por área

| Área | Nota | Críticos | Altos | Médios | Baixos | Total |
|---|---|---|---|---|---|---|
| QA funcional | 6 | 2 | 6 | 8 | 5 | 21 |
| Backend e dados | 6 | 1 | 5 | 11 | 5 | 22 |
| Frontend e mobile | 6 | 2 | 5 | 8 | 2 | 17 |
| UX/UI | 6 | 1 | 7 | 10 | 4 | 22 |
| Segurança e RGPD | 6 | 0 | 4 | 7 | 6 | 17 |
| DevOps/SRE e performance | 6,5 | 1 | 5 | 6 | 4 | 16 |
| Clínica e produto | 6 | 2 | 7 | 11 | 2 | 22 |
| **Total** | **6** | **9** | **39** | **61** | **28** | **137** |

**Performance: a área mais saudável.**
- Os endpoints principais respondem em 10–40 ms (p50) e abaixo de 90 ms (p95), com ou sem Redis.
- As páginas pesam ~100 KB e o maior bundle 294 KB (o limite é 400).
- A memória tem margem larga.
- Falta medir com 300–500 doentes e com o k6 a funcionar (OPS-06).

**Revisão anterior.** **13 pontos** dados como "feitos" na revisão anterior estão afinal só parciais:
- UX-01, UX-02, UX-07, UX-10, UX-12 e UX-29;
- ARQ-03, ARQ-06 e ARQ-07;
- QA-07 e QA-23;
- OPS-11, OPS-13, OPS-14 e OPS-15;
- PERF-09 e PROD-07.

Cada um está identificado no relatório da área.

## 3. Os 9 achados críticos (corrigir antes de qualquer piloto)

| # | Achado | O que acontece | Esforço |
|---|---|---|---|
| 1 | **QA-01** + SEC-01 | Qualquer conta (TI, operacional) acusa alertas de sépsis e de NEWS2 crítico de qualquer doente, e o alerta deixa de escalar. | S |
| 2 | **QA-02** | Um registo parcial (só o pulso) faz desaparecer um NEWS2 de 19 do "O meu turno", do risco clínico e da passagem ISBAR. | S–M |
| 3 | **UX-01** (confirmado no código: `pt.json` `vitals.interval`) | Com NEWS2 5–6 o ecrã diz "de 4 em 4 h", mas o protocolo e o próprio servidor pedem de hora a hora. Com NEWS2 1–4 diz 12 h, e o servidor diz 4 h. | S |
| 4 | **BE-01** | A transfusão não confere o componente nem o estado da bolsa. Passaram eritrócitos AB como "compatíveis" num pedido de plasma. | S |
| 5 | **FE-01** (confirmado no código: `lib/api.ts:83`) | A renovação da sessão nunca funciona (403 CSRF). Ao fim de 15 minutos o enfermeiro vai parar ao login e perde o que estava a fazer. | S |
| 6 | **FE-02** | A fila de registos offline não guarda quem registou. Depois de trocar de utilizador, as administrações saem em nome do enfermeiro seguinte. | S–M |
| 7 | **OPS-01** | Depois de um corte do Redis, o tempo real entre réplicas não volta e o primeiro envio derruba a API. Os alertas SOS e de sépsis não chegam. Visto ao vivo. | S |
| 8 | **CLI-01** | Os resultados críticos do laboratório (HL7) chegam sem alerta nem confirmação de leitura. As hemoculturas e a microbiologia em texto são descartadas em silêncio. | M |
| 9 | **CLI-02** | Não existe glicemia capilar nem esquema de insulina, que é o registo mais frequente de um internamento médico. | M |

## 4. Causas comuns: corrigir a raiz resolve dezenas de achados

| Tema | Achados que resolve | Correção de fundo |
|---|---|---|
| **A. Autorização "fail-closed"** | QA-01, QA-07, QA-09, QA-10, QA-14, SEC-01, SEC-02, SEC-06, SEC-16, QA-08, BE-05 | O `RolesGuard` recusa quando não há `@Roles`. Cada rota declara o âmbito do doente (atribuição, serviço, *oversight*). Um teste estrutural no CI falha se uma rota não declarar o papel e o âmbito. A matriz papel × recurso tem de ser aprovada pelo DPO (SEC-04). |
| **B. Máquina de estados única** | QA-03, QA-04, QA-05, BE-01, BE-02, BE-03, BE-05, BE-09, BE-20, CLI-07 | Um helper de transição (`updateMany where estado = origem`, devolve 409), transições declaradas por fluxo e testes de transição e de concorrência. Só o prescritor assina a sua prescrição. |
| **C. Uma fonte de verdade clínica (`libs/shared`)** | UX-01, UX-02, UX-03, UX-06, QA-02, BE-04, BE-22, FE-06, FE-09, CLI-03, CLI-11 | NEWS2 "atual", frequência de vigilância, ACVPU, escala 2 de SpO₂, regra de turno e fuso `Europe/Lisbon` num só sítio, usado pela API, pela web e pelo móvel. |
| **D. Alertas em que se confia** | CLI-01, CLI-03, CLI-04, CLI-05, QA-12, UX-13 | Poucos alertas, determinísticos, com dono, confirmação de leitura e escalada. Um alerta por estado e não por ciclo de 30 min. Um só motor de sépsis, com suspeita de infeção. Vias verdes com ecrã e relógio. |
| **E. Rede fraca, sessão e posto partilhado** | FE-01, FE-02, FE-04, FE-05, FE-07, UX-14, SEC-10 | Renovação da sessão correta, fila com dono e cifrada, *timeout* em todos os pedidos, a mesma fila no móvel, e bloqueio do posto no servidor. |
| **F. Provar as garantias** | OPS-02 a OPS-06, QA-16, BE-16, FE-12 | CI noturna verde e bloqueante, primeira release assinada em staging, restauro automático semanal, k6 com 500 doentes e logs no Loki. |
| **G. Dosagem sem ambiguidade** | BE-06, QA-06, QA-20, CLI-06, CLI-17 | Dose estruturada obrigatória ("1.000 mg" recusado). Fora do catálogo só com justificação. Lista de alto risco segundo a DGS. Perfusões e O₂ com alvo. |

## 5. Plano de ação

### Fase 0: "segurança do doente" (1–2 semanas, quase tudo S)
1. Os críticos 1, 3, 4, 5 e 7, e o UX-02, UX-03, BE-06 e BE-04 (correções de uma tarde a um dia).
2. Tema A, primeira parte: `RolesGuard` "fail-closed" e `@Roles` nas listagens expostas (SEC-01, QA-07, QA-10).
3. O crítico 2 (NEWS2 "atual" num helper único) e o crítico 6 (fila com dono).
4. Pôr a CI noturna a verde (OPS-06: duas correções de uma linha) e tornar o E2E noturno obrigatório.

### Fase 1: "fundações certas" (3–6 semanas)
1. Tema B (máquinas de estado), começando pela medicação (QA-03/04/05), depois a alta (BE-02), os exames, a quimioterapia e a transfusão.
2. Tema A completo: âmbito por id de entidade (SEC-02) e teste estrutural no CI.
3. Tema D: CLI-01 (resultados críticos), CLI-05 (pendências), CLI-03 e CLI-04 (sépsis e vias verdes), QA-12 (fadiga de alertas).
4. Tema E: FE-04, FE-05, FE-03 (um único diálogo de administração com dupla verificação no alto risco), UX-04 (modais que cabem no ecrã).
5. Operação:
   - OPS-02 (logs no Loki) e OPS-03 (alerta de fora do host);
   - SEC-03 (TLS no Postgres);
   - OPS-05 (primeira release real assinada, instalada em staging);
   - OPS-04 (restauro automático).
6. Conformidade, a começar já porque é longa: AIPD, RAT, DPA, procedimento de violação de dados (NIS2) e matriz de perfis (SEC-04).

### Fase 2: "piloto num serviço de Medicina" (2–3 meses)
1. **Glicemia e insulina por esquema** (CLI-02). Depois perfusões, fluidoterapia e O₂ com alvo, ligados ao balanço hídrico (CLI-06).
2. **Reconciliação terapêutica na ficha**, estruturada por medicamento (CLI-07). **Contenção física** (CLI-08).
3. **MAR com horas**: devido, atrasado, ordem e hora do ato (UX-07, UX-09). **Validação farmacêutica com contexto** (UX-08).
4. **Faixa de identificação fixa e atualizada** (UX-05, UX-06) e **dashboards por papel** (UX-15).
5. Escolher o hospital piloto e fazer o mapeamento HL7 (ADT, ORU, OML) para o LIS e o RIS (CLI-09).
6. **Indicadores de gestão corretos** (CLI-15): ocupação, demora média, altas até ao meio-dia, dotação.

### Fase 3: "melhor do que o SClínico" (6–12 meses)
- Integração nacional: RSE (nota de alta), PEM (receita), RNU, SINAVE.
- Carta de alta e de enfermagem geradas a partir do que já está registado (CLI-14).
- Plano de cuidados sugerido pelo perfil, com catálogo CIPE (CLI-13).
- Order sets por diagnóstico.
- Quadro de enfermaria para TV (CLI-22).
- Comunicação estruturada com a família.
- IA de resumo clínico como rascunho, com fontes citadas e auditada (enquadramento MDR e AI Act).

## 6. O que acrescentar para ser 10/10

**Para quem trabalha no turno (UX e clínica):**
1. **O turno numa só vista** (tablet na horizontal): uma grelha doentes × horas, com o NEWS2, as tomas, os sinais vitais devidos e as tarefas. Tocar numa célula abre a ação certa. Substitui os 4 ecrãs atuais: "O meu turno", MAR, Timeline e Pendentes.
2. **Ronda à cabeceira guiada:** percorre os doentes por ordem das camas e, em cada um, mostra só o que está devido agora, com um botão "Seguinte" grande.
3. **Registo de sinais vitais em menos de 30 s:** teclado numérico grande que avança pela ordem do NEWS2, com a hora do ato editável.
4. **Retomar depois de uma interrupção:** um formulário meio preenchido fica guardado num separador "Em curso", que sobrevive à navegação e ao bloqueio do posto.
5. **Um único indicador de risco** (NEWS2, sépsis, idade da medição, tendência) com forma, ícone e texto além da cor, igual em todos os ecrãs.
6. **Pendentes que dizem o quê e levam lá:** "Amélia — Braden por fazer" abre a escala já no doente.
7. **Escrever uma vez:** a avaliação inicial lança as escalas, as escalas sugerem o plano, o plano gera as tarefas, e tudo compõe a carta de alta.

**Tecnologia à cabeceira (frontend):**
8. **PWA de tablet a sério:**
   - fila offline cifrada (IndexedDB + WebCrypto) e com dono;
   - Web Push para alertas críticos;
   - funcionamento também na horizontal;
   - leitura de código de barras no iPad (`zxing-wasm`, porque o Safari não tem `BarcodeDetector`).
9. **Troca rápida de utilizador no posto** (crachá NFC/QR + PIN) sem fechar o doente aberto.
10. **Atalhos de teclado no MAR** (↑/↓, A administrar, N não administrada).
11. **Móvel com leitura offline** (FE-07) e o mesmo circuito seguro de administração do web (FE-04).

**Para a gestão e a direção:**
12. **Dashboards desenhados para a decisão de cada papel:**
    - chefe de enfermagem: camas × risco × enfermeiro, com atribuições;
    - médico: resultados e prescrições;
    - farmácia: fila de validação com antiguidade;
    - direção: segurança do doente.
    Cada número tem definição e leva até ao doente.
13. **Dotação segura** (SCD/E) e regras de descanso na escala (CLI-16).

**Qualidade da linguagem:**
14. **Glossário PT-PT** no repositório (SOS, ACVPU, turnos, unidades), com verificação automática de microcopy. Corrigir os brasileirismos ("Laudo" → "Relatório") e os valores internos que aparecem no ecrã.
15. Inglês completo, se for para vender fora: ~2 500 textos ainda fixos em português (FE-10).

## 7. O que está bem e não deve ser mexido
- Transações *Serializable* com retentativa, auditoria imutável por trigger, idempotência na BD, *crons* com líder entre réplicas.
- Cifragem de dados pessoais com índice cego, 2FA TOTP, cabeçalhos HSTS/CSP, allowlist da rede interna no nginx, imagens assinadas e rollback automático no deploy.
- Limites de dose, alergias por marca e por classe, regras de NEWS2 e de vigilância no servidor (o erro está só no texto do ecrã).
- Performance, tamanho dos bundles e testes unitários (muitos e verdes).
- Documentação operacional (alta disponibilidade, recuperação, contingência, segredos).

## 8. Decisões que são tuas
1. **Hospital piloto e serviço.** Sem isto não há mapeamento HL7 nem validação clínica real (CLI-09).
2. **DPO e pacote de conformidade** (AIPD, RAT, DPA). Pode precisar de apoio jurídico (SEC-04).
3. **Classificação como dispositivo médico (MDR)**: as regras de NEWS2, sépsis e doses podem torná-la um. Decide se avanças com a marcação CE ou se limitas as funções de apoio à decisão.
4. **Licença da CIPE** para o plano de cuidados (CLI-13).
5. **O repositório continua público** (SEC-17). Para um produto hospitalar, recomendo torná-lo privado.

## 9. Dados de teste criados nesta revisão (só na instalação local)
- Registos fictícios marcados nas doentes CEN-01, CEN-05 e CEN-06: prescrições, sinais vitais, notas e uma administração.
- 6 doentes "Qa Teste…", um deles com alta por óbito.
- Registos "TESTE REVISAO BE/SEC".
- Ficou por resolver um alerta de sépsis gerado em teste (CEN-05).
- Nada disto toca no repositório nem em produção. Para voltar ao estado limpo, apaga a instalação local e volta a criá-la.

**Próximo passo recomendado:** começar a Fase 0. São ~10 correções pequenas que eliminam 7 dos 9 críticos e podem ficar feitas em 1–2 semanas, num lote de PRs.
