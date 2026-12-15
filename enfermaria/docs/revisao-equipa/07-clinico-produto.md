# Revisão Clínica e de Produto (Dra. Helena, Clinical Product Lead, com o Enf. Carlos)

## 1. Resumo

**Nota: 6/10.**

O CuraSphere já não é o protótipo da revisão anterior. Hoje tem:
- NEWS2 correto segundo o RCP, com "parâmetro isolado a 3" e score inconclusivo;
- escalas validadas e calculadas no servidor, com ação associada (Braden e Morse com cortes configuráveis);
- vigilância com periodicidade, alta estruturada, referenciação RNCCI/CSP e ensinos;
- dotação por horas de cuidados e indicadores sensíveis aos cuidados, com definição versionada.

Isto é raro num produto desta idade.

Mesmo assim, um serviço de Medicina não arranca com ele amanhã, por três razões:
1. **Falta trabalho diário essencial:** glicemia capilar e insulina, perfusões e oxigénio, contenção física e reconciliação à admissão a sério.
2. **Duas cadeias de segurança estão partidas:**
   - os resultados críticos do laboratório chegam sem alerta, e as hemoculturas perdem-se;
   - a sépsis e as vias verdes geram ao mesmo tempo falsos positivos e falsos negativos, em três mecanismos paralelos.
3. **O ruído de alertas do motor de pendências** enterra o que importa.

Corrigidos estes pontos, o núcleo de enfermagem fica ao nível do SClínico, e em vigilância e alta fica acima.

Âmbito: percorri a app como enfermeiro no browser (00003: dashboard, ficha, plano de cuidados, vitais e escalas) e pela API como médico (00002), chefe de enfermeiros (00015), farmacêutico (00006) e direção (00001). Li as regras clínicas em `libs/shared` e `apps/api/src/app`.

Registo de teste criado: sinais vitais em Elvira Teste Moura (CEN-05) a 15/12 às 19:44, com a nota "Teste revisão clínica CLI". Gerou o alerta de sépsis do CLI-03, que ficou por resolver.

Não repito o que as outras áreas já reportaram:
- UX-01 e UX-02: frequência NEWS2 e "incompleto";
- UX-03: AVPU sem "C";
- BE-22: escala 2 de SpO₂;
- FE-03: dupla verificação no MAR;
- QA-12: fadiga de alertas dos sinais vitais;
- BE-01: transfusão;
- BE-03: quimioterapia;
- QA-03 a QA-06: validação farmacêutica e prescrição.

## 2. Inventário rápido dos módulos (o que existe)

| Área | Estado clínico |
|---|---|
| Admissão, camas, episódios, transferências internas | Feito e utilizável |
| Sinais vitais, NEWS2, PEWS, dor como 5.º sinal vital, periodicidade | Bom (ver UX-01/02/03, BE-22) |
| Escalas: Braden, Morse, Barthel, NRS-2002, FOIS, Glasgow, RASS, CPOT, FLACC, SOFA, PHQ-9, GAD-7, FIM, MRC, CTG, Apgar | Motor no servidor. Faltam escalas-chave (CLI-12) |
| Plano de cuidados (avaliação inicial, diagnósticos, intervenções, execuções) | Estrutura feita, conteúdo mínimo (CLI-13) |
| Medicação: prescrição, validação, MAR, BCMA, alergias, interações, ajuste renal, stewardship | Forte em comprimidos, fraco em perfusões, O₂ e insulina (CLI-02, CLI-06) |
| Balanço hídrico, feridas, dispositivos invasivos, IACS | Existem. Os dispositivos têm regra errada (CLI-10) |
| Sépsis, protocolos (sépsis/AVC/IAMCST) | Partido (CLI-03, CLI-04) |
| Passagem de turno ISBAR, "O meu turno", folha de contingência | Feito (ver UX-11/12) |
| Alta: requisitos, reconciliação por linha, nota de enfermagem, carta (rascunho IA, revisão, TOTP), RNCCI/CSP, ensinos | Feito, mas em texto livre e sem saída (CLI-14) |
| Interconsultas, exames/MCDT, radiologia, resultados de laboratório | Internos ao CuraSphere, sem pedidos para fora (CLI-09) |
| Dotação segura, escala, trocas, férias | Feito (CLI-16) |
| Indicadores (7 sensíveis aos cuidados), dashboards executivo e de qualidade, eventos adversos com ICPS | Parcial (CLI-15) |
| Portal do doente, acesso da família, teleconsulta, quiosque e painel de senhas | Existem |
| Especialidades (maternidade, oncologia, diálise, pediatria, bloco, urgência) | Opcionais, protótipo (AMBITO-PRODUTO) |

## 3. Achados

### Críticos

**CLI-01 · Crítico · Bug: os resultados críticos do laboratório chegam pelo HL7 sem alerta nem confirmação de leitura, e os resultados não numéricos (microbiologia, hemoculturas) são descartados em silêncio**
- **Onde:**
  - `apps/api/src/app/hl7/hl7.service.ts` (`processarOru`, ~l. 148-172);
  - `exames-lab/exames-lab.service.ts:56-63`;
  - `ai-clinico/labs-criticos.ts`;
  - `ai-clinico/ai-vigilancia.service.ts:62`.
- **O que se observa (lido no código):**
  - O ORU^R01 grava `critico: true` quando o laboratório marca HH/LL/AA, e não faz mais nada: não há alerta, notificação nem tarefa.
  - O registo manual emite apenas um evento de socket para a sala `doente:<id>`, ou seja, só o vê quem tem a ficha aberta nesse momento.
  - A única regra que olha para análises é o *watchdog* de IA. Esse *watchdog* está desligado por omissão (PROD-19), corre de 30 em 30 min e cobre apenas troponina, lactato, Hb, leucócitos e creatinina. Ignora a marca crítica do próprio laboratório, e não vê K⁺, Na⁺, glicose nem INR.
  - Se o doente se opôs à IA (SEC-19), não há nenhum alerta de análises.
  - Os OBX com valor textual (`if (isNaN(valorNum)) continue`) são saltados sem registo nem erro: "Hemocultura: *S. aureus*", "Urocultura positiva", "Pesquisa de SARS-CoV-2: positiva".
  - O OBR não é lido, por isso o resultado não fecha o pedido (`Exame` fica "solicitado").
