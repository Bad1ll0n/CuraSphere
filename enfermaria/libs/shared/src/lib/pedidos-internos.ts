// ARQ-24 (como permissoes.ts): uma regra, a mesma na API e na web.
/**
 * Que pedidos internos cabe a cada função executar, pelo sub-papel (como no ecrã Operacional e no
 * painel de transporte). É isto que decide quem recebe a tarefa e a notificação de um pedido novo,
 * quem o pode aceitar e quem vê os pedidos pendentes desse tipo.
 */
export type TipoPedido = 'transporte' | 'esterilizacao' | 'limpeza' | 'equipamento';

export const PEDIDOS_DA_FUNCAO: Record<string, TipoPedido> = {
  transporte_interno: 'transporte',
  tae: 'transporte',
  cssd: 'esterilizacao',
  higiene_hospitalar: 'limpeza',
  equipamentos_medicos: 'equipamento',
  facilities: 'equipamento',
};

export const ROTULO_PEDIDO: Record<TipoPedido, string> = {
  transporte: 'Transporte',
  esterilizacao: 'Esterilização',
  limpeza: 'Limpeza',
  equipamento: 'Equipamento',
};

/** O tipo de pedido que esta pessoa executa (ou nenhum). */
export function tipoDaFuncao(subRole?: string | null): TipoPedido | null {
  return (subRole && PEDIDOS_DA_FUNCAO[subRole]) || null;
}

/** Os sub-papéis que executam este tipo de pedido. */
export function funcoesDoTipo(tipo: string): string[] {
  return Object.entries(PEDIDOS_DA_FUNCAO).filter(([, t]) => t === tipo).map(([f]) => f);
}
