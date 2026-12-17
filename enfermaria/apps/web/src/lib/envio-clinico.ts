import { useRef } from 'react';
import api from './api';

/**
 * Revisão PM 06/12, ponto 4 — registos clínicos seguros quando a API falha.
 *
 * Antes, registar uma administração com a API em baixo dava só um erro: o enfermeiro voltava a
 * carregar mais tarde (ou esquecia-se) e, quando a resposta se perdia depois de o servidor já ter
 * gravado, o segundo clique gravava a dose duas vezes.
 *
 * Aqui cada registo leva uma `Idempotency-Key`, gerada uma vez por ato e igual em todas as
 * tentativas — o servidor (IdempotencyInterceptor) devolve a resposta guardada a um reenvio em vez
 * de gravar de novo. Se o envio falha por causa do servidor ou da rede (sem resposta, 5xx, 408,
 * 429), o registo fica numa fila e é reenviado sozinho; um erro de validação (4xx) volta para o
 * ecrã como antes, porque precisa de uma decisão de quem está a registar.
 *
 * A fila vive só em memória, de propósito: são dados clínicos e este browser pode ser partilhado.
 * Fechar ou recarregar a página com registos por enviar pede confirmação (`beforeunload`).
 */

export interface RegistoPendente {
  chave: string;
  url: string;
  corpo: unknown;
  /** O que o utilizador vê na lista ("Paracetamol 1 g — Maria S."). */
  descricao: string;
  criadoEm: number;
  tentativas: number;
  /**
   * FE-02: quem registou. Só se reenvia com a sessão desse utilizador — sem isto, depois de um
   * logout no mesmo posto, as administrações em fila saíam em nome do enfermeiro seguinte.
   */
  dono: string | null;
}

export interface RegistoFalhado {
  chave: string;
  descricao: string;
  motivo: string;
}

export interface EstadoFila {
  pendentes: RegistoPendente[];
  falhados: RegistoFalhado[];
  aEnviar: boolean;
}

export type ResultadoEnvio<T> = { estado: 'enviado'; dados: T } | { estado: 'em-fila' };

/** Entre reenvios automáticos. Também se tenta logo que o browser volta a ter rede. */
export const INTERVALO_REENVIO_MS = 15_000;

/** Uma chave por ato. Gera-se ao confirmar, e as novas tentativas desse ato reutilizam-na. */
export function novaChaveIdempotencia(): string {
  const c = globalThis.crypto;
  if (c?.randomUUID) return c.randomUUID();
  const b = new Uint8Array(16);
  c.getRandomValues(b);
  return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
}

/**
 * Falha do servidor ou da rede: o mesmo pedido, mais tarde, pode passar.
 * - sem resposta: rede, API em baixo, tempo esgotado;
 * - 5xx: a API ou o proxy falharam (502/503/504 com a API a reiniciar);
 * - 408 e 429: o servidor pede para tentar depois;
 * - 409 da própria idempotência: o envio anterior com esta chave ainda está a correr.
 * 401 não entra: o interceptor do axios já renova a sessão e, se não conseguir, vai para o login.
 */
export function eFalhaTransitoria(e: unknown): boolean {
  const err = e as { response?: { status?: number; data?: { message?: unknown } }; code?: string };
  if (!err?.response) return true;
  const s = err.response.status ?? 0;
  if (s >= 500 || s === 408 || s === 429) return true;
  const msg = err.response.data?.message;
  return s === 409 && typeof msg === 'string' && msg.includes('Idempotency-Key');
}

function motivoDoErro(e: unknown): string {
  const msg = (e as { response?: { data?: { message?: unknown } } })?.response?.data?.message;
  if (Array.isArray(msg)) return msg.join(' · ');
  return typeof msg === 'string' && msg ? msg : String((e as Error)?.message ?? e);
}

// ── Estado (fora do React: sobrevive à navegação entre páginas do dashboard) ──────────────────

let estado: EstadoFila = { pendentes: [], falhados: [], aEnviar: false };
const ouvintes = new Set<() => void>();
let temporizador: ReturnType<typeof setInterval> | null = null;

let donoAtual: string | null = null;

/** O utilizador com sessão neste separador (o auth-context chama a cada login/logout). */
export function definirDonoFila(utilizadorId: string | null): void {
  donoAtual = utilizadorId;
  ouvintes.forEach((fn) => { try { fn(); } catch { /* um ouvinte não pára os outros */ } });
  agendar();
  if (utilizadorId && doDono().length) void reenviarPendentes();
}

function doDono(): RegistoPendente[] {
  return donoAtual ? estado.pendentes.filter((p) => p.dono === donoAtual) : [];
}

/** Registos por enviar deste utilizador (para avisar antes de sair). */
export function pendentesDe(utilizadorId: string | null | undefined): number {
  return utilizadorId ? estado.pendentes.filter((p) => p.dono === utilizadorId).length : 0;
}

function mudar(novo: Partial<EstadoFila>) {
  estado = { ...estado, ...novo };
  ouvintes.forEach((fn) => { try { fn(); } catch { /* um ouvinte não pára os outros */ } });
  agendar();
}

/**
 * A fila vista por quem tem sessão: os registos de outro utilizador não se mostram nem enviam.
 *
 * É o `getSnapshot` do `useSyncExternalStore` (FilaRegistos, no layout do dashboard): tem de
 * devolver o MESMO objeto enquanto nada muda. Devolver um objeto novo a cada chamada fazia o React
 * re-renderizar sem fim (erro #185, "Maximum update depth exceeded") e o dashboard inteiro caía em
 * "Algo correu mal" logo após o login.
 */
