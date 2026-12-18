import type { LinhaMar } from './contratos/clinico.js';

/**
 * UX-07 — o MAR com horas: para cada prescrição, a toma que importa agora e o seu estado.
 *
 *  - "atrasada": a toma mais antiga sem registo, passada 1 h da hora prevista (vem da API);
 *  - "agora": devida a menos de 60 min (antes ou depois);
 *  - "proxima": a próxima devida, mais tarde;
 *  - "dada": todas as tomas da janela registadas;
 *  - "sem-horario": SOS, contínua, ou sem tomas na janela.
 * A ordem do MAR é: atrasadas (a mais antiga primeiro), agora, próximas por hora, o resto.
 */
export type EstadoLinhaMar =
  | { tipo: 'atrasada'; hora: Date; minutos: number }
  | { tipo: 'agora'; hora: Date; minutos: number }
  | { tipo: 'proxima'; hora: Date }
  | { tipo: 'dada'; hora: Date; administradaEm: Date }
  | { tipo: 'sem-horario' };

export const JANELA_AGORA_MIN = 60;

export function estadoLinhaMar(linha: Pick<LinhaMar, 'tomas'>, agora: Date = new Date()): EstadoLinhaMar {
  const tomas = (linha.tomas ?? []).map((t) => ({ ...t, h: new Date(t.hora) }));
  const atrasada = tomas.find((t) => t.estado === 'em_atraso');
  if (atrasada) return { tipo: 'atrasada', hora: atrasada.h, minutos: Math.round((agora.getTime() - atrasada.h.getTime()) / 60_000) };
  const devida = tomas.find((t) => t.estado === 'devida');
  if (devida) {
    const minutos = Math.round((agora.getTime() - devida.h.getTime()) / 60_000);
    return Math.abs(minutos) <= JANELA_AGORA_MIN ? { tipo: 'agora', hora: devida.h, minutos } : { tipo: 'proxima', hora: devida.h };
  }
  const dada = [...tomas].reverse().find((t) => t.estado === 'administrada' && t.h <= agora);
  if (dada?.administradaEm) return { tipo: 'dada', hora: dada.h, administradaEm: new Date(dada.administradaEm) };
  return { tipo: 'sem-horario' };
}

const PESO: Record<EstadoLinhaMar['tipo'], number> = { atrasada: 0, agora: 1, proxima: 2, dada: 3, 'sem-horario': 4 };

/** Chave de ordenação: estado e depois hora. */
export function chaveOrdemMar(e: EstadoLinhaMar): [number, number] {
  return [PESO[e.tipo], 'hora' in e ? e.hora.getTime() : Number.MAX_SAFE_INTEGER];
}

export function compararEstados(a: EstadoLinhaMar, b: EstadoLinhaMar): number {
  const [pa, ha] = chaveOrdemMar(a);
  const [pb, hb] = chaveOrdemMar(b);
  return pa - pb || ha - hb;
}

/** "Agora (±60 min)": o que está em atraso ou devido já. */
export function eParaAgora(e: EstadoLinhaMar): boolean {
  return e.tipo === 'atrasada' || e.tipo === 'agora';
}
