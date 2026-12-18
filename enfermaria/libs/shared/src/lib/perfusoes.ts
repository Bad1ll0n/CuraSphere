/**
 * CLI-06 — perfusões e fluidoterapia: valores permitidos (ARQ-22), cálculo do ritmo e limites.
 * Os mesmos cálculos servem o formulário (mostra o ritmo antes de prescrever) e a API (que decide).
 */
export const TIPOS_PERFUSAO = ['medicamento', 'fluidoterapia'] as const;
export type TipoPerfusao = (typeof TIPOS_PERFUSAO)[number];
export const ACESSOS_PERFUSAO = ['periferico', 'central'] as const;
export type AcessoPerfusao = (typeof ACESSOS_PERFUSAO)[number];
export const ESTADOS_PERFUSAO = ['prescrita', 'a_correr', 'parada', 'terminada'] as const;
export type EstadoPerfusao = (typeof ESTADOS_PERFUSAO)[number];
export const TIPOS_EVENTO_PERFUSAO = ['inicio', 'verificacao', 'alteracao_ritmo', 'mudanca_saco', 'paragem', 'retoma', 'fim', 'nova_prescricao'] as const;
export type TipoEventoPerfusao = (typeof TIPOS_EVENTO_PERFUSAO)[number];
export const ORIGENS_VOLUME_PERFUSAO = ['estimado', 'bomba'] as const;

export const SOLUCOES_PERFUSAO = [
  'Cloreto de sódio 0,9%', 'Cloreto de sódio 0,45%', 'Glicose 5%', 'Glicose 10%', 'Glicose 5% em cloreto de sódio 0,9%',
  'Lactato de Ringer', 'Polieletrolítico', 'Água para injetáveis',
] as const;

/** Unidades do fármaco no saco. O potássio entra à parte, sempre em mmol. */
export const UNIDADES_FARMACO_PERFUSAO = ['mg', 'g', 'mcg', 'UI'] as const;
export type UnidadeFarmacoPerfusao = (typeof UNIDADES_FARMACO_PERFUSAO)[number];
export const UNIDADES_RITMO_PERFUSAO = ['mL/h', 'mg/h', 'mg/min', 'mg/kg/h', 'mcg/min', 'mcg/kg/min', 'UI/h', 'UI/kg/h'] as const;
export type UnidadeRitmoPerfusao = (typeof UNIDADES_RITMO_PERFUSAO)[number];

/** Unidade de ritmo → fator para a unidade-base (mg ou UI) por hora, e se depende do peso. */
const FATOR_HORA: Record<Exclude<UnidadeRitmoPerfusao, 'mL/h'>, { base: 'mg' | 'UI'; fator: number; porKg: boolean }> = {
  'mg/h': { base: 'mg', fator: 1, porKg: false },
  'mg/min': { base: 'mg', fator: 60, porKg: false },
  'mg/kg/h': { base: 'mg', fator: 1, porKg: true },
  'mcg/min': { base: 'mg', fator: 0.06, porKg: false },
  'mcg/kg/min': { base: 'mg', fator: 0.06, porKg: true },
  'UI/h': { base: 'UI', fator: 1, porKg: false },
  'UI/kg/h': { base: 'UI', fator: 1, porKg: true },
};
const PARA_BASE: Record<UnidadeFarmacoPerfusao, { base: 'mg' | 'UI'; fator: number }> = {
  mg: { base: 'mg', fator: 1 }, g: { base: 'mg', fator: 1000 }, mcg: { base: 'mg', fator: 0.001 }, UI: { base: 'UI', fator: 1 },
};

export interface ComposicaoPerfusao {
  volumeMl: number;
  farmacoQuantidade?: number | null;
  farmacoUnidade?: string | null;
  pesoKg?: number | null;
}

export const unidadeRitmoPorKg = (u: string) => u.includes('/kg/');

