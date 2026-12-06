import { Injectable, BadRequestException, ConflictException, Logger } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { AuthService, ROLES_MFA_OBRIGATORIO } from '../auth.service';
import { hashPassword } from '../../common/seguranca/password';
import * as crypto from 'crypto';
import { cifrarSegredo, decifrarSegredo } from '../../prisma/encryption.middleware';

/** Segredos da configuração: guardados cifrados e nunca devolvidos pela API. */
export const SEGREDOS_SSO = ['clientSecret'] as const;

/**
 * A2 — campos que dizem *em quem* o CuraSphere confia: quem emite as identidades, com que chave
 * as assina e para onde se troca o código. Com contas já ligadas ao fornecedor, mudá-los era
 * entregar essas contas a outro IdP (quem controla o novo emite o mesmo `sub` e entra nelas).
 * Para mudar de IdP cria-se outro fornecedor.
 */
export const CAMPOS_CONFIANCA_SSO = [
  'issuer', 'cert', 'jwksUri', 'clientId', 'entryPoint', 'tokenEndpoint', 'authorizationEndpoint',
] as const;

type ConfigSso = Record<string, unknown>;

/** O que a API devolve: os segredos substituídos por `<campo>Definido: true|false`. */
function semSegredos<T extends { config: unknown }>(provider: T): T {
  const config = { ...((provider.config ?? {}) as ConfigSso) };
  for (const campo of SEGREDOS_SSO) {
    config[`${campo}Definido`] = !!config[campo];
    delete config[campo];
  }
  return { ...provider, config };
}

function cifrarSegredosConfig(config: ConfigSso): ConfigSso {
  const c = { ...config };
  for (const campo of SEGREDOS_SSO) {
    if (typeof c[campo] === 'string' && c[campo]) c[campo] = cifrarSegredo(c[campo] as string);
    delete c[`${campo}Definido`];
  }
  return c;
}

export interface SsoProfile {
  id: string;
  email?: string;
  nome?: string;
  role?: string;
  subRole?: string;
}

@Injectable()
export class SsoService {
  private readonly logger = new Logger(SsoService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly authService: AuthService,
  ) {}

  async listarProviders() {
    return this.prisma.ssoProvider.findMany({
      where: { ativo: true },
      select: { id: true, tipo: true, nome: true },
      orderBy: { nome: 'asc' },
    });
  }

  async criarProvider(data: { tipo: string; nome: string; config: object }) {
    const criado = await this.prisma.ssoProvider.create({
      data: { ...data, config: cifrarSegredosConfig(data.config as ConfigSso) as object },
    });
    return semSegredos(criado);
  }

  /**
   * A configuração enviada substitui a anterior, com duas exceções:
   *  - um segredo omitido mantém-se (a API nunca o devolve, por isso o cliente não o tem);
   *  - com contas ligadas, os campos de confiança (CAMPOS_CONFIANCA_SSO) não mudam → 409.
   */
  async actualizarProvider(id: string, data: { nome?: string; config?: object; ativo?: boolean }) {
    let config: ConfigSso | undefined;
    if (data.config) {
      const atual = await this.prisma.ssoProvider.findUnique({ where: { id } });
      if (!atual) throw new BadRequestException('Provider SSO não encontrado');
      const anterior = (atual.config ?? {}) as ConfigSso;
      config = cifrarSegredosConfig(data.config as ConfigSso);
      for (const campo of SEGREDOS_SSO) {
        if (!config[campo] && anterior[campo]) config[campo] = anterior[campo];
      }
      const mudados = CAMPOS_CONFIANCA_SSO.filter((c) => (config as ConfigSso)[c] !== anterior[c]);
      if (mudados.length) {
        const ligadas = await this.prisma.utilizador.count({ where: { ssoProviderId: id } });
        if (ligadas > 0) {
          throw new ConflictException(
            `Há ${ligadas} conta(s) ligadas a este fornecedor: ${mudados.join(', ')} não pode(m) mudar. Para mudar de fornecedor de identidade, crie um novo.`,
          );
        }
      }
    }
    const atualizado = await this.prisma.ssoProvider.update({
      where: { id }, data: { ...data, ...(config ? { config: config as object } : {}) },
    });
    return semSegredos(atualizado);
  }

