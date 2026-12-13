// Las jugadas en palabras (anuncios y voz del coach).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from 'chess.js';
import { describePosition, moveBetween, sanInTextToWords, sanToWords, speakMove } from '../../frontend/src/speakMove.ts';
import { lang } from '../../frontend/src/i18n/index.ts';

// Node trae navigator.language (en-US): los textos de referencia son en español
lang.set('es');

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

test('speakMove en inglés y en portugués', () => {
  const g = new Chess();
  g.move('e4'); g.move('d5');
  const before = g.fen();
  g.move('exd5');
  const m = moveBetween(before, g.fen())!;
  try {
    lang.set('en');
    assert.equal(speakMove(m, g.fen(), 'you').text, 'You captured the pawn on d5 with the pawn.');
    assert.equal(sanToWords('Nf3'), 'knight to f3');
    assert.match(describePosition(new Chess().fen()), /^White: king e1, queen d1, rooks a1 and h1/);
    lang.set('pt');
    assert.equal(speakMove(m, g.fen(), 'computer').text, 'O computador capturou o peão em d5 com o peão.');
    assert.equal(sanToWords('O-O'), 'roque pequeno');
    assert.match(describePosition(new Chess().fen()), /^Brancas: rei e1, dama d1, torres a1 e h1/);
  } finally {
    lang.set('es');
  }
});

test('sanInTextToWords: una casilla sola no es una jugada', () => {
  lang.set('es');
  // Casillas sueltas quedan como están
  assert.equal(sanInTextToWords('Controlá la casilla e4 y después d5.'), 'Controlá la casilla e4 y después d5.');
  // Con número de jugada, o siguiendo a otra jugada, sí son jugadas (el número no se lee)
  const line = sanInTextToWords('1. e4 e5 2. Nf3');
  assert.equal(line, 'peón a e4 peón a e5 caballo a f3');
  assert.match(sanInTextToWords('12...d5 abre el centro'), /^peón a d5 abre el centro$/);
  // Piezas, capturas, coronaciones, jaques y enroques siempre se leen
  assert.match(sanInTextToWords('Jugá Nf3, no Bxf7+.'), /Jugá caballo a f3, no alfil captura en f7, jaque\./);
  assert.match(sanInTextToWords('Después de exd5 viene O-O.'), /Después de peón captura en d5 viene enroque corto\./);
  assert.match(sanInTextToWords('e8=Q gana'), /^peón a e8, corona dama gana$/);
  // No toca palabras que contienen algo parecido
  assert.equal(sanInTextToWords('a1b2 h4x'), 'a1b2 h4x');
});
