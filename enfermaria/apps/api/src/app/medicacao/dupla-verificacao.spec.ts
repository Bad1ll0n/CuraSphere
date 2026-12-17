jest.mock('../common/seguranca/totp-assinatura', () => ({ verificarTotpAssinatura: jest.fn() }));

import { verificarTotpAssinatura } from '../common/seguranca/totp-assinatura';
import { verificarSegundoProfissional } from './dupla-verificacao';

const colega = { id: 'u2', nome: 'Enf. Rita', numeroFuncionario: '00004', ativo: true, role: 'enfermeiro', mfaAtivo: true, mfaSecret: 's' };
const prismaCom = (u: unknown) => ({ utilizador: { findUnique: jest.fn().mockResolvedValue(u) } }) as any;
const insulina = { id: 'm1', nome: 'Insulina rápida' };

describe('FE-03 — dupla verificação autenticada (alto risco)', () => {
  beforeEach(() => { (verificarTotpAssinatura as jest.Mock).mockReset().mockResolvedValue(undefined); });

  it('um medicamento que não é de alto risco não pede nada', async () => {
    await expect(verificarSegundoProfissional(prismaCom(null), { id: 'm', nome: 'Paracetamol' }, 'u1')).resolves.toBeNull();
  });

  it('alto risco sem segundo profissional → 409 DUPLA_VERIFICACAO', async () => {
    await expect(verificarSegundoProfissional(prismaCom(colega), insulina, 'u1')).rejects.toThrow(/DUPLA_VERIFICACAO/);
    await expect(verificarSegundoProfissional(prismaCom(colega), insulina, 'u1', { numeroFuncionario: '00004' })).rejects.toThrow(/DUPLA_VERIFICACAO/);
  });

  it('recusa o próprio, contas inativas, papéis sem competência e códigos errados', async () => {
    await expect(verificarSegundoProfissional(prismaCom({ ...colega, id: 'u1' }), insulina, 'u1', { numeroFuncionario: '00004', totpCode: '123456' })).rejects.toThrow(/OUTRO/);
    await expect(verificarSegundoProfissional(prismaCom({ ...colega, ativo: false }), insulina, 'u1', { numeroFuncionario: '00004', totpCode: '123456' })).rejects.toThrow(/inválido/);
    await expect(verificarSegundoProfissional(prismaCom({ ...colega, role: 'administrativo' }), insulina, 'u1', { numeroFuncionario: '00004', totpCode: '123456' })).rejects.toThrow(/inválido/);
    await expect(verificarSegundoProfissional(prismaCom(null), insulina, 'u1', { numeroFuncionario: '99999', totpCode: '123456' })).rejects.toThrow(/inválido/);
    await expect(verificarSegundoProfissional(prismaCom({ ...colega, mfaAtivo: false }), insulina, 'u1', { numeroFuncionario: '00004', totpCode: '123456' })).rejects.toThrow(/autenticador/);
    (verificarTotpAssinatura as jest.Mock).mockRejectedValue(new Error('Código TOTP inválido'));
    await expect(verificarSegundoProfissional(prismaCom(colega), insulina, 'u1', { numeroFuncionario: '00004', totpCode: '000000' })).rejects.toThrow(/Código/);
  });

  it('com o código certo identifica o colega, e o código fica consumido (anti-replay)', async () => {
    const r = await verificarSegundoProfissional(prismaCom(colega), insulina, 'u1', { numeroFuncionario: ' 00004 ', totpCode: '123456' });
    expect(r).toEqual({ id: 'u2', nome: 'Enf. Rita', numeroFuncionario: '00004' });
    expect(verificarTotpAssinatura).toHaveBeenCalledWith(expect.anything(), 'u2', '123456', 'dupla_verificacao');
  });
});
