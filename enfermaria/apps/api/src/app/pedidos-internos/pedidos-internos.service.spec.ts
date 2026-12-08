import { Test, TestingModule } from '@nestjs/testing';
import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { PedidosInternosService } from './pedidos-internos.service';
import { PrismaService } from '../prisma/prisma.service';
import { NotificacoesService } from '../notificacoes/notificacoes.service';
import { funcoesDoTipo, tipoDaFuncao } from './funcoes-pedido';

const mockPrisma: any = {
  pedidoInterno: { create: jest.fn(), findMany: jest.fn(), findUnique: jest.fn(), update: jest.fn() },
  tarefa: { create: jest.fn(), updateMany: jest.fn() },
  utilizador: { findMany: jest.fn() },
  $transaction: jest.fn((fn: (tx: unknown) => unknown) => fn(mockPrisma)),
};
const mockNotificacoes = {
  enviarParaUtilizadores: jest.fn().mockResolvedValue(undefined),
  enviarParaUtilizador: jest.fn().mockResolvedValue(undefined),
};

const pedidoBase = { id: 'pi-1', tipo: 'transporte', descricao: 'Transporte doente', estado: 'pendente', solicitadoPorId: 'enf-1', executadoPorId: null };
const maqueiro = { sub: 'maq-1', subRole: 'transporte_interno' };
const enfermeiro = { sub: 'enf-1', subRole: 'generalista' };

describe('PedidosInternosService', () => {
  let service: PedidosInternosService;

  beforeEach(async () => {
    jest.clearAllMocks();
    mockPrisma.pedidoInterno.findMany.mockResolvedValue([]);
    mockPrisma.pedidoInterno.findUnique.mockResolvedValue(pedidoBase);
    mockPrisma.pedidoInterno.update.mockImplementation(({ data }: any) => Promise.resolve({ ...pedidoBase, ...data }));
    mockPrisma.tarefa.create.mockResolvedValue({ id: 't-1' });
    mockPrisma.utilizador.findMany.mockResolvedValue([{ id: 'maq-1' }, { id: 'maq-2' }]);

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        PedidosInternosService,
        { provide: PrismaService, useValue: mockPrisma },
        { provide: NotificacoesService, useValue: mockNotificacoes },
      ],
    }).compile();
    service = module.get<PedidosInternosService>(PedidosInternosService);
  });

  it('cada função executa o seu tipo de pedido', () => {
    expect(tipoDaFuncao('transporte_interno')).toBe('transporte');
    expect(tipoDaFuncao('generalista')).toBeNull();
    expect(funcoesDoTipo('transporte').sort()).toEqual(['tae', 'transporte_interno']);
  });

  describe('criar()', () => {
    it('cria o pedido, uma tarefa de logística ligada a ele e avisa quem o executa', async () => {
      mockPrisma.pedidoInterno.create.mockResolvedValue(pedidoBase);
      await service.criar({ tipo: 'transporte', descricao: 'Maca para TAC', prioridade: 'alta', servicoOrigem: 'internamento', localDestino: 'Imagiologia' }, 'enf-1');

      expect(mockPrisma.tarefa.create).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({ tipo: 'logistica', descricao: 'Transporte: Maca para TAC', prioridade: 'alta', pedidoInternoId: 'pi-1', doenteId: null, criadoPorId: 'enf-1' }),
      }));
      expect(mockPrisma.utilizador.findMany).toHaveBeenCalledWith(expect.objectContaining({
        where: { subRole: { in: expect.arrayContaining(['transporte_interno', 'tae']) }, ativo: true, id: { not: 'enf-1' } },
      }));
      expect(mockNotificacoes.enviarParaUtilizadores).toHaveBeenCalledWith(
        ['maq-1', 'maq-2'], 'Nova tarefa — Transporte', 'Maca para TAC (Imagiologia)',
        { tipo: 'tarefa', tarefaId: 't-1', pedidoInternoId: 'pi-1' },
      );
    });
  });

  describe('listar()', () => {
    it('quem pede vê só os seus (feitos ou em execução)', async () => {
      await service.listar(enfermeiro);
      const where = mockPrisma.pedidoInterno.findMany.mock.calls[0][0].where;
      expect(where.AND[0]).toEqual({ OR: [{ solicitadoPorId: 'enf-1' }, { executadoPorId: 'enf-1' }] });
    });

    it('quem executa vê também os pendentes da sua função', async () => {
      await service.listar(maqueiro);
      const where = mockPrisma.pedidoInterno.findMany.mock.calls[0][0].where;
      expect(where.AND[0].OR).toContainEqual({ tipo: 'transporte', estado: 'pendente' });
    });
  });

  describe('aceitar()', () => {
    it('a função certa aceita: o pedido e a tarefa passam para quem aceitou e quem pediu é avisado', async () => {
      const r = await service.aceitar('pi-1', maqueiro);
      expect(r.estado).toBe('em_curso');
      expect(mockPrisma.tarefa.updateMany).toHaveBeenCalledWith({ where: { pedidoInternoId: 'pi-1' }, data: { estado: 'em_progresso', responsavelId: 'maq-1' } });
      expect(mockNotificacoes.enviarParaUtilizador).toHaveBeenCalledWith('enf-1', 'Pedido aceite — Transporte', 'Transporte doente', expect.any(Object));
    });

    it('outra função não aceita', async () => {
      await expect(service.aceitar('pi-1', enfermeiro)).rejects.toThrow(ForbiddenException);
      expect(mockPrisma.pedidoInterno.update).not.toHaveBeenCalled();
    });

    it('lança NotFoundException se não existir', async () => {
      mockPrisma.pedidoInterno.findUnique.mockResolvedValue(null);
      await expect(service.aceitar('x', maqueiro)).rejects.toThrow(NotFoundException);
    });
  });

  describe('concluir()', () => {
    it('quem aceitou conclui: a tarefa fica concluída', async () => {
      mockPrisma.pedidoInterno.findUnique.mockResolvedValue({ ...pedidoBase, estado: 'em_curso', executadoPorId: 'maq-1' });
      const r = await service.concluir('pi-1', maqueiro);
      expect(r.estado).toBe('concluido');
      expect(mockPrisma.tarefa.updateMany).toHaveBeenCalledWith({ where: { pedidoInternoId: 'pi-1' }, data: expect.objectContaining({ estado: 'concluida' }) });
    });

    it('outra pessoa não conclui', async () => {
      mockPrisma.pedidoInterno.findUnique.mockResolvedValue({ ...pedidoBase, estado: 'em_curso', executadoPorId: 'maq-2' });
      await expect(service.concluir('pi-1', maqueiro)).rejects.toThrow(ForbiddenException);
    });
  });
});
