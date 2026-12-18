import { calcularDoseInsulina, regimeHabitual, textoInsulina, type InsulinaPrescrita } from '@org/shared';
import { prepararInsulina, procurarDuplicada } from './insulina-prescrita';
import { horasDaFrequencia, parsearFrequenciaHoras, tomasPlaneadas } from './posologia';
import { tomasPorDia } from './limites-dose';

const ESQUEMA = { faixas: [{ min: 150, max: 199, unidades: 2 }, { min: 200, max: 249, unidades: 4 }] };
const basal = { nome: 'Insulina glargina', via: 'sc', frequencia: 'ao deitar', doseValor: 20, doseUnidade: 'UI', regimeInsulina: 'basal' as const };
const prandial = { nome: 'Insulina aspártico (NovoRapid)', via: 'sc', frequencia: 'às refeições', doseValor: 6, doseUnidade: 'UI', regimeInsulina: 'prandial' as const };

describe('prescrição de insulina por regime', () => {
  it('basal e prandial guardam as unidades e um texto de dose legível', () => {
    expect(prepararInsulina(basal)).toEqual({ regimeInsulina: 'basal', unidadesInsulina: 20, dose: '20 UI' });
    expect(prepararInsulina({ ...prandial, esquemaInsulina: ESQUEMA })).toEqual({ regimeInsulina: 'prandial', unidadesInsulina: 6, esquemaInsulina: ESQUEMA, dose: '6 UI + correção' });
    // Quem só manda o esquema (app antiga) continua a prescrever uma correção.
    expect(prepararInsulina({ nome: 'Insulina rápida', via: 'sc', frequencia: '3x/dia', esquemaInsulina: ESQUEMA })).toMatchObject({ regimeInsulina: 'correcao', dose: '4 UI' });
  });

  it.each([
    [{ ...basal, nome: 'Paracetamol' }, /só uma insulina/],
    [{ ...basal, nome: 'Insulina lispro' }, /rápida não serve de basal/],
    [{ ...prandial, nome: 'Lantus' }, /lenta não serve de prandial/],
    [{ ...basal, esquemaInsulina: ESQUEMA }, /dose fixa/],
    [{ ...basal, frequencia: '4x/dia' }, /1 ou 2 vezes por dia/],
    [{ ...prandial, frequencia: '3x/dia' }, /às refeições/],
    [{ ...basal, doseValor: 200 }, /1 a 100 UI/],
    [{ ...prandial, doseValor: undefined }, /1 a 50 UI/],
    [{ ...basal, via: 'iv' }, /subcutânea/],
    [{ ...basal, doseUnidade: 'mg' }, /em UI/],
    [{ ...prandial, regimeInsulina: 'correcao' as const }, /precisa do esquema/],
  ])('recusa %#', (d, erro) => { expect(() => prepararInsulina(d)).toThrow(erro); });

  it('reconhece o regime habitual pelo nome, e não adivinha nas misturas', () => {
    expect(['Lantus', 'Insulina degludec', 'Humalog', 'Insulina solúvel', 'Insulina aspártico 30/70', 'Insulina', 'Metformina'].map(regimeHabitual))
      .toEqual(['basal', 'basal', 'prandial', 'prandial', null, null, null]);
  });

  it('duplicação: basal e prandial convivem; duas basais ou duas correções não', () => {
    const b = { regimeInsulina: 'basal', unidadesInsulina: 20, esquemaInsulina: null };
    const pc = { regimeInsulina: 'prandial', unidadesInsulina: 6, esquemaInsulina: ESQUEMA };
    const c = { regimeInsulina: null, unidadesInsulina: null, esquemaInsulina: ESQUEMA };
    const mesma = () => true;
    expect(procurarDuplicada([b], pc, mesma)).toBeUndefined();
    expect(procurarDuplicada([b], b, () => false)).toBe(b);
    expect(procurarDuplicada([c], pc, mesma)).toBe(c);
    // Uma insulina sem regime compara-se pela substância, como antes.
    const livre = { regimeInsulina: null, unidadesInsulina: null, esquemaInsulina: null };
    expect(procurarDuplicada([livre], b, mesma)).toBe(livre);
  });
});

describe('dose da toma', () => {
  const p: InsulinaPrescrita = { regime: 'prandial', unidades: 6, esquema: ESQUEMA };
  it('abaixo da primeira faixa não há correção; acima da última não se adivinha', () => {
    expect(calcularDoseInsulina(p, 120)).toEqual({ unidades: 6, fixa: 6, correcao: 0 });
    expect(calcularDoseInsulina(p, 120, true).unidades).toBe(0);
    expect(calcularDoseInsulina(p, 250)).toMatchObject({ unidades: null, impedimento: 'fora_do_esquema' });
    expect(calcularDoseInsulina(p, 69)).toMatchObject({ unidades: null, impedimento: 'hipoglicemia' });
    expect(textoInsulina(p)).toBe('Prandial: 6 UI por refeição + correção 150–199: 2 UI; 200–249: 4 UI');
  });
});

describe('horários das insulinas', () => {
  it('às refeições: 08, 13 e 19 h, e o almoço não é "prematuro" depois do pequeno-almoço', () => {
    expect(horasDaFrequencia('às refeições')).toEqual([8, 13, 19]);
    expect(parsearFrequenciaHoras('às refeições')).toBe(5);
    expect(tomasPorDia('às refeições')).toBe(3);
    expect(horasDaFrequencia('ao deitar')).toEqual([22]);
    expect(horasDaFrequencia('SOS')).toBeNull();
    const t = tomasPlaneadas('às refeições', new Date('2026-12-18T00:00:00Z'), new Date('2026-12-19T00:00:00Z'));
    expect(t.map((d) => d.toISOString().slice(11, 16))).toEqual(['08:00', '13:00', '19:00']);
  });
});
