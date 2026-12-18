import { NotFoundException } from '@nestjs/common';
import type { PrismaService } from '../prisma/prisma.service';
import { eAntimicrobiano } from '../stewardship/stewardship.service';
import { normalizarDci } from '../catalogo/catalogo-nacional';
import { eAltoRisco } from './alto-risco';
import { detetarConflitoAlergia } from './alergias.helper';
import { ajusteRenal, estadioKdigo } from './ajuste-renal';
import { verificarInteracao } from './interacoes';
import { eSOS, parsearDose, tomasPorDia, verificarDoseMaxima } from './limites-dose';

type Renal = { tfg: number; nota?: string; creatinina: number; unidade: string } | null;

/** UX-08: peso de cada motivo de prioridade na fila de validação. */
function pesoPrioridade(p: { antimicrobiano: boolean; altoRisco: boolean; primeiraDosePorDar: boolean }): number {
  return (p.antimicrobiano ? 4 : 0) + (p.altoRisco ? 2 : 0) + (p.primeiraDosePorDar ? 1 : 0);
}

/** O que está à espera do farmacêutico — o mesmo filtro na fila e no contador do menu. */
const POR_VALIDAR = { ativo: true, estadoValidacao: null, deletedAt: null };

/** Quantas prescrições estão por validar (todas, não só a página da fila). */
export async function contarPorValidar(prisma: PrismaService): Promise<{ count: number }> {
  return { count: await prisma.medicacao.count({ where: POR_VALIDAR }) };
}

/**
 * UX-08: a fila do farmacêutico, por prioridade (antimicrobiano, alto risco, 1.ª dose ainda por
 * dar) e depois pela antiguidade — a mais antiga primeiro. Antes vinha da mais recente para a
 * mais antiga, e o Meropenem de uma sépsis ficava 32 h no fundo da lista.
 */
export async function filaValidacao(prisma: PrismaService, page = 1, limit = 100) {
  const linhas = await prisma.medicacao.findMany({
    where: POR_VALIDAR,
    include: {
      doente: { select: { id: true, nome: true, numeroProcesso: true, dataNascimento: true, cama: { select: { numero: true, quarto: true } } } },
      prescritoPor: { select: { nome: true, role: true } },
      _count: { select: { registos: { where: { naoAdministrada: false } } } },
    },
    orderBy: { iniciadoEm: 'asc' },
    take: limit,
    skip: (page - 1) * limit,
  });
  const agora = Date.now();
  return linhas
    .map(({ _count, ...l }) => {
      const prioridade = { antimicrobiano: eAntimicrobiano(l.nome), altoRisco: eAltoRisco(l.nome), primeiraDosePorDar: _count.registos === 0 };
      return { ...l, prioridade, esperaMin: Math.max(0, Math.round((agora - l.iniciadoEm.getTime()) / 60_000)) };
    })
    .sort((a, b) => pesoPrioridade(b.prioridade) - pesoPrioridade(a.prioridade) || b.esperaMin - a.esperaMin);
}

/**
 * UX-08: o que o farmacêutico precisa de ver para validar sem sair do ecrã — idade, peso, TFG,
 * alergias (e conflito), as outras prescrições ativas, interações, duplicações e dose máxima,
 * indicação e duração.
 */
export async function contextoValidacao(prisma: PrismaService, id: string, tfgDoDoente: (doenteId: string) => Promise<Renal>) {
  const med = await prisma.medicacao.findFirst({
    where: { id, deletedAt: null },
    select: {
      id: true, nome: true, dose: true, via: true, frequencia: true, indicacao: true, duracaoDias: true, dataFimPrevista: true,
      condicoes: true, infusao: true, regimeInsulina: true, unidadesInsulina: true, esquemaInsulina: true, iniciadoEm: true, maxDosesDia: true, intervaloMinimoH: true, estadoValidacao: true,
      prescritoPor: { select: { nome: true } },
      doente: {
        select: {
          id: true, nome: true, numeroProcesso: true, dataNascimento: true, sexo: true, pesoReferenciaKg: true,
          alergias: { where: { deletedAt: null }, select: { alergenio: true, severidade: true } },
        },
      },
    },
  });
  if (!med) throw new NotFoundException(`Medicação (ID ${id}) não encontrada`);
  const [outras, renal] = await Promise.all([
    prisma.medicacao.findMany({
      where: { doenteId: med.doente.id, ativo: true, deletedAt: null, id: { not: id } },
      select: { id: true, nome: true, dose: true, via: true, frequencia: true, estadoValidacao: true },
      orderBy: { iniciadoEm: 'asc' },
    }),
    tfgDoDoente(med.doente.id),
  ]);
  const conflito = detetarConflitoAlergia(med.nome, med.doente.alergias);
  const dose = parsearDose(med.dose);
  const doseMaxima = dose ? verificarDoseMaxima(med.nome, dose, eSOS(med.frequencia) ? (med.maxDosesDia ?? null) : tomasPorDia(med.frequencia)) : null;
  const principio = (nome: string) => normalizarDci(nome.split(/\s+/)[0] ?? '');
  const ajuste = renal ? ajusteRenal(med.nome, renal.tfg) : null;
  return {
    medicacao: {
      id: med.id, nome: med.nome, dose: med.dose, via: med.via, frequencia: med.frequencia, indicacao: med.indicacao,
      condicoes: med.condicoes, infusao: med.infusao, regimeInsulina: med.regimeInsulina, unidadesInsulina: med.unidadesInsulina, esquemaInsulina: med.esquemaInsulina, intervaloMinimoH: med.intervaloMinimoH, maxDosesDia: med.maxDosesDia, // CLI-06
      duracaoDias: med.duracaoDias, dataFimPrevista: med.dataFimPrevista, iniciadoEm: med.iniciadoEm,
      prescritoPor: med.prescritoPor?.nome ?? null, estadoValidacao: med.estadoValidacao,
      prioridade: { antimicrobiano: eAntimicrobiano(med.nome), altoRisco: eAltoRisco(med.nome) },
    },
    doente: {
      id: med.doente.id, nome: med.doente.nome, numeroProcesso: med.doente.numeroProcesso, sexo: med.doente.sexo,
      idade: med.doente.dataNascimento ? Math.floor((Date.now() - med.doente.dataNascimento.getTime()) / (365.25 * 86_400_000)) : null,
      pesoKg: med.doente.pesoReferenciaKg ?? null,
    },
    renal: renal ? { tfg: renal.tfg, estadio: estadioKdigo(renal.tfg), creatinina: renal.creatinina, unidade: renal.unidade, ajuste: ajuste?.texto ?? null } : null,
    alergias: med.doente.alergias,
    conflitoAlergia: conflito ? conflito.alergia.alergenio : null,
    outras,
    interacoes: verificarInteracao(med.nome, outras.map((o) => o.nome)),
    duplicacoes: outras.filter((o) => principio(o.nome) && principio(o.nome) === principio(med.nome)).map((o) => o.nome),
    doseMaxima: doseMaxima?.motivo ?? null,
  };
}
