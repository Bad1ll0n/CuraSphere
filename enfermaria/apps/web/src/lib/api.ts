import axios from 'axios';
import { registarFalha, registarSucesso } from './estado-ligacao';

const API_BASE = `${process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3333'}/v1`;

// FE-05 (revisão da equipa, 14/12): sem tempo máximo, numa Wi-Fi que aceita a ligação e não
// responde, "A registar…" ficava a girar minutos e o registo nunca entrava na fila. Agora uma
// escrita desiste aos 15 s (leituras aos 8 s; envios de ficheiros aos 2 min) e, sem resposta,
// `enviarRegisto` trata-a como transitória: o registo fica guardado para enviar.
export const TEMPO_MAXIMO_ESCRITA_MS = 15_000;
export const TEMPO_MAXIMO_LEITURA_MS = 8_000;
const TEMPO_MAXIMO_FICHEIRO_MS = 120_000;

const api = axios.create({
  baseURL: API_BASE,
  withCredentials: true,
  timeout: TEMPO_MAXIMO_ESCRITA_MS,
});

api.interceptors.request.use((config) => {
  if (typeof FormData !== 'undefined' && config.data instanceof FormData) config.timeout = TEMPO_MAXIMO_FICHEIRO_MS;
  else if ((config.method ?? 'get') === 'get' && config.timeout === TEMPO_MAXIMO_ESCRITA_MS) config.timeout = TEMPO_MAXIMO_LEITURA_MS;
  return config;
});

let csrfToken: string | null = null;

export async function initCsrf(): Promise<void> {
  if (csrfToken) return;
  try {
    const r = await axios.get(`${API_BASE}/csrf-token`, { withCredentials: true });
    csrfToken = r.data.token as string;
  } catch { /* non-critical — server may not require CSRF in dev */ }
}

const STATEFUL_METHODS = new Set(['post', 'put', 'patch', 'delete']);

// O token CSRF era obtido só pelo layout do dashboard: numa página fora dele aberta por link ou
// recarregada (teleconsulta, impressão, quiosque…), as escritas saíam sem token e davam 403 — o
// "Terminar" da teleconsulta falhava em silêncio e a chamada ficava aberta (encontrado pelo E2E,
// QA-23). Agora o primeiro pedido com escrita obtém-no, em qualquer página.
api.interceptors.request.use(async (config) => {
  if (STATEFUL_METHODS.has(config.method ?? '')) {
    if (!csrfToken) await initCsrf();
    if (csrfToken) config.headers['X-CSRF-Token'] = csrfToken;
  }
  return config;
});

// UX-10 / ARQ-28: o break-glass deixou de ser um `window.prompt` aqui dentro (falhava em browsers
// embutidos e abria um diálogo por cada pedido da ficha). O 403 BREAK_GLASS_REQUIRED segue para o
// ecrã, que mostra "Não está atribuído a este doente" com "Pedir atribuição" e "Acesso de
// emergência" (components/sem-acesso-doente.tsx); concedido o acesso, a ficha volta a carregar.

/**
 * FE-02: com registos clínicos por enviar, ir para o /login recarregava a página e a fila (em
 * memória) perdia-se sem aviso. O layout pode trocar este comportamento (p. ex. pedir login sem
 * sair da página).
 */
let aoExpirarSessao: () => void = () => { window.location.href = '/login'; };
export function definirAoExpirarSessao(fn: () => void): void { aoExpirarSessao = fn; }

/**
 * UX-06: avisa quem precisa de saber que uma escrita chegou ao servidor (sinais vitais, alergias,
 * medicação, a fila a esvaziar...) — a faixa de identificação e o NEWS2 do cabeçalho relêem-se em
 * vez de ficarem com o valor anterior. Devolve a função que cancela a subscrição.
 */
const ouvintesEscrita = new Set<(url: string) => void>();
export function aoEscrever(fn: (url: string) => void): () => void {
  ouvintesEscrita.add(fn);
  return () => { ouvintesEscrita.delete(fn); };
}
function avisarEscrita(config: { method?: string; url?: string } | undefined): void {
  const metodo = (config?.method ?? 'get').toLowerCase();
  if (metodo === 'get' || metodo === 'head' || metodo === 'options') return;
  for (const fn of ouvintesEscrita) {
    try { fn(config?.url ?? ''); } catch { /* um ouvinte com erro não estraga a resposta */ }
  }
}

let refreshingToken = false;
let refreshSubscribers: (() => void)[] = [];

function onRefreshed() {
  refreshSubscribers.forEach(cb => cb());
  refreshSubscribers = [];
}

api.interceptors.response.use(
  (res) => { registarSucesso(); avisarEscrita(res.config); return res; },
  async (err) => {
    // Servidor em baixo? (sem rede, 5xx) — a barra de aviso global decide com o /health.
    if (!axios.isCancel(err)) registarFalha(err);
    const original = err.config;
    if (
      err.response?.status !== 401 ||
      typeof window === 'undefined' ||
      original._retry ||
      original.url?.includes('/auth/refresh') ||
      original.url?.includes('/auth/login') ||
      // Ainda não há sessão para renovar: aqui, 401 é código MFA ou passkey recusados. Renovar falhava
      // e recarregava o /login, e quem errava o código voltava ao início sem ver o erro.
      original.url?.includes('/auth/mfa/verificar') ||
      original.url?.includes('/auth/webauthn/auth/') ||
      // UX-21: no desbloqueio do posto, 401 é password errada — renovar e repetir contava a
      // mesma tentativa duas vezes no bloqueio por falhas.
      original.url?.includes('/auth/desbloquear')
    ) {
      return Promise.reject(err);
    }

    if (refreshingToken) {
      return new Promise((resolve, reject) => {
        refreshSubscribers.push(() => resolve(api(original)));
        setTimeout(() => reject(err), 10000);
      });
    }

    original._retry = true;
    refreshingToken = true;

    try {
      // FE-01: pela instância `api`, para levar o X-CSRF-Token. Com o `axios.post` direto de antes
      // a API respondia 403 (CSRF) e o enfermeiro ia parar ao /login ao fim de 15 min de trabalho.
      await api.post('/auth/refresh', {});
      onRefreshed();
      return api(original);
    } catch {
      refreshSubscribers = [];
      // O /auth/me sem sessão é só "não há sessão" (o ecrã de login trata disso). Nos outros
      // pedidos, quem decide é quem está a ouvir (por omissão, ir para o /login).
      if (!original.url?.includes('/auth/me')) aoExpirarSessao();
      return Promise.reject(err);
    } finally {
      refreshingToken = false;
    }
  },
);

export default api;