  /** Com contas ligadas não se apaga (ficavam sem forma de entrar): desativa-se (`ativo: false`). */
  async eliminarProvider(id: string) {
    const ligadas = await this.prisma.utilizador.count({ where: { ssoProviderId: id } });
    if (ligadas > 0) {
      throw new ConflictException(`Há ${ligadas} conta(s) ligadas a este fornecedor: desative-o em vez de o apagar.`);
    }
    return semSegredos(await this.prisma.ssoProvider.delete({ where: { id } }));
  }

  /** Uso interno (fluxos SAML/OIDC): a configuração com os segredos já decifrados. */
  async getProvider(id: string) {
    const provider = await this.prisma.ssoProvider.findUnique({ where: { id } });
    if (!provider) throw new BadRequestException('Provider SSO não encontrado');
    const config = { ...((provider.config ?? {}) as ConfigSso) };
    for (const campo of SEGREDOS_SSO) {
      if (typeof config[campo] === 'string') config[campo] = decifrarSegredo(config[campo] as string);
    }
    return { ...provider, config: config as typeof provider.config };
  }

  /**
   * Provisiona ou actualiza um utilizador a partir de um perfil SSO.
   *
   * SEC-05: a identidade é do PAR (fornecedor, subject). Antes procurava-se só `sso:<sub>`, pelo
   * que outro fornecedor configurado (ou um IdP de teste) com o mesmo `sub` entrava na mesma
   * conta. Contas criadas antes desta versão (`sso:<sub>`, sem fornecedor) ligam-se ao fornecedor
   * no primeiro login — e a partir daí só esse as abre.
   */
  async provisionarUtilizador(providerId: string, profile: SsoProfile): Promise<any> {
    if (!profile.id) throw new BadRequestException('O fornecedor de identidade não enviou o identificador (sub/nameID)');
    let utilizador = await this.prisma.utilizador.findUnique({
      where: { ssoProviderId_ssoSubject: { ssoProviderId: providerId, ssoSubject: profile.id } },
    });

    if (!utilizador) {
      const legado = await this.prisma.utilizador.findFirst({ where: { numeroFuncionario: `sso:${profile.id}`, ssoProviderId: null } });
      if (legado) {
        utilizador = await this.prisma.utilizador.update({ where: { id: legado.id }, data: { ssoProviderId: providerId, ssoSubject: profile.id } });
        this.logger.warn(`SSO: conta legada ${legado.id} ligada ao fornecedor ${providerId}`);
      }
    }

    if (!utilizador) {
      const nome = profile.nome ?? profile.email ?? 'Utilizador SSO';
      const role = this.deduzirRole(profile.role);
      utilizador = await this.prisma.utilizador.create({
        data: {
          numeroFuncionario: `sso:${providerId.slice(0, 8)}:${profile.id}`.slice(0, 190),
          nome,
          passwordHash: await hashPassword(crypto.randomBytes(32).toString('hex'), 12),
          role,
          subRole: profile.subRole ?? null,
          mfaAtivo: false,
          ssoProviderId: providerId,
          ssoSubject: profile.id,
        },
      });
      this.logger.log(`SSO: utilizador provisionado — id=${utilizador.id}, role=${role}`);
    } else if (profile.nome && utilizador.nome !== profile.nome) {
      await this.prisma.utilizador.update({
        where: { id: utilizador.id },
        data: { nome: profile.nome },
      });
    }

    return utilizador;
  }

