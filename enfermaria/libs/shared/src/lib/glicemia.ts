/**
 * CLI-02 (revisão da equipa, 14/12) — glicemia capilar e insulina por esquema de correção.
 *
 * Fonte única para a API (validação, alertas, dose) e para a web (pré-visualização da dose).
 * Referências: ADA Standards of Care 2025, cap. 16 (hipoglicemia nível 1 < 70 e nível 2 < 54
 * mg/dL); JBDS-IP, Management of hypoglycaemia in hospital (regra 15/15); Norma DGS 014/2015
 * (insulinas: medicamentos de alto risco, com dupla verificação).
 */

export const MOMENTOS_GLICEMIA = ['jejum', 'pre_almoco', 'pre_jantar', 'pos_prandial', 'deitar', 'madrugada', 'sos'] as const;
export type MomentoGlicemia = (typeof MOMENTOS_GLICEMIA)[number];

/** Limites em mg/dL (o glicómetro mede tipicamente 20–600; "LO"/"HI" registam-se no extremo). */
export const GLICEMIA_MIN = 10;
export const GLICEMIA_MAX = 700;
export const HIPOGLICEMIA = 70;
export const HIPOGLICEMIA_GRAVE = 54;
export const HIPERGLICEMIA_GRAVE = 300;
/** Cetonemia capilar (mmol/L) que, com glicemia > 300, sugere cetoacidose. */
export const CETONEMIA_ALERTA = 1.5;
/** Uma dose por esquema só se calcula com uma glicemia recente. */
export const MINUTOS_GLICEMIA_VALIDA = 60;

export type ClassificacaoGlicemia = 'hipoglicemia_grave' | 'hipoglicemia' | 'normal' | 'hiperglicemia' | 'hiperglicemia_grave';

export function classificarGlicemia(valor: number): ClassificacaoGlicemia {
  if (valor < HIPOGLICEMIA_GRAVE) return 'hipoglicemia_grave';
  if (valor < HIPOGLICEMIA) return 'hipoglicemia';
  if (valor > HIPERGLICEMIA_GRAVE) return 'hiperglicemia_grave';
  if (valor > 180) return 'hiperglicemia';
  return 'normal';
}

/** Faixa de um esquema de correção: de `min` a `max` mg/dL (inclusive) → `unidades` de insulina. */
export interface FaixaInsulina { min: number; max: number; unidades: number }
export interface EsquemaInsulina { faixas: FaixaInsulina[] }

/** Máximo de unidades por toma num esquema de correção (acima disto é prescrição à parte). */
export const MAX_UNIDADES_FAIXA = 30;

/**
 * Valida um esquema: faixas ordenadas, contíguas e sem sobreposição, unidades inteiras de 0 a 30
 * e a crescer com a glicemia. Devolve a lista de problemas (vazia = válido).
 */
export function validarEsquemaInsulina(esquema: unknown): string[] {
  const faixas = (esquema as EsquemaInsulina | null)?.faixas;
  if (!Array.isArray(faixas) || faixas.length === 0) return ['o esquema não tem faixas'];
  if (faixas.length > 12) return ['no máximo 12 faixas'];
  const erros: string[] = [];
  faixas.forEach((f, i) => {
    if (![f?.min, f?.max, f?.unidades].every((n) => Number.isInteger(n))) { erros.push(`faixa ${i + 1}: valores inteiros`); return; }
    if (f.min < GLICEMIA_MIN || f.max > GLICEMIA_MAX || f.min > f.max) erros.push(`faixa ${i + 1}: ${f.min}–${f.max} mg/dL fora do intervalo`);
    if (f.unidades < 0 || f.unidades > MAX_UNIDADES_FAIXA) erros.push(`faixa ${i + 1}: ${f.unidades} U (máximo ${MAX_UNIDADES_FAIXA})`);
    const ant = faixas[i - 1];
    if (ant && Number.isInteger(ant.max) && f.min !== ant.max + 1) erros.push(`faixa ${i + 1}: deve começar em ${ant.max + 1} (contígua à anterior)`);
    if (ant && Number.isInteger(ant.unidades) && f.unidades < ant.unidades) erros.push(`faixa ${i + 1}: as unidades não podem descer com a glicemia`);
  });
  return erros;
}

/**
 * Dose pelo esquema para uma glicemia. `null` quando a glicemia está fora de todas as faixas —
 * nunca se "adivinha" uma dose: o enfermeiro contacta o médico.
 */
export function doseDoEsquema(esquema: EsquemaInsulina, glicemia: number): FaixaInsulina | null {
  return esquema.faixas.find((f) => glicemia >= f.min && glicemia <= f.max) ?? null;
}

/** Texto de "150-199:2; 200-249:4" ↔ esquema (o formulário de prescrição usa este formato). */
export function lerEsquemaTexto(texto: string): EsquemaInsulina | null {
  const partes = texto.split(/[;\n]/).map((p) => p.trim()).filter(Boolean);
  const faixas: FaixaInsulina[] = [];
  for (const p of partes) {
    const m = /^(\d+)\s*[-–]\s*(\d+)\s*[:=→]\s*(\d+)\s*(u|ui)?$/i.exec(p);
    if (!m) return null;
    faixas.push({ min: Number(m[1]), max: Number(m[2]), unidades: Number(m[3]) });
  }
  return faixas.length ? { faixas } : null;
}
