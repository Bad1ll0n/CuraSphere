import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import type { DecidirMedicacaoHabitualDto, RegistarMedicacaoHabitualDto } from './dto/medicacao-habitual.dto';

/** Norma DGS 018/2016: a medicação habitual reconcilia-se nas primeiras 24 h. */
export const PRAZO_RECONCILIACAO_MS = 24 * 3_600_000;

export type EstadoReconciliacao = 'por_colher' | 'por_decidir' | 'reconciliada';

/** Estado da reconciliação à admissão a partir das linhas (sem BD — testável). */
export function estadoReconciliacao(
  linhas: { decisao: string | null; decididaEm: Date | null }[],
  semMedicacaoHabitualEm: Date | null,
  dataAdmissao: Date,
  agora: Date = new Date(),
): { estado: EstadoReconciliacao; prazo: Date; emAtraso: boolean; reconciliadaEm: Date | null; porDecidir: number } {
  const prazo = new Date(dataAdmissao.getTime() + PRAZO_RECONCILIACAO_MS);
  const porDecidir = linhas.filter((l) => !l.decisao).length;
  let estado: EstadoReconciliacao;
  let reconciliadaEm: Date | null = null;
  if (linhas.length === 0) {
    estado = semMedicacaoHabitualEm ? 'reconciliada' : 'por_colher';
    reconciliadaEm = semMedicacaoHabitualEm;
  } else if (porDecidir > 0) {
    estado = 'por_decidir';
  } else {
    estado = 'reconciliada';
    reconciliadaEm = new Date(Math.max(...linhas.map((l) => l.decididaEm?.getTime() ?? 0)));
  }
  const fim = reconciliadaEm ?? agora;
  return { estado, prazo, emAtraso: fim.getTime() > prazo.getTime(), reconciliadaEm, porDecidir };
}

/**
 * CLI-07 — reconciliação terapêutica à admissão, na ficha e por medicamento.
 *
 * Antes: texto livre num ecrã da farmácia, com o UUID do doente escrito à mão, sem decisão por
 * medicamento nem prazo, e o enfermeiro (que colhe a medicação habitual) não podia registar.
 * Agora: quem colhe (enfermeiro, farmacêutico, médico) regista cada medicamento e a fonte; o
 * médico decide cada um (manter / alterar / substituir ligado à prescrição do internamento, ou
 * suspender com motivo); o estado e o prazo de 24 h estão à vista na ficha.
 */
@Injectable()
export class ReconciliacaoAdmissaoService {
  constructor(private readonly prisma: PrismaService) {}

  async obter(doenteId: string) {
    const doente = await this.prisma.doente.findUnique({
      where: { id: doenteId },
      select: { id: true, dataAdmissao: true, semMedicacaoHabitualEm: true },
    });
    if (!doente) throw new NotFoundException(`Doente (ID ${doenteId}) não encontrado`);
    const linhas = await this.prisma.medicacaoHabitual.findMany({
      where: { doenteId, deletedAt: null },
      orderBy: { colhidaEm: 'asc' },
      include: {
        colhidaPor: { select: { nome: true, role: true } },
        decididaPor: { select: { nome: true } },
        medicacao: { select: { id: true, nome: true, dose: true, via: true, frequencia: true, ativo: true } },
      },
    });
    return {
      ...estadoReconciliacao(linhas, doente.semMedicacaoHabitualEm, doente.dataAdmissao),
      dataAdmissao: doente.dataAdmissao,
      semMedicacaoHabitualEm: doente.semMedicacaoHabitualEm,
      linhas,
    };
  }

  async registar(doenteId: string, dto: RegistarMedicacaoHabitualDto, colhidaPorId: string) {
    const doente = await this.prisma.doente.findUnique({ where: { id: doenteId }, select: { id: true, semMedicacaoHabitualEm: true } });
    if (!doente) throw new NotFoundException(`Doente (ID ${doenteId}) não encontrado`);
    const linha = await this.prisma.medicacaoHabitual.create({
      data: {
        doenteId, colhidaPorId, fonte: dto.fonte,
        nome: dto.nome.trim(), dose: dto.dose?.trim() || null, via: dto.via?.trim() || null, frequencia: dto.frequencia?.trim() || null,
      },
    });
    // Afinal toma medicação: a confirmação "sem medicação habitual" deixa de valer.
    if (doente.semMedicacaoHabitualEm) {
      await this.prisma.doente.update({ where: { id: doenteId }, data: { semMedicacaoHabitualEm: null } });
    }
    return linha;
  }

