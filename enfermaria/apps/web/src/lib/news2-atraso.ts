import { HORAS_VIGILANCIA_NEWS2, nivelVigilanciaNews2 } from '@org/shared';

/**
 * UX-06: horas inteiras desde a última medição, quando já passou o intervalo de vigilância devido
 * para aquele NEWS2 (0 → 12 h; 1–4 → 4 h; 5–6 → 1 h; ≥ 7 → contínua). `null` se está em dia.
 * Abaixo de 1 h não se marca atraso: a faixa só mostra horas.
 */
export function horasEmAtraso(
  news2: { valor: number | null; em: string } | null | undefined,
  agora: number = Date.now(),
): number | null {
  if (!news2) return null;
  const horas = (agora - new Date(news2.em).getTime()) / 3_600_000;
  const devido = HORAS_VIGILANCIA_NEWS2[nivelVigilanciaNews2(news2.valor)];
  return horas > Math.max(devido, 1) ? Math.floor(horas) : null;
}
