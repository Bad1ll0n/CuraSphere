import { randomUUID } from 'node:crypto';
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { StorageService } from '../common/infra/storage.service';

/** O nginx aceita 50 MB por pedido, e o pedido inclui mais do que o ficheiro. */
export const MAX_VIDEO_BYTES = 48 * 1024 * 1024;
export const MAX_VIDEOS = 10;
const EXTENSAO = { 'video/mp4': 'mp4', 'video/webm': 'webm' } as const;
export type TipoVideo = keyof typeof EXTENSAO;
export const TIPOS_VIDEO = Object.keys(EXTENSAO) as TipoVideo[];

/** O formato pelo conteúdo: o tipo e a extensão que o browser envia podem ser falsos. */
export function detetarTipoVideo(b: Buffer): TipoVideo | null {
  if (b.length < 12) return null;
  if (b.toString('latin1', 4, 8) === 'ftyp') return 'video/mp4';
  // EBML é também o contentor do Matroska; o WebM declara-se no cabeçalho.
  if (b.readUInt32BE(0) === 0x1a45dfa3 && b.subarray(0, 64).includes('webm')) return 'video/webm';
  return null;
}

const VIDEO_PUBLICO = { id: true, titulo: true, mimeType: true, tamanhoBytes: true, criadoEm: true } as const;

/** Como se utiliza cada equipamento: um texto e vídeos, mostrados no popup "Instruções". */
@Injectable()
export class InstrucoesEquipamentoService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
  ) {}

  async obter(equipamentoId: string) {
    const e = await this.prisma.equipamento.findUnique({
      where: { id: equipamentoId },
      select: {
        id: true, nome: true, instrucoes: true, instrucoesAtualizadasEm: true,
        instrucoesAtualizadasPor: { select: { nome: true } },
        videos: { select: VIDEO_PUBLICO, orderBy: { criadoEm: 'asc' } },
      },
    });
    if (!e) throw new NotFoundException(`Equipamento (ID ${equipamentoId}) não encontrado`);
    return e;
  }

  async guardarTexto(equipamentoId: string, texto: string, utilizadorId: string) {
    await this.exigirEquipamento(equipamentoId);
    await this.prisma.equipamento.update({
      where: { id: equipamentoId },
      data: { instrucoes: texto.trim() || null, instrucoesAtualizadasEm: new Date(), instrucoesAtualizadasPorId: utilizadorId },
    });
    return this.obter(equipamentoId);
  }

  async adicionarVideo(equipamentoId: string, titulo: string, conteudo: Buffer, utilizadorId: string) {
    const mimeType = detetarTipoVideo(conteudo);
    if (!mimeType) throw new BadRequestException('O ficheiro não é um vídeo MP4 ou WebM válido');
    await this.exigirEquipamento(equipamentoId);
    if ((await this.prisma.videoEquipamento.count({ where: { equipamentoId } })) >= MAX_VIDEOS) {
      throw new BadRequestException(`Cada equipamento pode ter até ${MAX_VIDEOS} vídeos`);
    }
    const storageKey = `equipamentos/${equipamentoId}/${randomUUID()}.${EXTENSAO[mimeType]}`;
    await this.storage.upload(conteudo, storageKey, mimeType);
    try {
      return await this.prisma.videoEquipamento.create({
        data: { equipamentoId, titulo, mimeType, tamanhoBytes: conteudo.length, storageKey, criadoPorId: utilizadorId },
        select: VIDEO_PUBLICO,
      });
    } catch (erro) {
      await this.storage.delete(storageKey); // sem registo, ninguém voltaria a encontrar o ficheiro
      throw erro;
    }
  }

  async conteudoVideo(videoId: string) {
    const video = await this.prisma.videoEquipamento.findUnique({ where: { id: videoId }, select: { storageKey: true, mimeType: true } });
    if (!video) throw new NotFoundException('Vídeo não encontrado');
    const conteudo = await this.storage.getBuffer(video.storageKey);
    if (!conteudo) throw new NotFoundException('Ficheiro do vídeo indisponível');
    return { conteudo, mimeType: video.mimeType };
  }

  async removerVideo(videoId: string) {
    const video = await this.prisma.videoEquipamento.findUnique({ where: { id: videoId }, select: { storageKey: true } });
    if (!video) throw new NotFoundException('Vídeo não encontrado');
    // Primeiro o registo: se o ficheiro falhar a apagar, não fica no popup um vídeo que não abre.
    await this.prisma.videoEquipamento.delete({ where: { id: videoId } });
    await this.storage.delete(video.storageKey);
    return { removido: true };
  }

  private async exigirEquipamento(id: string) {
    const e = await this.prisma.equipamento.findUnique({ where: { id }, select: { id: true } });
    if (!e) throw new NotFoundException(`Equipamento (ID ${id}) não encontrado`);
  }
}
