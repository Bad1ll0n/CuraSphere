import { BadRequestException, ConflictException } from '@nestjs/common';
import {
  HORAS_TURNO, turnoDaHora, volumeEstimadoMl,
  type EstadoPerfusao, type ResumoPerfusao, type TipoEventoPerfusao,
} from '@org/shared';
import type { Perfusao, Prisma } from '../../generated/prisma';
import type { PrismaService } from '../prisma/prisma.service';
import { inicioDoDiaClinico, minutosDoDiaClinico, somarDiasClinicos } from '../common/clinico/dia-clinico.helper';
import { eAltoRisco } from '../medicacao/alto-risco';

type Tx = Prisma.TransactionClient;

/** Relógios de dois postos podem diferir uns segundos: até 1 min antes do último registo, conta como a mesma hora. */
const TOLERANCIA_ORDEM_MS = 60_000;

export interface NovoEvento {
  tipo: TipoEventoPerfusao;
  ocorridoEm: Date;
  autorId: string;
  segundoVerificadorId?: string | null;
  /** Volume lido na bomba desde o último registo; sem ele, estima-se (ritmo × tempo). */
  volumeBombaMl?: number;
  estado: EstadoPerfusao;
  /** Ritmo a partir de agora (`null` quando não corre). */
  ritmoMlH: number | null;
  sacoNovo?: boolean;
  observacoes?: string | null;
}

export interface Parcela { data: Date; volumeMl: number }

/** Divide o volume pelos dias clínicos que o intervalo atravessa (o balanço fecha à meia-noite do hospital). */
export function parcelasPorDia(desde: Date, ate: Date, volumeMl: number): Parcela[] {
  const total = ate.getTime() - desde.getTime();
  if (total <= 0) return [{ data: ate, volumeMl }];
  const parcelas: Parcela[] = [];
  let inicio = desde;
  while (inicio < ate) {
    const meiaNoite = somarDiasClinicos(inicioDoDiaClinico(inicio), 1);
    const fim = meiaNoite < ate ? meiaNoite : ate;
    parcelas.push({
      data: fim === ate ? ate : new Date(fim.getTime() - 1),
      volumeMl: (volumeMl * (fim.getTime() - inicio.getTime())) / total,
    });
    inicio = fim;
  }
  return parcelas;
}

/** O volume que entrou desde o último registo e até quando correu (um saco vazio deixa de correr). */
export function volumeDesdeUltimoRegisto(
  p: Pick<Perfusao, 'estado' | 'ultimoRegistoEm' | 'ritmoAtualMlH' | 'volumeNoSacoMl'>,
  ate: Date,
  volumeBombaMl?: number,
): { volumeMl: number; ate: Date; sacoVazio: boolean } {
  const ritmo = p.ritmoAtualMlH ?? 0;
  if (p.estado !== 'a_correr' || !p.ultimoRegistoEm) return { volumeMl: 0, ate, sacoVazio: false };
  const maximo = p.volumeNoSacoMl;
  if (volumeBombaMl !== undefined) {
    if (volumeBombaMl > maximo + 0.5) {
      throw new BadRequestException(`A bomba não pode ter infundido ${volumeBombaMl} mL: no último registo o saco tinha ${Math.round(maximo)} mL.`);
    }
    return { volumeMl: Math.min(volumeBombaMl, maximo), ate, sacoVazio: volumeBombaMl >= maximo };
  }
  const volumeMl = volumeEstimadoMl(ritmo, p.ultimoRegistoEm, ate, maximo);
  const sacoVazio = ritmo > 0 && volumeMl >= maximo;
  const acabou = sacoVazio ? new Date(p.ultimoRegistoEm.getTime() + (maximo / ritmo) * 3_600_000) : ate;
  return { volumeMl, ate: acabou < ate ? acabou : ate, sacoVazio };
}

/**
 * CLI-06 — o único sítio que muda o estado de uma perfusão. Em cada registo: calcula o que entrou
 * desde o anterior, lança-o no balanço hídrico (arredondado pelo total acumulado, para não perder
 * frações nos ritmos baixos) e guarda o evento. `versao` impede que dois registos simultâneos
 * lancem o mesmo volume duas vezes.
 */
