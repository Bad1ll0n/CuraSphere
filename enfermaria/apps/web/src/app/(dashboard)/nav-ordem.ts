/**
 * Como a barra lateral arruma o menu de cada papel (e sub-papel): um Início, até seis entradas do
 * dia a dia, "Eu" (horários, férias, comunicação) e o resto em "Mais ferramentas", fechado.
 *
 * Só arruma: o que cada um pode abrir continua a ser decidido por `filtrarMenus`/`rotaPermitida`
 * (nav-data + permissoes). Uma entrada que sai da vista NÃO sai de `navItems` — se saísse, a rota
 * deixava de ter quem a governe e ficava aberta a todos.
 *
 * Antes: 4 grupos com até 7 entradas cada e um "Mais" por grupo; a ordem era só por papel (a chefe
 * de enfermagem via o mesmo que a generalista e as Atribuições ficavam no fim).
 */

interface MenuDoPapel {
  /** O dashboard do papel. */
  inicio: string;
  /** Por ordem; no máximo 6. O que o utilizador não pode ver é ignorado. */
  dia: string[];
}

const CLINICO = '/dashboard';
const POR_PAPEL: Record<string, MenuDoPapel> = {
  direcao: { inicio: '/dashboard-executivo', dia: ['/pendentes', '/relatorios-financeiros', '/rh', '/risco-clinico', '/dashboard-qualidade', '/eventos-adversos'] },
  administrativo: { inicio: CLINICO, dia: ['/pendentes', '/recepcao', '/doentes-admin', '/registos-administrativos', '/pedidos-internos'] },
  operacional: { inicio: '/operacional', dia: ['/pendentes', '/tarefas', '/pedidos-internos', '/equipamentos', '/dietas'] },
  ti: { inicio: '/dashboard-ti', dia: ['/pendentes', '/incidentes-ti', '/pedidos-ti', '/utilizadores', '/configuracoes', '/auditoria'] },
  qualidade: { inicio: '/dashboard-qualidade', dia: ['/pendentes', '/iacs', '/eventos-adversos', '/conformidade', '/auditoria', '/dashboard-qualidade/ia-insights'] },
  medico: { inicio: CLINICO, dia: ['/meu-turno', '/pendentes', '/doentes', '/worklist', '/interconsultas', '/passagem-turno'] },
  enfermeiro: { inicio: CLINICO, dia: ['/meu-turno', '/pendentes', '/mar', '/doentes', '/tarefas', '/passagem-turno'] },
  auxiliar: { inicio: CLINICO, dia: ['/meu-turno', '/pendentes', '/tarefas', '/camas', '/doentes', '/dietas'] },
  // UX-08: validar prescrições é o trabalho principal do farmacêutico — primeiro do dia a dia.
  farmaceutico: { inicio: CLINICO, dia: ['/validar-prescricoes', '/pendentes', '/farmacia', '/farmacia-clinica', '/catalogo', '/doentes'] },
  tecnico_saude: { inicio: CLINICO, dia: ['/pendentes', '/worklist', '/doentes', '/tarefas'] },
};

const REABILITACAO = { inicio: CLINICO, dia: ['/pendentes', '/worklist', '/fisioterapia', '/doentes', '/tarefas'] };
const POR_SUB_PAPEL: Record<string, MenuDoPapel> = {
  medico_gestor: { inicio: CLINICO, dia: ['/pendentes', '/doentes', '/worklist', '/risco-clinico', '/dashboard-qualidade', '/camas'] },
  supervisor_enfermagem: { inicio: CLINICO, dia: ['/pendentes', '/atribuicoes', '/camas', '/doentes', '/risco-clinico', '/dashboard-qualidade'] },
  chefe_enfermeiros: { inicio: CLINICO, dia: ['/meu-turno', '/pendentes', '/atribuicoes', '/doentes', '/mar', '/passagem-turno'] },
  reabilitacao_fisica: REABILITACAO,
  reabilitacao_fala: REABILITACAO,
  tae: { inicio: CLINICO, dia: ['/pendentes', '/tarefas', '/doentes', '/pedidos-internos'] },
};

/** Os grupos "Pessoal" e "Comunicação" de nav-data, menos o que é trabalho do turno. */
const GRUPOS_EU = ['C', 'D'];
const FORA_DE_EU = ['/turno/medicacoes'];

export const MAX_DIA_A_DIA = 6;

export interface MenuArrumado<T> { inicio: T | null; dia: T[]; mais: T[]; eu: T[] }

/** `itens` são os que o utilizador já pode ver (`filtrarMenus`); nada é acrescentado nem perdido. */
export function arrumarMenu<T extends { href: string; grupo: string; label: string }>(
  itens: T[], u: { role: string; subRole?: string | null },
): MenuArrumado<T> {
  const cfg = (u.subRole && POR_SUB_PAPEL[u.subRole]) || POR_PAPEL[u.role];
  const porHref = new Map(itens.map((i) => [i.href, i]));
  const inicio = (cfg && porHref.get(cfg.inicio)) ?? itens.find((i) => i.grupo === 'A') ?? null;
  const usados = new Set(inicio ? [inicio.href] : []);
  const eu = itens.filter((i) => GRUPOS_EU.includes(i.grupo) && !FORA_DE_EU.includes(i.href));
  eu.forEach((i) => usados.add(i.href));
  const dia: T[] = [];
  for (const href of cfg?.dia ?? []) {
    const i = porHref.get(href);
    if (i && !usados.has(href) && dia.length < MAX_DIA_A_DIA) { dia.push(i); usados.add(href); }
  }
  const mais = itens.filter((i) => !usados.has(i.href)).sort((a, b) => a.label.localeCompare(b.label, 'pt'));
  return { inicio, dia, mais, eu };
}
