import { EquipaDoenteService, filtroTurnosTerminados, TURNOS_POR_PAGINA } from './equipa-doente.service';

interface Janela { gte: Date; lte: Date }
interface Filtro {
  OR: [{ data: { lt: Date } }, { data: Janela; tipo: { in: string[] } }];
  NOT?: { tipo: string; data: Janela };
}

/** Aplica o filtro a um turno, como a base de dados faria. */
function terminado(agora: string, tipo: string, dia: string): boolean {
  const { OR: [antes, mesmoDia], NOT } = filtroTurnosTerminados(new Date(agora)) as unknown as Filtro;
  const data = new Date(`${dia}T00:00:00.000Z`);
  const dentro = (j: Janela) => data >= j.gte && data <= j.lte;
  const passou = data < antes.data.lt || (dentro(mesmoDia.data) && mesmoDia.tipo.in.includes(tipo));
  return passou && !(NOT && NOT.tipo === tipo && dentro(NOT.data));
}

// Em novembro e dezembro, a hora de Lisboa é igual à UTC.
describe('filtroTurnosTerminados()', () => {
  it('à tarde: a manhã de hoje já terminou; a tarde, a noite e os dias seguintes não', () => {
    const agora = '2026-11-30T21:00:00Z';
    expect(terminado(agora, 'manha', '2026-11-30')).toBe(true);
    expect(terminado(agora, 'noite', '2026-11-29')).toBe(true);
    expect(terminado(agora, 'tarde', '2026-11-30')).toBe(false);
    expect(terminado(agora, 'noite', '2026-11-30')).toBe(false);
    expect(terminado(agora, 'manha', '2026-12-14')).toBe(false);
  });

  it('de madrugada: a noite em curso tem a data da véspera e não é histórico', () => {
    const agora = '2026-12-01T03:00:00Z';
    expect(terminado(agora, 'noite', '2026-11-30')).toBe(false);
    expect(terminado(agora, 'tarde', '2026-11-30')).toBe(true);
    expect(terminado(agora, 'manha', '2026-12-01')).toBe(false);
  });

  it.each([
    ['manha', '2026-11-30', '2026-11-30T16:10:00Z', '2026-11-30T16:40:00Z'],
    ['tarde', '2026-11-30', '2026-12-01T00:10:00Z', '2026-12-01T00:40:00Z'],
    ['noite', '2026-11-29', '2026-11-30T08:10:00Z', '2026-11-30T08:40:00Z'],
  ])('o turno que sai (%s) só passa a histórico quando a passagem acaba', (tipo, dia, naPassagem, depois) => {
    expect(terminado(naPassagem, tipo, dia)).toBe(false);
    expect(terminado(depois, tipo, dia)).toBe(true);
  });
});

describe('EquipaDoenteService.historico()', () => {
  const comTurnos = (n: number) => {
    const findMany = jest.fn().mockResolvedValue(Array.from({ length: n }, (_, i) => ({
      id: `t${i}`, tipo: 'manha', data: new Date(), atribuicoes: [{ utilizador: { id: 'u1', nome: 'Ana', role: 'enfermeiro' } }],
    })));
    return { findMany, service: new EquipaDoenteService({ horarioTurno: { findMany } } as never) };
  };

  it('devolve os profissionais deste doente e indica se há mais', async () => {
    const { findMany, service } = comTurnos(TURNOS_POR_PAGINA + 1);
    const r = await service.historico('d1', 2);
    expect(r.turnos).toHaveLength(TURNOS_POR_PAGINA);
    expect(r.temMais).toBe(true);
    expect(r.turnos[0]).toMatchObject({ id: 't0', profissionais: [{ id: 'u1', nome: 'Ana' }] });
    expect(r.turnos[0]).not.toHaveProperty('atribuicoes');
    const q = findMany.mock.calls[0][0];
    expect(q.skip).toBe(TURNOS_POR_PAGINA);
    expect(q.where.atribuicoes).toEqual({ some: { doenteId: 'd1' } });
    expect(q.select.atribuicoes.where).toEqual({ doenteId: 'd1' });
  });

  it.each([0, -3, 1.5, NaN])('página inválida (%s): devolve a primeira', async (pagina) => {
    const { findMany, service } = comTurnos(1);
    expect((await service.historico('d1', pagina)).temMais).toBe(false);
    expect(findMany.mock.calls[0][0].skip).toBe(0);
  });
});