- **Porque importa:**
  - Um K⁺ de 7,1 ou uma hemocultura positiva às 03:00 não chega a ninguém.
  - É a falha de comunicação mais citada em eventos sentinela.
  - Uma função de segurança não pode depender da IA nem da oposição do doente à IA.
- **Referências:** ISO 15189:2022 (comunicação de resultados críticos); JCI IPSG.2 / NPSG.02.03.01; Plano Nacional para a Segurança dos Doentes 2021-2026 (comunicação eficaz).
- **Recomendação:**
  1. Regra determinística, fora da IA: HH/LL/AA ou limites locais por analito → alerta de severidade 4 ao médico responsável e ao enfermeiro atribuído, com **confirmação de leitura** obrigatória ("li e atuei"), escalada se não houver confirmação em 15–30 min, e indicador de tempo até à confirmação.
  2. Guardar os OBX textuais (ST/FT/CE) como resultado qualitativo. Microbiologia positiva gera alerta e tarefa de revisão da antibioterapia (ligar ao stewardship).
  3. Ler o OBR para emparelhar com o pedido e fechá-lo.
- **Esforço:** M.

**CLI-02 · Crítico · Funcionalidade nova: não existe glicemia capilar nem esquema de insulina**
- **Onde:** `apps/api/prisma/schema.prisma`, onde não há nenhum campo ou modelo "glicemia". `CriarSinalVitalDto` e a web também não têm nada. A única menção é o ensino "Pesquisa de glicemia capilar" em `planeamento-alta.regras.ts:47`.
- **O que se observa:**
  - O enfermeiro não tem onde registar uma glicemia.
  - O médico não consegue prescrever insulina por esquema (dose em função da glicemia). A prescrição só aceita uma dose fixa (`doseValor`).
  - Não há alerta de hipoglicemia nem protocolo de correção.
- **Porque importa:**
  - Em Medicina, 25–35 % dos doentes internados são diabéticos. A pesquisa de glicemia antes das refeições e ao deitar, com a insulina associada, é dos registos mais frequentes do turno.
  - A insulina é medicamento de alto risco, e a hipoglicemia hospitalar é um evento adverso evitável.
  - Sem isto, o serviço volta ao papel ao lado do CuraSphere.
- **Referências:** Norma DGS 014/2015 (medicamentos de alto risco: insulinas); ADA *Standards of Care* 2025, cap. 16 (diabetes no internamento); JBDS-IP (Reino Unido), *Management of hypoglycaemia in hospital*.
- **Recomendação:**
  1. Registo de glicemia capilar: valor, momento (jejum, pré-prandial, pós-prandial, deitar, SOS) e hora do ato. Tendência na ficha e no MAR.
  2. Prescrição de insulina com esquema: basal, prandial e correção por intervalos, configurável por serviço. O MAR calcula a dose a partir da glicemia registada e pede a dupla verificação.
  3. Alerta de glicemia < 70 mg/dL com protocolo de hipoglicemia (regra 15/15) e reavaliação a 15 min. Alerta também para > 300 mg/dL com cetonemia.
  4. Indicador: hipoglicemias < 54 mg/dL por 1000 dias.
- **Esforço:** L.

### Altos

**CLI-03 · Alto · Bug: o rastreio de sépsis dispara "🆘 ALERTA SÉPSIS" urgente com SIRS ≥ 2 isolado, e o qSOFA do servidor não tem o critério de consciência**
- **Onde:**
  - `apps/api/src/app/sepsis/sepsis.service.ts:22-44`;
  - `sinais-vitais/sinais-vitais.service.ts:331-336`, que tem outro qSOFA, o do ecrã.
- **Como reproduzir (feito):**
  1. Como 00003, `POST /sinais-vitais/<Elvira>` com T 38,4, FC 96, FR 18, SpO₂ 97, PAS 130, AVPU A.
  2. Resultado: NEWS2 = 2 (baixo), mas `alertas_sepsis` regista `criterio: sirs, score 2` e o alerta "🆘 ALERTA SÉPSIS — … | SIRS 2/3" com **severidade 4 e urgência**. É o mesmo nível de um NEWS2 ≥ 7, com *banner* SOS à equipa.
- **O que está errado:**
  - Febre e taquicardia num pós-operatório ou com dor dão "sépsis" urgente. O SIRS tem 4 critérios, não 3: faltam os leucócitos.
  - Não se pergunta "há suspeita de infeção?".
  - O `calcularQSOFA` do servidor usa só FR ≥ 22 e PAS ≤ 100, porque o `SinalVitalParams` nem recebe o AVPU nem o Glasgow. Um doente confuso com FR 24 não dá qSOFA 2.
  - O ecrã "Vitais e escalas" mostra um qSOFA de 3 critérios, calculado noutro sítio. São dois números diferentes para a mesma pergunta.
  - "Resolver" o alerta não pede motivo ("infeção excluída", "tratada").
- **Porque importa:**
  - Os falsos positivos de urgência máxima ensinam a equipa a ignorar a sépsis.
  - Os falsos negativos atrasam a hora 1.
- **Referências:** Norma DGS 010/2016 (Via Verde Sépsis no Adulto); Singer *et al.*, JAMA 2016 (Sepsis-3); NICE NG51 (2024); *Surviving Sepsis Campaign* 2021.
- **Recomendação:**
  1. Um só motor de rastreio em `libs/shared`, com testes. A condição é **suspeita de infeção** (pergunta ao enfermeiro, ou antibiótico ou cultura em curso) **mais** critérios: NEWS2 ≥ 5, ou qSOFA ≥ 2 com AVPU/GCS, ou critérios da Norma DGS.
  2. SIRS isolado, no máximo, como informação (severidade 2).
  3. Resolução com motivo obrigatório.
- **Esforço:** M.

**CLI-04 · Alto · Bug: as vias verdes estão partidas em três mecanismos. O NEWS2 ≥ 7 ativa sozinho um protocolo de sépsis invisível e avisa todos os médicos do hospital. A Via Verde AVC não tem hora de início, NIHSS nem rastreio de disfagia**
- **Onde:**
  - `sinais-vitais.service.ts:241-243`;
  - `protocolos/protocolos.service.ts:5-20, 31-63`;
  - `MODULOS-SEM-INTERFACE.md`: "protocolos: as rotas não têm ecrã";
  - `doentes/[id]/components/sepsis-panel.tsx`;
  - `protocolo-panel.tsx`, que chama `/ai-clinico/:id/protocolo`.
