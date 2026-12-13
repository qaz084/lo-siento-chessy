#!/usr/bin/env node
// ─── Contraste de los tokens de index.css ────────────────────────────────────
// Lee los tokens de color de :root y de cada modo ([data-cvd], [data-contrast])
// y verifica que todo color de texto llegue a 4,5:1 sobre cada fondo, o a 7:1
// en alto contraste (WCAG AA y AAA). Usa la misma función de contraste que la
// app y los tests (src/contrast.ts).
//
//   npm run check:a11y
//
// Sale con código 1 si algo no llega.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { contrastRatio } from '../src/contrast.ts';

const CSS = fileURLToPath(new URL('../src/index.css', import.meta.url));

/** Bloques "selector { a: b; … }" sin anidar (los de @media también se leen). */
function parseBlocks(css) {
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const blocks = [];
  for (const m of clean.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const selector = m[1].trim().replace(/\s+/g, ' ');
    const decls = {};
    for (const d of m[2].split(';')) {
      const i = d.indexOf(':');
      if (i < 0) continue;
      const name = d.slice(0, i).trim();
      if (name.startsWith('--')) decls[name] = d.slice(i + 1).trim();
    }
    blocks.push({ selector, decls });
  }
  return blocks;
}

const blocks = parseBlocks(readFileSync(CSS, 'utf8'));
const declsOf = sel => Object.assign({}, ...blocks.filter(b => b.selector === sel).map(b => b.decls));

const CVD = ['none', 'protan-deutan', 'tritan'];
const MODES = [];
for (const hc of [false, true]) {
  for (const cvd of CVD) {
    // El mismo orden de capas que la cascada: :root, el modo de color, alto contraste y la combinación
    const layers = [declsOf(':root')];
    if (cvd !== 'none') layers.push(declsOf(`[data-cvd="${cvd}"]`));
    if (hc) {
      layers.push(declsOf('[data-contrast="more"]'));
      if (cvd !== 'none') layers.push(declsOf(`[data-contrast="more"][data-cvd="${cvd}"]`));
    }
    MODES.push({ name: `${hc ? 'alto contraste' : 'normal'} · ${cvd === 'none' ? 'colores normales' : cvd}`, hc, tokens: Object.assign({}, ...layers) });
  }
}

/** Resuelve var(--x) hasta llegar a un hex; null si el valor no es un color fijo. */
function resolve(tokens, name, depth = 0) {
  const v = tokens[name];
  if (!v || depth > 10) return null;
  const ref = v.match(/^var\((--[\w-]+)(?:,\s*([^)]+))?\)$/);
  if (ref) return resolve(tokens, ref[1], depth + 1) ?? (ref[2]?.startsWith('#') ? ref[2] : null);
  return /^#[0-9a-f]{3,8}$/i.test(v) ? v : null;
}

const BACKGROUNDS = ['--bg-0', '--bg-1', '--bg-2', '--bg-3'];
const CLASSES = ['brilliant', 'great', 'best', 'excellent', 'good', 'book', 'inaccuracy', 'mistake', 'miss', 'blunder'].map(c => `--cls-${c}`);
/** Colores que se usan como texto sobre los fondos de la app. */
const TEXT = ['--text-0', '--text-1', '--text-2', '--gold', '--danger', '--c-good', '--c-bad', '--c-warn', '--c-info', ...CLASSES];

let failures = 0;
let checks = 0;
for (const mode of MODES) {
  const min = mode.hc ? 7 : 4.5;
  const pairs = [];
  for (const fg of TEXT) for (const bg of BACKGROUNDS) pairs.push([fg, bg]);
  // El símbolo de cada distintivo de clasificación va en --cls-ink sobre su color
  for (const cls of CLASSES) pairs.push(['--cls-ink', cls]);
  for (const [fg, bg] of pairs) {
    const a = resolve(mode.tokens, fg);
    const b = resolve(mode.tokens, bg);
    if (!a || !b) {
      console.error(`✗ [${mode.name}] no pude resolver ${!a ? fg : bg}`);
      failures++;
      continue;
    }
    checks++;
    const r = contrastRatio(a, b);
    if (r < min) {
      console.error(`✗ [${mode.name}] ${fg} (${a}) sobre ${bg} (${b}): ${r.toFixed(2)}:1, mínimo ${min}:1`);
      failures++;
    }
  }
}

if (failures) {
  console.error(`\n${failures} combinaciones no llegan al contraste mínimo (de ${checks + failures}).`);
  process.exit(1);
}
console.log(`✓ Contraste: ${checks} combinaciones en ${MODES.length} modos (4,5:1 normal, 7:1 alto contraste).`);
