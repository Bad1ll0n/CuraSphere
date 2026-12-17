import { Injectable, CanActivate, ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { QUALQUER_PROFISSIONAL_KEY, ROLES_KEY, SUB_ROLES_KEY } from './roles.decorator';

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const requiredRoles = this.reflector.getAllAndOverride<string[]>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    const requiredSubRoles = this.reflector.getAllAndOverride<string[]>(SUB_ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    const qualquerProfissional = this.reflector.getAllAndOverride<boolean>(QUALQUER_PROFISSIONAL_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    // SEC-01 (revisão da equipa, 14/12): FALHA FECHADO. Antes, uma rota sem `@Roles` deixava
    // passar qualquer sessão — foi assim que o TI e o operacional liam diagnósticos, culturas MRSA
    // e a agenda do bloco, e acusavam sépsis. Agora cada rota declara quem a usa: `@Roles(...)`,
    // `@SubRoles(...)` ou `@QualquerProfissional()`. Esquecer a declaração dá 403, não acesso.
    if (!requiredRoles && !requiredSubRoles && !qualquerProfissional) return false;

    const { user } = context.switchToHttp().getRequest();

    // SEC-01/SEC-03 (defesa em profundidade): um endpoint que exige papel só pode ser
    // servido a uma sessão de pessoal completa. O `JwtAuthGuard` já rejeita tokens de
    // outro domínio (portal, desafio de MFA, password expirada), mas se algum controlador
    // vier a usar o `RolesGuard` atrás de outro guard, isto impede que um token sem
    // `role` (todos os intermédios) passe por `requiredRoles.includes(undefined)`.
    if (!user || (user.tipoToken && user.tipoToken !== 'pessoal') || !user.role) return false;
    if (!requiredRoles && !requiredSubRoles) return true; // @QualquerProfissional(): sessão de pessoal chega

    // @Roles() corresponde ao papel base OU ao sub-papel do utilizador. Isto reflecte a
    // intenção com que os decorators foram escritos: listar 'chefe_enfermeiros' (que é um
    // sub-papel de 'enfermeiro') pretendia dar acesso à chefia de enfermagem. Como o guard
    // antes só comparava com user.role, esses utilizadores ficavam silenciosamente bloqueados
    // de ~28 endpoints (sépsis, transferências, documentos de saúde, etc.). Verificado que as
    // únicas strings de sub-papel usadas em @Roles() em toda a API são de liderança, pelo que
    // esta alteração não concede acesso indevido a nenhum outro sub-papel.
    // NOTA: @SubRoles() continua a ser um filtro AND estrito sobre user.subRole (mais restritivo).
    // Sempre booleano (antes devolvia `null` sem sub-papel — recusava, mas por acaso).
    const roleOk    = !requiredRoles    || requiredRoles.includes(user.role) || (!!user.subRole && requiredRoles.includes(user.subRole));
    const subRoleOk = !requiredSubRoles || (!!user.subRole && requiredSubRoles.includes(user.subRole));

    return roleOk && subRoleOk;
  }
}
