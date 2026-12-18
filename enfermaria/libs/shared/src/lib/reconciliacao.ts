/**
 * CLI-07 — reconciliação terapêutica à admissão: de onde veio a informação sobre cada medicamento
 * habitual e a decisão do médico sobre ele. ARQ-22: mesma lista no DTO, no CHECK da BD e no schema.
 */
export const FONTES_MEDICACAO_HABITUAL = ['doente', 'familia', 'lista_medicacao', 'receita_pem', 'outro'] as const;
export type FonteMedicacaoHabitual = (typeof FONTES_MEDICACAO_HABITUAL)[number];

export const DECISOES_MEDICACAO_HABITUAL = ['manter', 'suspender', 'alterar', 'substituir'] as const;
export type DecisaoMedicacaoHabitual = (typeof DECISOES_MEDICACAO_HABITUAL)[number];
