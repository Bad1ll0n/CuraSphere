import { avaliarResultadoNumerico, avaliarResultadoTexto, microbiologiaPositiva } from './resultado-critico';

describe('CLI-01 — regra determinística de resultados críticos', () => {
  it.each([
    ['Potássio', 7.1, 'mmol/L', true],
    ['K+', 2.5, 'mEq/L', true],
    ['Potássio', 4.2, 'mmol/L', false],
    ['Sódio', 118, 'mmol/L', true],
    ['Glicose', 38, 'mg/dL', true],
    ['Glicemia capilar', 520, 'mg/dL', true],
    ['Glicose', 2.1, 'mmol/L', true],
    ['Hemoglobina', 6.2, 'g/dL', true],
    ['Hb', 62, 'g/L', true],
    ['Hemoglobina', 11, 'g/dL', false],
    ['INR', 6.3, '', true],
    ['Lactato', 5.2, 'mmol/L', true],
    ['Plaquetas', 12, '10^9/L', true],
  ])('%s %s %s → crítico=%s', (parametro, valor, unidade, esperado) => {
    expect(avaliarResultadoNumerico({ parametro, valor, unidade }).critico).toBe(esperado);
  });

  it('a marca do laboratório (HH/LL/AA) é crítica mesmo sem limite local', () => {
    expect(avaliarResultadoNumerico({ parametro: 'Troponina I', valor: 2300, unidade: 'ng/L', marca: 'HH' })).toMatchObject({ critico: true, motivo: expect.stringMatching(/laboratório \(HH\)/) });
    expect(avaliarResultadoNumerico({ parametro: 'Troponina I', valor: 2300, unidade: 'ng/L', marca: 'H' }).critico).toBe(false);
  });

  it('numa unidade desconhecida não se aplica o limite (evita falsos críticos)', () => {
    expect(avaliarResultadoNumerico({ parametro: 'Glicose', valor: 30, unidade: 'mg/mL' }).critico).toBe(false);
  });

  it.each([
    ['Hemocultura', 'Staphylococcus aureus isolado', true],
    ['Hemocultura', 'Sem crescimento ao 5.º dia', false],
    ['Urocultura', 'Positiva — E. coli > 10^5 UFC/mL', true],
    ['Pesquisa de SARS-CoV-2', 'Positiva', true],
    ['Pesquisa de SARS-CoV-2', 'Não detetado', false],
    ['Exame sumário de urina', 'Positivo para leucócitos', false],
  ])('microbiologia: %s "%s" → positiva=%s', (parametro, texto, esperado) => {
    expect(microbiologiaPositiva(parametro, texto)).toBe(esperado);
  });

  it('texto com marca AA é crítico mesmo fora da microbiologia', () => {
    expect(avaliarResultadoTexto({ parametro: 'Grupo sanguíneo', texto: 'Incompatível', marca: 'AA' })).toMatchObject({ critico: true, microbiologia: false });
  });
});
