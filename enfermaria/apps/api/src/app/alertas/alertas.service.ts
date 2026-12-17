import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { NotificacoesService } from '../notificacoes/notificacoes.service';
import { chefiaDeServico, equipaAtribuida } from '../common/clinico/equipa-alerta';
import { EventsGateway } from '../gateway/events.gateway';

import { turnoEmCurso } from '../common/clinico/turno-em-curso';
@Injectable()
export class AlertasService {
  private readonly logger = new Logger(AlertasService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly notificacoesService: NotificacoesService,
    private readonly gateway: EventsGateway,
  ) {}

  async listarGlobal(opts: { tipo?: string; lido?: boolean; limit?: number }) {
    const where: any = {};
    if (opts.tipo) where.tipo = opts.tipo;
    if (opts.lido !== undefined) where.lido = opts.lido;
    return this.prisma.alertaClinico.findMany({
      where,
      orderBy: { criadoEm: 'desc' },
      take: opts.limit ?? 50,
      include: {
        doente: { select: { id: true, nome: true, cama: { select: { numero: true, quarto: true } } } },
        acusadoPor: { select: { id: true, nome: true } },
      },
    });
  }

  async listarNaoLidos(doenteId: string) {
    return this.prisma.alertaClinico.findMany({
      where: { doenteId, lido: false },
      orderBy: { criadoEm: 'desc' },
      include: { acusadoPor: { select: { id: true, nome: true } } },
    });
  }

  async marcarLido(id: string) {
    return this.prisma.alertaClinico.update({
      where: { id },
      data: { lido: true },
    });
  }

  async marcarTodosLidos(doenteId: string) {
    return this.prisma.alertaClinico.updateMany({
      where: { doenteId, lido: false },
      data: { lido: true },
    });
  }

  /**
   * Cria um alerta clínico e notifica a equipa do doente.
   *
   * De-duplicação (janela de 5 min, por doente+tipo): **só suprime quando a severidade não
   * sobe**. A versão anterior sobrescrevia a mensagem do alerta recente e saía sem notificar
   * ninguém — um doente que passasse de NEWS2 5 para 9 dentro da janela via o alerta de 5
   * substituído pelo texto do 9 e a equipa nunca era avisada da escalada.
   * Um alerta nunca é sobrescrito: uma escalada gera sempre uma linha nova.
   *
   * @param severidade 1 informativo · 2 baixo · 3 alto · 4 crítico
   */
  async criarAlerta(doenteId: string, tipo: string, mensagem: string, severidade = 1): Promise<string | null> {
    const recente = await this.prisma.alertaClinico.findFirst({
      where: {
        doenteId,
        tipo,
        lido: false,
        criadoEm: { gte: new Date(Date.now() - 5 * 60 * 1000) },
      },
      orderBy: { criadoEm: 'desc' },
      select: { id: true, severidade: true },
    });

    // Repetição do mesmo quadro sem agravamento → não duplica (e também não apaga nada).
    if (recente && severidade <= recente.severidade) return recente.id;

    const criado = await this.prisma.alertaClinico.create({
      data: { doenteId, tipo, mensagem, severidade, urgencia: severidade >= 4 },
      select: { id: true },
    });
    this.notificacoesService.enviarParaDoente(doenteId, '🚨 Alerta Clínico', mensagem, { tipo, severidade })
      .catch((err) => this.logger.warn('Notificação falhou', err?.message ?? String(err)));
    return criado.id;
  }

