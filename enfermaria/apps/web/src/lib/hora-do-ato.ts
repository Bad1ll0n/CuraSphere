/**
 * UX-09 — "hora do ato": o que se fez antes de registar fica com a hora em que foi feito, não com
 * a hora do clique. Com interrupções, o registo faz-se muitas vezes 15–60 min depois; a hora
 * errada desloca o NEWS2, o intervalo entre doses e a próxima toma de um SOS.
 *
 * O ecrã aceita até 4 h para trás (a API aceita até 12 h, para a fila offline). Acima de 1 h
 * pede-se o motivo, que fica no registo.
 */
export const MAX_ATRASO_ATO_MIN = 4 * 60;
export const ATRASO_COM_MOTIVO_MIN = 60;
const TOLERANCIA_FUTURO_MIN = 5;

/** `null` = agora (no momento de gravar). */
export interface HoraDoAto { em: Date | null; motivo: string }
export const HORA_DO_ATO_AGORA: HoraDoAto = { em: null, motivo: '' };

export type EstadoHoraDoAto = 'ok' | 'futuro' | 'antiga' | 'precisa-motivo';

export function minutosAtras(h: HoraDoAto, agora: Date = new Date()): number {
  return h.em ? Math.round((agora.getTime() - h.em.getTime()) / 60_000) : 0;
}

export function estadoHoraDoAto(h: HoraDoAto, agora: Date = new Date()): EstadoHoraDoAto {
  if (!h.em || Number.isNaN(h.em.getTime())) return h.em ? 'antiga' : 'ok';
  const min = minutosAtras(h, agora);
  if (min < -TOLERANCIA_FUTURO_MIN) return 'futuro';
  if (min > MAX_ATRASO_ATO_MIN) return 'antiga';
  if (min > ATRASO_COM_MOTIVO_MIN && h.motivo.trim().length < 3) return 'precisa-motivo';
  return 'ok';
}

/** Instante a enviar à API (ISO). Com "agora", é o momento de gravar. */
export function instanteDoAto(h: HoraDoAto, agora: Date = new Date()): string {
  return (h.em ?? agora).toISOString();
}

/** Texto a juntar às observações/notas quando o ato é de há mais de 1 h. */
export function notaHoraDoAto(h: HoraDoAto, agora: Date = new Date()): string | null {
  if (!h.em || minutosAtras(h, agora) <= ATRASO_COM_MOTIVO_MIN || !h.motivo.trim()) return null;
  const hora = h.em.toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit' });
  return `Registo diferido (ato às ${hora}): ${h.motivo.trim()}`;
}

/** Junta a nota da hora do ato a um texto livre já existente. */
export function juntarNota(texto: string | undefined, h: HoraDoAto, agora: Date = new Date()): string | undefined {
  const nota = notaHoraDoAto(h, agora);
  const base = texto?.trim();
  if (!nota) return base || undefined;
  return base ? `${nota}. ${base}` : nota;
}

/** Valor para um <input type="datetime-local"> na hora local. */
export function paraInputLocal(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}
