import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

import { chefiaDeServico, equipaAtribuida } from '../common/clinico/equipa-alerta';
interface ExpoPushMessage {
  to: string;
  title: string;
  body: string;
  data?: Record<string, any>;
}

// Simple circuit breaker: after 3 consecutive failures, skip push for 60 s
class PushCircuitBreaker {
  private failures = 0;
  private openUntil = 0;
  private readonly threshold = 3;
  private readonly cooldownMs = 60_000;

  isOpen(): boolean {
    if (Date.now() < this.openUntil) return true;
    if (this.openUntil > 0) { this.failures = 0; this.openUntil = 0; } // half-open reset
    return false;
  }

  recordSuccess() { this.failures = 0; }

  recordFailure() {
    this.failures += 1;
    if (this.failures >= this.threshold) this.openUntil = Date.now() + this.cooldownMs;
  }
}

/**
 * SEC-18 — o push sai do hospital (Expo, Apple, Google) e aparece no ecrã bloqueado. Por
 * omissão leva só um aviso genérico; o conteúdo completo fica na notificação dentro da app.
 * `PUSH_CONTEUDO_COMPLETO=true` repõe o texto completo — só com DPA/SCC documentados
 * (docs/SUBPROCESSADORES.md).
 */
export function conteudoPush(titulo: string, corpo: string): { title: string; body: string } {
  if (process.env['PUSH_CONTEUDO_COMPLETO'] === 'true') return { title: titulo, body: corpo };
  return { title: 'CuraSphere', body: 'Tem uma nova notificação — abra a aplicação para a ver.' };
}

@Injectable()
export class NotificacoesService {
  private readonly logger = new Logger(NotificacoesService.name);
  private readonly pushCB = new PushCircuitBreaker();

  constructor(private readonly prisma: PrismaService) {}

  async registarToken(utilizadorId: string, token: string, plataforma: string) {
    return this.prisma.dispositivoToken.upsert({
      where: { token },
      update: { utilizadorId, plataforma },
      create: { utilizadorId, token, plataforma },
    });
  }

