import { Controller, Get, Post, Patch, Param, Body, UseGuards, Request } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { PedidosInternosService } from './pedidos-internos.service';
import { CriarPedidoInternoDto } from './dto/criar-pedido-interno.dto';
import type { PedidoAutenticado } from '../auth/pedido-autenticado';

@UseGuards(JwtAuthGuard)
@Controller('pedidos-internos')
export class PedidosInternosController {
  constructor(private readonly service: PedidosInternosService) {}

  @Post()
  criar(@Body() dto: CriarPedidoInternoDto, @Request() req: PedidoAutenticado) {
    return this.service.criar({ ...dto, servicoOrigem: dto.servicoOrigem ?? req.user.servico }, req.user.sub);
  }

  /** Cada um vê só os seus: os que fez, os que executa e os pendentes da sua função. */
  @Get()
  listar(@Request() req: PedidoAutenticado) {
    return this.service.listar(req.user);
  }

  @Patch(':id/aceitar')
  aceitar(@Param('id') id: string, @Request() req: PedidoAutenticado) {
    return this.service.aceitar(id, req.user);
  }

  @Patch(':id/concluir')
  concluir(@Param('id') id: string, @Request() req: PedidoAutenticado) {
    return this.service.concluir(id, req.user);
  }
}
