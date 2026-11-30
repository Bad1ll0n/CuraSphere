import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

// O tema escuro é feito por regras `html.dark .classe` no global.css. Uma classe de cor usada nos
// ecrãs e esquecida aqui fica ilegível: o text-amber-900 (alergias, isolamento, NEWS2) aparecia
// castanho sobre castanho.
const SRC = join(__dirname, '..');
const CORES = 'red|blue|amber|green|emerald|orange|indigo|violet|yellow|teal|purple|sky|pink|rose|cyan|lime|fuchsia';
// Fundos neutros translúcidos, a partir de 30%: o bg-white/70 ficava claro com o texto já clareado.
// Abaixo disso (bg-white/5, bg-white/20) são véus sobre superfícies escuras ou de cor.
const NEUTRO = 'bg-(?:white|(?:slate|gray)-(?:50|100|200))/(?:[3-9]\\d)';
// Sem prefixo (`hover:`, `md:`…): só as classes que valem sempre.
const CLASSE = new RegExp(`(?<![\\w:/-])(?:text-(?:${CORES})-(?:600|700|800|900|950)|bg-(?:${CORES})-(?:50|100|200)(?:/\\d+)?|${NEUTRO})(?![\\w/-])`, 'g');

function ficheiros(pasta: string): string[] {
  return readdirSync(pasta, { withFileTypes: true }).flatMap((f) => {
    const caminho = join(pasta, f.name);
    if (f.isDirectory()) return ficheiros(caminho);
    return /\.tsx?$/.test(f.name) && !/\.(spec|stories)\./.test(f.name) ? [caminho] : [];
  });
}

// Contraste pela fórmula da WCAG 2.1 (luminância relativa).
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

describe('tema escuro — classes de cor', () => {
  const css = readFileSync(join(SRC, 'app/global.css'), 'utf8');
  const regras = new Map<string, string>();
  for (const [, seletores, corpo] of css.matchAll(/^(html\.dark [^{}]+)\{([^}]*)\}/gm)) {
    for (const s of seletores.split(',')) {
      const m = s.trim().match(/^html\.dark \.([\w\\/-]+)$/);
      if (m) regras.set(m[1].replaceAll('\\', ''), corpo);
    }
  }
  const usadas = [...new Set(ficheiros(SRC).flatMap((f) => readFileSync(f, 'utf8').match(CLASSE) ?? []))].sort();

  it('cada texto e fundo de cor usado tem a sua versão escura', () => {
    expect(usadas).toEqual(expect.arrayContaining(['text-amber-900', 'bg-white/70']));
    expect(usadas.filter((c) => !regras.has(c))).toEqual([]);
  });

  it('o texto lê-se sobre os fundos da mesma cor (AA, 4,5:1), num cartão do tema escuro', () => {
    const cartao = hex('#1e293b');
    const maus: string[] = [];
    for (const [texto, corpoTexto] of regras) {
      const cor = texto.match(new RegExp(`^text-(${CORES})-`))?.[1];
      const corTexto = corpoTexto.match(/#[0-9a-f]{6}/i)?.[0];
      if (!cor || !corTexto) continue;
      for (const [fundo, corpoFundo] of regras) {
        const m = corpoFundo.match(/rgba\((\d+),(\d+),(\d+),([\d.]+)\)/);
        if (!fundo.startsWith(`bg-${cor}-`) || !m) continue;
        const alfa = Number(m[4]);
        const composto = cartao.map((v, i) => v * (1 - alfa) + Number(m[i + 1]) * alfa) as Rgb;
        const r = contraste(hex(corTexto), composto);
        if (r < 4.5) maus.push(`${texto} sobre ${fundo}: ${r.toFixed(2)}`);
      }
    }
    expect(maus).toEqual([]);
  });
});