  async enviarParaUtilizador(utilizadorId: string, titulo: string, corpo: string, data?: Record<string, any>): Promise<void> {
    // Persistir in-app
    await this.prisma.notificacaoInApp.create({
      data: { utilizadorId, titulo, corpo, dadosExtra: data ?? undefined },
    }).catch((err) => this.logger.warn('Notificação falhou', err?.message ?? String(err)));

    // Push via Expo
    const dispositivos = await this.prisma.dispositivoToken.findMany({ where: { utilizadorId } });
    if (dispositivos.length === 0) return;

    const mensagens: ExpoPushMessage[] = dispositivos.map((d) => ({
      to: d.token,
      // SEC-18: o Expo Push (EUA) passa pela Apple e pela Google e aparece no ecrã bloqueado —
      // o texto vai genérico e o conteúdo (com nomes de doentes) lê-se dentro da app.
      ...conteudoPush(titulo, corpo),
      data,
    }));

    if (this.pushCB.isOpen()) {
      this.logger.warn('Push circuit breaker aberto — notificação ignorada');
      return;
    }

    const ctrl1 = new AbortController();
    const t1 = setTimeout(() => ctrl1.abort(), 5000);
    fetch('https://exp.host/--/api/v2/push/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(mensagens),
      signal: ctrl1.signal,
    })
      .then(() => this.pushCB.recordSuccess())
      .catch((err) => {
        this.pushCB.recordFailure();
        this.logger.warn('Notificação push falhou', err?.message ?? String(err));
      })
      .finally(() => clearTimeout(t1));
  }

  async listar(utilizadorId: string, page = 1, limit = 30) {
    const [total, notificacoes] = await Promise.all([
      this.prisma.notificacaoInApp.count({ where: { utilizadorId } }),
      this.prisma.notificacaoInApp.findMany({
        where: { utilizadorId },
        orderBy: { criadaEm: 'desc' },
        take: limit,
        skip: (page - 1) * limit,
      }),
    ]);
    const naoLidas = await this.prisma.notificacaoInApp.count({ where: { utilizadorId, lida: false } });
    // UX-11: tipo, nível e doente à superfície (vêm em dadosExtra), para o sino e a página.
    const comNivel = notificacoes.map((n) => {
      const extra = (n.dadosExtra ?? {}) as Record<string, unknown>;
      const tipo = typeof extra['tipo'] === 'string' ? (extra['tipo'] as string) : undefined;
      const nivel = typeof extra['nivel'] === 'string' ? extra['nivel'] : tipo === 'sos' || tipo === 'sepsis' ? 'critico' : 'informativo';
      return { ...n, tipo, nivel, doenteId: typeof extra['doenteId'] === 'string' ? extra['doenteId'] : undefined };
    });
    return { total, naoLidas, pagina: page, totalPaginas: Math.ceil(total / limit), notificacoes: comNivel };
  }

  async marcarLida(id: string, utilizadorId: string) {
    return this.prisma.notificacaoInApp.updateMany({
      where: { id, utilizadorId },
      data: { lida: true, lidaEm: new Date() },
    });
  }

  async marcarTodasLidas(utilizadorId: string) {
    return this.prisma.notificacaoInApp.updateMany({
      where: { utilizadorId, lida: false },
      data: { lida: true, lidaEm: new Date() },
    });
  }

  async contarNaoLidas(utilizadorId: string) {
    return this.prisma.notificacaoInApp.count({ where: { utilizadorId, lida: false } });
  }

  async enviarParaUtilizadores(ids: string[], titulo: string, corpo: string, data?: Record<string, any>): Promise<void> {
    if (ids.length === 0) return;
    const tokens = await this.prisma.dispositivoToken.findMany({ where: { utilizadorId: { in: ids } } });
    await Promise.all(ids.map((id) =>
      this.prisma.notificacaoInApp.create({
        data: { utilizadorId: id, titulo, corpo, dadosExtra: (data ?? null) as any },
      }).catch((err) => this.logger.warn('Notificação in-app falhou', err?.message ?? String(err))),
    ));
    if (tokens.length === 0) return;

    const mensagens: ExpoPushMessage[] = tokens.map((d) => ({
      to: d.token,
      // SEC-18: o Expo Push (EUA) passa pela Apple e pela Google e aparece no ecrã bloqueado —
      // o texto vai genérico e o conteúdo (com nomes de doentes) lê-se dentro da app.
      ...conteudoPush(titulo, corpo),
      data,
    }));

    if (this.pushCB.isOpen()) {
      this.logger.warn('Push circuit breaker aberto — notificação ignorada');
      return;
    }

    const ctrl2 = new AbortController();
    const t2 = setTimeout(() => ctrl2.abort(), 5000);
    fetch('https://exp.host/--/api/v2/push/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(mensagens),
      signal: ctrl2.signal,
    })
      .then(() => this.pushCB.recordSuccess())
      .catch((err) => {
        this.pushCB.recordFailure();
        this.logger.warn('Notificação push falhou', err?.message ?? String(err));
      })
      .finally(() => clearTimeout(t2));
  }

  async enviarParaRole(role: string, titulo: string, corpo: string, data?: Record<string, any>): Promise<void> {
    const utilizadores = await this.prisma.utilizador.findMany({
      where: { role, ativo: true },
      select: { id: true },
    });
    await Promise.all(utilizadores.map((u) => this.enviarParaUtilizador(u.id, titulo, corpo, data)));
  }

  /**
   * Quem deve receber um alerta clínico deste doente. Um alerta sem destinatário é um alerta
   * perdido, e um alerta que não chega à enfermagem também pode sê-lo:
   *  1. os enfermeiros e médicos atribuídos agora (pela escala ou pelo turno aberto à mão);
   *  2. se nenhum deles for enfermeiro, também a chefia;
   *  3. se não houver mais ninguém, quem já esteve atribuído ao doente.
   * Só contam as contas ativas, e verifica-se em cada passo: se a única pessoa atribuída tiver a
   * conta inativa, passa-se ao seguinte.
   */
  private async destinatariosDoDoente(doenteId: string): Promise<string[]> {
    const equipa = await equipaAtribuida(this.prisma, doenteId);
    const ids = new Set(equipa.map((p) => p.id));
    if (!equipa.some((p) => p.role === 'enfermeiro')) {
      (await chefiaDeServico(this.prisma)).forEach((id) => ids.add(id));
    }
    if (ids.size === 0) {
      const anteriores = await this.prisma.atribuicaoDoente.findMany({
        where: { doenteId, enfermeiro: { ativo: true } },
        select: { enfermeiroId: true },
      });
      anteriores.forEach((a) => ids.add(a.enfermeiroId));
    }
    return [...ids];
  }

  /**
   * UX-11: a notificação leva o tipo e o NÍVEL (crítico / aviso / informativo) e o doente — o
   * sino só tocava e destacava "críticos" por um `tipo` que nunca era enviado, e o clique não
   * sabia para onde ir.
   */
  async enviarParaDoente(doenteId: string, titulo: string, corpo: string, extra: { tipo?: string; severidade?: number } = {}): Promise<void> {
    const ids = await this.destinatariosDoDoente(doenteId);
    if (ids.length === 0) {
      // Visível nos logs: um alerta clínico que não chegou a ninguém é um incidente.
      this.logger.error(`Alerta do doente ${doenteId} sem destinatários — "${titulo}"`);
      return;
    }
    const nivel = (extra.severidade ?? 1) >= 3 ? 'critico' : (extra.severidade ?? 1) >= 2 ? 'aviso' : 'informativo';
    await Promise.all(ids.map((id) => this.enviarParaUtilizador(id, titulo, corpo, { doenteId, ...(extra.tipo ? { tipo: extra.tipo } : {}), nivel })));
  }
}
