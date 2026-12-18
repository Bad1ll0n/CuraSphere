import { Body, Controller, Get, Param, Post, Request, UseGuards } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import type { PedidoAutenticado } from '../auth/pedido-autenticado';
import { AcessoDoentePor } from '../doentes/acesso-doente.decorator';
import { PerfusoesService } from './perfusoes.service';
import { AlterarRitmoDto, AtoPerfusaoDto, IniciarPerfusaoDto, PrescreverPerfusaoDto, PrescreverRitmoDto, TerminarPerfusaoDto, VerificarPerfusaoDto } from './dto/perfusoes.dto';

/** CLI-06 — perfusões e fluidoterapia: prescrição médica; início, verificação, ritmo, saco e fim pela enfermagem. */
@ApiTags('perfusoes')
@UseGuards(JwtAuthGuard, RolesGuard)
@AcessoDoentePor('perfusao')
@Controller('perfusoes')
export class PerfusoesController {
  constructor(private readonly service: PerfusoesService) {}

  @Roles('medico')
  @Post()
  prescrever(@Body() dto: PrescreverPerfusaoDto, @Request() req: PedidoAutenticado) {
    return this.service.prescrever(dto, req.user.sub);
  }

  @Roles('medico', 'enfermeiro', 'farmaceutico')
  @Get('doente/:doenteId')
  listar(@Param('doenteId') doenteId: string) {
    return this.service.listarPorDoente(doenteId);
  }

  @Roles('medico')
  @Post(':id/ritmo-prescrito')
  prescreverRitmo(@Param('id') id: string, @Body() dto: PrescreverRitmoDto, @Request() req: PedidoAutenticado) {
    return this.service.prescreverRitmo(id, dto, req.user.sub);
  }

  @Roles('enfermeiro')
  @Post(':id/iniciar')
  iniciar(@Param('id') id: string, @Body() dto: IniciarPerfusaoDto, @Request() req: PedidoAutenticado) {
    return this.service.iniciar(id, dto, req.user.sub);
  }

  @Roles('enfermeiro')
  @Post(':id/mudar-saco')
  mudarSaco(@Param('id') id: string, @Body() dto: IniciarPerfusaoDto, @Request() req: PedidoAutenticado) {
    return this.service.mudarSaco(id, dto, req.user.sub);
  }

  @Roles('enfermeiro')
  @Post(':id/verificar')
  verificar(@Param('id') id: string, @Body() dto: VerificarPerfusaoDto, @Request() req: PedidoAutenticado) {
    return this.service.verificar(id, dto, req.user.sub);
  }

  @Roles('enfermeiro')
  @Post(':id/ritmo')
  alterarRitmo(@Param('id') id: string, @Body() dto: AlterarRitmoDto, @Request() req: PedidoAutenticado) {
    return this.service.alterarRitmo(id, dto, req.user.sub);
  }

  @Roles('enfermeiro')
  @Post(':id/retomar')
  retomar(@Param('id') id: string, @Body() dto: AtoPerfusaoDto, @Request() req: PedidoAutenticado) {
    return this.service.retomar(id, dto, req.user.sub);
  }

  @Roles('enfermeiro', 'medico')
  @Post(':id/terminar')
  terminar(@Param('id') id: string, @Body() dto: TerminarPerfusaoDto, @Request() req: PedidoAutenticado) {
    return this.service.terminar(id, dto, { id: req.user.sub, role: req.user.role });
  }
}
