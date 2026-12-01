import { BadRequestException } from '@nestjs/common';
import type { Prisma } from '../../../generated/prisma';
import { chaveDiaClinico } from './dia-clinico.helper';

const NOME_TURNO: Record<string, string> = { manha: 'da manhã', tarde: 'da tarde', noite: 'da noite' };

/**
 * Cada mês pode ter uma escala geral e uma por serviço (PROD-17), e os repetidos só eram procurados
 * dentro da mesma escala: a mesma pessoa podia ficar, no mesmo turno, em dois serviços.
 * Chamar dentro da transacção `Serializable` que escreve o turno. `excetoTurnoId` é o turno que
 * está a ser alterado. Os repetidos que já existam não são tocados.
 */
export async function recusarTurnoRepetido(
  tx: Pick<Prisma.TransactionClient, 'horarioTurnoProfissional'>,
  alvo: { data: Date; tipo: string; utilizadorIds: string[]; excetoTurnoId?: string },
): Promise<void> {
  if (alvo.utilizadorIds.length === 0) return;
  const dia = chaveDiaClinico(new Date(alvo.data));
  const repetidos = await tx.horarioTurnoProfissional.findMany({
    where: {
      utilizadorId: { in: alvo.utilizadorIds },
      horarioTurno: {
        tipo: alvo.tipo as Prisma.HorarioTurnoWhereInput['tipo'],
        data: { gte: new Date(`${dia}T00:00:00.000Z`), lte: new Date(`${dia}T23:59:59.999Z`) },
        ...(alvo.excetoTurnoId ? { id: { not: alvo.excetoTurnoId } } : {}),
      },
    },
    select: { utilizador: { select: { nome: true } }, horarioTurno: { select: { escala: { select: { servico: true } } } } },
  });
  if (repetidos.length === 0) return;
  const quem = repetidos.map((r) => `${r.utilizador.nome} (${r.horarioTurno.escala.servico ? `escala ${r.horarioTurno.escala.servico}` : 'escala geral'})`);
  throw new BadRequestException(
    `Já no turno ${NOME_TURNO[alvo.tipo] ?? alvo.tipo} de ${dia.split('-').reverse().join('/')}: ${[...new Set(quem)].join(', ')}`,
  );
}