- **O que se observa:**
  - Qualquer NEWS2 ≥ 7 cria um `ProtocoloClinico` de **sépsis**, seja qual for a causa (hemorragia, TEP, DPOC agudizada, insuficiência cardíaca). O protocolo traz "antibiótico de largo espectro IV" e "bólus 30 mL/kg". Na insuficiência cardíaca descompensada, isto é perigoso.
  - Nenhum ecrã da web mostra este protocolo nem os seus prazos.
  - Ao mesmo tempo é enviada a notificação "🔴 Protocolo SEPSIS activado para <nome>" a **todos os médicos** (`enviarParaRole('medico')`), não à equipa do doente.
  - Em paralelo, há o `AlertaSepsis`, com 4 caixas sem relógio da hora 1, e a "Verificação de Protocolos IA" na ficha.
  - AVC: os itens existem no servidor, mas não há ativação nem ecrã. Faltam a **hora de início dos sintomas** ou "última vez visto bem", a NIHSS, o tempo porta-TC e porta-agulha, a janela de trombectomia e o **rastreio de disfagia antes de qualquer via oral**.
  - O doente de teste "AVC isquémico" (CEN-04) tem AAS oral prescrito e nenhuma avaliação de deglutição.
  - IAMCST: o modelo de itens está vazio (`[]`).
- **Porque importa:**
  - Vias verdes intra-hospitalares (AVC ou sépsis na enfermaria) são onde os minutos contam e onde as auditorias da DGS e das ARS medem os hospitais.
  - Um protocolo que não se vê não é um protocolo.
  - A notificação global expõe o nome do doente a quem não o trata.
- **Referências:** Norma DGS 010/2016 (Via Verde Sépsis); Programa Nacional para as Doenças Cérebro-Cardiovasculares, Via Verde AVC; ESO *Guidelines* 2021 (trombólise e trombectomia); AHA/ASA 2019 (rastreio de disfagia antes da via oral).
- **Recomendação:**
  1. Um só módulo de "Vias verdes" com ecrã: ativação manual (enfermeiro ou médico) ou sugerida (nunca automática a partir do NEWS2), relógio desde a ativação, itens com prazo e responsável, e motivo de cancelamento.
  2. Sépsis: hora 1 (lactato, hemoculturas antes do antibiótico, antibiótico, fluidos se hipotensão ou lactato ≥ 4) com tempos.
  3. AVC intra-hospitalar: hora de início, NIHSS, glicemia, TC, contacto com a neurologia, e "nada pela boca até rastreio de disfagia", com bloqueio da toma oral no MAR.
  4. Notificar só a equipa atribuída e a equipa de emergência interna.
  5. Retirar o modelo IAMCST até ter conteúdo.
- **Esforço:** L.

**CLI-05 · Alto · Bug: o motor de pendências cria um alerta novo a cada 30 min por doente. São 99 % dos alertas por ler, e a falta real de uma dose de antibiótico fica escondida e perde-se**
- **Onde:** `apps/api/src/app/pendencias/pendencias.service.ts:26-45, 110-135`; `alertas/alertas.service.ts:66-79`.
- **O que se observa (pela API, como 00001):**
  - `GET /dashboard/qualidade` mostra 404 alertas por ler. Destes, 293 são `reconciliacao_medicacao_sem_mar` e 106 são `reconciliacao_prescricao_sem_validacao`.
  - Na Elvira, "Paracetamol sem registo de administração nas últimas 24h" repete-se às 18:58 e às 19:28 do mesmo dia. Na sugestão ISBAR do Duarte, "Ácido acetilsalicílico…" aparece três vezes.
  - O `setInterval` de 30 min corre em **cada réplica**.
  - A deduplicação do `criarAlerta` é de 5 min por (doente, tipo). Assim:
    - a mesma pendência volta a cada ciclo;
    - o **segundo** medicamento em falta do mesmo doente, no mesmo ciclo, é descartado, porque tem o mesmo tipo.
  - Cada alerta notifica toda a equipa do doente ("🚨 Alerta Clínico").
  - A regra "sem registo nas últimas 24 h" ignora a frequência. Um antibiótico 8/8 h falhado só é visto ao fim de 24 h, e um medicamento semanal (metotrexato) é sinalizado todos os dias.
  - Uma omissão de meropenem tem severidade 1, igual a uma validação atrasada.
- **Porque importa:** é a fadiga de alertas em estado puro. A omissão de uma dose de antimicrobiano ou de anticoagulante é um erro de medicação com dano, e aqui está enterrada no meio de centenas de avisos iguais. Este achado é diferente do QA-12, que vem dos sinais vitais.
- **Referências:** ECRI *Top 10 Patient Safety Concerns* (fadiga de alertas); ISMP (*omitted doses*); Norma DGS 014/2015.
- **Recomendação:**
  1. O alerta passa a ser um **estado** (aberto ou resolvido) por (doente, prescrição): criado uma vez e fechado quando a toma é registada ou justificada. Correr com *leader election*, como o *watchdog*.
  2. "Toma em atraso" calculada pela frequência e pelo horário (o MAR já tem as tomas do turno). A severidade depende da classe: antimicrobianos, anticoagulantes, insulina, antiepiléticos e imunossupressores ficam acima.
  3. As pendências de validação vão para a fila da farmácia, não para os alertas clínicos do doente.
- **Esforço:** M.

