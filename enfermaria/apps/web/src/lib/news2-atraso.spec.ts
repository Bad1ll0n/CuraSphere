import { horasEmAtraso } from './news2-atraso';

describe('horasEmAtraso (UX-06)', () => {
  const agora = new Date('2026-12-17T16:00:00Z').getTime();
  const ha = (h: number) => new Date(agora - h * 3_600_000).toISOString();

  it('NEWS2 0 só fica em atraso depois de 12 h', () => {
    expect(horasEmAtraso({ valor: 0, em: ha(11) }, agora)).toBeNull();
    expect(horasEmAtraso({ valor: 0, em: ha(13) }, agora)).toBe(13);
  });
  it('NEWS2 3 fica em atraso depois de 4 h', () => {
    expect(horasEmAtraso({ valor: 3, em: ha(3.5) }, agora)).toBeNull();
    expect(horasEmAtraso({ valor: 3, em: ha(23) }, agora)).toBe(23);
  });
  it('NEWS2 alto marca atraso a partir de 1 h', () => {
    expect(horasEmAtraso({ valor: 7, em: ha(0.5) }, agora)).toBeNull();
    expect(horasEmAtraso({ valor: 6, em: ha(2) }, agora)).toBe(2);
  });
  it('sem medição não há atraso a mostrar', () => {
    expect(horasEmAtraso(null, agora)).toBeNull();
  });
});
