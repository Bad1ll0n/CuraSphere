import { ForbiddenException } from '@nestjs/common';
import { ConsultasController } from './consultas.controller';

// A4 — a lista geral de consultas (todos os doentes marcados) é da receção e dos médicos; a de um
// doente (painel da ficha, que toda a equipa vê) depende só do acesso a esse doente.
describe('ConsultasController.listar (A4)', () => {
  const service = { listar: jest.fn(async () => []) };
  const doentes = { assertAcessoDoente: jest.fn(async () => undefined) };
  const ctrl = new ConsultasController(service as any, doentes as any);
  const pedido = (role: string) => ({ user: { sub: 'u1', role } });
  beforeEach(() => jest.clearAllMocks());

  it.each(['enfermeiro', 'auxiliar', 'tecnico_saude', 'farmaceutico'])('%s vê as consultas de um doente a que tem acesso', async (role) => {
    await ctrl.listar(undefined, undefined, undefined, 'd1', pedido(role));
    expect(doentes.assertAcessoDoente).toHaveBeenCalledWith('u1', role, 'd1');
    expect(service.listar).toHaveBeenCalledWith(undefined, undefined, undefined, 'd1');
  });

  it('sem acesso ao doente, o erro do acesso passa', async () => {
    doentes.assertAcessoDoente.mockRejectedValueOnce(new ForbiddenException('sem acesso'));
    await expect(ctrl.listar(undefined, undefined, undefined, 'd1', pedido('enfermeiro'))).rejects.toBeInstanceOf(ForbiddenException);
    expect(service.listar).not.toHaveBeenCalled();
  });

  it.each(['enfermeiro', 'ti', 'operacional', 'direcao'])('%s não vê a lista geral (sem doente)', async (role) => {
    await expect(ctrl.listar(undefined, undefined, '2026-12-06', undefined, pedido(role))).rejects.toBeInstanceOf(ForbiddenException);
    expect(service.listar).not.toHaveBeenCalled();
  });

  it.each(['medico', 'administrativo'])('%s vê a lista geral', async (role) => {
    await ctrl.listar(undefined, undefined, '2026-12-06', undefined, pedido(role));
    expect(service.listar).toHaveBeenCalled();
    expect(doentes.assertAcessoDoente).not.toHaveBeenCalled();
  });
});
