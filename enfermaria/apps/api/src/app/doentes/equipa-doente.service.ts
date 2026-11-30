import { Injectable } from '@nestjs/common';
import { TIPOS_TURNO } from '@org/shared';
import { PrismaService } from '../prisma/prisma.service';
import { turnoEmCurso } from '../common/clinico/turno-em-curso';

export const TURNOS_POR_PAGINA = 10;

/**
 * Filtro dos turnos de escala já terminados. Ficam de fora o turno em curso, o que está em
 * passagem (ambos são a equipa atual, na ficha) e os que ainda não começaram: a escala é feita
 * com semanas de antecedência.
 */
export function filtroTurnosTerminados(agora: Date = new Date()) {
  const t = turnoEmCurso(agora);
  const anteriores = TIPOS_TURNO.slice(0, TIPOS_TURNO.indexOf(t.tipo));
  return {
    OR: [{ data: { lt: t.data.gte } }, { data: t.data, tipo: { in: anteriores } }],
    ...(t.emPassagem ? { NOT: { tipo: t.emPassagem.tipo, data: t.emPassagem.data } } : {}),
  };
}

/** Quem esteve atribuído ao doente nos turnos anteriores. A equipa atual vem com a ficha. */
@Injectable()
export class EquipaDoenteService {
  constructor(private readonly prisma: PrismaService) {}

  async historico(doenteId: string, pagina = 1) {
    const p = Number.isInteger(pagina) && pagina > 0 ? pagina : 1;
    const turnos = await this.prisma.horarioTurno.findMany({
      where: { atribuicoes: { some: { doenteId } }, ...filtroTurnosTerminados() },
      select: {
        id: true, tipo: true, data: true,
        atribuicoes: {
          where: { doenteId },
          select: { utilizador: { select: { id: true, nome: true, role: true } } },
          orderBy: { utilizador: { nome: 'asc' } },
        },
      },
      orderBy: [{ data: 'desc' }, { tipo: 'desc' }, { id: 'desc' }],
      skip: (p - 1) * TURNOS_POR_PAGINA,
      take: TURNOS_POR_PAGINA + 1, // mais um, só para saber se há outra página
    });
    return {
      turnos: turnos.slice(0, TURNOS_POR_PAGINA).map(({ atribuicoes, ...t }) => ({ ...t, profissionais: atribuicoes.map((a) => a.utilizador) })),
      temMais: turnos.length > TURNOS_POR_PAGINA,
    };
  }
}
