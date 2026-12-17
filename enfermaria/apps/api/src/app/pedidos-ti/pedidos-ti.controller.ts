import { Controller, Get, Post, Patch, Delete, Param, Body, UseGuards, Request } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles, SubRoles, QualquerProfissional } from '../auth/roles.decorator';
import { PedidosTIService } from './pedidos-ti.service';
import { CriarPedidoDto } from './dto/criar-pedido.dto';
import { AtualizarPedidoDto } from './dto/atualizar-pedido.dto';
import type { PedidoAutenticado } from '../auth/pedido-autenticado';

@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('pedidos-ti')
export class PedidosTIController {
  constructor(private readonly service: PedidosTIService) {}

  @QualquerProfissional()
  @Post()
  criar(@Body() dto: CriarPedidoDto, @Request() req: PedidoAutenticado) {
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
  atualizar(@Param('id') id: string, @Body() dto: AtualizarPedidoDto, @Request() req: PedidoAutenticado) {
    return this.service.atualizar(id, dto, req.user.role);
  }

  @Delete(':id')
  @Roles('ti')
  @SubRoles('it_admin')
  eliminar(@Param('id') id: string, @Request() req: PedidoAutenticado) {
    return this.service.eliminar(id, req.user.role);
  }
}
