import { PATH_METADATA, METHOD_METADATA } from '@nestjs/common/constants';
import { RequestMethod } from '@nestjs/common';
import { ROLES_KEY } from './roles.decorator';
import { AiClinicoController } from '../ai-clinico/ai-clinico.controller';
import { AlertasController } from '../alertas/alertas.controller';
import { DoenteController } from '../doentes/doentes.controller';
import { EventosAdversosController } from '../eventos-adversos/eventos-adversos.controller';
import { GuidelinesController } from '../guidelines/guidelines.controller';
import { PlaneamentoAltaController } from '../planeamento-alta/planeamento-alta.controller';
import { UtilizadoresController } from '../utilizadores/utilizadores.controller';

/** Os papéis do GET `caminho` do controlador (o @Roles do método). */
function papeisDoGet(ctrl: abstract new (...a: never[]) => unknown, caminho: string): string[] {
  // Pelos descritores: um getter (ex.: o `doenteService` dos alertas) não pode ser chamado aqui.
  for (const [nome, d] of Object.entries(Object.getOwnPropertyDescriptors(ctrl.prototype))) {
    const fn = d.value;
    if (typeof fn !== 'function' || nome === 'constructor') continue;
    if (Reflect.getMetadata(METHOD_METADATA, fn) === RequestMethod.GET && Reflect.getMetadata(PATH_METADATA, fn) === caminho) {
      return Reflect.getMetadata(ROLES_KEY, fn) ?? [];
    }
  }
  throw new Error(`GET ${caminho} não existe em ${ctrl.name}`);
}

// A validação ao vivo (as 17 contas por todas as páginas do menu) encontrou páginas que o menu
// mostra e cuja leitura a API recusava (403). Estas são as que passaram a ser dadas pela API.
describe('Acessos que o menu mostra e a API dá', () => {
  it.each([
    [PlaneamentoAltaController, 'altas-proteladas'],
    [DoenteController, 'risco-clinico'],
    [AlertasController, '/'],
    [GuidelinesController, '/'],
    [AiClinicoController, 'insights'],
    [UtilizadoresController, '/'],
  ])('supervisora de enfermagem: %p GET %s (como a chefe)', (ctrl, caminho) => {
    const papeis = papeisDoGet(ctrl, caminho);
    expect(papeis).toContain('chefe_enfermeiros');
    expect(papeis).toContain('supervisor_enfermagem');
  });

  it('indicadores de eventos adversos (só contagens): médicos e enfermeiros (Dashboard Qualidade)', () => {
    expect(papeisDoGet(EventosAdversosController, 'indicadores')).toEqual(expect.arrayContaining(['medico', 'enfermeiro']));
  });

  it('a lista de eventos adversos (com nomes) continua fechada a médicos e enfermeiros', () => {
    const lista = papeisDoGet(EventosAdversosController, '/');
    expect(lista).not.toContain('enfermeiro');
    expect(lista).not.toContain('medico');
  });

  it('doentes em isolamento: o auxiliar vê (precauções); a ficha do doente continua sem ele', () => {
    expect(papeisDoGet(DoenteController, 'iacs/isolados')).toContain('auxiliar');
    expect(papeisDoGet(DoenteController, ':id')).not.toContain('auxiliar');
  });
});
