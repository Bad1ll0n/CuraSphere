import { euros, multiplicarEuros, somarEuros } from '../common/infra/dinheiro';
import { Injectable, Logger, NotFoundException, ConflictException, ForbiddenException, BadRequestException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { TicketsService } from '../tickets/tickets.service';
import { NotificacoesService } from '../notificacoes/notificacoes.service';
import { gerarCodigoMarcacao } from './codigo-marcacao';
import { configJitsi, dadosSala, novaSalaJitsi, tokenJitsi } from '../common/infra/jitsi';
import { registarFalha } from '../common/infra/falhas';

/** ARQ-23: tecto de uma listagem de consultas (uma agenda de um dia ou de um doente cabe largamente). */
export const LIMITE_LISTA_CONSULTAS = 500;

@Injectable()
export class ConsultasService {
  private readonly logger = new Logger(ConsultasService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly ticketsService: TicketsService,
    private readonly notificacoesService: NotificacoesService,
  ) {}

  // ─── Agenda semanal ───────────────────────────────────────────────────────

  async criarAgenda(dto: {
    medicoId: string; diaSemana: number; horaInicio: string; horaFim: string; duracaoSlot?: number; ativo?: boolean;
  }) {
    const ativo = dto.ativo ?? true;
    return this.prisma.agendaMedico.upsert({
      where: { medicoId_diaSemana: { medicoId: dto.medicoId, diaSemana: dto.diaSemana } },
      create: {
        medicoId: dto.medicoId, diaSemana: dto.diaSemana,
        horaInicio: dto.horaInicio, horaFim: dto.horaFim,
        duracaoSlot: 30, ativo,
      },
      update: { horaInicio: dto.horaInicio, horaFim: dto.horaFim, duracaoSlot: 30, ativo },
    });
  }

  async atualizarAgenda(id: string, dto: {
    horaInicio?: string; horaFim?: string; duracaoSlot?: number; ativo?: boolean;
  }) {
    return this.prisma.agendaMedico.update({ where: { id }, data: dto });
  }

  async removerAgenda(id: string) {
    return this.prisma.agendaMedico.delete({ where: { id } });
  }

  async agendaSemanal(medicoId: string) {
    return this.prisma.agendaMedico.findMany({
      where: { medicoId },
      orderBy: { diaSemana: 'asc' },
    });
  }

  // ─── Slots disponíveis ────────────────────────────────────────────────────

  async calcularSlots(medicoId: string, dataStr: string) {
    const data = new Date(dataStr);
    const diaSemana = data.getDay(); // 0=Dom

    const agenda = await this.prisma.agendaMedico.findUnique({
      where: { medicoId_diaSemana: { medicoId, diaSemana } },
    });

    if (!agenda || !agenda.ativo) return [];

    const [hIni, mIni] = agenda.horaInicio.split(':').map(Number);
    const [hFim, mFim] = agenda.horaFim.split(':').map(Number);
    const inicioMin = hIni * 60 + mIni;
    const fimMin    = hFim * 60 + mFim;

    // Gerar todos os slots
    const slots: { dataHora: Date; disponivel: boolean }[] = [];
    for (let m = inicioMin; m + agenda.duracaoSlot <= fimMin; m += agenda.duracaoSlot) {
      const slotHora = new Date(data);
      slotHora.setHours(Math.floor(m / 60), m % 60, 0, 0);
      slots.push({ dataHora: slotHora, disponivel: true });
    }

    // Buscar consultas agendadas nesse dia
    const inicioData = new Date(data); inicioData.setHours(0, 0, 0, 0);
    const fimData    = new Date(data); fimData.setHours(23, 59, 59, 999);

    const ocupadas = await this.prisma.consulta.findMany({
      where: { medicoId, estado: 'agendada', dataHora: { gte: inicioData, lte: fimData } },
      select: { dataHora: true, duracao: true },
    });

    // Marcar slots ocupados
    return slots.map((slot) => {
      const slotMs = slot.dataHora.getTime();
      const ocupado = ocupadas.some((c) => {
        const cIni = c.dataHora.getTime();
        const cFim = cIni + c.duracao * 60_000;
        return slotMs >= cIni && slotMs < cFim;
      });
      return { ...slot, disponivel: !ocupado };
    });
  }

  // ─── Marcações (Consulta) ─────────────────────────────────────────────────

  async agendar(dto: {
    doenteId?: string; nomeDoente?: string; medicoId: string; especialidade: string;
    dataHora: string; duracao?: number; notas?: string; tipo?: string;
  }) {
    return this.prisma.$transaction(async (tx) => {
      const duracao = dto.duracao ?? 30;
      const dataHora = new Date(dto.dataHora);
      const dataFim  = new Date(dataHora.getTime() + duracao * 60_000);

      // Anti-dupla-marcação atómica
      const conflito = await tx.consulta.findFirst({
        where: {
          medicoId: dto.medicoId,
          estado: 'agendada',
          dataHora: { gte: dataHora, lt: dataFim },
        },
      });
      if (conflito) throw new ConflictException('Médico já tem consulta agendada nesse horário');

      // Gerar código único dentro da transação
      let codigo: string;
      let tentativas = 0;
      do {
        codigo = gerarCodigoMarcacao();
        tentativas++;
        if (tentativas > 20) throw new Error('Não foi possível gerar código único');
      } while (await tx.consulta.findUnique({ where: { codigo } }));

      return tx.consulta.create({
        data: {
          doenteId: dto.doenteId ?? null,
          nomeDoente: dto.nomeDoente ?? null,
          medicoId: dto.medicoId,
          especialidade: dto.especialidade,
          dataHora,
          duracao,
          notas: dto.notas ?? null,
          codigo,
          ...(dto.tipo ? { tipo: dto.tipo } as any : {}),
        },
        include: this.includeRelations(),
      });
    }, { isolationLevel: 'Serializable' });
  }

  async listar(medicoId?: string, especialidade?: string, data?: string, doenteId?: string) {
    const where: any = {};
    if (medicoId) where.medicoId = medicoId;
    if (especialidade) where.especialidade = especialidade;
    if (doenteId) where.doenteId = doenteId;
    if (data) {
      const d = new Date(data); const fim = new Date(d); fim.setDate(fim.getDate() + 1);
      where.dataHora = { gte: d, lt: fim };
    }
    // ARQ-23: sem nenhum filtro devolvia TODAS as consultas de sempre (a receção pedia-as todas e
    // filtrava as de hoje no browser). Sem filtro: de ontem em diante. Em qualquer caso, um tecto.
    if (!medicoId && !especialidade && !doenteId && !data) where.dataHora = { gte: new Date(Date.now() - 24 * 3600_000) };
    return this.prisma.consulta.findMany({ where, orderBy: { dataHora: 'asc' }, include: this.includeRelations(), take: LIMITE_LISTA_CONSULTAS });
  }

  async agendaMedico(medicoId: string) {
    return this.prisma.consulta.findMany({
      where: { medicoId, estado: 'agendada', dataHora: { gte: new Date() } },
      orderBy: { dataHora: 'asc' },
      include: this.includeRelations(),
    });
  }

  async buscarPorCodigo(codigo: string) {
    const c = await this.prisma.consulta.findUnique({
      where: { codigo },
      include: this.includeRelations(),
    });
    if (!c) throw new NotFoundException(`Marcação (código: ${codigo}) não encontrada`);
    return c;
  }

  async realizar(id: string, dto: { notas?: string; diagnostico?: string; proximaConsulta?: string }, userId: string) {
    return this.prisma.$transaction(async (tx) => {
      // A5: qualquer médico reescrevia as notas e o diagnóstico de qualquer consulta, mesmo já
      // realizada. Só o médico da consulta, e só uma vez (a passagem a realizada é condicional ao
      // estado, para que dois pedidos ao mesmo tempo não passem os dois).
      const atual = await tx.consulta.findUnique({ where: { id }, select: { medicoId: true, estado: true } });
      if (!atual) throw new NotFoundException(`Consulta (ID ${id}) não encontrada`);
      if (atual.medicoId !== userId) throw new ForbiddenException('Só o médico da consulta a pode dar como realizada');
      if (atual.estado !== 'agendada') throw new ConflictException(`A consulta já está ${atual.estado}: não pode ser realizada de novo`);
      const { count } = await tx.consulta.updateMany({ where: { id, estado: 'agendada' }, data: { estado: 'realizada' } });
      if (count !== 1) throw new ConflictException('A consulta foi alterada entretanto');
      const consulta = await tx.consulta.update({
        where: { id },
        data: {
          estado: 'realizada',
          notas: dto.notas ?? null,
          diagnostico: dto.diagnostico ?? null,
          proximaConsulta: dto.proximaConsulta ? new Date(dto.proximaConsulta) : null,
        },
        include: {
          ...this.includeRelations(),
          atosConsulta: { include: { ato: true } },
        },
      });

      // Auto-faturação (só para doentes registados) — atómica com a consulta
      if (consulta.doenteId) {
        let episodio = await tx.episodioFaturacao.findUnique({ where: { consultaId: id } });
        if (!episodio) {
          episodio = await tx.episodioFaturacao.create({
            data: {
              doenteId: consulta.doenteId,
              estado: 'pendente',
              consultaId: id,
              totalBase: 0,
              totalCobrado: 0,
              criadoPorId: userId,
            },
          });
        }

        const itens: { descricao: string; categoria: string; quantidade: number; precoUnitario: number; total: number }[] = [];

        const atoBase = await tx.atoClinico.findFirst({
          where: { especialidade: consulta.especialidade, ativo: true },
        });
        if (atoBase) {
          itens.push({ descricao: atoBase.descricao, categoria: atoBase.categoria,
            quantidade: 1, precoUnitario: euros(atoBase.precoBase), total: euros(atoBase.precoBase) });
        }

        for (const ac of (consulta as any).atosConsulta ?? []) {
          itens.push({ descricao: ac.ato.descricao, categoria: ac.ato.categoria,
            quantidade: ac.quantidade, precoUnitario: euros(ac.precoUnitario),
            total: multiplicarEuros(ac.precoUnitario, ac.quantidade) });
        }

        if (itens.length > 0) {
          await tx.itemFatura.createMany({
            data: itens.map((i) => ({ ...i, episodioFaturacaoId: episodio.id })),
          });
          const soma = somarEuros(itens.map((i) => i.total));
          await tx.episodioFaturacao.update({
            where: { id: episodio.id },
            data: { totalBase: soma, totalCobrado: soma },
          });
        }
      }

      return consulta;
    });
  }

  async adicionarAto(consultaId: string, dto: { atoId: string; quantidade?: number }) {
    const ato = await this.prisma.atoClinico.findUniqueOrThrow({ where: { id: dto.atoId } });
    return this.prisma.atoConsulta.create({
      data: {
        consultaId,
        atoId: dto.atoId,
        quantidade: dto.quantidade ?? 1,
        precoUnitario: ato.precoBase,
      },
      include: { ato: true },
    });
  }

  async removerAto(consultaId: string, atoConsultaId: string) {
    return this.prisma.atoConsulta.deleteMany({
      where: { id: atoConsultaId, consultaId },
    });
  }

  async listarAtos(consultaId: string) {
    return this.prisma.atoConsulta.findMany({
      where: { consultaId },
      include: { ato: true },
    });
  }

  async atualizarEstado(id: string, estado: 'agendada' | 'faltou' | 'cancelada', por: { id: string; role: string }) {
    const c = await this.buscar(id);
    // A5: uma consulta realizada é registo clínico — não volta a agendada nem passa a falta.
    if (c.estado === 'realizada') throw new ConflictException('Uma consulta realizada não muda de estado');
    if (por.role === 'medico' && c.medicoId !== por.id) throw new ForbiddenException('Só o médico da consulta lhe muda o estado');
    return this.prisma.consulta.update({ where: { id }, data: { estado } });
  }

  async checkin(id: string) {
    const consulta = await this.buscar(id);
    if (consulta.checkinEm) return { consulta, ticket: null, jaFezCheckin: true };

    const atualizada = await this.prisma.consulta.update({
      where: { id },
      data: { checkinEm: new Date() },
      include: this.includeRelations(),
    });

    const nomeUtente = consulta.nomeDoente ?? (atualizada.doente as any)?.nome ?? undefined;
    const ticket = await this.ticketsService.tirarSenha({
      tipo: 'consulta',
      prioridade: 'normal',
      nomeUtente,
    });

    return { consulta: atualizada, ticket, jaFezCheckin: false };
  }

  async enviarLembretes() {
    const amanha = new Date();
    amanha.setDate(amanha.getDate() + 1);
    amanha.setHours(0, 0, 0, 0);
    const amanhaFim = new Date(amanha);
    amanhaFim.setHours(23, 59, 59, 999);

    const consultas = await this.prisma.consulta.findMany({
      where: { estado: 'agendada', dataHora: { gte: amanha, lte: amanhaFim } },
      include: { medico: { select: { id: true, nome: true } }, doente: { select: { nome: true } } },
    });

    const medicoIds = [...new Set(consultas.map((c) => c.medicoId))];
    let enviados = 0;

    for (const medicoId of medicoIds) {
      const consultasMedico = consultas.filter((c) => c.medicoId === medicoId);
      const nomes = consultasMedico.map((c) => c.nomeDoente ?? c.doente?.nome ?? 'Utente').join(', ');
      await this.notificacoesService
        .enviarParaUtilizador(
          medicoId,
          `${consultasMedico.length} consulta${consultasMedico.length > 1 ? 's' : ''} amanhã`,
          `Doentes: ${nomes}`,
        )
        .catch((err) => this.logger.warn('Notificação falhou', err?.message ?? String(err)));
      enviados += consultasMedico.length;
    }

    return { enviados, medicos: medicoIds.length };
  }

  async iniciarVideo(consultaId: string, userId: string) {
    const c = await this.buscar(consultaId);
    if (c.medicoId !== userId) throw new ForbiddenException('Apenas o médico pode iniciar');
    if ((c as any).tipo !== 'teleconsulta') throw new BadRequestException('Consulta não é teleconsulta');
    // SEC-16: falha antes de escrever se o servidor de vídeo não estiver configurado.
    const cfg = configJitsi();
    // Sala aleatória de 128 bits. Uma chamada já a decorrer mantém a sala; depois de
    // terminada, um novo início gera outra (o link antigo deixa de servir).
    const emCurso = (c as any).videoRoomId && !(c as any).videoTerminouEm;
    const videoRoomId: string = emCurso ? (c as any).videoRoomId : novaSalaJitsi();
    await this.prisma.consulta.update({
      where: { id: consultaId },
      data: { videoRoomId, videoIniciadaEm: emCurso ? (c as any).videoIniciadaEm : new Date(), videoTerminouEm: null } as any,
    });
    const portal = await (this.prisma as any).portalDoente.findUnique({ where: { doenteId: c.doenteId ?? '' } });
    if (portal?.ativo) {
      await this.notificacoesService
        .enviarParaUtilizador(portal.id, 'Teleconsulta iniciada', 'O seu médico está à sua espera na videochamada.')
        .catch(registarFalha('teleconsulta:notificar-portal'));
    }
    const medico = (c as any).medico;
    return { ...dadosSala(cfg, videoRoomId, tokenJitsi(cfg, videoRoomId, { nome: medico?.nome ?? 'Médico', moderador: true, id: userId })), consultaId };
  }

  async terminarVideo(consultaId: string, userId: string) {
    const c = await this.buscar(consultaId);
    if (c.medicoId !== userId) throw new ForbiddenException('Apenas o médico pode terminar');
    const updated = await this.prisma.consulta.update({
      where: { id: consultaId },
      data: { videoTerminouEm: new Date() } as any,
    });
    const iniciadaEm: Date | null = (updated as any).videoIniciadaEm ?? null;
    const duracaoMin = iniciadaEm ? Math.round((Date.now() - iniciadaEm.getTime()) / 60000) : null;
    return { duracaoMin };
  }

  async dadosVideo(consultaId: string, userId: string) {
    const c = await this.buscar(consultaId);
    // SEC-16: só o médico da consulta entra pelo lado do hospital (o doente entra pelo portal).
    if (c.medicoId !== userId) throw new ForbiddenException('Apenas o médico da consulta pode entrar na videochamada');
    const roomId: string | null = (c as any).videoRoomId ?? null;
    if (!roomId) throw new NotFoundException('Chamada ainda não iniciada');
    if ((c as any).videoTerminouEm) throw new BadRequestException('A videochamada já terminou');
    const cfg = configJitsi();
    const medico = (c as any).medico;
    return dadosSala(cfg, roomId, tokenJitsi(cfg, roomId, { nome: medico?.nome ?? 'Médico', moderador: true, id: userId }));
  }

  private async buscar(id: string) {
    const c = await this.prisma.consulta.findUnique({
      where: { id },
      include: this.includeRelations(),
    });
    if (!c) throw new NotFoundException(`Consulta (ID ${id}) não encontrada`);
    return c;
  }

  private includeRelations() {
    return {
      doente: { select: { id: true, nome: true, dataNascimento: true, numeroProcesso: true } },
      medico: { select: { id: true, nome: true, role: true, subRole: true } },
    } as any;
  }
}
