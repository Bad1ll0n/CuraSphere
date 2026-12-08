import { ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { NotificacoesService } from '../notificacoes/notificacoes.service';
import { funcoesDoTipo, ROTULO_PEDIDO, tipoDaFuncao, type TipoPedido } from './funcoes-pedido';

/** Quem faz o pedido (do token). */
export interface Requerente { sub: string; subRole?: string | null }

/**
 * Pedidos internos (transporte, limpeza, equipamento, esterilização). Cada pedido gera uma tarefa
 * de logística para a função que o executa, e a tarefa avisa essas pessoas (notificação). Cada um
 * vê só os seus pedidos: os que fez, os que está a executar e os pendentes da sua função.
 */
@Injectable()
export class PedidosInternosService {
  private readonly logger = new Logger(PedidosInternosService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly notificacoes: NotificacoesService,
  ) {}

  async criar(dto: {
    tipo: string; doenteId?: string; localOrigem?: string; localDestino?: string;
    descricao: string; prioridade: string; servicoOrigem: string;
  }, solicitadoPorId: string) {
    const rotulo = ROTULO_PEDIDO[dto.tipo as TipoPedido] ?? dto.tipo;
    const { pedido, tarefa } = await this.prisma.$transaction(async (tx) => {
      const pedido = await tx.pedidoInterno.create({
        data: { tipo: dto.tipo as any, doenteId: dto.doenteId ?? null, localOrigem: dto.localOrigem ?? null, localDestino: dto.localDestino ?? null, descricao: dto.descricao, prioridade: dto.prioridade as any, servicoOrigem: dto.servicoOrigem, solicitadoPorId },
        include: this.includeRelations(),
      });
      const tarefa = await tx.tarefa.create({
        data: {
          tipo: 'logistica', descricao: `${rotulo}: ${dto.descricao}`, prioridade: dto.prioridade as any,
          doenteId: dto.doenteId ?? null, criadoPorId: solicitadoPorId, pedidoInternoId: pedido.id,
        },
        select: { id: true },
      });
      return { pedido, tarefa };
    });

    // A tarefa avisa quem a pode executar (não quem a pediu, se for da mesma função).
    const executores = await this.prisma.utilizador.findMany({
      where: { subRole: { in: funcoesDoTipo(dto.tipo) }, ativo: true, id: { not: solicitadoPorId } },
      select: { id: true },
    });
    const local = [dto.localOrigem, dto.localDestino].filter(Boolean).join(' → ');
    this.notificacoes.enviarParaUtilizadores(
      executores.map((u) => u.id),
      `Nova tarefa — ${rotulo}${dto.prioridade === 'urgente' ? ' (urgente)' : ''}`,
      local ? `${dto.descricao} (${local})` : dto.descricao,
      { tipo: 'tarefa', tarefaId: tarefa.id, pedidoInternoId: pedido.id },
    ).catch((err) => this.logger.warn('Notificação do pedido falhou', err?.message ?? String(err)));

    return pedido;
  }

  async listar(u: Requerente) {
    // ARQ-23: os pedidos concluídos e cancelados acumulavam-se para sempre e vinham todos em cada
    // pedido (o ecrã e o painel de transporte fazem-no de minuto a minuto). Os activos vêm todos;
    // os fechados, só os dos últimos 7 dias. E um tecto.
    const recentes = new Date(Date.now() - 7 * 24 * 3600_000);
    const tipo = tipoDaFuncao(u.subRole);
    return this.prisma.pedidoInterno.findMany({
      where: {
        AND: [
          { OR: [{ solicitadoPorId: u.sub }, { executadoPorId: u.sub }, ...(tipo ? [{ tipo, estado: 'pendente' }] : [])] },
          { OR: [{ estado: { in: ['pendente', 'em_curso'] } }, { criadoEm: { gte: recentes } }] },
        ],
      } as any,
      orderBy: [{ prioridade: 'asc' }, { criadoEm: 'asc' }],
      include: this.includeRelations(),
      take: 500,
    });
  }

  /** Só quem tem a função deste tipo de pedido o aceita; a tarefa passa a ser dessa pessoa. */
  async aceitar(id: string, u: Requerente) {
    const pedido = await this.buscar(id);
    if (tipoDaFuncao(u.subRole) !== pedido.tipo) throw new ForbiddenException('Este pedido não é da sua função');
    if (pedido.estado !== 'pendente') throw new ForbiddenException('Este pedido já não está pendente');
    const atualizado = await this.prisma.$transaction(async (tx) => {
      const p = await tx.pedidoInterno.update({ where: { id }, data: { estado: 'em_curso', executadoPorId: u.sub } });
      await tx.tarefa.updateMany({ where: { pedidoInternoId: id }, data: { estado: 'em_progresso', responsavelId: u.sub } });
      return p;
    });
    this.avisarRequerente(pedido, 'aceite');
    return atualizado;
  }

  /** Só quem o aceitou o conclui; a tarefa fica concluída com ele. */
  async concluir(id: string, u: Requerente) {
    const pedido = await this.buscar(id);
    if (pedido.executadoPorId !== u.sub) throw new ForbiddenException('Só quem aceitou o pedido o pode concluir');
    const agora = new Date();
    const atualizado = await this.prisma.$transaction(async (tx) => {
      const p = await tx.pedidoInterno.update({ where: { id }, data: { estado: 'concluido', concluidoEm: agora } });
      await tx.tarefa.updateMany({ where: { pedidoInternoId: id }, data: { estado: 'concluida', concluidaEm: agora } });
      return p;
    });
    this.avisarRequerente(pedido, 'concluído');
    return atualizado;
  }

  private avisarRequerente(pedido: { id: string; tipo: string; descricao: string; solicitadoPorId: string }, estado: string) {
    const rotulo = ROTULO_PEDIDO[pedido.tipo as TipoPedido] ?? pedido.tipo;
    this.notificacoes.enviarParaUtilizador(pedido.solicitadoPorId, `Pedido ${estado} — ${rotulo}`, pedido.descricao, { tipo: 'pedidoInterno', pedidoInternoId: pedido.id })
      .catch((err) => this.logger.warn('Notificação do pedido falhou', err?.message ?? String(err)));
  }

  private async buscar(id: string) {
    const p = await this.prisma.pedidoInterno.findUnique({ where: { id } });
    if (!p) throw new NotFoundException(`Pedido interno (ID ${id}) não encontrado`);
    return p;
  }

  private includeRelations() {
    return {
      doente: { select: { id: true, nome: true, cama: { select: { quarto: true, numero: true } } } },
      solicitadoPor: { select: { id: true, nome: true, servico: true } },
      executadoPor: { select: { id: true, nome: true } },
    };
  }
}
