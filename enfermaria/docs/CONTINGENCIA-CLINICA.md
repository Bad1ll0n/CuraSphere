# Contingência clínica — o que fazer quando o CuraSphere está em baixo

O sistema tem réplicas, cópias de segurança e um plano de recuperação (`ALTA-DISPONIBILIDADE.md`,
`../DR-RUNBOOK.md`). Mesmo assim, enquanto o servidor e a base de dados correrem num só host, **uma falha
pode deixar o sistema indisponível durante minutos ou horas**. Os doentes continuam a precisar de
medicação, vigilância e passagem de turno. Este documento diz como se trabalha nesse intervalo e
como se volta ao sistema sem perder registos.

> Princípio: **o papel é o sistema de reserva**. Nada do que se fizer em contingência fica por
> registar: o que foi feito em papel é passado para o CuraSphere quando voltar.

## 1. Como se sabe que o sistema está em baixo

| O que aparece | Significado |
|---|---|
| Barra vermelha no topo: **"Sem ligação ao servidor desde as HH:MM"** | O servidor deixou de responder. Os dados no ecrã são dessa hora e **o que se regista agora não fica gravado**. |
| Ecrã **"Servidor indisponível"** ao abrir a aplicação | Não foi possível ligar ao servidor. Não é um problema da sessão: não é preciso voltar a entrar. |
| **"Sem ligação"** a vermelho no lugar de "Em directo" (tarefas, camas, urgência) | Os dados desta página não estão a ser actualizados. |
| **"Tempo real indisponível"** | Os alertas SOS, o SLA da urgência e a pré-notificação de ambulância não chegam a este ecrã. Confirme os alertas por outra via. |

Em todos estes casos, a aplicação volta sozinha quando o servidor responder; não é preciso recarregar.

## 2. Antes de acontecer: a folha de contingência do turno

**No início de cada turno**, cada enfermeiro imprime a sua folha de contingência: menu
*Mais ferramentas → Folha de contingência* (`/contingencia`) → *Imprimir*. A chefia de turno
imprime a do **serviço inteiro** (seletor "Doentes"), para cobrir doentes sem atribuição e as
admissões do turno.

A folha tem, por doente e por cama:

- identificação: nome, n.º de processo, data de nascimento, idade, cama/quarto, isolamento;
- **alergias**, ou "sem alergias conhecidas (avaliado)", ou "NÃO AVALIADAS";
- último NEWS2 e hora;
- medicação ativa: dose, via, frequência, última administração, medicamentos de **alto risco**
  marcados, e as **tomas das últimas 8 h** (dadas ou EM ATRASO) **e das próximas 24 h**, com espaço
  para assinalar e rubricar.

Regras:

- A folha é **confidencial**: guarda-se no posto de enfermagem, nunca à vista de visitas, e destrói-se
  em contentor de papel confidencial **no fim do turno, depois de imprimir a do turno seguinte**.
- Cada impressão fica no trilho de acessos (quem viu que doente), como qualquer consulta da ficha.
- Uma folha só é válida até à hora indicada ("válida até"). Prescrições alteradas depois da impressão
  **não estão na folha**: em contingência, uma prescrição nova é feita em papel pelo médico.

## 3. Durante a falha

1. **Avisar** a equipa de TI / piquete (número afixado no posto) e a chefia de turno, com a hora da
   falha. Não esperar que "volte sozinho".
2. **Identificar o doente** pela pulseira e confirmar na folha (nome + n.º de processo + data de
   nascimento). Se o doente não está na folha (admissão recente), usar a do serviço da chefia ou o
   processo em papel.
3. **Alergias**: confirmar na folha. Se dizer "NÃO AVALIADAS", perguntar ao doente/família antes de
   administrar, como sempre.
4. **Administrar** pela folha: assinalar ☐ e rubricar cada toma dada. Uma toma não dada: escrever o
   motivo ao lado (recusou, jejum, ausente…). **Alto risco (⚠️): dupla verificação presencial**, com a
   rubrica dos dois enfermeiros.
5. **Sinais vitais, escalas e notas**: na folha de registo em papel do serviço, com data e hora reais.
6. **Prescrições novas ou alteradas**: em papel, assinadas pelo médico. Nenhuma alteração verbal sem
   ficar escrita.
7. **Alertas e urgências**: sem tempo real, as chamadas SOS e os pedidos urgentes fazem-se por
   telefone/campainha, como no procedimento de emergência do serviço.
8. **Passagem de turno** em contingência: oral (ISBAR) com as folhas na mão; quem entra imprime a
   sua folha logo que o sistema volte.

Se a falha durar mais do que a validade da folha (24 h), a chefia pede à TI a folha de reserva do
serviço gerada a partir da última cópia de segurança, ou passa ao processo em papel completo.

## 4. Quando o sistema volta

1. A barra vermelha desaparece sozinha. **Não confiar no que ficou no ecrã**: carregar em
   "Atualizar" ou reabrir a página.
2. **Passar para o sistema tudo o que se fez em papel**, com a **hora real** em que aconteceu (não a
   hora a que se está a registar): administrações e não-administrações, sinais vitais, notas.
3. Antes de administrar a toma seguinte, confirmar no MAR que as tomas feitas em papel ficaram
   registadas, para **não repetir uma toma**.
4. No rodapé da folha, registar quem passou os dados e a que horas. A folha completa vai para o
   processo do doente ou é destruída conforme a política do serviço.
5. A chefia regista a ocorrência (início, fim, impacto) para a revisão de incidentes.

## 5. O que ainda não existe (e está no plano)

Este procedimento cobre o intervalo de uma falha com o que o sistema já oferece. Está planeado,
por ordem:

- **Registos sem duplicados quando se repete o envio** (idempotência nas administrações) e **fila
  local de registos** quando o servidor não responde, para não ter de passar tudo a papel em falhas
  curtas.
- **Consulta sem ligação** do turno actual no posto e no telemóvel (cache cifrada, só leitura).
- **Réplica da base de dados com mudança automática e segundo host**, para que uma avaria de
  máquina não pare o serviço (ver `ALTA-DISPONIBILIDADE.md`, secção 2).
- **Alertas por SMS/chamada** à TI de piquete, além do email.