/** Concentração do fármaco no saco, em mg/mL ou UI/mL; `null` sem fármaco. */
export function concentracaoPerfusao(p: ComposicaoPerfusao): { valor: number; base: 'mg' | 'UI' } | null {
  const u = PARA_BASE[p.farmacoUnidade as UnidadeFarmacoPerfusao];
  if (!u || !p.farmacoQuantidade || !(p.volumeMl > 0)) return null;
  return { valor: (p.farmacoQuantidade * u.fator) / p.volumeMl, base: u.base };
}

/** Ritmo da bomba (mL/h, 1 casa) para a dose pedida. Devolve o motivo quando não se pode calcular. */
export function calcularRitmoMlH(p: ComposicaoPerfusao, dose: number, unidade: string): { mlH: number } | { erro: string } {
  if (!(dose > 0)) return { erro: 'Indique o ritmo.' };
  if (unidade === 'mL/h') return { mlH: Math.round(dose * 10) / 10 };
  const f = FATOR_HORA[unidade as Exclude<UnidadeRitmoPerfusao, 'mL/h'>];
  if (!f) return { erro: `Unidade de ritmo desconhecida: ${unidade}.` };
  const c = concentracaoPerfusao(p);
  if (!c) return { erro: 'Para calcular pela dose, indique a quantidade de fármaco no saco.' };
  if (c.base !== f.base) return { erro: `O fármaco está em ${p.farmacoUnidade} e o ritmo em ${unidade}: as unidades não são compatíveis.` };
  if (f.porKg && !p.pesoKg) return { erro: 'Uma dose por kg precisa do peso do doente.' };
  const mlH = Math.round(((dose * f.fator * (f.porKg ? p.pesoKg! : 1)) / c.valor) * 10) / 10;
  if (!(mlH > 0)) return { erro: 'O ritmo calculado é inferior a 0,1 mL/h — use uma diluição maior.' };
  return { mlH };
}

/** A dose que corre a um dado ritmo, na unidade pedida; `null` se não se puder calcular. */
export function doseAoRitmo(p: ComposicaoPerfusao, mlH: number, unidade: string): number | null {
  if (unidade === 'mL/h') return mlH;
  const f = FATOR_HORA[unidade as Exclude<UnidadeRitmoPerfusao, 'mL/h'>];
  const c = concentracaoPerfusao(p);
  if (!f || !c || c.base !== f.base || (f.porKg && !p.pesoKg)) return null;
  return (mlH * c.valor) / (f.fator * (f.porKg ? p.pesoKg! : 1));
}

/**
 * Biblioteca de diluições e limites de adulto em enfermaria. São valores de PARTIDA: a Comissão de
 * Farmácia e Terapêutica do hospital tem de os confirmar antes de uso clínico. Acima do máximo, a
 * prescrição só segue com justificação.
 */