  async confirmarSemMedicacao(doenteId: string) {
    const ativas = await this.prisma.medicacaoHabitual.count({ where: { doenteId, deletedAt: null } });
    if (ativas > 0) throw new ConflictException('Há medicação habitual registada — decida cada medicamento em vez de confirmar "sem medicação".');
    await this.prisma.doente.update({ where: { id: doenteId }, data: { semMedicacaoHabitualEm: new Date() } });
    return this.obter(doenteId);
  }

  async decidir(linhaId: string, dto: DecidirMedicacaoHabitualDto, decididaPorId: string) {
    const linha = await this.prisma.medicacaoHabitual.findFirst({ where: { id: linhaId, deletedAt: null }, select: { id: true, doenteId: true } });
    if (!linha) throw new NotFoundException('Medicamento habitual não encontrado');
    const nota = dto.nota?.trim() || null;
    if (dto.decisao === 'suspender') {
      if (!nota || nota.length < 3) throw new BadRequestException('Ao suspender um medicamento habitual, indique o motivo.');
    } else {
      if (!dto.medicacaoId) {
        throw new BadRequestException('Manter, alterar ou substituir: indique a prescrição do internamento que continua este medicamento.');
      }
      const med = await this.prisma.medicacao.findFirst({
        where: { id: dto.medicacaoId, doenteId: linha.doenteId, deletedAt: null, ativo: true },
        select: { id: true },
      });
      if (!med) throw new BadRequestException('A prescrição indicada não é uma prescrição ativa deste doente.');
    }
    return this.prisma.medicacaoHabitual.update({
      where: { id: linhaId },
      data: {
        decisao: dto.decisao, decisaoNota: nota, decididaPorId, decididaEm: new Date(),
        medicacaoId: dto.decisao === 'suspender' ? null : dto.medicacaoId,
      },
    });
  }

  async remover(linhaId: string) {
    const linha = await this.prisma.medicacaoHabitual.findFirst({ where: { id: linhaId, deletedAt: null }, select: { id: true, decisao: true } });
    if (!linha) throw new NotFoundException('Medicamento habitual não encontrado');
    if (linha.decisao) throw new ConflictException('Já tem decisão médica — não se remove; registe uma nova decisão se for preciso.');
    await this.prisma.medicacaoHabitual.update({ where: { id: linhaId }, data: { deletedAt: new Date() } });
    return { ok: true };
  }

  /** Indicador: % das admissões dos últimos N dias reconciliadas em 24 h. */
  async indicador24h(dias = 30, agora: Date = new Date()) {
    const desde = new Date(agora.getTime() - dias * 86_400_000);
    // Só conta quem já passou o prazo (ou já está reconciliado) — o resto ainda está dentro do prazo.
    const doentes = await this.prisma.doente.findMany({
      where: { dataAdmissao: { gte: desde, lte: new Date(agora.getTime() - PRAZO_RECONCILIACAO_MS) }, estadoRegisto: 'internado' },
      select: {
        id: true, dataAdmissao: true, semMedicacaoHabitualEm: true,
        medicacaoHabitual: { where: { deletedAt: null }, select: { decisao: true, decididaEm: true } },
      },
    });
    const avaliados = doentes.map((d) => estadoReconciliacao(d.medicacaoHabitual, d.semMedicacaoHabitualEm, d.dataAdmissao, agora));
    const noPrazo = avaliados.filter((e) => e.estado === 'reconciliada' && !e.emAtraso).length;
    return { dias, admissoes: avaliados.length, reconciliadas24h: noPrazo, percentagem: avaliados.length ? Math.round((noPrazo / avaliados.length) * 100) : null };
  }
}
