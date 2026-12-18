import { textoCondicao, textoInfusao, type CondicaoDose, type InfusaoIntermitente, type LinhaMar } from '@org/shared';

/**
 * Administrada hoje = há um registo de hoje que não é uma não-administração (recusa,
 * contraindicação…). Calculado a partir dos registos que a api devolve (contrato LinhaMar).
 */
export function administradaHoje(m: Pick<LinhaMar, 'registos'>, agora = new Date()): boolean {
  const hoje = agora.toDateString();
  return m.registos.some((r) => !r.naoAdministrada && new Date(r.administradoEm).toDateString() === hoje);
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

/** CLI-06: a diluição e as condições da dose, uma por linha. */
export function detalheDose(m: { infusao?: InfusaoIntermitente | null; condicoes?: CondicaoDose[] | null; avaliacaoCondicoes?: LinhaMar['avaliacaoCondicoes'] }): string[] {
  return [...(m.infusao ? [textoInfusao(m.infusao)] : []), ...(m.avaliacaoCondicoes?.condicoes ?? m.condicoes ?? []).map(textoCondicao)];
}
