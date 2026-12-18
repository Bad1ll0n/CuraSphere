import { motivoPrescricao } from './motivo-prescricao';

describe('motivoPrescricao', () => {
  it.each([
    ['DUPLICACAO: Paracetamol já está prescrito (Ben-u-ron 1 g oral 8/8h). Suspenda a prescrição anterior ou envie forcarDuplicacao=true com justificativaDuplicacao (mínimo 20 caracteres).',
      'Paracetamol já está prescrito (Ben-u-ron 1 g oral 8/8h). Suspenda a prescrição anterior.'],
    ['DOSE: 6 g/dia acima do máximo. Para prescrever mesmo assim, envie forcarDoseAcimaMaximo=true com justificativaDose (mínimo 20 caracteres).', '6 g/dia acima do máximo.'],
    ['LIMITE_PERFUSAO: 60 mmol/L. Para prescrever mesmo assim, envie justificacaoLimite (mínimo 20 caracteres).', '60 mmol/L.'],
    ['Erro ao prescrever medicação', 'Erro ao prescrever medicação'],
  ])('%s', (entrada, saida) => expect(motivoPrescricao(entrada)).toBe(saida));
});