**CLI-06 · Alto · Funcionalidade nova: a prescrição não suporta perfusões e fluidoterapia, oxigénio com alvo de saturação, nem doses condicionais ou tituláveis**
- **Onde:** `schema.prisma`, modelo `Medicacao` (l. 713-773). Só tem `dose`, `doseValor`, `doseUnidade`, `via`, `frequencia` e SOS com intervalo e máximo. O balanço hídrico tem a categoria `soro_iv` (`schema.prisma:1056`), sem ligação a nada.
- **O que falta:**
  - **Perfusões:** solução, volume, diluição, ritmo em mL/h ou dose/kg/min, duração, início e fim da perfusão, mudança de saco, e a pergunta "corre?" em cada turno.
  - **Fluidoterapia de manutenção**, que alimentaria o balanço hídrico sozinha.
  - **Oxigénio:** dispositivo, débito e **alvo de SpO₂** (88–92 % ou 94–98 %). É isto que liga à escala 2 do NEWS2 (BE-22).
  - **Doses condicionais** ("se PAS > 160", "se dor ≥ 4") e **tituláveis** (heparina por aPTT, noradrenalina, insulina; CLI-02).
- **Porque importa:**
  - Sem perfusões, o MAR não cobre metade da medicação de um doente de Medicina ou Cirurgia: soros, antibióticos em perfusão, heparina, amiodarona, potássio.
  - O cloreto de potássio diluído em perfusão é exatamente onde ocorrem os erros graves.
  - O balanço hídrico fica manual e incompleto.
- **Referências:** BTS *Guideline for oxygen use in adults* (2017); NICE CG174 (fluidoterapia IV no adulto); Norma DGS 014/2015 (eletrólitos concentrados).
- **Recomendação:**
  1. Tipo de prescrição "perfusão" com os campos acima, cálculo de ritmo e limites por medicamento (biblioteca de diluições do serviço).
  2. Prescrição de O₂ com alvo, que define a escala de SpO₂ do NEWS2.
  3. Doses condicionais estruturadas.
  4. Registo de início, alteração e fim de perfusão que lança volumes no balanço hídrico.
- **Esforço:** L.

**CLI-07 · Alto · Bug: a reconciliação terapêutica à admissão é texto livre num ecrã da farmácia, com o ID interno do doente escrito à mão, fora da ficha e sem decisão por medicamento**
- **Onde:**
  - `apps/web/src/app/(dashboard)/farmacia-clinica/page.tsx:89-107, 306-307` (campo "ID do doente no sistema");
  - `reconciliacao-medicacao.service.ts`: `medicacaoCasa` e `discrepancias` são *strings* JSON;
  - `reconciliacao-medicacao.controller.ts:16`: só farmacêutico e médico criam.
- **O que se observa:**
  - Para registar a medicação habitual, cola-se um UUID do doente. Não há pesquisa, nem identificação visível, nem confirmação de nome e data de nascimento.
  - Cada medicamento habitual não tem decisão (manter, suspender, alterar ou substituir) nem ligação à prescrição do internamento.
  - Não há prazo nem indicador "reconciliada em 24 h".
  - O enfermeiro, que na prática faz a colheita da medicação habitual na admissão, não pode registar.
  - A alta tem reconciliação por linha (PROD-12), mas compara com o quê? Na admissão não ficou nada estruturado.
- **Porque importa:**
  - As discrepâncias não intencionais na admissão atingem 30–70 % dos doentes. A Norma DGS exige reconciliação na admissão, na transferência e na alta.
  - Escrever um UUID é um risco de identificação errada: dois identificadores, Norma DGS 018/2011.
- **Referências:** Norma DGS 018/2016 (Reconciliação da medicação); Norma DGS 018/2011 (Identificação inequívoca dos doentes); OMS *High 5s*, *Medication Reconciliation*.
- **Recomendação:**
  1. Separador "Medicação habitual" na ficha: fontes (doente, família, receitas PEM e RSE quando houver), lista estruturada a partir do catálogo, e decisão por linha feita pelo médico, que gera a prescrição ou o motivo da suspensão.
  2. Colheita pelo enfermeiro ou pelo farmacêutico.
  3. Pendência "reconciliação por fazer" às 24 h e indicador.
  4. A alta compara com esta lista.
- **Esforço:** M.

**CLI-08 · Alto · Funcionalidade nova: não há registo de contenção física (nem química)**
- **Onde:** não há nenhuma ocorrência de "contenção" na API, na web nem no *schema*.
- **O que falta:**
  - Prescrição médica de contenção: tipo, motivo e duração máxima.
  - Consentimento ou informação à família.
  - Vigilância periódica registada: circulação, pele, hidratação e eliminação.
  - Reavaliação e prazo de validade.
  - Indicador de contenções por 1000 dias.
- **Porque importa:**
  - A contenção é frequente em doentes idosos com delirium (Medicina) e tem riscos graves: lesões, asfixia, úlceras.
  - A DGS exige prescrição, vigilância e registo. A IGAS e as auditorias perguntam por isso.
  - Hoje o enfermeiro só a pode descrever em texto numa nota.
- **Referências:** Orientação DGS 021/2011 (Prevenção de comportamentos dos doentes que põem em causa a sua segurança ou da sua envolvente); Ordem dos Enfermeiros, Tomada de posição sobre contenção (2007).
- **Recomendação:**
  1. Módulo "Contenção": prescrição médica com validade máxima (por exemplo, 24 h), tarefas de vigilância 1/1 h a 2/2 h no "O meu turno", alerta quando expira sem reavaliação, sinalização na faixa de identificação e indicador.
  2. Ligar ao rastreio de delirium (CLI-12).
- **Esforço:** M.

**CLI-09 · Alto · Funcionalidade nova: para um piloto, falta o caminho dos pedidos. MCDT e interconsultas ficam dentro do CuraSphere, sem saída para o laboratório (LIS) nem para a imagiologia (RIS/PACS)**
- **Onde:**
  - `exames/` (o pedido é `tipo` + `descricao` livre + `urgente`);
  - `hl7/hl7.service.ts`, que só entende ADT e ORU, sem OBR, ORM ou OML;
  - `radiologia/`, onde o relatório é escrito no CuraSphere.
  - `INTEROPERABILIDADE.md` já declara o resto: RSE, PEM, RNU e SINAVE.
- **O que se observa:**
  - O médico pede "TC crânio-encefálica de controlo" e o pedido fica no `GET /exames/worklist` do CuraSphere. Nenhuma mensagem sai para o RIS ou o LIS do hospital.
  - O resultado do laboratório entra (ORU), mas não se liga ao pedido (CLI-01).
  - Não há catálogo de análises e exames (códigos da tabela do SNS e LOINC), nem preparação (jejum, suspender metformina antes de contraste), nem colheita com etiqueta.
  - Não há visualizador PACS (link WADO/IHE IID).
  - O SINAVE (doenças de declaração obrigatória) não existe. Uma tuberculose ou uma legionela diagnosticadas na enfermaria não geram notificação.
