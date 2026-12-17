/**
 * CLI-01 (revisão da equipa, 14/12) — regra DETERMINÍSTICA de resultados críticos do laboratório.
 *
 * Não depende da IA nem da oposição do doente à IA (SEC-19): é uma função de segurança. Um resultado
 * é crítico quando o próprio laboratório o marca (HL7 OBX-8 = HH, LL ou AA) ou quando ultrapassa os
 * limites locais por analito abaixo (valores de alerta habituais em adultos, ISO 15189:2022 §7.4.1.3
 * e listas de "critical values" das sociedades de patologia clínica). Os limites só se aplicam na
 * unidade indicada — numa unidade desconhecida vale apenas a marca do laboratório.
 *
 * A microbiologia positiva (hemocultura, urocultura, pesquisa de agente) também é crítica: chega como
 * texto e tem de gerar a revisão da antibioterapia.
 */

export interface LimiteCritico { min?: number; max?: number; unidades: string[] }

/** Analito → limites por família de unidades. A chave é o nome normalizado (sem acentos, minúsculas). */
const LIMITES: { nomes: RegExp; nome: string; limites: LimiteCritico[] }[] = [
  { nome: 'Potássio', nomes: /^(potassio|potassium|k\+?)( serico| plasmatico)?$/, limites: [{ min: 2.8, max: 6.2, unidades: ['mmol/l', 'meq/l'] }] },
  { nome: 'Sódio', nomes: /^(sodio|sodium|na\+?)( serico| plasmatico)?$/, limites: [{ min: 120, max: 160, unidades: ['mmol/l', 'meq/l'] }] },
  { nome: 'Glicose', nomes: /^(glicose|glucose|glicemia)( capilar| serica| plasmatica| em jejum)?$/, limites: [{ min: 50, max: 450, unidades: ['mg/dl'] }, { min: 2.8, max: 25, unidades: ['mmol/l'] }] },
  { nome: 'Hemoglobina', nomes: /^(hemoglobina|haemoglobin|hemoglobin|hb|hgb)$/, limites: [{ min: 7, max: 20, unidades: ['g/dl'] }, { min: 70, max: 200, unidades: ['g/l'] }] },
  { nome: 'Plaquetas', nomes: /^(plaquetas|platelets|plt)$/, limites: [{ min: 20, max: 1000, unidades: ['10^9/l', 'x10^9/l', '10^3/ul', 'x10^3/ul', '10e9/l', 'g/l'] }] },
  { nome: 'Leucócitos', nomes: /^(leucocitos|leukocytes|wbc|globulos brancos)$/, limites: [{ min: 2, max: 30, unidades: ['10^9/l', 'x10^9/l', '10^3/ul', 'x10^3/ul', '10e9/l', 'g/l'] }] },
  { nome: 'INR', nomes: /^(inr|tp inr|inr tp)$/, limites: [{ max: 5, unidades: ['', '—', '-', 'ratio', 'inr'] }] },
  { nome: 'Lactato', nomes: /^(lactato|lactate|acido lactico)$/, limites: [{ max: 4, unidades: ['mmol/l'] }] },
  { nome: 'Cálcio', nomes: /^(calcio|calcium|calcio total|ca total)$/, limites: [{ min: 6.5, max: 13, unidades: ['mg/dl'] }, { min: 1.6, max: 3.2, unidades: ['mmol/l'] }] },
  { nome: 'pH', nomes: /^(ph|ph arterial)$/, limites: [{ min: 7.2, max: 7.6, unidades: ['', '—', '-'] }] },
];

export function normalizar(texto: string): string {
  return texto.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
}

const normalizarUnidade = (u: string) => normalizar(u).replace(/\s+/g, '').replace(/µ|μ/g, 'u');

export interface AvaliacaoCritico { critico: boolean; motivo?: string }

/** Marca do laboratório (HL7 OBX-8) que, por si só, torna o resultado crítico. */
export const MARCAS_CRITICAS = ['HH', 'LL', 'AA'];

export function avaliarResultadoNumerico(r: { parametro: string; valor: number; unidade?: string | null; marca?: string | null }): AvaliacaoCritico {
  if (r.marca && MARCAS_CRITICAS.includes(r.marca.toUpperCase())) {
    return { critico: true, motivo: `marcado como crítico pelo laboratório (${r.marca.toUpperCase()})` };
  }
  const nome = normalizar(r.parametro);
  const analito = LIMITES.find((l) => l.nomes.test(nome));
  if (!analito || !Number.isFinite(r.valor)) return { critico: false };
  const unidade = normalizarUnidade(r.unidade ?? '');
  const limite = analito.limites.find((l) => l.unidades.includes(unidade));
  if (!limite) return { critico: false };
  if (limite.min != null && r.valor < limite.min) return { critico: true, motivo: `${analito.nome} abaixo do limite crítico (< ${limite.min})` };
  if (limite.max != null && r.valor > limite.max) return { critico: true, motivo: `${analito.nome} acima do limite crítico (> ${limite.max})` };
  return { critico: false };
}

const EXAME_MICRO = /cultur|hemocult|urocult|coprocult|pesquisa|gram|antigen|pcr .*(sars|covid|virus|mrsa|clostrid|influenz)|sars-cov|mrsa|clostridi|legionel|pneumococ|tuberculos|bk\b|baar/;
const NEGATIVO = /negativ|sem crescimento|nao (se )?(detet|detect|isol|observ)|ausencia|nao reativ|esteril|nao revel|contaminad/;
const POSITIVO = /positiv|isolad|identificad|crescimento de|detetad|detectad|reativ|presen[cç]a de|cocos|bacilos|leveduras|staphylococ|streptococ|escherichia|e\. ?coli|klebsiell|pseudomonas|enterococ|candida|s\. ?aureus|mrsa|esbl|kpc|vre/;

/** Resultado qualitativo positivo de microbiologia (hemocultura, urocultura, pesquisa de agente…). */
export function microbiologiaPositiva(parametro: string, texto: string): boolean {
  const p = normalizar(parametro);
  const t = normalizar(texto);
  if (!EXAME_MICRO.test(p) && !EXAME_MICRO.test(t)) return false;
  if (NEGATIVO.test(t)) return false;
  return POSITIVO.test(t);
}

export function avaliarResultadoTexto(r: { parametro: string; texto: string; marca?: string | null }): AvaliacaoCritico & { microbiologia: boolean } {
  const micro = microbiologiaPositiva(r.parametro, r.texto);
  if (micro) return { critico: true, microbiologia: true, motivo: 'microbiologia positiva — rever a antibioterapia' };
  if (r.marca && MARCAS_CRITICAS.includes(r.marca.toUpperCase())) {
    return { critico: true, microbiologia: false, motivo: `marcado como crítico pelo laboratório (${r.marca.toUpperCase()})` };
  }
  return { critico: false, microbiologia: false };
}
