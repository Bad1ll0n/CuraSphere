import type { LinhaMar } from '@org/shared';
import { administradaHoje, detalheDose, justificacaoPedida, situacaoMar } from './mar';

const registo = (administradoEm: string, naoAdministrada = false) => ({
  id: administradoEm, administradoEm, administradoPor: { nome: 'Enf.' }, observacoes: null,
  verificacao5Certas: false, naoAdministrada, motivoNaoAdmin: naoAdministrada ? 'recusou' : null,
});

describe('MAR móvel — administrada hoje (ARQ-12)', () => {
  const agora = new Date('2026-11-16T15:00:00');
  it('um registo de hoje conta; um de ontem não', () => {
    expect(administradaHoje({ registos: [registo('2026-11-16T09:00:00')] }, agora)).toBe(true);
    expect(administradaHoje({ registos: [registo('2026-11-15T21:00:00')] }, agora)).toBe(false);
  });
  it('uma não-administração de hoje não conta como administrada', () => {
    expect(administradaHoje({ registos: [registo('2026-11-16T09:00:00', true)] }, agora)).toBe(false);
  });
  it('sem registos, está por administrar', () => {
    expect(administradaHoje({ registos: [] }, agora)).toBe(false);
  });
});

describe('o que falta dar (tomas planeadas)', () => {
  const agora = new Date('2026-12-18T09:00:00');
  const linha = (p: Partial<LinhaMar>): LinhaMar => ({
    id: 'm', nome: 'Heparina', dose: '5000 UI', via: 'sc', frequencia: '12/12h', iniciadoEm: '2026-12-10T08:00:00', estadoValidacao: 'aprovada',
    doente: { id: 'd', nome: 'A', cama: null }, prescritoPor: null, registos: [registo('2026-12-18T08:05:00')], ...p,
  });
  it('12/12 h: dada de manhã, a toma da noite continua pendente', () => {
    const tomas: LinhaMar['tomas'] = [
      { hora: '2026-12-18T08:00:00', estado: 'administrada', administradaEm: '2026-12-18T08:05:00' },
      { hora: '2026-12-18T20:00:00', estado: 'devida' },
    ];
    expect(situacaoMar(linha({ tomas }), agora)).toMatchObject({ pendente: true, estado: { tipo: 'proxima' } });
    expect(situacaoMar(linha({ tomas: tomas.slice(0, 1) }), agora).pendente).toBe(false);
    expect(situacaoMar(linha({ tomas: [{ hora: '2026-12-18T06:00:00', estado: 'em_atraso' }] }), agora)).toMatchObject({ pendente: true, estado: { tipo: 'atrasada', minutos: 180 } });
  });
  it('sem tomas na janela vale o dia; um SOS nunca está em falta', () => {
    expect(situacaoMar(linha({ tomas: [], frequencia: '1x/dia', registos: [] }), agora).pendente).toBe(true);
    expect(situacaoMar(linha({ tomas: [], frequencia: '1x/dia' }), agora).pendente).toBe(false);
    expect(situacaoMar(linha({ tomas: [], frequencia: 'SOS', registos: [] }), agora).pendente).toBe(false);
  });
});

describe('toma recusada que aceita justificação (QA-08, QA-15, CLI-06)', () => {
  const erro = (status: number, message: string) => ({ response: { status, data: { message } } });
  it('diz que campo falta e porquê', () => {
    expect(justificacaoPedida(erro(409, 'CONDICAO: Não dar se FC < 50 bpm (último valor 45 bpm). Registe a medição, ou indique justificacaoCondicao (mínimo 10 caracteres) para administrar mesmo assim.')))
      .toEqual({ campo: 'justificacaoCondicao', motivo: 'Não dar se FC < 50 bpm (último valor 45 bpm)' });
    expect(justificacaoPedida(erro(409, 'SOS: última toma há 5 min (intervalo mínimo 4 h). Para administrar mesmo assim, indique justificacaoSOS (mínimo 10 caracteres).')))
      .toEqual({ campo: 'justificacaoSOS', motivo: 'última toma há 5 min (intervalo mínimo 4 h)' });
  });
  it('outras recusas não se contornam com uma justificação', () => {
    expect(justificacaoPedida(erro(409, 'DUPLA_VERIFICACAO: precisa de outro profissional'))).toBeNull();
    expect(justificacaoPedida(erro(400, 'justificacaoSOS inválida'))).toBeNull();
    expect(justificacaoPedida(new Error('sem rede'))).toBeNull();
  });
  it('mostra a diluição e as condições', () => {
    expect(detalheDose({ infusao: { solucao: 'Glicose 5%', volumeMl: 100, duracaoMin: 30, acesso: 'periferico', ritmoMlH: 200 }, condicoes: [{ tipo: 'dar_se', parametro: 'dor', operador: '>=', valor: 4 }] }))
      .toEqual(['em 100 mL de Glicose 5%, 30 min (200 mL/h)', 'Dar se dor ≥ 4/10']);
    expect(detalheDose({})).toEqual([]);
  });
});
