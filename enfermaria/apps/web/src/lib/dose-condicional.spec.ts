import { INFUSAO_NOVA, lerInfusaoForm, lerLinhas, linhaCondicaoNova } from './dose-condicional';

describe('formulário da dose condicional e da perfusão curta (CLI-06)', () => {
  it('lê a vírgula decimal; sem valor ou fora do plausível não deixa prescrever', () => {
    const febre = linhaCondicaoNova(true);
    expect(lerLinhas([])).toEqual({ condicoes: [], erro: null });
    expect(lerLinhas([{ ...febre, valor: '38,5' }])).toEqual({ condicoes: [{ tipo: 'dar_se', parametro: 'temperatura', operador: '>=', valor: 38.5 }], erro: null });
    expect(lerLinhas([febre]).erro).toMatch(/Indique o valor de temperatura/);
    expect(lerLinhas([{ ...febre, valor: '385' }]).erro).toMatch(/entre 30 e 43/);
  });

  it('calcula o ritmo e recusa volume ou tempo em falta ou fora dos limites', () => {
    expect(lerInfusaoForm(INFUSAO_NOVA)).toEqual({ infusao: { solucao: 'Cloreto de sódio 0,9%', volumeMl: 100, duracaoMin: 30, acesso: 'periferico' }, ritmoMlH: 200 });
    for (const mau of [{ volume: '' }, { volume: '5' }, { duracao: '0' }, { duracao: '30,5' }]) expect(lerInfusaoForm({ ...INFUSAO_NOVA, ...mau })).toBeNull();
  });
});
