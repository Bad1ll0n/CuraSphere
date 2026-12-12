import type { PrismaService } from '../../prisma/prisma.service';
import { filtroHorarioTurnoAtivo } from './turno-em-curso';

export interface ProfissionalAlerta { id: string; role: string }

/**
 * Enfermeiros e médicos com o doente a cargo agora (conta ativa): o turno em curso e, na passagem,
 * também o que está a sair.
 *
 * As atribuições têm duas origens e contam as duas: a escala (`atribuicoes_horario_turno`) e o
 * turno aberto à mão (`atribuicoes_doente`). Os alertas só procuravam os enfermeiros na segunda:
 * com os doentes atribuídos pela escala, os enfermeiros não eram avisados.
 */
export async function equipaAtribuida(
  prisma: Pick<PrismaService, 'atribuicaoDoente' | 'atribuicaoHorarioTurno'>,
  doenteId: string,
  agora: Date = new Date(),
): Promise<ProfissionalAlerta[]> {
  const [turnoAberto, escala] = await Promise.all([
    prisma.atribuicaoDoente.findMany({
      where: { doenteId, turno: { dataInicio: { lte: agora }, dataFim: { gte: agora } }, enfermeiro: { ativo: true } },
      select: { enfermeiro: { select: { id: true, role: true } } },
    }),
    prisma.atribuicaoHorarioTurno.findMany({
      where: { doenteId, horarioTurno: filtroHorarioTurnoAtivo(agora), utilizador: { ativo: true, role: { in: ['enfermeiro', 'medico'] } } },
      select: { utilizador: { select: { id: true, role: true } } },
    }),
  ]);
  const todos = [...turnoAberto.map((a) => a.enfermeiro), ...escala.map((a) => a.utilizador)];
  return [...new Map(todos.map((p) => [p.id, p])).values()];
}

/**
 * Chefia a avisar (conta ativa): os chefes dos turnos abertos à mão ou, se não houver nenhum (a
 * escala não abre turnos), a chefia de enfermagem.
 */
export async function chefiaDeServico(
  prisma: Pick<PrismaService, 'turno' | 'utilizador'>,
  agora: Date = new Date(),
): Promise<string[]> {
  const turnos = await prisma.turno.findMany({
    where: { dataInicio: { lte: agora }, dataFim: { gte: agora } },
    select: { chefeTurnoId: true },
  });
  if (turnos.length > 0) {
    const chefes = await prisma.utilizador.findMany({
      where: { id: { in: [...new Set(turnos.map((t) => t.chefeTurnoId))] }, ativo: true },
      select: { id: true },
    });
    if (chefes.length > 0) return chefes.map((u) => u.id);
  }
  const papeis = ['chefe_turno', 'chefe_enfermeiros'];
  const chefias = await prisma.utilizador.findMany({
    where: { ativo: true, OR: [{ role: { in: papeis } }, { subRole: { in: papeis } }] },
    select: { id: true },
  });
  return chefias.map((u) => u.id);
}
