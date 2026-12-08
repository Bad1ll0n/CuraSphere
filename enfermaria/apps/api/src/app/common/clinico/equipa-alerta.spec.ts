import { chefiaDeServico, equipaAtribuida } from './equipa-alerta';
import { filtroHorarioTurnoAtivo } from './turno-em-curso';

const AGORA = new Date('2026-11-30T21:00:00Z');

describe('equipaAtribuida()', () => {
  const com = (turnoAberto: object[], escala: object[]) => ({
    atribuicaoDoente: { findMany: jest.fn().mockResolvedValue(turnoAberto.map((enfermeiro) => ({ enfermeiro }))) },
    atribuicaoHorarioTurno: { findMany: jest.fn().mockResolvedValue(escala.map((utilizador) => ({ utilizador }))) },
  });
  const ana = { id: 'ana', role: 'enfermeiro' }, rui = { id: 'rui', role: 'medico' };

  it('encontra o enfermeiro e o médico atribuídos só pela escala', async () => {
    expect(await equipaAtribuida(com([], [ana, rui]) as never, 'd1', AGORA)).toEqual([ana, rui]);
  });

  it('junta as duas origens sem repetir ninguém', async () => {
    expect(await equipaAtribuida(com([ana], [ana, rui]) as never, 'd1', AGORA)).toEqual([ana, rui]);
  });

  it('só pede turnos em curso, contas ativas e, na escala, enfermeiros e médicos', async () => {
    const prisma = com([], []);
    await equipaAtribuida(prisma as never, 'd1', AGORA);
    expect(prisma.atribuicaoHorarioTurno.findMany.mock.calls[0][0].where).toEqual({
      doenteId: 'd1', horarioTurno: filtroHorarioTurnoAtivo(AGORA), utilizador: { ativo: true, role: { in: ['enfermeiro', 'medico'] } },
    });
    expect(prisma.atribuicaoDoente.findMany.mock.calls[0][0].where).toEqual({
      doenteId: 'd1', turno: { dataInicio: { lte: AGORA }, dataFim: { gte: AGORA } }, enfermeiro: { ativo: true },
    });
  });
});

describe('chefiaDeServico()', () => {
  const com = (chefesDeTurno: string[], ...utilizadores: string[][]) => {
    const findMany = jest.fn();
    utilizadores.forEach((ids) => findMany.mockResolvedValueOnce(ids.map((id) => ({ id }))));
    return { turno: { findMany: jest.fn().mockResolvedValue(chefesDeTurno.map((chefeTurnoId) => ({ chefeTurnoId }))) }, utilizador: { findMany } };
  };

  it('com turnos abertos à mão, são os chefes deles', async () => {
    expect(await chefiaDeServico(com(['c1'], ['c1']) as never, AGORA)).toEqual(['c1']);
  });

  it('sem turnos abertos à mão, é a chefia de enfermagem', async () => {
    const prisma = com([], ['chefe']);
    expect(await chefiaDeServico(prisma as never, AGORA)).toEqual(['chefe']);
    expect(prisma.utilizador.findMany.mock.calls[0][0].where.ativo).toBe(true);
  });

  it('se a conta do chefe do turno estiver inativa, passa à chefia de enfermagem', async () => {
    expect(await chefiaDeServico(com(['inativo'], [], ['chefe']) as never, AGORA)).toEqual(['chefe']);
  });
});
