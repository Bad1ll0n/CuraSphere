import { GUARDS_METADATA } from '@nestjs/common/constants';
import { ROLES_KEY } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { REGRAS_ROTA } from '@org/shared';
import { AtribuicoesController } from './atribuicoes.controller';
import { ConsultasController } from '../consultas/consultas.controller';

const papeis = (alvo: object, metodo?: string): string[] | undefined =>
  Reflect.getMetadata(ROLES_KEY, metodo ? (alvo as any).prototype[metodo] : alvo);

describe('A4 — listagens com dados de doentes exigem papel', () => {
  it('atribuições: RolesGuard activo e só médico e enfermagem, como o menu', () => {
    expect(Reflect.getMetadata(GUARDS_METADATA, AtribuicoesController)).toContain(RolesGuard);
    expect(papeis(AtribuicoesController)?.sort()).toEqual(['auxiliar', 'enfermeiro', 'medico']);
    expect([...(REGRAS_ROTA['/atribuicoes'].roles ?? [])].sort()).toEqual(['auxiliar', 'enfermeiro', 'medico']);
  });

  it('consultas: a agenda de um médico só para médico e administrativo (a lista: consultas.controller.spec)', () => {
    // A lista decide no próprio método: com doente, o acesso ao doente; sem, médico/administrativo.
    expect(papeis(ConsultasController, 'listar')).toBeUndefined(); // @QualquerProfissional (SEC-01)
    expect(papeis(ConsultasController, 'agendaMedico')).toEqual(['medico', 'administrativo']);
    expect(papeis(ConsultasController, 'listarAtos')).toEqual(expect.arrayContaining(['medico', 'administrativo']));
    expect(papeis(ConsultasController, 'listarAtos')).not.toContain('ti');
  });
});
