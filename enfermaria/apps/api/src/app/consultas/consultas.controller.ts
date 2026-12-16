import { Controller, Get, Post, Patch, Delete, Param, Body, Query, UseGuards, Request, ForbiddenException } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { QualquerProfissional, Roles } from '../auth/roles.decorator';
import { ConsultasService } from './consultas.service';
import { DoenteService } from '../doentes/doentes.service';
import { CriarAgendaDto } from './dto/criar-agenda.dto';
import { AtualizarAgendaDto } from './dto/atualizar-agenda.dto';
import { AgendarConsultaDto } from './dto/agendar-consulta.dto';
import { RealizarConsultaDto } from './dto/realizar-consulta.dto';
import { AdicionarAtoDto } from './dto/adicionar-ato.dto';
import { AtualizarEstadoConsultaDto } from './dto/atualizar-estado-consulta.dto';
import type { PedidoAutenticado } from '../auth/pedido-autenticado';

/** A4: quem vê a lista geral de consultas (todos os doentes marcados). */
const PAPEIS_LISTA_CONSULTAS = ['medico', 'administrativo'];

@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('consultas')
export class ConsultasController {
  constructor(
    private readonly service: ConsultasService,
    private readonly doenteService: DoenteService,
  ) {}

  // ─── Agenda semanal ───────────────────────────────────────────────────────

  @Post('agenda')
  @Roles('medico', 'administrativo', 'direcao', 'ti')
  criarAgenda(@Body() dto: CriarAgendaDto) {
    return this.service.criarAgenda(dto);
  }

  @Patch('agenda/:id')
  @Roles('medico', 'administrativo', 'direcao', 'ti')
  atualizarAgenda(@Param('id') id: string, @Body() dto: AtualizarAgendaDto) {
    return this.service.atualizarAgenda(id, dto);
  }

  @Delete('agenda/:id')
  @Roles('medico', 'administrativo', 'direcao', 'ti')
  removerAgenda(@Param('id') id: string) {
    return this.service.removerAgenda(id);
  }

  @Roles('medico', 'administrativo', 'ti')
  @Get('agenda/:medicoId')
  agendaSemanal(@Param('medicoId') medicoId: string) {
    return this.service.agendaSemanal(medicoId);
  }

  // ─── Slots disponíveis ────────────────────────────────────────────────────

  @Roles('medico', 'administrativo')
  @Get('slots')
  slots(@Query('medicoId') medicoId: string, @Query('data') data: string) {
    return this.service.calcularSlots(medicoId, data);
  }

  // ─── Marcações ───────────────────────────────────────────────────────────

  @Post('lembretes')
  @Roles('administrativo')
  enviarLembretes() {
    return this.service.enviarLembretes();
  }

  @Post()
  @Roles('medico', 'administrativo')
  agendar(@Body() dto: AgendarConsultaDto) {
    return this.service.agendar(dto);
  }

  // A4: a lista sem `doenteId` devolve nome, data de nascimento e processo de todos os doentes
  // marcados — estava aberta a qualquer papel (ti, operacional…). Só quem marca e quem consulta.
  // Com `doenteId` (painel da ficha do doente, que toda a equipa vê) decide o acesso ao doente.
  @QualquerProfissional() // o método decide: acesso ao doente, ou só médico/administrativo sem doente
  @Get()
  async listar(
    @Query('medicoId') medicoId?: string,
    @Query('especialidade') especialidade?: string,
    @Query('data') data?: string,
    @Query('doenteId') doenteId?: string,
    @Request() req?: any,
  ) {
    if (doenteId) {
      await this.doenteService.assertAcessoDoente(req.user.sub, req.user.role, doenteId);
    } else if (!PAPEIS_LISTA_CONSULTAS.includes(req.user.role)) {
      throw new ForbiddenException('A lista de consultas é da receção e dos médicos');
    }
    return this.service.listar(medicoId, especialidade, data, doenteId);
  }

  @Get('medico/:medicoId')
  @Roles('medico', 'administrativo')
  agendaMedico(@Param('medicoId') medicoId: string) {
    return this.service.agendaMedico(medicoId);
  }

  @Post(':id/checkin')
  @Roles('medico', 'administrativo')
  checkin(@Param('id') id: string) {
    return this.service.checkin(id);
  }

  @Patch(':id/realizar')
  @Roles('medico')
  realizar(@Param('id') id: string, @Body() dto: RealizarConsultaDto, @Request() req: PedidoAutenticado) {
    return this.service.realizar(id, dto, req.user.sub);
  }

  @Patch(':id/estado')
  @Roles('medico', 'administrativo')
  atualizarEstado(@Param('id') id: string, @Body() dto: AtualizarEstadoConsultaDto, @Request() req: PedidoAutenticado) {
    return this.service.atualizarEstado(id, dto.estado, { id: req.user.sub, role: req.user.role });
  }

  @Get(':id/atos')
  @Roles('medico', 'enfermeiro', 'tecnico_saude', 'administrativo')
  listarAtos(@Param('id') id: string) {
    return this.service.listarAtos(id);
  }

  @Post(':id/atos')
  @Roles('medico', 'enfermeiro', 'tecnico_saude')
  adicionarAto(@Param('id') id: string, @Body() dto: AdicionarAtoDto) {
    return this.service.adicionarAto(id, dto);
  }

  @Delete(':id/atos/:atoConsultaId')
  @Roles('medico', 'enfermeiro', 'tecnico_saude')
  removerAto(@Param('id') id: string, @Param('atoConsultaId') atoConsultaId: string) {
    return this.service.removerAto(id, atoConsultaId);
  }

  @Post(':id/video/iniciar')
  @Roles('medico')
  iniciarVideo(@Param('id') id: string, @Request() req: PedidoAutenticado) {
    return this.service.iniciarVideo(id, req.user.sub);
  }

  @Post(':id/video/terminar')
  @Roles('medico')
  terminarVideo(@Param('id') id: string, @Request() req: PedidoAutenticado) {
    return this.service.terminarVideo(id, req.user.sub);
  }

  @Get(':id/video/entrar')
  @Roles('medico')
  dadosVideo(@Param('id') id: string, @Request() req: PedidoAutenticado) {
    return this.service.dadosVideo(id, req.user.sub);
  }
}
