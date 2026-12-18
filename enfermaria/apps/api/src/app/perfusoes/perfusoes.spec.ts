import { ConflictException } from '@nestjs/common';
import { avaliarPerfusao, calcularRitmoMlH, doseAoRitmo, ePotassioConcentrado, type PrescricaoPerfusao } from '@org/shared';
import { encerrarPerfusoes, inicioDoTurno, parcelasPorDia, registarEventoPerfusao, resumoPerfusao, volumeDesdeUltimoRegisto } from './registo-perfusao';
import { recusarPotassioSemPerfusao } from '../medicacao/prescricao-entrada';

// CLI-06: cálculo do ritmo, limites e volumes lançados no balanço hídrico.
describe('perfusões: ritmo e limites (CLI-06)', () => {
  it('mL/h a partir da dose, com e sem peso, e o inverso', () => {
    const heparina = { volumeMl: 250, farmacoQuantidade: 25000, farmacoUnidade: 'UI', pesoKg: 70 };
    expect(calcularRitmoMlH(heparina, 18, 'UI/kg/h')).toEqual({ mlH: 12.6 });
    const nora = { volumeMl: 250, farmacoQuantidade: 4, farmacoUnidade: 'mg', pesoKg: 80 };
    expect(calcularRitmoMlH(nora, 0.1, 'mcg/kg/min')).toEqual({ mlH: 30 });
    expect(doseAoRitmo(nora, 30, 'mcg/kg/min')).toBeCloseTo(0.1, 6);
    expect(calcularRitmoMlH({ volumeMl: 500, farmacoQuantidade: 10, farmacoUnidade: 'g' }, 1000, 'mg/h')).toEqual({ mlH: 50 });
  });

  it('não inventa: sem peso, sem fármaco, unidades incompatíveis ou ritmo nulo → motivo', () => {
    const h = { volumeMl: 250, farmacoQuantidade: 25000, farmacoUnidade: 'UI' };
    expect(calcularRitmoMlH(h, 18, 'UI/kg/h')).toEqual({ erro: expect.stringMatching(/peso/) });
    expect(calcularRitmoMlH(h, 5, 'mg/h')).toEqual({ erro: expect.stringMatching(/compatíveis/) });
    expect(calcularRitmoMlH({ volumeMl: 1000 }, 5, 'mg/h')).toEqual({ erro: expect.stringMatching(/fármaco/) });
    expect(calcularRitmoMlH(h, 1, 'UI/h')).toEqual({ erro: expect.stringMatching(/0,1/) });
  });

  const soro = (k: number, ritmoMlH: number, extra: Partial<PrescricaoPerfusao> = {}): PrescricaoPerfusao =>
    ({ nome: 'soro', tipo: 'fluidoterapia', solucao: 'Cloreto de sódio 0,9%', volumeMl: 1000, acesso: 'periferico', potassioMmol: k, ritmoMlH, ...extra });

  it('potássio: 40 mmol/L a 10 mmol/h passa; acima só com justificação; acima de 20 mmol/h nunca', () => {
    expect(avaliarPerfusao(soro(40, 250))).toEqual({ recusas: [], limites: [], avisos: [] });
    expect(avaliarPerfusao(soro(40, 300)).limites).toEqual([expect.stringMatching(/12 mmol\/h/)]);
    expect(avaliarPerfusao(soro(60, 100)).limites).toEqual([expect.stringMatching(/60 mmol\/L.*periférico/)]);
    expect(avaliarPerfusao(soro(60, 100, { acesso: 'central' })).limites).toEqual([]);
    expect(avaliarPerfusao(soro(40, 501)).recusas).toHaveLength(1);
    expect(avaliarPerfusao(soro(0, 1200)).recusas).toEqual([expect.stringMatching(/999/)]);
  });

  it('biblioteca: máximo exato passa, acima pede justificação; acesso e diluente conferidos', () => {
    const nora: PrescricaoPerfusao = { nome: 'Noradrenalina', tipo: 'medicamento', solucao: 'Glicose 5%', volumeMl: 250, farmacoQuantidade: 4, farmacoUnidade: 'mg', pesoKg: 70, acesso: 'central', ritmoMlH: 262.5 };
    expect(avaliarPerfusao(nora).limites).toEqual([]);
    expect(avaliarPerfusao({ ...nora, ritmoMlH: 300 }).limites).toHaveLength(1);
    expect(avaliarPerfusao({ ...nora, acesso: 'periferico' }).limites).toEqual([expect.stringMatching(/central/)]);
    expect(avaliarPerfusao({ ...nora, pesoKg: null }).limites).toEqual([expect.stringMatching(/peso/)]);
    expect(avaliarPerfusao({ ...nora, nome: 'Amiodarona', farmacoQuantidade: 900, volumeMl: 500, ritmoMlH: 20, solucao: 'Cloreto de sódio 0,9%' }).limites).toEqual([expect.stringMatching(/Glicose 5%/)]);
    expect(avaliarPerfusao({ ...nora, nome: 'Fármaco novo' }).avisos).toEqual([expect.stringMatching(/sem limites/)]);
  });

  it('potássio concentrado: reconhece os sais, não o clavulanato; injetável só em perfusão', () => {
    for (const n of ['Cloreto de potássio 7,45%', 'KCl', 'Fosfato monopotássico', 'cloreto potássico']) expect([n, ePotassioConcentrado(n)]).toEqual([n, true]);
    for (const n of ['Amoxicilina + clavulanato de potássio', 'Losartan potássico', 'Cloreto de sódio 0,9%']) expect([n, ePotassioConcentrado(n)]).toEqual([n, false]);
    expect(() => recusarPotassioSemPerfusao({ nome: 'Cloreto de potássio', via: 'iv' })).toThrow(/POTASSIO/);
    expect(() => recusarPotassioSemPerfusao({ nome: 'Cloreto de potássio', via: 'oral' })).not.toThrow();
  });
});

