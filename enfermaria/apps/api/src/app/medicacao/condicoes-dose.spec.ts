import { avaliarCondicoes, motivoCondicoesInvalidas, textoCondicao, type CondicaoDose } from '@org/shared';
import { ultimasMedidas, verificarCondicoes } from './condicoes-dose';
import { lancarInfusaoNoBalanco, prepararInfusao } from './infusao-intermitente';

// CLI-06: doses condicionais e tomas em perfusão curta.
const febre: CondicaoDose = { tipo: 'dar_se', parametro: 'temperatura', operador: '>=', valor: 38 };
const dor: CondicaoDose = { tipo: 'dar_se', parametro: 'dor', operador: '>=', valor: 4 };
const bradi: CondicaoDose = { tipo: 'nao_dar_se', parametro: 'pulso', operador: '<', valor: 50 };
const hipo: CondicaoDose = { tipo: 'nao_dar_se', parametro: 'pressaoSistolica', operador: '<', valor: 100 };
const agora = new Date('2026-12-18T10:00:00Z');
const ha = (min: number) => new Date(agora.getTime() - min * 60_000);

describe('condições da dose (CLI-06)', () => {
  it('"dar se": no limite dá-se, abaixo não; basta uma de várias', () => {
    const t = (valor: number) => avaliarCondicoes([febre], { temperatura: { valor, em: ha(10) } }, agora).podeDar;
    expect([t(38), t(37.9)]).toEqual([true, false]);
    expect(avaliarCondicoes([febre, dor], { temperatura: { valor: 36.5, em: ha(5) }, dor: { valor: 6, em: ha(5) } }, agora).podeDar).toBe(true);
    expect(avaliarCondicoes([febre, dor], { dor: { valor: 6, em: ha(5) } }, agora).podeDar).toBe(true);
  });

  it('"não dar se": basta uma verificar-se, ou faltar a medição, para parar', () => {
    const a = (fc: number, ta?: number) => avaliarCondicoes([bradi, hipo], {
      pulso: { valor: fc, em: ha(5) }, ...(ta ? { pressaoSistolica: { valor: ta, em: ha(5) } } : {}),
    }, agora);
    expect(a(50, 100).podeDar).toBe(true);
    expect(a(49, 120).problemas).toEqual(['Não dar se FC < 50 bpm (último valor 49 bpm)']);
    expect(a(70).problemas).toEqual(['Não dar se TA sistólica < 100 mmHg (sem registo nos últimos 120 min)']);
  });

  it('uma medição antiga não serve para decidir (glicemia: 60 min)', () => {
    expect(avaliarCondicoes([febre], { temperatura: { valor: 39, em: ha(121) } }, agora).condicoes[0].resultado).toBe('sem_valor');
    const g: CondicaoDose = { tipo: 'nao_dar_se', parametro: 'glicemia', operador: '<', valor: 80 };
    expect(avaliarCondicoes([g], { glicemia: { valor: 140, em: ha(59) } }, agora).podeDar).toBe(true);
    expect(avaliarCondicoes([g], { glicemia: { valor: 140, em: ha(61) } }, agora).podeDar).toBe(false);
  });

  it('recusa condições vazias, repetidas, desconhecidas ou fora do plausível', () => {
    expect(textoCondicao({ ...febre, valor: 38.5 })).toBe('Dar se temperatura ≥ 38,5 °C');
    expect(motivoCondicoesInvalidas([febre, bradi])).toBeNull();
    expect(motivoCondicoesInvalidas([])).toMatch(/pelo menos uma/);
    expect(motivoCondicoesInvalidas([febre, { ...febre, valor: 39 }])).toMatch(/repetida/);
    expect(motivoCondicoesInvalidas([{ ...febre, valor: 380 }])).toMatch(/entre 30 e 43/);
    expect(motivoCondicoesInvalidas([{ ...febre, parametro: 'toString' as never }])).toMatch(/desconhecida/);
  });

  const bd = (vitais: object[]) => ({
    sinalVital: { findMany: jest.fn().mockResolvedValue(vitais) }, glicemiaCapilar: { findMany: jest.fn().mockResolvedValue([]) },
  });
  const linha = (min: number, v: object) => ({
    doenteId: 'd1', data: ha(min), temperatura: null, dor: null, pressaoSistolica: null, pulso: null, frequenciaRespiratoria: null, saturacaoO2: null, ...v,
  });

  it('usa o último valor de CADA parâmetro, mesmo de registos diferentes; 0 é um valor', async () => {
    const m = await ultimasMedidas(bd([linha(5, { pulso: 48, dor: 0 }), linha(30, { pulso: 80, temperatura: 38.4, dor: 7 })]) as never, ['d1'], agora);
    expect(m.get('d1')).toEqual({ pulso: { valor: 48, em: ha(5) }, dor: { valor: 0, em: ha(5) }, temperatura: { valor: 38.4, em: ha(30) } });
  });

  it('no ato: sem condição não lê nada; não cumprida exige justificação, que fica com o que foi avaliado', async () => {
    const b = bd([linha(5, { pulso: 48 })]);
    expect(await verificarCondicoes(b as never, { doenteId: 'd1', condicoes: null }, agora)).toEqual({});
    expect(b.sinalVital.findMany).not.toHaveBeenCalled();
    const med = { doenteId: 'd1', condicoes: [bradi] };
    await expect(verificarCondicoes(b as never, med, agora, 'curta')).rejects.toThrow(/^CONDICAO: Não dar se FC < 50 bpm/);
    expect(await verificarCondicoes(b as never, med, agora, 'Cardiologia contactada, dar')).toEqual({
      justificacaoCondicao: 'Cardiologia contactada, dar',
      condicoesAvaliadas: [{ ...bradi, resultado: 'impede', medido: 48, medidoEm: ha(5).toISOString() }],
    });
  });
});

