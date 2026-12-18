import { HORA_DO_ATO_AGORA, horaOuDia, perfusaoParaAgora, type ResumoPerfusao } from '@org/shared';
import { atosPossiveis, corpoDoAto, pedeDupla, podeGravar, type FormularioAto } from './perfusoes';

const p = (o: Partial<ResumoPerfusao> = {}): ResumoPerfusao => ({
  id: 'p1', estado: 'a_correr', ritmoPrescritoMlH: 12.6, ritmoMinMlH: null, ritmoMaxMlH: null, ritmoAtualMlH: 12.6, volumeMl: 500,
  verificacaoEmFalta: false, ritmoPorAplicar: false, sacoAcabaEm: null, altoRisco: false, ...o,
});
const f = (o: Partial<FormularioAto> = {}): FormularioAto => ({ corre: null, ritmo: '12,6', volume: '', texto: '', hora: HORA_DO_ATO_AGORA, ...o });
const nomes = (...a: Parameters<typeof atosPossiveis>) => atosPossiveis(...a).map((x) => x.ato);

describe('perfusões no telemóvel (CLI-06)', () => {
  it('os botões seguem o estado', () => {
    expect(nomes(p({ estado: 'prescrita' }), 'enfermeiro')).toEqual(['iniciar']);
    expect(nomes(p(), 'enfermeiro')).toEqual(['verificar', 'mudar-saco', 'terminar']);
    expect(nomes(p({ ritmoPorAplicar: true }), 'enfermeiro')).toEqual(['verificar', 'ritmo', 'mudar-saco', 'terminar']);
    expect(nomes(p({ estado: 'parada' }), 'enfermeiro')).toEqual(['retomar', 'mudar-saco', 'terminar']);
    expect(nomes(p({ estado: 'terminada' }), 'enfermeiro')).toEqual([]);
  });

  it('o médico só termina; os outros papéis só veem', () => {
    expect(nomes(p(), 'medico')).toEqual(['terminar']);
    expect(nomes(p(), 'auxiliar')).toEqual([]);
  });

  it('rejeitada pela farmácia: não se inicia nem se põe outro saco', () => {
    expect(atosPossiveis(p({ estado: 'prescrita' }), 'enfermeiro', true)[0].desativado).toBe(true);
    expect(atosPossiveis(p(), 'enfermeiro', true).find((a) => a.ato === 'terminar')?.desativado).toBe(false);
  });

  it('dupla verificação só em alto risco, e só ao pôr saco ou mudar o ritmo', () => {
    expect(['iniciar', 'mudar-saco', 'verificar', 'ritmo', 'retomar', 'terminar'].filter((a) => pedeDupla(a as never, p({ altoRisco: true })))).toEqual(['iniciar', 'mudar-saco', 'ritmo']);
    expect(pedeDupla('iniciar', p())).toBe(false);
  });

  it('"não corre" e "terminar" pedem texto; "corre?" pede resposta', () => {
    expect(podeGravar('verificar', p(), f())).toBe(false);
    expect(podeGravar('verificar', p(), f({ corre: true }))).toBe(true);
    expect(podeGravar('verificar', p(), f({ corre: false }))).toBe(false);
    expect(podeGravar('verificar', p(), f({ corre: false, texto: 'Acesso infiltrado' }))).toBe(true);
    expect(podeGravar('terminar', p(), f())).toBe(false);
  });

  it('o ritmo é o prescrito ou cabe no intervalo titulável, com uma casa decimal', () => {
    const t = p({ ritmoMinMlH: 5, ritmoMaxMlH: 20 });
    expect(podeGravar('ritmo', p(), f({ ritmo: '13' }))).toBe(false);
    expect(podeGravar('ritmo', t, f({ ritmo: '13' }))).toBe(true);
    expect(podeGravar('ritmo', t, f({ ritmo: '21' }))).toBe(false);
    expect(podeGravar('ritmo', t, f({ ritmo: '13,25' }))).toBe(false);
    expect(podeGravar('verificar', p(), f({ corre: true, volume: '10,25' }))).toBe(false);
  });

  it('o corpo leva a hora do ato e só o que o ato pede', () => {
    const agora = new Date('2026-12-18T10:00:00Z');
    expect(corpoDoAto('verificar', p(), f({ corre: true, volume: '50,5' }), agora)).toEqual({ ocorridoEm: agora.toISOString(), volumeBombaMl: 50.5, corre: true });
    expect(corpoDoAto('retomar', p({ estado: 'parada' }), f({ volume: '9' }), agora)).toEqual({ ocorridoEm: agora.toISOString() });
    expect(corpoDoAto('terminar', p(), f({ texto: ' Plano cumprido ' }), agora)).toMatchObject({ motivo: 'Plano cumprido' });
  });

  it('um saco que acaba noutro dia diz o dia', () => {
    const agora = new Date(2026, 11, 18, 17, 20);
    expect(horaOuDia(new Date(2026, 11, 18, 18, 20), agora)).toBe('18:20');
    expect(horaOuDia(new Date(2026, 11, 19, 18, 20), agora)).toBe('19/12, 18:20');
  });

  it('no MAR, pede atenção quando há algo a fazer', () => {
    const agora = new Date('2026-12-18T10:00:00Z');
    expect(perfusaoParaAgora(p(), agora)).toBe(false);
    expect(perfusaoParaAgora(p({ verificacaoEmFalta: true }), agora)).toBe(true);
    expect(perfusaoParaAgora(p({ estado: 'parada' }), agora)).toBe(true);
    expect(perfusaoParaAgora(p({ sacoAcabaEm: '2026-12-18T10:40:00Z' }), agora)).toBe(true);
  });
});
