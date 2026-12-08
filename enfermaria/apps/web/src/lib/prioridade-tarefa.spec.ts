import { tarefasPrioritarias, tarefasUrgentes } from './prioridade-tarefa';

describe('prioridade das tarefas', () => {
  const tarefas = ['alta', 'baixa', 'urgente', 'media', 'alta'].map((prioridade, id) => ({ id, prioridade }));

  it('a prioridade alta não conta como urgente', () => {
    expect(tarefasUrgentes(tarefas).map((t) => t.id)).toEqual([2]);
  });

  it('a lista prioritária traz as urgentes primeiro e depois as de prioridade alta', () => {
    expect(tarefasPrioritarias(tarefas).map((t) => t.id)).toEqual([2, 0, 4]);
  });
});
