import { horasDoTurno, oMeuTurno } from './o-meu-turno';

/** `findMany` devolve os turnos do próprio na 1.ª chamada e a equipa na 2.ª. */
function bd(meus: { tipo: string; dia: string; servico?: string; role?: string }[], equipa: { id: string; nome: string; role: string; ordemExperiencia: number | null }[] = []) {
  const findMany = jest.fn()
    .mockResolvedValueOnce(meus.map((m, i) => ({
      utilizador: { role: m.role ?? 'enfermeiro' },
      horarioTurno: { id: `t${i}`, tipo: m.tipo, data: new Date(`${m.dia}T00:00:00.000Z`), escalId: 'e1', escala: { servico: m.servico ?? 'internamento' } },
    })))
    .mockResolvedValueOnce(equipa.map((u) => ({ utilizador: u })));
  return { prisma: { horarioTurnoProfissional: { findMany } } as any, findMany };
}
// Dezembro: Lisboa está em UTC+0, por isso a hora local é a hora UTC.
const em = (iso: string) => new Date(iso);

describe('horasDoTurno()', () => {
  it('manhã 08–16 e tarde 16–24 do próprio dia; a noite de D é das 00 às 08 de D+1', () => {
    expect(horasDoTurno('manha', '2026-12-10')).toEqual({ inicio: em('2026-12-10T08:00:00Z'), fim: em('2026-12-10T16:00:00Z') });
    expect(horasDoTurno('tarde', '2026-12-10')).toEqual({ inicio: em('2026-12-10T16:00:00Z'), fim: em('2026-12-11T00:00:00Z') });
    expect(horasDoTurno('noite', '2026-12-10')).toEqual({ inicio: em('2026-12-11T00:00:00Z'), fim: em('2026-12-11T08:00:00Z') });
  });
  it('no verão conta a hora de Lisboa (UTC+1)', () => {
    expect(horasDoTurno('manha', '2026-07-10').inicio).toEqual(em('2026-07-10T07:00:00Z'));
  });
});

describe('oMeuTurno()', () => {
  const equipa = [
    { id: 'eu', nome: 'Ana', role: 'enfermeiro', ordemExperiencia: 3 },
    { id: 'rui', nome: 'Rui', role: 'enfermeiro', ordemExperiencia: 1 },
    { id: 'med', nome: 'Dra. Sá', role: 'medico', ordemExperiencia: 0 },
  ];

  it('em turno: o turno, a equipa e o chefe do mesmo grupo, e o próximo', async () => {
    const { prisma, findMany } = bd([{ tipo: 'tarde', dia: '2026-12-10' }, { tipo: 'manha', dia: '2026-12-12' }], equipa);
    const r = await oMeuTurno(prisma, 'eu', em('2026-12-10T17:30:00Z'));
    expect(r.agora).toMatchObject({ tipo: 'tarde', dia: '2026-12-10', servico: 'internamento', emPassagem: false, chefe: { id: 'rui', nome: 'Rui' } });
    expect(r.agora?.equipa.map((u) => u.id)).toEqual(['rui', 'eu', 'med']);
    expect(r.proximo).toMatchObject({ tipo: 'manha', dia: '2026-12-12' });
    // Só os turnos de quem pede, e a equipa só da mesma escala e turno.
    expect(findMany.mock.calls[0][0].where.utilizadorId).toBe('eu');
    expect(findMany.mock.calls[1][0].where.horarioTurno).toMatchObject({ escalId: 'e1', tipo: 'tarde' });
  });

  it('às 03:00, a noite em curso é a do dia anterior', async () => {
    const { prisma } = bd([{ tipo: 'noite', dia: '2026-12-09' }], equipa);
    expect((await oMeuTurno(prisma, 'eu', em('2026-12-10T03:00:00Z'))).agora).toMatchObject({ tipo: 'noite', dia: '2026-12-09' });
  });

  it('nos 30 min depois do fim, ainda em passagem; depois, já não', async () => {
    const r1 = await oMeuTurno(bd([{ tipo: 'manha', dia: '2026-12-10' }], equipa).prisma, 'eu', em('2026-12-10T16:20:00Z'));
    expect(r1.agora).toMatchObject({ tipo: 'manha', emPassagem: true });
    const r2 = await oMeuTurno(bd([{ tipo: 'manha', dia: '2026-12-10' }], equipa).prisma, 'eu', em('2026-12-10T16:40:00Z'));
    expect(r2.agora).toBeNull();
  });

  it('a entrar num turno quando o anterior ainda está em passagem: mostra o que começou', async () => {
    const { prisma } = bd([{ tipo: 'manha', dia: '2026-12-10' }, { tipo: 'tarde', dia: '2026-12-10' }], equipa);
    expect((await oMeuTurno(prisma, 'eu', em('2026-12-10T16:10:00Z'))).agora).toMatchObject({ tipo: 'tarde', emPassagem: false });
  });

  it('de folga: sem turno agora, só o próximo; sem escala, nada', async () => {
    const r = await oMeuTurno(bd([{ tipo: 'noite', dia: '2026-12-11' }]).prisma, 'eu', em('2026-12-10T10:00:00Z'));
    expect(r).toEqual({ agora: null, proximo: expect.objectContaining({ tipo: 'noite', inicio: em('2026-12-12T00:00:00Z') }) });
    expect(await oMeuTurno(bd([]).prisma, 'eu', em('2026-12-10T10:00:00Z'))).toEqual({ agora: null, proximo: null });
  });
});