export interface EntradaBibliotecaPerfusao {
  substancia: string;
  diluicao: { quantidade: number; unidade: UnidadeFarmacoPerfusao; volumeMl: number; solucao: (typeof SOLUCOES_PERFUSAO)[number] };
  unidadeRitmo: UnidadeRitmoPerfusao;
  maximo: { valor: number; unidade: UnidadeRitmoPerfusao };
  /** Velocidade máxima de uma toma em perfusão curta; `maximo` é o da perfusão contínua e não serve. */
  maximoIntermitente?: { valor: number; unidade: UnidadeRitmoPerfusao };
  concentracaoMaxPeriferica?: number;
  soCentral?: boolean;
  soSolucao?: (typeof SOLUCOES_PERFUSAO)[number];
}
export const BIBLIOTECA_PERFUSOES: readonly EntradaBibliotecaPerfusao[] = [
  { substancia: 'heparina', diluicao: { quantidade: 25000, unidade: 'UI', volumeMl: 250, solucao: 'Cloreto de sódio 0,9%' }, unidadeRitmo: 'UI/kg/h', maximo: { valor: 2500, unidade: 'UI/h' } },
  { substancia: 'insulina', diluicao: { quantidade: 50, unidade: 'UI', volumeMl: 50, solucao: 'Cloreto de sódio 0,9%' }, unidadeRitmo: 'UI/h', maximo: { valor: 15, unidade: 'UI/h' } },
  { substancia: 'amiodarona', diluicao: { quantidade: 900, unidade: 'mg', volumeMl: 500, solucao: 'Glicose 5%' }, unidadeRitmo: 'mg/h', maximo: { valor: 60, unidade: 'mg/h' }, concentracaoMaxPeriferica: 2, soSolucao: 'Glicose 5%' },
  { substancia: 'noradrenalina', diluicao: { quantidade: 4, unidade: 'mg', volumeMl: 250, solucao: 'Glicose 5%' }, unidadeRitmo: 'mcg/kg/min', maximo: { valor: 1, unidade: 'mcg/kg/min' }, soCentral: true },
  { substancia: 'dopamina', diluicao: { quantidade: 400, unidade: 'mg', volumeMl: 250, solucao: 'Glicose 5%' }, unidadeRitmo: 'mcg/kg/min', maximo: { valor: 20, unidade: 'mcg/kg/min' }, soCentral: true },
  { substancia: 'dobutamina', diluicao: { quantidade: 250, unidade: 'mg', volumeMl: 250, solucao: 'Glicose 5%' }, unidadeRitmo: 'mcg/kg/min', maximo: { valor: 20, unidade: 'mcg/kg/min' } },
  { substancia: 'furosemida', diluicao: { quantidade: 250, unidade: 'mg', volumeMl: 250, solucao: 'Cloreto de sódio 0,9%' }, unidadeRitmo: 'mg/h', maximo: { valor: 4, unidade: 'mg/min' }, maximoIntermitente: { valor: 4, unidade: 'mg/min' } },
  { substancia: 'morfina', diluicao: { quantidade: 50, unidade: 'mg', volumeMl: 50, solucao: 'Cloreto de sódio 0,9%' }, unidadeRitmo: 'mg/h', maximo: { valor: 10, unidade: 'mg/h' } },
  { substancia: 'midazolam', diluicao: { quantidade: 50, unidade: 'mg', volumeMl: 50, solucao: 'Cloreto de sódio 0,9%' }, unidadeRitmo: 'mg/h', maximo: { valor: 10, unidade: 'mg/h' } },
  { substancia: 'vancomicina', diluicao: { quantidade: 1000, unidade: 'mg', volumeMl: 250, solucao: 'Cloreto de sódio 0,9%' }, unidadeRitmo: 'mg/h', maximo: { valor: 10, unidade: 'mg/min' }, maximoIntermitente: { valor: 10, unidade: 'mg/min' }, concentracaoMaxPeriferica: 5 },
  { substancia: 'sulfato de magnesio', diluicao: { quantidade: 10, unidade: 'g', volumeMl: 500, solucao: 'Cloreto de sódio 0,9%' }, unidadeRitmo: 'mg/h', maximo: { valor: 2000, unidade: 'mg/h' } },
];

const semAcentos = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

export function entradaBiblioteca(nome: string): EntradaBibliotecaPerfusao | null {
  const n = semAcentos(nome);
  return BIBLIOTECA_PERFUSOES.find((e) => new RegExp(`(^|[^a-z])${e.substancia}([^a-z]|$)`).test(n)) ?? null;
}

/** Potássio (Norma DGS 014/2015, eletrólitos concentrados): limites de enfermaria. */
export const POTASSIO_MAX_MMOL_H = 10;
/** Nunca numa enfermaria, nem com justificação (exige monitorização contínua em cuidados intensivos). */
export const POTASSIO_ABSOLUTO_MMOL_H = 20;
export const POTASSIO_MAX_MMOL_L_PERIFERICO = 40;
export const POTASSIO_MAX_MMOL_L_CENTRAL = 80;
/** NICE CG174: manutenção 25–30 mL/kg/dia. */
export const MANUTENCAO_MAX_ML_KG_DIA = 30;
export const RITMO_MAX_ML_H = 999;

/** Sais de potássio concentrados: por via IV só em perfusão. Não apanha, p. ex., clavulanato de potássio. */
export function ePotassioConcentrado(nome: string): boolean {
  return /\bkcl\b|\b(cloreto|fosfato|acetato)( (mono|di)?\w*)? (de )?potass|fosfato (mono|di)potass/.test(semAcentos(nome));
}

