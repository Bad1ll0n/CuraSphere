import { Controller, Get, Post, Patch, Param, Body, Query, UseGuards, Request } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import { BlocoService } from './bloco.service';
import { AgendarCirurgiaDto } from './dto/agendar-cirurgia.dto';
import { RegistarNotasPosDto } from './dto/registar-notas-pos.dto';
import { ChecklistBlocoDto } from './dto/checklist-bloco.dto';
import { AcessoDoenteIsento, AcessoDoentePor } from '../doentes/acesso-doente.decorator';
import type { PedidoAutenticado } from '../auth/pedido-autenticado';

@UseGuards(JwtAuthGuard, RolesGuard)
@AcessoDoentePor('cirurgiaProgramada')
@Controller('bloco')
export class BlocoController {
  constructor(private readonly service: BlocoService) {}

  @AcessoDoenteIsento('agendamento: não lê nem altera dados clínicos e o doente pode ainda não estar atribuído ao profissional')
  @Post('cirurgia')
  @Roles('medico', 'enfermeiro', 'administrativo')
  agendar(@Body() dto: AgendarCirurgiaDto, @Request() req: PedidoAutenticado) {
    return this.service.agendar({ cirurgiaoId: req.user.sub, ...dto });
  }

  @Roles('medico', 'enfermeiro', 'auxiliar', 'administrativo') // SEC-01: listagem com dados de doentes
  @Get('salas/status')
  salaStatus() {
    return this.service.salaStatus();
  }

  @Roles('medico', 'enfermeiro', 'auxiliar', 'administrativo') // SEC-01: listagem com dados de doentes
  @Get('agenda/mes')
  agendaMes(@Query('mes') mes: string, @Query('ano') ano: string) {
    const agora = new Date();
    return this.service.agendaMes(
      Number(mes) || agora.getMonth() + 1,
      Number(ano) || agora.getFullYear(),
    );
  }

  @Roles('medico', 'enfermeiro', 'auxiliar', 'administrativo') // SEC-01: listagem com dados de doentes
  @Get('agenda')
  agenda(@Query('data') data?: string, @Query('sala') sala?: string) {
    return this.service.agenda(data, sala);
  }

  @Roles('medico', 'enfermeiro', 'auxiliar', 'administrativo') // SEC-01: listagem com dados de doentes
  @Get('cirurgia/:id')
  detalhe(@Param('id') id: string) {
    return this.service.detalhe(id);
  }

  @Patch('cirurgia/:id/estado')
  @Roles('medico', 'enfermeiro', 'administrativo')
  atualizarEstado(@Param('id') id: string, @Body('estado') estado: string) {
    return this.service.atualizarEstado(id, estado);
  }

  @Patch('cirurgia/:id/notas-pos')
  @Roles('medico')
  registarNotasPos(@Param('id') id: string, @Body() dto: RegistarNotasPosDto, @Request() req: PedidoAutenticado) {
    return this.service.registarNotasPos(id, dto, req.user.sub);
  }

  @Roles('medico', 'enfermeiro', 'auxiliar', 'administrativo')
  @Get('cirurgia/:id/checklist')
  obterChecklist(@Param('id') id: string) {
    return this.service.obterChecklist(id);
  }

  @Post('cirurgia/:id/checklist/sign-in')
  @Roles('medico', 'enfermeiro')
  signIn(@Param('id') id: string, @Body() dto: ChecklistBlocoDto, @Request() req: PedidoAutenticado) {
    return this.service.completarFase(id, 'signIn', req.user.sub, dto);
  }

  @Post('cirurgia/:id/checklist/time-out')
  @Roles('medico', 'enfermeiro')
  timeOut(@Param('id') id: string, @Body() dto: ChecklistBlocoDto, @Request() req: PedidoAutenticado) {
    return this.service.completarFase(id, 'timeOut', req.user.sub, dto);
  }

  @Post('cirurgia/:id/checklist/sign-out')
  @Roles('medico', 'enfermeiro')
  signOut(@Param('id') id: string, @Body() dto: ChecklistBlocoDto, @Request() req: PedidoAutenticado) {
    return this.service.completarFase(id, 'signOut', req.user.sub, dto);
  }
}
