import { Controller, Get, Post, Patch, Body, Param, UseGuards, Sse, Request } from '@nestjs/common';
import type { PedidoAutenticado } from '../auth/pedido-autenticado';
import { map } from 'rxjs';
import { CamasService } from './camas.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles, QualquerProfissional } from '../auth/roles.decorator';
import { EstadoCama } from '../common/infra/enums';
import { CriarCamaDto } from './dto/criar-cama.dto';
import { AtualizarEstadoCamaDto } from './dto/atualizar-estado-cama.dto';
import { AtributosCamaDto } from './dto/pedido-cama.dto';

@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('camas')
export class CamasController {
  constructor(private readonly camasService: CamasService) {}

  /**
   * SEC-01: a lista traz o doente de cada cama (nome, diagnóstico, estado). Antes qualquer conta a
   * lia (TI, operacional). Agora: os papéis do mapa de camas na web; o administrativo (admissões)
   * recebe a ocupação sem o diagnóstico nem o estado clínico.
   */
  @Roles('medico', 'enfermeiro', 'auxiliar', 'administrativo')
  @Get()
  async listar(@Request() req: PedidoAutenticado) {
    const camas = await this.camasService.listar();
    if (req.user.role !== 'administrativo') return camas;
    return (camas as Array<{ doente?: Record<string, unknown> | null }>).map((c) => (
      c.doente ? { ...c, doente: { ...c.doente, diagnosticoPrincipal: undefined, estado: undefined } } : c
    ));
  }

  @QualquerProfissional()
  @Get('ocupacao')
  ocupacao() {
    return this.camasService.ocupacao();
  }

  @Roles('medico', 'enfermeiro', 'auxiliar', 'administrativo')
  @Sse('eventos')
  eventos() {
    return this.camasService.eventStream().pipe(
      map((evento) => ({ type: evento.type, data: evento.data })),
    );
  }

  @Roles('enfermeiro', 'administrativo')
  @Post()
  criar(@Body() dto: CriarCamaDto) {
    return this.camasService.criar(dto);
  }

  @Roles('administrativo', 'enfermeiro')
  @Patch(':id/estado')
  atualizarEstado(@Param('id') id: string, @Body() dto: AtualizarEstadoCamaDto) {
    return this.camasService.atualizarEstado(id, dto.estado as EstadoCama);
  }

  @Roles('enfermeiro', 'administrativo')
  @Patch(':id/atributos')
  atualizarAtributos(@Param('id') id: string, @Body() dto: AtributosCamaDto) {
    return this.camasService.atualizarAtributos(id, dto);
  }

  @Roles('auxiliar', 'enfermeiro', 'administrativo')
  @Patch(':id/confirmar-limpeza')
  confirmarLimpeza(@Param('id') id: string) {
    return this.camasService.confirmarLimpeza(id);
  }
}
