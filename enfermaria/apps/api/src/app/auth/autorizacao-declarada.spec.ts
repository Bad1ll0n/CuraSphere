import { readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { GUARDS_METADATA, METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { RolesGuard } from './roles.guard';
import { QUALQUER_PROFISSIONAL_KEY, ROLES_KEY, SUB_ROLES_KEY } from './roles.decorator';

/**
 * SEC-01 (revisão da equipa, 14/12) — teste estrutural: TODA a rota atrás do `RolesGuard` declara
 * quem a pode usar (`@Roles`, `@SubRoles` ou `@QualquerProfissional`). O guard já recusa por omissão;
 * isto apanha o esquecimento na CI, em vez de um 403 em produção — e obriga a pensar no papel de
 * cada rota nova. As 142 rotas sem `@Roles` foram a causa do QA-01/QA-07/QA-10.
 */
const RAIZ = join(__dirname, '..');

function controladores(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) return controladores(p);
    return n.endsWith('.controller.ts') ? [p] : [];
  });
}

const temRolesGuard = (alvo: object) => ((Reflect.getMetadata(GUARDS_METADATA, alvo) ?? []) as unknown[]).includes(RolesGuard);
const declara = (alvo: object) =>
  [ROLES_KEY, SUB_ROLES_KEY, QUALQUER_PROFISSIONAL_KEY].some((k) => Reflect.getMetadata(k, alvo) !== undefined);

describe('autorização declarada em todas as rotas (SEC-01)', () => {
  const ficheiros = controladores(RAIZ);

  it('encontra os controladores', () => {
    expect(ficheiros.length).toBeGreaterThan(50);
  });

  it('nenhuma rota atrás do RolesGuard fica sem @Roles / @SubRoles / @QualquerProfissional', () => {
    const semDeclaracao: string[] = [];
    let rotasVerificadas = 0;
    for (const f of ficheiros) {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const modulo = require(f) as Record<string, unknown>;
      for (const classe of Object.values(modulo)) {
        if (typeof classe !== 'function' || Reflect.getMetadata(PATH_METADATA, classe) === undefined) continue;
        const proto = (classe as { prototype: Record<string, unknown> }).prototype;
        for (const nome of Object.getOwnPropertyNames(proto)) {
          // Pelo descritor: um getter (p. ex. `doenteService` via moduleRef) não pode ser avaliado aqui.
          const metodo = Object.getOwnPropertyDescriptor(proto, nome)?.value;
          if (nome === 'constructor' || typeof metodo !== 'function') continue;
          if (Reflect.getMetadata(METHOD_METADATA, metodo) === undefined) continue; // não é rota
          if (!temRolesGuard(classe) && !temRolesGuard(metodo)) continue;
          rotasVerificadas += 1;
          if (!declara(metodo) && !declara(classe)) semDeclaracao.push(`${relative(RAIZ, f)} → ${nome}`);
        }
      }
    }
    expect(rotasVerificadas).toBeGreaterThan(300);
    expect(semDeclaracao).toEqual([]);
  });
});