  /**
   * SEC-05 — o SSO não salta o 2.º factor. Três casos:
   *  - o fornecedor afirma que houve MFA (OIDC `amr`/`acr`, SAML AuthnContext) → sessão;
   *  - a conta tem MFA ativo no CuraSphere → desafio TOTP (o mesmo do login por password);
   *  - nem uma coisa nem outra → recusado. `permitirSemMfa: "true"` no fornecedor só vale para
   *    papéis fora de ROLES_MFA_OBRIGATORIO (hoje nenhum: o MFA é obrigatório para todos — A1).
   * Com MFA no fornecedor, a sessão fica marcada (`mfaExterno`) para a renovação a aceitar.
   * Conta desativada ou bloqueada nunca recebe sessão (`emitirSessaoExterna` lê-o da BD).
   */
  async concluirLogin(utilizador: { id: string; mfaAtivo: boolean; ativo: boolean; role?: string }, mfaNoFornecedor: boolean, config: Record<string, unknown>):
    Promise<{ tipo: 'sessao'; accessToken: string; refreshToken: string } | { tipo: 'mfa'; mfaChallengeToken: string }> {
    if (!utilizador.ativo) throw new BadRequestException('Utilizador inativo');
    if (!mfaNoFornecedor && utilizador.mfaAtivo) {
      return { tipo: 'mfa', mfaChallengeToken: await this.authService.criarDesafioMfa(utilizador.id) };
    }
    const permitidoSemMfa = (config['permitirSemMfa'] === 'true' || config['permitirSemMfa'] === true)
      && !ROLES_MFA_OBRIGATORIO.includes(utilizador.role ?? '');
    if (!mfaNoFornecedor && !permitidoSemMfa) {
      throw new BadRequestException('SSO_SEM_MFA: o fornecedor de identidade não confirmou o 2.º fator e a conta não tem MFA ativo.');
    }
    const { accessToken, refreshToken } = await this.emitirTokens(utilizador, mfaNoFornecedor);
    return { tipo: 'sessao', accessToken, refreshToken };
  }

  /**
   * Emite a sessão pelo mesmo mecanismo do login por password (access token JWT +
   * refresh token opaco persistido em BD, revogável) — evita duplicar lógica de
   * emissão de tokens e contornar a infraestrutura de revogação de sessões.
   */
  emitirTokens(utilizador: { id: string }, mfaExterno = false) {
    return this.authService.emitirSessaoExterna(utilizador, { mfaExterno });
  }

  /**
   * SEGURANÇA: mesmo com a Response/Assertion SAML (@node-saml/node-saml) e o
   * id_token OIDC (JWKS + nonce) agora verificados criptograficamente em
   * sso.controller.ts, mantemos esta camada de defesa em profundidade: claims que
   * mapeariam para roles administrativas ('ti', 'direcao') continuam deliberadamente
   * rebaixadas para 'administrativo'. Um IdP mal configurado (ou um atacante com
   * acesso legítimo mas limitado ao IdP) não deve conseguir auto-provisionar uma
   * conta com privilégios de administrador só por controlar um valor de claim —
   * promoção a 'ti'/'direcao' deve continuar a ser um acto manual de um admin
   * existente após a criação da conta.
   */
  private deduzirRole(claimRole?: string): string {
    if (!claimRole) return 'administrativo';
    const mapa: Record<string, string> = {
      doctor: 'medico', physician: 'medico', medico: 'medico',
      nurse: 'enfermeiro', enfermeiro: 'enfermeiro',
      pharmacist: 'farmaceutico', farmaceutico: 'farmaceutico',
      // 'admin'/'it'/'management'/'director' NÃO mapeiam para 'ti'/'direcao' — ver nota acima.
    };
    return mapa[claimRole.toLowerCase()] ?? 'administrativo';
  }
}

/** OIDC: o IdP afirma MFA em `amr` (RFC 8176) ou num `acr` configurado como multifator. */
export function mfaNoOidc(payload: Record<string, any>, config: Record<string, unknown>): boolean {
  const amr: string[] = Array.isArray(payload['amr']) ? payload['amr'].map(String) : [];
  if (amr.some((m) => ['mfa', 'otp', 'hwk', 'swk', 'sms', 'fpt', 'face', 'iris', 'pin', 'sc'].includes(m.toLowerCase()))) return true;
  const acrMfa = typeof config['acrMfa'] === 'string' ? (config['acrMfa'] as string) : null;
  return !!acrMfa && payload['acr'] === acrMfa;
}

/** SAML: AuthnContextClassRef multifator (padrões comuns ou o configurado). */
export function mfaNoSaml(profile: Record<string, any>, config: Record<string, unknown>): boolean {
  const classe = String(profile['authnContextClassRef'] ?? '');
  const configurada = typeof config['samlMfaContext'] === 'string' ? (config['samlMfaContext'] as string) : null;
  return /MultiFactor|TimeSyncToken|Smartcard/i.test(classe) || (!!configurada && classe === configurada);
}
