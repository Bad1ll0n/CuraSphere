import { formatarIndicador } from './indicadores';

// CLI-15: cada unidade com o formato dela (a demora média é em dias).
describe('formatarIndicador', () => {
  const t = (k: string, v?: Record<string, string | number>) => `${k}:${v?.n}`;
  it('formata por unidade e "—" sem valor', () => {
    expect(formatarIndicador({ valor: null, unidade: 'percentagem' }, t)).toBe('—');
    expect(formatarIndicador({ valor: 87.5, unidade: 'percentagem' }, t)).toBe('87,5 %');
    expect(formatarIndicador({ valor: 42, unidade: 'minutos' }, t)).toBe('minutes:42');
    expect(formatarIndicador({ valor: 6.3, unidade: 'dias' }, t)).toBe('days:6,3');
    expect(formatarIndicador({ valor: 1.25, unidade: 'por_1000_dias' }, t)).toBe('1,25');
  });
});
