import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from 'chess.js';
import { bookMoves, pickBookMove, pickStyleMove, styleBias, type CoachId } from '../src/coachStyle.js';

const START = new Chess().fen();
const after = (...sans: string[]) => {
  const g = new Chess();
  for (const s of sans) g.move(s);
  return g.fen();
};
const COACHES: CoachId[] = ['estratega', 'tactico', 'clasico', 'tormenta', 'boa', 'purista'];

// Si una línea de repertorio fuera ilegal, importar el módulo ya habría tirado.
test('todos los coaches tienen jugadas de libro desde la posición inicial', () => {
  for (const c of COACHES) assert.ok(bookMoves(c, START).length > 0, c);
});

test('El Clásico abre siempre 1.e4 ("best by test")', () => {
  assert.deepEqual(bookMoves('clasico', START), ['e2e4']);
});

test('El Estratega tiene un repertorio universal con blancas', () => {
  const firsts = new Set(bookMoves('estratega', START));
  for (const m of ['e2e4', 'd2d4', 'g1f3', 'c2c4']) assert.ok(firsts.has(m), m);
});

test('con negras contra 1.e4: El Clásico Siciliana, El Estratega 1...e5 o Siciliana', () => {
  const fen = after('e4');
  assert.deepEqual(bookMoves('clasico', fen), ['c7c5']);
  assert.deepEqual(new Set(bookMoves('estratega', fen)), new Set(['e7e5', 'c7c5']));
});

test('El Clásico defiende el peón envenenado de la Najdorf', () => {
  const fen = after('e4', 'c5', 'Nf3', 'd6', 'd4', 'cxd4', 'Nxd4', 'Nf6', 'Nc3', 'a6', 'Bg5', 'e6', 'f4');
  assert.deepEqual(bookMoves('clasico', fen), ['d8b6']);
});

test('el libro solo da jugadas del color del repertorio', () => {
  // Tras 1.e4 e5 le toca a blancas: el repertorio de negras de El Estratega no aporta acá
  const fen = after('e4', 'e5');
  for (const uci of bookMoves('estratega', fen)) assert.equal(uci.slice(1, 2) <= '2', true, uci);
});

test('fuera del libro no hay jugada', () => {
  assert.equal(pickBookMove('clasico', after('a3', 'h6', 'h3')), null);
});

test('El Táctico prefiere el jaque; El Estratega no le da bonus a un jaque sin motivo', () => {
  // Blancas pueden dar jaque con el alfil (Bb5+) o jugar tranquilo
  const fen = after('e4', 'd6', 'd4', 'Nf6');
  assert.ok(styleBias('tactico', fen, 'f1b5') > styleBias('tactico', fen, 'h2h3'));
  assert.ok(styleBias('estratega', fen, 'f1b5') <= styleBias('estratega', fen, 'b1c3'));
});

test('El Clásico no entrega la pareja de alfiles por un caballo', () => {
  // Tras ...h6, Bxf6 entrega el alfil; Bh4 lo conserva
  const fen = after('d4', 'Nf6', 'Bg5', 'e6', 'e3', 'h6');
  assert.ok(styleBias('clasico', fen, 'g5f6') < styleBias('clasico', fen, 'g5h4'));
});

test('El Estratega cambia damas cuando va ganando', () => {
  // Qxa4: cambio de damas lejos del rey rival, sin jaque
  const fen = '7k/8/8/8/q7/8/1PP5/Q3K3 w - - 0 30';
  assert.ok(styleBias('estratega', fen, 'a1a4', 300) > styleBias('estratega', fen, 'b2b3', 300));
  // El Táctico prefiere mantener las damas en el tablero
  assert.ok(styleBias('tactico', fen, 'a1a4', 300) < styleBias('estratega', fen, 'a1a4', 300));
});

test('el sesgo está acotado a ±40 cp', () => {
  const fen = after('e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Nf6', 'Ng5', 'd5', 'exd5', 'Nxd5');
  const g = new Chess(fen);
  for (const c of COACHES) {
    for (const m of g.moves({ verbose: true })) {
      const b = styleBias(c, fen, m.from + m.to + (m.promotion ?? ''));
      assert.ok(Math.abs(b) <= 40, `${c} ${m.san} ${b}`);
    }
  }
});

test('pickStyleMove nunca elige una jugada fuera de la ventana', () => {
  const fen = after('e4', 'd6', 'd4', 'Nf6');
  const cands = [
    { move: { uci: 'b1c3' }, cp: 50 },
    { move: { uci: 'f1b5' }, cp: -100 }, // jaque, pero mucho peor
  ];
  assert.equal(pickStyleMove('tactico', fen, cands, 40)?.uci, 'b1c3');
  // Con jugadas parecidas, El Táctico se queda con el jaque
  const close = [{ move: { uci: 'b1c3' }, cp: 50 }, { move: { uci: 'f1b5' }, cp: 40 }];
  assert.equal(pickStyleMove('tactico', fen, close, 40)?.uci, 'f1b5');
});

test('nunca cambia un mate por una jugada de estilo', () => {
  const fen = after('e4', 'd6', 'd4', 'Nf6');
  const cands = [{ move: { uci: 'b1c3' }, cp: 9_995 }, { move: { uci: 'f1b5' }, cp: 500 }];
  assert.equal(pickStyleMove('tactico', fen, cands, 40)?.uci, 'b1c3');
});

test('La Tormenta responde 1.e4 con la Siciliana; La Boa con Caro-Kann o 1...e5', () => {
  const fen = after('e4');
  assert.deepEqual(bookMoves('tormenta', fen), ['c7c5']);
  assert.deepEqual(new Set(bookMoves('boa', fen)), new Set(['c7c6', 'e7e5']));
});

test('El Purista juega el plan de liberación ...Nd5 en la Ortodoxa', () => {
  const fen = after('d4', 'd5', 'c4', 'e6', 'Nc3', 'Nf6', 'Bg5', 'Be7', 'e3', 'O-O', 'Nf3', 'Nbd7',
    'Rc1', 'c6', 'Bd3', 'dxc4', 'Bxc4');
  assert.deepEqual(bookMoves('purista', fen), ['f6d5']);
});

test('La Tormenta premia la ruptura de peón; La Boa castiga crear debilidades', () => {
  // ...c5 ataca d4 (ruptura); ...h5 no hace nada
  const fen = after('d4', 'Nf6', 'c4', 'e6', 'Nc3', 'Bb4', 'e3');
  assert.ok(styleBias('tormenta', fen, 'c7c5') > styleBias('tormenta', fen, 'h7h5'));
  // bxc3 dobla peones de blancas
  const fen2 = after('d4', 'Nf6', 'c4', 'e6', 'Nc3', 'Bb4', 'a3', 'Bxc3+');
  assert.ok(styleBias('boa', fen2, 'b2c3') < styleBias('tormenta', fen2, 'b2c3'));
});

test('languageInstruction pide el idioma y los nombres de los bandos de cada idioma', async () => {
  const { languageInstruction, localizeSides } = await import('../src/coachStyle.js');
  assert.match(languageInstruction('es'), /español/);
  assert.match(languageInstruction('en'), /INGLÉS/);
  assert.match(languageInstruction('en'), /"White"/);
  assert.match(languageInstruction('pt'), /PORTUGUÉS/);
  assert.match(languageInstruction('pt'), /bispo/);
  assert.equal(localizeSides('White is better', 'es'), 'Blancas is better');
  assert.equal(localizeSides('Black to move', 'pt'), 'Pretas to move');
  assert.equal(localizeSides('White is better', 'en'), 'White is better');
});
