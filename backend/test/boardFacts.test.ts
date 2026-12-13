import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from 'chess.js';
import { buildBoardFacts, lastMoveFacts, squaresIn, movesIn, hypotheticalMoveFacts, engineLinesFacts } from '../src/boardFacts.js';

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

test('lastMoveFacts: dice quién más defiende y qué falta para enrocar (Nimzo 5.Bd3)', () => {
  const facts = lastMoveFacts('d4 Nf6 c4 e6 Nc3 Bb4 e3 O-O Bd3'.split(' '))!;
  // c4 ya estaba defendido por el alfil desde f1 y no lo defiende el caballo
  assert.match(facts, /peón blanco de c4 \(ya lo defendía desde f1; otros defensores: nadie\)/);
  assert.match(facts, /Para enrocar corto, a Blancas todavía les falta sacar: caballo blanco de g1/);
});

// Nimzo con 11.d5 (variante): negras pueden tomar en d5 con peón o caballo
const nimzoD5 = (() => {
  const g = new Chess();
  for (const m of 'd4 Nf6 c4 e6 Nc3 Bb4 e3 O-O Bd3 d5 Nf3 c5 O-O Nc6 a3 Bxc3 bxc3 dxc4 Bxc4 Qc7 d5'.split(' ')) g.move(m);
  return g.fen();
})();

test('movesIn: encuentra jugadas legales nombradas, sin confundir Bxd5 con bxd5', () => {
  assert.deepEqual(movesIn('¿por qué Nxd5 y no ...exd5?', nimzoD5), ['Nxd5', 'exd5']);
  assert.deepEqual(movesIn('¿y Bxd5?', nimzoD5), []);
});

test('hypotheticalMoveFacts: tras ...exd5 el peón solo lo defiende el caballo de f6', () => {
  const facts = hypotheticalMoveFacts(nimzoD5, 'exd5')!;
  assert.match(facts, /queda defendida por: caballo negro de f6 \(NINGUNA otra/);
  assert.match(facts, /queda atacada por: alfil blanco de c4, dama blanca de d1/);
});

test('engineLinesFacts: cuenta el material al terminar los cambios', () => {
  const facts = engineLinesFacts(nimzoD5, [
    { san: 'Nxd5', score: '-1.2', pv: ['Nxd5', 'Bxd5', 'exd5', 'Qxd5', 'b6', 'e4'] },
  ])!;
  assert.match(facts, /Nxd5: sigue Nxd5 Bxd5 exd5 Qxd5 b6 → material igualado; evaluación: ventaja de Negras \(1\.2\)/);
});
