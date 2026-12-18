import { HIPOGLICEMIA, doseDoEsquema, type EsquemaInsulina } from './glicemia.js';

/**
 * Insulina basal, prandial e de correção (basal-bolus).
 *
 * Referência: ADA Standards of Care 2025, cap. 16 — no internamento, o esquema preferido é basal +
 * prandial + correção; a correção sozinha não é recomendada como único tratamento.
 *
 *  - basal: unidades fixas, com ou sem refeição;
 *  - prandial: unidades fixas por refeição, mais a correção pela glicemia se houver esquema. Quem
 *    não vai comer leva só a correção;
 *  - correcao: só o esquema (CLI-02).
 */
export const REGIMES_INSULINA = ['basal', 'prandial', 'correcao'] as const;
export type RegimeInsulina = (typeof REGIMES_INSULINA)[number];

export const FREQUENCIA_REFEICOES = 'às refeições';
export const FREQUENCIA_DEITAR = 'ao deitar';

/** Acima disto por toma é quase sempre um erro de escrita. */
export const MAX_UNIDADES_FIXAS: Record<'basal' | 'prandial', number> = { basal: 100, prandial: 50 };

export interface InsulinaPrescrita {
  regime: RegimeInsulina;
  /** Unidades fixas (basal e prandial). */
  unidades: number | null;
  esquema: EsquemaInsulina | null;
}

const LENTA = /glargin|detemir|degludec|\bnph\b|isof|insulatard|humulin\s*n|lantus|toujeo|levemir|tresiba|abasaglar/i;
const RAPIDA = /aspart|lispro|glulisin|r[aá]pida|regular|sol[uú]vel|actrapid|novorapid|humalog|apidra|fiasp|lyumjev/i;
/** Mistura fixa (30/70…): nem só lenta, nem só rápida. */
const MISTURA = /mistur|mix|\b\d{2}\s*\/\s*\d{2}\b/i;

export const eInsulina = (nome: string): boolean => /insulin/i.test(nome) || LENTA.test(nome) || /actrapid|novorapid|humalog|apidra|fiasp|lyumjev/i.test(nome);

/** O regime habitual de uma insulina pelo nome; `null` quando o nome não chega. */
export function regimeHabitual(nome: string): 'basal' | 'prandial' | null {
  if (!eInsulina(nome) || MISTURA.test(nome)) return null;
  if (LENTA.test(nome)) return 'basal';
  return RAPIDA.test(nome) ? 'prandial' : null;
}

/** Problemas de uma prescrição de insulina por regime (vazio = válida). O esquema valida-se à parte. */
export function validarInsulina(p: InsulinaPrescrita, d: { nome: string; via: string; frequencia: string }): string[] {
  const erros: string[] = [];
  if (!eInsulina(d.nome)) return ['só uma insulina tem regime basal, prandial ou de correção'];
  const habitual = regimeHabitual(d.nome);
  if (d.via !== 'sc') erros.push('administra-se por via subcutânea (a insulina EV prescreve-se em perfusão)');
  if (p.regime === 'correcao') {
    if (!p.esquema) erros.push('a correção precisa do esquema (glicemia → UI)');
    if (habitual === 'basal') erros.push('uma insulina lenta não serve para corrigir a glicemia');
    return erros;
  }
  const max = MAX_UNIDADES_FIXAS[p.regime];
  if (!Number.isInteger(p.unidades) || (p.unidades ?? 0) < 1 || (p.unidades ?? 0) > max) erros.push(`indique as unidades, de 1 a ${max} UI`);
  if (p.regime === 'basal') {
    if (p.esquema) erros.push('a basal tem dose fixa: a correção vai na insulina rápida');
    if (habitual === 'prandial') erros.push('uma insulina rápida não serve de basal');
    if (!/^(1x\/dia|2x\/dia|12\/12h|24\/24h|ao deitar)$/i.test(d.frequencia.trim())) erros.push('a basal dá-se 1 ou 2 vezes por dia, ou ao deitar');
  } else {
    if (habitual === 'basal') erros.push('uma insulina lenta não serve de prandial');
    if (d.frequencia.trim().toLowerCase() !== FREQUENCIA_REFEICOES) erros.push('a prandial dá-se às refeições');
  }
  return erros;
}

