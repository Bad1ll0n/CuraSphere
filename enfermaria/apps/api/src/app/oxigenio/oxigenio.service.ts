import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import type { PrescreverOxigenioDto } from './dto/oxigenio.dto';

/**
 * CLI-06 — oxigenoterapia com alvo de SpO₂ (BTS 2017). Antes o O₂ era só um "sim/não" nos sinais
 * vitais: sem dispositivo, débito nem alvo — e o NEWS2 pontuava sempre na escala 1, o que num
 * doente com DPOC hipercápnico (alvo 88–92 %) gera alarmes falsos permanentes. Agora o alvo é
 * prescrito; com 88–92 % o NEWS2 passa à escala 2 (BE-22). Mudar de débito = nova prescrição.
 */
@Injectable()
export class OxigenioService {
  constructor(private readonly prisma: PrismaService) {}

  async prescrever(dto: PrescreverOxigenioDto, medicoId: string, agora: Date = new Date()) {
    // Uma só prescrição ativa: a nova substitui a anterior (mudança de débito ou de alvo).
    await this.prisma.prescricaoOxigenio.updateMany({
      where: { doenteId: dto.doenteId, terminadaEm: null },
      data: { terminadaEm: agora, motivoFim: 'Substituída por nova prescrição' },
    });
    return this.prisma.prescricaoOxigenio.create({
      data: { doenteId: dto.doenteId, dispositivo: dto.dispositivo, debito: dto.debito.trim(), alvo: dto.alvo, prescritaPorId: medicoId, iniciadaEm: agora },
    });
  }

  listarPorDoente(doenteId: string) {
    return this.prisma.prescricaoOxigenio.findMany({
      where: { doenteId },
      orderBy: { iniciadaEm: 'desc' },
      take: 10,
      include: { prescritaPor: { select: { nome: true } } },
    });
  }

  async terminar(id: string, motivo: string, agora: Date = new Date()) {
    const p = await this.prisma.prescricaoOxigenio.findUnique({ where: { id } });
    if (!p) throw new NotFoundException('Prescrição de oxigénio não encontrada');
    if (p.terminadaEm) throw new ConflictException('Esta prescrição já terminou.');
    return this.prisma.prescricaoOxigenio.update({ where: { id }, data: { terminadaEm: agora, motivoFim: motivo.trim() } });
  }
}