export interface PrescricaoPerfusao extends ComposicaoPerfusao {
  nome: string;
  tipo: TipoPerfusao;
  solucao: string;
  acesso: AcessoPerfusao;
  ritmoMlH: number;
  potassioMmol?: number | null;
  /** Uma toma diluída que corre em minutos, não uma perfusão contínua. */
  intermitente?: boolean;
}
export interface AvaliacaoPerfusao { recusas: string[]; limites: string[]; avisos: string[] }

const n1 = (v: number) => (Math.round(v * 100) / 100).toString().replace('.', ',');

/** `recusas` nunca passam; `limites` só com justificação; `avisos` informam. */
export function avaliarPerfusao(p: PrescricaoPerfusao): AvaliacaoPerfusao {
  const r: AvaliacaoPerfusao = { recusas: [], limites: [], avisos: [] };
  if (p.ritmoMlH > RITMO_MAX_ML_H) r.recusas.push(`O ritmo calculado (${n1(p.ritmoMlH)} mL/h) excede o máximo de uma bomba (${RITMO_MAX_ML_H} mL/h).`);
  if (p.tipo === 'medicamento' && ePotassioConcentrado(p.nome)) r.recusas.push('Prescreva o potássio em fluidoterapia, em mmol por saco.');

  if (p.potassioMmol) {
    const porHora = (p.potassioMmol / p.volumeMl) * p.ritmoMlH;
    const porLitro = (p.potassioMmol / p.volumeMl) * 1000;
    const maxL = p.acesso === 'central' ? POTASSIO_MAX_MMOL_L_CENTRAL : POTASSIO_MAX_MMOL_L_PERIFERICO;
    if (porHora > POTASSIO_ABSOLUTO_MMOL_H + 1e-9) r.recusas.push(`Potássio a ${n1(porHora)} mmol/h — acima de ${POTASSIO_ABSOLUTO_MMOL_H} mmol/h não se administra numa enfermaria.`);
    else if (porHora > POTASSIO_MAX_MMOL_H + 1e-9) r.limites.push(`potássio a ${n1(porHora)} mmol/h (máximo ${POTASSIO_MAX_MMOL_H}; exige monitorização cardíaca)`);
    if (porLitro > maxL + 1e-9) r.limites.push(`potássio a ${n1(porLitro)} mmol/L (máximo ${maxL} por acesso ${p.acesso === 'central' ? 'central' : 'periférico'})`);
  }

  const e = p.tipo === 'medicamento' ? entradaBiblioteca(p.nome) : null;
  if (e) {
    const maximo = p.intermitente ? e.maximoIntermitente : e.maximo;
    const dose = maximo ? doseAoRitmo(p, p.ritmoMlH, maximo.unidade) : null;
    if (!maximo) r.avisos.push('Sem velocidade máxima na biblioteca para a perfusão curta — confirme o tempo com a farmácia.');
    else if (dose === null) r.limites.push(`sem ${unidadeRitmoPorKg(maximo.unidade) ? 'peso ou ' : ''}concentração não se confirma o máximo de ${maximo.valor} ${maximo.unidade}`);
    // O ritmo é arredondado à décima: 0,5 % de folga para o próprio máximo não ser recusado.
    else if (dose > maximo.valor * 1.005) r.limites.push(`${n1(dose)} ${maximo.unidade} (máximo ${n1(maximo.valor)} ${maximo.unidade})`);
    const c = concentracaoPerfusao(p);
    if (p.acesso === 'periferico' && e.soCentral) r.limites.push('este fármaco corre por acesso central');
    if (p.acesso === 'periferico' && c && e.concentracaoMaxPeriferica && c.valor > e.concentracaoMaxPeriferica) {
      r.limites.push(`${n1(c.valor)} ${c.base}/mL por acesso periférico (máximo ${e.concentracaoMaxPeriferica})`);
    }
    if (e.soSolucao && p.solucao !== e.soSolucao) r.limites.push(`dilui-se só em ${e.soSolucao}`);
  } else if (p.tipo === 'medicamento') {
    r.avisos.push('Fármaco sem limites na biblioteca de perfusões — confirme a diluição e o ritmo com a farmácia.');
  }

  if (p.tipo === 'fluidoterapia' && p.pesoKg && (p.ritmoMlH * 24) / p.pesoKg > MANUTENCAO_MAX_ML_KG_DIA) {
    r.avisos.push(`${Math.round((p.ritmoMlH * 24) / p.pesoKg)} mL/kg/dia — acima da manutenção (25–30 mL/kg/dia). Confirme que é reposição.`);
  }
  return r;
}

