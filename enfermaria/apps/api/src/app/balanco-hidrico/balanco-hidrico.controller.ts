import { Controller, Get, Post, Delete, Body, Param, Query, UseGuards, Request } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles, QualquerProfissional } from '../auth/roles.decorator';
import { DoenteService } from '../doentes/doentes.service';
import { BalancoHidricoService } from './balanco-hidrico.service';
import { RegistarBalancoDto } from './dto/registar-balanco.dto';
import { AcessoDoentePor } from '../doentes/acesso-doente.decorator';
import { MotivoRemocaoDto } from '../common/dto/motivo-remocao.dto';
import type { PedidoAutenticado } from '../auth/pedido-autenticado';

@UseGuards(JwtAuthGuard, RolesGuard)
@AcessoDoentePor('balancoHidrico')
@Controller('balanco-hidrico')
export class BalancoHidricoController {
  constructor(
    private readonly service: BalancoHidricoService,
    private readonly doenteService: DoenteService,
  ) {}

  @Roles('medico', 'enfermeiro', 'auxiliar', 'tecnico_saude', 'chefe_enfermeiros')
  @Post(':doenteId')
  async registar(
    @Param('doenteId') doenteId: string,
    @Body() dto: RegistarBalancoDto,
    @Request() req: PedidoAutenticado,
  ) {
    await this.doenteService.assertAcessoDoente(req.user.sub, req.user.role, doenteId);
    return this.service.registar(doenteId, dto, req.user.sub, req.user.role);
  }

  @QualquerProfissional()
  @Get(':doenteId')
  async listar(
    @Param('doenteId') doenteId: string,
    @Query('data') data: string,
    @Request() req: PedidoAutenticado,
  ) {
    await this.doenteService.assertAcessoDoente(req.user.sub, req.user.role, doenteId);
    return this.service.listar(doenteId, data);
  }

  @QualquerProfissional()
  @Get(':doenteId/historico')
  async historico(
    @Param('doenteId') doenteId: string,
    @Query('dias') dias: string,
    @Request() req: PedidoAutenticado,
  ) {
    await this.doenteService.assertAcessoDoente(req.user.sub, req.user.role, doenteId);
    return this.service.historico(doenteId, dias ? parseInt(dias, 10) : 7);
  }

  @Roles('medico', 'enfermeiro', 'auxiliar', 'tecnico_saude', 'chefe_enfermeiros')
  @Delete(':id')
  apagar(@Param('id') id: string, @Body() dto: MotivoRemocaoDto, @Request() req: PedidoAutenticado) {
    return this.service.apagar(id, req.user.sub, req.user.role, dto.motivo);
  }
}
