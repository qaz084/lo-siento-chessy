// Campo de jugada: SAN en inglés, español y portugués, UCI y enroques.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from 'chess.js';
import { parseMoveInput, type MoveCandidate } from '../../frontend/src/notation.ts';

const legal = (fen?: string): MoveCandidate[] => new Chess(fen).moves({ verbose: true }).map(m => ({
  from: m.from, to: m.to, piece: m.piece, promotion: m.promotion as MoveCandidate['promotion'], san: m.san, flags: m.flags,
}));
const ok = (text: string, fen?: string, lang: 'es' | 'en' | 'pt' = 'es') => {
  const r = parseMoveInput(text, legal(fen), lang);
  assert.ok(r.ok, `${text}: ${JSON.stringify(r)}`);
  return r as Extract<typeof r, { ok: true }>;
};

test('SAN en inglés, español y portugués, y UCI', () => {
  for (const t of ['Nf3', 'Cf3', 'g1f3', 'g1-f3', 'nf3']) {
    const r = ok(t);
    assert.equal(r.from + r.to, 'g1f3', t);
  }
  assert.equal(ok('e4').to, 'e4');
  assert.equal(ok('Cf3', undefined, 'pt').from, 'g1');
});

test('enroques con O o con cero', () => {
  const fen = 'r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1';
  for (const t of ['O-O', '0-0', 'o-o', 'OO']) assert.equal(ok(t, fen).to, 'g1', t);
  for (const t of ['O-O-O', '0-0-0']) assert.equal(ok(t, fen).to, 'c1', t);
});

test('R es rey en español y torre en inglés', () => {
  const fen = '4k3/8/8/8/8/8/8/R3K3 w - - 0 1';
  assert.equal(ok('Rd1', fen, 'es').from, 'e1');   // el rey
  assert.equal(ok('Rd1', fen, 'en').from, 'a1');   // la torre
  assert.equal(ok('Ra2', fen, 'es').from, 'a1');   // el rey no llega: torre
  assert.equal(ok('Td1', fen, 'es').from, 'a1');
});

test('coronación con letra de cualquier idioma, o pendiente', () => {
  const fen = '1n2k3/P7/8/8/8/8/8/4K3 w - - 0 1';
  assert.equal(ok('axb8=Q', fen).promotion, 'q');
  assert.equal(ok('axb8=D', fen).promotion, 'q');
  assert.equal(ok('a7b8n', fen).promotion, 'n');
  assert.equal(ok('a8C', fen).promotion, 'n');
  assert.equal(ok('a8', fen).needsPromotion, true);
});

test('captura de peón y signos de jaque ignorados', () => {
  const fen = new Chess(); fen.move('e4'); fen.move('d5');
  assert.equal(ok('exd5', fen.fen()).to, 'd5');
  assert.equal(ok('exd5+!?', fen.fen()).to, 'd5');
});

test('ambigüedad: devuelve las dos formas de escribirla', () => {
  const g = new Chess(); for (const m of ['Nf3', 'Nf6', 'd3', 'Nc6']) g.move(m);
  const r = parseMoveInput('Nd2', legal(g.fen()), 'es');
  assert.deepEqual(r, { ok: false, code: 'ambiguous', piece: 'n', to: 'd2', options: ['Nbd2', 'Nfd2'] });
  assert.equal(ok('Nbd2', g.fen()).from, 'b1');
  assert.equal(ok('Cfd2', g.fen()).from, 'f3');
});

test('errores: vacío, sintaxis y jugada inexistente', () => {
  assert.deepEqual(parseMoveInput('  ', legal()), { ok: false, code: 'empty' });
  assert.deepEqual(parseMoveInput('hola', legal()), { ok: false, code: 'syntax' });
  assert.deepEqual(parseMoveInput('Qh5', legal()), { ok: false, code: 'no-move', piece: 'q', to: 'h5' });
  assert.deepEqual(parseMoveInput('O-O', legal()), { ok: false, code: 'no-move', piece: 'k', to: null });
});