- **Porque importa:** num piloto real, o hospital já tem LIS (Clinidata, Glintt, etc.) e RIS/PACS. Se os pedidos não saem, há dupla requisição, ou então o CuraSphere torna-se um sistema paralelo e ninguém o usa. É o primeiro tema da reunião com o serviço de informática do hospital.
- **Referências:** HL7 v2.5.1 OML^O21 e ORM^O01, ORU^R01 com OBR; IHE *Laboratory Testing Workflow* e *Scheduled Workflow*; Lei 81/2009 e Despacho 5681-A/2014 (SINAVE); SPMS, perfis FHIR nacionais.
- **Recomendação (mínimo para piloto):**
  1. Catálogo de MCDT importável do hospital.
  2. Pedido estruturado com prioridade (rotina, urgente, emergente), informação clínica e preparação.
  3. Saída OML/ORM pela mesma fila *pull* do ADT, com receção ORU e OBR ligada ao pedido.
  4. Link para o visualizador PACS do hospital.
  5. SINAVE: pelo menos uma tarefa "notificar DDO" a partir do diagnóstico, com o código da doença.
  6. Escolher **um** hospital piloto e mapear com o seu motor de integração (ver o roteiro em `INTEROPERABILIDADE.md`).
- **Esforço:** L.

### Médios

**CLI-10 · Médio · Bug: dispositivos invasivos com regra única e errada ("≥ 3 dias → ⚠ Avaliar substituição") e sem feixes de intervenção**
- **Onde:** `doentes/[id]/components/dispositivos-panel.tsx:201-202`; `dispositivos-invasivos.service.ts`, que não tem regras.
- **Observado:** na Celeste (CEN-03), "Sonda Vesical · Inserido há 4 dias · ⚠ Avaliar substituição". A mesma regra serve para CVP, CVC, algália, SNG e tubo orotraqueal.
- **Porque está errado:**
  - Para a algália e o CVC, a boa prática é **avaliar todos os dias se o dispositivo ainda é necessário** e retirá-lo cedo, não substituí-lo por rotina.
  - O CVP substitui-se quando há indicação clínica (ou segundo a política local), com avaliação diária do local (escala de flebite).
  - A regra no ecrã leva a trocas desnecessárias e não pergunta o que reduz a infeção.
  - Não há registo do feixe de inserção nem do de manutenção.
- **Referências:** Norma DGS 019/2015 (feixe de prevenção da infeção urinária associada a cateter vesical); Norma DGS 022/2015 (feixe de prevenção da infeção relacionada com CVC); CDC/HICPAC 2011 e 2009 (CAUTI); PPCIRA.
- **Recomendação:**
  1. Regras por tipo, no servidor.
  2. Tarefa diária "mantém-se a indicação?", com resposta registada.
  3. *Checklist* do feixe na inserção e na manutenção.
  4. Escala de flebite (VIP) no CVP.
  5. Alimentar o indicador `infecao_dispositivo`.
- **Esforço:** M.

**CLI-11 · Médio · Bug: scores derivados com regras inventadas na ficha (CURB-65 para todos os doentes, SOFA "Leve" com 2 de 6 componentes)**
- **Onde:** `sinais-vitais.service.ts:339-450` (`GET /sinais-vitais/:id/scores`); `sinais-vitais-panel.tsx:307-340`.
- **Observado na Celeste** (sépsis urinária, 88 anos, 88/50):
  - "CURB-65 2/4 · Internamento · Pneumonia (sem Ureia)". Ela não tem pneumonia.
  - "SOFA 3/24 · Leve · 2/6 componentes".
- **Problemas:**
  - O CURB-65 é calculado para todos os doentes. Com pontuação ≤ 1 diz "tratamento ambulatório" a um doente internado.
  - Sem ureia é o CRB-65 (0–4), que tem cortes próprios.
  - O SOFA usa a SpO₂ como substituto da PaO₂/FiO₂ com cortes inventados, e classifica "leve" mesmo com 4 componentes por medir. Pela Sepsis-3, SOFA ≥ 2 já é disfunção de órgão.
- **Referências:** Lim *et al.*, Thorax 2003 (CURB-65 e CRB-65); BTS 2009; Vincent 1996 (SOFA); Singer 2016.
- **Recomendação:**
  1. Mostrar o CRB-65 só quando houver diagnóstico de pneumonia, com o nome e os cortes certos.
  2. O SOFA só com os componentes medidos, com "parcial (n/6)" em vez de classificação, e sem o substituto pela SpO₂ (ou, se se mantiver, explícito e validado).
  3. Mover para `libs/shared`, com testes.
- **Esforço:** S.

**CLI-12 · Médio · Funcionalidade nova: faltam escalas que um internamento usa logo**
- **Onde:** `apps/api/src/app/common/clinico/escalas-motor.ts`.
- **Em falta:**
  - **Rastreio de delirium** (4AT ou CAM; CAM-ICU nos intermédios). Complementa a UX-03 e é a base da contenção (CLI-08).
  - **Risco de TEV** (Padua no doente médico, Caprini no cirúrgico) com a profilaxia associada.
  - **NIHSS** (CLI-04).
  - **Braden Q** e uma escala de quedas pediátrica (Humpty Dumpty), já que o módulo de pediatria existe e a Morse não está validada em crianças.
  - **Escala de flebite** (CLI-10).
- **Também:**
  - Morse "moderado" não desencadeia nenhuma ação (`escala-acoes.ts`, só "alto").
  - O Glasgow não admite "T" (doente intubado).
  - Os cortes do Barthel (≤ 90 "leve", 91–100 "independente") não seguem a versão portuguesa usada pela DGS. Confirmar com a Orientação da instituição.
- **Referências:** NICE CG103 (delirium); NICE NG89 (TEV); Orientação DGS 017/2011 (Braden e Braden Q); Despacho 6634/2018 (rastreio nutricional: NRS-2002 já existe, está bem).
- **Recomendação:** acrescentar ao motor, com ação ligada (tarefa, diagnóstico sugerido, alerta ao médico no TEV) e periodicidade em `vigilancia.ts`.
- **Esforço:** M.

