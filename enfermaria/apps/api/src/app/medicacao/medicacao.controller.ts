import { BadRequestException, ConflictException, Controller, Get, Post, Patch, Body, Param, Query, Res, UseGuards, Request } from '@nestjs/common';
import type { Response } from 'express';
import { MedicacaoService } from './medicacao.service';
import { DoenteService } from '../doentes/doentes.service';
import { PdfService } from '../common/infra/pdf.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles, QualquerProfissional } from '../auth/roles.decorator';
import { PrescreverMedicacaoDto } from './dto/prescrever-medicacao.dto';
import { ProporMedicacaoDto } from './dto/propor-medicacao.dto';
import { RejeitarMedicacaoDto } from './dto/rejeitar-medicacao.dto';
import { ValidarMedicacaoDto } from './dto/validar-medicacao.dto';
import { AdministrarMedicacaoDto } from './dto/administrar-medicacao.dto';
import { NaoAdministrarDto } from './dto/nao-administrar.dto';
import { TotpCodeDto } from './dto/totp-code.dto';
import { DescontinuarMedicacaoDto } from './dto/descontinuar-medicacao.dto';
import { Verificar5CertosDto } from './dto/verificar-5-certos.dto';
import { AcessoDoentePor } from '../doentes/acesso-doente.decorator';
import { IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';
import type { PedidoAutenticado } from '../auth/pedido-autenticado';
import { PrismaService } from '../prisma/prisma.service';
import { tomasDoTurno } from './tomas-do-turno';
import { contarPorValidar } from './validacao-farmaceutica';
import { GlicemiasService, exigirEsquemaInsulinaValido } from '../glicemias/glicemias.service';
import { verificarSegundoProfissional } from './dupla-verificacao';
import { eAltoRisco } from './alto-risco';
import { exigirCondicoesValidas } from './condicoes-dose';
import { prepararInfusao } from './infusao-intermitente';
import { doseComposta } from './prescricao-entrada';
import { perfusoesPorMedicacao } from '../perfusoes/registo-perfusao';

export class VerificarLeituraDto {
  @IsUUID() @IsOptional() doenteId?: string;
  @IsString() @IsOptional() @MaxLength(200) pulseira?: string;
  @IsString() @IsOptional() @MaxLength(2000) medicamento?: string;
}

@UseGuards(JwtAuthGuard, RolesGuard)
@AcessoDoentePor('medicacao')
@Controller('medicacao')
export class MedicacaoController {
  constructor(
    private readonly medicacaoService: MedicacaoService,
    private readonly doenteService: DoenteService,
    private readonly pdfService: PdfService,
    private readonly prisma: PrismaService,
    private readonly glicemias: GlicemiasService,
  ) {}

  @QualquerProfissional()
  @Get('doente/:doenteId')
  async listarPorDoente(@Param('doenteId') doenteId: string, @Request() req: PedidoAutenticado) {
    await this.doenteService.assertAcessoDoente(req.user.sub, req.user.role, doenteId);
    return this.medicacaoService.listarPorDoente(doenteId);
  }

  @QualquerProfissional()
  @Get('doente/:doenteId/historico')
  async historicoAdministracao(@Param('doenteId') doenteId: string, @Request() req: PedidoAutenticado) {
    await this.doenteService.assertAcessoDoente(req.user.sub, req.user.role, doenteId);
    return this.medicacaoService.historicoAdministracao(doenteId);
  }

  @Roles('medico')
  @Post('prescrever')
  async prescrever(@Body() dto: PrescreverMedicacaoDto, @Request() req: PedidoAutenticado) {
    const condicoes = dto.condicoes?.length ? exigirCondicoesValidas(dto.condicoes) : undefined; // CLI-06
    if (dto.esquemaInsulina) {
      if (dto.infusao) throw new BadRequestException('Um esquema de insulina não se administra em perfusão curta.');
      // CLI-02: a dose da prescrição é a máxima do esquema (os limites de dose aplicam-se a ela).
      const { faixas } = exigirEsquemaInsulinaValido(dto.nome, dto.esquemaInsulina);
      const maxima = Math.max(...faixas.map((f) => f.unidades));
      return this.medicacaoService.prescrever({ ...dto, condicoes, infusao: undefined, dose: `${maxima} UI`, doseValor: undefined, doseUnidade: undefined, prescritoPorId: req.user.sub });
    }
    const preparada = dto.infusao ? prepararInfusao({ ...dto, dose: doseComposta(dto) }, dto.infusao) : null;
    const r = await this.medicacaoService.prescrever({ ...dto, condicoes, infusao: preparada?.infusao, prescritoPorId: req.user.sub });
    return { ...r, avisosInfusao: preparada?.avisos ?? [] };
  }

  @Roles('enfermeiro')
  @Post('propor')
  proporPrescricao(@Body() dto: ProporMedicacaoDto, @Request() req: PedidoAutenticado) {
    return this.medicacaoService.proporPrescricao({ ...dto, prescritoPorId: req.user.sub });
  }

  @Roles('medico', 'direcao')
  @Get('pendentes-aprovacao-medico')
  pendentesAprovacaoMedico(@Query('servico') servico?: string) {
    return this.medicacaoService.pendentesAprovacaoMedico(servico);
  }

  @Roles('medico') // QA-03: a direção não é prescritora
  @Patch(':id/aprovar-medico')
  aprovarPrescricaoMedico(@Param('id') id: string, @Request() req: PedidoAutenticado) {
    return this.medicacaoService.aprovarPrescricaoMedico(id, req.user.sub);
  }

  @Roles('medico')
  @Patch(':id/rejeitar-medico')
  rejeitarPrescricaoMedico(
    @Param('id') id: string,
    @Body() dto: RejeitarMedicacaoDto,
    @Request() req: PedidoAutenticado,
  ) {
    return this.medicacaoService.rejeitarPrescricaoMedico(id, req.user.sub, dto.motivoRejeicao);
  }

  @Roles('enfermeiro')
  @Post(':id/administrar')
  async registarAdministracao(
    @Param('id') id: string,
    @Body() dto: AdministrarMedicacaoDto,
    @Request() req: PedidoAutenticado,
  ) {
    // CLI-02: insulina por esquema — a dose tem de ser a do esquema para a glicemia registada
    // (até 60 min); o cálculo fica no registo. A dose prescrita é a máxima, por isso não se compara.
    const notaEsquema = await this.glicemias.confirmarDoseEsquema(id, dto.dose);
    if (notaEsquema) dto = { ...dto, dose: undefined, observacoes: [notaEsquema, dto.observacoes].filter(Boolean).join(' · ') };
    // FE-03: alto risco — dupla verificação por um segundo profissional autenticado (ver dupla-verificacao.ts).
    const med = await this.prisma.medicacao.findUnique({ where: { id }, select: { id: true, nome: true, perfusao: { select: { id: true } } } });
    if (med?.perfusao) throw new ConflictException('PERFUSAO: regista-se pelo início, mudança de saco ou fim da perfusão (MAR ou ficha do doente).'); // CLI-06
    const segundo = med ? await verificarSegundoProfissional(this.prisma, med, req.user.sub, { numeroFuncionario: dto.segundoVerificadorNumero, totpCode: dto.segundoVerificadorTotp }) : null;
    if (segundo) dto = { ...dto, observacoes: [`Alto risco — dupla verificação: ${segundo.nome} (n.º ${segundo.numeroFuncionario})`, dto.observacoes].filter(Boolean).join(' · ') };
    const registo = await this.medicacaoService.registarAdministracao({
      medicacaoId: id,
      doenteId: dto.doenteId,
      administradoPorId: req.user.sub,
      // Sem estes dois, os certos 3 e 4 nunca chegam ao serviço que os avalia.
      qrPayload: dto.qrPayload,
      dose: dto.dose,
      atestadoPeloEnfermeiro: dto.atestadoPeloEnfermeiro,
      via: dto.via,
      observacoes: dto.observacoes,
      justificacaoSOS: dto.justificacaoSOS,
      justificacaoNaoValidada: dto.justificacaoNaoValidada,
      justificacaoCondicao: dto.justificacaoCondicao,
      volumeInfundidoMl: dto.volumeInfundidoMl,
      leituraPulseira: dto.leituraPulseira,
      leituraMedicamento: dto.leituraMedicamento,
      leituraExcecao: dto.leituraExcecao,
      ocorridoEm: dto.ocorridoEm,
    });
    if (segundo) {
      await this.prisma.registoMedicacao.update({ where: { id: registo.id }, data: { segundoVerificadorId: segundo.id } });
    }
    return registo;
  }

  /** UX-08: verificar à cabeceira o que o leitor leu (pulseira, embalagem) antes de administrar. */
  @Roles('enfermeiro', 'medico')
  @Post(':id/verificar-leitura')
  verificarLeitura(@Param('id') id: string, @Body() dto: VerificarLeituraDto) {
    return this.medicacaoService.verificarLeitura(id, dto.doenteId, { pulseira: dto.pulseira, medicamento: dto.medicamento });
  }

  /** UX-08: etiqueta de unidose assinada pelo servidor (para imprimir e colar na unidose). */
  @Roles('enfermeiro', 'farmaceutico', 'medico')
  @Get(':id/etiqueta')
  etiqueta(@Param('id') id: string) {
    return this.medicacaoService.dadosEtiqueta(id);
  }

  @Roles('enfermeiro')
  @Post(':id/nao-administrar')
  naoAdministrar(
    @Param('id') id: string,
    @Body() dto: NaoAdministrarDto,
    @Request() req: PedidoAutenticado,
  ) {
    return this.medicacaoService.naoAdministrar({
      medicacaoId: id,
      registadoPorId: req.user.sub,
      motivo: dto.motivo,
    });
  }

  @Roles('medico', 'enfermeiro')
  @Patch(':id/descontinuar')
  descontinuar(@Param('id') id: string, @Body() dto: DescontinuarMedicacaoDto, @Request() req: PedidoAutenticado) {
    return this.medicacaoService.descontinuar(id, { id: req.user.sub, role: req.user.role }, dto.motivo);
  }

  // `:doenteId` e não `:id`: é o nome que a verificação global de acesso procura. Esta rota
  // já verificava à mão, mas era a única das sete com `doente/:id` que o fazia.
  @Get('doente/:doenteId/mar/pdf')
  @Roles('medico', 'enfermeiro', 'farmaceutico', 'chefe_enfermeiros')
  async marPdf(
    @Param('doenteId') doenteId: string,
    @Query('data') data: string | undefined,
    @Res() res: Response,
    @Request() req: PedidoAutenticado,
  ) {
    await this.doenteService.assertAcessoDoente(req.user.sub, req.user.role, doenteId);
    const buffer = await this.pdfService.gerarMar(doenteId, data);
    const dataLabel = data ? data.slice(0, 10) : new Date().toISOString().slice(0, 10);
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="MAR_${doenteId}_${dataLabel}.pdf"`,
      'Content-Length': buffer.length,
    });
    res.end(buffer);
  }

  /** As tomas deste turno dos doentes atribuídos — aparecem nas Tarefas; administra-se no MAR. */
  @Get('minhas-tomas')
  @Roles('enfermeiro')
  minhasTomas(@Request() req: PedidoAutenticado) {
    return tomasDoTurno(this.prisma, req.user.sub);
  }

  @QualquerProfissional() // só os doentes atribuídos ao próprio no turno
  @Get('mar')
  async mar(@Request() req: PedidoAutenticado) {
    // FE-03: o MAR sinaliza o alto risco (antes só a grelha do turno o fazia) — o diálogo pede a dupla verificação.
    const linhas = await this.medicacaoService.mar(req.user.sub);
    const perfusoes = await perfusoesPorMedicacao(this.prisma, linhas.map((l) => l.id)); // CLI-06
    return linhas.map((l) => ({ ...l, altoRisco: eAltoRisco(l.nome), perfusao: perfusoes.get(l.id) ?? null }));
  }

  @Roles('farmaceutico')
  @Get('pendentes-validacao')
  pendentesValidacao() {
    return this.medicacaoService.pendentesValidacao();
  }

  /** O número no menu do farmacêutico. */
  @Roles('farmaceutico')
  @Get('pendentes-validacao/contagem')
  contagemValidacao() {
    return contarPorValidar(this.prisma);
  }

  /** UX-08: o contexto clínico para validar sem sair da página. */
  @Roles('farmaceutico')
  @Get(':id/contexto-validacao')
  contextoValidacao(@Param('id') id: string) {
    return this.medicacaoService.contextoValidacao(id);
  }

  @Roles('farmaceutico')
  @Patch(':id/validar')
  validar(@Param('id') id: string, @Body() dto: ValidarMedicacaoDto, @Request() req: PedidoAutenticado) {
    return this.medicacaoService.validarPrescricao(id, req.user.sub, dto?.nota);
  }

  @Roles('farmaceutico')
  @Patch(':id/rejeitar')
  rejeitar(@Param('id') id: string, @Body() dto: RejeitarMedicacaoDto, @Request() req: PedidoAutenticado) {
    return this.medicacaoService.rejeitarPrescricao(id, req.user.sub, dto.motivoRejeicao);
  }

  @Roles('medico') // QA-05: só o prescritor assina (o serviço confirma que é o próprio)
  @Post(':id/assinar')
  assinar(@Param('id') id: string, @Body() dto: TotpCodeDto, @Request() req: PedidoAutenticado) {
    return this.medicacaoService.assinar(id, req.user.sub, dto.totpCode);
  }

  @QualquerProfissional()
  @Get('interacoes')
  async verificarInteracoes(@Query('doenteId') doenteId: string, @Query('nome') nome: string, @Request() req: PedidoAutenticado) {
    if (doenteId) {
      await this.doenteService.assertAcessoDoente(req.user.sub, req.user.role, doenteId);
    }
    return this.medicacaoService.verificarInteracoes(doenteId, nome);
  }

  @Post('verificar-5-certos')
  @Roles('medico', 'enfermeiro', 'chefe_enfermeiros', 'auxiliar', 'tecnico_saude')
  verificar5Certos(@Body() dto: Verificar5CertosDto) {
    return this.medicacaoService.verificar5Certos(dto.qrPayload, dto.doenteIdEsperado);
  }

  @Get('timeline')
  @Roles('medico', 'enfermeiro', 'chefe_enfermeiros', 'farmaceutico')
  timeline(
    @Query('servico') servico: string,
    @Query('turno') turno: 'manha' | 'tarde' | 'noite',
    @Query('data') data?: string,
  ) {
    return this.medicacaoService.timeline(servico, turno ?? 'manha', data);
  }

  @Get('prescricoes-ativas')
  @Roles('medico', 'farmaceutico', 'chefe_enfermeiros', 'direcao')
  listarPrescricoesAtivas(@Query('servico') servico?: string) {
    return this.medicacaoService.listarPrescricoesAtivas(servico);
  }

  @Get('doente/:doenteId/interacoes')
  @Roles('medico', 'enfermeiro', 'farmaceutico', 'chefe_enfermeiros')
  async listarInteracoesPorDoente(@Param('doenteId') doenteId: string, @Request() req: PedidoAutenticado) {
    await this.doenteService.assertAcessoDoente(req.user.sub, req.user.role, doenteId);
    return this.medicacaoService.listarInteracoesPorDoente(doenteId);
  }

  @Get('ajuste-renal')
  @Roles('medico', 'farmaceutico', 'chefe_enfermeiros')
  async ajusteRenal(
    @Query('doenteId') doenteId: string,
    @Query('medicamento') medicamento: string,
    @Request() req: PedidoAutenticado,
  ) {
    if (doenteId) {
      await this.doenteService.assertAcessoDoente(req.user.sub, req.user.role, doenteId);
    }
    return this.medicacaoService.calcularAjusteRenal(doenteId, medicamento);
  }
}
