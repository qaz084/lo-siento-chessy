// Revisa las explicaciones escritas a mano de la sección "Aperturas"
// (frontend/src/openings.ts) contra el tablero real.
//
// No entiende el texto entero: busca las afirmaciones concretas sobre la
// jugada recién hecha ("ataca e4", "controla d5", "refuerza e5", "apunta a f7",
// "presión sobre d4", "clavás el caballo de f6") y comprueba con chess.js que
// la pieza movida realmente lo hace. Así se detectan errores como
// "10...Nbd7: el caballo apoya ...b5" (un caballo en d7 no toca b5).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Chess, type Square, type Color } from 'chess.js';
import { OPENINGS } from '../../frontend/src/openings.ts';

const VERBS = [
  'ataca', 'atacan', 'atacás', 'atacando',
  'controla', 'controlan', 'controlás', 'controlando',
  'defiende', 'defienden', 'defendés', 'defendiendo',
  'sostiene', 'sostienen', 'sostenés',
  'refuerza', 'refuerzan', 'reforzás',
  'apoya', 'apoyan', 'apoyás',
  'apunta', 'apuntan', 'apuntando', 'apuntar', 'mira', 'mirando',
];
// Palabras que pueden ir entre el verbo y la casilla: "ataca al caballo de c6",
// "controla las casillas centrales d4 y e5", "apuntando otra vez a f7"
const FILLER = '(?:\\s+|\\.\\.\\.|\\b(?:a|al|el|la|las|casillas?|centrales|otra|vez|peón|caballo|alfil|torre|dama|de)\\b)*';
const SQUARES = '([a-h][1-8](?:\\s*(?:,|y)\\s*[a-h][1-8])*)\\b';
const CLAIM = new RegExp(`\\b(${VERBS.join('|')})\\b${FILLER}${SQUARES}`, 'gi');
const PRESSURE = /(?<!indirecta )\bpresión sobre ([a-h][1-8])\b/gi;
const PIN = /\bclav(?:ás|a|an)\s+(?:al|el)\s+\w+\s+de\s+([a-h][1-8])/gi;
// "el peón de a6 sostiene ...b5": el sujeto es otra pieza, no la que movió
const SUBJECT = /\b(?:peón|caballo|alfil|torre|dama|rey) de ([a-h][1-8])\s+$/i;

const sqs = (s: string) => (s.match(/[a-h][1-8]/g) ?? []) as Square[];
const controls = (g: Chess, from: Square, to: Square) => {
  const p = g.get(from);
  return !!p && g.attackers(to, p.color).includes(from);
};

/**
 * Afirmaciones falsas de `explanation` sobre la jugada `san` hecha desde
 * `fen`. Devuelve una lista de problemas (vacía si todo cuadra).
 */
export function falseClaims(fen: string, san: string, explanation: string): string[] {
  const g = new Chess(fen);
  const m = g.move(san);
  const to = m.to as Square;
  const problems: string[] = [];

  for (const match of explanation.matchAll(CLAIM)) {
    const before = explanation.slice(0, match.index);
    // "al caballo que defiende e5": describe a otra pieza
    if (/\bque\s+$/i.test(before)) continue;
    const subject = before.match(SUBJECT)?.[1] as Square | undefined;
    const from = subject ?? to;
    for (const sq of sqs(match[2])) {
      if (!controls(g, from, sq)) {
        problems.push(`"${match[0].trim()}": ${g.get(from) ? `la pieza de ${from}` : `no hay pieza en ${from} que`} no llega a ${sq}`);
      }
    }
  }
  for (const match of explanation.matchAll(PRESSURE)) {
    const sq = match[1] as Square;
    if (!controls(g, to, sq)) problems.push(`"${match[0]}": la pieza de ${to} no ataca ${sq}`);
  }
  for (const match of explanation.matchAll(PIN)) {
    const sq = match[1] as Square;
    const pinned = g.get(sq);
    if (!pinned || !controls(g, to, sq)) {
      problems.push(`"${match[0]}": la pieza de ${to} no ataca ${sq}`);
      continue;
    }
    // Sin la pieza clavada, ¿la que movió llega a la dama o al rey de atrás?
    const g2 = new Chess(g.fen());
    g2.remove(sq);
    const enemy: Color = pinned.color;
    const behind = g2.board().flat().some(c =>
      c && c.color === enemy && (c.type === 'q' || c.type === 'k') && g2.attackers(c.square, m.color).includes(to));
    if (!behind) problems.push(`"${match[0]}": detrás de ${sq} no hay dama ni rey`);
  }
  return problems;
}

