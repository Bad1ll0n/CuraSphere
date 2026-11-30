import { ForbiddenException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { IncidentesTIService } from './incidentes-ti.service';
import { PrismaService } from '../prisma/prisma.service';

const mockPrisma = {
  incidenteTI: { create: jest.fn(), findMany: jest.fn(), findUnique: jest.fn(), update: jest.fn() },
};

const incidenteBase = { id: 'inc-1', titulo: 'Falha HIS', tipo: 'his_erp', estado: 'aberto' };

describe('IncidentesTIService', () => {
  let service: IncidentesTIService;

  beforeEach(async () => {
    jest.clearAllMocks();
    mockPrisma.incidenteTI.findMany.mockResolvedValue([]);

    const module: TestingModule = await Test.createTestingModule({
      providers: [IncidentesTIService, { provide: PrismaService, useValue: mockPrisma }],
    }).compile();
    service = module.get<IncidentesTIService>(IncidentesTIService);
  });

  it('é definido', () => expect(service).toBeDefined());

  describe('criar()', () => {
    it('cria incidente TI', async () => {
      mockPrisma.incidenteTI.create.mockResolvedValue(incidenteBase);
      const r = await service.criar({ titulo: 'Falha HIS', descricao: 'Erro', tipo: 'his_erp' } as any, 'ti-1');
      expect(r.titulo).toBe('Falha HIS');
    });
  });

  describe('listar()', () => {
    it('devolve incidentes', async () => {
      mockPrisma.incidenteTI.findMany.mockResolvedValue([incidenteBase]);
      const r = await service.listar('u1', 'ti');
      expect(r).toHaveLength(1);
    });
  });

  describe('permissões da TI', () => {
    it('a TI vê todos; os outros papéis só veem os que criaram', async () => {
      await service.listar('u1', 'ti');
      expect(mockPrisma.incidenteTI.findMany.mock.calls[0][0].where).toBeUndefined();

      await service.listar('u1', 'enfermeiro');
      expect(mockPrisma.incidenteTI.findMany.mock.calls[1][0].where).toEqual({ criadoPorId: 'u1' });
    });

    it('a TI atualiza', async () => {
      mockPrisma.incidenteTI.findUnique.mockResolvedValue(incidenteBase);
      mockPrisma.incidenteTI.update.mockResolvedValue(incidenteBase);
      await service.atualizar('x', { estado: 'em_analise' } as never, 'ti');
      expect(mockPrisma.incidenteTI.update).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'x' }, data: { estado: 'em_analise' } }));
    });

    it.each(['enfermeiro', 'administrativo', 'direcao'])('%s não atualiza', async (role) => {
      await expect(service.atualizar('x', { estado: 'em_analise' } as never, role)).rejects.toThrow(ForbiddenException);
      expect(mockPrisma.incidenteTI.update).not.toHaveBeenCalled();
    });
  });
});
