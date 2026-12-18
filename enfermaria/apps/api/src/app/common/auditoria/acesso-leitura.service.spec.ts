import { Test, TestingModule } from '@nestjs/testing';
import { AcessoLeituraService } from './acesso-leitura.service';
import { PrismaService } from '../../prisma/prisma.service';

const mockPrisma = { acessoLeitura: { createMany: jest.fn().mockResolvedValue({ count: 0 }), count: jest.fn().mockResolvedValue(0), findMany: jest.fn().mockResolvedValue([]) } };

describe('AcessoLeituraService', () => {
  let service: AcessoLeituraService;

  beforeEach(async () => {
    jest.clearAllMocks();
    mockPrisma.acessoLeitura.createMany.mockResolvedValue({ count: 0 });
    const module: TestingModule = await Test.createTestingModule({
      providers: [AcessoLeituraService, { provide: PrismaService, useValue: mockPrisma }],
    }).compile();
    service = module.get(AcessoLeituraService);
  });
  afterEach(() => service.onModuleDestroy());

  it('registar enfileira sem escrever de imediato', () => {
    service.registar({ entidadeTipo: 'doentes', entidadeId: 'd1', utilizadorId: 'u1' });
    expect(mockPrisma.acessoLeitura.createMany).not.toHaveBeenCalled();
  });

  it('flush escreve a fila em lote (createMany)', async () => {
    service.registar({ entidadeTipo: 'doentes', entidadeId: 'd1', utilizadorId: 'u1', utilizadorRole: 'medico' });
    service.registar({ entidadeTipo: 'doentes', entidadeId: 'd2', utilizadorId: 'u2' });
    await (service as any).flush();
    expect(mockPrisma.acessoLeitura.createMany).toHaveBeenCalledTimes(1);
    const data = mockPrisma.acessoLeitura.createMany.mock.calls[0][0].data;
    expect(data).toHaveLength(2);
    expect(data[0]).toMatchObject({ entidadeTipo: 'doentes', entidadeId: 'd1', utilizadorRole: 'medico' });
  });

  it('em falha, repõe o lote na fila (não perde silenciosamente)', async () => {
    mockPrisma.acessoLeitura.createMany.mockRejectedValueOnce(new Error('BD offline'));
    service.registar({ entidadeTipo: 'doentes', entidadeId: 'd1' });
    await (service as any).flush();
    mockPrisma.acessoLeitura.createMany.mockResolvedValue({ count: 1 });
    await (service as any).flush();
    expect(mockPrisma.acessoLeitura.createMany).toHaveBeenCalledTimes(2);
  });

  /** Uma gravação que só acaba quando o teste quiser. */
  const gravacaoPresa = () => {
    let acabar = () => { /* substituído já a seguir */ };
    mockPrisma.acessoLeitura.createMany.mockImplementationOnce(() => new Promise((r) => { acabar = () => r({ count: 1 }); }));
    return () => acabar();
  };

  it('"quem leu este processo" espera pelo lote que está a ser gravado', async () => {
    const acabar = gravacaoPresa();
    service.registar({ entidadeTipo: 'doentes', entidadeId: 'd1' });
    void (service as any).flush(); // o temporizador apanhou a fila mesmo antes da consulta
    service.registar({ entidadeTipo: 'doentes', entidadeId: 'd1' });
    const lista = service.listarPorDoente('d1');
    await new Promise((r) => setImmediate(r));
    expect(mockPrisma.acessoLeitura.findMany).not.toHaveBeenCalled();
    acabar();
    await lista;
    expect(mockPrisma.acessoLeitura.createMany).toHaveBeenCalledTimes(2); // e o que entrou entretanto também
    expect(mockPrisma.acessoLeitura.findMany).toHaveBeenCalledTimes(1);
  });

  it('ao parar a API, o que entrou durante uma gravação também fica escrito', async () => {
    const acabar = gravacaoPresa();
    service.registar({ entidadeTipo: 'doentes', entidadeId: 'd1' });
    void (service as any).flush();
    service.registar({ entidadeTipo: 'doentes', entidadeId: 'd2' });
    const parar = service.onModuleDestroy();
    await new Promise((r) => setImmediate(r));
    acabar();
    await parar;
    expect(mockPrisma.acessoLeitura.createMany).toHaveBeenCalledTimes(2);
  });
});
