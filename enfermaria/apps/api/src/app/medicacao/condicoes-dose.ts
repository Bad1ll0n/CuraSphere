import { BadRequestException, ConflictException } from '@nestjs/common';
import {
  avaliarCondicoes, motivoCondicoesInvalidas, PARAMETROS_CONDICAO,
  type CondicaoDose, type MedidasDose, type ParametroCondicao,
} from '@org/shared';
import type { Prisma } from '../../generated/prisma';

/** Uma medição feita logo a seguir à hora indicada (ou num posto com o relógio adiantado) ainda conta. */
const TOLERANCIA_MS = 5 * 60_000;
const JANELA_MS = Math.max(...Object.values(PARAMETROS_CONDICAO).map((p) => p.validadeMin)) * 60_000;
type Leitor = Pick<Prisma.TransactionClient, 'sinalVital' | 'glicemiaCapilar'>;

export function exigirCondicoesValidas(condicoes: CondicaoDose[]): CondicaoDose[] {
  const motivo = motivoCondicoesInvalidas(condicoes);
  if (motivo) throw new BadRequestException(motivo);
  return condicoes.map(({ tipo, parametro, operador, valor }) => ({ tipo, parametro, operador, valor }));
}

/** As condições guardadas na prescrição; `null` se não é uma dose condicional. */
export function lerCondicoes(json: unknown): CondicaoDose[] | null {
  return Array.isArray(json) && json.length ? (json as CondicaoDose[]) : null;
}

/** A última medição de cada parâmetro, por doente, à volta do momento da toma. */
export async function ultimasMedidas(bd: Leitor, doenteIds: string[], momento: Date): Promise<Map<string, MedidasDose<Date>>> {
  const medidas = new Map<string, MedidasDose<Date>>();
  if (!doenteIds.length) return medidas;
  const janela = { gte: new Date(momento.getTime() - JANELA_MS), lte: new Date(momento.getTime() + TOLERANCIA_MS) };
  const [vitais, glicemias] = await Promise.all([
    bd.sinalVital.findMany({
      where: { doenteId: { in: doenteIds }, data: janela },
      orderBy: { data: 'desc' },
      select: {
        doenteId: true, data: true, temperatura: true, dor: true, pressaoSistolica: true, pulso: true,
        frequenciaRespiratoria: true, saturacaoO2: true,
      },
    }),
    bd.glicemiaCapilar.findMany({
      where: { doenteId: { in: doenteIds }, medidoEm: janela }, orderBy: { medidoEm: 'desc' }, select: { doenteId: true, medidoEm: true, valor: true },
    }),
  ]);
  const juntar = (doenteId: string, parametro: ParametroCondicao, valor: number | null, em: Date) => {
    const m = medidas.get(doenteId) ?? {};
    if (valor !== null && !m[parametro]) m[parametro] = { valor, em }; // vêm da mais recente para a mais antiga
    medidas.set(doenteId, m);
  };
  for (const { doenteId, data, ...valores } of vitais) {
    for (const [parametro, valor] of Object.entries(valores)) juntar(doenteId, parametro as ParametroCondicao, valor, data);
  }
  for (const g of glicemias) juntar(g.doenteId, 'glicemia', g.valor, g.medidoEm);
  return medidas;
}

/**
 * CLI-06 — no ato: a condição compara-se com o que está registado, não com o que o cliente diz. Se
 * não se cumpre, ou falta a medição, só com justificação. O que foi avaliado fica no registo.
 */
export async function verificarCondicoes(
  bd: Leitor,
  medicacao: { doenteId: string; condicoes: unknown },
  momento: Date,
  justificacao?: string,
): Promise<{ condicoesAvaliadas?: Prisma.InputJsonValue; justificacaoCondicao?: string }> {
  const condicoes = lerCondicoes(medicacao.condicoes);
  if (!condicoes) return {};
  const medidas = (await ultimasMedidas(bd, [medicacao.doenteId], momento)).get(medicacao.doenteId) ?? {};
  const a = avaliarCondicoes(condicoes, medidas, momento);
  const texto = (justificacao ?? '').trim();
  if (!a.podeDar && texto.length < 10) {
    throw new ConflictException(
      `CONDICAO: ${a.problemas.join('; ')}. Registe a medição, ou indique justificacaoCondicao (mínimo 10 caracteres) para administrar mesmo assim.`,
    );
  }
  return {
    condicoesAvaliadas: a.condicoes.map((c) => ({ ...c, medidoEm: c.medidoEm?.toISOString() ?? null })),
    ...(a.podeDar ? {} : { justificacaoCondicao: texto.slice(0, 500) }),
  };
}
