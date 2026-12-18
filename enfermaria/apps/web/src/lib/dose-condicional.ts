import {
  PARAMETROS_CONDICAO, SOLUCOES_PERFUSAO, motivoCondicoesInvalidas, ritmoIntermitenteMlH,
  type AcessoPerfusao, type CondicaoDose, type OperadorCondicao, type ParametroCondicao, type TipoCondicao,
} from '@org/shared';

/** CLI-06: as linhas do formulário (texto) antes de serem condições. */
export interface LinhaCondicao { tipo: TipoCondicao; parametro: ParametroCondicao; operador: OperadorCondicao; valor: string }
export interface FormInfusao { solucao: string; volume: string; duracao: string; acesso: AcessoPerfusao }

export const linhaCondicaoNova = (sos: boolean): LinhaCondicao =>
  sos ? { tipo: 'dar_se', parametro: 'temperatura', operador: '>=', valor: '' } : { tipo: 'nao_dar_se', parametro: 'pressaoSistolica', operador: '<', valor: '' };
export const INFUSAO_NOVA: FormInfusao = { solucao: SOLUCOES_PERFUSAO[0], volume: '100', duracao: '30', acesso: 'periferico' };

const numero = (t: string) => (t.trim() ? Number(t.replace(',', '.')) : NaN);

/** As condições a enviar, ou o motivo por que ainda não servem. */
export function lerLinhas(linhas: LinhaCondicao[]): { condicoes: CondicaoDose[]; erro: string | null } {
  if (!linhas.length) return { condicoes: [], erro: null };
  const condicoes = linhas.map((l) => ({ ...l, valor: numero(l.valor) }));
  const vazia = condicoes.find((c) => Number.isNaN(c.valor));
  if (vazia) return { condicoes: [], erro: `Indique o valor de ${PARAMETROS_CONDICAO[vazia.parametro].nome}.` };
  return { condicoes, erro: motivoCondicoesInvalidas(condicoes) };
}

/** Volume e tempo dentro do que a API aceita, e o ritmo que daí resulta. */
export function lerInfusaoForm(f: FormInfusao): { infusao: { solucao: string; volumeMl: number; duracaoMin: number; acesso: AcessoPerfusao }; ritmoMlH: number } | null {
  const volumeMl = numero(f.volume);
  const duracaoMin = numero(f.duracao);
  if (!Number.isInteger(volumeMl) || volumeMl < 10 || volumeMl > 1000 || !Number.isInteger(duracaoMin) || duracaoMin < 5 || duracaoMin > 480) return null;
  return { infusao: { solucao: f.solucao, volumeMl, duracaoMin, acesso: f.acesso }, ritmoMlH: ritmoIntermitenteMlH(volumeMl, duracaoMin) };
}
