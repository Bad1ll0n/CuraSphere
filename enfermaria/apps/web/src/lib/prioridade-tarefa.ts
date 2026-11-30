/**
 * "Urgente" é só a prioridade `urgente`, como na página Tarefas. Os painéis contavam também as de
 * prioridade alta como urgentes, e o número não batia certo com o da página.
 */
export function tarefasUrgentes<T extends { prioridade: string }>(tarefas: T[]): T[] {
  return tarefas.filter((t) => t.prioridade === 'urgente');
}

/** As urgentes e as de prioridade alta, com as urgentes primeiro (a lista do painel pode ser cortada). */
export function tarefasPrioritarias<T extends { prioridade: string }>(tarefas: T[]): T[] {
  return [...tarefasUrgentes(tarefas), ...tarefas.filter((t) => t.prioridade === 'alta')];
}
