# Revisão UX/UI: facilidade de uso e design (Tiago, Lead UX/UI Designer)

Data: 14/12/2026 · Ambiente: https://localhost (compose `curasphere-local`) · Método: browser da app num separador próprio (o certificado foi aceite), com sessões reais de enfermeiro 00003, médico 00002, farmacêutico 00006, chefe de enfermeiros 00015, administrativo 00007, direção 00001 e portal do doente. Testei em 1366×800 (portátil de enfermaria), 768×1024 (tablet) e 375×812 (telemóvel), nos temas escuro, alto contraste e claro. Confirmei cada achado no código de `apps/web/src` (e, quando era preciso, `apps/api/src` e `libs/shared`). Registos de teste criados: 1 registo de sinais vitais e 1 nota de turno (Amélia, CEN-01), 1 administração de paracetamol (Amélia, 16:00).

Screenshots: `C:\Users\Badillon\AppData\Local\Temp\claude\ab3598edd3592505\12072d58-9644-4475-84e8-2d64ee12d8b1\scratchpad\ux-tiago\` (referidas abaixo pelo nome do ficheiro, ex.: `07-vitais-news2-previsto-12h.jpg`).

A app móvel (Expo) não foi reavaliada: o relatório 03 já a cobre e não a corri em dispositivo. O portal do doente foi avaliado mais por alto, como pedido.

## 1. Resumo

A base de experiência é muito melhor do que a da revisão anterior. Há uma casa do turno ("O meu turno") com modo cabeceira e noturno, um menu por papel com "Dia a dia" primeiro, uma paleta de comandos que encontra o doente pelo nome ou pela cama em 3 teclas, uma ISBAR pré-preenchida, leitura de pulseira com os certos marcados sozinhos, estados vazios com caminho, bloqueio rápido do posto e foco visível. Os buracos estão agora **no conteúdo clínico mostrado ao enfermeiro e no momento da ação**. O ecrã de sinais vitais dá a frequência de vigilância NEWS2 errada (12 h para NEWS2 1–4, 4 h para 5–6) e contradiz a "próxima observação" que ele próprio mostra. O formulário grava todos os registos da web como NEWS2 incompleto e não deixa registar "confusão nova". O MAR não tem horas. O diálogo de administração da grelha do turno não cabe num portátil de 800 px e o botão "Registar" fica fora do ecrã. A faixa de identificação da UX-29 não fica fixa. A validação farmacêutica faz-se sem contexto clínico.

**Nota: 6/10.** A arquitetura de informação, a navegação e o sistema visual estão num 7–8. Mas num produto clínico a nota é puxada pelo pior momento da tarefa crítica. Hoje esse momento inclui uma orientação clínica errada no ecrã, um botão principal inalcançável e um MAR sem horas. Corrigidos os 8 achados Crítico/Alto (quase todos S ou M), a app fica num 8. Os 10 pontos pedem o "turno numa só vista", descrito na secção 5.

## 2. Tarefas principais do turno (enfermeiro 00003, 1366×800)

| Tarefa | Caminho mais curto observado | Cliques / tempo estimado | Avaliação |
|---|---|---|---|
| Ver os meus doentes | Menu "O meu turno" | 1 clique, < 5 s | Bom. Mas os cartões estão ordenados por cama e não por risco (UX-11). |
| Registar sinais vitais | O meu turno → Ficha → separador "Vitais e escalas" → ícone "+" → 6 campos + AVPU (select) → Guardar | 5 cliques + 6 valores, ~60–75 s | O chip "Vitais/escalas em atraso" não é clicável. A ação principal é um "+" sem texto (UX-10). O resultado gravado fica "incompleto" (UX-02). |
| Administrar medicação | MAR → "Administrar" → 2 leituras ou "não é possível ler" + motivo → 5 certos → Registar | 3–9 cliques, ~30–60 s | No MAR não se sabe o que está devido (UX-07). Na grelha do turno, o "Registar" está fora do ecrã (UX-04). |
| Escrever uma nota | Ficha → "Notas" → "+" (Notas de Turno) → texto → Guardar Nota | 4 cliques | Simples. Mas o "+" não tem texto e, depois de guardar, a página volta ao topo e perde-se o contexto. |
| Passagem de turno | Menu → "Preparar ISBAR" (por doente) → rever 5 campos → Entregar | ~3 cliques × 6 doentes | O pré-preenchimento é ótimo, mas o texto gerado tem defeitos (UX-12) e a lista não mostra o risco. |
| Encontrar um doente | Ctrl+K → "celes" ou "cen-05" → Enter | 1 atalho + 4 teclas, < 3 s | Excelente. Fora da ficha, a paleta não tem ações ("sinais" dá "Sem resultados") (UX-22). |
| Ver o que está pendente | Menu "Os meus pendentes" | 1 clique | Bom agrupamento. "Observações em atraso (3)" não diz *quais*: o clique abre o separador e o enfermeiro tem de procurar. |

## 3. Achados

**UX-01 · Crítico · Bug — A frequência de vigilância NEWS2 no ecrã está errada e contradiz a própria app**
- Onde: `apps/web/src/messages/pt.json:330-334` (`vitals.interval`), `app/(dashboard)/(clinico)/doentes/[id]/components/news2-previsto.tsx:17-21` (`news2Intervalo`), usados no formulário (`News2Previsto`) e no painel (`sinais-vitais-panel.tsx:287-301`). Screenshot `07-vitais-news2-previsto-12h.jpg`.
- Observado: registei FR 20, SpO₂ 95, TA 132/78, FC 92, T 37,4, AVPU A. O formulário mostra "NEWS2 previsto: 2 · Monitorizar de 12h/12h". No painel aparece "NEWS2 BAIXO — Score 2 · Monitorizar de 12h/12h" e, logo abaixo, "Próxima observação devida às 14/12, 20:16" (4 h depois). O mapa de textos é: 0–4 → "12h/12h"; 5–6 → "4h/4h · resposta urgente"; ≥ 7 → contínua. O servidor (`apps/api/src/app/common/clinico/vigilancia.ts:8-9,30-35`) segue o RCP 2017: 0 → 12 h; 1–4 → 4 h; 5–6 ou 3 num só parâmetro → **1 h**; ≥ 7 → 15 min.
- Porque importa: um NEWS2 de 5–6 pede vigilância de hora a hora e resposta urgente. O ecrã diz ao enfermeiro "de 4 em 4 horas". Quem segue o texto, e não a lista de atrasos, vigia 4 vezes menos do que o protocolo. Para NEWS2 1–4, o texto diz 12 h e a lista vai marcar atraso às 4 h. São dois relógios diferentes no mesmo ecrã, e isso ensina o enfermeiro a ignorar ambos.
- Recomendação: apagar o mapa de textos do cliente. O texto deve vir do mesmo sítio que o servidor usa: mover `INTERVALOS_OMISSAO` e `proximaAvaliacaoSinaisVitais` para `libs/shared` e escrever "Próxima observação: até às 20:16 (de 4 em 4 h)". Mostrar o motivo quando é um parâmetro isolado com 3 ("Parâmetro em 3 pontos: vigiar de hora a hora"). Textos: 0 → "Vigiar de 12 em 12 h"; 1–4 → "Vigiar de 4 em 4 h"; 5–6 ou 3 isolado → "Vigiar de hora a hora · chamar o médico"; ≥ 7 → "Vigilância contínua · resposta de emergência". Teste unitário que compare os textos com `INTERVALOS_OMISSAO`.
- Esforço: S

**UX-02 · Alto · Bug — Todos os sinais vitais registados na web ficam "NEWS2 incompleto", e a pré-visualização diz o contrário**
- Onde: `sinais-vitais-panel.tsx:170` (pré-visualização com `o2Suplementar: false`) vs `:202` (`o2Suplementar: svO2Suplementar || undefined`, que envia `undefined` quando a caixa não está marcada). Visto pela API: `GET /sinais-vitais/{id}` → `news2: 2, news2Completo: false, news2ParametrosFalta: ["o2Suplementar"]`.
- Observado: preenchi os 7 parâmetros com o doente em ar ambiente e a caixa "O₂ Suplementar em uso" desmarcada. A pré-visualização mostrou NEWS2 2 sem "parcial". O registo gravado ficou incompleto, com a próxima observação a 4 h por ser incompleto. A caixa não deixa dizer "ar ambiente": desmarcado quer dizer "não perguntado".
- Porque importa: o NEWS2 de *cada* registo feito na web fica marcado como incompleto, o que contamina os scores, a ISBAR e os indicadores. Doentes com NEWS2 0 passam a ser vigiados de 4 em 4 h em vez de 12 h, o que gera tarefas e alertas a mais (fadiga). E a fronteira com a QA-02 ("o que conta como NEWS2 atual") fica ainda mais frágil.
- Recomendação: trocar a caixa por um controlo segmentado **obrigatório**, "Ar ambiente | O₂ suplementar", sem valor pré-escolhido, com o mesmo padrão do AVPU ("— Por avaliar —"). Enviar `o2Suplementar: false` explicitamente. A pré-visualização deve usar o mesmo corpo que vai ser enviado (uma função `corpoSinaisVitais()` partilhada). Escrever "parcial: falta O₂" quando faltar.
- Esforço: S

**UX-03 · Alto · Bug — O AVPU não tem "C" (confusão nova): um delírio agudo pontua 0 no NEWS2**
- Onde: `sinais-vitais-panel.tsx:558` (`['A','V','P','U']`), `libs/shared/src/lib/news2.ts:176-178` (`avpu !== 'A' ? 3 : 0`), `messages/pt.json` (`vitals.avpu`).
- Observado: o select oferece "A — Alerta, V — Responde à voz, P — Responde à dor, U — Sem resposta". O NEWS2 (RCP 2017) usa **ACVPU**: a confusão de novo vale 3 pontos e, sozinha, obriga a vigiar de hora a hora.
- Porque importa: a confusão aguda é muitas vezes o primeiro sinal de sépsis no idoso (a enfermaria de teste tem doentes de 75–88 anos). O enfermeiro tem de escolher entre "A", que dá 0 e esconde o risco, e "V", que é clinicamente falso.
- Recomendação: opção "C — Confusão nova (desorientação/delírio de início recente)" entre A e V, que pontua 3 em `libs/shared` e na API. Na ISBAR e nos gráficos, mostrar "ACVPU". Migrar o texto da ajuda NEWS2 em conformidade.
- Esforço: S

**UX-04 · Alto · Bug — Diálogos mais altos do que o ecrã: na grelha "Medicações do turno" o "Registar administração" e o "✕" ficam fora do ecrã em 1366×800**
- Onde: `components/ui/modal.tsx:30-50` (painel sem `max-height` nem `overflow-y`; `fecharAoClicarFora` vem `true` por omissão), usado por `components/administrar-medicacao.tsx:109`. Screenshot `11-administrar-modal-cortado.jpg`.
- Observado: em `/turno/medicacoes`, abri o paracetamol da Amélia. O painel tem 947 px de altura num ecrã de 800: o "✕" fica em y = −41 e os botões em y = 794–842. Depois de marcar "Não é possível ler", o painel cresce e o "Registar administração" fica em 825–872, **completamente fora do ecrã**. A roda do rato não o move, porque o fundo é fixo. Só consegui registar com Tab + Enter, com o foco num botão invisível (WCAG 2.4.11, foco não ocultado). Um clique fora do painel fecha o diálogo e perde as leituras e os certos já marcados.
- Porque importa: 1366×768/800 é a resolução mais comum nos portáteis dos carrinhos de medicação, e 1024×768 a dos tablets na horizontal. A ação mais crítica do turno fica bloqueada ou depende de um atalho que ninguém conhece. E um toque acidental no escuro do fundo, frequente em tablet, apaga o trabalho.
- Recomendação: no `Modal`, painel com `max-height: calc(100dvh - 32px)`, corpo com `overflow-y: auto`, cabeçalho (título + ✕) e rodapé (ações) fixos (*sticky*), e `fecharAoClicarFora=false` por omissão. Os diálogos clínicos (administrar, sinais vitais, transfusão) passam para *sheet* lateral ou ecrã inteiro abaixo de 900 px de altura. Teste E2E em 1366×768 e 1024×768 que garanta que o botão primário está visível (`toBeInViewport`).
- Esforço: S

**UX-05 · Alto · Bug (UX-29 da revisão anterior só parcial) — A faixa de identificação não fica fixa: alergias, NEWS2 e DNR saem do ecrã ao descer na ficha**
- Onde: `components/faixa-identificacao.tsx:49-51` (`sticky`, `top: 64px`) dentro de um `<div style={{ marginBottom: '20px' }}>` em `doentes/[id]/page.tsx:489-491`. O elemento *sticky* tem um pai com a sua própria altura e, por isso, nunca "cola". Verificado em 1366×800 e em 375×812: depois de descer, a faixa está em `top = −292`.
- Observado: ao prescrever (médico, separador Medicação) ou ao registar notas, a faixa vermelha "Alergias: Ibuprofeno" desaparece logo no primeiro *scroll*. O histórico dá a UX-29 como feita ("sempre visível (sticky)").
- Porque importa: a faixa existe para estar à vista no momento de prescrever e de administrar. Hoje só está à vista quando ninguém precisa dela. Para o médico, é a diferença entre ver e não ver "Ibuprofeno" quando prescreve um AINE.
- Recomendação: pôr a classe `sticky` no wrapper (ou tirar o wrapper e usar `margin` na própria faixa), com `top` igual à altura real do cabeçalho. Em telemóvel, a faixa fixa deve ser compacta (uma linha: nome · idade · alergia · NEWS2), e o cabeçalho grande da ficha deve deixar de repetir o nome e o NEWS2 (ver UX-19). Teste E2E: descer 1000 px e esperar a faixa visível.
- Esforço: S

**UX-06 · Alto · Bug — Depois de registar sinais vitais, a faixa e o cabeçalho da ficha continuam a mostrar o NEWS2 anterior**
- Onde: `sinais-vitais-panel.tsx` (depois do `POST` só recarrega a própria lista) e `faixa-identificacao.tsx` / cabeçalho de `page.tsx`, que não ouvem o registo. Screenshot `08-vitais-apos-gravar-cabecalho-desatualizado.jpg`.
- Observado: gravei um NEWS2 2 às 16:16. O *toast* confirmou, o gráfico mostrou o ponto novo, mas a faixa e o cabeçalho continuaram com "NEWS2 6 · 17:09 · há 23 h". Só atualizaram quando guardei uma nota noutro separador. A API (`/resumo/doente/{id}/faixa`) já devolvia `news2.valor: 2`.
- Porque importa: o indicador de risco mais visível da ficha mente logo a seguir ao ato que o deve mudar. Aqui o erro era "para cima" (6 em vez de 2). Ao contrário (2 em vez de 9), o colega que passa pela ficha não vê a deterioração. Ver também QA-02.
- Recomendação: invalidar a *query* da faixa e do cabeçalho em qualquer registo clínico (`queryClient.invalidateQueries(['doente', id])`), ou fazer o painel devolver o NEWS2 novo ao pai. Dar ao NEWS2 do cabeçalho um "atualizado agora" animado durante 3 s. Mostrar a idade da medição em âmbar acima do intervalo devido (ex.: "há 23 h · em atraso").
- Esforço: S

**UX-07 · Alto · Melhoria — O MAR não tem horas: não diz o que está devido, o que está atrasado nem por que ordem fazer**
- Onde: `app/(dashboard)/(clinico)/mar/mar-cliente.tsx` (linhas por doente sem hora prevista; "Hora certa" = `horaAtual`, `:48`; ordem de chegada da API). Screenshots `09-mar-sem-horas.jpg`, `18-mar-tablet.jpg`, `19-mar-5certos-tablet.jpg`.
- Observado: o MAR do turno da tarde lista "Furosemida 40 mg IV · 2x/dia · [Administrar] [Não administrada]" sem dizer **a que horas**. As horas existem noutro ecrã, a "Timeline Medicação". Os doentes aparecem pela ordem CEN-02, 04, 03, 06, 01, 05. O "O meu turno" diz "Medicação agora (1)" na Amélia, mas o MAR não destaca nada. No diálogo dos 5 certos do MAR, "Hora certa: 16:21" é a hora do relógio, não a hora prescrita, por isso está sempre "certa". "Doente certo" mostra nome + **cama**: a cama não é um identificador válido (2 identificadores: nome + data de nascimento ou processo). Uma prescrição "Por validar" tem o mesmo botão verde e só depois dos 5 certos aparece o pedido de justificação (409).
- Porque importa: o MAR é a ferramenta de trabalho da ronda de medicação. Sem a hora prevista, o enfermeiro tem de ir à Timeline e voltar, ou confiar na memória. Doses atrasadas e duplicadas nascem aqui. A "hora certa" automática tira o sentido ao certo que mais falha.
- Recomendação: linha do MAR = **hora prevista** em destaque (ex.: "18:00"), estado por cor **e** texto ("Atrasada 40 min" / "Agora" / "Próxima 22:00" / "Dada 16:02 por…"), e ordem por hora e depois por cama. Um filtro "Agora (±60 min)" por omissão. No diálogo: "Hora certa: prevista 16:00 · agora 16:21 (+21 min)", "Doente certo: nome · nasc. 12/03/1944 · proc. CEN-01". Se estiver "Por validar", mostrar um aviso âmbar **antes** dos certos, com o campo de justificação no próprio diálogo. Unificar com o diálogo partilhado (FE-03).
- Esforço: M

**UX-08 · Alto · Melhoria — A validação farmacêutica faz-se às cegas e está escondida no último separador de "Farmácia"**
- Onde: `/farmacia` → separadores "Stock | Pedidos | Alertas | Transferências | Relatório | **Validação**" (abre em Stock). Screenshots `24-farm-dashboard.jpg`, `25-farm-validacao.jpg`.
- Observado: as 4 prescrições por validar mostram fármaco, dose, via, frequência, prescritor, doente e cama, e os botões "Ver ficha →", "Rejeitar" e "**Validar**" (um clique, verde). Não há idade, peso, função renal, alergias, interações, duplicações, indicação nem **há quanto tempo espera**. O Meropenem de uma doente séptica de 88 anos está há 32 h por validar (dito na ISBAR), sem destaque nem ordem por antiguidade. "Ver ficha" sai do ecrã.
- Porque importa: a validação é o trabalho clínico principal do farmacêutico hospitalar. Validar sem contexto é carimbar. Ou então abre-se cada ficha, saindo e voltando 4 vezes, o que convida a validar em lote sem ver. E um antibiótico numa sépsis à espera 32 h é um atraso terapêutico.
- Recomendação: entrada própria no menu, "Validar prescrições (4)", como primeiro item do farmacêutico e página por omissão. Lista ordenada por prioridade (antimicrobiano/alto risco/1.ª dose) e antiguidade ("há 32 h" a vermelho acima de 2 h). Cada linha abre um **painel lateral** com: idade, peso, ClCr/TFG mais recente, alergias (faixa), outras prescrições ativas, alertas (dose máxima, interação, duplicação), indicação e duração. "Validar" fica desativado até o painel ter sido aberto, e "Validar com nota" está ao lado. Atalhos V/R/↓.
- Esforço: M

**UX-09 · Médio · Funcionalidade nova — Não há "hora do ato": o que se fez antes de registar fica com a hora do clique**
- Onde: `mar-cliente.tsx:155` e `turno/medicacoes/page.tsx:113` (`ocorridoEm: new Date()`). Formulário de sinais vitais sem campo de hora.
- Observado: não há forma de dizer "medi às 15:40" ou "administrei às 16:00, registo agora às 16:25". A app mostra "registo diferido" só para a fila offline.
- Porque importa: com interrupções (campainhas, urgências), o registo faz-se muitas vezes 15–60 min depois. A hora errada desloca o NEWS2, a próxima toma de um SOS e o intervalo entre doses, e dá falsos atrasos.
- Recomendação: campo "Hora" pré-preenchido com agora, editável até −4 h, por um *chip* "agora ▾" que abre "há 15 / 30 / 60 min / outra". Acima de 1 h, pedir o motivo. Mostrar "registado às 16:25 (ato às 15:40)" no histórico. A API já tem `ocorridoEm`.
- Esforço: M

**UX-10 · Médio · Melhoria — As ações principais estão escondidas em ícones "+" sem texto**
- Onde: ficha do doente. "Registar sinais vitais" é um "+" de 32×48 px no canto do cartão. "Prescrever medicação" é um "+" de **28×28 px** ao lado de "Histórico de medicação" (também um ícone de 28 px). "Notas de Turno", "Registar alergia", "Pedir transfusão" e "Escalas clínicas" são todos "+" iguais. O texto de ajuda diz "clique em + para adicionar". Screenshots `06-vitais-botao-mais.jpg`, `22-medico-medicacao-icones.jpg`.
- Porque importa: para o médico, prescrever é a ação mais importante da ficha, e é o alvo mais pequeno. Ícones iguais para ações diferentes obrigam a passar o rato para ler o *tooltip*, e em tablet não há *hover*. Os rótulos acessíveis existem, o que é bom, mas só ajudam o leitor de ecrã.
- Recomendação: componente `AcaoCartao` = botão com ícone **e** texto ("+ Registar sinais vitais", "+ Prescrever", "+ Nota"), com pelo menos 40 px de altura e a variante primária quando é a ação principal do separador. Trocar "clique em + para adicionar" por um botão no próprio estado vazio ("Registar a primeira escala").
- Esforço: S

**UX-11 · Médio · Melhoria — "O meu turno", "Passagem de turno" e os dashboards não ordenam pelo risco, e os chips não levam à ação**
- Onde: `/meu-turno` (cartões por cama), `/passagem-turno` (lista sem risco), cartão "Os meus doentes" do dashboard. Screenshots `04-meu-turno.jpg`, `14-passagem-lista.jpg`, `21-medico-dashboard-tour.jpg`.
- Observado: a Celeste, com NEWS2 15 e sépsis, aparece em 3.º lugar, com um chip "NEWS2 15" do mesmo tamanho e forma do "NEWS2 6" (só muda a cor). Os chips "Vitais/escalas em atraso (3)", "Medicação agora (1)" e "Tarefas (2)" não são clicáveis. Na passagem de turno, os 6 doentes aparecem só com cama e nome. Doentes sem registo não têm chip ("NEWS2 —"). O médico vê no dashboard "3 observações em atraso" (trabalho de enfermagem) em vez de resultados por ver e prescrições a rever.
- Porque importa: num turno de 6–12 doentes, a ordem é a lista de prioridades. Uma pontuação de 15 tem de saltar à vista, de longe, sem depender da cor (daltonismo, luz noturna). Cada chip não clicável custa 2–3 cliques.
- Recomendação: ordenação por omissão "Risco" (NEWS2/sépsis desc., depois atrasos), com a alternativa "Cama". Cartão com NEWS2 ≥ 7 ou sépsis = barra lateral vermelha de 6 px, ícone ⚠ e texto "NEWS2 15 · ALTO". Chips como botões: "Vitais em atraso" abre o formulário de sinais vitais, "Medicação agora" abre o MAR filtrado, "Tarefas" abre a tarefa. Na passagem, mostrar NEWS2, alertas e "alterações neste turno" em cada linha, e um "Preparar todos" que abre o primeiro e avança. Dashboard do médico com "Resultados novos", "Prescrições a rever/renovar" e "Interconsultas".
- Esforço: M

**UX-12 · Médio · Bug — O texto ISBAR gerado tem duplicados, valores internos e erros de português**
- Onde: `apps/api/src/app/passagem-isbar/passagem-isbar.service.ts:131-157`. Screenshot `13-isbar-prepreenchido.jpg`.
- Observado (Celeste): "Estado: critico" (sem acento, valor do enum); "Alerta: Meropenem sem registo de administração nas últimas 24h." **duas vezes**; "Em atraso: Avaliação inicial em falta; Avaliação inicial em falta; NEWS2 15" (duplicado, e um NEWS2 não é um atraso); "Dispositivos: sonda_vesical"; "T 39.2 °C" (ponto decimal); "1 prescrição(ões) activa(s)" (pré-AO e plural genérico); "Internado há 3 dia(s)".
- Porque importa: a ISBAR é lida em voz alta à cabeceira e fica no processo. Texto com ruído torna a passagem mais longa e faz o colega desconfiar do resto. E a repetição de alertas é fadiga de alertas em prosa.
- Recomendação: deduplicar por chave (`Set` por tipo+medicamento); rótulos dos enums via mapa PT (`estadoLabel`, `dispositivoLabel`); `Intl.NumberFormat('pt-PT')` para números; plurais com ICU ("1 prescrição ativa" / "3 prescrições ativas"); separar "Em atraso" de "Pontuações". Teste *snapshot* do texto para um doente com tudo duplicado.
- Esforço: S

**UX-13 · Médio · Bug — Sinais contraditórios sobre o mesmo doente no mesmo ecrã**
- Onde: `sinais-vitais-panel.tsx:289-301` (tendência pela inclinação `news2Slope` da API); faixa vs cabeçalho da ficha. Screenshots `05-ficha-cabecalho.jpg`, `20-ficha-telemovel.jpg`.
- Observado: depois de o NEWS2 descer de 6 para 2, a faixa mostra "NEWS2 2 ↓" e o painel mostra "↑ +1.5/h" (a regressão sobre a janela ainda sobe). O mesmo NEWS2 2 é cinzento na faixa e verde no cabeçalho. O estado "Grave" (laranja) fica ao lado de "NEWS2 2" (verde) sem explicação.
- Porque importa: a UX-03 da revisão anterior tratou as pontuações contraditórias. Estas são as que ficaram. Duas setas opostas fazem o enfermeiro não confiar em nenhuma.
- Recomendação: uma só fonte para a tendência ("↓ desde o último registo: 6 → 2"), com a inclinação só no gráfico e explicada. Um único `<BadgeNews2 valor tendencia idade>` usado na faixa, no cabeçalho, nos cartões e no MAR, com a mesma cor por banda (0 neutro, 1–4 verde, 5–6/3 isolado âmbar, ≥ 7 vermelho) e o texto da banda. "Grave" passa a dizer quem o definiu e quando ("Estado: grave · Dr. X, 12/12").
- Esforço: S

**UX-14 · Médio · Bug — Posto partilhado: depois de sair, o browser guarda os nomes dos doentes recentes e o modo cabeceira; o logout pode ficar preso em "A carregar…"**
- Onde: `localStorage` `curasphere_recentes_<userId>` (escrito em `doentes/[id]/page.tsx`, `registarRecente`), `curasphere_modo_cabeceira`, `lib/auth-context.tsx:131-140`. Screenshot `23-logout-a-carregar.jpg`.
- Observado: depois de terminar a sessão de 3 utilizadores, o `localStorage` do posto ainda tinha as listas de recentes de 2 deles, com nomes de doentes em claro. O médico entrou a seguir à enfermeira e herdou o modo cabeceira (barra lateral escondida). Por duas vezes (a partir da ficha e da Farmácia), "Terminar Sessão" levou para `/dashboard` com "A carregar…" infinito. Só saí escrevendo `/login`. Do dashboard, sai bem.
- Porque importa: no posto de enfermagem o computador é de todos. Nomes de doentes a sobreviver ao logout é um problema de RGPD (passo ao relatório de segurança). Um logout que parece não terminar leva as pessoas a fechar a janela, o que deixa a sessão do servidor viva.
- Recomendação: apagar `curasphere_recentes_*` e as preferências de posto no `logout` (ou guardar os recentes no servidor, por utilizador). Associar o modo cabeceira ao utilizador. No `logout`, usar `router.replace('/login')` e um guarda que ignore *redirects* pendentes enquanto `utilizador === null`. E2E: sair a partir de 3 páginas e esperar `/login`.
- Esforço: S

**UX-15 · Médio · Melhoria — Dashboards por papel: a chefe de enfermeiros vê "os meus doentes" e não o serviço, e não consegue fazer atribuições**
- Onde: dashboard de 00015, `/atribuicoes` (`app/(dashboard)/(clinico)/atribuicoes/page.tsx:169,286`), `components/dashboard/partilhado.tsx:130-131`. Screenshots `26-chefe-dashboard.jpg`, `27-chefe-atribuicoes.jpg`.
- Observado: o dashboard da chefe é o de uma enfermeira com 12 doentes, sem ocupação, dotação, doentes por atribuir nem atrasos por enfermeiro. O selo diz "Enfermeiro" e "chefe_enfermeiros" (valor interno). Em Atribuições, às 16:25 abre o turno da **Manhã**; diz "Apenas o chefe de turno (Enfermeiro (Teste)) pode fazer atribuições."; mostra "65 atrib." para 16 doentes; a cama aparece como "QT6 · CCEN-11" (prefixo "Q"/"C" colado a valores que já o têm) ou "Q— · C—"; a data aparece como "Segunda-Feira, 14 De Dezembro" (`capitalize`).
- Porque importa: o papel com mais decisões por hora (quem fica com quem, onde está o risco) tem a vista menos adequada. E a regra "só o chefe de turno atribui" sem saída deixa a chefe parada quando o chefe de turno falta.
- Recomendação: dashboard "Serviço" para chefe e supervisor: grelha de camas com NEWS2, enfermeiro atribuído e atrasos; "por atribuir" em vermelho; carga por enfermeiro. Abrir Atribuições no turno corrente. Permitir à chefe atribuir (ou "assumir chefia de turno" com registo). Texto do bloqueio: "Só a chefe de turno desta tarde (Enf.ª X) pode atribuir. [Pedir] [Assumir chefia]". "65 atribuições (todas as datas)" ou o número do turno. Cama = "Quarto T6 · Cama CEN-11". Data em minúsculas, como no resto da app. Remover o *fallback* para o valor cru em `subRoleLabel`.
- Esforço: M

**UX-16 · Médio · Bug — Microcopy e terminologia: valores internos à vista, inglês no menu e unidades estragadas**
- Onde e o quê (todos vistos no browser):
  - Valores internos: "chefe_enfermeiros" (selo do dashboard), "clinico_geral", "medico_gestor" (consultas do administrativo), "cardiologista" (minúsculas, portal), "sonda_vesical", "critico" (ISBAR).
  - Inglês sem necessidade: "Worklist", "Guidelines Clínicas", "Timeline Medicação", "Front Desk", "Dashboard", "Password" (portal), "app TOTP" (2FA). Propostas: "Lista de trabalho", "Normas clínicas", "Medicação do turno (grelha)", "Receção", "Início", "Palavra-passe", "aplicação de autenticação (ex.: Microsoft Authenticator)".
  - Unidades: a tabela de vitais com `uppercase` transforma "TA (mmHg)" em "TA (MMHG)"; "Temp ºC" usa o ordinal "º" em vez do grau "°"; temperaturas com ponto ("37.4", "39.2 °C").
  - Capitalização inconsistente no mesmo formulário: "TA Sistólica (mmHg)" vs "PESO (KG)", "CONSCIÊNCIA (AVPU)", "NOTAS"; "Passagem de Turno" vs "O meu turno"; "Guardar Nota".
  - "tu" que escapou ao UX-25: "Escreve a nota de turno..." (`notas-turno-panel.tsx:284`), "Preenche título e descrição" (`pedidos-ti/page.tsx:95`).
  - Plurais: "0 avaliaçãoões registadas" (`feridas-panel.tsx:290`), "dia(s)", "prescrição(ões)".
  - Turno escrito de 3 formas: "Tarde · 16h–24h", "Tarde (16h–00h)", "Tarde (16:00–24:00)".
- Porque importa: em contexto clínico, um "MMHG" ou um "º" errados minam a confiança, e os valores internos fazem a app parecer inacabada. O "tu" quebra o tom acordado. Cada um é pequeno; juntos, custam credibilidade.
- Recomendação: (1) nunca usar `uppercase` em rótulos com unidades: criar um `<Rotulo>` com caixa normal e só `font-semibold`; (2) `formatarNumero`/`formatarTemperatura` pt-PT em toda a parte; (3) mapa de rótulos para todos os enums, com um *lint* que falhe se um valor `snake_case` chegar ao JSX; (4) plurais ICU no next-intl; (5) alargar `microcopy.spec` aos placeholders e ao `pt.json`; (6) um `formatarTurno()` único: "Tarde (16:00–24:00)".
- Esforço: M

**UX-17 · Médio · Melhoria — O onboarding tem duas camadas que tapam o trabalho**
- Onde: tour por página ("1 de 2" no dashboard, "1 de 6" na ficha, "1 de 5" na Farmácia) e o *chip* fixo "Primeiros passos · 3/4" no canto inferior direito de **todos** os ecrãs. Screenshots `21-medico-dashboard-tour.jpg`, `24-farm-dashboard.jpg`.
- Observado: o médico abriu a ficha para prescrever e apareceu um *popover* de 6 passos por cima do menu. O *chip* "Primeiros passos" tapa o canto onde estão os botões "Guardar" e o último cartão das listas, e continua lá depois de 3 dias de uso (3/4).
- Porque importa: num turno, cada interrupção não pedida custa atenção. Um tour que aparece no meio de uma tarefa clínica treina as pessoas a fechar tudo sem ler, incluindo alertas.
- Recomendação: um só sistema. Na primeira entrada, uma visita curta por papel (≤ 4 passos). Depois, o tour de cada página só abre pelo "?" ("Mostrar como funciona esta página"). O *chip* sai ao fim de 7 dias ou ao fechar, e nunca aparece por cima de diálogos nem de rodapés com ações. Nas novidades, o ponto azul no "?" chega.
- Esforço: S

**UX-18 · Médio · Melhoria — O botão "SOS" da ficha usa a mesma palavra que a medicação "SOS"**
- Onde: `doentes/[id]/page.tsx:565-590` (botão vermelho com contagem de 3 s) e `pt.json` (`"prn": "SOS"`, "SOS / sem horário fixo"). Screenshot `05-ficha-cabecalho.jpg`.
- Observado: na mesma ficha, "SOS" quer dizer "pedir ajuda urgente à equipa" (botão vermelho) e "medicação se necessário" (separador Medicação, MAR, alertas "SOS fora do intervalo"). O botão não diz quem é alertado.
- Porque importa: em português clínico, "SOS" é sobretudo "em caso de necessidade". Um enfermeiro novo que procura "dar o SOS" pode carregar no botão de emergência. A contagem de 3 s ajuda, mas o nome continua ambíguo.
- Recomendação: renomear o botão para "Pedir ajuda urgente", com o ícone de alarme e o subtítulo "alerta a equipa do doente e o chefe de turno". Manter "SOS" só para a medicação. No alerta recebido, usar "Pedido de ajuda urgente — Quarto T1, cama 01".
- Esforço: S

**UX-19 · Baixo · Melhoria — Telemóvel e tablet: a identificação aparece duas vezes e ocupa o primeiro ecrã; os controlos do topo ficam cortados**
- Onde: ficha em 375×812 (`20-ficha-telemovel.jpg`); portal em 375×812 (`32-portal-telemovel.jpg`); MAR em 768 (`18-mar-tablet.jpg`).
- Observado: no telemóvel, a faixa (nome, idade, alergia, NEWS2) seguida do cabeçalho (avatar, nome em 28 px, NEWS2 outra vez, "Grave", processo) e de 3 botões ocupa os 812 px. O primeiro conteúdo clínico só aparece depois de um *scroll*. O seletor PT/EN fica cortado ("GB E"). No portal, o logótipo fica fora do ecrã e "Portal do Doente" parte-se em 3 linhas. No MAR, o selo da cama "CEN-02" parte-se em duas linhas dentro de um quadrado azul de 36 px.
- Recomendação: abaixo de 640 px, esconder o cabeçalho grande e deixar só a faixa compacta (UX-05), com as ações em "⋯". Mover o idioma para o Perfil. No portal, logótipo + "Portal do Doente" numa linha e "A+" e idioma num menu. Selo da cama com `white-space: nowrap` e largura automática.
- Esforço: S

**UX-20 · Baixo · Melhoria — Portal do doente: pequeno para quem tem mais de 70 anos, e a próxima consulta não diz onde nem como**
- Onde: `/portal/login`, `/portal`. Screenshots `30-portal-login.jpg`, `31-portal-inicio.jpg`.
- Observado: rótulos de 12 px e texto de 13 px por omissão (o "A+" existe, mas tem de ser descoberto). O botão "Entrar" tem texto branco sobre `#6366f1` (≈ 4,47:1, abaixo de 4,5:1). A próxima consulta diz "cardiologista · Cardiologista (Teste) · Presencial", sem local (edifício/piso/sala), sem "o que levar", sem "remarcar" e sem "adicionar ao calendário". Os ícones são *emoji* (renderização diferente por sistema; o ❤ sai preto).
- Recomendação: letra base de 18 px no portal, com "A+" a subir para 22 px. Botão primário em `indigo-600`. Cartão da consulta: "Cardiologia — Dr.ª X · quarta, 16 de dezembro, 11:00 · Consultas Externas, piso 1, sala 4 · Traga: cartão de cidadão e lista de medicamentos · [Adicionar ao calendário] [Pedir para remarcar]". Ícones SVG do *design system* em vez de *emoji*.
- Esforço: S

