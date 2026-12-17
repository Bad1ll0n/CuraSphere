import { Controller, Get, Post, Patch, Delete, Param, Body, UseGuards, Request } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles, QualquerProfissional } from '../auth/roles.decorator';
import { NotasClinicasService } from './notas-clinicas.service';
import { DoenteService } from '../doentes/doentes.service';
import { CriarNotaClinicaDto } from './dto/criar-nota-clinica.dto';
import { AtualizarNotaClinicaDto } from './dto/atualizar-nota-clinica.dto';
import { TotpCodeDto } from './dto/totp-code.dto';
import { AcessoDoentePor } from '../doentes/acesso-doente.decorator';
import type { PedidoAutenticado } from '../auth/pedido-autenticado';

@UseGuards(JwtAuthGuard, RolesGuard)
@AcessoDoentePor('notaClinica')
@Controller('notas-clinicas')
export class NotasClinicasController {
  constructor(
    private readonly service: NotasClinicasService,
    private readonly doenteService: DoenteService,
  ) {}

  @Post(':doenteId')
  @Roles('medico', 'enfermeiro')
  criar(@Param('doenteId') doenteId: string, @Body() dto: CriarNotaClinicaDto, @Request() req: PedidoAutenticado) {
    return this.service.criar(doenteId, dto, req.user.sub);
  }

  @QualquerProfissional()
  @Get(':doenteId')
  async listar(@Param('doenteId') doenteId: string, @Request() req: PedidoAutenticado) {
    await this.doenteService.assertAcessoDoente(req.user.sub, req.user.role, doenteId);
    return this.service.listar(doenteId);
  }

  @Patch(':id')
  @Roles('medico', 'enfermeiro')
  atualizar(@Param('id') id: string, @Body() dto: AtualizarNotaClinicaDto, @Request() req: PedidoAutenticado) {
    return this.service.atualizar(id, req.user.sub, req.user.role, dto);
  }

  @Delete(':id')
  @Roles('medico')
  apagar(@Param('id') id: string, @Request() req: PedidoAutenticado) {
    return this.service.apagar(id, req.user.sub, req.user.role);
  }

  @Post(':id/assinar')
  @Roles('medico', 'enfermeiro')
  assinar(@Param('id') id: string, @Body() dto: TotpCodeDto, @Request() req: PedidoAutenticado) {
    return this.service.assinar(id, req.user.sub, dto.totpCode);
  }
}
