import { useSyncExternalStore } from 'react';

/**
 * Estado da ligação ao servidor (API + base de dados), partilhado por toda a app.
 *
 * Com a API ou a base de dados em baixo, a web ficava em "A carregar..." para sempre, ou mostrava
 * dados antigos como se fossem actuais — e o enfermeiro não sabia que o que registava não ficava
 * gravado. Aqui decide-se, com o `/health` da API, se o servidor está mesmo indisponível (e não
 * só um pedido que falhou), para a interface o dizer e mandar seguir o procedimento de contingência.
 */
export interface LigacaoServidor {
  emBaixo: boolean;
  /** Quando se detectou a falha (ms) — os dados no ecrã são, no máximo, desta hora. */
  desde: number | null;
}

const API_BASE = `${process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3333'}/v1`;
const INTERVALO_VERIFICACAO_MS = 15_000;
const TEMPO_LIMITE_MS = 5_000;

const OK: LigacaoServidor = { emBaixo: false, desde: null };
let estado: LigacaoServidor = OK;
const ouvintes = new Set<() => void>();
let verificacao: Promise<boolean> | null = null;
let temporizador: ReturnType<typeof setInterval> | null = null;

function definir(novo: LigacaoServidor) {
  if (novo.emBaixo === estado.emBaixo) return;
  estado = novo;
  if (novo.emBaixo && !temporizador && typeof window !== 'undefined') {
    temporizador = setInterval(() => { void verificarServidor(); }, INTERVALO_VERIFICACAO_MS);
  }
  if (!novo.emBaixo && temporizador) { clearInterval(temporizador); temporizador = null; }
  ouvintes.forEach((o) => o());
}

export function lerLigacao(): LigacaoServidor { return estado; }

export function subscreverLigacao(ouvinte: () => void): () => void {
  ouvintes.add(ouvinte);
  return () => { ouvintes.delete(ouvinte); };
}

/** Um pedido à API teve resposta válida: o servidor está a responder. */
export function registarSucesso(): void {
  if (estado.emBaixo) definir(OK);
}

/**
 * Pergunta ao `/health` se o servidor está pronto. Devolve `true` se estiver. Várias chamadas ao
 * mesmo tempo partilham o mesmo pedido.
 */
export function verificarServidor(): Promise<boolean> {
  if (verificacao) return verificacao;
  verificacao = (async () => {
    try {
      const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const t = ctl ? setTimeout(() => ctl.abort(), TEMPO_LIMITE_MS) : null;
      const r = await fetch(`${API_BASE}/health`, { cache: 'no-store', signal: ctl?.signal });
      if (t) clearTimeout(t);
      if (r.ok) { definir(OK); return true; }
    } catch { /* sem rede ou servidor parado */ }
    if (!estado.emBaixo) definir({ emBaixo: true, desde: Date.now() });
    return false;
  })().finally(() => { verificacao = null; });
  return verificacao;
}

/**
 * Um pedido à API falhou. Sem resposta (rede) ou 502/503/504 é falha do servidor; um 500 pode ser
 * só deste pedido, por isso confirma-se no `/health` antes de dar o servidor como em baixo.
 * Erros 4xx são respostas normais — o servidor está a funcionar.
 */
export function registarFalha(erro: { response?: { status?: number } } | undefined): void {
  const status = erro?.response?.status;
  if (status !== undefined && status < 500) { registarSucesso(); return; }
  void verificarServidor();
}

/** Estado da ligação ao servidor, actualizado em tempo real. */
export function useLigacaoServidor(): LigacaoServidor {
  return useSyncExternalStore(subscreverLigacao, lerLigacao, () => OK);
}

/** Só para testes. */
export function _reporLigacao(): void {
  if (temporizador) { clearInterval(temporizador); temporizador = null; }
  estado = OK;
  verificacao = null;
}
