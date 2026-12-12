import 'reflect-metadata';
import { ROLES_KEY } from '../auth/roles.decorator';
import { DashboardController } from './dashboard.controller';

describe('DashboardController — dashboard de qualidade', () => {
  it('só qualidade, direção e chefias (não todos os médicos e enfermeiros)', () => {
    const roles: string[] = Reflect.getMetadata(ROLES_KEY, DashboardController.prototype.dashboardQualidade);
    expect(roles).toEqual(expect.arrayContaining(['qualidade', 'direcao', 'supervisor_enfermagem', 'chefe_enfermeiros', 'diretor_medico']));
    expect(roles).not.toContain('medico');
    expect(roles).not.toContain('enfermeiro');
  });
});
