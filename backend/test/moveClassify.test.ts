// La clasificación en vivo del frontend (frontend/src/moveClassify.ts) tiene
// que dar lo mismo que la revisión de partida (buildReview). Si alguien cambia
// un umbral de un lado y no del otro, este test falla.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from 'chess.js';
import { buildReview } from '../src/gameReview.js';
import type { Suggestion } from '../src/services/StockfishService.js';
import { classifyMove, pawnsFor, lostPiece, LOSS_LIMITS } from '../../frontend/src/moveClassify.ts';

/** Generador pseudoaleatorio con semilla (el test es reproducible). */
function rng(seed: number) {
  return () => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return seed / 0x7fffffff;
  };
}

/** Partida al azar (sin terminar) y análisis inventados para cada posición. */
function randomGame(seed: number, plies: number) {
  const rand = rng(seed);
  const g = new Chess();
  const sans: string[] = [];
  const analyses: Suggestion[][] = [];
  for (let i = 0; i < plies && !g.isGameOver(); i++) {
    const legal = g.moves({ verbose: true });
    // Tres "mejores" jugadas con puntajes en distintos rangos (incluye mates)
    const picks = [...legal].sort(() => rand() - 0.5).slice(0, 3);
    const base = (rand() - 0.5) * 8;
    const scores = picks.map((_, k) => {
      if (rand() < 0.05) return `#${rand() < 0.5 ? 3 : -3}`;
      const sign = g.turn() === 'w' ? -1 : 1; // las siguientes son peores para quien mueve
      return (base + sign * k * rand() * 4).toFixed(1);
    });
    analyses.push(picks.map((m, k) => ({ uci: m.from + m.to + (m.promotion ?? ''), san: m.san, score: scores[k] })));
    // A veces juega la mejor, a veces otra de la lista, a veces cualquiera
    const r = rand();
    const mv = r < 0.4 ? picks[0] : r < 0.7 ? picks[Math.min(1, picks.length - 1)] : legal[Math.floor(rand() * legal.length)];
    sans.push(g.move(mv.san).san);
  }
  if (!g.isGameOver()) analyses.push([{ uci: '', san: '', score: ((rand() - 0.5) * 6).toFixed(1) }]);
  else analyses.push([]);
  return { sans, analyses };
}

test('la clasificación en vivo coincide con la de la revisión (salvo teórica y omisión)', () => {
  let compared = 0;
  for (let seed = 1; seed <= 60; seed++) {
    const { sans, analyses } = randomGame(seed, 40);
    const review = buildReview({ sans, analyses });
    const g = new Chess();
    let prevCapture: string | null = null;
    sans.forEach((san, i) => {
      const fenBefore = g.fen();
      const m = g.move(san);
      const uci = m.from + m.to + (m.promotion ?? '');
      const expected = review.moves[i].cls;
      if (expected !== 'book' && expected !== 'miss') {
        const live = classifyMove({
          fenBefore, uci, before: analyses[i], evalAfter: analyses[i + 1]?.[0]?.score ?? null, prevCapture,
        });
        assert.equal(live.cls, expected, `partida ${seed}, jugada ${i + 1} (${san})`);
        assert.equal(live.loss, review.moves[i].loss, `pérdida en partida ${seed}, jugada ${i + 1}`);
        compared++;
      }
      prevCapture = m.captured ? m.to : null;
    });
  }
  assert.ok(compared > 500, `se compararon ${compared} jugadas`);
});

test('regalar la dama es error grave y la caída supera los 2 peones', () => {
  // 1.e4 e5 2.Qh5 Nc6 3.Qxe5+?? (la dama queda colgada: ...Nxe5)
  const g = new Chess();
  for (const s of ['e4', 'e5', 'Qh5', 'Nc6']) g.move(s);
  const before = g.fen();
  const r = classifyMove({
    fenBefore: before, uci: 'h5e5',
    before: [{ uci: 'f1c4', score: '0.3' }, { uci: 'g1f3', score: '0.2' }],
    evalAfter: '-8.5',
  });
  assert.equal(r.cls, 'blunder');
  assert.ok(r.drop >= 2);
  // La mejor respuesta del rival come la dama
  g.move('Qxe5+');
  assert.equal(lostPiece(g.fen(), 'c6e5'), 'q');
});

test('jugar la mejor es "mejor" y sin análisis previo igual se detecta el error', () => {
  const start = new Chess().fen();
  const best = classifyMove({ fenBefore: start, uci: 'e2e4', before: [{ uci: 'e2e4', score: '0.3' }, { uci: 'd2d4', score: '0.3' }], evalAfter: '0.3' });
  assert.equal(best.cls, 'best');
  // Sin la lista del motor (moviste rápido): con la evaluación previa alcanza
  const blind = classifyMove({ fenBefore: start, uci: 'f2f3', before: [], evalBefore: '0.3', evalAfter: '-4.0' });
  assert.equal(blind.cls, 'blunder');
  assert.equal(blind.drop, 4.3);
});

test('los cortes de pérdida y la escala de peones', () => {
  assert.deepEqual(LOSS_LIMITS, { excellent: 2, good: 5, inaccuracy: 10, mistake: 20 });
  assert.equal(pawnsFor('1.5', 'w'), 1.5);
  assert.equal(pawnsFor('1.5', 'b'), -1.5);
  assert.equal(pawnsFor('#2', 'w'), 20);
});

test('las reacciones del coach son cortas y hay 3 variantes por clase', async () => {
  const { ALL_LINES, reactionFor, MOOD_OF } = await import('../../frontend/src/coachReactions.ts');
  for (const line of ALL_LINES) assert.ok(line.length <= 140, `muy larga: ${line}`);
  for (const coach of ['estratega', 'tactico', 'clasico', 'tormenta', 'boa', 'purista'] as const) {
    for (const cls of Object.keys(MOOD_OF) as (keyof typeof MOOD_OF)[]) {
      const seen = new Set(Array.from({ length: 200 }, () => reactionFor(coach, cls)));
      assert.ok(seen.size >= 3, `${coach}/${cls}: ${seen.size} variantes`);
    }
    // Un error que cuelga la dama la nombra
    assert.match(reactionFor(coach, 'blunder', 'q'), /la dama/);
  }
});
