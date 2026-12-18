import { Controller, Delete, Get, Post, Patch, Param, Body, Query, Request, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import { ReconciliacaoMedicacaoService, CriarReconciliacaoDto } from './reconciliacao-medicacao.service';
import { AcessoDoentePor } from '../doentes/acesso-doente.decorator';
import type { PedidoAutenticado } from '../auth/pedido-autenticado';
import { ReconciliacaoAdmissaoService } from './reconciliacao-admissao.service';
import { DecidirMedicacaoHabitualDto, RegistarMedicacaoHabitualDto } from './dto/medicacao-habitual.dto';

@UseGuards(JwtAuthGuard, RolesGuard)
@AcessoDoentePor('reconciliacaoMedicacao')
@Controller('reconciliacao-medicacao')
export class ReconciliacaoMedicacaoController {
  constructor(
    private readonly service: ReconciliacaoMedicacaoService,
    private readonly admissao: ReconciliacaoAdmissaoService,
  ) {}

  // ── CLI-07: reconciliação à admissão, na ficha e por medicamento ──────────────────────────

  /** Indicador de gestão: % das admissões reconciliadas em 24 h. */
  @Get('admissao/indicador/24h')
  @Roles('medico', 'farmaceutico', 'direcao', 'qualidade', 'chefe_enfermeiros', 'supervisor_enfermagem')
  indicador(@Query('dias') dias?: string) {
    return this.admissao.indicador24h(Math.min(Math.max(parseInt(dias ?? '30', 10) || 30, 1), 365));
  }

  @Get('admissao/:doenteId')
  @Roles('medico', 'farmaceutico', 'enfermeiro')
  obterAdmissao(@Param('doenteId') doenteId: string) {
    return this.admissao.obter(doenteId);
  }

  /** Quem colhe a medicação habitual: o enfermeiro na admissão, o farmacêutico ou o médico. */
  @Post('admissao/:doenteId/linhas')
  @Roles('medico', 'farmaceutico', 'enfermeiro')
  registarHabitual(@Param('doenteId') doenteId: string, @Body() dto: RegistarMedicacaoHabitualDto, @Request() req: PedidoAutenticado) {
    return this.admissao.registar(doenteId, dto, req.user.sub);
  }

  @Post('admissao/:doenteId/sem-medicacao')
  @Roles('medico', 'farmaceutico', 'enfermeiro')
  semMedicacao(@Param('doenteId') doenteId: string) {
    return this.admissao.confirmarSemMedicacao(doenteId);
  }

  /** A decisão por medicamento é do médico. */
  @AcessoDoentePor('medicacaoHabitual', 'linhaId')
  @Patch('admissao/linhas/:linhaId/decisao')
  @Roles('medico')
  decidirHabitual(@Param('linhaId') linhaId: string, @Body() dto: DecidirMedicacaoHabitualDto, @Request() req: PedidoAutenticado) {
    return this.admissao.decidir(linhaId, dto, req.user.sub);
  }

  @AcessoDoentePor('medicacaoHabitual', 'linhaId')
  @Delete('admissao/linhas/:linhaId')
  @Roles('medico', 'farmaceutico', 'enfermeiro')
  removerHabitual(@Param('linhaId') linhaId: string) {
    return this.admissao.remover(linhaId);
  }

  // ── Registo antigo (texto livre) ──────────────────────────────────────────────────────────

  @Post(':doenteId')
  @Roles('farmaceutico', 'medico')
  criar(@Param('doenteId') doenteId: string, @Body() dto: CriarReconciliacaoDto, @Request() req: PedidoAutenticado) {
    return this.service.criar(doenteId, dto, req.user.sub);
  }

  @Patch(':id/aprovar')
  @Roles('medico')
  aprovar(@Param('id') id: string, @Request() req: PedidoAutenticado) {
    return this.service.aprovar(id, req.user.sub);
  }

  @Get(':doenteId')
  @Roles('medico', 'farmaceutico', 'enfermeiro', 'chefe_enfermeiros')
  listar(@Param('doenteId') doenteId: string) {
    return this.service.listar(doenteId);
  }

  @Get('pendentes/aprovacao')
  @Roles('medico', 'farmaceutico')
  listarPendentes() {
    return this.service.listarPendenteAprovacao();
  }
}
