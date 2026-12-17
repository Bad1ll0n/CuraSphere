import { Controller, Get, Post, Patch, Delete, Param, Body, UseGuards, Request } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles, SubRoles, QualquerProfissional } from '../auth/roles.decorator';
import { IncidentesTIService } from './incidentes-ti.service';
import { CriarIncidenteDto } from './dto/criar-incidente.dto';
import { AtualizarIncidenteDto } from './dto/atualizar-incidente.dto';
import { AdicionarNotaDto } from './dto/adicionar-nota.dto';
import type { PedidoAutenticado } from '../auth/pedido-autenticado';

@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('incidentes-ti')
export class IncidentesTIController {
  constructor(private readonly service: IncidentesTIService) {}

  @QualquerProfissional()
  @Post()
  criar(@Body() dto: CriarIncidenteDto, @Request() req: PedidoAutenticado) {
    return this.service.criar(dto, req.user.sub);
  }

  @QualquerProfissional()
  @Get()
  listar(@Request() req: PedidoAutenticado) {
    return this.service.listar(req.user.sub, req.user.role);
  }

  @QualquerProfissional()
  @Get(':id')
  detalhe(@Param('id') id: string) {
    return this.service.detalhe(id);
  }

  @QualquerProfissional()
  @Patch(':id')
  atualizar(@Param('id') id: string, @Body() dto: AtualizarIncidenteDto, @Request() req: PedidoAutenticado) {
    return this.service.atualizar(id, dto, req.user.role);
  }

  @QualquerProfissional()
  @Get(':id/notas')
  listarNotas(@Param('id') id: string) {
    return this.service.listarNotas(id);
  }

  @QualquerProfissional()
  @Post(':id/notas')
  adicionarNota(@Param('id') id: string, @Body() dto: AdicionarNotaDto, @Request() req: PedidoAutenticado) {
    return this.service.adicionarNota(id, req.user.sub, dto);
  }

  @Delete(':id')
  @Roles('ti')
  @SubRoles('it_admin')
  eliminar(@Param('id') id: string) {
    return this.service.eliminar(id);
  }
}
