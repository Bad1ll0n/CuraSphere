import { Body, Controller, Get, Param, Post, Request, UseGuards } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import type { PedidoAutenticado } from '../auth/pedido-autenticado';
import { AcessoDoentePor } from '../doentes/acesso-doente.decorator';
import { OxigenioService } from './oxigenio.service';
import { PrescreverOxigenioDto, TerminarOxigenioDto } from './dto/oxigenio.dto';

/** CLI-06 — oxigenoterapia com alvo de SpO₂. */
@ApiTags('oxigenio')
@UseGuards(JwtAuthGuard, RolesGuard)
@AcessoDoentePor('prescricaoOxigenio')
@Controller('oxigenio')
export class OxigenioController {
  constructor(private readonly service: OxigenioService) {}

  @Roles('medico')
  @Post()
  prescrever(@Body() dto: PrescreverOxigenioDto, @Request() req: PedidoAutenticado) {
    return this.service.prescrever(dto, req.user.sub);
  }

  @Roles('medico', 'enfermeiro')
  @Get('doente/:doenteId')
  listar(@Param('doenteId') doenteId: string) {
    return this.service.listarPorDoente(doenteId);
  }

  /** Suspender o O₂ (desmame) — médico ou enfermeiro, com motivo. */
  @Roles('medico', 'enfermeiro')
  @Post(':id/terminar')
  terminar(@Param('id') id: string, @Body() dto: TerminarOxigenioDto) {
    return this.service.terminar(id, dto.motivo);
  }
}
