/**
 * CLI-06 — doses condicionais: "dar se temperatura ≥ 38 °C", "não dar se FC < 50 bpm". A condição é
 * estruturada para o servidor a comparar com o último valor registado, em vez de ficar numa nota.
 */
export const TIPOS_CONDICAO = ['dar_se', 'nao_dar_se'] as const;
export type TipoCondicao = (typeof TIPOS_CONDICAO)[number];
export const OPERADORES_CONDICAO = ['>=', '>', '<=', '<'] as const;
export type OperadorCondicao = (typeof OPERADORES_CONDICAO)[number];

/** Limites plausíveis do valor e durante quanto tempo uma medição serve para decidir a toma. */
export const PARAMETROS_CONDICAO = {
  temperatura: { nome: 'temperatura', unidade: '°C', min: 30, max: 43, validadeMin: 120 },
  dor: { nome: 'dor', unidade: '/10', min: 0, max: 10, validadeMin: 120 },
  pressaoSistolica: { nome: 'TA sistólica', unidade: 'mmHg', min: 50, max: 260, validadeMin: 120 },
  pulso: { nome: 'FC', unidade: 'bpm', min: 20, max: 220, validadeMin: 120 },
  frequenciaRespiratoria: { nome: 'FR', unidade: 'cpm', min: 4, max: 60, validadeMin: 120 },
  saturacaoO2: { nome: 'SpO₂', unidade: '%', min: 50, max: 100, validadeMin: 120 },
  glicemia: { nome: 'glicemia', unidade: 'mg/dL', min: 20, max: 600, validadeMin: 60 },
} as const;
export type ParametroCondicao = keyof typeof PARAMETROS_CONDICAO;
export const PARAMETROS_CONDICAO_IDS = Object.keys(PARAMETROS_CONDICAO) as ParametroCondicao[];
export const MAX_CONDICOES = 4;

export type CondicaoDose = { tipo: TipoCondicao; parametro: ParametroCondicao; operador: OperadorCondicao; valor: number };
export type MedidaDose<D = string> = { valor: number; em: D };
export type MedidasDose<D = string> = Partial<Record<ParametroCondicao, MedidaDose<D>>>;
/** `impede`: a medição diz para não dar; `sem_valor`: não há medição recente para decidir. */
export type ResultadoCondicao = 'cumprida' | 'impede' | 'sem_valor';
export type CondicaoAvaliada<D = string> = CondicaoDose & { resultado: ResultadoCondicao; medido: number | null; medidoEm: D | null };
export type AvaliacaoCondicoes<D = string> = { podeDar: boolean; problemas: string[]; condicoes: CondicaoAvaliada<D>[] };

const SINAL: Record<OperadorCondicao, string> = { '>=': '≥', '>': '>', '<=': '≤', '<': '<' };
const numero = (v: number) => v.toString().replace('.', ',');
const comUnidade = (p: ParametroCondicao, v: number) => {
  const u = PARAMETROS_CONDICAO[p].unidade;
  return `${numero(v)}${u.startsWith('/') ? '' : ' '}${u}`;
};

/** "Dar se temperatura ≥ 38 °C" */
export function textoCondicao(c: CondicaoDose): string {
  return `${c.tipo === 'dar_se' ? 'Dar se' : 'Não dar se'} ${PARAMETROS_CONDICAO[c.parametro].nome} ${SINAL[c.operador]} ${comUnidade(c.parametro, c.valor)}`;
}

/** Porque é que as condições não servem, ou `null`. */
export function motivoCondicoesInvalidas(lista: unknown): string | null {
  if (!Array.isArray(lista) || !lista.length) return 'Indique pelo menos uma condição.';
  if (lista.length > MAX_CONDICOES) return `No máximo ${MAX_CONDICOES} condições por prescrição.`;
  const vistas = new Set<string>();
  for (const c of lista as Partial<CondicaoDose>[]) {
    const p = PARAMETROS_CONDICAO_IDS.includes(c?.parametro as ParametroCondicao) ? PARAMETROS_CONDICAO[c.parametro as ParametroCondicao] : null;
    if (!p || !TIPOS_CONDICAO.includes(c.tipo as TipoCondicao) || !OPERADORES_CONDICAO.includes(c.operador as OperadorCondicao)) return 'Condição desconhecida.';
    if (typeof c.valor !== 'number' || !Number.isFinite(c.valor) || c.valor < p.min || c.valor > p.max) {
      return `O valor da condição de ${p.nome} tem de estar entre ${p.min} e ${p.max} ${p.unidade}.`;
    }
    const chave = `${c.tipo}|${c.parametro}|${c.operador}`;
    if (vistas.has(chave)) return `A condição de ${p.nome} está repetida.`;
    vistas.add(chave);
  }
  return null;
}

const verdade = (v: number, o: OperadorCondicao, ref: number) => (o === '>=' ? v >= ref : o === '>' ? v > ref : o === '<=' ? v <= ref : v < ref);

/**
 * Dá-se quando nenhuma condição "não dar se" se verifica (e todas têm medição recente) e, havendo
 * condições "dar se", pelo menos uma se cumpre. Sem medição não se presume nada: mede-se primeiro.
 */
export function avaliarCondicoes<D extends Date | string>(condicoes: CondicaoDose[], medidas: MedidasDose<D>, momento: Date): AvaliacaoCondicoes<D> {
  const avaliadas = condicoes.map((c): CondicaoAvaliada<D> => {
    const m = medidas[c.parametro];
    const idade = m ? momento.getTime() - new Date(m.em).getTime() : Infinity;
    if (!m || idade > PARAMETROS_CONDICAO[c.parametro].validadeMin * 60_000) return { ...c, resultado: 'sem_valor', medido: null, medidoEm: null };
    const ok = verdade(m.valor, c.operador, c.valor) === (c.tipo === 'dar_se');
    return { ...c, resultado: ok ? 'cumprida' : 'impede', medido: m.valor, medidoEm: m.em };
  });
  const dar = avaliadas.filter((c) => c.tipo === 'dar_se');
  const falham = [
    ...avaliadas.filter((c) => c.tipo === 'nao_dar_se' && c.resultado !== 'cumprida'),
    ...(dar.some((c) => c.resultado === 'cumprida') ? [] : dar),
  ];
  const problemas = falham.map((c) => `${textoCondicao(c)} (${c.resultado === 'sem_valor'
    ? `sem registo nos últimos ${PARAMETROS_CONDICAO[c.parametro].validadeMin} min`
    : `último valor ${comUnidade(c.parametro, c.medido as number)}`})`);
  return { podeDar: !problemas.length, problemas, condicoes: avaliadas };
}
