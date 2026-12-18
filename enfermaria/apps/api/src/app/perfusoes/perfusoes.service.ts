import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import {
  avaliarPerfusao, calcularRitmoMlH, concentracaoPerfusao, doseAoRitmo,
  type AcessoPerfusao, type ComposicaoPerfusao, type EstadoPerfusao, type TipoPerfusao,
} from '@org/shared';
import type { Perfusao } from '../../generated/prisma';
import { PrismaService } from '../prisma/prisma.service';
import { MedicacaoService } from '../medicacao/medicacao.service';
import { descontinuarMedicacao } from '../medicacao/descontinuacao';
import { verificarSegundoProfissional } from '../medicacao/dupla-verificacao';
import { resolverHoraDoAto } from '../common/clinico/hora-do-ato';
import { registarEventoPerfusao, resumoPerfusao, type NovoEvento } from './registo-perfusao';
import type { AlterarRitmoDto, AtoPerfusaoDto, IniciarPerfusaoDto, PrescreverPerfusaoDto, PrescreverRitmoDto, TerminarPerfusaoDto, VerificarPerfusaoDto } from './dto/perfusoes.dto';

const MIN_JUSTIFICACAO = 20;
export const FREQUENCIA_PERFUSAO = 'contínua (perfusão)';
const num = (v: number) => v.toString().replace('.', ',');

type ComNome = Perfusao & { medicacao: { id: string; nome: string; ativo: boolean } };

/** "18 ml/h (25000 UI em Cloreto de sódio 0,9% 250 ml; 25 UI/kg/h)" — o que o MAR e os PDF mostram. */
export function textoDose(p: {
  tipo: string; solucao: string; volumeMl: number; farmacoQuantidade?: number | null; farmacoUnidade?: string | null;
  doseRitmo: number; doseRitmoUnidade: string; ritmoMlH: number;
}): string {
  const conteudo = p.tipo === 'medicamento' ? `${num(p.farmacoQuantidade ?? 0)} ${p.farmacoUnidade} em ${p.solucao} ${p.volumeMl} ml` : `saco de ${p.volumeMl} ml`;
  const dose = p.doseRitmoUnidade === 'mL/h' ? '' : `; ${num(p.doseRitmo)} ${p.doseRitmoUnidade}`;
  return `${num(p.ritmoMlH)} ml/h (${conteudo}${dose})`;
}

/**
 * CLI-06 — perfusões e fluidoterapia. A prescrição é uma `Medicacao` (alergias, interações,
 * duplicação e validação da farmácia são as mesmas) com os campos da perfusão; o início e cada saco
 * são administrações no MAR; e cada registo lança no balanço hídrico o volume que entrou.
 */
