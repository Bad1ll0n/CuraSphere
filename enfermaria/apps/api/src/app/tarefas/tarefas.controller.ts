import { Controller, Get, Post, Patch, Body, Param, UseGuards, Request, Sse } from '@nestjs/common';
import { map } from 'rxjs';
import { TarefasService } from './tarefas.service';
import { DoenteService } from '../doentes/doentes.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles, QualquerProfissional } from '../auth/roles.decorator';
import { EstadoTarefa } from '../common/infra/enums';
import { CriarTarefaDto } from './dto/criar-tarefa.dto';
import { AtualizarEstadoTarefaDto } from './dto/atualizar-estado-tarefa.dto';
import { EditarTarefaDto } from './dto/editar-tarefa.dto';
import { AcessoDoentePor } from '../doentes/acesso-doente.decorator';
import type { PedidoAutenticado } from '../auth/pedido-autenticado';

@UseGuards(JwtAuthGuard, RolesGuard)
@AcessoDoentePor('tarefa')
@Controller('tarefas')
export class TarefasController {
  constructor(
    private readonly tarefasService: TarefasService,
    private readonly doenteService: DoenteService,
  ) {}

  @QualquerProfissional()
  @Get('minhas')
  listarMinhas(@Request() req: PedidoAutenticado) {
    return this.tarefasService.listarPorResponsavel(req.user.sub);
  }

  @QualquerProfissional()
  @Sse('eventos')
  eventos() {
    return this.tarefasService.eventStream().pipe(
      map((evento) => ({ type: evento.type, data: evento.data })),
    );
  }

  @QualquerProfissional()
  @Get('doente/:doenteId')
  async listarPorDoente(@Param('doenteId') doenteId: string, @Request() req: PedidoAutenticado) {
    await this.doenteService.assertAcessoDoente(req.user.sub, req.user.role, doenteId);
    return this.tarefasService.listarPorDoente(doenteId);
  }

  @Roles('medico', 'enfermeiro', 'auxiliar', 'chefe_enfermeiros', 'administrativo')
  @Post()
  criar(@Body() dto: CriarTarefaDto, @Request() req: PedidoAutenticado) {
    return this.tarefasService.criar({ ...dto, criadoPorId: req.user.sub } as any);
  }

  @Roles('medico', 'enfermeiro', 'auxiliar', 'chefe_enfermeiros', 'administrativo')
  @Patch(':id/estado')
  atualizarEstado(
    @Param('id') id: string,
    @Body() dto: AtualizarEstadoTarefaDto,
  ) {
    return this.tarefasService.atualizarEstado(id, dto.estado as EstadoTarefa);
  }

  @Roles('medico', 'enfermeiro', 'chefe_enfermeiros', 'administrativo')
  @Patch(':id')
  editar(
    @Param('id') id: string,
    @Body() dto: EditarTarefaDto,
  ) {
    return this.tarefasService.editar(id, dto as any);
  }
}
