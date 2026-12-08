import { ForbiddenException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { PedidosTIService } from './pedidos-ti.service';
import { PrismaService } from '../prisma/prisma.service';

const mockPrisma = {
  pedidoTI: { create: jest.fn(), findMany: jest.fn(), findUnique: jest.fn(), update: jest.fn() },
};

const pedidoBase = { id: 'pti-1', titulo: 'Acesso VPN', tipo: 'acesso', estado: 'aberto' };

describe('PedidosTIService', () => {
  let service: PedidosTIService;

  beforeEach(async () => {
    jest.clearAllMocks();
    mockPrisma.pedidoTI.findMany.mockResolvedValue([]);

    const module: TestingModule = await Test.createTestingModule({
      providers: [PedidosTIService, { provide: PrismaService, useValue: mockPrisma }],
    }).compile();
    service = module.get<PedidosTIService>(PedidosTIService);
  });

  it('é definido', () => expect(service).toBeDefined());

  describe('criar()', () => {
    it('cria pedido TI', async () => {
      mockPrisma.pedidoTI.create.mockResolvedValue(pedidoBase);
      const r = await service.criar({ titulo: 'Acesso VPN', descricao: 'Solicitar', tipo: 'acesso' } as any, 'u1');
      expect(r.titulo).toBe('Acesso VPN');
    });
  });

  describe('listar()', () => {
    it('devolve pedidos TI', async () => {
      mockPrisma.pedidoTI.findMany.mockResolvedValue([pedidoBase]);
      const r = await service.listar('u1', 'ti');
      expect(r).toHaveLength(1);
    });
  });

  describe('permissões da TI', () => {
    it('a TI vê todos; os outros papéis só veem os que criaram', async () => {
      await service.listar('u1', 'ti');
      expect(mockPrisma.pedidoTI.findMany.mock.calls[0][0].where).toBeUndefined();

      await service.listar('u1', 'enfermeiro');
      expect(mockPrisma.pedidoTI.findMany.mock.calls[1][0].where).toEqual({ criadoPorId: 'u1' });
    });

    it('a TI atualiza', async () => {
      mockPrisma.pedidoTI.findUnique.mockResolvedValue(pedidoBase);
      mockPrisma.pedidoTI.update.mockResolvedValue(pedidoBase);
      await service.atualizar('x', { estado: 'em_curso' } as never, 'ti');
      expect(mockPrisma.pedidoTI.update).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'x' }, data: { estado: 'em_curso' } }));
    });

    it.each(['enfermeiro', 'administrativo', 'direcao'])('%s não atualiza', async (role) => {
      await expect(service.atualizar('x', { estado: 'em_curso' } as never, role)).rejects.toThrow(ForbiddenException);
      expect(mockPrisma.pedidoTI.update).not.toHaveBeenCalled();
    });
  });
});
