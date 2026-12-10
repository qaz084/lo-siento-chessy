import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from 'chess.js';
import { buildBoardFacts, lastMoveFacts, squaresIn } from '../src/boardFacts.js';

const after = (...sans: string[]) => {
  const g = new Chess();
  for (const s of sans) g.move(s);
  return g.fen();
};

test('squaresIn encuentra casillas en la pregunta, sin repetir', () => {
  assert.deepEqual(squaresIn('como puedo comer el caballo de c6 ? y C6 o e4'), ['c6', 'e4']);
  assert.deepEqual(squaresIn('hola, qué hago?'), []);
});

// El caso real: tras 1.e4 Cc6 el coach dijo que Cc3 "ataca al caballo de c6"
test('1.e4 Cc6: no hay capturas sobre c6 y Cc3 NO lo ataca', () => {
  const facts = buildBoardFacts(after('e4', 'Nc6'), 'como puedo comer el caballo de c6 ?');
  const line = (prefix: string) => facts.split('\n').find(l => l.includes(prefix)) ?? '';

  assert.match(facts, /Casilla c6: hay: caballo negro de c6/);
  assert.match(line('Capturas legales de Blancas sobre c6'), /NINGUNA/);

  const attackers = line('tras las cuales la pieza movida ataca c6');
  assert.match(attackers, /Bb5/);
  assert.doesNotMatch(attackers, /Nc3/);
});

test('marca piezas colgadas', () => {
  // Tras 2.Qh5 a6 la dama ataca e5 y nadie lo defiende
  const facts = buildBoardFacts(after('e4', 'e5', 'Qh5', 'a6'));
  assert.match(facts, /peón negro de e5: la atacan dama blanca de h5; la defienden nadie — SIN DEFENSA/);
});

test('lista capturas posibles y jaque', () => {
  const facts = buildBoardFacts(after('e4', 'd5'));
  assert.match(facts, /exd5 \(peón de e4 captura peón de d5\)/);
  const check = buildBoardFacts(after('e4', 'f6', 'd4', 'g5', 'Qh5'));
  assert.match(check, /Le toca a Negras y está EN JAQUE/);
});

// El caso real: Nimzoindia, 5.Bd3. El coach dijo que "abre la diagonal a1-h8"
// y "conecta las torres"; nada de eso es cierto.
test('efectos de 5.Bd3 en la Nimzoindia: diagonales reales, torres y enroque', () => {
  const moves = ['d4', 'Nf6', 'c4', 'e6', 'Nc3', 'Bb4', 'e3', 'O-O', 'Nf3', 'd5', 'Bd3'];
  const facts = lastMoveFacts(moves)!;
  assert.match(facts, /EFECTOS DE LA ÚLTIMA JUGADA 6\.Bd3 \(alfil blanco de f1 a d3\)/);
  assert.match(facts, /diagonal b1-h7; diagonal a6-f1/);
  assert.doesNotMatch(facts, /a1-h8/);
  assert.match(facts, /Torres de Blancas conectadas después de la jugada: no \(entre a1 y h1 están: alfil blanco de c1, dama blanca de d1, rey blanco de e1\)/);
  assert.match(facts, /ya pueden enrocar corto/);
});

test('efectos de una jugada que conecta las torres y abre líneas', () => {
  // Con el enroque hecho y las piezas afuera, Qe2 libera la primera fila: a1 y f1 se ven
  const moves = ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5', 'O-O', 'Nf6', 'd3', 'd6', 'Bg5', 'h6', 'Bh4', 'g5', 'Bg3', 'Bg4', 'Nbd2', 'a6', 'Qe2'];
  const facts = lastMoveFacts(moves)!;
  assert.match(facts, /Torres de Blancas conectadas después de la jugada: sí/);
  assert.match(facts, /columna e; fila 2/);
});

test('buildBoardFacts incluye los efectos solo si hay jugadas', () => {
  assert.doesNotMatch(buildBoardFacts(new Chess().fen()), /EFECTOS DE LA ÚLTIMA JUGADA/);
  const g = new Chess(); g.move('e4');
  assert.match(buildBoardFacts(g.fen(), '', ['e4']), /EFECTOS DE LA ÚLTIMA JUGADA 1\.e4/);
});
