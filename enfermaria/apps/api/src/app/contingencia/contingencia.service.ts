import { ForbiddenException, Injectable } from '@nestjs/common';
import type { Prisma, TipoTurno } from '../../generated/prisma';
import { PrismaService } from '../prisma/prisma.service';
import { TenantContextService } from '../prisma/tenant-context.service';
import { AcessoLeituraService } from '../common/auditoria/acesso-leitura.service';
import { chaveDiaClinico } from '../common/clinico/dia-clinico.helper';
import { classificarTomas, JANELA_ANTES_MS, tomasPlaneadas, type EstadoToma } from '../medicacao/posologia';
import { eAltoRisco } from '../medicacao/alto-risco';
import type { UtilizadorAutenticado } from '../auth/pedido-autenticado';

/**
 * Chefias que podem tirar a folha de um serviço inteiro (o enfermeiro/médico tira a dos seus doentes
 * do turno). Igual a `ROLES_CHEFIAS` de `@org/shared` (PR #189) — trocar por essa constante quando
 * entrar.
 */
export const CHEFIAS_FOLHA = [
  'supervisor_enfermagem', 'chefe_enfermeiros', 'head_nurse', 'chefe_medicos', 'diretor_medico', 'medico_gestor',
];

/** Horas cobertas pela folha: o turno actual e o seguinte, com folga. */
export const HORAS_FOLHA = 24;
/**
 * E as últimas horas: uma falha a meio do turno apanha tomas já em atraso, que são as que mais
 * importam — vêm marcadas como dadas ou em atraso.
 */
export const HORAS_PASSADAS = 8;

export interface TomaFolha { hora: string; estado: EstadoToma }
export interface MedicacaoFolha {
  id: string; nome: string; dose: string; via: string; frequencia: string;
  indicacao: string | null; altoRisco: boolean; ultimaAdministracao: string | null; tomas: TomaFolha[];
}
export interface DoenteFolha {
  id: string; nome: string; numeroProcesso: string; dataNascimento: string | null;
  cama: string | null; quarto: string | null; isolamento: boolean; diagnostico: string | null;
  avaliacaoAlergias: string; alergias: Array<{ alergenio: string; severidade: string; reacao: string | null }>;
  news2: { valor: number; em: string } | null;
  medicacao: MedicacaoFolha[];
}
export interface FolhaContingencia {
  geradaEm: string; validaAte: string; ambito: 'meus-doentes' | 'servico'; servico: string | null;
  geradaPor: string | null; doentes: DoenteFolha[];
}

/** Mesma fronteira de turno que o MAR (`MedicacaoService.mar`). */
function turnoAtual(agora: Date): { tipo: TipoTurno; dia: string } {
  const min = agora.getHours() * 60 + agora.getMinutes();
  const ref = new Date(agora);
  let tipo: TipoTurno;
  if (min >= 8 * 60 && min < 16 * 60 + 30) tipo = 'manha';
  else if (min >= 16 * 60 && min < 23 * 60 + 30) tipo = 'tarde';
  else { tipo = 'noite'; if (min < 8 * 60 + 30) ref.setDate(ref.getDate() - 1); }
  return { tipo, dia: chaveDiaClinico(ref) };
}

/**
 * Folha de contingência: o que é preciso à cabeceira para continuar a cuidar em segurança se o
 * sistema cair — identificação, alergias, último NEWS2 e a medicação com as tomas das próximas
 * 24 h. Imprime-se no início de cada turno (docs/CONTINGENCIA-CLINICA.md).
 */
