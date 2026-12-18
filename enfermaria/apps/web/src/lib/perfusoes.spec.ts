import type { ResumoPerfusao } from '@org/shared';
import { lerNumero, numeroPt, perfusaoParaAgora } from './perfusoes';

describe('perfusões no MAR (CLI-06)', () => {
  const agora = new Date('2026-12-18T12:00:00Z');
  const p: ResumoPerfusao = {
    id: 'p', estado: 'a_correr', ritmoPrescritoMlH: 100, ritmoMinMlH: null, ritmoMaxMlH: null, ritmoAtualMlH: 100, volumeMl: 1000,
    verificacaoEmFalta: false, ritmoPorAplicar: false, sacoAcabaEm: '2026-12-18T18:00:00Z', altoRisco: false,
  };
  it('aparece em "agora" quando há alguma coisa a fazer', () => {
    expect(perfusaoParaAgora(p, agora)).toBe(false);
    expect(perfusaoParaAgora({ ...p, verificacaoEmFalta: true }, agora)).toBe(true);
    expect(perfusaoParaAgora({ ...p, ritmoPorAplicar: true }, agora)).toBe(true);
    expect(perfusaoParaAgora({ ...p, sacoAcabaEm: '2026-12-18T12:50:00Z' }, agora)).toBe(true);
    expect(perfusaoParaAgora({ ...p, estado: 'prescrita' }, agora)).toBe(true);
    expect(perfusaoParaAgora({ ...p, estado: 'parada' }, agora)).toBe(true);
    expect(perfusaoParaAgora({ ...p, estado: 'terminada' }, agora)).toBe(false);
    expect(perfusaoParaAgora(null, agora)).toBe(false);
  });
  it('números com vírgula', () => {
    expect([lerNumero('12,6'), lerNumero('12.6'), lerNumero(''), lerNumero('1.2.3'), lerNumero('0')]).toEqual([12.6, 12.6, null, null, 0]);
    expect(numeroPt(12.6)).toBe('12,6');
  });
});