let vista: { base: EstadoFila; dono: string | null; fila: EstadoFila } | null = null;
export function lerFila(): EstadoFila {
  if (!vista || vista.base !== estado || vista.dono !== donoAtual) {
    vista = { base: estado, dono: donoAtual, fila: { ...estado, pendentes: doDono() } };
  }
  return vista.fila;
}

export function ouvirFila(fn: () => void): () => void {
  ouvintes.add(fn);
  return () => { ouvintes.delete(fn); };
}

function aoVoltarRede() { void reenviarPendentes(); }

function agendar() {
  if (typeof window === 'undefined') return;
  const ha = doDono().length > 0;
  if (ha && !temporizador) {
    temporizador = setInterval(() => void reenviarPendentes(), INTERVALO_REENVIO_MS);
    window.addEventListener('online', aoVoltarRede);
  } else if (!ha && temporizador) {
    clearInterval(temporizador);
    temporizador = null;
    window.removeEventListener('online', aoVoltarRede);
  }
}

function cabecalhos(chave: string) {
  return { headers: { 'Idempotency-Key': chave } };
}

/**
 * Envia um registo clínico. Se o servidor ou a rede falharem, fica em fila e devolve `em-fila`;
 * qualquer outro erro é lançado para o ecrã tratar (validação, 5 certos, justificação SOS…).
 */
export async function enviarRegisto<T = unknown>(
  url: string,
  corpo: unknown,
  opcoes: { chave: string; descricao: string },
): Promise<ResultadoEnvio<T>> {
  try {
    const { data } = await api.post<T>(url, corpo, cabecalhos(opcoes.chave));
    return { estado: 'enviado', dados: data };
  } catch (e) {
    if (!eFalhaTransitoria(e)) throw e;
    if (!estado.pendentes.some((p) => p.chave === opcoes.chave)) {
      mudar({
        pendentes: [
          ...estado.pendentes,
          { chave: opcoes.chave, url, corpo, descricao: opcoes.descricao, criadoEm: Date.now(), tentativas: 1, dono: donoAtual },
        ],
      });
    }
    return { estado: 'em-fila' };
  }
}

/**
 * A chave do ato que está a ser registado num ecrã. `de(id)` devolve sempre a mesma chave para o
 * mesmo item até `esquecer()` — assim o clique repetido, ou o reenvio com a justificação SOS, é o
 * mesmo ato para o servidor; depois de registado (ou posto em fila), o próximo é um ato novo.
 */
export function useChaveAto() {
  const atual = useRef<{ id: string; chave: string } | null>(null);
  return {
    de(id: string): string {
      if (atual.current?.id !== id) atual.current = { id, chave: novaChaveIdempotencia() };
      return atual.current.chave;
    },
    esquecer(): void { atual.current = null; },
  };
}

let emCurso: Promise<void> | null = null;

/** Tenta enviar tudo o que está em fila, pela ordem em que foi registado. */
export function reenviarPendentes(): Promise<void> {
  if (emCurso) return emCurso;
  const corrida = (async () => {
    mudar({ aEnviar: true });
    try {
      for (const p of doDono()) {
        // O dono pode ter saído a meio (logout): o resto fica para quando voltar.
        if (p.dono !== donoAtual) break;
        try {
          await api.post(p.url, p.corpo, cabecalhos(p.chave));
          mudar({ pendentes: estado.pendentes.filter((x) => x.chave !== p.chave) });
        } catch (e) {
          if (eFalhaTransitoria(e)) {
            mudar({ pendentes: estado.pendentes.map((x) => (x.chave === p.chave ? { ...x, tentativas: x.tentativas + 1 } : x)) });
            // O servidor continua em baixo: não vale a pena martelar os seguintes agora.
            if (!(e as { response?: unknown })?.response) break;
            continue;
          }
          // Recusado (p. ex. a prescrição foi suspensa entretanto, ou passou a janela do registo
          // diferido): sai da fila e fica à vista até alguém o ver — nunca desaparece em silêncio.
          mudar({
            pendentes: estado.pendentes.filter((x) => x.chave !== p.chave),
            falhados: [...estado.falhados, { chave: p.chave, descricao: p.descricao, motivo: motivoDoErro(e) }],
          });
        }
      }
    } finally {
      mudar({ aEnviar: false });
    }
  })();
  // Sem nada para enviar, a corrida acaba de forma síncrona: limpar `emCurso` dentro dela (como
  // antes) corria ANTES de a atribuição acontecer, e `emCurso` ficava preso a uma promessa já
  // resolvida — nenhum reenvio seguinte enviava fosse o que fosse. Limpa-se depois de atribuir.
  emCurso = corrida.finally(() => { emCurso = null; });
  return emCurso;
}

export function dispensarFalhado(chave: string): void {
  mudar({ falhados: estado.falhados.filter((f) => f.chave !== chave) });
}

/** Só para testes. */
export function _reporFila(): void {
  if (temporizador) clearInterval(temporizador);
  temporizador = null;
  if (typeof window !== 'undefined') window.removeEventListener('online', aoVoltarRede);
  estado = { pendentes: [], falhados: [], aEnviar: false };
  donoAtual = null;
  emCurso = null;
}