export interface DoseInsulinaCalculada {
  /** `null`: não há dose — contactar o médico. 0: esta toma não leva insulina. */
  unidades: number | null;
  fixa: number;
  correcao: number | null;
  impedimento?: 'sem_glicemia' | 'hipoglicemia' | 'fora_do_esquema';
}

/**
 * A dose de uma toma. Com hipoglicemia não há dose: trata-se primeiro e repete-se a glicemia.
 * A basal não espera por uma glicemia; a prandial e a correção sim.
 */
export function calcularDoseInsulina(p: InsulinaPrescrita, glicemia: number | null, semRefeicao = false): DoseInsulinaCalculada {
  const fixa = p.regime === 'correcao' || (p.regime === 'prandial' && semRefeicao) ? 0 : (p.unidades ?? 0);
  const sem = (impedimento: DoseInsulinaCalculada['impedimento']): DoseInsulinaCalculada => ({ unidades: null, fixa, correcao: null, impedimento });
  if (glicemia == null) return p.regime === 'basal' ? { unidades: fixa, fixa, correcao: null } : sem('sem_glicemia');
  if (p.regime !== 'correcao' && glicemia < HIPOGLICEMIA) return sem('hipoglicemia');
  if (p.regime === 'basal' || !p.esquema) return { unidades: fixa, fixa, correcao: null };
  const faixa = doseDoEsquema(p.esquema, glicemia);
  // Na prandial, abaixo da primeira faixa não há nada a corrigir. Acima da última não se adivinha.
  const correcao = faixa?.unidades ?? (p.regime === 'prandial' && glicemia < p.esquema.faixas[0].min ? 0 : null);
  return correcao == null ? sem('fora_do_esquema') : { unidades: fixa + correcao, fixa, correcao };
}

/** O que fica escrito como dose da prescrição (MAR, PDFs, etiqueta). */
export function textoDoseInsulina(p: InsulinaPrescrita): string {
  if (p.regime === 'correcao') return `${Math.max(...(p.esquema?.faixas ?? []).map((f) => f.unidades), 0)} UI`;
  return `${p.unidades} UI${p.esquema ? ' + correção' : ''}`;
}

/** O regime por extenso, com o esquema. */
export function textoInsulina(p: InsulinaPrescrita): string {
  const esquema = p.esquema ? `correção ${p.esquema.faixas.map((f) => `${f.min}–${f.max}: ${f.unidades} UI`).join('; ')}` : null;
  if (p.regime === 'basal') return `Basal: ${p.unidades} UI, mesmo sem refeição`;
  if (p.regime === 'prandial') return [`Prandial: ${p.unidades} UI por refeição`, esquema].filter(Boolean).join(' + ');
  return `Só ${esquema}`;
}

/** Lê a insulina de uma prescrição gravada. As anteriores aos regimes só têm o esquema. */
export function insulinaDe(m: { regimeInsulina?: string | null; unidadesInsulina?: number | null; esquemaInsulina?: unknown }): InsulinaPrescrita | null {
  const esquema = (m.esquemaInsulina as EsquemaInsulina | null | undefined) ?? null;
  const regime = (REGIMES_INSULINA as readonly string[]).includes(m.regimeInsulina ?? '') ? (m.regimeInsulina as RegimeInsulina) : esquema ? 'correcao' : null;
  return regime ? { regime, unidades: m.unidadesInsulina ?? null, esquema } : null;
}

/**
 * Duas insulinas são a mesma terapêutica? O mesmo regime repete-se sempre, mesmo com nomes
 * diferentes (duas basais). Prandial e correção convivem, desde que só uma tenha esquema.
 */
export function insulinasDuplicadas(a: InsulinaPrescrita, b: InsulinaPrescrita): boolean {
  return a.regime === b.regime || (!!a.esquema && !!b.esquema);
}
