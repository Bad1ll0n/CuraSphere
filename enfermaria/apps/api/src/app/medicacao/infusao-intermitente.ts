import { BadRequestException, ConflictException } from '@nestjs/common';
import {
  avaliarPerfusao, ritmoIntermitenteMlH, UNIDADES_FARMACO_PERFUSAO,
  type AcessoPerfusao, type InfusaoIntermitente, type UnidadeFarmacoPerfusao,
} from '@org/shared';
import type { Prisma } from '../../generated/prisma';
import { parsearDose } from './limites-dose';
import { parsearFrequenciaHoras } from './posologia';

const MIN_JUSTIFICACAO = 20;

export interface PedidoInfusao { solucao: string; volumeMl: number; duracaoMin: number; acesso: AcessoPerfusao; justificacaoLimite?: string }

/**
 * CLI-06 — toma em perfusão curta (antibiótico em 100 mL, 30 min): tem horário e os 5 certos como as
 * outras, com o soro, o volume e o tempo estruturados. O ritmo é calculado aqui, e a velocidade e a
 * diluição passam pelos limites da biblioteca das perfusões.
 */
export function prepararInfusao(d: { nome: string; via: string; dose: string; frequencia: string }, i: PedidoInfusao): { infusao: InfusaoIntermitente; avisos: string[] } {
  if (d.via !== 'iv') throw new BadRequestException('A diluição e o tempo de perfusão são só para a via IV.');
  if (parsearFrequenciaHoras(d.frequencia) === null && /^(cont|perfus)/i.test(d.frequencia.trim())) {
    throw new BadRequestException('Uma perfusão contínua prescreve-se no painel das perfusões.');
  }
  const dose = parsearDose(d.dose);
  const unidade = UNIDADES_FARMACO_PERFUSAO.includes(dose?.unidade as UnidadeFarmacoPerfusao) ? dose?.unidade : null;
  const ritmoMlH = ritmoIntermitenteMlH(i.volumeMl, i.duracaoMin);
  const a = avaliarPerfusao({
    nome: d.nome, tipo: 'medicamento', solucao: i.solucao, acesso: i.acesso, volumeMl: i.volumeMl, ritmoMlH,
    farmacoQuantidade: unidade ? dose?.valor : null, farmacoUnidade: unidade, intermitente: true,
  });
  if (a.recusas.length) throw new BadRequestException(a.recusas.join(' '));
  const texto = (i.justificacaoLimite ?? '').trim();
  if (a.limites.length && texto.length < MIN_JUSTIFICACAO) {
    throw new ConflictException(`LIMITE_PERFUSAO: ${a.limites.join('; ')}. Para prescrever mesmo assim, envie justificacaoLimite (mínimo ${MIN_JUSTIFICACAO} caracteres).`);
  }
  return {
    infusao: {
      solucao: i.solucao, volumeMl: i.volumeMl, duracaoMin: i.duracaoMin, acesso: i.acesso, ritmoMlH,
      justificacaoLimite: a.limites.length ? `${texto} [${a.limites.join('; ')}]`.slice(0, 1000) : null,
    },
    avisos: a.avisos,
  };
}

export function lerInfusao(json: unknown): InfusaoIntermitente | null {
  return json && typeof json === 'object' && 'volumeMl' in json ? (json as InfusaoIntermitente) : null;
}

/** O volume da toma entra no balanço hídrico na mesma transação (o total, ou o que chegou a correr). */
export async function lancarInfusaoNoBalanco(
  tx: Prisma.TransactionClient,
  medicacao: { nome: string; doenteId: string; infusao: unknown },
  registo: { id: string; administradoEm: Date; administradoPorId: string },
  volumeInfundidoMl?: number,
): Promise<void> {
  const i = lerInfusao(medicacao.infusao);
  if (!i) {
    if (volumeInfundidoMl !== undefined) throw new BadRequestException('Esta toma não é uma perfusão curta: não tem volume a lançar.');
    return;
  }
  const quantidade = volumeInfundidoMl ?? i.volumeMl;
  if (quantidade > i.volumeMl) throw new BadRequestException(`O volume infundido não pode passar do prescrito (${i.volumeMl} mL).`);
  if (!quantidade) return;
  await tx.balancoHidrico.create({
    data: {
      doenteId: medicacao.doenteId, registadoPorId: registo.administradoPorId, tipo: 'entrada', categoria: 'soro_iv', quantidade,
      data: registo.administradoEm, descricao: `Toma IV: ${medicacao.nome}`.slice(0, 200), registoMedicacaoId: registo.id,
    },
  });
}
