/**
 * F-08 / A6: "falhou a carregar" e "nao ha dados" nao podem ser o mesmo ecra.
 *
 * Numa enfermaria e a ambiguidade que faz o dano: o MAR dizia "Sem medicacoes para este
 * turno" quando a rede falhava, e no telemovel dizia "Todas as medicacoes administradas",
 * com um visto verde. Este teste enumera os ecras que carregam dados e falha quando um
 * ecra NOVO mostra um estado vazio sem tratar o erro da carga, ou engole a falha num catch
 * vazio.
 *
 * A lista de ecras-erro-vs-vazio.json e divida declarada, nao permissao: so pode encolher. Corrigir um ecra
 * obriga a remove-lo da lista, senao este teste falha a exigir a remocao.
 *
 * Para regenerar a lista depois de corrigir ecras:
 *   ATUALIZAR_BASELINE=1 pnpm nx run @org/mobile:test --skip-nx-cache
 */
import { readdirSync, readFileSync, statSync, writeFileSync } from 'fs';
import { join, relative } from 'path';

const RAIZ = join(__dirname, '..', 'screens');
const FICHEIRO_BASE = join(__dirname, 'ecras-erro-vs-vazio.json');

function ecras(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name);
    if (e.isDirectory()) return e.name === 'node_modules' ? [] : ecras(p);
    return e.name.endsWith('Screen.tsx') ? [p] : [];
  });
}

const semComentarios = (s: string) => s.replace(/(^|[^:])\/\/.*$/gm, '$1');

const CARREGA = /useQuery\s*[<(]|api\.get\(|quiosqueFetch\(|fetch\(/;
const ESTADO_VAZIO = />\s*(?:Sem|Nenhum|Nenhuma|Nao ha|Nao existem|Lista vazia)/;
const TRATA_ERRO = [
  /isError/,
  /const\s*\{[^}]*\berror\b[^}]*\}\s*=\s*useQuery/,
  /erroCarga|setErroCarga/,
  /ErroCarregamento/,
];
// catch vazio (ou so com comentario) logo a seguir a uma carga
const CATCH_VAZIO =
  /(api\.get|fetch)\([\s\S]{0,400}?(catch\s*(\([^)]*\))?\s*\{\s*(\/\*[^*]*\*\/)?\s*\}|\.catch\(\s*\(\s*\)\s*=>\s*(\{\s*(\/\*[^*]*\*\/)?\s*\}|null|undefined|\[\])\s*\))/;

function porCorrigir(): string[] {
  const fora: string[] = [];
  for (const f of ecras(RAIZ)) {
    const bruto = readFileSync(f, 'utf8');
    const src = semComentarios(bruto);
    if (!CARREGA.test(src)) continue;
    if (TRATA_ERRO.some((r) => r.test(src))) continue;
    if (ESTADO_VAZIO.test(src) || CATCH_VAZIO.test(bruto)) {
      fora.push(relative(RAIZ, f).replace(/\\/g, '/'));
    }
  }
  return fora.sort();
}

describe('estrutura mobile - erro de carga vs lista vazia', () => {
  const actuais = porCorrigir();

  if (process.env['ATUALIZAR_BASELINE'] === '1') {
    writeFileSync(FICHEIRO_BASE, JSON.stringify(actuais, null, 2) + '\n');
  }

  const base: string[] = JSON.parse(readFileSync(FICHEIRO_BASE, 'utf8'));

  it('as expressoes apanham de facto o que dizem apanhar', () => {
    // Uma regra estrutural que nunca dispara e indistinguivel de uma regra partida.
    expect(CARREGA.test('const r = await api.get("/x");')).toBe(true);
    expect(ESTADO_VAZIO.test('<Text>Sem tarefas</Text>')).toBe(true);
    expect(TRATA_ERRO.some((r) => r.test('const [erroCarga, setErroCarga] = useState(false);'))).toBe(true);
    expect(CATCH_VAZIO.test('await api.get("/x"); } catch { /* ignorar */ }')).toBe(true);
  });

  it('nenhum ecra NOVO confunde falha de carga com lista vazia', () => {
    const novos = actuais.filter((f) => !base.includes(f));

    expect(novos).toEqual([]);
  });

  it('a lista so encolhe - remover daqui quem ja distingue os dois casos', () => {
    const jaCorrigidos = base.filter((f) => !actuais.includes(f));

    expect(jaCorrigidos).toEqual([]);
  });
});

// PERF-17: as listas que crescem com o hospital (doentes, episódios, utilizadores, notificações,
// MAR, a equipa nos seletores de turno) são virtualizadas. Uma ScrollView com .map() monta todas
// as linhas de uma vez e engasga em telemóveis modestos.
describe('PERF-17 — listas longas virtualizadas', () => {
  it.each([
    'DoentesScreen.tsx', 'MARScreen.tsx', 'NotificacoesScreen.tsx', 'UrgenciaScreen.tsx',
    'TurnoScreen.tsx', 'UtilizadoresScreen.tsx', 'HorariosScreen.tsx',
  ])('%s usa FlatList/SectionList', (f) => {
    const src = readFileSync(join(__dirname, '..', 'screens', f), 'utf8');
    expect(src).toMatch(/<(FlatList|SectionList)\b/);
  });

  it('a lista principal destes ecrãs não é uma ScrollView com refresh', () => {
    const comScrollRefresh = ['UrgenciaScreen.tsx', 'TurnoScreen.tsx', 'UtilizadoresScreen.tsx'].filter((f) => {
      const src = readFileSync(join(__dirname, '..', 'screens', f), 'utf8');
      return /<ScrollView[^>]*refreshControl/.test(src);
    });
    expect(comScrollRefresh).toEqual([]);
  });
});

// FE-04 (revisão da equipa, 14/12): o MAR fazia `api.post` directo para administrar — sem
// Idempotency-Key nem fila, a administração perdia-se com a API em baixo, ou repetir gravava-a
// duas vezes. Nenhum ecrã regista uma administração fora de `enviarOuEnfileirar`.
describe('FE-04 — administrar passa pela fila com idempotência', () => {
  it('nenhum ecrã faz api.post directo para /administrar', () => {
    const directos = ecras(RAIZ).filter((f) => /api\.post\(\s*`\/medicacao\/[^`]*\/administrar`/.test(semComentarios(readFileSync(f, 'utf8'))));
    expect(directos.map((f) => relative(RAIZ, f))).toEqual([]);
  });
});
