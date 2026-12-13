import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parsePuzzle } from '../src/validation.js';
import { puzzleFacts } from '../src/boardFacts.js';

// Mate del pasillo: torre a la octava con el rey encerrado por sus peones
const BACK_RANK = '6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1';

test('parsePuzzle reproduce la solución desde el FEN y limpia los temas', () => {
  const p = parsePuzzle({ solution: ['Rd8#'], themes: ['Mate del pasillo', 'mate<script>'] }, BACK_RANK);
  assert.deepEqual(p, { solution: ['Rd8#'], side: 'w', themes: ['Mate del pasillo', 'matescript'] });
});

test('parsePuzzle rechaza soluciones ilegales o mal formadas', () => {
  assert.equal(parsePuzzle({ solution: ['Rd9'] }, BACK_RANK), null);
  assert.equal(parsePuzzle({ solution: [] }, BACK_RANK), null);
  assert.equal(parsePuzzle({ solution: 'Rd8#' }, BACK_RANK), null);
  assert.equal(parsePuzzle(null, BACK_RANK), null);
});

test('puzzleFacts describe la línea y cómo termina', () => {
  const f = puzzleFacts(BACK_RANK, ['Rd8#']);
  assert.match(f, /Línea: 1\.Rd8#/);
  assert.match(f, /JAQUE MATE/);
});

test('puzzleFacts cuenta el material al final de una línea que gana pieza', () => {
  // Línea de varias jugadas: jugador, rival, jugador
  const fen = '4k3/8/8/3q4/8/8/4N3/4K3 w - - 0 1';
  const f = puzzleFacts(fen, ['Nc3', 'Qc4', 'Kd2']);
  assert.match(f, /Respuesta forzada \(o la mejor\) de Negras: Qc4/);
  assert.match(f, /FINAL:/);
});
