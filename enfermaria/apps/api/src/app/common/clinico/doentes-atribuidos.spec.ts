import { idsDoentesAtribuidos } from './doentes-atribuidos';
import { filtroHorarioTurnoAtivo } from './turno-em-curso';

describe('idsDoentesAtribuidos()', () => {
  const agora = new Date('2026-11-30T21:00:00Z');
  const com = (turnoAberto: string[], escala: string[]) => {
    const linhas = (ids: string[]) => jest.fn().mockResolvedValue(ids.map((doenteId) => ({ doenteId })));
    return { atribuicaoDoente: { findMany: linhas(turnoAberto) }, atribuicaoHorarioTurno: { findMany: linhas(escala) } };
  };

  it('encontra os doentes atribuídos só pela escala', async () => {
    expect(await idsDoentesAtribuidos(com([], ['d1', 'd2']) as never, 'u1', agora)).toEqual(['d1', 'd2']);
  });

  it('junta as duas origens sem repetir doentes', async () => {
    expect(await idsDoentesAtribuidos(com(['d1', 'd2'], ['d2', 'd3']) as never, 'u1', agora)).toEqual(['d1', 'd2', 'd3']);
  });

  it('na escala, só conta o turno em curso: os seguintes ficam de fora', async () => {
    const prisma = com([], []);
    expect(await idsDoentesAtribuidos(prisma as never, 'u1', agora)).toEqual([]);
    const { where } = prisma.atribuicaoHorarioTurno.findMany.mock.calls[0][0];
    expect(where).toEqual({ utilizadorId: 'u1', horarioTurno: filtroHorarioTurnoAtivo(agora) });
    const fim: Date = where.horarioTurno.OR[0].data.lte;
    expect(fim.toISOString().slice(0, 10)).toBe('2026-11-30');
    expect(prisma.atribuicaoDoente.findMany.mock.calls[0][0].where).toEqual({
      enfermeiroId: 'u1', turno: { dataInicio: { lte: agora }, dataFim: { gte: agora } },
    });
  });
});