describe('toma em perfusão curta (CLI-06)', () => {
  const vanco = { nome: 'Vancomicina', via: 'iv', dose: '1 g', frequencia: '12/12h' };
  const saco = { solucao: 'Cloreto de sódio 0,9%', volumeMl: 250, duracaoMin: 120, acesso: 'periferico' as const };

  it('calcula o ritmo e aplica a velocidade e a diluição máximas', () => {
    expect(prepararInfusao(vanco, saco)).toMatchObject({ infusao: { ritmoMlH: 125, justificacaoLimite: null }, avisos: [] });
    expect(() => prepararInfusao(vanco, { ...saco, duracaoMin: 30 })).toThrow(/LIMITE_PERFUSAO.*mg\/min/);
    expect(() => prepararInfusao(vanco, { ...saco, volumeMl: 100 })).toThrow(/LIMITE_PERFUSAO.*mg\/mL/);
    expect(prepararInfusao(vanco, { ...saco, duracaoMin: 60, justificacaoLimite: 'Choque séptico, decisão da equipa de UCI' }).infusao.justificacaoLimite).toMatch(/Choque.*mg\/min/);
  });

  it('o máximo da perfusão contínua não se aplica a uma toma; sem máximo próprio avisa', () => {
    const r = prepararInfusao({ ...vanco, nome: 'Morfina', dose: '5 mg' }, { ...saco, volumeMl: 100, duracaoMin: 15 });
    expect(r.infusao.justificacaoLimite).toBeNull();
    expect(r.avisos).toEqual([expect.stringMatching(/perfusão curta/)]);
  });

  it('só IV, nunca contínua, e o ritmo tem de caber na bomba', () => {
    expect(() => prepararInfusao({ ...vanco, via: 'oral' }, saco)).toThrow(/via IV/);
    expect(() => prepararInfusao({ ...vanco, frequencia: 'contínua' }, saco)).toThrow(/contínua/);
    expect(() => prepararInfusao({ ...vanco, nome: 'Ceftriaxona' }, { ...saco, duracaoMin: 10 })).toThrow(/bomba/);
  });

  it('lança no balanço o total ou o que correu, nunca mais do que o prescrito', async () => {
    const tx = { balancoHidrico: { create: jest.fn() } };
    const med = { nome: 'Vancomicina', doenteId: 'd1', infusao: { ...saco, ritmoMlH: 125 } };
    const registo = { id: 'r1', administradoEm: agora, administradoPorId: 'u1' };
    await lancarInfusaoNoBalanco(tx as never, med, registo);
    await lancarInfusaoNoBalanco(tx as never, med, registo, 80);
    await lancarInfusaoNoBalanco(tx as never, med, registo, 0);
    expect(tx.balancoHidrico.create.mock.calls.map((c) => c[0].data.quantidade)).toEqual([250, 80]);
    expect(tx.balancoHidrico.create.mock.calls[0][0].data).toMatchObject({ categoria: 'soro_iv', registoMedicacaoId: 'r1', data: agora });
    await expect(lancarInfusaoNoBalanco(tx as never, med, registo, 251)).rejects.toThrow(/prescrito/);
    await expect(lancarInfusaoNoBalanco(tx as never, { ...med, infusao: null }, registo, 10)).rejects.toThrow(/não é uma perfusão curta/);
  });
});
