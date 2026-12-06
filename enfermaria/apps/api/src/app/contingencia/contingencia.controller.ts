import { Controller, Get, Query, Request, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import type { PedidoAutenticado } from '../auth/pedido-autenticado';
import { ContingenciaService } from './contingencia.service';

@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('contingencia')
export class ContingenciaController {
  constructor(private readonly contingencia: ContingenciaService) {}

  /** Sem `servico`: os doentes do turno de quem pede. Com `servico`: o serviço inteiro (só chefias). */
  @Get('folha')
  @Roles('medico', 'enfermeiro')
  folha(@Request() req: PedidoAutenticado, @Query('servico') servico?: string) {
    const s = typeof servico === 'string' && servico.trim() ? servico.trim().slice(0, 100) : undefined;
    return this.contingencia.folha(req.user, s, req.ip ?? null);
  }

  @Get('servicos')
  @Roles('medico', 'enfermeiro')
  servicos(@Request() req: PedidoAutenticado) {
    return this.contingencia.servicos(req.user);
  }
}