test('cada apertura es una línea legal y las de negras empiezan con la jugada rival', () => {
  for (const o of OPENINGS) {
    const g = new Chess();
    for (const [i, mv] of o.moves.entries()) {
      assert.doesNotThrow(() => g.move(mv.san), `${o.name}: jugada ${i + 1} (${mv.san}) es ilegal`);
      assert.ok(mv.explanation.trim(), `${o.name}: ${mv.san} no tiene explicación`);
    }
    if (o.side === 'b') assert.equal(`1.${o.moves[0].san}`, o.against, `${o.name}: "against" no coincide con la primera jugada`);
    assert.ok(o.plans.length && o.ideas.length, `${o.name}: faltan ideas o planes`);
  }
});

test('las explicaciones no afirman ataques ni defensas que no existen', () => {
  const problems: string[] = [];
  for (const o of OPENINGS) {
    const g = new Chess();
    o.moves.forEach((mv, i) => {
      const label = `${Math.floor(i / 2) + 1}${i % 2 ? '...' : '.'}${mv.san}`;
      for (const p of falseClaims(g.fen(), mv.san, mv.explanation)) problems.push(`${o.name} ${label}: ${p}`);
      g.move(mv.san);
    });
  }
  assert.deepEqual(problems, []);
});

// ─── El verificador en sí ────────────────────────────────────────────────────

const najdorfBefore10 = (() => {
  const g = new Chess();
  for (const s of 'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6 Be3 e5 Nb3 Be6 f3 Be7 Qd2 O-O O-O-O'.split(' ')) g.move(s);
  return g.fen();
})();

test('detecta el error de 10...Nbd7 "el caballo apoya ...b5"', () => {
  const p = falseClaims(najdorfBefore10, 'Nbd7', 'El caballo apoya ...b5 y puede ir a b6.');
  assert.equal(p.length, 1);
  assert.match(p[0], /d7 no llega a b5/);
});

test('acepta la afirmación cuando el sujeto es otra pieza nombrada con su casilla', () => {
  assert.deepEqual(falseClaims(najdorfBefore10, 'Nbd7', 'El caballo refuerza e5. El peón de a6 sostiene ...b5.'), []);
  assert.equal(falseClaims(najdorfBefore10, 'Nbd7', 'El peón de a6 sostiene ...b4.').length, 1);
});

test('ignora lo que se dice de otra pieza en una frase con "que"', () => {
  const g = new Chess();
  for (const s of 'e4 e5 Nf3 Nc6'.split(' ')) g.move(s);
  assert.deepEqual(falseClaims(g.fen(), 'Bb5', 'Atacás al caballo que defiende e5.'), []);
});

test('verifica clavadas y "presión sobre"', () => {
  const g = new Chess();
  for (const s of 'd4 d5 c4 e6 Nc3 Nf6'.split(' ')) g.move(s);
  assert.deepEqual(falseClaims(g.fen(), 'Bg5', 'Clavás el caballo de f6 contra la dama.'), []);
  assert.equal(falseClaims(g.fen(), 'Bf4', 'Clavás el caballo de f6 contra la dama.').length, 1);
  assert.deepEqual(falseClaims(g.fen(), 'Bg5', 'Es presión indirecta sobre d5.'), []);
  assert.equal(falseClaims(g.fen(), 'Bg5', 'Suma presión sobre d5.').length, 1);
});
