/**
 * CLI-08 — contenção: tipos (ARQ-22: mesma lista no DTO, no CHECK da BD e no schema) e regras
 * partilhadas pela API e pelos ecrãs.
 */
export const TIPOS_CONTENCAO = ['fisica', 'quimica'] as const;
export type TipoContencao = (typeof TIPOS_CONTENCAO)[number];

/** Validade máxima de uma prescrição de contenção (renova-se com reavaliação médica). */
export const VALIDADE_MAXIMA_CONTENCAO_H = 24;

/** Os quatro pontos da vigilância periódica. */
export const PONTOS_VIGILANCIA_CONTENCAO = ['circulacao', 'pele', 'hidratacao', 'eliminacao'] as const;
