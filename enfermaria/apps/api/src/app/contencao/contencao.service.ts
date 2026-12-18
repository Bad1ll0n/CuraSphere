import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { TOLERANCIA_RELOGIO_MS, eRegistoDiferido, resolverHoraDoAto } from '../common/clinico/hora-do-ato';
import type { PrescreverContencaoDto, RegistarVigilanciaDto, RenovarContencaoDto, TerminarContencaoDto } from './dto/contencao.dto';

/** Marca as tarefas de vigilância desta funcionalidade (para as fechar quando se regista). */
export const PREFIXO_TAREFA_CONTENCAO = 'Vigilância da contenção';

export type EstadoContencao = 'ativa' | 'expirada' | 'terminada';

export function estadoContencao(c: { terminadaEm: Date | null; validaAte: Date }, agora: Date = new Date()): EstadoContencao {
  if (c.terminadaEm) return 'terminada';
  return agora.getTime() > c.validaAte.getTime() ? 'expirada' : 'ativa';
}

/** Próxima vigilância devida: a última (ou o início) + intervalo. */
export function proximaVigilancia(c: { iniciadaEm: Date; intervaloVigilanciaH: number }, ultima: Date | null): Date {
  return new Date((ultima ?? c.iniciadaEm).getTime() + c.intervaloVigilanciaH * 3_600_000);
}

/**
 * PROD-16: a vigilância feita sem rede fica à hora em que foi feita. O texto diz que chegou mais
 * tarde, para quem lê o processo não a tomar por um registo na hora.
 */
function horaDoAto(c: { iniciadaEm: Date }, declarada: string | undefined, agora: Date): Date {
  const quando = resolverHoraDoAto(declarada, agora);
  const antes = c.iniciadaEm.getTime() - quando.getTime();
  if (antes > TOLERANCIA_RELOGIO_MS) throw new BadRequestException('A hora indicada é anterior ao início da contenção.');
  return antes > 0 ? c.iniciadaEm : quando; // relógio do telemóvel ligeiramente atrasado
}

function textoComDiferido(texto: string | undefined, quando: Date, agora: Date, maximo: number): string | null {
  const base = texto?.trim() ?? '';
  if (!eRegistoDiferido(quando, agora)) return base || null;
  const nota = `[Registo diferido: recebido ${agora.toISOString().slice(0, 16).replace('T', ' ')} UTC]`;
  return base ? `${base.slice(0, maximo - nota.length - 1)} ${nota}` : nota;
}

/**
 * CLI-08 — contenção física ou química. Antes não existia: o enfermeiro só a podia descrever numa
 * nota. Agora: prescrição médica com motivo e validade (máx. 24 h), informação à família,
 * vigilância periódica como tarefa no turno (circulação, pele, hidratação, eliminação), renovação
 * só com reavaliação médica, e o estado na faixa de identificação (expirada = reavaliar já).
 */
@Injectable()
export class ContencaoService {
  constructor(private readonly prisma: PrismaService) {}

  async prescrever(dto: PrescreverContencaoDto, medicoId: string, agora: Date = new Date()) {
    const ativa = await this.prisma.contencao.findFirst({ where: { doenteId: dto.doenteId, terminadaEm: null }, select: { id: true } });
    if (ativa) throw new ConflictException('Já há uma contenção ativa — renove-a (reavaliação) ou termine-a antes de prescrever outra.');
    const intervalo = dto.intervaloVigilanciaH ?? 2;
    const c = await this.prisma.contencao.create({
      data: {
        doenteId: dto.doenteId, tipo: dto.tipo, dispositivo: dto.dispositivo.trim(), motivo: dto.motivo.trim(),
        prescritaPorId: medicoId, iniciadaEm: agora, validaAte: new Date(agora.getTime() + dto.duracaoHoras * 3_600_000),
        intervaloVigilanciaH: intervalo, familiaInformada: dto.familiaInformada, notaFamilia: dto.notaFamilia?.trim() || null,
      },
    });
    await this.criarTarefaVigilancia(c.doenteId, c.dispositivo, proximaVigilancia(c, null), medicoId);
    return c;
  }

  async listarPorDoente(doenteId: string, agora: Date = new Date()) {
    const lista = await this.prisma.contencao.findMany({
      where: { doenteId },
      orderBy: { iniciadaEm: 'desc' },
      take: 20,
      include: {
        prescritaPor: { select: { nome: true } },
        terminadaPor: { select: { nome: true } },
        vigilancias: { orderBy: { registadaEm: 'desc' }, take: 12, include: { registadaPor: { select: { nome: true } } } },
      },
    });
    return lista.map((c) => {
      const estado = estadoContencao(c, agora);
      const proxima = estado === 'terminada' ? null : proximaVigilancia(c, c.vigilancias[0]?.registadaEm ?? null);
      return { ...c, estado, proximaVigilancia: proxima, vigilanciaEmAtraso: !!proxima && agora.getTime() > proxima.getTime() };
    });
  }

