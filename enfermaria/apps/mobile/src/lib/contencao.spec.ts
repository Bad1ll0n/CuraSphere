import { HORA_DO_ATO_AGORA } from '@org/shared';
import { corpoVigilancia, pontosAlterados, vigilanciaPronta } from './contencao';

describe('vigilância da contenção no telemóvel (CLI-08)', () => {
  const tudo = { circulacao: true, pele: true, hidratacao: true, eliminacao: true };
  const agora = new Date('2026-12-18T10:00:00Z');

  it('um ponto por assinalar pede o que se viu e fez', () => {
    expect(vigilanciaPronta(tudo, '', HORA_DO_ATO_AGORA)).toBe(true);
    expect(vigilanciaPronta({ ...tudo, pele: false }, '', HORA_DO_ATO_AGORA)).toBe(false);
    expect(vigilanciaPronta({}, '', HORA_DO_ATO_AGORA)).toBe(false);
    expect(vigilanciaPronta({ ...tudo, pele: false }, 'Rubor no punho, aliviada', HORA_DO_ATO_AGORA)).toBe(true);
  });

  it('o corpo leva os quatro pontos e a hora do ato', () => {
    const corpo = corpoVigilancia({ ...tudo, pele: undefined }, ' Rubor ', HORA_DO_ATO_AGORA, agora);
    expect(corpo).toEqual({ circulacaoOk: true, peleOk: false, hidratacaoOk: true, eliminacaoOk: true, ocorridoEm: agora.toISOString(), observacoes: 'Rubor' });
    expect(pontosAlterados(corpo)).toEqual(['pele']);
  });
});
