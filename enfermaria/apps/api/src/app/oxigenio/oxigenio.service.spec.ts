import { ConflictException } from '@nestjs/common';
import { OxigenioService } from './oxigenio.service';

// CLI-06: O₂ prescrito com alvo; uma só prescrição ativa (a nova substitui a anterior).
describe('OxigenioService (CLI-06)', () => {
  const agora = new Date('2026-12-17T10:00:00Z');
  const prisma = { prescricaoOxigenio: { updateMany: jest.fn(), create: jest.fn(), findUnique: jest.fn(), update: jest.fn(), findMany: jest.fn() } };
  const service = new OxigenioService(prisma as never);
  beforeEach(() => jest.clearAllMocks());

  it('prescrever termina a anterior e cria a nova com o alvo', async () => {
    await service.prescrever({ doenteId: 'd1', dispositivo: 'venturi', debito: ' FiO₂ 28 % ', alvo: 'alvo_88_92' }, 'med-1', agora);
    expect(prisma.prescricaoOxigenio.updateMany).toHaveBeenCalledWith({ where: { doenteId: 'd1', terminadaEm: null }, data: expect.objectContaining({ terminadaEm: agora }) });
    expect(prisma.prescricaoOxigenio.create.mock.calls[0][0].data).toMatchObject({ alvo: 'alvo_88_92', debito: 'FiO₂ 28 %', prescritaPorId: 'med-1' });
  });

  it('terminar uma já terminada é conflito', async () => {
    prisma.prescricaoOxigenio.findUnique.mockResolvedValue({ id: 'p1', terminadaEm: agora });
    await expect(service.terminar('p1', 'Desmame', agora)).rejects.toThrow(ConflictException);
  });
});
