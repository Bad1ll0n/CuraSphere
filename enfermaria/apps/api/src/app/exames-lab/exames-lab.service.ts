import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { EventsGateway } from '../gateway/events.gateway';
import { CriarResultadoDto } from './dto/criar-resultado.dto';
import { AlertasService } from '../alertas/alertas.service';
import { avaliarResultadoNumerico } from './resultado-critico';

@Injectable()
export class ExamesLabService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly gateway: EventsGateway,
    private readonly alertas: AlertasService,
  ) {}

  async listarPorDoente(doenteId: string, painel?: string) {
    const doente = await this.prisma.doente.findUnique({ where: { id: doenteId }, select: { id: true } });
    if (!doente) throw new NotFoundException('Doente não encontrado');

    return this.prisma.resultadoAnalise.findMany({
      where: { doenteId, ...(painel ? { painel } : {}) },
      orderBy: { registadoEm: 'desc' },
      take: 100,
      include: {
        registadoPor: { select: { nome: true, role: true } },
      },
    });
  }

  async criar(dto: CriarResultadoDto, registadoPorId: string, alertar = true) {
    const doente = await this.prisma.doente.findUnique({ where: { id: dto.doenteId }, select: { id: true } });
    if (!doente) throw new NotFoundException('Doente não encontrado');

    const alterado = dto.alterado ?? (
      dto.refMin != null && dto.refMax != null
        ? dto.valor < dto.refMin || dto.valor > dto.refMax
        : false
    );

    // CLI-01: crítico se quem regista o marca OU pela regra determinística (limites por analito).
    const regra = avaliarResultadoNumerico({ parametro: dto.parametro, valor: dto.valor, unidade: dto.unidade });
    const critico = dto.critico === true || regra.critico;

    const resultado = await this.prisma.resultadoAnalise.create({
      data: {
        doenteId: dto.doenteId,
        parametro: dto.parametro,
        valor: dto.valor,
        unidade: dto.unidade,
        refMin: dto.refMin,
        refMax: dto.refMax,
        alterado,
        critico,
        painel: dto.painel,
        observacoes: dto.observacoes,
        registadoPorId,
      },
      include: {
        registadoPor: { select: { nome: true, role: true } },
      },
    });

    if (resultado.critico) {
      this.gateway.server?.to(`doente:${dto.doenteId}`).emit('resultado-critico', {
        parametro: resultado.parametro,
        valor: resultado.valor,
        unidade: resultado.unidade,
        critico: true,
      });
      // Antes só o via quem tinha a ficha aberta: agora é um alerta à equipa, por confirmar e escalado.
      if (alertar) await this.alertas.alertarResultadosCriticos(dto.doenteId, [itemCritico(resultado, regra.motivo)]);
    }

    return resultado;
  }

  /** Um alerta por doente com todos os críticos do lote (e não um por resultado). */
  async criarLote(resultados: CriarResultadoDto[], registadoPorId: string) {
    const criados = [];
    for (const r of resultados) criados.push({ r: await this.criar(r, registadoPorId, false), motivo: avaliarResultadoNumerico(r).motivo });
    const porDoente = new Map<string, ReturnType<typeof itemCritico>[]>();
    for (const { r, motivo } of criados.filter((c) => c.r.critico)) {
      porDoente.set(r.doenteId, [...(porDoente.get(r.doenteId) ?? []), itemCritico(r, motivo)]);
    }
    for (const [doenteId, itens] of porDoente) await this.alertas.alertarResultadosCriticos(doenteId, itens);
    return criados.map((c) => c.r);
  }

  async obterResumo(doenteId: string) {
    const todos = await this.prisma.resultadoAnalise.findMany({
      where: { doenteId },
      orderBy: { registadoEm: 'desc' },
      take: 200,
    });

    const paineis = [...new Set(todos.map(r => r.painel).filter(Boolean))];
    const criticos = todos.filter(r => r.critico);
    const alterados = todos.filter(r => r.alterado && !r.critico);

    return {
      totalResultados: todos.length,
      paineis,
      criticos: criticos.slice(0, 10),
      alterados: alterados.slice(0, 10),
      ultimoRegisto: todos[0]?.registadoEm ?? null,
    };
  }
}

function itemCritico(r: { parametro: string; valor: number | null; valorTexto?: string | null; unidade: string }, motivo?: string) {
  return { parametro: r.parametro, resultado: r.valorTexto ?? `${r.valor} ${r.unidade}`, motivo: motivo ?? 'marcado como crítico por quem registou' };
}