**UX-21 · Baixo · Melhoria — Dashboards de gestão: números sem referência e repetidos**
- Onde: `/dashboard-executivo` (direção), dashboard do administrativo. Screenshots `28-administrativo-dashboard.jpg`, `29-direcao-dashboard.jpg`.
- Observado: os cartões do administrativo mostram cada número duas vezes (um "4" num quadrado colorido e um "4" grande por baixo). A direção vê ocupação, faturação, urgência, bloco e pessoal, mas nenhum indicador de segurança (quedas, eventos adversos, NEWS2 ≥ 7 sem resposta, infeções). Nenhum KPI tem meta, variação ("vs. semana passada") ou ligação ao detalhe.
- Recomendação: o componente `CartaoKpi` passa a ter valor, rótulo, variação com seta e texto, e meta opcional, e deixa de repetir o número no ícone. Na direção, um primeiro bloco "Segurança do doente" (quedas/1000 dias de internamento, eventos adversos por gravidade, % NEWS2 ≥ 7 com resposta < 30 min), com ligação a "Dashboard Qualidade".
- Esforço: M

**UX-22 · Baixo · Melhoria — Pequenas fricções: paleta sem ações fora da ficha, 2FA sem envio automático, botão de tema ambíguo**
- Observado: (1) a paleta (Ctrl+K) só oferece ações dentro de uma ficha aberta: "sinais", "nota" ou "administrar" dão "Sem resultados" no resto da app. (2) O código 2FA não submete ao 6.º dígito (+1 clique, 30 vezes por dia por pessoa). (3) O botão "◐" alterna entre 3 estados (escuro → alto contraste → claro) e o ícone não diz qual vem a seguir. Nos estados de alto contraste, "Bloquear" e "Mais ações" ficaram cinzentos, com pouca leitura no screenshot (`16-alto-contraste.jpg`).
- Recomendação: (1) ações globais na paleta com escolha do doente: "Registar sinais vitais de…", "Nota de…", "Administrar a…". (2) Submeter ao 6.º dígito. (3) Trocar o botão por um menu "Tema: Claro · Escuro · Alto contraste · Automático", com o estado atual marcado.
- Esforço: S

