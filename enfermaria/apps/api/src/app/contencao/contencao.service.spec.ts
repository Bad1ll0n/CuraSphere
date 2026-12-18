import { BadRequestException, ConflictException } from '@nestjs/common';
import { ContencaoService, PREFIXO_TAREFA_CONTENCAO, estadoContencao, proximaVigilancia } from './contencao.service';

// CLI-08: contenção — prescrição com validade, vigilância como tarefa, renovação só com reavaliação.
describe('ContencaoService (CLI-08)', () => {
  const agora = new Date('2026-12-17T10:00:00Z');
  const prisma = {
    contencao: { findFirst: jest.fn(), findUnique: jest.fn(), create: jest.fn(), update: jest.fn(), findMany: jest.fn(), count: jest.fn() },
    vigilanciaContencao: { create: jest.fn(), count: jest.fn() },
    tarefa: { create: jest.fn(), updateMany: jest.fn() },
  };
  const service = new ContencaoService(prisma as never);
  const ativa = { id: 'c1', doenteId: 'd1', dispositivo: 'punhos', motivo: 'Delirium com arrancamento de cateteres', iniciadaEm: agora,
    validaAte: new Date('2026-12-17T22:00:00Z'), intervaloVigilanciaH: 2, terminadaEm: null };
  beforeEach(() => jest.clearAllMocks());

  it('estado: ativa, expirada (validade passou) ou terminada', () => {
    expect(estadoContencao({ terminadaEm: null, validaAte: new Date('2026-12-17T11:00:00Z') }, agora)).toBe('ativa');
    expect(estadoContencao({ terminadaEm: null, validaAte: new Date('2026-12-17T09:00:00Z') }, agora)).toBe('expirada');
    expect(estadoContencao({ terminadaEm: agora, validaAte: new Date('2026-12-17T09:00:00Z') }, agora)).toBe('terminada');
    expect(proximaVigilancia({ iniciadaEm: agora, intervaloVigilanciaH: 1 }, null)).toEqual(new Date('2026-12-17T11:00:00Z'));
  });

  it('prescrever: validade pelas horas pedidas e a 1.ª vigilância fica como tarefa', async () => {
    prisma.contencao.findFirst.mockResolvedValue(null);
    prisma.contencao.create.mockImplementation(({ data }) => Promise.resolve({ id: 'c1', ...data }));
    await service.prescrever({ doenteId: 'd1', tipo: 'fisica', dispositivo: ' punhos ', motivo: 'Delirium com arrancamento de cateteres', duracaoHoras: 12, familiaInformada: true }, 'med-1', agora);
    expect(prisma.contencao.create.mock.calls[0][0].data).toMatchObject({ validaAte: new Date('2026-12-17T22:00:00Z'), intervaloVigilanciaH: 2, dispositivo: 'punhos' });
    expect(prisma.tarefa.create.mock.calls[0][0].data).toMatchObject({ prazo: new Date('2026-12-17T12:00:00Z'), grupoResponsavel: 'enfermeiro', doenteId: 'd1' });
    expect(prisma.tarefa.create.mock.calls[0][0].data.descricao.startsWith(PREFIXO_TAREFA_CONTENCAO)).toBe(true);
  });

  it('não deixa duas contenções ativas no mesmo doente', async () => {
    prisma.contencao.findFirst.mockResolvedValue({ id: 'c0' });
    await expect(service.prescrever({ doenteId: 'd1', tipo: 'fisica', dispositivo: 'x', motivo: 'xxxxxxxxxxxx', duracaoHoras: 4, familiaInformada: false }, 'med-1', agora))
      .rejects.toThrow(ConflictException);
  });

  it('vigilância com um ponto alterado exige observações; fecha a tarefa e agenda a próxima', async () => {
    prisma.contencao.findUnique.mockResolvedValue(ativa);
    await expect(service.registarVigilancia('c1', { circulacaoOk: false, peleOk: true, hidratacaoOk: true, eliminacaoOk: true }, 'enf-1', agora))
      .rejects.toThrow(BadRequestException);
    prisma.vigilanciaContencao.create.mockResolvedValue({ id: 'v1' });
    await service.registarVigilancia('c1', { circulacaoOk: true, peleOk: true, hidratacaoOk: true, eliminacaoOk: true }, 'enf-1', agora);
    expect(prisma.tarefa.updateMany.mock.calls[0][0]).toMatchObject({ where: { doenteId: 'd1', descricao: { startsWith: PREFIXO_TAREFA_CONTENCAO } }, data: { estado: 'concluida' } });
    expect(prisma.tarefa.create.mock.calls[0][0].data.prazo).toEqual(new Date('2026-12-17T12:00:00Z'));
  });

  it('a próxima vigilância não se agenda para lá da validade', async () => {
    prisma.contencao.findUnique.mockResolvedValue({ ...ativa, validaAte: new Date('2026-12-17T11:00:00Z') });
    prisma.vigilanciaContencao.create.mockResolvedValue({ id: 'v1' });
    await service.registarVigilancia('c1', { circulacaoOk: true, peleOk: true, hidratacaoOk: true, eliminacaoOk: true }, 'enf-1', agora);
    expect(prisma.tarefa.create).not.toHaveBeenCalled();
  });

  it('renovar exige pelo menos uma vigilância e conta a reavaliação', async () => {
    prisma.contencao.findUnique.mockResolvedValue(ativa);
    prisma.vigilanciaContencao.count.mockResolvedValue(0);
    await expect(service.renovar('c1', { duracaoHoras: 12, motivo: 'Mantém agitação noturna' }, 'med-1', agora)).rejects.toThrow(ConflictException);
    prisma.vigilanciaContencao.count.mockResolvedValue(3);
    prisma.contencao.update.mockResolvedValue({});
    await service.renovar('c1', { duracaoHoras: 12, motivo: 'Mantém agitação noturna' }, 'med-1', agora);
    expect(prisma.contencao.update.mock.calls[0][0].data).toMatchObject({ validaAte: new Date('2026-12-17T22:00:00Z'), reavaliacoes: { increment: 1 } });
  });

  it('terminar cancela as tarefas de vigilância pendentes; uma terminada não volta a terminar', async () => {
    prisma.contencao.findUnique.mockResolvedValue(ativa);
    prisma.contencao.update.mockResolvedValue({});
    await service.terminar('c1', 'Calmo e orientado', 'enf-1', agora);
    expect(prisma.tarefa.updateMany.mock.calls[0][0].data).toMatchObject({ estado: 'cancelada' });
    prisma.contencao.findUnique.mockResolvedValue({ ...ativa, terminadaEm: agora });
    await expect(service.terminar('c1', 'x y z', 'enf-1', agora)).rejects.toThrow(ConflictException);
  });
});