**CLI-13 · Médio · Melhoria (PROD-07 da revisão anterior só parcial no conteúdo): o plano de cuidados tem estrutura, mas o catálogo é mínimo e não está codificado. A avaliação inicial é texto livre e não lança as escalas**
- **Onde:** `processo-enfermagem/catalogo-base.json` (11 diagnósticos, 17 intervenções, 4 conjuntos); separador "Plano de cuidados" da ficha.
- **Observado no browser:**
  - A avaliação inicial tem 13 caixas de texto livre. Não pergunta nem lança Braden, Morse, NRS-2002, Barthel nem dor.
  - O "Juízo" é texto livre.
  - Não existem diagnósticos de uso diário: eliminação urinária e intestinal, deglutição, ventilação e limpeza das vias aéreas, risco de infeção (cateter), papel do prestador de cuidados, conhecimento sobre a doença, entre outros.
  - Pela API, o doente CEN-04 (AVC, 6 dias) tem `avaliacaoInicial: null` e nenhum diagnóstico.
  - O indicador `avaliacao_risco_24h` dá **0 %** (0/14).
- **Porque importa:**
  - Sem CIPE não há Resumo Mínimo de Dados de Enfermagem nem os indicadores que a Ordem e as ARS pedem.
  - Sem avaliação inicial estruturada, o enfermeiro escreve duas vezes.
  - O SClínico é a referência que os enfermeiros portugueses conhecem, e este plano ainda está abaixo dela.
- **Referências:** CIPE/ICNP 2019 (ICN); Ordem dos Enfermeiros, Padrões de Qualidade dos Cuidados de Enfermagem (2012) e RMDE; Orientação DGS 017/2011 (Braden nas primeiras horas).
- **Recomendação:**
  1. A avaliação inicial estruturada **inclui** as escalas obrigatórias e gera as sugestões de diagnóstico (já existe `sugestoes.ts`).
  2. Catálogo de 60–80 focos e intervenções do internamento médico-cirúrgico, com juízos em lista fechada.
  3. Decidir o licenciamento CIPE (o *mapping* SClínico é a via mais rápida para a aceitação).
- **Esforço:** L.

**CLI-14 · Médio · Melhoria: na alta, a carta médica e a nota de enfermagem são texto livre, não são pré-preenchidas com o que já está registado e não saem do CuraSphere**
- **Onde:** `doentes/carta-alta.service.ts` (só texto: rascunho IA, revisão, TOTP); `nota-alta-enfermagem-panel.tsx:16-21` (6 caixas de texto: autonomia, necessidades, ensinos, dispositivos, feridas, observações).
- **O que se observa:**
  - O enfermeiro volta a escrever à mão dispositivos (com data de inserção), feridas, ensinos e Barthel, que já estão nos registos estruturados.
  - Sem IA, a carta médica começa em branco. Não tem modelo: motivo, diagnósticos ICD-10, procedimentos, MCDT relevantes, medicação de alta com as alterações face à habitual (que vêm da reconciliação), pendentes e seguimento.
  - Nenhum dos dois documentos vai para o RSE nem para o enfermeiro ou o médico de família.
- **Porque importa:** a carta de enfermagem é o que garante a continuidade (feridas, cateteres, ensinos) e é das peças mais pedidas pelos CSP e pela RNCCI.
- **Referências:** SPMS, Nota de Alta / Carta de Enfermagem no RSE; Ordem dos Enfermeiros, Continuidade de Cuidados; Despacho 2784/2013 (RSE).
- **Recomendação:**
  1. Documentos gerados por modelo a partir dos dados estruturados, editáveis. A IA fica só para o resumo da evolução, sempre marcado e revisto.
  2. Medicação de alta tirada da reconciliação, com "novo, alterado, suspenso".
  3. Saída em PDF assinado e em FHIR `Composition`, preparada para o RSE.
- **Esforço:** M.

**CLI-15 · Médio · Bug: os indicadores de gestão estão errados ou não existem. Taxa de ocupação de 120 %, "média de internamento" ambígua, e faltam a demora média, as altas até ao meio-dia e a conformidade das escaladas**
- **Onde:** `dashboard/dashboard.service.ts:210-227, 271`; `indicadores/indicadores.definicoes.ts`.
- **Observado (`GET /dashboard/executivo` como 00001):**
  - `tendenciaOcupacao` a 14/12: **18 ocupadas de 15, taxa 120 %**. Conta todos os episódios que tocaram o dia (quem saiu às 09:00 e quem entrou às 15:00 na mesma cama).
  - `mediaInternamento: 5` não diz se é a demora média dos saídos ou a idade média dos internados.
  - O denominador são todas as camas do hospital, incluindo as que estão em limpeza.
  - O dashboard executivo mostra faturação, que numa instalação SNS deve estar desligada.
- **Faltam, para a direção e para a chefia:**
  - demora média dos saídos e demora média esperada;
  - taxa de ocupação pela definição ACSS/INE (dias de internamento / (lotação × dias));
  - altas até às 12:00 e altas proteladas (existe o endpoint, sem KPI);
  - **conformidade da escalada NEWS2** (% de NEWS2 ≥ 5 com revisão médica ≤ 60 min, ≥ 7 com resposta imediata);
  - bundle de sépsis na hora 1;
  - erros de medicação e omissões;
  - contenções;
  - tempo até à confirmação de resultados críticos.
- **Referências:** ACSS, Termos e conceitos de gestão hospitalar; RCP NEWS2 2017 (auditoria da resposta clínica); SINAS@Hospitais (ERS).
- **Recomendação:**
  1. Corrigir a ocupação: censo à meia-noite ou dias de internamento, só com camas ativas.
  2. Rotular com definição e período.
  3. Acrescentar os indicadores acima ao catálogo versionado que já existe, que tem um bom desenho.
  4. Esconder a faturação quando o módulo está desligado.
- **Esforço:** M.

