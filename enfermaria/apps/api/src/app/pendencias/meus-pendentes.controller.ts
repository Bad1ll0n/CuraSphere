import { Controller, Get, Request, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import type { PedidoAutenticado } from '../auth/pedido-autenticado';
import { MeusPendentesService } from './meus-pendentes.service';

/** Qualquer profissional vê os seus; o serviço escolhe as fontes pelo papel de quem pede. */
@UseGuards(JwtAuthGuard)
@Controller('pendentes')
export class MeusPendentesController {
  constructor(private readonly service: MeusPendentesService) {}

  @Get('meus')
  meus(@Request() req: PedidoAutenticado) {
    return this.service.listar(req.user);
  }
}
