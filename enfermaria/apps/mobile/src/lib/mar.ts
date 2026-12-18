import {
  estadoLinhaMar, perfusaoParaAgora, textoCondicao, textoInfusao, textoInsulina,
  type CondicaoDose, type EstadoLinhaMar, type InfusaoIntermitente, type InsulinaPrescrita, type LinhaMar,
} from '@org/shared';

/**
 * Administrada hoje = há um registo de hoje que não é uma não-administração (recusa,
 * contraindicação…). Calculado a partir dos registos que a api devolve (contrato LinhaMar).
 */
export function administradaHoje(m: Pick<LinhaMar, 'registos'>, agora = new Date()): boolean {
  const hoje = agora.toDateString();
  return m.registos.some((r) => !r.naoAdministrada && new Date(r.administradoEm).toDateString() === hoje);
}

export const eSOS = (frequencia: string): boolean => /^(sos|em\s+sos|se\s+necess|s\.o\.s)/i.test(frequencia.trim());

/**
 * O que falta fazer nesta linha. Antes contava "dada hoje": um 12/12 h saía dos pendentes logo
 * depois da primeira toma, e a da noite não aparecia. Agora vale cada toma planeada (as mesmas da
 * web). Uma perfusão fica pendente enquanto houver algo a fazer nela; um SOS nunca está em falta.
 */
export function situacaoMar(m: LinhaMar, agora = new Date()): { estado: EstadoLinhaMar; pendente: boolean } {
  const estado = estadoLinhaMar(m, agora);
  if (m.perfusao) return { estado, pendente: perfusaoParaAgora(m.perfusao, agora) };
  // Sem tomas na janela (4 h para trás, 8 h para a frente), o que não foi dado hoje continua à vista.
  if (estado.tipo === 'sem-horario') return { estado, pendente: !eSOS(m.frequencia) && !administradaHoje(m, agora) };
  return { estado, pendente: estado.tipo !== 'dada' };
}

export type CampoJustificacao = 'justificacaoNaoValidada' | 'justificacaoSOS' | 'justificacaoCondicao';

/**
 * O servidor recusou a toma (409) mas aceita-a com uma justificação: prescrição por validar
 * (QA-15), SOS fora dos limites (QA-08) ou condição da dose por cumprir (CLI-06). Devolve o campo
 * a preencher e o motivo, sem a parte da mensagem que fala do nome do campo.
 */
export function justificacaoPedida(e: unknown): { campo: CampoJustificacao; motivo: string } | null {
  const r = (e as { response?: { status?: number; data?: { message?: unknown } } })?.response;
  const msg = typeof r?.data?.message === 'string' ? r.data.message : '';
  const campo = r?.status === 409 ? /justificacao(NaoValidada|SOS|Condicao)/.exec(msg)?.[0] : undefined;
  if (!campo) return null;
  return { campo: campo as CampoJustificacao, motivo: msg.replace(/^[A-Z_]+: /, '').split(/\. (?=Para |Registe )/)[0] };
}

/** O regime da insulina, a diluição e as condições da dose, uma por linha. */
export function detalheDose(m: { insulina?: InsulinaPrescrita | null; infusao?: InfusaoIntermitente | null; condicoes?: CondicaoDose[] | null; avaliacaoCondicoes?: LinhaMar['avaliacaoCondicoes'] }): string[] {
  return [...(m.insulina ? [textoInsulina(m.insulina)] : []), ...(m.infusao ? [textoInfusao(m.infusao)] : []), ...(m.avaliacaoCondicoes?.condicoes ?? m.condicoes ?? []).map(textoCondicao)];
}
