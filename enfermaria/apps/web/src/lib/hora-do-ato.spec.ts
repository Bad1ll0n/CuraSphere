import { estadoHoraDoAto, instanteDoAto, juntarNota, HORA_DO_ATO_AGORA, minutosAtras } from './hora-do-ato';

describe('hora do ato (UX-09)', () => {
  const agora = new Date('2026-12-17T16:25:00Z');
  const ha = (min: number, motivo = '') => ({ em: new Date(agora.getTime() - min * 60_000), motivo });

  it('"agora" está sempre bem e envia o momento de gravar', () => {
    expect(estadoHoraDoAto(HORA_DO_ATO_AGORA, agora)).toBe('ok');
    expect(instanteDoAto(HORA_DO_ATO_AGORA, agora)).toBe(agora.toISOString());
    expect(minutosAtras(HORA_DO_ATO_AGORA, agora)).toBe(0);
  });

  it('até 1 h para trás não pede motivo', () => {
    expect(estadoHoraDoAto(ha(45), agora)).toBe('ok');
    expect(instanteDoAto(ha(45), agora)).toBe('2026-12-17T15:40:00.000Z');
  });

  it('acima de 1 h pede motivo; com motivo fica bem e vai para a nota', () => {
    expect(estadoHoraDoAto(ha(90), agora)).toBe('precisa-motivo');
    expect(estadoHoraDoAto(ha(90, 'urgência na cama 3'), agora)).toBe('ok');
    expect(juntarNota('Sem intercorrências', ha(90, 'urgência na cama 3'), agora))
      .toMatch(/^Registo diferido \(ato às \d\d:\d\d\): urgência na cama 3\. Sem intercorrências$/);
  });

  it('recusa mais de 4 h para trás e horas no futuro', () => {
    expect(estadoHoraDoAto(ha(5 * 60, 'x y z'), agora)).toBe('antiga');
    expect(estadoHoraDoAto(ha(-30), agora)).toBe('futuro');
    expect(estadoHoraDoAto(ha(-3), agora)).toBe('ok');
  });

  it('sem atraso não mexe no texto livre', () => {
    expect(juntarNota('  nota ', ha(10), agora)).toBe('nota');
    expect(juntarNota('', HORA_DO_ATO_AGORA, agora)).toBeUndefined();
  });
});
