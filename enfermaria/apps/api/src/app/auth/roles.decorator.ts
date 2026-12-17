import { SetMetadata } from '@nestjs/common';

export const ROLES_KEY = 'roles';
export const Roles = (...roles: string[]) => SetMetadata(ROLES_KEY, roles);

export const SUB_ROLES_KEY = 'subRoles';
export const SubRoles = (...subRoles: string[]) => SetMetadata(SUB_ROLES_KEY, subRoles);

/**
 * SEC-01 (revisão da equipa, 14/12) — o `RolesGuard` recusa por omissão: uma rota atrás dele tem
 * de dizer quem a pode usar. `@QualquerProfissional()` é a declaração explícita de "qualquer sessão
 * de pessoal" — autosserviço (férias, o meu horário, pedidos à TI) ou rotas por doente, onde o
 * âmbito é o do `AcessoDoenteInterceptor` (atribuição, serviço, break-glass). Não serve para
 * listagens com dados de vários doentes: essas levam `@Roles(...)`.
 */
export const QUALQUER_PROFISSIONAL_KEY = 'qualquerProfissional';
export const QualquerProfissional = () => SetMetadata(QUALQUER_PROFISSIONAL_KEY, true);
