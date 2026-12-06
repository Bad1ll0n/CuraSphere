import { BadRequestException, ConflictException } from '@nestjs/common';
import { SsoService, mfaNoOidc, mfaNoSaml } from './sso.service';
import { ROLES_KEY, SUB_ROLES_KEY } from '../roles.decorator';
import { SsoController } from './sso.controller';

// Cifra visível no teste (sem ENCRYPTION_KEY a verdadeira devolve o texto em claro).
jest.mock('../../prisma/encryption.middleware', () => ({
  cifrarSegredo: (v: string) => (v.startsWith('enc:') ? v : `enc:${v}`),
  decifrarSegredo: (v: string) => v.replace(/^enc:/, ''),
}));

// QA-21 — SSO (0 % de cobertura). A defesa em profundidade que importa: nenhuma claim do IdP
// auto-provisiona uma conta com privilégios de administração.
describe('SsoService', () => {
  let prisma: any, auth: any, svc: SsoService;
  beforeEach(() => {
    prisma = {
      utilizador: {
        findUnique: jest.fn().mockResolvedValue(null),
        findFirst: jest.fn().mockResolvedValue(null),
        create: jest.fn(async ({ data }) => ({ id: 'novo', ...data })),
        update: jest.fn(async ({ where, data }) => ({ id: where.id, ...data })),
      },
      ssoProvider: { findUnique: jest.fn() },
    };
    auth = { emitirSessaoExterna: jest.fn(async () => ({ accessToken: 't', refreshToken: 'r' })), criarDesafioMfa: jest.fn(async () => 'desafio') };
    svc = new SsoService(prisma, auth);
  });

  it.each([
    ['admin', 'administrativo'], ['it', 'administrativo'], ['director', 'administrativo'],
    ['ti', 'administrativo'], ['direcao', 'administrativo'], [undefined, 'administrativo'],
    ['doctor', 'medico'], ['Nurse', 'enfermeiro'], ['pharmacist', 'farmaceutico'],
  ])('claim "%s" provisiona como %s (nunca ti/direcao)', async (claim, esperado) => {
    const u = await svc.provisionarUtilizador('prov-1', { id: 'idp-1', nome: 'Ana', role: claim as string | undefined });
    expect(u.role).toBe(esperado);
  });

  it('conta nova: ligada ao PAR (fornecedor, subject), password aleatória (inutilizável) e sem MFA herdado', async () => {
    const u = await svc.provisionarUtilizador('prov-abcdef123', { id: 'idp-9', email: 'a@h.pt', role: 'nurse' });
    expect(u).toMatchObject({ ssoProviderId: 'prov-abcdef123', ssoSubject: 'idp-9', numeroFuncionario: 'sso:prov-abc:idp-9', nome: 'a@h.pt', mfaAtivo: false });
    expect(u.passwordHash).toMatch(/^\$2[aby]\$12\$/);
  });

  it('SEC-05: o mesmo subject noutro fornecedor NÃO abre a conta existente', async () => {
    await svc.provisionarUtilizador('prov-2', { id: 'idp-1' });
    expect(prisma.utilizador.findUnique).toHaveBeenCalledWith({ where: { ssoProviderId_ssoSubject: { ssoProviderId: 'prov-2', ssoSubject: 'idp-1' } } });
    // A conta legada procurada é só a ainda SEM fornecedor.
    expect(prisma.utilizador.findFirst).toHaveBeenCalledWith({ where: { numeroFuncionario: 'sso:idp-1', ssoProviderId: null } });
    expect(prisma.utilizador.create).toHaveBeenCalled();
  });

  it('conta legada (sso:<sub>) liga-se ao fornecedor no primeiro login', async () => {
    prisma.utilizador.findFirst.mockResolvedValue({ id: 'u-legado', nome: 'Ana', role: 'enfermeiro' });
    const u = await svc.provisionarUtilizador('prov-1', { id: 'idp-1' });
    expect(prisma.utilizador.update).toHaveBeenCalledWith({ where: { id: 'u-legado' }, data: { ssoProviderId: 'prov-1', ssoSubject: 'idp-1' } });
    expect(u.id).toBe('u-legado');
  });

  it('conta existente: só actualiza o nome — nunca o papel, venha a claim que vier', async () => {
    prisma.utilizador.findUnique.mockResolvedValue({ id: 'u1', nome: 'Antigo', role: 'enfermeiro' });
    await svc.provisionarUtilizador('prov-1', { id: 'idp-1', nome: 'Novo', role: 'director' });
    expect(prisma.utilizador.update).toHaveBeenCalledWith({ where: { id: 'u1' }, data: { nome: 'Novo' } });
    expect(prisma.utilizador.create).not.toHaveBeenCalled();
  });

  it('sem subject → 400', async () => {
    await expect(svc.provisionarUtilizador('prov-1', { id: '' })).rejects.toBeInstanceOf(BadRequestException);
  });

  describe('SEC-05 — o SSO não salta o 2.º fator', () => {
    const conta = (mfaAtivo: boolean, ativo = true, role = 'enfermeiro') => ({ id: 'u1', mfaAtivo, ativo, role });
    it('MFA no fornecedor → sessão, marcada como MFA externo (a renovação aceita-a)', async () => {
      expect(await svc.concluirLogin(conta(false), true, {})).toEqual({ tipo: 'sessao', accessToken: 't', refreshToken: 'r' });
      expect(auth.emitirSessaoExterna).toHaveBeenCalledWith(expect.objectContaining({ id: 'u1' }), { mfaExterno: true });
    });
    it('sem MFA no fornecedor e com MFA na conta → desafio TOTP, não sessão', async () => {
      expect(await svc.concluirLogin(conta(true), false, {})).toEqual({ tipo: 'mfa', mfaChallengeToken: 'desafio' });
      expect(auth.emitirSessaoExterna).not.toHaveBeenCalled();
    });
    it('sem MFA em lado nenhum → recusado; permitirSemMfa já não vale para papéis com MFA obrigatório (A1)', async () => {
      await expect(svc.concluirLogin(conta(false), false, {})).rejects.toThrow(/SSO_SEM_MFA/);
      await expect(svc.concluirLogin(conta(false, true, 'administrativo'), false, { permitirSemMfa: 'true' })).rejects.toThrow(/SSO_SEM_MFA/);
      // Só um papel fora da lista (não existe nenhum hoje) aproveitaria a exceção — sem MFA externo.
      expect((await svc.concluirLogin(conta(false, true, 'papel_legado'), false, { permitirSemMfa: 'true' })).tipo).toBe('sessao');
      expect(auth.emitirSessaoExterna).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'u1' }), { mfaExterno: false });
    });
    it('conta inativa → recusada', async () => {
      await expect(svc.concluirLogin(conta(false, false), true, {})).rejects.toThrow(/inativo/);
    });
    it('deteção de MFA: OIDC amr/acr e SAML AuthnContext', () => {
      expect(mfaNoOidc({ amr: ['pwd', 'mfa'] }, {})).toBe(true);
      expect(mfaNoOidc({ amr: ['pwd'] }, {})).toBe(false);
      expect(mfaNoOidc({ acr: 'urn:hosp:mfa' }, { acrMfa: 'urn:hosp:mfa' })).toBe(true);
      expect(mfaNoSaml({ authnContextClassRef: 'urn:oasis:names:tc:SAML:2.0:ac:classes:MultiFactor' }, {})).toBe(true);
      expect(mfaNoSaml({ authnContextClassRef: 'urn:oasis:names:tc:SAML:2.0:ac:classes:PasswordProtectedTransport' }, {})).toBe(false);
    });
  });

  it('a sessão sai pelo mesmo mecanismo do login (revogável, recusa contas inactivas)', async () => {
    await svc.emitirTokens({ id: 'u1' });
    expect(auth.emitirSessaoExterna).toHaveBeenCalledWith({ id: 'u1' }, { mfaExterno: false });
  });

  it('fornecedor inexistente → 400', async () => {
    prisma.ssoProvider.findUnique.mockResolvedValue(null);
    await expect(svc.getProvider('x')).rejects.toBeInstanceOf(BadRequestException);
  });

  describe('A2 — configuração do fornecedor', () => {
    const OIDC = { issuer: 'https://idp.hospital.pt', clientId: 'cura', clientSecret: 'segredo-123' };
    beforeEach(() => {
      prisma.ssoProvider.create = jest.fn(async ({ data }) => ({ id: 'p1', ativo: true, ...data }));
      prisma.ssoProvider.update = jest.fn(async ({ where, data }) => ({ id: where.id, tipo: 'oidc', nome: 'IdP', ativo: true, ...data }));
      prisma.utilizador.count = jest.fn().mockResolvedValue(0);
    });

    it('o clientSecret grava-se cifrado e nunca sai na resposta', async () => {
      const r: any = await svc.criarProvider({ tipo: 'oidc', nome: 'IdP', config: OIDC });
      expect(prisma.ssoProvider.create.mock.calls[0][0].data.config.clientSecret).toBe('enc:segredo-123');
      expect(JSON.stringify(r)).not.toMatch(/segredo-123|enc:/);
      expect(r.config).toMatchObject({ issuer: OIDC.issuer, clientSecretDefinido: true });
    });

    it('getProvider (uso interno) decifra o segredo', async () => {
      prisma.ssoProvider.findUnique.mockResolvedValue({ id: 'p1', config: { ...OIDC, clientSecret: 'enc:segredo-123' } });
      expect(((await svc.getProvider('p1')).config as any).clientSecret).toBe('segredo-123');
    });

    it('atualizar sem enviar o segredo mantém o que estava', async () => {
      prisma.ssoProvider.findUnique.mockResolvedValue({ id: 'p1', config: { ...OIDC, clientSecret: 'enc:segredo-123' } });
      const r: any = await svc.actualizarProvider('p1', { config: { issuer: OIDC.issuer, clientId: 'cura', acrMfa: 'mfa' } });
      expect(prisma.ssoProvider.update.mock.calls[0][0].data.config).toMatchObject({ clientSecret: 'enc:segredo-123', acrMfa: 'mfa' });
      expect(JSON.stringify(r)).not.toMatch(/segredo-123/);
    });

    it('com contas ligadas, mudar o issuer (ou o certificado) → 409 e nada se grava', async () => {
      prisma.ssoProvider.findUnique.mockResolvedValue({ id: 'p1', config: { ...OIDC, clientSecret: 'enc:x' } });
      prisma.utilizador.count.mockResolvedValue(3);
      await expect(svc.actualizarProvider('p1', { config: { ...OIDC, issuer: 'https://idp.atacante.example' } }))
        .rejects.toBeInstanceOf(ConflictException);
      await expect(svc.actualizarProvider('p1', { config: { ...OIDC, cert: 'OUTRO' } }))
        .rejects.toThrow(/cert/);
      expect(prisma.ssoProvider.update).not.toHaveBeenCalled();
    });

    it('com contas ligadas, o resto da configuração (e o nome) muda', async () => {
      prisma.ssoProvider.findUnique.mockResolvedValue({ id: 'p1', config: { ...OIDC, clientSecret: 'enc:x' } });
      prisma.utilizador.count.mockResolvedValue(3);
      await svc.actualizarProvider('p1', { nome: 'Novo nome', config: { ...OIDC, acrMfa: 'mfa' } });
      expect(prisma.ssoProvider.update).toHaveBeenCalled();
    });

    it('com contas ligadas não se apaga (ficavam sem forma de entrar) — desativa-se', async () => {
      prisma.ssoProvider.delete = jest.fn();
      prisma.utilizador.count.mockResolvedValue(2);
      await expect(svc.eliminarProvider('p1')).rejects.toThrow(/desative-o/);
      expect(prisma.ssoProvider.delete).not.toHaveBeenCalled();
      prisma.utilizador.count.mockResolvedValue(0);
      prisma.ssoProvider.delete = jest.fn(async () => ({ id: 'p1', config: { clientSecret: 'enc:x' } }));
      expect(JSON.stringify(await svc.eliminarProvider('p1'))).not.toMatch(/enc:x/);
    });

    it('sem contas ligadas, o issuer pode mudar', async () => {
      prisma.ssoProvider.findUnique.mockResolvedValue({ id: 'p1', config: { ...OIDC, clientSecret: 'enc:x' } });
      await svc.actualizarProvider('p1', { config: { ...OIDC, issuer: 'https://idp2.hospital.pt' } });
      expect(prisma.ssoProvider.update).toHaveBeenCalled();
    });

    it.each(['criarProvider', 'actualizarProvider', 'eliminarProvider'])('%s: só TI com it_admin (a direção já não)', (metodo) => {
      const handler = (SsoController.prototype as any)[metodo];
      expect(Reflect.getMetadata(ROLES_KEY, handler)).toEqual(['ti']);
      expect(Reflect.getMetadata(SUB_ROLES_KEY, handler)).toEqual(['it_admin']);
    });
  });
});
