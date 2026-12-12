import { filtrarMenus } from '../src/app/(dashboard)/nav-data';
import { arrumarMenu, MAX_DIA_A_DIA } from '../src/app/(dashboard)/nav-ordem';

// As contas de teste (seed-test-users): um perfil por papel e as chefias.
const PERFIS: [string, string][] = [
  ['direcao', 'ceo_hospitalar'], ['administrativo', 'front_desk'], ['operacional', 'facilities'], ['ti', 'it_admin'],
  ['qualidade', 'quality_manager'], ['medico', 'clinico_geral'], ['medico', 'medico_gestor'], ['enfermeiro', 'generalista'],
  ['enfermeiro', 'supervisor_enfermagem'], ['enfermeiro', 'chefe_enfermeiros'], ['auxiliar', 'apoio_geral'],
  ['farmaceutico', 'farmaceutico_hospitalar'], ['tecnico_saude', 'reabilitacao_fisica'], ['tecnico_saude', 'tae'], ['tecnico_saude', 'tec_rad'],
];
const menu = (role: string, subRole: string) => arrumarMenu(filtrarMenus({ role, subRole, servico: 'internamento' }), { role, subRole });
const hrefs = (l: { href: string }[]) => l.map((i) => i.href);

describe('arrumarMenu() — o menu de cada papel', () => {
  it.each(PERFIS)('%s/%s: só arruma — nada se perde nem aparece, e o dia a dia tem no máximo 6', (role, subRole) => {
    const visiveis = hrefs(filtrarMenus({ role, subRole, servico: 'internamento' })).sort();
    const m = menu(role, subRole);
    const arrumados = [...(m.inicio ? [m.inicio] : []), ...m.dia, ...m.mais, ...m.eu].map((i) => i.href).sort();
    expect(arrumados).toEqual(visiveis);
    expect(m.inicio).not.toBeNull();
    expect(m.dia.length).toBeLessThanOrEqual(MAX_DIA_A_DIA);
  });

  it('cada papel começa no seu dashboard', () => {
    expect(menu('direcao', 'ceo_hospitalar').inicio?.href).toBe('/dashboard-executivo');
    expect(menu('ti', 'it_admin').inicio?.href).toBe('/dashboard-ti');
    expect(menu('qualidade', 'quality_manager').inicio?.href).toBe('/dashboard-qualidade');
    expect(menu('operacional', 'facilities').inicio?.href).toBe('/operacional');
    expect(menu('enfermeiro', 'generalista').inicio?.href).toBe('/dashboard');
  });

  it('o dia a dia depende do sub-papel', () => {
    expect(hrefs(menu('enfermeiro', 'generalista').dia)).toEqual(expect.arrayContaining(['/meu-turno', '/mar', '/doentes', '/tarefas', '/passagem-turno']));
    expect(hrefs(menu('enfermeiro', 'chefe_enfermeiros').dia)).toContain('/atribuicoes');
    expect(hrefs(menu('enfermeiro', 'supervisor_enfermagem').dia)).toEqual(expect.arrayContaining(['/atribuicoes', '/camas', '/risco-clinico']));
    expect(hrefs(menu('tecnico_saude', 'reabilitacao_fisica').dia)).toContain('/fisioterapia');
    expect(hrefs(menu('tecnico_saude', 'tae').dia)).not.toContain('/fisioterapia');
  });

  it('"Eu" junta horários, trocas, férias e comunicação; a timeline da medicação vai para "Mais"', () => {
    const m = menu('enfermeiro', 'generalista');
    expect(hrefs(m.eu).sort()).toEqual(['/comunicacao', '/ferias', '/horarios', '/trocas']);
    expect(hrefs(m.mais)).toContain('/turno/medicacoes');
    expect(hrefs(m.mais)).not.toContain('/dashboard-qualidade');
  });

  it('papel sem configuração: Início = 1.º dashboard visível, o resto em "Mais"', () => {
    const itens = [{ href: '/x', grupo: 'B', label: 'X' }, { href: '/d', grupo: 'A', label: 'D' }, { href: '/f', grupo: 'C', label: 'F' }];
    expect(arrumarMenu(itens, { role: 'desconhecido' })).toEqual({ inicio: itens[1], dia: [], mais: [itens[0]], eu: [itens[2]] });
  });
});
