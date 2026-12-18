import { Body, Controller, Get, Param, Post, Query, Request, UseGuards } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import type { PedidoAutenticado } from '../auth/pedido-autenticado';
import { VERIFICADOR_ACESSO_DOENTE, type VerificadorAcessoDoente } from '../doentes/acesso-doente.token';
import { GlicemiasService } from './glicemias.service';
import { RegistarGlicemiaDto } from './dto/registar-glicemia.dto';

/** CLI-02 — glicemia capilar e insulina por esquema de correção. */
@ApiTags('glicemias')
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('glicemias')
export class GlicemiasController {
  constructor(
    private readonly service: GlicemiasService,
    private readonly moduleRef: ModuleRef,
  ) {}

  private get acesso(): VerificadorAcessoDoente {
    return this.moduleRef.get<VerificadorAcessoDoente>(VERIFICADOR_ACESSO_DOENTE, { strict: false });
  }

  @Roles('enfermeiro', 'medico')
  @Post()
  async registar(@Body() dto: RegistarGlicemiaDto, @Request() req: PedidoAutenticado) {
    await this.acesso.assertAcessoDoente(req.user.sub, req.user.role, dto.doenteId);
    return this.service.registar(dto, req.user.sub);
  }

  @Roles('enfermeiro', 'medico', 'farmaceutico')
  @Get('doente/:doenteId')
  async listar(@Param('doenteId') doenteId: string, @Request() req: PedidoAutenticado, @Query('dias') dias?: string) {
    await this.acesso.assertAcessoDoente(req.user.sub, req.user.role, doenteId);
    return this.service.listarPorDoente(doenteId, Math.min(Math.max(parseInt(dias ?? '7', 10) || 7, 1), 90));
  }

  /** A dose de uma insulina com regime, pela glicemia mais recente (até 60 min). `semRefeicao=1`: não vai comer. */
  @Roles('enfermeiro', 'medico')
  @Get('dose-insulina/:medicacaoId')
  async doseInsulina(@Param('medicacaoId') medicacaoId: string, @Request() req: PedidoAutenticado, @Query('semRefeicao') semRefeicao?: string) {
    const r = await this.service.doseInsulina(medicacaoId, semRefeicao === '1');
    await this.acesso.assertAcessoDoente(req.user.sub, req.user.role, r.doenteId);
    return r;
  }

  @Roles('medico', 'chefe_enfermeiros', 'supervisor_enfermagem', 'direcao', 'qualidade')
  @Get('indicadores')
  indicador(@Query('dias') dias?: string) {
    return this.service.indicador(Math.min(Math.max(parseInt(dias ?? '30', 10) || 30, 1), 365));
  }
}
