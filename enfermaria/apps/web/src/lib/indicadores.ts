import type { IndicadorEnfermagem } from '@org/shared';

type T = (chave: string, valores?: Record<string, string | number>) => string;

/** Valor de um indicador na unidade dele (PROD-18 / CLI-15). `t` = traduções de "indicators". */
export function formatarIndicador(i: Pick<IndicadorEnfermagem, 'valor' | 'unidade'>, t: T): string {
  if (i.valor == null) return '—';
  if (i.unidade === 'percentagem') return `${i.valor.toLocaleString('pt-PT')} %`;
  if (i.unidade === 'minutos') return t('minutes', { n: i.valor });
  if (i.unidade === 'dias') return t('days', { n: i.valor.toLocaleString('pt-PT') });
  return i.valor.toLocaleString('pt-PT');
}