@Injectable()
export class ContingenciaService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tenantContext: TenantContextService,
    private readonly leituras: AcessoLeituraService,
  ) {}

  /** Serviços com doentes internados — para a chefia escolher. */
  async servicos(u: UtilizadorAutenticado): Promise<string[]> {
    this.exigirChefia(u);
    const camas = await this.prisma.cama.findMany({
      where: { servico: { not: null }, doente: { isNot: null } },
      select: { servico: true },
      distinct: ['servico'],
      orderBy: { servico: 'asc' },
      take: 200,
    });
    return camas.map((c) => c.servico as string);
  }

  async folha(u: UtilizadorAutenticado, servico?: string, ip?: string | null): Promise<FolhaContingencia> {
    const agora = new Date();
    const fim = new Date(agora.getTime() + HORAS_FOLHA * 3_600_000);
    const inicio = new Date(agora.getTime() - HORAS_PASSADAS * 3_600_000);

    let filtro: Prisma.DoenteWhereInput;
    if (servico) {
      this.exigirChefia(u);
      filtro = { cama: { servico } };
    } else {
      // Os doentes atribuídos a este profissional no turno actual — o mesmo âmbito do MAR.
      const { tipo, dia } = turnoAtual(agora);
      const atrib = await this.prisma.atribuicaoHorarioTurno.findMany({
        where: {
          utilizadorId: u.sub,
          horarioTurno: { tipo, data: { gte: new Date(`${dia}T00:00:00.000Z`), lte: new Date(`${dia}T23:59:59.999Z`) } },
        },
        select: { doenteId: true },
        take: 500,
      });
      filtro = { id: { in: [...new Set(atrib.map((a) => a.doenteId))] } };
    }

    const doentes = await this.prisma.doente.findMany({
      where: { tenantId: this.tenantContext.tenantId, ativo: true, dataAlta: null, deletedAt: null, ...filtro },
      select: {
        id: true, nome: true, numeroProcesso: true, dataNascimento: true, diagnosticoPrincipal: true, avaliacaoAlergias: true,
        cama: { select: { numero: true, quarto: true, isolamento: true } },
        alergias: { where: { deletedAt: null }, select: { alergenio: true, severidade: true, reacao: true } },
        sinaisVitais: { where: { news2: { not: null } }, orderBy: { data: 'desc' }, take: 1, select: { news2: true, data: true } },
        medicacoes: {
          where: { ativo: true, deletedAt: null },
          orderBy: { iniciadoEm: 'asc' },
          select: {
            id: true, nome: true, dose: true, via: true, frequencia: true, indicacao: true, iniciadoEm: true,
            registos: {
              where: { naoAdministrada: false, deletedAt: null, administradoEm: { gte: new Date(inicio.getTime() - JANELA_ANTES_MS) } },
              orderBy: { administradoEm: 'desc' }, take: 50, select: { administradoEm: true },
            },
          },
        },
      },
      orderBy: { nome: 'asc' },
      take: 200,
    });

    // A última administração de sempre (uma toma diária dada ontem não está na janela acima).
    const ids = doentes.flatMap((d) => d.medicacoes.map((m) => m.id));
    const ultimas = ids.length === 0 ? [] : await this.prisma.registoMedicacao.groupBy({
      by: ['medicacaoId'],
      where: { medicacaoId: { in: ids }, naoAdministrada: false, deletedAt: null },
      _max: { administradoEm: true },
    });
    const ultimaDe = new Map(ultimas.map((x) => [x.medicacaoId, x._max.administradoEm]));

    const linhas: DoenteFolha[] = doentes
      .map((d) => ({
        id: d.id,
        nome: d.nome,
        numeroProcesso: d.numeroProcesso,
        dataNascimento: d.dataNascimento ? new Date(d.dataNascimento).toISOString() : null,
        cama: d.cama?.numero ?? null,
        quarto: d.cama?.quarto ?? null,
        isolamento: !!d.cama?.isolamento,
        diagnostico: d.diagnosticoPrincipal ?? null,
        avaliacaoAlergias: d.avaliacaoAlergias,
        alergias: d.alergias,
        news2: d.sinaisVitais?.[0]?.news2 != null ? { valor: d.sinaisVitais[0].news2, em: new Date(d.sinaisVitais[0].data).toISOString() } : null,
        medicacao: d.medicacoes.map((m) => ({
          id: m.id, nome: m.nome, dose: m.dose, via: m.via, frequencia: m.frequencia,
          indicacao: m.indicacao ?? null,
          altoRisco: eAltoRisco(m.nome),
          ultimaAdministracao: ultimaDe.get(m.id) ? new Date(ultimaDe.get(m.id) as Date).toISOString() : null,
          tomas: classificarTomas(tomasPlaneadas(m.frequencia, inicio, fim, m.iniciadoEm), m.registos.map((r) => r.administradoEm), agora)
            .map((t) => ({ hora: t.hora.toISOString(), estado: t.estado })),
        })),
      }))
      // Ordem da enfermaria: por cama.
      .sort((a, b) => (a.cama === null ? 1 : 0) - (b.cama === null ? 1 : 0) || (a.cama ?? '').localeCompare(b.cama ?? '', 'pt', { numeric: true }));

    // Uma folha com dados de vários doentes: cada um fica no trilho de leituras (quem viu o quê).
    for (const d of linhas) {
      this.leituras.registar({
        utilizadorId: u.sub, utilizadorNome: u.nome ?? null, utilizadorRole: u.role,
        entidadeTipo: 'doentes', entidadeId: d.id, rota: 'GET /contingencia/folha', ip: ip ?? null, resultado: 'concedido',
      });
    }

    return {
      geradaEm: agora.toISOString(),
      validaAte: fim.toISOString(),
      ambito: servico ? 'servico' : 'meus-doentes',
      servico: servico ?? null,
      geradaPor: u.nome ?? null,
      doentes: linhas,
    };
  }

  private exigirChefia(u: UtilizadorAutenticado) {
    if (!u.subRole || !CHEFIAS_FOLHA.includes(u.subRole)) {
      throw new ForbiddenException('Só as chefias podem tirar a folha de um serviço inteiro');
    }
  }
}