/** CLI-06: toma com horário, diluída, que corre num tempo definido (ex.: antibiótico em 100 mL, 30 min). */
export type InfusaoIntermitente = {
  solucao: string;
  volumeMl: number;
  duracaoMin: number;
  acesso: AcessoPerfusao;
  ritmoMlH: number;
  justificacaoLimite?: string | null;
};

/** Ritmo da bomba para o volume correr no tempo pedido (mL/h, 1 casa). */
export const ritmoIntermitenteMlH = (volumeMl: number, duracaoMin: number) => Math.round((volumeMl * 600) / duracaoMin) / 10;

/** "em 100 mL de Cloreto de sódio 0,9%, 30 min (200 mL/h)" */
export function textoInfusao(i: InfusaoIntermitente): string {
  return `em ${i.volumeMl} mL de ${i.solucao}, ${i.duracaoMin} min (${n1(i.ritmoMlH)} mL/h${i.acesso === 'central' ? ', acesso central' : ''})`;
}

/** Volume estimado desde o último registo: ritmo × tempo, sem passar do que ainda há no saco. */
export function volumeEstimadoMl(ritmoMlH: number, desde: Date, ate: Date, volumeNoSacoMl: number): number {
  const horas = Math.max(0, (ate.getTime() - desde.getTime()) / 3_600_000);
  return Math.min(volumeNoSacoMl, ritmoMlH * horas);
}

/** 12.6 → "12,6". */
export const numeroPt = (v: number): string => (Math.round(v * 1000) / 1000).toString().replace('.', ',');

/** "12,6" ou "12.6" → 12.6; vazio ou ilegível → null. */
export function lerNumero(texto: string): number | null {
  const t = texto.trim().replace(',', '.');
  return /^\d+(\.\d+)?$/.test(t) ? Number(t) : null;
}

/** O que a linha do MAR e o painel precisam de saber de uma perfusão. */
export interface ResumoPerfusao<D = string> {
  id: string;
  estado: EstadoPerfusao;
  ritmoPrescritoMlH: number;
  ritmoMinMlH: number | null;
  ritmoMaxMlH: number | null;
  ritmoAtualMlH: number | null;
  volumeMl: number;
  /** "Corre?" ainda por responder neste turno. */
  verificacaoEmFalta: boolean;
  /** O ritmo na bomba já não é o prescrito (o médico mudou-o). */
  ritmoPorAplicar: boolean;
  sacoAcabaEm: D | null;
  altoRisco: boolean;
}

/** "18:20" se for hoje, "19/12, 18:20" se não: um saco de 24 h que acaba amanhã não pode parecer que acaba hoje. */
export function horaOuDia(d: string | Date, agora: Date = new Date()): string {
  const quando = new Date(d);
  const hora = quando.toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit' });
  if (quando.toDateString() === agora.toDateString()) return hora;
  return `${quando.toLocaleDateString('pt-PT', { day: '2-digit', month: '2-digit' })}, ${hora}`;
}

/** No MAR, uma perfusão pede atenção já: por iniciar, parada, por verificar, com ritmo novo ou o saco a acabar (1 h). */
export function perfusaoParaAgora(p: ResumoPerfusao | null | undefined, agora: Date = new Date()): boolean {
  if (!p || p.estado === 'terminada') return false;
  if (p.estado !== 'a_correr') return true;
  return p.verificacaoEmFalta || p.ritmoPorAplicar || (!!p.sacoAcabaEm && new Date(p.sacoAcabaEm).getTime() - agora.getTime() <= 3_600_000);
}
