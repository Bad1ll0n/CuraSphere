import { Controller, Get, Post, Body, Param, UseGuards, Request, Res } from '@nestjs/common';
import type { Response } from 'express';
import { TurnosService } from './turnos.service';
import { PdfService } from '../common/infra/pdf.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles, QualquerProfissional } from '../auth/roles.decorator';
import { TipoTurno } from '../common/infra/enums';
import { CheckInDto } from './dto/check-in.dto';
import { NotaTurnoDto } from './dto/nota-turno.dto';
import { CriarTurnoDto } from './dto/criar-turno.dto';
import { AtribuirDoentesTurnoDto } from './dto/atribuir-doentes-turno.dto';
import { AcessoDoenteIsento } from '../doentes/acesso-doente.decorator';
import type { PedidoAutenticado } from '../auth/pedido-autenticado';

@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('turnos')
export class TurnosController {
  constructor(
    private readonly turnosService: TurnosService,
    private readonly pdfService: PdfService,
  ) {}

  @QualquerProfissional()
  @Get('ativo')
  turnoAtivo() {
    return this.turnosService.turnoAtivo();
  }

  @QualquerProfissional()
  @Get('passagem-turno')
  passagemTurno(@Request() req: PedidoAutenticado) {
    return this.turnosService.passagemTurno(req.user.sub);
  }

  @QualquerProfissional()
  @Post('check-in')
  checkIn(
    @Request() req: PedidoAutenticado,
    @Body() dto: CheckInDto = {},
  ) {
    const ip = req.ip ?? ''; // SEC-08: o cabeçalho é falsificável; o req.ip vem do trust proxy
    return this.turnosService.checkIn(req.user.sub, {
      lat: dto.lat,
      lon: dto.lon,
      ip,
    });
  }

  @QualquerProfissional()
  @Post('iniciar-passagem')
  iniciarPassagem(@Request() req: PedidoAutenticado) {
    return this.turnosService.iniciarPassagem(req.user.sub);
  }

  @QualquerProfissional()
  @Post('confirmar-passagem')
  confirmarPassagem(@Request() req: PedidoAutenticado) {
    return this.turnosService.confirmarPassagemTurno(req.user.sub);
  }

  @Roles('enfermeiro', 'direcao', 'ti')
  @Get('ativo/inatividade')
  inatividade() {
    return this.turnosService.inatividade();
  }

  @Roles('enfermeiro')
  @AcessoDoenteIsento('atribuição: é o ato que cria a relação do profissional com o doente')
  @Post(':id/atribuir-doentes')
  atribuirDoentes(
    @Param('id') turnoId: string,
    @Body() dto: AtribuirDoentesTurnoDto,
  ) {
    return this.turnosService.atribuirDoentes(turnoId, dto.atribuicoes);
  }

  @QualquerProfissional()
  @Post('nota')
  adicionarNota(
    @Body() dto: NotaTurnoDto,
    @Request() req: PedidoAutenticado,
  ) {
    return this.turnosService.adicionarNota({ ...dto, autorId: req.user.sub });
  }

  @Roles('enfermeiro', 'administrativo')
  @Post()
  criar(@Body() dto: CriarTurnoDto) {
    return this.turnosService.criar({ ...dto, tipo: dto.tipo as TipoTurno, dataInicio: new Date(dto.dataInicio), dataFim: new Date(dto.dataFim) });
  }

  @QualquerProfissional()
  @Get(':id/relatorio/pdf')
  async pdfRelatorio(@Param('id') turnoId: string, @Res() res: Response) {
    const buffer = await this.pdfService.gerarRelatorioTurno(turnoId);
    res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="turno-${turnoId}.pdf"` });
    res.send(buffer);
  }
}
