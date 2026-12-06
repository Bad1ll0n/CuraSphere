import { ForbiddenException } from '@nestjs/common';
import { ContingenciaService, HORAS_FOLHA, HORAS_PASSADAS } from './contingencia.service';
import type { UtilizadorAutenticado } from '../auth/pedido-autenticado';
import { tomasPlaneadas } from '../medicacao/posologia';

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
    registoMedicacao: { groupBy: jest.fn().mockResolvedValue([{ medicacaoId: 'm2', _max: { administradoEm: new Date('2026-12-05T20:00:00Z') } }]) },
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

  it('o que vai na folha: identificação, alergias, NEWS2, alto risco e tomas das últimas 8 h e das próximas 24 h', async () => {
    const { svc } = montar();
    const f = await svc.folha(enfermeiro);
    const d = f.doentes[0];
    expect(d).toMatchObject({ nome: 'Amélia', numeroProcesso: 'P1', cama: 'CEN-02', quarto: 'T1', isolamento: true, avaliacaoAlergias: 'com_alergias' });
    expect(d.alergias[0].alergenio).toBe('Penicilina');
    expect(d.news2).toEqual({ valor: 6, em: '2026-12-06T10:00:00.000Z' });
    const [para, hep] = d.medicacao;
    expect(para.altoRisco).toBe(false);
    expect(hep.altoRisco).toBe(true);
    // A última de sempre, não só a da janela.
    expect(hep.ultimaAdministracao).toBe('2026-12-05T20:00:00.000Z');
    expect(para.ultimaAdministracao).toBeNull();
    // 8/8h numa janela de 32 h → 4 tomas; 12/12h → 2 ou 3. Todas dentro da janela.
    expect(para.tomas).toHaveLength(4);
    expect(hep.tomas.length).toBeGreaterThanOrEqual(2);
    const agora = new Date(f.geradaEm).getTime();
    expect(new Date(f.validaAte).getTime() - agora).toBe(HORAS_FOLHA * 3_600_000);
    for (const t of [...para.tomas, ...hep.tomas]) {
      const h = new Date(t.hora).getTime();
      expect(h).toBeGreaterThanOrEqual(agora - HORAS_PASSADAS * 3_600_000);
      expect(h).toBeLessThan(agora + HORAS_FOLHA * 3_600_000);
    }
    // Sem registos: as tomas passadas há mais de 1 h estão em atraso, as outras por dar.
    for (const t of para.tomas) {
      expect(t.estado).toBe(new Date(t.hora).getTime() < agora - 3_600_000 ? 'em_atraso' : 'devida');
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

describe('ContingenciaService — tomas já dadas', () => {
  it('uma toma com administração registada na janela vem como dada', async () => {
    const agora = Date.now();
    // Regista-se uma administração à hora de cada toma planeada das últimas horas.
    const { svc, prisma } = montar();
    prisma.doente.findMany.mockImplementation(async () => {
      const planeadas = tomasPlaneadas('8/8h', new Date(agora - HORAS_PASSADAS * 3_600_000), new Date(agora), new Date('2026-01-01'));
      return [doente({ medicacoes: [{ id: 'm1', nome: 'Paracetamol', dose: '1 g', via: 'oral', frequencia: '8/8h', indicacao: null,
        iniciadoEm: new Date('2026-01-01'), registos: planeadas.map((h) => ({ administradoEm: h })) }] })];
    });
    const f = await svc.folha(enfermeiro);
    const passadas = f.doentes[0].medicacao[0].tomas.filter((t) => new Date(t.hora).getTime() < agora);
    expect(passadas.length).toBeGreaterThan(0);
    expect(passadas.every((t) => t.estado === 'administrada')).toBe(true);
  });
});