export async function registarEventoPerfusao(tx: Tx, p: Perfusao & { medicacao: { nome: string } }, e: NovoEvento) {
  let ocorridoEm = e.ocorridoEm;
  if (p.ultimoRegistoEm && ocorridoEm < p.ultimoRegistoEm) {
    if (p.ultimoRegistoEm.getTime() - ocorridoEm.getTime() > TOLERANCIA_ORDEM_MS) {
      throw new ConflictException('A hora indicada é anterior ao último registo desta perfusão.');
    }
    ocorridoEm = p.ultimoRegistoEm;
  }
  const desde = p.ultimoRegistoEm ?? ocorridoEm;
  const v = volumeDesdeUltimoRegisto(p, ocorridoEm, e.volumeBombaMl);

  const { count } = await tx.perfusao.updateMany({
    where: { id: p.id, versao: p.versao },
    data: {
      versao: { increment: 1 },
      estado: e.estado,
      ritmoAtualMlH: e.ritmoMlH,
      volumeNoSacoMl: e.sacoNovo ? p.volumeMl : Math.max(0, p.volumeNoSacoMl - v.volumeMl),
      ultimoRegistoEm: ocorridoEm,
      totalInfundidoMl: p.totalInfundidoMl + v.volumeMl,
      totalLancadoMl: Math.round(p.totalInfundidoMl + v.volumeMl),
    },
  });
  if (!count) throw new ConflictException('Outro profissional acabou de registar nesta perfusão — atualize e confirme.');

  const evento = await tx.eventoPerfusao.create({
    data: {
      perfusaoId: p.id, tipo: e.tipo, ocorridoEm, registadoPorId: e.autorId,
      segundoVerificadorId: e.segundoVerificadorId ?? null, ritmoMlH: e.ritmoMlH, volumeMl: v.volumeMl,
      origemVolume: e.volumeBombaMl !== undefined ? 'bomba' : 'estimado',
      observacoes: e.observacoes?.trim().slice(0, 500) || null,
    },
  });

  let acumulado = p.totalInfundidoMl;
  let lancado = p.totalLancadoMl;
  for (const parcela of v.volumeMl > 0 ? parcelasPorDia(desde, v.ate, v.volumeMl) : []) {
    acumulado += parcela.volumeMl;
    const quantidade = Math.round(acumulado) - lancado;
    if (quantidade <= 0) continue;
    lancado += quantidade;
    await tx.balancoHidrico.create({
      data: {
        doenteId: p.doenteId, registadoPorId: e.autorId, tipo: 'entrada', categoria: 'soro_iv', quantidade,
        data: parcela.data, descricao: `Perfusão: ${p.medicacao.nome}`.slice(0, 200), eventoPerfusaoId: evento.id,
      },
    });
  }
  return { evento, volumeMl: v.volumeMl, sacoVazio: v.sacoVazio };
}

/** Fecha as perfusões por terminar (descontinuação, alta), lançando o volume que faltava. */
export async function encerrarPerfusoes(
  tx: Tx,
  filtro: { medicacaoId: string } | { doenteId: string },
  autorId: string,
  dados: { ocorridoEm: Date; volumeBombaMl?: number; observacoes: string },
) {
  const abertas = await tx.perfusao.findMany({ where: { ...filtro, estado: { not: 'terminada' } }, include: { medicacao: { select: { nome: true } } } });
  for (const p of abertas) {
    await registarEventoPerfusao(tx, p, { tipo: 'fim', autorId, estado: 'terminada', ritmoMlH: null, ...dados });
  }
  return abertas.length;
}

/** Início do turno em curso, na hora do hospital. */
export function inicioDoTurno(agora: Date): Date {
  const min = minutosDoDiaClinico(agora);
  const desde = min - HORAS_TURNO[turnoDaHora(Math.floor(min / 60))].inicio * 60;
  const inteiro = Math.floor(agora.getTime() / 60_000) * 60_000;
  return new Date(inteiro - (desde < 0 ? desde + 1440 : desde) * 60_000);
}

export function resumoPerfusao(p: Perfusao & { medicacao: { nome: string } }, agora: Date = new Date()): ResumoPerfusao<Date> {
  const aCorrer = p.estado === 'a_correr';
  const ritmo = p.ritmoAtualMlH;
  const dentroDoIntervalo = ritmo != null && p.ritmoMinMlH != null && p.ritmoMaxMlH != null && ritmo >= p.ritmoMinMlH && ritmo <= p.ritmoMaxMlH;
  return {
    id: p.id, estado: p.estado as EstadoPerfusao,
    ritmoPrescritoMlH: p.ritmoPrescritoMlH, ritmoMinMlH: p.ritmoMinMlH, ritmoMaxMlH: p.ritmoMaxMlH, ritmoAtualMlH: ritmo, volumeMl: p.volumeMl,
    verificacaoEmFalta: aCorrer && !!p.ultimoRegistoEm && p.ultimoRegistoEm < inicioDoTurno(agora),
    ritmoPorAplicar: aCorrer && ritmo !== p.ritmoPrescritoMlH && !dentroDoIntervalo,
    sacoAcabaEm: aCorrer && ritmo && p.ultimoRegistoEm ? new Date(p.ultimoRegistoEm.getTime() + (p.volumeNoSacoMl / ritmo) * 3_600_000) : null,
    altoRisco: eAltoRisco(p.medicacao.nome),
  };
}

/** As perfusões das linhas do MAR, por prescrição. */
export async function perfusoesPorMedicacao(prisma: PrismaService, medicacaoIds: string[]): Promise<Map<string, ResumoPerfusao<Date>>> {
  if (!medicacaoIds.length) return new Map();
  const lista = await prisma.perfusao.findMany({ where: { medicacaoId: { in: medicacaoIds } }, include: { medicacao: { select: { nome: true } } } });
  return new Map(lista.map((p) => [p.medicacaoId, resumoPerfusao(p)]));
}
