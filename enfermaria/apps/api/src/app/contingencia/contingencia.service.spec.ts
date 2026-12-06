import { ForbiddenException } from '@nestjs/common';
import { ContingenciaService, HORAS_FOLHA } from './contingencia.service';
import type { UtilizadorAutenticado } from '../auth/pedido-autenticado';

const enfermeiro: UtilizadorAutenticado = {
  sub: 'enf-1', nome: 'Enf. Teste', role: 'enfermeiro', subRole: 'generalista', servico: 'internamento', tenantId: 't1', tipoToken: 'pessoal',
};
const chefe: UtilizadorAutenticado = { ...enfermeiro, sub: 'chefe-1', subRole: 'chefe_enfermeiros' };

const doente = (extra: Record<string, unknown> = {}) => ({
  id: 'd1', nome: 'Amélia', numeroProcesso: 'P1', dataNascimento: new Date('1940-01-01'), diagnosticoPrincipal: 'Pneumonia',
  avaliacaoAlergias: 'com_alergias', cama: { numero: 'CEN-02', quarto: 'T1', isolamento: true },
  alergias: [{ alergenio: 'Penicilina', severidade: 'grave', reacao: 'urticária' }],
  sinaisVitais: [{ news2: 6, data: new Date('2026-12-06T10:00:00Z') }],
  medicacoes: [
    { id: 'm1', nome: 'Paracetamol', dose: '1 g', via: 'oral', frequencia: '8/8h', indicacao: null, iniciadoEm: new Date('2026-01-01'), registos: [] },
    { id: 'm2', nome: 'Heparina', dose: '5000 UI', via: 'sc', frequencia: '12/12h', indicacao: null, iniciadoEm: new Date('2026-01-01'),
      registos: [{ administradoEm: new Date('2026-12-06T08:00:00Z') }] },
  ],
  ...extra,
});

function montar() {
  const prisma = {
    atribuicaoHorarioTurno: { findMany: jest.fn().mockResolvedValue([{ doenteId: 'd1' }, { doenteId: 'd1' }]) },
    doente: { findMany: jest.fn().mockResolvedValue([doente()]) },
    cama: { findMany: jest.fn().mockResolvedValue([{ servico: 'Cardiologia' }, { servico: 'Medicina' }]) },
  };
  const leituras = { registar: jest.fn() };
  const svc = new ContingenciaService(prisma as any, { tenantId: 't1' } as any, leituras as any);
  return { svc, prisma, leituras };
}

describe('ContingenciaService', () => {
  it('sem serviço: os doentes atribuídos a quem pede no turno actual, uma vez cada', async () => {
    const { svc, prisma } = montar();
    const f = await svc.folha(enfermeiro);
    expect(prisma.atribuicaoHorarioTurno.findMany.mock.calls[0][0].where.utilizadorId).toBe('enf-1');
    const where = prisma.doente.findMany.mock.calls[0][0].where;
    expect(where).toMatchObject({ tenantId: 't1', ativo: true, dataAlta: null, id: { in: ['d1'] } });
    expect(f.ambito).toBe('meus-doentes');
    expect(f.doentes).toHaveLength(1);
  });

  it('o que vai na folha: identificação, alergias, NEWS2, alto risco e tomas das próximas 24 h', async () => {
    const { svc } = montar();
    const f = await svc.folha(enfermeiro);
    const d = f.doentes[0];
    expect(d).toMatchObject({ nome: 'Amélia', numeroProcesso: 'P1', cama: 'CEN-02', quarto: 'T1', isolamento: true, avaliacaoAlergias: 'com_alergias' });
    expect(d.alergias[0].alergenio).toBe('Penicilina');
    expect(d.news2).toEqual({ valor: 6, em: '2026-12-06T10:00:00.000Z' });
    const [para, hep] = d.medicacao;
    expect(para.altoRisco).toBe(false);
    expect(hep.altoRisco).toBe(true);
    expect(hep.ultimaAdministracao).toBe('2026-12-06T08:00:00.000Z');
    // 8/8h em 24 h → 3 tomas; 12/12h → 2. Todas dentro da janela da folha.
    expect(para.tomas).toHaveLength(3);
    expect(hep.tomas).toHaveLength(2);
    const ini = new Date(f.geradaEm).getTime();
    expect(new Date(f.validaAte).getTime() - ini).toBe(HORAS_FOLHA * 3_600_000);
    for (const t of [...para.tomas, ...hep.tomas]) {
      const h = new Date(t.hora).getTime();
      expect(h).toBeGreaterThanOrEqual(ini);
      expect(h).toBeLessThan(ini + HORAS_FOLHA * 3_600_000);
    }
  });

  it('cada doente da folha fica no trilho de leituras', async () => {
    const { svc, leituras } = montar();
    await svc.folha(enfermeiro, undefined, '10.0.0.1');
    expect(leituras.registar).toHaveBeenCalledWith(expect.objectContaining({
      utilizadorId: 'enf-1', entidadeTipo: 'doentes', entidadeId: 'd1', rota: 'GET /contingencia/folha', ip: '10.0.0.1', resultado: 'concedido',
    }));
  });

  it('o serviço inteiro só para chefias', async () => {
    const { svc, prisma } = montar();
    await expect(svc.folha(enfermeiro, 'Cardiologia')).rejects.toThrow(ForbiddenException);
    await expect(svc.servicos(enfermeiro)).rejects.toThrow(ForbiddenException);
    expect(prisma.doente.findMany).not.toHaveBeenCalled();

    const f = await svc.folha(chefe, 'Cardiologia');
    expect(f.ambito).toBe('servico');
    expect(prisma.doente.findMany.mock.calls[0][0].where.cama).toEqual({ servico: 'Cardiologia' });
    expect(prisma.atribuicaoHorarioTurno.findMany).not.toHaveBeenCalled();
    await expect(svc.servicos(chefe)).resolves.toEqual(['Cardiologia', 'Medicina']);
  });

  it('ordena por cama e põe no fim quem não tem cama', async () => {
    const { svc, prisma } = montar();
    prisma.doente.findMany.mockResolvedValue([
      doente({ id: 'a', cama: null }),
      doente({ id: 'b', cama: { numero: 'CEN-10', quarto: 'T3', isolamento: false } }),
      doente({ id: 'c', cama: { numero: 'CEN-2', quarto: 'T1', isolamento: false } }),
    ]);
    const f = await svc.folha(enfermeiro);
    expect(f.doentes.map((d) => d.id)).toEqual(['c', 'b', 'a']);
  });
});
