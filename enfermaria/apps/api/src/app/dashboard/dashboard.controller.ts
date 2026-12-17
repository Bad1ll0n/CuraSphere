import { Controller, Get, Query, UseGuards, Request } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles, QualquerProfissional } from '../auth/roles.decorator';
import { DashboardService } from './dashboard.service';

import { oMeuTurno } from './o-meu-turno';
import { PrismaService } from '../prisma/prisma.service';
import type { PedidoAutenticado } from '../auth/pedido-autenticado';
import { ROLES_CHEFIAS } from '@org/shared';

@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('dashboard')
export class DashboardController {
  constructor(private readonly service: DashboardService, private readonly prisma: PrismaService) {}

  @QualquerProfissional()
  @Get('analytics')
  analytics() {
    return this.service.analytics();
  }

  @Get('ti')
  @Roles('ti', 'direcao')
  dashboardTI() {
    return this.service.dashboardTI();
  }

  @Get('executivo')
  @Roles('direcao', 'administrativo')
  dashboardExecutivo() {
    return this.service.dashboardExecutivo();
  }

  @Get('pessoal')
  @Roles('direcao', 'administrativo')
  dashboardPessoal() {
    return this.service.dashboardPessoal();
  }

  /** O turno de quem pede, pela escala: agora (com a equipa e o chefe) e o próximo. Só os seus turnos. */
  @QualquerProfissional()
  @Get('o-meu-turno')
  oMeuTurno(@Request() req: PedidoAutenticado) {
    return oMeuTurno(this.prisma, req.user.sub);
  }

  @Get('workload-turno')
  @Roles('enfermeiro', 'medico', 'auxiliar')
  workloadTurno(@Request() req: PedidoAutenticado) {
    return this.service.workloadTurno(req.user.sub);
  }

  // Só qualidade, direção e chefias (como a rota /dashboard-qualidade da web).
  @Get('qualidade')
  @Roles('qualidade', 'direcao', ...ROLES_CHEFIAS)
  dashboardQualidade() {
    return this.service.dashboardQualidade();
  }

  @Get('news2')
  @Roles('medico', 'enfermeiro', 'chefe_enfermeiros', 'direcao', 'qualidade')
  news2Distribuicao(@Request() req: PedidoAutenticado, @Query('ambito') ambito?: string) {
    return ambito === 'meus' ? this.service.news2DosMeusDoentes(req.user.sub) : this.service.news2Distribuicao();
  }
}
