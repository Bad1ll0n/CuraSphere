import { HORAS_VIGILANCIA_NEWS2, nivelVigilanciaNews2 } from '@org/shared';
import { proximaAvaliacaoSinaisVitais } from './vigilancia';

/**
 * UX-01: o ecrã dizia "NEWS2 5–6 → de 4 em 4 h" e "1–4 → de 12 em 12 h", enquanto a API marcava a
 * próxima observação a 1 h e a 4 h. O texto e o relógio vêm agora da mesma regra (RCP NEWS2 2017).
 */
describe('frequência de vigilância NEWS2 (fonte única)', () => {
  it.each([
    [0, {}, 'dozeHoras'],
    [1, {}, 'quatroHoras'],
    [4, {}, 'quatroHoras'],
    [3, { parametroIsoladoTres: true }, 'horaria'],
    [5, {}, 'horaria'],
    [6, {}, 'horaria'],
    [7, {}, 'continua'],
    [19, {}, 'continua'],
    [0, { completo: false }, 'quatroHoras'],
    [null, {}, 'quatroHoras'],
  ] as const)('NEWS2 %s %j → %s', (score, opcoes, esperado) => {
    expect(nivelVigilanciaNews2(score, opcoes)).toBe(esperado);
  });

  it('a próxima observação da API usa as mesmas horas que o texto do ecrã', () => {
    const data = new Date('2026-12-15T10:00:00Z');
    for (const [news2, opcoes] of [[0, {}], [2, {}], [5, {}], [3, { parametroIsoladoTres: true }], [8, {}]] as const) {
      const proxima = proximaAvaliacaoSinaisVitais({ data, news2, news2Completo: true, news2ParametroIsolado3: 'parametroIsoladoTres' in opcoes });
      const horas = (proxima.getTime() - data.getTime()) / 3_600_000;
      expect(horas).toBe(HORAS_VIGILANCIA_NEWS2[nivelVigilanciaNews2(news2, opcoes)]);
    }
  });
});