describe('perfusões: volumes e balanço (CLI-06)', () => {
  const t = (h: string) => new Date(`2026-12-18T${h}:00Z`);
  const base = {
    id: 'p1', medicacaoId: 'm1', doenteId: 'd1', volumeMl: 1000, estado: 'a_correr', ritmoAtualMlH: 100, ritmoPrescritoMlH: 100, ritmoMinMlH: null, ritmoMaxMlH: null,
    volumeNoSacoMl: 1000, ultimoRegistoEm: t('08:00'), totalInfundidoMl: 0, totalLancadoMl: 0, versao: 3, medicacao: { nome: 'Cloreto de sódio 0,9%' },
  } as never as Parameters<typeof registarEventoPerfusao>[1];
  const tx = {
    perfusao: { updateMany: jest.fn(), findMany: jest.fn() },
    eventoPerfusao: { create: jest.fn() },
    balancoHidrico: { create: jest.fn() },
  };
  beforeEach(() => {
    jest.resetAllMocks();
    tx.perfusao.updateMany.mockResolvedValue({ count: 1 });
    tx.eventoPerfusao.create.mockResolvedValue({ id: 'e1' });
  });
  const verificar = (p: typeof base, ocorridoEm: Date, extra = {}) =>
    registarEventoPerfusao(tx as never, p, { tipo: 'verificacao', ocorridoEm, autorId: 'enf', estado: 'a_correr', ritmoMlH: 100, ...extra });
  const lancamentos = () => tx.balancoHidrico.create.mock.calls.map(([c]) => [c.data.quantidade, c.data.data.toISOString()]);

  it('lança ritmo × tempo desde o último registo', async () => {
    await verificar(base, t('12:30'));
    expect(lancamentos()).toEqual([[450, t('12:30').toISOString()]]);
    expect(tx.balancoHidrico.create.mock.calls[0][0].data).toMatchObject({ tipo: 'entrada', categoria: 'soro_iv', doenteId: 'd1', eventoPerfusaoId: 'e1' });
    expect(tx.perfusao.updateMany.mock.calls[0][0]).toMatchObject({ where: { id: 'p1', versao: 3 }, data: { volumeNoSacoMl: 550, totalLancadoMl: 450 } });
  });

  it('a leitura da bomba vale mais do que a estimativa, mas não mais do que o saco tinha', async () => {
    await verificar(base, t('12:30'), { volumeBombaMl: 430 });
    expect(lancamentos()[0][0]).toBe(430);
    await expect(verificar(base, t('12:30'), { volumeBombaMl: 1200 })).rejects.toThrow(/bomba/);
  });

  it('um saco esgotado não continua a somar', () => {
    const v = volumeDesdeUltimoRegisto({ ...base, volumeNoSacoMl: 200 }, t('20:00'));
    expect(v).toEqual({ volumeMl: 200, ate: t('10:00'), sacoVazio: true });
  });

  it('ritmos baixos: as frações acumulam-se em vez de se perderem', async () => {
    let p = { ...base, ritmoAtualMlH: 0.4 };
    let soma = 0;
    for (const h of ['09:00', '10:00', '11:00', '12:00', '13:00']) {
      tx.perfusao.updateMany.mockClear(); tx.balancoHidrico.create.mockClear();
      await verificar(p, t(h));
      const d = tx.perfusao.updateMany.mock.calls[0][0].data;
      soma += tx.balancoHidrico.create.mock.calls.reduce((s, [c]) => s + c.data.quantidade, 0);
      p = { ...p, totalInfundidoMl: d.totalInfundidoMl, totalLancadoMl: d.totalLancadoMl, volumeNoSacoMl: d.volumeNoSacoMl, ultimoRegistoEm: t(h) };
    }
    expect(soma).toBe(2);
  });

  it('a noite divide-se pelos dois dias do balanço (meia-noite do hospital)', () => {
    const p = parcelasPorDia(new Date('2026-12-17T22:00:00Z'), new Date('2026-12-18T07:00:00Z'), 900);
    expect(p.map((x) => [Math.round(x.volumeMl), x.data.toISOString()])).toEqual([[200, '2026-12-17T23:59:59.999Z'], [700, '2026-12-18T07:00:00.000Z']]);
  });

  it('parada não soma; registo simultâneo ou hora anterior ao último → 409', async () => {
    await verificar({ ...base, estado: 'parada' }, t('12:00'));
    expect(tx.balancoHidrico.create).not.toHaveBeenCalled();
    await expect(verificar(base, t('07:00'))).rejects.toThrow(/anterior/);
    tx.perfusao.updateMany.mockResolvedValue({ count: 0 });
    await expect(verificar(base, t('12:00'))).rejects.toThrow(ConflictException);
  });

  it('a alta e a descontinuação fecham a perfusão com o volume que faltava', async () => {
    tx.perfusao.findMany.mockResolvedValue([base]);
    expect(await encerrarPerfusoes(tx as never, { doenteId: 'd1' }, 'med', { ocorridoEm: t('10:00'), observacoes: 'Alta' })).toBe(1);
    expect(lancamentos()[0][0]).toBe(200);
    expect(tx.perfusao.updateMany.mock.calls[0][0].data).toMatchObject({ estado: 'terminada', ritmoAtualMlH: null });
  });

  it('"corre?" fica em falta quando o último registo é do turno anterior', () => {
    expect(inicioDoTurno(new Date('2026-12-18T02:00:00Z'))).toEqual(new Date('2026-12-18T00:00:00Z'));
    expect(resumoPerfusao({ ...base, ultimoRegistoEm: t('07:00') }, t('12:00')).verificacaoEmFalta).toBe(true);
    expect(resumoPerfusao({ ...base, ultimoRegistoEm: t('11:00') }, t('12:00')).verificacaoEmFalta).toBe(false);
    const r = resumoPerfusao({ ...base, ritmoPrescritoMlH: 80 }, t('12:00'));
    expect([r.ritmoPorAplicar, r.sacoAcabaEm]).toEqual([true, t('18:00')]);
  });
});
