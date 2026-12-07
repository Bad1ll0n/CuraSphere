import { HORAS_TURNO, turnoDeEscalaEmCurso } from '@org/shared';
import type { PrismaService } from '../prisma/prisma.service';
import { chaveDiaClinico, inicioDoDiaClinico } from '../common/clinico/dia-clinico.helper';
import { tomasPlaneadas, classificarTomas, JANELA_ANTES_MS, JANELA_DEPOIS_MS, type EstadoToma } from './posologia';
import { eAltoRisco } from './alto-risco';

export interface TomaDoTurno {
  doenteId: string;
  doenteNome: string;
  cama: string | null;
  medicacaoId: string;
  nome: string;
  dose: string;
  via: string;
  /** ISO — a hora planeada. */
  hora: string;
  estado: EstadoToma;
  altoRisco: boolean;
}

/**
 * As tomas de medicação deste turno dos doentes atribuídos ao profissional — para as Tarefas.
 *
 * Não são tarefas guardadas: saem das prescrições ativas (os mesmos horários do MAR e da
 * timeline do turno) e dos registos de administração. Por isso não há duas fontes de verdade:
 * quando a toma é registada no MAR (com a leitura da pulseira e os 5 certos), passa a
 * "administrada" aqui sem mais nada. Os doentes são os da atribuição do turno, como no MAR.
 */
export async function tomasDoTurno(prisma: PrismaService, utilizadorId: string, agora = new Date()): Promise<TomaDoTurno[]> {
  // O turno da escala em curso, na hora do hospital; a noite (00–08) tem na escala a data da véspera.
  const inicioDia = inicioDoDiaClinico(agora);
  const { tipo, diasAtras } = turnoDeEscalaEmCurso(Math.floor((agora.getTime() - inicioDia.getTime()) / 60_000)).emCurso;
  const diaStr = chaveDiaClinico(new Date(inicioDia.getTime() + 12 * 3_600_000 - diasAtras * 86_400_000));

  const atribuicoes = await prisma.atribuicaoHorarioTurno.findMany({
    where: {
      utilizadorId,
      horarioTurno: { tipo, data: { gte: new Date(diaStr + 'T00:00:00.000Z'), lte: new Date(diaStr + 'T23:59:59.999Z') } },
    },
    select: { doenteId: true },
  });
  const doenteIds = [...new Set(atribuicoes.map((a) => a.doenteId))];
  if (doenteIds.length === 0) return [];

  const { inicio, fim } = HORAS_TURNO[tipo];
  // As horas de serviço são as do dia de hoje (a noite é 00–08 de hoje).
  const de = new Date(inicioDia.getTime() + inicio * 3_600_000);
  const ate = new Date(inicioDia.getTime() + fim * 3_600_000);

  const meds = await prisma.medicacao.findMany({
    where: { doenteId: { in: doenteIds }, ativo: true, deletedAt: null, doente: { ativo: true, dataAlta: null } },
    select: {
      id: true, nome: true, dose: true, via: true, frequencia: true, iniciadoEm: true,
      doente: { select: { id: true, nome: true, cama: { select: { numero: true } } } },
      registos: {
        where: { naoAdministrada: false, administradoEm: { gte: new Date(de.getTime() - JANELA_DEPOIS_MS), lt: new Date(ate.getTime() + JANELA_ANTES_MS) } },
        select: { administradoEm: true },
      },
    },
  });

  const tomas: TomaDoTurno[] = [];
  for (const m of meds) {
    const planeadas = tomasPlaneadas(m.frequencia, de, ate, m.iniciadoEm);
    for (const t of classificarTomas(planeadas, m.registos.map((r) => r.administradoEm), agora)) {
      tomas.push({
        doenteId: m.doente.id, doenteNome: m.doente.nome, cama: m.doente.cama?.numero ?? null,
        medicacaoId: m.id, nome: m.nome, dose: m.dose, via: m.via,
        hora: t.hora.toISOString(), estado: t.estado, altoRisco: eAltoRisco(m.nome),
      });
    }
  }
  return tomas.sort((a, b) => a.hora.localeCompare(b.hora) || a.doenteNome.localeCompare(b.doenteNome, 'pt'));
}
