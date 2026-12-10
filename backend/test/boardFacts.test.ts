import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from 'chess.js';
import { buildBoardFacts, squaresIn } from '../src/boardFacts.js';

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
