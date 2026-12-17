import { Controller, Get, Post, Patch, Param, Body, UseGuards, Request } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles, QualquerProfissional } from '../auth/roles.decorator';
import { FisioterapiaService } from './fisioterapia.service';
import { CriarPlanoReabilitacaoDto } from './dto/criar-plano-reabilitacao.dto';
import { AgendarSessaoFisioterapiaDto } from './dto/agendar-sessao-fisioterapia.dto';
import { RealizarSessaoDto } from './dto/realizar-sessao.dto';
import { AcessoDoenteIsento, AcessoDoentePor } from '../doentes/acesso-doente.decorator';
import type { PedidoAutenticado } from '../auth/pedido-autenticado';

@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('fisioterapia')
export class FisioterapiaController {
  constructor(private readonly service: FisioterapiaService) {}

  @Post('plano/:doenteId')
  @Roles('tecnico_saude')
  criarPlano(@Param('doenteId') doenteId: string, @Body() dto: CriarPlanoReabilitacaoDto, @Request() req: PedidoAutenticado) {
    return this.service.criarPlano(doenteId, dto, req.user.sub);
  }

  @QualquerProfissional()
  @Get('plano/:doenteId')
  planoPorDoente(@Param('doenteId') doenteId: string) {
    return this.service.planoPorDoente(doenteId);
  }

  @AcessoDoenteIsento('agendamento: não lê nem altera dados clínicos e o doente pode ainda não estar atribuído ao profissional')
  @Post('sessao')
  @Roles('tecnico_saude')
  agendarSessao(@Body() dto: AgendarSessaoFisioterapiaDto, @Request() req: PedidoAutenticado) {
    return this.service.agendarSessao(dto, req.user.sub);
  }

  @AcessoDoentePor('sessaoFisioterapia')
  @Patch('sessao/:id/realizar')
  @Roles('tecnico_saude')
  realizarSessao(@Param('id') id: string, @Body() dto: RealizarSessaoDto) {
    return this.service.realizarSessao(id, dto);
  }

  @Roles('tecnico_saude', 'medico', 'enfermeiro')
  @Get('agenda')
  agendaFisioterapeuta(@Request() req: PedidoAutenticado) {
    return this.service.agendaFisioterapeuta(req.user.sub);
  }
}
