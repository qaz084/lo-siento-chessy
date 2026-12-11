import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from 'chess.js';
import {
  buildReview, gameAccuracy, isSacrifice, moveAccuracy, parseGameSans, winPercent,
} from '../src/gameReview.js';
import { isTheoryMove } from '../src/coachStyle.js';
import type { Suggestion } from '../src/services/StockfishService.js';

const after = (...sans: string[]) => {
  const g = new Chess();
  for (const s of sans) g.move(s);
  return g.fen();
};
const s = (uci: string, san: string, score: string): Suggestion => ({ uci, san, score });

test('probabilidad de ganar y precisión', () => {
  assert.equal(winPercent(0), 50);
  assert.ok(winPercent(300) > 75 && winPercent(300) < 80);
  assert.ok(winPercent(-300) < 25);
  assert.ok(moveAccuracy(0) > 99);
  assert.ok(moveAccuracy(30) < 30);
  // Un error grave pesa más que en un promedio simple
  assert.ok(gameAccuracy([100, 100, 100, 5]) < 75);
  assert.equal(gameAccuracy([]), 100);
});

test('isSacrifice: Axf7+ entrega el alfil, Cc3 no', () => {
  const fen = after('e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Nf6');
  assert.equal(isSacrifice(fen, 'c4f7'), true);
  assert.equal(isSacrifice(fen, 'b1c3'), false);
  // Ng5 no queda atacado (la dama de d8 está tapada por el caballo de f6)
  assert.equal(isSacrifice(fen, 'f3g5'), false);
});

test('isSacrifice: cambiar pieza por pieza no es sacrificio', () => {
  // 1.e4 d5 2.exd5 Qxd5 3.Nc3: la dama atacada por un caballo, pero ...Qxd5 ya pasó;
  // acá probamos Bxc6 con recaptura por peón: alfil por caballo
  const fen = after('e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'a6');
  assert.equal(isSacrifice(fen, 'b5c6'), false);
});

test('teoría: 1.e4 e5 es teórica, 1.h4 no', () => {
  assert.equal(isTheoryMove(new Chess().fen(), 'e2e4'), true);
  assert.equal(isTheoryMove(new Chess().fen(), 'h2h4'), false);
});

test('buildReview: mate del pastor', () => {
  const sans = ['e4', 'e5', 'Qh5', 'Nc6', 'Bc4', 'Nf6', 'Qxf7#'];
  const analyses: Suggestion[][] = [
    [s('e2e4', 'e4', '0.3')],
    [s('e7e5', 'e5', '0.3')],
    [s('g1f3', 'Nf3', '0.3'), s('d1h5', 'Qh5', '0.0')],
    [s('b8c6', 'Nc6', '0.0')],
    [s('f1c4', 'Bc4', '0.0')],
    [s('d8e7', 'Qe7', '0.0'), s('g7g6', 'g6', '-0.1')],
    [s('h5f7', 'Qxf7#', '#1')],
    [],
  ];
  const r = buildReview({ sans, analyses });
  const cls = r.moves.map(m => m.cls);
  assert.equal(cls[0], 'book');
  assert.equal(cls[1], 'book');
  assert.equal(cls[2], 'good');     // pierde ~3 puntos de probabilidad
  assert.equal(cls[5], 'blunder');  // ...Cf6?? permite el mate
  assert.equal(cls[6], 'best');     // dar mate ya ganado no es 'genial'
  assert.equal(r.moves[5].best?.san, 'Qe7');
  assert.equal(r.positions[7].eval, '1-0');
  assert.equal(r.positions[7].win, 100);
  assert.equal(r.counts.b.blunder, 1);
  assert.ok(r.accuracy.w > r.accuracy.b);
});

test('buildReview: omisión cuando no se aprovecha el regalo del rival', () => {
  // Datos inventados: tras 3...Qh4?? (regala la dama) blancas no la comen
  const sans = ['e4', 'e5', 'Nf3', 'Qh4', 'a3'];
  const analyses: Suggestion[][] = [
    [s('e2e4', 'e4', '0.3')],
    [s('e7e5', 'e5', '0.3')],
    [s('g1f3', 'Nf3', '0.3')],
    [s('b8c6', 'Nc6', '0.3')],
    [s('f3h4', 'Nxh4', '9.0')],
    [s('h4e4', 'Qxe4+', '-0.5')],
  ];
  const r = buildReview({ sans, analyses });
  assert.equal(r.moves[3].cls, 'blunder');
  assert.equal(r.moves[4].cls, 'miss');
  assert.equal(r.moves[4].best?.san, 'Nxh4');
});

test('parseGameSans valida y normaliza', () => {
  assert.deepEqual(parseGameSans(['e4', 'e5', 'Nf3']), ['e4', 'e5', 'Nf3']);
  assert.equal(parseGameSans(['e4', 'e4']), null);
  assert.equal(parseGameSans([]), null);
  assert.equal(parseGameSans('e4'), null);
});
