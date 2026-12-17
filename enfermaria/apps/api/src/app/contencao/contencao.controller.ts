import { Body, Controller, Get, Param, Post, Request, UseGuards } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import type { PedidoAutenticado } from '../auth/pedido-autenticado';
import { AcessoDoentePor } from '../doentes/acesso-doente.decorator';
import { ContencaoService } from './contencao.service';
import { PrescreverContencaoDto, RegistarVigilanciaDto, RenovarContencaoDto, TerminarContencaoDto } from './dto/contencao.dto';

/** CLI-08 — contenção: prescrição médica, vigilância de enfermagem, reavaliação e fim. */
@ApiTags('contencoes')
@UseGuards(JwtAuthGuard, RolesGuard)
@AcessoDoentePor('contencao')
@Controller('contencoes')
export class ContencaoController {
  constructor(private readonly service: ContencaoService) {}

  @Roles('medico')
  @Post()
  prescrever(@Body() dto: PrescreverContencaoDto, @Request() req: PedidoAutenticado) {
    return this.service.prescrever(dto, req.user.sub);
  }

  @Roles('medico', 'enfermeiro', 'auxiliar')
  @Get('doente/:doenteId')
  listar(@Param('doenteId') doenteId: string) {
    return this.service.listarPorDoente(doenteId);
  }

  @Roles('enfermeiro', 'medico')
  @Post(':id/vigilancia')
  vigilancia(@Param('id') id: string, @Body() dto: RegistarVigilanciaDto, @Request() req: PedidoAutenticado) {
    return this.service.registarVigilancia(id, dto, req.user.sub);
  }

  /** Só o médico renova, e só com reavaliação. */
  @Roles('medico')
  @Post(':id/renovar')
  renovar(@Param('id') id: string, @Body() dto: RenovarContencaoDto, @Request() req: PedidoAutenticado) {
    return this.service.renovar(id, dto, req.user.sub);
  }

  /** Retirar a contenção é sempre possível — médico ou enfermeiro. */
  @Roles('medico', 'enfermeiro')
  @Post(':id/terminar')
  terminar(@Param('id') id: string, @Body() dto: TerminarContencaoDto, @Request() req: PedidoAutenticado) {
    return this.service.terminar(id, dto.motivo, req.user.sub);
  }
}
