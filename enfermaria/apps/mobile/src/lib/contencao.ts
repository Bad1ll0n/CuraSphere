import { PONTOS_VIGILANCIA_CONTENCAO, estadoHoraDoAto, instanteDoAto, juntarNota, type HoraDoAto, type TipoContencao } from '@org/shared';

export type Ponto = (typeof PONTOS_VIGILANCIA_CONTENCAO)[number];
export type Pontos = Partial<Record<Ponto, boolean>>;
type RespostaPontos = Record<`${Ponto}Ok`, boolean>;

export interface Vigilancia extends RespostaPontos {
  id: string;
  registadaEm: string;
  observacoes: string | null;
  registadaPor: { nome: string } | null;
}

/** GET /contencoes/doente/:id */
export interface Contencao {
  id: string;
  tipo: TipoContencao;
  dispositivo: string;
  motivo: string;
  iniciadaEm: string;
  validaAte: string;
  familiaInformada: boolean;
  terminadaEm: string | null;
  prescritaPor: { nome: string } | null;
  /** Mais recentes primeiro. */
  vigilancias: Vigilancia[];
  estado: 'ativa' | 'expirada' | 'terminada';
  proximaVigilancia: string | null;
  vigilanciaEmAtraso: boolean;
}

export const pontosAlterados = (v: RespostaPontos): Ponto[] => PONTOS_VIGILANCIA_CONTENCAO.filter((p) => !v[`${p}Ok`]);

/** Um ponto por assinalar conta como alterado: sem o que se viu e fez, não se grava. */
export function vigilanciaPronta(pontos: Pontos, texto: string, hora: HoraDoAto): boolean {
  return estadoHoraDoAto(hora) === 'ok' && (PONTOS_VIGILANCIA_CONTENCAO.every((p) => pontos[p]) || texto.trim().length >= 3);
}

export function corpoVigilancia(pontos: Pontos, texto: string, hora: HoraDoAto, agora: Date = new Date()) {
  const observacoes = juntarNota(texto, hora, agora);
  return {
    ...(Object.fromEntries(PONTOS_VIGILANCIA_CONTENCAO.map((p) => [`${p}Ok`, pontos[p] === true])) as RespostaPontos),
    ocorridoEm: instanteDoAto(hora, agora),
    ...(observacoes ? { observacoes } : {}),
  };
}
