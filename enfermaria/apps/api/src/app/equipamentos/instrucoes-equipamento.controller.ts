import {
  BadRequestException, Body, Controller, Delete, Get, Param, Post, Put, Request, Res, UploadedFile, UseGuards, UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import { memoryStorage } from 'multer';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import type { PedidoAutenticado } from '../auth/pedido-autenticado';
import { AdicionarVideoDto, GuardarInstrucoesDto } from './dto/instrucoes-equipamento.dto';
import { InstrucoesEquipamentoService, MAX_VIDEO_BYTES, TIPOS_VIDEO } from './instrucoes-equipamento.service';

/** Vê as instruções quem vê os equipamentos; altera-as quem os edita (operacional e TI). */
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('equipamentos')
export class InstrucoesEquipamentoController {
  constructor(private readonly service: InstrucoesEquipamentoService) {}

  @Get(':id/instrucoes')
  @Roles('operacional', 'ti', 'direcao', 'administrativo', 'enfermeiro', 'medico')
  obter(@Param('id') id: string) {
    return this.service.obter(id);
  }

  @Put(':id/instrucoes')
  @Roles('operacional', 'ti')
  guardar(@Param('id') id: string, @Body() dto: GuardarInstrucoesDto, @Request() req: PedidoAutenticado) {
    return this.service.guardarTexto(id, dto.texto, req.user.sub);
  }

  @Post(':id/videos')
  @Roles('operacional', 'ti')
  @UseInterceptors(
    FileInterceptor('file', {
      storage: memoryStorage(),
      limits: { fileSize: MAX_VIDEO_BYTES, files: 1 },
      fileFilter: (_req, file, cb) => {
        if ((TIPOS_VIDEO as string[]).includes(file.mimetype)) cb(null, true);
        else cb(new BadRequestException('Só são aceites vídeos MP4 ou WebM'), false);
      },
    }),
  )
  adicionarVideo(
    @Param('id') id: string,
    @UploadedFile() file: Express.Multer.File | undefined,
    @Body() dto: AdicionarVideoDto,
    @Request() req: PedidoAutenticado,
  ) {
    if (!file) throw new BadRequestException('Escolha um vídeo');
    return this.service.adicionarVideo(id, dto.titulo, file.buffer, req.user.sub);
  }

  // O vídeo só sai pela API, com sessão e papel verificados; o ficheiro nunca tem um URL público.
  @Get('videos/:videoId')
  @Roles('operacional', 'ti', 'direcao', 'administrativo', 'enfermeiro', 'medico')
  async verVideo(@Param('videoId') videoId: string, @Res() res: Response) {
    const { conteudo, mimeType } = await this.service.conteudoVideo(videoId);
    res.setHeader('Content-Type', mimeType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
    res.setHeader('Cache-Control', 'private, no-store');
    res.send(conteudo);
  }

  @Delete('videos/:videoId')
  @Roles('operacional', 'ti')
  removerVideo(@Param('videoId') videoId: string) {
    return this.service.removerVideo(videoId);
  }
}
