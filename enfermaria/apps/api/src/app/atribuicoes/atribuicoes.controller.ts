import { Controller, Get, Post, Delete, Body, Param, Query, UseGuards, Request } from '@nestjs/common';
import { AtribuicoesService } from './atribuicoes.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import { AtribuirDoenteDto } from './dto/atribuir-doente.dto';
import { AcessoDoenteIsento } from '../doentes/acesso-doente.decorator';
import type { PedidoAutenticado } from '../auth/pedido-autenticado';

// A4: sem RolesGuard, qualquer papel (ti, administrativo, operacional…) lia o turno com nome,
// processo e diagnóstico de todos os internados. Só quem trabalha no turno — o mesmo que o menu
// mostra (REGRAS_ROTA['/atribuicoes']: médico e enfermagem).
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('medico', 'enfermeiro', 'auxiliar')
@Controller('atribuicoes')
export class AtribuicoesController {
  constructor(private readonly service: AtribuicoesService) {}

  // Turnos do dia (com atribuições)
  @Get('turnos')
  turnosDoDia(@Query('data') data?: string) {
    return this.service.turnosDoDia(data);
  }

  // Turno ativo agora
  @Get('turno-ativo')
  turnoAtivo() {
    return this.service.turnoAtivo();
  }

  // Histórico de pares enfermeiro-doente (para badge de continuidade de cuidados)
  @Get('turno/:turnoId/historico')
  historico(@Param('turnoId') turnoId: string) {
    return this.service.historicoPares(turnoId);
  }

  // Turno por id
  @Get('turno/:turnoId')
  buscarTurno(@Param('turnoId') turnoId: string) {
    return this.service.buscarTurno(turnoId);
  }

  // Atribuir doente a profissional
  @AcessoDoenteIsento('atribuição: é o ato que cria a relação do profissional com o doente')
  @Post('turno/:turnoId')
  atribuir(
    @Param('turnoId') turnoId: string,
    @Body() dto: AtribuirDoenteDto,
    @Request() req: PedidoAutenticado,
  ) {
    return this.service.atribuir(turnoId, dto.doenteId, dto.utilizadorId, req.user.sub);
  }

  // Remover atribuição
  @Delete('turno/:turnoId')
  remover(
    @Param('turnoId') turnoId: string,
    @Body() dto: AtribuirDoenteDto,
    @Request() req: PedidoAutenticado,
  ) {
    return this.service.remover(turnoId, dto.doenteId, dto.utilizadorId, req.user.sub);
  }
}
