import { Controller, Get, Post, Body, Param, UseGuards, Request } from '@nestjs/common';
import { DietasService } from './dietas.service';
import { DoenteService } from '../doentes/doentes.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles, QualquerProfissional } from '../auth/roles.decorator';
import { PrescreverDietaDto } from './dto/prescrever-dieta.dto';
import type { PedidoAutenticado } from '../auth/pedido-autenticado';

@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('dietas')
export class DietasController {
  constructor(
    private readonly service: DietasService,
    private readonly doenteService: DoenteService,
  ) {}

  @Roles('medico', 'enfermeiro')
  @Post()
  prescrever(
    @Body() dto: PrescreverDietaDto,
    @Request() req: PedidoAutenticado,
  ) {
    return this.service.prescrever({ ...dto, criadaPorId: req.user.sub });
  }

  @QualquerProfissional()
  @Get('doente/:doenteId')
  async dietaAtual(@Param('doenteId') doenteId: string, @Request() req: PedidoAutenticado) {
    await this.doenteService.assertAcessoDoente(req.user.sub, req.user.role, doenteId);
    return this.service.dietaAtual(doenteId);
  }

  @QualquerProfissional()
  @Get('doente/:doenteId/historico')
  async historico(@Param('doenteId') doenteId: string, @Request() req: PedidoAutenticado) {
    await this.doenteService.assertAcessoDoente(req.user.sub, req.user.role, doenteId);
    return this.service.historico(doenteId);
  }

  @Roles('medico', 'enfermeiro', 'auxiliar', 'administrativo', 'operacional')
  @Get('hoje')
  dietasHoje() {
    return this.service.dietasHoje();
  }
}
