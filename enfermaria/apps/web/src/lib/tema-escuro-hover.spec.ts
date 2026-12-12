import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

// No tema escuro, cada cor clara de fundo e cada cor escura de texto tem uma regra `html.dark` no
// global.css. As de `hover:` não tinham: ao passar o rato, a linha ficava com um fundo claro (o dia
// do calendário dos Horários) ou o texto escurecia sobre o fundo escuro.
const SRC = join(__dirname, '..');
const CORES = 'red|blue|amber|green|emerald|orange|indigo|violet|yellow|teal|purple|sky|pink|rose|cyan|lime|fuchsia';
// Fundos claros (os neutros translúcidos a partir de 30%) e textos escuros. `group-hover:` e
// `md:hover:` ficam de fora.
const CLASSE = new RegExp(
  `(?<![\\w:/-])hover:(?:bg-(?:(?:${CORES})-(?:50|100|200)(?:/\\d+)?|white(?:/[3-9]\\d)?|(?:slate|gray)-(?:50|100|200|300)(?:/[3-9]\\d)?)` +
  `|text-(?:${CORES}|slate|gray)-(?:600|700|800|900|950))(?![\\w/-])`, 'g');

function ficheiros(pasta: string): string[] {
  return readdirSync(pasta, { withFileTypes: true }).flatMap((f) => {
    const caminho = join(pasta, f.name);
    if (f.isDirectory()) return ficheiros(caminho);
    return /\.tsx?$/.test(f.name) && !/\.(spec|stories)\./.test(f.name) ? [caminho] : [];
  });
}

type Rgb = [number, number, number];
const hex = (h: string): Rgb => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as Rgb;
const luminancia = (c: Rgb) => {
  const [r, g, b] = c.map((v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contraste = (a: Rgb, b: Rgb) => {
  const [x, y] = [luminancia(a), luminancia(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
};

describe('tema escuro — cores sob o rato', () => {
  const css = readFileSync(join(SRC, 'app/global.css'), 'utf8');
  const regras = new Map<string, string>();
  for (const [, seletores, corpo] of css.matchAll(/^(html\.dark [^{}]+)\{([^}]*)\}/gm)) {
    for (const s of seletores.split(',')) {
      const m = s.trim().match(/^html\.dark \.(hover\\:[\w\\/-]+):hover$/);
      if (m) regras.set(m[1].replaceAll('\\', ''), corpo);
    }
  }
  const usadas = [...new Set(ficheiros(SRC).flatMap((f) => readFileSync(f, 'utf8').match(CLASSE) ?? []))].sort();

  it('cada fundo claro e texto escuro de hover: tem a sua versão escura', () => {
    expect(usadas).toEqual(expect.arrayContaining(['hover:bg-red-50', 'hover:bg-blue-50/30', 'hover:text-blue-800']));
    expect(usadas.filter((c) => !regras.has(c))).toEqual([]);
  });

  it('o texto sob o rato lê-se num cartão do tema escuro (AA, 4,5:1)', () => {
    const maus = [...regras].flatMap(([classe, corpo]) => {
      const cor = classe.startsWith('hover:text-') ? corpo.match(/#[0-9a-f]{6}/i)?.[0] : undefined;
      const r = cor ? contraste(hex(cor), hex('#1e293b')) : 99;
      return r < 4.5 ? [`${classe}: ${r.toFixed(2)}`] : [];
    });
    expect(maus).toEqual([]);
  });

  it('nenhum fundo sob o rato volta a ser claro', () => {
    const claros = [...regras].filter(([classe, corpo]) => {
      if (!classe.startsWith('hover:bg-')) return false;
      // A cor sobre um cartão do tema escuro (#1e293b), já com a transparência.
      const h = corpo.match(/#[0-9a-f]{6}/i)?.[0];
      const m = corpo.match(/rgba?\((\d+)[ ,]+(\d+)[ ,]+(\d+)(?:\s*[,/]\s*([\d.]+))?\)/);
      if (!h && !m) return true;
      const alfa = h ? 1 : Number(m?.[4] ?? 1);
      const cor = h ? hex(h) : (m!.slice(1, 4).map(Number) as Rgb);
      return luminancia(hex('#1e293b').map((v, i) => v * (1 - alfa) + cor[i] * alfa) as Rgb) > 0.1;
    });
    expect(claros.map(([c]) => c)).toEqual([]);
  });
});