@Injectable()
export class PerfusoesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly medicacao: MedicacaoService,
  ) {}

  async prescrever(dto: PrescreverPerfusaoDto, medicoId: string) {
    const doente = await this.prisma.doente.findUnique({ where: { id: dto.doenteId }, select: { pesoReferenciaKg: true } });
    if (!doente) throw new NotFoundException('Doente não encontrado');
    const medicamento = dto.tipo === 'medicamento';
    if (medicamento && dto.potassioMmol) throw new BadRequestException('O potássio prescreve-se em fluidoterapia, em mmol por saco.');
    const composicao: ComposicaoPerfusao = {
      volumeMl: dto.volumeMl, pesoKg: dto.pesoKg ?? doente.pesoReferenciaKg,
      farmacoQuantidade: medicamento ? dto.farmacoQuantidade : null, farmacoUnidade: medicamento ? dto.farmacoUnidade : null,
    };
    const nome = medicamento
      ? (dto.nome ?? '').trim()
      : `${dto.solucao}${dto.potassioMmol ? ` + cloreto de potássio ${num(dto.potassioMmol)} mmol` : ''}`;
    const ritmoMlH = this.ritmo(composicao, dto.ritmo, dto.ritmoUnidade);

    const titulavel = dto.ritmoMin !== undefined || dto.ritmoMax !== undefined;
    let ritmoMinMlH: number | null = null;
    let ritmoMaxMlH: number | null = null;
    if (titulavel) {
      if (dto.ritmoMin === undefined || dto.ritmoMax === undefined || !dto.alvoTitulacao?.trim()) {
        throw new BadRequestException('Uma perfusão titulável precisa do mínimo, do máximo e do alvo.');
      }
      ritmoMinMlH = this.ritmo(composicao, dto.ritmoMin, dto.ritmoUnidade);
      ritmoMaxMlH = this.ritmo(composicao, dto.ritmoMax, dto.ritmoUnidade);
      if (ritmoMinMlH > ritmoMlH || ritmoMlH > ritmoMaxMlH) throw new BadRequestException('O ritmo inicial tem de estar entre o mínimo e o máximo.');
    }

    // Os limites aplicam-se ao ritmo mais alto que a prescrição permite.
    const { justificacaoLimite, avisos } = this.verificarLimites({
      ...composicao, nome, tipo: dto.tipo, solucao: dto.solucao, acesso: dto.acesso, potassioMmol: dto.potassioMmol, ritmoMlH: ritmoMaxMlH ?? ritmoMlH,
    }, dto.justificacaoLimite);

    const dados = {
      tipo: dto.tipo, solucao: dto.solucao, volumeMl: dto.volumeMl,
      farmacoQuantidade: composicao.farmacoQuantidade ?? null, farmacoUnidade: composicao.farmacoUnidade ?? null,
      doseRitmo: dto.ritmo, doseRitmoUnidade: dto.ritmoUnidade,
    };
    let perfusaoId = '';
    const medicacao = await this.medicacao.prescrever({
      doenteId: dto.doenteId, nome, via: 'iv', frequencia: FREQUENCIA_PERFUSAO, prescritoPorId: medicoId,
      dose: textoDose({ ...dados, ritmoMlH }), indicacao: dto.indicacao,
      catalogoId: dto.catalogoId, justificacaoForaCatalogo: dto.justificacaoForaCatalogo,
      forcarApesarDeAlergia: dto.forcarApesarDeAlergia, justificativaOverride: dto.justificativaOverride,
      forcarDuplicacao: dto.forcarDuplicacao, justificativaDuplicacao: dto.justificativaDuplicacao,
      forcarInteracao: dto.forcarInteracao, justificativaInteracao: dto.justificativaInteracao,
    }, async (tx, medicacaoId) => {
      const p = await tx.perfusao.create({
        data: {
          ...dados, medicacaoId, doenteId: dto.doenteId, acesso: dto.acesso, potassioMmol: dto.potassioMmol ?? null,
          pesoKg: composicao.pesoKg ?? null, ritmoPrescritoMlH: ritmoMlH, ritmoMinMlH, ritmoMaxMlH,
          alvoTitulacao: titulavel ? dto.alvoTitulacao?.trim() : null, duracaoH: dto.duracaoH ?? null, justificacaoLimite,
        },
      });
      perfusaoId = p.id;
    });
    return { id: perfusaoId, ritmoMlH, avisos: [...avisos, ...(medicacao.avisoRenal ? [medicacao.avisoRenal] : [])], medicacao };
  }

  async listarPorDoente(doenteId: string, agora: Date = new Date()) {
    const lista = await this.prisma.perfusao.findMany({
      where: { doenteId },
      orderBy: { criadaEm: 'desc' },
      take: 30,
      include: {
        medicacao: {
          select: {
            id: true, nome: true, dose: true, indicacao: true, ativo: true, estadoValidacao: true, motivoDescontinuacao: true,
            prescritoPor: { select: { nome: true } },
          },
        },
        eventos: {
          orderBy: [{ ocorridoEm: 'desc' }, { registadoEm: 'desc' }], take: 15,
          include: { registadoPor: { select: { nome: true } }, segundoVerificador: { select: { nome: true } } },
        },
      },
    });
    return lista.map((p) => ({
      ...p, ...resumoPerfusao(p, agora),
      concentracao: concentracaoPerfusao(p),
      doseAtual: p.ritmoAtualMlH ? doseAoRitmo(p, p.ritmoAtualMlH, p.doseRitmoUnidade) : null,
    }));
  }

  /** O médico muda o ritmo: a prescrição volta à farmácia e o enfermeiro vê "ritmo por aplicar". */
  async prescreverRitmo(id: string, dto: PrescreverRitmoDto, medicoId: string) {
    const p = await this.aberta(id);
    const ritmoMlH = this.ritmo(p, dto.ritmo, p.doseRitmoUnidade);
    const { justificacaoLimite, avisos } = this.verificarLimites({
      ...p, nome: p.medicacao.nome, tipo: p.tipo as TipoPerfusao, acesso: p.acesso as AcessoPerfusao, ritmoMlH,
    }, dto.justificacaoLimite);
    // Fora do intervalo de titulação anterior, o intervalo deixa de valer.
    const mantem = p.ritmoMinMlH != null && p.ritmoMaxMlH != null && ritmoMlH >= p.ritmoMinMlH && ritmoMlH <= p.ritmoMaxMlH;
    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.perfusao.updateMany({
        where: { id, versao: p.versao },
        data: {
          versao: { increment: 1 }, doseRitmo: dto.ritmo, ritmoPrescritoMlH: ritmoMlH,
          ...(mantem ? {} : { ritmoMinMlH: null, ritmoMaxMlH: null, alvoTitulacao: null }),
          ...(justificacaoLimite ? { justificacaoLimite } : {}),
        },
      });
      if (!count) throw new ConflictException('Outro profissional acabou de registar nesta perfusão — atualize e confirme.');
      await tx.medicacao.update({
        where: { id: p.medicacaoId },
        data: {
          dose: textoDose({ ...p, doseRitmo: dto.ritmo, ritmoMlH }), prescritoPorId: medicoId,
          estadoValidacao: null, validadoPorId: null, validadaEm: null, assinadoEm: null, assinadoPorId: null,
        },
      });
      await tx.eventoPerfusao.create({
        data: {
          perfusaoId: id, tipo: 'nova_prescricao', ocorridoEm: new Date(), registadoPorId: medicoId, ritmoMlH,
          observacoes: `${num(p.ritmoPrescritoMlH)} → ${num(ritmoMlH)} mL/h${mantem || p.ritmoMinMlH == null ? '' : ' (deixa de ser titulável)'}`,
        },
      });
    });
    return { id, ritmoMlH, avisos };
  }

  iniciar(id: string, dto: IniciarPerfusaoDto, enfermeiroId: string) {
    return this.novoSaco(id, dto, enfermeiroId, ['prescrita'], 'inicio');
  }

  mudarSaco(id: string, dto: IniciarPerfusaoDto, enfermeiroId: string) {
    return this.novoSaco(id, dto, enfermeiroId, ['a_correr', 'parada'], 'mudanca_saco');
  }

  async verificar(id: string, dto: VerificarPerfusaoDto, enfermeiroId: string) {
    const p = await this.em(id, ['a_correr']);
    if (!dto.corre && (dto.observacoes ?? '').trim().length < 3) throw new BadRequestException('A perfusão não corre — descreva porquê e o que fez.');
    const r = await this.gravar(p, dto, enfermeiroId, dto.corre
      ? { tipo: 'verificacao', estado: 'a_correr', ritmoMlH: p.ritmoAtualMlH }
      : { tipo: 'paragem', estado: 'parada', ritmoMlH: null });
    return { ...r, avisos: dto.corre && r.sacoVazio ? ['Pela estimativa, o saco já devia ter acabado — confirme o volume na bomba.'] : [] };
  }

  async alterarRitmo(id: string, dto: AlterarRitmoDto, enfermeiroId: string) {
    const p = await this.em(id, ['a_correr']);
    this.exigirRitmoPrescrito(p, dto.ritmoMlH);
    const segundo = await verificarSegundoProfissional(this.prisma, p.medicacao, enfermeiroId, { numeroFuncionario: dto.segundoVerificadorNumero, totpCode: dto.segundoVerificadorTotp });
    return this.gravar(p, dto, enfermeiroId, { tipo: 'alteracao_ritmo', estado: 'a_correr', ritmoMlH: dto.ritmoMlH, segundoVerificadorId: segundo?.id });
  }

  async retomar(id: string, dto: AtoPerfusaoDto, enfermeiroId: string) {
    const p = await this.em(id, ['parada']);
    if (p.volumeNoSacoMl < 0.5) throw new ConflictException('O saco acabou — registe a mudança de saco.');
    return this.gravar(p, dto, enfermeiroId, { tipo: 'retoma', estado: 'a_correr', ritmoMlH: p.ritmoPrescritoMlH });
  }

  /**
   * Terminar descontinua a prescrição. Se foi um enfermeiro e a duração prescrita ainda não passou,
   * o prescritor recebe a tarefa de confirmar (QA-14); se a perfusão acabou no prazo, não.
   */
  async terminar(id: string, dto: TerminarPerfusaoDto, autor: { id: string; role: string }) {
    const p = await this.aberta(id);
    const ocorridoEm = resolverHoraDoAto(dto.ocorridoEm);
    const inicio = await this.prisma.eventoPerfusao.findFirst({ where: { perfusaoId: id, tipo: 'inicio' }, select: { ocorridoEm: true } });
    const concluida = !!inicio && !!p.duracaoH && ocorridoEm.getTime() - inicio.ocorridoEm.getTime() >= p.duracaoH * 3_600_000 * 0.95;
    await descontinuarMedicacao(this.prisma, p.medicacaoId, autor, dto.motivo, { concluida, perfusao: { ocorridoEm, volumeBombaMl: dto.volumeBombaMl } });
    return { id, estado: 'terminada' as const };
  }

  private async novoSaco(id: string, dto: IniciarPerfusaoDto, enfermeiroId: string, estados: EstadoPerfusao[], tipo: 'inicio' | 'mudanca_saco') {
    const p = await this.em(id, estados);
    const { volumeBombaMl, segundoVerificadorNumero, segundoVerificadorTotp, ...administracao } = dto;
    // A mesma hora na administração e no evento (sem `ocorridoEm`, "agora" seria lido duas vezes).
    const ocorridoEm = resolverHoraDoAto(dto.ocorridoEm);
    const segundo = await verificarSegundoProfissional(this.prisma, p.medicacao, enfermeiroId, { numeroFuncionario: segundoVerificadorNumero, totpCode: segundoVerificadorTotp });
    // Um saco novo mantém o ritmo em curso; parada ou por iniciar, arranca no prescrito.
    const ritmoMlH = p.estado === 'a_correr' && p.ritmoAtualMlH ? p.ritmoAtualMlH : p.ritmoPrescritoMlH;
    const registo = await this.medicacao.registarAdministracao({
      ...administracao, ocorridoEm: ocorridoEm.toISOString(), medicacaoId: p.medicacaoId, administradoPorId: enfermeiroId,
      observacoes: [
        tipo === 'inicio' ? 'Início da perfusão' : 'Mudança de saco',
        segundo && `Alto risco — dupla verificação: ${segundo.nome} (n.º ${segundo.numeroFuncionario})`,
        dto.observacoes,
      ].filter(Boolean).join(' · '),
    }, async (tx, registoId) => {
      await registarEventoPerfusao(tx, p, {
        tipo, ocorridoEm, autorId: enfermeiroId, segundoVerificadorId: segundo?.id, volumeBombaMl,
        estado: 'a_correr', ritmoMlH, sacoNovo: true, observacoes: dto.observacoes,
      });
      if (segundo) await tx.registoMedicacao.update({ where: { id: registoId }, data: { segundoVerificadorId: segundo.id } });
    });
    return { id, registoId: registo.id, ritmoMlH, avisos: registo.avisos };
  }

  private async gravar(p: ComNome, dto: AtoPerfusaoDto, autorId: string, e: Pick<NovoEvento, 'tipo' | 'estado' | 'ritmoMlH' | 'segundoVerificadorId'>) {
    const r = await this.prisma.$transaction((tx) => registarEventoPerfusao(tx, p, {
      ...e, ocorridoEm: resolverHoraDoAto(dto.ocorridoEm), autorId, volumeBombaMl: dto.volumeBombaMl, observacoes: dto.observacoes,
    }));
    return { id: p.id, estado: e.estado, volumeMl: Math.round(r.volumeMl), sacoVazio: r.sacoVazio };
  }

  private exigirRitmoPrescrito(p: Perfusao, ritmoMlH: number) {
    if (ritmoMlH === p.ritmoPrescritoMlH) return;
    if (p.ritmoMinMlH != null && p.ritmoMaxMlH != null) {
      if (ritmoMlH >= p.ritmoMinMlH && ritmoMlH <= p.ritmoMaxMlH) return;
      throw new ConflictException(`RITMO: ${num(ritmoMlH)} mL/h está fora do intervalo prescrito (${num(p.ritmoMinMlH)}–${num(p.ritmoMaxMlH)} mL/h). Contacte o médico.`);
    }
    throw new ConflictException(`RITMO: o ritmo prescrito é ${num(p.ritmoPrescritoMlH)} mL/h. Para outro, o médico altera a prescrição.`);
  }

  private ritmo(c: ComposicaoPerfusao, dose: number, unidade: string): number {
    const r = calcularRitmoMlH(c, dose, unidade);
    if ('erro' in r) throw new BadRequestException(r.erro);
    return r.mlH;
  }

  private verificarLimites(p: Parameters<typeof avaliarPerfusao>[0], justificacao?: string) {
    const a = avaliarPerfusao(p);
    if (a.recusas.length) throw new BadRequestException(a.recusas.join(' '));
    const texto = (justificacao ?? '').trim();
    if (a.limites.length && texto.length < MIN_JUSTIFICACAO) {
      throw new ConflictException(`LIMITE_PERFUSAO: ${a.limites.join('; ')}. Para prescrever mesmo assim, envie justificacaoLimite (mínimo ${MIN_JUSTIFICACAO} caracteres).`);
    }
    return { justificacaoLimite: a.limites.length ? `${texto} [${a.limites.join('; ')}]`.slice(0, 1000) : null, avisos: a.avisos };
  }

  private async aberta(id: string): Promise<ComNome> {
    const p = await this.prisma.perfusao.findUnique({ where: { id }, include: { medicacao: { select: { id: true, nome: true, ativo: true } } } });
    if (!p) throw new NotFoundException('Perfusão não encontrada');
    if (p.estado === 'terminada' || !p.medicacao.ativo) throw new ConflictException('Esta perfusão já terminou.');
    return p;
  }

  private async em(id: string, estados: EstadoPerfusao[]): Promise<ComNome> {
    const p = await this.aberta(id);
    if (!estados.includes(p.estado as EstadoPerfusao)) {
      const motivo = { prescrita: 'ainda não foi iniciada', a_correr: 'já está a correr', parada: 'está parada', terminada: 'já terminou' }[p.estado as EstadoPerfusao];
      throw new ConflictException(`Esta perfusão ${motivo} — atualize o ecrã.`);
    }
    return p;
  }
}
