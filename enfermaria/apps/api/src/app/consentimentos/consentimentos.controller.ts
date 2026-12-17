import { Controller, Get, Post, Body, Param, UseGuards, Request } from '@nestjs/common';
import { ConsentimentosService } from './consentimentos.service';
import { DoenteService } from '../doentes/doentes.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles, QualquerProfissional } from '../auth/roles.decorator';
import { CriarConsentimentoDto } from './dto/criar-consentimento.dto';
import { AssinarConsentimentoDto } from './dto/assinar-consentimento.dto';
import { RecusarConsentimentoDto } from './dto/recusar-consentimento.dto';
import { AcessoDoentePor } from '../doentes/acesso-doente.decorator';
import type { PedidoAutenticado } from '../auth/pedido-autenticado';

@UseGuards(JwtAuthGuard, RolesGuard)
@AcessoDoentePor('consentimentoInformado')
@Controller('consentimentos')
export class ConsentimentosController {
  constructor(
    private readonly service: ConsentimentosService,
    private readonly doenteService: DoenteService,
  ) {}

  @Roles('medico', 'enfermeiro')
  @Post()
  criar(@Body() dto: CriarConsentimentoDto, @Request() req: PedidoAutenticado) {
    return this.service.criar({ ...dto, criadoPorId: req.user.sub });
  }

  @QualquerProfissional()
  @Get('doente/:doenteId')
  async listarPorDoente(@Param('doenteId') doenteId: string, @Request() req: PedidoAutenticado) {
    await this.doenteService.assertAcessoDoente(req.user.sub, req.user.role, doenteId);
    return this.service.listarPorDoente(doenteId);
  }

  @Roles('medico', 'enfermeiro', 'administrativo')
  @Post(':id/assinar')
  assinar(
    @Param('id') id: string,
    @Body() dto: AssinarConsentimentoDto,
    @Request() req: PedidoAutenticado,
  ) {
    return this.service.assinar(id, dto.testemunhaId ?? req.user.sub);
  }

  @Roles('medico', 'enfermeiro', 'administrativo')
  @Post(':id/recusar')
  recusar(@Param('id') id: string, @Body() dto: RecusarConsentimentoDto) {
    return this.service.recusar(id, dto.motivo);
  }
}
