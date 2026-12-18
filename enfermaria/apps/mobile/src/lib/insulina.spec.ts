import { lerDoseInsulina } from './insulina';

const g = { valor: 230, medidoEm: '2026-12-18T12:50:00' };

describe('dose de insulina à cabeceira', () => {
  it('envia a dose calculada pelo servidor, e as partes da prandial', () => {
    const r = lerDoseInsulina({ dados: { unidades: 10, fixa: 6, correcao: 4, regime: 'prandial', glicemia: g } }, false);
    expect(r).toMatchObject({ corpo: { dose: '10 UI' }, partes: { refeicao: 6, correcao: 4 }, glicemia: { valor: 230, hora: '12:50' } });
    expect(lerDoseInsulina({ dados: { unidades: 4, fixa: 0, correcao: 4, regime: 'prandial', glicemia: g } }, true).corpo).toEqual({ dose: '4 UI', semRefeicao: true });
    expect(lerDoseInsulina({ dados: { unidades: 20, fixa: 20, correcao: null, regime: 'basal', glicemia: null } }, false)).toEqual({ regime: 'basal', corpo: { dose: '20 UI' } });
  });
  it('sem dose não se regista: zero unidades, fora do esquema, recusa ou falta de rede', () => {
    const dados = { fixa: 0, correcao: 0, regime: 'correcao' as const, glicemia: g };
    expect(lerDoseInsulina({ dados: { ...dados, unidades: 0 } }, false)).toMatchObject({ corpo: null, chave: 'insulin.zero' });
    expect(lerDoseInsulina({ dados: { ...dados, unidades: null } }, false)).toMatchObject({ corpo: null, chave: 'insulin.outOfRange' });
    expect(lerDoseInsulina({ erro: { response: { data: { message: 'SEM_GLICEMIA: registe a glicemia' } } } }, false)).toEqual({ corpo: null, motivo: 'registe a glicemia' });
    expect(lerDoseInsulina({ erro: new Error('Network Error') }, false)).toEqual({ corpo: null, chave: 'insulin.unavailable' });
  });
  it('uma insulina sem regime segue o caminho normal', () => {
    expect(lerDoseInsulina({ erro: { response: { data: { message: 'Esta prescrição não tem esquema de insulina' } } } }, false).corpo).toBeUndefined();
  });
});
