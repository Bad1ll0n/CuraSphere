import { BadRequestException, ConflictException } from '@nestjs/common';
import { ReconciliacaoAdmissaoService, estadoReconciliacao } from './reconciliacao-admissao.service';

// CLI-07: reconciliação à admissão, por medicamento, com prazo de 24 h.
describe('estadoReconciliacao (CLI-07)', () => {
  const admissao = new Date('2026-12-16T10:00:00Z');
  const h = (n: number) => new Date(admissao.getTime() + n * 3_600_000);

  it('sem linhas nem confirmação: por colher; passado o prazo, em atraso', () => {
    expect(estadoReconciliacao([], null, admissao, h(5))).toMatchObject({ estado: 'por_colher', emAtraso: false });
    expect(estadoReconciliacao([], null, admissao, h(30))).toMatchObject({ estado: 'por_colher', emAtraso: true, prazo: h(24) });
  });

  it('"sem medicação habitual" confirmado a tempo: reconciliada no prazo', () => {
    expect(estadoReconciliacao([], h(3), admissao, h(30))).toMatchObject({ estado: 'reconciliada', emAtraso: false, reconciliadaEm: h(3) });
  });

  it('com linhas por decidir: por decidir (e conta quantas)', () => {
    const r = estadoReconciliacao([{ decisao: 'manter', decididaEm: h(2) }, { decisao: null, decididaEm: null }], null, admissao, h(10));
    expect(r).toMatchObject({ estado: 'por_decidir', porDecidir: 1, emAtraso: false });
  });

  it('todas decididas: reconciliada na hora da última decisão (fora do prazo se depois das 24 h)', () => {
    const r = estadoReconciliacao([{ decisao: 'manter', decididaEm: h(2) }, { decisao: 'suspender', decididaEm: h(26) }], null, admissao, h(40));
    expect(r).toMatchObject({ estado: 'reconciliada', reconciliadaEm: h(26), emAtraso: true });
  });
});

describe('ReconciliacaoAdmissaoService (CLI-07)', () => {
  const prisma = {
    doente: { findUnique: jest.fn(), update: jest.fn(), findMany: jest.fn() },
    medicacaoHabitual: { create: jest.fn(), findMany: jest.fn(), findFirst: jest.fn(), update: jest.fn(), count: jest.fn() },
    medicacao: { findFirst: jest.fn() },
  };
  const service = new ReconciliacaoAdmissaoService(prisma as never);
  beforeEach(() => jest.clearAllMocks());

  it('registar desfaz o "sem medicação habitual" anterior', async () => {
    prisma.doente.findUnique.mockResolvedValue({ id: 'd1', semMedicacaoHabitualEm: new Date() });
    prisma.medicacaoHabitual.create.mockResolvedValue({ id: 'l1' });
    await service.registar('d1', { nome: ' Metformina 850 mg ', fonte: 'doente' }, 'enf-1');
    expect(prisma.medicacaoHabitual.create.mock.calls[0][0].data).toMatchObject({ nome: 'Metformina 850 mg', fonte: 'doente', colhidaPorId: 'enf-1', dose: null });
    expect(prisma.doente.update).toHaveBeenCalledWith({ where: { id: 'd1' }, data: { semMedicacaoHabitualEm: null } });
  });

  it('suspender exige motivo', async () => {
    prisma.medicacaoHabitual.findFirst.mockResolvedValue({ id: 'l1', doenteId: 'd1' });
    await expect(service.decidir('l1', { decisao: 'suspender' }, 'med-1')).rejects.toThrow(BadRequestException);
    prisma.medicacaoHabitual.update.mockResolvedValue({});
    await service.decidir('l1', { decisao: 'suspender', nota: 'IRA — suspender metformina' }, 'med-1');
    expect(prisma.medicacaoHabitual.update.mock.calls[0][0].data).toMatchObject({ decisao: 'suspender', medicacaoId: null, decididaPorId: 'med-1' });
  });

  it('manter exige uma prescrição ativa do MESMO doente', async () => {
    prisma.medicacaoHabitual.findFirst.mockResolvedValue({ id: 'l1', doenteId: 'd1' });
    await expect(service.decidir('l1', { decisao: 'manter' }, 'med-1')).rejects.toThrow(BadRequestException);
    prisma.medicacao.findFirst.mockResolvedValue(null);
    await expect(service.decidir('l1', { decisao: 'manter', medicacaoId: 'm-outro' }, 'med-1')).rejects.toThrow(/não é uma prescrição ativa deste doente/);
    expect(prisma.medicacao.findFirst.mock.calls[0][0].where).toMatchObject({ id: 'm-outro', doenteId: 'd1', ativo: true });
    prisma.medicacao.findFirst.mockResolvedValue({ id: 'm1' });
    prisma.medicacaoHabitual.update.mockResolvedValue({});
    await service.decidir('l1', { decisao: 'manter', medicacaoId: 'm1' }, 'med-1');
    expect(prisma.medicacaoHabitual.update.mock.calls[0][0].data).toMatchObject({ decisao: 'manter', medicacaoId: 'm1' });
  });

  it('"sem medicação" recusado quando já há linhas', async () => {
    prisma.medicacaoHabitual.count.mockResolvedValue(2);
    await expect(service.confirmarSemMedicacao('d1')).rejects.toThrow(ConflictException);
  });

  it('não se remove uma linha já decidida', async () => {
    prisma.medicacaoHabitual.findFirst.mockResolvedValue({ id: 'l1', decisao: 'manter' });
    await expect(service.remover('l1')).rejects.toThrow(ConflictException);
  });

  it('indicador: % das admissões (já fora do prazo) reconciliadas em 24 h', async () => {
    const agora = new Date('2026-12-17T12:00:00Z');
    const adm = new Date('2026-12-10T10:00:00Z');
    prisma.doente.findMany.mockResolvedValue([
      { id: 'a', dataAdmissao: adm, semMedicacaoHabitualEm: new Date('2026-12-10T12:00:00Z'), medicacaoHabitual: [] },
      { id: 'b', dataAdmissao: adm, semMedicacaoHabitualEm: null, medicacaoHabitual: [{ decisao: 'manter', decididaEm: new Date('2026-12-12T10:00:00Z') }] },
      { id: 'c', dataAdmissao: adm, semMedicacaoHabitualEm: null, medicacaoHabitual: [] },
      { id: 'd', dataAdmissao: adm, semMedicacaoHabitualEm: null, medicacaoHabitual: [{ decisao: 'manter', decididaEm: new Date('2026-12-10T20:00:00Z') }] },
    ]);
    expect(await service.indicador24h(30, agora)).toEqual({ dias: 30, admissoes: 4, reconciliadas24h: 2, percentagem: 50 });
  });
});
