import { enviarAto, falhaDoServidor, novoId } from './mutation-queue';
import { justificacaoPedida, type CampoJustificacao } from './mar';

/**
 * Um registo clínico do princípio ao fim: envia, e quando o servidor pede mais alguma coisa
 * (segundo profissional, justificação) pergunta e volta a enviar o MESMO ato, com a mesma chave.
 *
 * A dupla verificação (alto risco) leva o código do autenticador de um colega: serve uma vez e
 * expira em segundos. Por isso estes atos nunca entram na fila — antes ficavam "guardados" sem
 * rede, sem código, e eram recusados na sincronização, horas depois da administração.
 */
export interface AtoClinico {
  url: string;
  corpo: object;
  /** Medicamento, para o pedido de dupla verificação. */
  nome?: string;
  altoRisco?: boolean;
  /** Não é alto risco, mas não faz sentido em diferido (renovar uma contenção). */
  exigeRede?: boolean;
}

/** O que dizer a quem pede o código: já foi usado, o servidor não respondeu, ou a recusa dele. */
export type AvisoCodigo = { tipo: 'codigo-usado' } | { tipo: 'sem-resposta' } | { tipo: 'recusado'; texto: string };
export interface CodigoColega { segundoVerificadorNumero: string; segundoVerificadorTotp: string }

export interface Perguntas {
  online: () => boolean;
  pedirCodigo: (p: { nome: string; aviso?: AvisoCodigo }) => Promise<CodigoColega | null>;
  pedirJustificacao: (p: { campo: CampoJustificacao; motivo: string }) => Promise<string | null>;
}

export type ResultadoRegisto =
  | { estado: 'enviado'; dados: unknown }
  | { estado: 'em-fila' }
  /** `incerto`: houve um envio sem resposta — pode ter ficado gravado. */
  | { estado: 'cancelado' | 'sem-ligacao'; incerto: boolean }
  | { estado: 'erro'; erro: unknown; incerto: boolean };

const mensagem = (e: unknown) => {
  const m = (e as { response?: { data?: { message?: unknown } } })?.response?.data?.message;
  return typeof m === 'string' ? m : '';
};
const estadoHttp = (e: unknown) => (e as { response?: { status?: number } })?.response?.status;

/** O servidor pede o segundo profissional, ou recusou o que foi indicado (código errado, a própria pessoa…). */
export function recusaDaDupla(e: unknown, levavaCodigo: boolean): { aviso?: AvisoCodigo } | null {
  const msg = mensagem(e);
  if (estadoHttp(e) === 409 && msg.startsWith('DUPLA_VERIFICACAO')) return {};
  if (levavaCodigo && [400, 403].includes(estadoHttp(e) ?? 0) && /segundo verificador|dupla verificação|TOTP|MFA/i.test(msg)) {
    return { aviso: { tipo: 'recusado', texto: msg } };
  }
  return null;
}

export async function registarAto(ato: AtoClinico, p: Perguntas): Promise<ResultadoRegisto> {
  const id = novoId();
  let corpo: Record<string, unknown> = { ...ato.corpo };
  let altoRisco = ato.altoRisco === true;
  let aviso: AvisoCodigo | undefined;
  let incerto = false;

  for (;;) {
    if ((altoRisco || ato.exigeRede) && !p.online()) return { estado: 'sem-ligacao', incerto };
    if (altoRisco) {
      const codigo = await p.pedirCodigo({ nome: ato.nome ?? '', aviso });
      if (!codigo) return { estado: 'cancelado', incerto };
      corpo = { ...corpo, ...codigo };
    }
    try {
      return await enviarAto({ method: 'POST', url: ato.url, body: corpo }, p.online(), { id, semFila: altoRisco || ato.exigeRede });
    } catch (e) {
      const pedida = justificacaoPedida(e);
      if (pedida && !corpo[pedida.campo]) {
        const texto = await p.pedirJustificacao(pedida);
        if (!texto) return { estado: 'cancelado', incerto };
        corpo = { ...corpo, [pedida.campo]: texto };
        aviso = { tipo: 'codigo-usado' }; // só se lê em alto risco: o código anterior já foi gasto
        continue;
      }
      const dupla = recusaDaDupla(e, altoRisco);
      if (dupla) {
        altoRisco = true;
        aviso = dupla.aviso;
        continue;
      }
      if (falhaDoServidor(e)) {
        incerto = true;
        if (altoRisco) { aviso = { tipo: 'sem-resposta' }; continue; }
      }
      return { estado: 'erro', erro: e, incerto };
    }
  }
}