  async registarVigilancia(id: string, dto: RegistarVigilanciaDto, utilizadorId: string, agora: Date = new Date()) {
    const c = await this.ativaOuErro(id);
    const problema = !(dto.circulacaoOk && dto.peleOk && dto.hidratacaoOk && dto.eliminacaoOk);
    if (problema && !dto.observacoes?.trim()) {
      throw new BadRequestException('Há um ponto da vigilância alterado — descreva o que viu e o que fez.');
    }
    const quando = horaDoAto(c, dto.ocorridoEm, agora);
    const v = await this.prisma.vigilanciaContencao.create({
      data: { contencaoId: id, registadaPorId: utilizadorId, registadaEm: quando, circulacaoOk: dto.circulacaoOk, peleOk: dto.peleOk,
        hidratacaoOk: dto.hidratacaoOk, eliminacaoOk: dto.eliminacaoOk, observacoes: textoComDiferido(dto.observacoes, quando, agora, 500) },
    });
    // Um registo diferido que chega depois de outro mais recente não mexe na próxima vigilância.
    const maisRecente = await this.prisma.vigilanciaContencao.findFirst({ where: { contencaoId: id, registadaEm: { gt: quando } }, select: { id: true } });
    if (maisRecente) return v;
    await this.fecharTarefasPendentes(c.doenteId, agora);
    const proxima = proximaVigilancia(c, quando);
    // Só se agenda a próxima se ainda couber na validade (depois, é a reavaliação que manda).
    if (proxima.getTime() <= c.validaAte.getTime()) await this.criarTarefaVigilancia(c.doenteId, c.dispositivo, proxima, utilizadorId);
    return v;
  }

  async renovar(id: string, dto: RenovarContencaoDto, medicoId: string, agora: Date = new Date()) {
    const c = await this.ativaOuErro(id);
    const vigilancias = await this.prisma.vigilanciaContencao.count({ where: { contencaoId: id } });
    if (vigilancias === 0) throw new ConflictException('Sem nenhuma vigilância registada — não se renova sem avaliar o doente.');
    const atualizada = await this.prisma.contencao.update({
      where: { id },
      data: {
        validaAte: new Date(agora.getTime() + dto.duracaoHoras * 3_600_000),
        reavaliacoes: { increment: 1 },
        motivo: `${c.motivo}\n[Reavaliação ${agora.toISOString().slice(0, 16).replace('T', ' ')}] ${dto.motivo.trim()}`.slice(0, 500),
      },
    });
    return atualizada;
  }

  async terminar(id: string, dto: TerminarContencaoDto, utilizadorId: string, agora: Date = new Date()) {
    const c = await this.ativaOuErro(id);
    const quando = horaDoAto(c, dto.ocorridoEm, agora);
    await this.fecharTarefasPendentes(c.doenteId, agora, 'cancelada');
    return this.prisma.contencao.update({ where: { id }, data: { terminadaEm: quando, terminadaPorId: utilizadorId, motivoFim: textoComDiferido(dto.motivo, quando, agora, 300) } });
  }

  /** Indicador: contenções iniciadas por 1000 dias de internamento (aproximação: doentes internados × dias). */
  async indicador(desde: Date, ate: Date) {
    const [iniciadas, horasPorDoente] = await Promise.all([
      this.prisma.contencao.count({ where: { iniciadaEm: { gte: desde, lt: ate } } }),
      this.prisma.contencao.findMany({ where: { iniciadaEm: { gte: desde, lt: ate } }, select: { iniciadaEm: true, terminadaEm: true, validaAte: true } }),
    ]);
    const horas = horasPorDoente.reduce((s, c) => s + ((c.terminadaEm ?? (c.validaAte < ate ? c.validaAte : ate)).getTime() - c.iniciadaEm.getTime()) / 3_600_000, 0);
    return { iniciadas, horasTotal: Math.round(horas) };
  }

  private async ativaOuErro(id: string) {
    const c = await this.prisma.contencao.findUnique({ where: { id } });
    if (!c) throw new NotFoundException('Contenção não encontrada');
    if (c.terminadaEm) throw new ConflictException('Esta contenção já terminou.');
    return c;
  }

  private criarTarefaVigilancia(doenteId: string, dispositivo: string, prazo: Date, criadoPorId: string) {
    return this.prisma.tarefa.create({
      data: {
        descricao: `${PREFIXO_TAREFA_CONTENCAO} (${dispositivo}) — circulação, pele, hidratação, eliminação`,
        tipo: 'clinica', prioridade: 'alta', prazo, doenteId, grupoResponsavel: 'enfermeiro', criadoPorId,
      },
    });
  }

  private fecharTarefasPendentes(doenteId: string, agora: Date, estado: 'concluida' | 'cancelada' = 'concluida') {
    return this.prisma.tarefa.updateMany({
      where: { doenteId, estado: { in: ['pendente', 'em_progresso'] }, descricao: { startsWith: PREFIXO_TAREFA_CONTENCAO } },
      data: { estado, concluidaEm: agora },
    });
  }
}