### Pontos "feitos" na revisão anterior que afinal não estão bem
- **UX-29** (faixa sempre visível): não fica fixa (UX-05).
- **UX-16** (NEWS2 previsto no formulário): existe, mas usa a frequência errada (UX-01) e um corpo diferente do que é enviado (UX-02).
- **UX-25** (microcopy, "você"): ainda há "Escreve…" e "Preenche…" (UX-16).
- **UX-12 / UX-20** (turnos e formatação PT): 3 formatos de turno e números com ponto decimal (UX-16).
- **UX-27** (onboarding): agora há demasiado (UX-17).
- **UX-03** (indicadores contraditórios): ficaram a tendência e as cores (UX-13).

### Contagem
1 Crítico · 7 Altos · 10 Médios · 4 Baixos (22 achados).

## 4. Top 5 do que fazer primeiro

1. **UX-01 + UX-02 + UX-03**: corrigir o que o ecrã de sinais vitais diz e grava (frequência de vigilância vinda de `libs/shared`, "Ar ambiente / O₂" obrigatório, ACVPU). Três correções S no mesmo componente, com impacto direto na segurança.
2. **UX-04**: `Modal` com altura máxima, cabeçalho e rodapé fixos e sem fechar ao clicar fora. E2E a 1366×768 e 1024×768.
3. **UX-05 + UX-06**: faixa de identificação que fica mesmo fixa e se atualiza depois de cada registo.
4. **UX-07**: MAR com hora prevista, estado e ordem por hora; diálogo com hora prevista vs. atual, dois identificadores e o aviso de "por validar" antes dos certos (juntar com a FE-03).
5. **UX-08**: "Validar prescrições" como página própria do farmacêutico, com painel de contexto e antiguidade.

