import { horaParaInstante } from '@org/shared';
import { CINCO_CERTOS, corpoAdministracao, todosConfirmados } from './administracao';

describe('administração à cabeceira (PROD-16)', () => {
  const agora = new Date('2026-11-18T03:10:00Z');

  it('a hora do ato é a da confirmação, não a do envio da fila', () => {
    const corpo = corpoAdministracao('d1', { atestado: true }, agora);
    expect(corpo).toEqual({ doenteId: 'd1', ocorridoEm: '2026-11-18T03:10:00.000Z', atestadoPeloEnfermeiro: true });
  });

  it('UX-09: com outra hora do ato, vai essa hora — e o motivo, se foi há mais de 1 h', () => {
    const meia = corpoAdministracao('d1', { atestado: true }, agora, { em: new Date('2026-11-18T02:40:00Z'), motivo: '' });
    expect(meia).toEqual({ doenteId: 'd1', ocorridoEm: '2026-11-18T02:40:00.000Z', atestadoPeloEnfermeiro: true });
    const duas = corpoAdministracao('d1', { atestado: true }, agora, { em: new Date('2026-11-18T01:10:00Z'), motivo: 'reanimação na cama 4' });
    expect(duas.observacoes).toContain('reanimação na cama 4');
  });

  it('"23:50" escrito às 00:20 é de ontem; uma hora ilegível não passa', () => {
    const meiaNoite = new Date(2026, 10, 18, 0, 20);
    expect(horaParaInstante('23:50', meiaNoite)).toEqual(new Date(2026, 10, 17, 23, 50));
    expect(horaParaInstante('00:10', meiaNoite)).toEqual(new Date(2026, 10, 18, 0, 10));
    expect([horaParaInstante('25:00', meiaNoite), horaParaInstante('9', meiaNoite)]).toEqual([null, null]);
  });

  it('com etiqueta lida, envia a etiqueta (e a justificação, se houver) — não uma atestação', () => {
    expect(corpoAdministracao('d1', { qrPayload: 'abc.sig' }, agora)).toEqual({ doenteId: 'd1', ocorridoEm: agora.toISOString(), qrPayload: 'abc.sig' });
    expect(corpoAdministracao('d1', { qrPayload: 'abc.sig', observacoes: 'dose ajustada' }, agora).observacoes).toBe('dose ajustada');
  });

  it('só se administra com os cinco certos confirmados', () => {
    expect(CINCO_CERTOS).toHaveLength(5);
    expect(todosConfirmados({ doente: true, medicamento: true, dose: true, via: true })).toBe(false);
    expect(todosConfirmados({ doente: true, medicamento: true, dose: true, via: true, hora: true })).toBe(true);
  });
});
