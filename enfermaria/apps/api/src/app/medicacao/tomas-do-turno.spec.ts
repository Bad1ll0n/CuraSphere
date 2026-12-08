import { tomasDoTurno } from './tomas-do-turno';
import type { PrismaService } from '../prisma/prisma.service';

/** Prisma de teste: atribuições e medicações fixas; guarda os filtros pedidos. */
function prismaCom(doentes: string[], meds: unknown[]) {
  const pedidos: Record<string, unknown> = {};
  const prisma = {
    atribuicaoHorarioTurno: { findMany: jest.fn(async (a: unknown) => { pedidos.atribuicoes = a; return doentes.map((doenteId) => ({ doenteId })); }) },
    medicacao: { findMany: jest.fn(async (a: unknown) => { pedidos.meds = a; return meds; }) },
  } as unknown as PrismaService;
  return { prisma, pedidos };
}

const med = (registos: Date[]) => ({
  id: 'm1', nome: 'Paracetamol', dose: '1 g', via: 'EV', frequencia: '8/8h', iniciadoEm: new Date('2026-12-01T00:00:00Z'),
  doente: { id: 'd1', nome: 'Amélia', cama: { numero: '12' } },
  registos: registos.map((administradoEm) => ({ administradoEm })),
});

describe('tomasDoTurno() — a medicação do turno nas Tarefas', () => {
  // 5 de dezembro, 15:00 em Lisboa (inverno = UTC): turno da manhã (08–16).
  const agora = new Date('2026-12-05T15:00:00Z');

  it('sem doentes atribuídos não há tomas (e não consulta a medicação)', async () => {
    const { prisma } = prismaCom([], []);
    expect(await tomasDoTurno(prisma, 'enf', agora)).toEqual([]);
    expect(prisma.medicacao.findMany).not.toHaveBeenCalled();
  });

  it('procura as atribuições do turno da manhã de hoje do próprio', async () => {
    const { prisma, pedidos } = prismaCom(['d1'], [med([])]);
    await tomasDoTurno(prisma, 'enf', agora);
    expect(pedidos.atribuicoes).toMatchObject({ where: { utilizadorId: 'enf', horarioTurno: { tipo: 'manha' } } });
  });

  it('as tomas do turno saem da prescrição; a que já foi registada no MAR fica "administrada"', async () => {
    const tomasDe = async (registos: Date[]) => tomasDoTurno(prismaCom(['d1'], [med(registos)]).prisma, 'enf', agora);
    const sem = await tomasDe([]);
    expect(sem.length).toBeGreaterThan(0);
    expect(sem.every((t) => t.doenteId === 'd1' && t.medicacaoId === 'm1' && t.cama === '12')).toBe(true);
    expect(sem.every((t) => t.estado !== 'administrada')).toBe(true);
    // Registar cada toma à hora certa (como o MAR) marca-as todas como administradas.
    const com = await tomasDe(sem.map((t) => new Date(t.hora)));
    expect(com.every((t) => t.estado === 'administrada')).toBe(true);
  });

  it('à noite (03:00), a escala é a da véspera e as horas são as de hoje (00–08)', async () => {
    const { prisma, pedidos } = prismaCom(['d1'], [med([])]);
    const tomas = await tomasDoTurno(prisma, 'enf', new Date('2026-12-05T03:00:00Z'));
    const filtro = (pedidos.atribuicoes as { where: { horarioTurno: { tipo: string; data: { gte: Date } } } }).where.horarioTurno;
    expect(filtro.tipo).toBe('noite');
    expect(filtro.data.gte.toISOString().slice(0, 10)).toBe('2026-12-04');
    expect(tomas.every((t) => t.hora >= '2026-12-05T00:00' && t.hora < '2026-12-05T08:00')).toBe(true);
  });
});