**CLI-16 · Médio · Melhoria: dotação e escala. A dependência é uma heurística baseada no Barthel, e a escala permite tarde → manhã (8 h de descanso)**
- **Onde:** `dotacoes/dotacoes.regras.ts:56-62` (`categoriaDependencia`), `:129-141` (`pode`) e `:36` (`horasSemanaisMax: 40`).
- **O que se observa:**
  - A categoria I–IV sai do Barthel, com II por omissão quando não há Barthel. Em `GET /dotacoes`, 8 dos 12 doentes ficam em II por omissão.
  - Em Portugal, o enfermeiro classifica todos os dias por SCD/E, com indicadores críticos.
  - Na escala, só se proíbe manhã ou tarde depois de uma noite. A sequência **tarde (16–24) → manhã (08–16)** é aceite, com 8 h de descanso.
  - O limite semanal por omissão é de 40 h. A carreira de enfermagem no SNS tem 35 h.
- **Porque importa:** a dotação só é argumento perante a administração se a classificação for a reconhecida. O "T→M" é uma das queixas mais frequentes nas equipas, e a lei exige 11 h de descanso, salvo exceções reguladas.
- **Referências:** Regulamento OE n.º 743/2019 (dotações seguras); SCD/E (ACSS); Código do Trabalho, art. 214.º (descanso diário); Decreto-Lei 71/2019 (carreira de enfermagem, 35 h).
- **Recomendação:**
  1. Classificação diária da dependência pelo enfermeiro, em lista SCD/E simplificada, e uso dessa classificação.
  2. Regra configurável "descanso mínimo entre turnos" (11 h por omissão).
  3. Limite semanal de 35 h por omissão para o SNS.
- **Esforço:** M.

**CLI-17 · Médio · Melhoria: a lista de medicamentos de alto risco está incompleta face à Norma DGS**
- **Onde:** `apps/api/src/app/medicacao/alto-risco.ts:8-22`.
- **Faltam:**
  - cloreto de sódio hipertónico (> 0,9 %) e glicose hipertónica (≥ 20 %);
  - bloqueadores neuromusculares (rocurónio, suxametónio);
  - citotóxicos além do metotrexato;
  - sulfonilureias orais;
  - nutrição parentérica;
  - oxitocina IV;
  - cetamina e dexmedetomidina;
  - nitroprussiato;
  - fosfato de potássio;
  - fondaparinux (confirmar se as "heparinas" o apanham).
- **Ao contrário:** qualquer texto com "potássio" ou "magnésio" (citrato de potássio oral, magnésio oral) é marcado como alto risco, o que gera dupla verificação desnecessária.
- **Referências:** Norma DGS 014/2015 (Medicamentos de alto risco); ISMP *High-Alert Medications in Acute Care Settings* (2024).
- **Recomendação:**
  1. Lista configurável pela Comissão de Farmácia e Terapêutica, com classe ATC, via e concentração (o "KCl concentrado IV" é que conta).
  2. Versão e data visíveis.
- **Esforço:** S.

**CLI-18 · Médio · Funcionalidade nova: a queda é só um evento adverso, sem protocolo pós-queda**
- **Onde:** `schema.prisma`, `EventoAdverso` (l. 2672-2702).
- **O que falta:**
  - Avaliação imediata e tarefas: vigilância neurológica (Glasgow e pupilas) 1/1 h durante 24 h se houve traumatismo craniano ou se o doente está anticoagulado, com sugestão de TC.
  - Reavaliação da Morse e do plano.
  - Informação ao médico e à família.
  - Análise da queda (local, hora, contenção, medicação sedativa).
- **Referências:** NICE CG161 (*post-fall assessment*); PNSD 2021-2026 (prevenção de quedas); Norma DGS 008/2019 (Notificação de incidentes / NOTIFICA).
- **Recomendação:** registar uma queda com doente cria o conjunto pós-queda (tarefas com prazo, alerta ao médico se o doente está anticoagulado) e liga ao evento adverso.
- **Esforço:** S.

**CLI-19 · Médio · Funcionalidade nova: diretivas antecipadas de vontade e limitação de esforço terapêutico reduzidas a um booleano DNR**
- **Onde:** `Doente.decisaoNaoReanimar` (*boolean*, notas, autor).
- **O que falta:**
  - Consulta ou registo da existência de testamento vital no RENTEV e de procurador de cuidados de saúde.
  - Decisão estruturada de limitação: não reanimar, não entubar, não ir para a UCI, medidas de conforto.
  - Revisão periódica.
  - Referenciação às EIHSCP (cuidados paliativos).
- **Porque importa:** na Medicina interna, a decisão de nível de cuidados é diária e muda a resposta ao NEWS2. Um doente em fim de vida com NEWS2 ≥ 7 não deve acionar a equipa de emergência.
- **Referências:** Lei 25/2012 (Diretivas antecipadas de vontade, RENTEV); Lei 52/2012 (Cuidados paliativos); RCP NEWS2 2017 (ajuste ao plano de cuidados).
- **Recomendação:**
  1. Bloco "Nível de cuidados", com autor, data e revisão, visível na faixa de identificação.
  2. A escalada do NEWS2 respeita o nível de cuidados: alerta à equipa assistente em vez da equipa de emergência.
- **Esforço:** M.

**CLI-20 · Médio · Melhoria: interconsultas e MCDT sem prazos nem escalada**
- **Onde:** `GET /interconsultas/minhas` (00002); `exames/`.
- **Observado:** a interconsulta **urgente** "Ajuste terapêutico na insuficiência cardíaca" (Bernardo, CEN-02) está pendente desde 13/12, há mais de 48 h, sem aviso a ninguém. A TC urgente do Duarte está "solicitada" desde 13/12.
- **Porque importa:** o atraso nas interconsultas e nos exames urgentes é uma das principais causas de demora média evitável.
- **Recomendação:**
  1. Prioridade com SLA (por exemplo, urgente ≤ 24 h, emergente ≤ 1 h), contagem visível e escalada ao chefe de serviço.
  2. Indicador de tempo de resposta por especialidade.
- **Esforço:** S.

### Baixos

**CLI-21 · Baixo · Bug: terminologia em português do Brasil na radiologia ("Laudo", 17 ocorrências visíveis) e o tipo de dispositivo `tubo_orotaqueal`**
- **Onde:** `apps/web/src/messages/pt.json` e os componentes da radiologia; `schema.prisma:2247`.
- **Recomendação:**
  - Em PT-PT, usar "Relatório".
  - Corrigir o valor do *enum* com uma migração expandir/contrair (OPS-08).
