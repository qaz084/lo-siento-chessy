// Las jugadas en palabras (anuncios y voz del coach).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from 'chess.js';
import { describePosition, moveBetween, sanToWords, speakMove } from '../../frontend/src/speakMove.ts';

const said = (moves: string[], actor: Parameters<typeof speakMove>[2], you: 'w' | 'b' | null = null) => {
  const g = new Chess();
  for (const m of moves.slice(0, -1)) g.move(m);
  const before = g.fen();
  g.move(moves[moves.length - 1]);
  const m = moveBetween(before, g.fen());
  assert.ok(m);
  return speakMove(m, g.fen(), actor, 'full', you);
};

test('frases naturales para cada tipo de jugada', () => {
  assert.equal(said(['e4', 'Nf6'], 'computer').text, 'La computadora jugó caballo de g8 a f6.');
  assert.equal(said(['e4', 'd5', 'exd5'], 'rival').text, 'Tu rival capturó el peón en d5 con el peón.');
  assert.equal(said(['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Nf6', 'O-O'], 'you').text, 'Enroque corto.');
});

test('jaque y mate son críticos', () => {
  const check = said(['e4', 'f5', 'Qh5+'], 'rival');
  assert.equal(check.text, 'Tu rival jugó dama de d1 a h5. Jaque.');
  assert.equal(check.critical, true);
  const mate = said(['f3', 'e5', 'g4', 'Qh4#'], 'computer', 'w');
  assert.match(mate.text, /Jaque mate\. Perdiste\.$/);
  assert.equal(said(['f3', 'e5', 'g4', 'Qh4#'], 'you', 'b').text.endsWith('Jaque mate. Ganaste.'), true);
});

test('coronación', () => {
  const g = new Chess('4k3/P7/8/8/8/8/8/4K3 w - - 0 1');
  const before = g.fen();
  g.move('a8=Q+');
  const m = moveBetween(before, g.fen())!;
  assert.equal(speakMove(m, g.fen(), 'you').text, 'Vos: el peón corona dama en a8. Jaque.');
});

test('moveBetween no cuenta las vueltas atrás', () => {
  const g = new Chess(); const a = g.fen(); g.move('e4');
  assert.equal(moveBetween(g.fen(), a), null);
});

test('SAN en palabras y la posición leída', () => {
  assert.equal(sanToWords('Nf3'), 'caballo a f3');
  assert.equal(sanToWords('exd5+'), 'peón captura en d5, jaque');
  assert.equal(sanToWords('O-O-O'), 'enroque largo');
  assert.match(describePosition(new Chess().fen()), /^Blancas: rey e1, dama d1, torres a1 y h1, .*Juegan blancas\. Material igualado\.$/);
});
