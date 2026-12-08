import { EscalacaoAlertasService } from './escalacao-alertas.service';

describe('EscalacaoAlertasService', () => {
  const alerta = { id: 'a1', doente: { id: 'd1', nome: 'Ana', cama: { numero: '1', quarto: '2' } } };
  let prisma: {
    tryBecomeLeader: jest.Mock; alertaClinico: { findMany: jest.Mock; update: jest.Mock };
    turno: { findMany: jest.Mock }; utilizador: { findMany: jest.Mock }; notificacaoInApp: { create: jest.Mock };
  };
  let alertas: { criarAlerta: jest.Mock };
  let service: EscalacaoAlertasService;

  beforeEach(() => {
    prisma = {
      tryBecomeLeader: jest.fn().mockResolvedValue(true),
      alertaClinico: { findMany: jest.fn().mockResolvedValue([alerta]), update: jest.fn() },
      turno: { findMany: jest.fn().mockResolvedValue([]) },
      utilizador: { findMany: jest.fn().mockResolvedValue([{ id: 'chefe1' }, { id: 'chefe2' }]) },
      notificacaoInApp: { create: jest.fn().mockResolvedValue({}) },
    };
    alertas = { criarAlerta: jest.fn() };
    service = new EscalacaoAlertasService(prisma as never, alertas as never);
    jest.spyOn(service['logger'], 'warn').mockImplementation(() => undefined);
  });

  it('avisa a chefia mesmo sem turno aberto à mão (antes, ninguém)', async () => {
    await service.escalarAlertasNaoRespondidos();
    expect(alertas.criarAlerta).toHaveBeenCalledWith('d1', 'escalacao_automatica', expect.stringContaining('Ana'));
    expect(prisma.notificacaoInApp.create.mock.calls.map((c) => c[0].data.utilizadorId)).toEqual(['chefe1', 'chefe2']);
  });

  it('se um aviso falhar, regista o erro e avisa os outros', async () => {
    const erro = jest.spyOn(service['logger'], 'error').mockImplementation(() => undefined);
    prisma.notificacaoInApp.create.mockRejectedValueOnce(new Error('bd'));
    await service.escalarAlertasNaoRespondidos();
    expect(prisma.notificacaoInApp.create).toHaveBeenCalledTimes(2);
    expect(erro).toHaveBeenCalledTimes(1);
  });

  it('sem chefia para avisar, regista o erro', async () => {
    const erro = jest.spyOn(service['logger'], 'error').mockImplementation(() => undefined);
    prisma.utilizador.findMany.mockResolvedValue([]);
    await service.escalarAlertasNaoRespondidos();
    expect(erro).toHaveBeenCalledWith(expect.stringContaining('sem chefia'));
    expect(alertas.criarAlerta).toHaveBeenCalled();
  });

  it('sem alertas por responder, não procura a chefia', async () => {
    prisma.alertaClinico.findMany.mockResolvedValue([]);
    await service.escalarAlertasNaoRespondidos();
    expect(prisma.turno.findMany).not.toHaveBeenCalled();
  });
});