- **Esforço:** S.

**CLI-22 · Baixo · Funcionalidade nova: não há quadro de enfermaria (*whiteboard*) para TV**
- **Onde:** `/painel` é só o painel de senhas da receção (`apps/web/src/app/painel/page.tsx`).
- **Recomendação:** um ecrã de serviço em modo quiosque, com token e sem nomes completos (iniciais e cama):
  - camas, enfermeiro e médico atribuídos;
  - NEWS2 e quem está em atraso de observação;
  - jejum, isolamento, risco de queda, contenção;
  - altas previstas hoje e exames do dia.

  É o que as equipas mais pedem e o SClínico não tem.
- **Esforço:** M.

### Contagem

| Gravidade | N.º |
|---|---|
| Crítico | 2 |
| Alto | 7 |
| Médio | 11 |
| Baixo | 2 |
| **Total** | **22** |

## 4. Top 5 (o que fazer primeiro)

1. **CLI-01:** resultados críticos com alerta determinístico e confirmação de leitura, e microbiologia que não se perde.
2. **CLI-03 + CLI-04:** um só motor de sépsis (com suspeita de infeção) e um módulo de vias verdes com ecrã. Acabar com a ativação automática pelo NEWS2 e com a notificação a todos os médicos.
3. **CLI-05:** pendências como estado único por prescrição. As tomas em atraso passam a ser calculadas pela frequência e a severidade pela classe.
4. **CLI-02 + CLI-06:** glicemia e insulina por esquema, depois perfusões e O₂. Sem isto, nenhum serviço de Medicina larga o papel.
5. **CLI-07:** reconciliação à admissão na ficha, estruturada e por linha, com prazo de 24 h.

## 5. O que está bem (não mexer)

- `libs/shared/src/lib/news2.ts`:
  - faixas RCP corretas;
  - "parâmetro isolado a 3";
  - `scoreMaximoPossivel` e `conclusivo`, uma ideia melhor do que a de muitos produtos comerciais.
- `escalas-motor.ts`: as escalas são validadas item a item no servidor, guardam a versão e têm cortes configuráveis para a Braden (DGS 017/2011) e a Morse.
- `escala-acoes.ts` e `vigilancia.ts`: cada escala tem consequência, e cada registo diz quando volta a ser devido. A reavaliação da dor depois de um analgésico (30 ou 60 min) está bem.
- Alta como operação única, com requisitos, e referenciação RNCCI/CSP com máquina de estados e ensinos com grau de compreensão.
- Indicadores com numerador, denominador e exclusões explícitos e versionados (`indicadores.definicoes.ts`).
- O HL7 ADT não faz a alta clínica por mensagem, e a folha de contingência existe.
- Âmbito assumido (`AMBITO-PRODUTO.md`): enfermagem no centro, e o resto desligável.

## 6. Roadmap de produto

**0–3 meses: "seguro para um piloto num serviço de Medicina"**
- CLI-01, CLI-03, CLI-04 (sépsis e AVC intra-hospitalar), CLI-05, CLI-07, CLI-17, CLI-11.
- CLI-02: glicemia e insulina por esquema.
- Das outras áreas: UX-01/02/03, BE-22, FE-03, QA-01/02.
- Escolher o hospital piloto e fazer o mapeamento HL7: ADT, ORU com OBR e, no mínimo, OML de análises (CLI-09).
- Avaliação inicial estruturada que lança as escalas (parte do CLI-13).

**3–6 meses: "melhor do que o papel e ao nível do SClínico"**
- CLI-06: perfusões, fluidoterapia e O₂ com alvo, ligados ao balanço hídrico.
- CLI-08 (contenção) e CLI-12 (delirium, TEV, NIHSS, flebite).
- CLI-10 (feixes de intervenção IACS) e CLI-18 (pós-queda).
- CLI-14: carta de alta e carta de enfermagem por modelo, em FHIR, preparadas para o RSE.
- CLI-15 (indicadores de gestão e de escalada) e CLI-16 (SCD/E e regras de descanso).
- CLI-13: catálogo CIPE (decisão de licenciamento) e RMDE.
- CLI-20: SLA de interconsultas e MCDT.

**6–12 meses: "diferenciador"**
- Integração nacional: RSE (nota de alta), PEM (receita na alta), RNU, SINAVE e NOTIFICA (`INTEROPERABILIDADE.md`).
- CLI-19: nível de cuidados e RENTEV.
- CLI-22: quadro de enfermaria para TV.
- Order sets por diagnóstico, validados pela Comissão de Farmácia e Terapêutica e pela Direção Clínica (pneumonia, IC descompensada, AVC, pós-operatório).
- Plano de cuidados sugerido pelo perfil (escalas, diagnóstico médico, dispositivos).
- Comunicação estruturada com a família (estado do dia, visitas, alta prevista).
- IA de resumo clínico com segurança: sempre rascunho, com fontes citadas, marcada e auditada, dentro do enquadramento MDR e AI Act de PROD-19.

## 7. O que faria do CuraSphere um 10/10 para os profissionais

1. **Um turno sem papel ao lado.** Glicemias, perfusões, O₂, balanço e contenção no mesmo MAR e "O meu turno", com o que está **devido agora** ordenado pelo risco.
2. **Alertas em que se confia.** Poucos, determinísticos, com dono, confirmação de leitura e escalada. Os resultados críticos e as vias verdes com relógio. Medir a resposta e não o número de alertas.
3. **Escrever uma vez.** A avaliação inicial lança as escalas, as escalas sugerem o plano, o plano gera as tarefas, e as tarefas e os registos compõem a carta de enfermagem e a carta de alta.
4. **Ligado ao hospital e ao SNS.** Os pedidos saem para o LIS e o RIS, os resultados entram e fecham o pedido, e a alta chega ao RSE e ao enfermeiro de família.
5. **A direção vê o que conta.** Ocupação e demora média corretas, dotação por SCD/E, escaladas do NEWS2, bundle de sépsis, quedas e úlceras, cada número com definição e *drill-down* até ao doente.
6. **O quadro da enfermaria na parede**, o turno no telemóvel (FE-07 offline) e a família informada sem telefonemas.
