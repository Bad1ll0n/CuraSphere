import { Controller, Get, Post, Patch, Param, Query, UseGuards, Request } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles, QualquerProfissional } from '../auth/roles.decorator';
import { AlertasService } from './alertas.service';
import { ModuleRef } from '@nestjs/core';
import { VERIFICADOR_ACESSO_DOENTE, type VerificadorAcessoDoente } from '../doentes/acesso-doente.token';
import type { PedidoAutenticado } from '../auth/pedido-autenticado';

@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('alertas')
export class AlertasController {
  constructor(
    private readonly service: AlertasService,
    private readonly moduleRef: ModuleRef,
  ) {}

  /** ARQ-18: a mesma regra do DoenteService, resolvida pelo token (sem importar o DoenteModule). */
  private get doenteService(): VerificadorAcessoDoente {
    return this.moduleRef.get<VerificadorAcessoDoente>(VERIFICADOR_ACESSO_DOENTE, { strict: false });
  }

  @Get()
  @Roles('medico', 'chefe_enfermeiros', 'supervisor_enfermagem', 'direcao', 'qualidade')
  listarGlobal(
    @Query('tipo') tipo?: string,
    @Query('lido') lido?: string,
    @Query('limit') limit?: string,
  ) {
    return this.service.listarGlobal({
      tipo,
      lido: lido === 'false' ? false : lido === 'true' ? true : undefined,
      limit: limit ? Math.min(parseInt(limit, 10) || 50, 100) : 50,
    });
  }

  /** CLI-01: tempo até à confirmação dos resultados críticos do laboratório (indicador de qualidade). */
  @Get('indicadores/resultados-criticos')
  @Roles('medico', 'chefe_enfermeiros', 'supervisor_enfermagem', 'direcao', 'qualidade')
  indicadorResultadosCriticos(@Query('dias') dias?: string) {
    return this.service.indicadorResultadosCriticos(Math.min(Math.max(parseInt(dias ?? '30', 10) || 30, 1), 365));
  }

  @QualquerProfissional()
  @Get(':doenteId')
  async listar(@Param('doenteId') doenteId: string, @Request() req: PedidoAutenticado) {
    await this.doenteService.assertAcessoDoente(req.user.sub, req.user.role, doenteId);
    return this.service.listarNaoLidos(doenteId);
  }

  @QualquerProfissional()
  @Patch(':id/ler')
  async marcarLido(@Param('id') id: string, @Request() req: PedidoAutenticado) {
    const doenteId = await this.service.getDoenteIdByAlertaId(id);
    await this.doenteService.assertAcessoDoente(req.user.sub, req.user.role, doenteId);
    return this.service.marcarLido(id);
  }

  @QualquerProfissional()
  @Patch(':doenteId/ler-todos')
  async marcarTodosLidos(@Param('doenteId') doenteId: string, @Request() req: PedidoAutenticado) {
    await this.doenteService.assertAcessoDoente(req.user.sub, req.user.role, doenteId);
    return this.service.marcarTodosLidos(doenteId);
  }

  @QualquerProfissional()
  @Post(':doenteId/sos')
  acionarSOS(@Param('doenteId') doenteId: string, @Request() req: PedidoAutenticado) {
    return this.service.acionarSOS(doenteId, req.user.sub);
  }

  /**
   * QA-01: acusar um alerta pára a escalação. Antes qualquer conta (TI, operacional) o fazia, para
   * qualquer doente — uma sépsis podia ser calada por quem não é clínico. Agora: só médicos e
   * enfermeiros, e só com acesso ao doente (como o `:id/ler` ao lado).
   */
  @Roles('medico', 'enfermeiro')
  @Patch(':id/acusar')
  async acusar(@Param('id') id: string, @Request() req: PedidoAutenticado) {
    const doenteId = await this.service.getDoenteIdByAlertaId(id);
    await this.doenteService.assertAcessoDoente(req.user.sub, req.user.role, doenteId);
    return this.service.acusar(id, req.user.sub);
  }
}
