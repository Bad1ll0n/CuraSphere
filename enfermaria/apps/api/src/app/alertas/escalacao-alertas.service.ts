import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { PrismaService } from '../prisma/prisma.service';
import { AlertasService } from './alertas.service';
import { chefiaDeServico } from '../common/clinico/equipa-alerta';

/**
 * ARQ-06 — escalação de alertas urgentes sem resposta há mais de 30 min ao chefe de turno.
 * É uma regra determinística de segurança clínica, sem IA: vivia no serviço de IA e por isso
 * parecia depender dela. Corre sempre, esteja a IA ligada ou não.
 */
@Injectable()
export class EscalacaoAlertasService {
  private readonly logger = new Logger(EscalacaoAlertasService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly alertasService: AlertasService,
  ) {}

  @Cron('*/15 * * * *')
  async escalarAlertasNaoRespondidos(): Promise<void> {
    if (!(await this.prisma.tryBecomeLeader('escalar-alertas', 720_000))) return; // 12min < 15min

    const limite = new Date(Date.now() - 30 * 60_000);

    const alertas = await this.prisma.alertaClinico.findMany({
      where: {
        urgencia: true,
        lido: false,
        escaladoEm: null,
        criadoEm: { lte: limite },
        // CLI-01: os resultados críticos do laboratório também sobem à chefia sem confirmação.
        tipo: { in: ['news2_critico', 'sepsis', 'sos', 'ia_watchdog', 'lab_critico', 'micro_positiva'] },
      },
      include: {
        doente: {
          select: {
            id: true,
            nome: true,
            cama: { select: { numero: true, quarto: true } },
          },
        },
      },
    });

    if (alertas.length === 0) return;

    // Sem turno aberto à mão (hospitais que só usam a escala), ninguém da chefia era avisado.
    const chefia = await chefiaDeServico(this.prisma);
    if (chefia.length === 0) this.logger.error('Escalação de alertas sem chefia para avisar');

    for (const alerta of alertas) {
      await this.prisma.alertaClinico.update({
        where: { id: alerta.id },
        data: { escaladoEm: new Date() },
      });

      const d = alerta.doente as any;
      const localizacao = d?.cama ? `Quarto ${d.cama.quarto}, Cama ${d.cama.numero}` : '';
      const mensagem = `⬆️ ESCALAÇÃO: Alerta urgente sem resposta há >30min — ${d?.nome ?? 'Doente'} ${localizacao}`.trim();

      await this.alertasService.criarAlerta(d.id, 'escalacao_automatica', mensagem);

      for (const utilizadorId of chefia) {
        await this.prisma.notificacaoInApp.create({
          data: {
            utilizadorId,
            titulo: '⬆️ Escalação Automática',
            corpo: mensagem,
            dadosExtra: { tipo: 'escalacao' },
          },
        }).catch((err) => this.logger.error('Aviso de escalação à chefia falhou', err?.message ?? String(err)));
      }

      this.logger.warn(`Escalação automática: doente ${d?.id}, alerta ${alerta.id}`);
    }
  }
}
