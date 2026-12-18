import { compararEstados, eParaAgora, estadoLinhaMar } from './mar-horas';

describe('MAR com horas (UX-07)', () => {
  const agora = new Date('2026-12-17T16:20:00Z');
  const toma = (iso: string, estado: 'administrada' | 'em_atraso' | 'devida', administradaEm?: string) => ({ hora: iso, estado, administradaEm });

  it('em atraso ganha a tudo e diz há quantos minutos', () => {
    const e = estadoLinhaMar({ tomas: [toma('2026-12-17T14:00:00Z', 'em_atraso'), toma('2026-12-17T20:00:00Z', 'devida')] }, agora);
    expect(e).toEqual({ tipo: 'atrasada', hora: new Date('2026-12-17T14:00:00Z'), minutos: 140 });
    expect(eParaAgora(e)).toBe(true);
  });

  it('devida a menos de 60 min é "agora"; mais longe é "próxima"', () => {
    expect(estadoLinhaMar({ tomas: [toma('2026-12-17T16:00:00Z', 'devida')] }, agora)).toMatchObject({ tipo: 'agora', minutos: 20 });
    const prox = estadoLinhaMar({ tomas: [toma('2026-12-17T22:00:00Z', 'devida')] }, agora);
    expect(prox).toMatchObject({ tipo: 'proxima' });
    expect(eParaAgora(prox)).toBe(false);
  });

  it('tudo dado mostra a última toma e quando foi dada', () => {
    expect(estadoLinhaMar({ tomas: [toma('2026-12-17T14:00:00Z', 'administrada', '2026-12-17T14:05:00Z')] }, agora))
      .toEqual({ tipo: 'dada', hora: new Date('2026-12-17T14:00:00Z'), administradaEm: new Date('2026-12-17T14:05:00Z') });
  });

  it('SOS / sem tomas: sem horário', () => {
    expect(estadoLinhaMar({ tomas: [] }, agora)).toEqual({ tipo: 'sem-horario' });
    expect(estadoLinhaMar({}, agora)).toEqual({ tipo: 'sem-horario' });
  });

  it('ordena: atrasada (mais antiga primeiro) → agora → próxima por hora → dada → sem horário', () => {
    const e = {
      semHorario: estadoLinhaMar({}, agora),
      prox22: estadoLinhaMar({ tomas: [toma('2026-12-17T22:00:00Z', 'devida')] }, agora),
      prox18: estadoLinhaMar({ tomas: [toma('2026-12-17T18:00:00Z', 'devida')] }, agora),
      agora: estadoLinhaMar({ tomas: [toma('2026-12-17T16:00:00Z', 'devida')] }, agora),
      atr12: estadoLinhaMar({ tomas: [toma('2026-12-17T12:00:00Z', 'em_atraso')] }, agora),
      atr14: estadoLinhaMar({ tomas: [toma('2026-12-17T14:00:00Z', 'em_atraso')] }, agora),
    };
    const ordem = Object.entries(e).sort(([, a], [, b]) => compararEstados(a, b)).map(([k]) => k);
    expect(ordem).toEqual(['atr12', 'atr14', 'agora', 'prox18', 'prox22', 'semHorario']);
  });
});