## 5. Melhorias de experiência para chegar ao 10/10

1. **"Turno numa só vista" (tablet, na horizontal)**: uma grelha doentes × horas do turno, com NEWS2, tomas, vitais devidos e tarefas na mesma linha do tempo. Tocar numa célula abre a ação certa (administrar, registar, fazer a tarefa). Junta o "O meu turno", o MAR, a Timeline e os Pendentes, que hoje são 4 ecrãs.
2. **Ronda à cabeceira guiada**: "Iniciar ronda" percorre os doentes pela ordem das camas e, em cada um, mostra só o que está devido agora (vitais → medicação → tarefas), com "Seguinte" grande. Ao sair do quarto, "Nada mais devido aqui ✓".
3. **Retoma depois de uma interrupção**: um formulário meio preenchido (vitais, nota, administração) fica num *dock* "Em curso (2)" no rodapé, por doente, e sobrevive à mudança de página e ao bloqueio do posto. Hoje, clicar fora ou navegar perde o que estava escrito.
4. **Um único `BadgeRisco`** (NEWS2 + sépsis + idade da medição + tendência), com forma, ícone e texto além da cor, usado em todos os ecrãs. A cor de risco passa a significar sempre a mesma coisa.
5. **Pendentes que dizem o quê e levam lá**: "Amélia — Braden por fazer (inicial, 24 h)", com o botão "Avaliar" que abre a escala já no doente. O mesmo para "Observações em atraso" e para os chips do "O meu turno".
6. **Hora do ato e registo rápido por voz/teclado numérico**: no tablet, um teclado numérico grande que avança sozinho FR → SpO₂ → O₂ → TA → FC → ACVPU → T, pela ordem do NEWS2, com a hora editável (UX-09). Objetivo: menos de 30 s por registo completo.
7. **Validação farmacêutica e prescrição lado a lado** (UX-08), e o mesmo painel de contexto (alergias, função renal, peso, interações) no diálogo de prescrição do médico.
8. **Dashboards por papel desenhados para a decisão do papel**: Serviço para chefes (camas × risco × enfermeiro), Resultados e prescrições para médicos, Fila de validação para farmácia, Segurança do doente para a direção (UX-15, UX-21).
9. **Linguagem única**: um glossário PT-PT no repositório (SOS, ACVPU, turnos, unidades, papéis) ligado a um *lint* de microcopy e a testes de formato (números, datas, plurais).
10. **Modo "leitura à distância"** no modo cabeceira: tipografia a 125 %, cartões a uma coluna no tablet na vertical, e NEWS2/alergias legíveis a 1,5 m. Hoje o modo cabeceira só esconde o menu (os chips continuam a 13,5 px).

## 6. O que está bem e não deve ser mexido

- A paleta de comandos para encontrar doentes (nome, cama, recentes), rápida e com teclado completo.
- O menu por papel com "Dia a dia" primeiro e "Mais ferramentas" recolhido: é a IA certa para 17 papéis.
- O "O meu turno" como casa do turno, com contagens no subtítulo, modo noturno e folha de contingência.
- O NEWS2 calculado enquanto se escreve, com o ponto por parâmetro junto ao campo (falta só corrigir UX-01/02).
- A leitura à cabeceira que marca os certos sozinha, com "não é possível ler" e motivo obrigatório.
- A ISBAR pré-preenchida a partir do registo, com "reveja e complete antes de entregar".
- Os estados vazios com orientação e caminho (ex.: "Medicação Ativa" no portal), o bloqueio rápido do posto (Ctrl+Shift+L), o foco visível, os rótulos acessíveis nos ícones, `prefers-reduced-motion` e o tema de alto contraste.
