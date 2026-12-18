import type { ResumoPerfusao } from '@org/shared';

/** 12.6 → "12,6". */
export const numeroPt = (v: number): string => (Math.round(v * 1000) / 1000).toString().replace('.', ',');

/** "12,6" ou "12.6" → 12.6; vazio ou ilegível → null. */
export function lerNumero(texto: string): number | null {
  const t = texto.trim().replace(',', '.');
  return /^\d+(\.\d+)?$/.test(t) ? Number(t) : null;
}

/** No MAR, uma perfusão pede atenção já: por iniciar, parada, por verificar, com ritmo novo ou o saco a acabar (1 h). */
export function perfusaoParaAgora(p: ResumoPerfusao | null | undefined, agora: Date = new Date()): boolean {
  if (!p || p.estado === 'terminada') return false;
  if (p.estado !== 'a_correr') return true;
  return p.verificacaoEmFalta || p.ritmoPorAplicar || (!!p.sacoAcabaEm && new Date(p.sacoAcabaEm).getTime() - agora.getTime() <= 3_600_000);
}