  /**
   * CLI-01 (revisão da equipa, 14/12) — resultados críticos do laboratório (manual ou HL7).
   *
   * Um alerta crítico (severidade 4, urgente) para a equipa do doente, SEM de-duplicação: dois
   * resultados críticos distintos nunca se fundem num só. Fica por confirmar ("li e atuei", PATCH
   * /alertas/:id/acusar) e, sem confirmação em 30 min, sobe à chefia (EscalacaoAlertasService). A
   * microbiologia positiva leva um alerta próprio, que pede a revisão da antibioterapia.
   */
  async alertarResultadosCriticos(
    doenteId: string,
    itens: { parametro: string; resultado: string; motivo: string; microbiologia?: boolean }[],
  ): Promise<string[]> {
    const ids: string[] = [];
    const grupos: [string, typeof itens, string][] = [
      ['lab_critico', itens.filter((i) => !i.microbiologia), '🧪 Resultado crítico'],
      ['micro_positiva', itens.filter((i) => i.microbiologia), '🦠 Microbiologia positiva'],
    ];
    for (const [tipo, lista, titulo] of grupos) {
      if (lista.length === 0) continue;
      const corpo = lista.map((i) => `${i.parametro}: ${i.resultado} — ${i.motivo}`).join('; ');
      const mensagem = tipo === 'micro_positiva'
        ? `${titulo}: ${corpo}. Rever a antibioterapia e confirmar a leitura.`
        : `${titulo}: ${corpo}. Confirmar a leitura e atuar.`;
      const { id } = await this.prisma.alertaClinico.create({
        data: { doenteId, tipo, mensagem, severidade: 4, urgencia: true },
        select: { id: true },
      });
      ids.push(id);
      this.notificacoesService.enviarParaDoente(doenteId, titulo, mensagem, { tipo, severidade: 4 })
        .catch((err) => this.logger.error('Aviso de resultado crítico falhou', err?.message ?? String(err)));
    }
    return ids;
  }

  /** CLI-01: indicador — tempo até à confirmação dos resultados críticos (ISO 15189). */
  async indicadorResultadosCriticos(dias = 30) {
    const desde = new Date(Date.now() - dias * 86_400_000);
    const alertas = await this.prisma.alertaClinico.findMany({
      where: { tipo: { in: ['lab_critico', 'micro_positiva'] }, criadoEm: { gte: desde } },
      select: { criadoEm: true, acusadoEm: true, escaladoEm: true },
    });
    const minutos = alertas.filter((a) => a.acusadoEm).map((a) => (a.acusadoEm!.getTime() - a.criadoEm.getTime()) / 60_000).sort((a, b) => a - b);
    const percentil = (p: number) => (minutos.length ? Math.round(minutos[Math.min(minutos.length - 1, Math.floor(p * minutos.length))]) : null);
    return {
      dias,
      total: alertas.length,
      confirmados: minutos.length,
      porConfirmar: alertas.length - minutos.length,
      escalados: alertas.filter((a) => a.escaladoEm).length,
      minutosAteConfirmacao: { mediana: percentil(0.5), p90: percentil(0.9) },
    };
  }

  async getDoenteIdByAlertaId(id: string): Promise<string> {
    const alerta = await this.prisma.alertaClinico.findUnique({ where: { id }, select: { doenteId: true } });
    if (!alerta) throw new NotFoundException(`Alerta (ID ${id}) não encontrado`);
    return alerta.doenteId;
  }

  // ─── SOS ──────────────────────────────────────────────────────────────────

