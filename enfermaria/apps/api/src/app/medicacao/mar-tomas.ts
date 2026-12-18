import { avaliarCondicoes, insulinaDe, type CondicaoDose } from '@org/shared';
import type { PrismaService } from '../prisma/prisma.service';
import { lerCondicoes, ultimasMedidas } from './condicoes-dose';
import { lerInfusao } from './infusao-intermitente';
import { classificarTomas, JANELA_ANTES_MS, JANELA_DEPOIS_MS, tomasPlaneadas } from './posologia';

/** UX-07: janela de tomas planeadas que o MAR mostra (o turno que acabou e o seguinte). */
export const JANELA_MAR_ANTES_MS = 4 * 3_600_000;
export const JANELA_MAR_DEPOIS_MS = 8 * 3_600_000;

/**
 * UX-07: junta a cada linha do MAR as tomas planeadas à volta de agora (4 h para trás, 8 h para a
 * frente), cada uma com o estado — devida, em atraso ou administrada (e quando). As administrações
 * vêm à parte: os últimos 5 registos da linha não chegam para uma q1h.
 * CLI-06: nas doses condicionais, também o que as últimas medições dizem agora.
 */
export async function juntarTomasAoMar<L extends { id: string; doenteId: string; frequencia: string; iniciadoEm: Date; condicoes: unknown; infusao: unknown; regimeInsulina: string | null; unidadesInsulina: number | null; esquemaInsulina: unknown }>(
  prisma: PrismaService, linhas: L[], agora: Date = new Date(),
) {
  const inicio = new Date(agora.getTime() - JANELA_MAR_ANTES_MS);
  const fim = new Date(agora.getTime() + JANELA_MAR_DEPOIS_MS);
  const medidas = await ultimasMedidas(prisma, [...new Set(linhas.filter((l) => lerCondicoes(l.condicoes)).map((l) => l.doenteId))], agora);
  const administracoes = await prisma.registoMedicacao.findMany({
    where: {
      medicacaoId: { in: linhas.map((l) => l.id) },
      naoAdministrada: false,
      administradoEm: { gte: new Date(inicio.getTime() - JANELA_DEPOIS_MS), lt: new Date(fim.getTime() + JANELA_ANTES_MS) },
    },
    select: { medicacaoId: true, administradoEm: true },
  });
  return linhas.map(({ condicoes, infusao, regimeInsulina, unidadesInsulina, esquemaInsulina, ...l }) => ({
    ...l,
    insulina: insulinaDe({ regimeInsulina, unidadesInsulina, esquemaInsulina }),
    infusao: lerInfusao(infusao),
    avaliacaoCondicoes: lerCondicoes(condicoes) ? avaliarCondicoes(condicoes as CondicaoDose[], medidas.get(l.doenteId) ?? {}, agora) : null,
    tomas: classificarTomas(
      tomasPlaneadas(l.frequencia, inicio, fim, l.iniciadoEm),
      administracoes.filter((a) => a.medicacaoId === l.id).map((a) => a.administradoEm),
      agora,
    ),
  }));
}
