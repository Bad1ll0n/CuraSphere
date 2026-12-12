import { destinoInicial } from '../src/app/(dashboard)/nav-data';

// Ao entrar, todos começam pelo dashboard (o /dashboard leva cada papel ao seu).
describe('destinoInicial() — onde se começa depois do login', () => {
  it.each([
    ['enfermeiro', 'generalista'], ['auxiliar', 'apoio_geral'], ['enfermeiro', 'chefe_enfermeiros'],
    ['medico', 'clinico_geral'], ['ti', 'it_admin'], ['direcao', 'ceo_hospitalar'], ['tecnico_saude', 'tae'],
  ])('%s/%s → /dashboard', (role, subRole) => {
    expect(destinoInicial({ role, subRole, servico: 'internamento' } as never)).toBe('/dashboard');
  });
});