  async acionarSOS(doenteId: string, acionadoPorId: string) {
    // Carregar dados clínicos contextuais em paralelo
    const [alerta, ultimoSinal, medicacoesAtivas, alergias] = await Promise.all([
      this.prisma.alertaClinico.create({
        data: {
          doenteId,
          tipo: 'sos',
          mensagem: 'EMERGÊNCIA — Botão SOS acionado. Resposta imediata necessária.',
          urgencia: true,
        },
        include: {
          doente: {
            select: {
              id: true, nome: true,
              diagnosticoPrincipal: true,
              cama: { select: { numero: true, quarto: true } },
            },
          },
        },
      }),
      this.prisma.sinalVital.findFirst({
        where: { doenteId },
        orderBy: { data: 'desc' },
        select: { pressaoSistolica: true, pressaoDiastolica: true, pulso: true, saturacaoO2: true, temperatura: true, news2: true, data: true },
      }),
      this.prisma.medicacao.findMany({
        where: { doenteId, ativo: true, deletedAt: null },
        select: { nome: true, dose: true, via: true },
        take: 5,
        orderBy: { iniciadoEm: 'desc' },
      }),
      this.prisma.alergia.findMany({
        where: { doenteId, deletedAt: null },
        select: { alergenio: true, severidade: true },
      }),
    ]);

    const doente = alerta.doente as any;
    const localizacao = doente?.cama
      ? `Quarto ${doente.cama.quarto}, Cama ${doente.cama.numero}`
      : 'Localização desconhecida';
    const titulo = `🚨 SOS — ${doente?.nome ?? 'Doente'} (${localizacao})`;

    // Compor corpo da notificação com contexto clínico
    const linhasContexto: string[] = [];
    if (ultimoSinal) {
      const partes: string[] = [];
      if (ultimoSinal.pressaoSistolica) partes.push(`TA ${ultimoSinal.pressaoSistolica}/${ultimoSinal.pressaoDiastolica ?? '?'}`);
      if (ultimoSinal.pulso) partes.push(`FC ${ultimoSinal.pulso}`);
      if (ultimoSinal.saturacaoO2) partes.push(`SpO₂ ${ultimoSinal.saturacaoO2}%`);
      if (ultimoSinal.news2 != null) partes.push(`NEWS2=${ultimoSinal.news2}`);
      if (partes.length) linhasContexto.push(partes.join(' · '));
    }
    if (alergias.length > 0) {
      linhasContexto.push(`Alergias: ${alergias.map(a => a.alergenio).join(', ')}`);
    }
    if (medicacoesAtivas.length > 0) {
      linhasContexto.push(`Medicações: ${medicacoesAtivas.map(m => m.nome).join(', ')}`);
    }
    const corpo = linhasContexto.length > 0
      ? `EMERGÊNCIA — ${linhasContexto.join(' | ')}`
      : 'EMERGÊNCIA — Resposta imediata necessária.';

    const pushData = {
      doenteId,
      tipo: 'sos',
      alertaId: alerta.id,
      contextoClinico: {
        diagnostico: doente?.diagnosticoPrincipal ?? null,
        news2: ultimoSinal?.news2 ?? null,
        ultimosSinais: ultimoSinal ?? null,
        medicacoesAtivas,
        alergias,
      },
    };

    const notificadosIds = new Set<string>();

    // Encontrar turno actual
    const { tipoTurno, dataHoje, dataFim } = this.turnoAtual();

    // Profissionais atribuídos ao doente no turno actual
    const atribuicoes = await this.prisma.atribuicaoHorarioTurno.findMany({
      where: {
        doenteId,
        horarioTurno: { tipo: tipoTurno as any, data: { gte: dataHoje, lte: dataFim } },
      },
      include: { utilizador: { select: { id: true, role: true, subRole: true } } },
    });

    // Só contas ativas: com o único médico atribuído inativo, tem de se procurar outro.
    const equipa = await equipaAtribuida(this.prisma, doenteId);
    const medicosAtribuidos = equipa.filter((p) => p.role === 'medico');

    if (medicosAtribuidos.length > 0) {
      const ids = medicosAtribuidos.map((p) => p.id);
      ids.forEach(id => notificadosIds.add(id));
      this.notificacoesService.enviarParaUtilizadores(ids, titulo, corpo, pushData)
        .catch((err) => this.logger.warn('Notificação falhou', err?.message ?? String(err)));
    } else {
      // Tentar pelo subRole da especialidade do doente
      const subRoles = [
        ...new Set(atribuicoes.map(a => a.utilizador.subRole).filter(Boolean)),
      ] as string[];

      const candidatos = await this.prisma.horarioTurnoProfissional.findMany({
        where: {
          utilizador: {
            role: 'medico',
            ativo: true,
            ...(subRoles.length > 0 ? { subRole: { in: subRoles } } : {}),
          },
          horarioTurno: { tipo: tipoTurno as any, data: { gte: dataHoje, lte: dataFim } },
        },
        include: { utilizador: { select: { id: true } } },
      });

      // Fallback: qualquer médico de serviço
      const targets =
        candidatos.length > 0
          ? candidatos
          : await this.prisma.horarioTurnoProfissional.findMany({
              where: {
                utilizador: { role: 'medico', ativo: true },
                horarioTurno: { tipo: tipoTurno as any, data: { gte: dataHoje, lte: dataFim } },
              },
              include: { utilizador: { select: { id: true } } },
            });

      // Fallback final: todos os médicos activos
      if (targets.length === 0) {
        const todosMedicos = await this.prisma.utilizador.findMany({
          where: { role: 'medico', ativo: true },
          select: { id: true },
        });
        const novosIds = todosMedicos.map(m => m.id).filter(id => !notificadosIds.has(id));
        novosIds.forEach(id => notificadosIds.add(id));
        this.notificacoesService.enviarParaUtilizadores(novosIds, titulo, corpo, pushData)
          .catch((err) => this.logger.warn('Notificação falhou', err?.message ?? String(err)));
      } else {
        const novosIds = targets.map(t => t.utilizador.id).filter(id => !notificadosIds.has(id));
        novosIds.forEach(id => notificadosIds.add(id));
        this.notificacoesService.enviarParaUtilizadores(novosIds, titulo, corpo, pushData)
          .catch((err) => this.logger.warn('Notificação falhou', err?.message ?? String(err)));
      }
    }

    // Os enfermeiros do doente (menos quem acionou) e sempre a chefia. Os enfermeiros só tinham o
    // aviso em tempo real, que não chega com a aplicação fechada, e a chefia dependia de haver um
    // turno aberto à mão.
    const enfermagem = equipa.filter((p) => p.role === 'enfermeiro' && p.id !== acionadoPorId).map((p) => p.id);
    const restantes = [...new Set([...enfermagem, ...(await chefiaDeServico(this.prisma))])].filter((id) => !notificadosIds.has(id));
    if (restantes.length > 0) {
      this.notificacoesService.enviarParaUtilizadores(restantes, titulo, corpo, pushData)
        .catch((err) => this.logger.warn('Notificação falhou', err?.message ?? String(err)));
    }

    // WebSocket: todos os médicos e enfermeiros ligados recebem o SOS com a localização; o
    // nome só segue para a equipa do doente (ver EventsGateway.emitirAlertaCritico).
    const quarto = (alerta.doente as any)?.cama
      ? `Quarto ${(alerta.doente as any).cama.quarto}, Cama ${(alerta.doente as any).cama.numero}`
      : 'Localização desconhecida';
    await this.gateway.emitirSOS(
      doenteId,
      (alerta.doente as any)?.nome ?? 'Doente',
      quarto,
      acionadoPorId,
      alerta.id,
    );

    return alerta;
  }

  /**
   * "Eu respondo" — UX-11: quem acusa um alerta crítico fica registado, e a equipa vê-o em tempo
   * real (o banner dos outros passa a dizer quem respondeu, em vez de desaparecer ao fim de 30 s
   * sem ninguém saber se alguém foi).
   */
  async acusar(id: string, utilizadorId: string) {
    const r = await this.prisma.alertaClinico.update({
      where: { id },
      data: { acusadoPorId: utilizadorId, acusadoEm: new Date(), lido: true },
      include: { acusadoPor: { select: { id: true, nome: true } } },
    });
    this.gateway.emitirAlertaRespondido({ alertaId: r.id, doenteId: r.doenteId, porNome: r.acusadoPor?.nome ?? null });
    return r;
  }

  // ─── helpers ──────────────────────────────────────────────────────────────

  /** UX-12: a regra do turno está em libs/shared (turnos.ts) — ver common/clinico/turno-em-curso.ts. */
  private turnoAtual() {
    const t = turnoEmCurso();
    return { tipoTurno: t.tipo, dataHoje: t.data.gte, dataFim: t.data.lte };
  }
}
