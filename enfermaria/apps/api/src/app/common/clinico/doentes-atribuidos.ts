import type { PrismaService } from '../../prisma/prisma.service';
import { filtroHorarioTurnoAtivo } from './turno-em-curso';

/**
 * Doentes atribuídos ao profissional no turno em curso (e, na passagem, no que está a sair).
 *
 * Há duas origens e contam as duas: a escala (`atribuicoes_horario_turno`, a que o ecrã de
 * atribuições usa) e o turno aberto à mão (`atribuicoes_doente`). As observações em atraso só liam
 * a segunda e, sem nenhum doente lá, diziam que estava tudo em dia. "O meu turno" lia as duas, mas
 * sem limite para o futuro: com a escala feita, incluía doentes de turnos que ainda não começaram.
 */
export async function idsDoentesAtribuidos(
  prisma: Pick<PrismaService, 'atribuicaoDoente' | 'atribuicaoHorarioTurno'>,
  utilizadorId: string,
  agora: Date = new Date(),
): Promise<string[]> {
  const [turnoAberto, escala] = await Promise.all([
    prisma.atribuicaoDoente.findMany({
      where: { enfermeiroId: utilizadorId, turno: { dataInicio: { lte: agora }, dataFim: { gte: agora } } },
      select: { doenteId: true },
    }),
    prisma.atribuicaoHorarioTurno.findMany({
      where: { utilizadorId, horarioTurno: filtroHorarioTurnoAtivo(agora) },
      select: { doenteId: true },
    }),
  ]);
  return [...new Set([...turnoAberto, ...escala].map((a) => a.doenteId))];
}
