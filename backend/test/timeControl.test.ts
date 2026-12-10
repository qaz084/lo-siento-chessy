import { test } from 'node:test';
import assert from 'node:assert/strict';
import { botThinkMs, parseReviewInput, parseTimeControl, summarizeTimeUsage, formatTimeControl } from '../src/timeControl.js';

test('parseTimeControl acepta controles típicos y rechaza basura', () => {
  assert.deepEqual(parseTimeControl({ base: 600, inc: 5 }), { base: 600, inc: 5 });
  assert.deepEqual(parseTimeControl({ base: 60, inc: 0 }), { base: 60, inc: 0 });
  assert.equal(parseTimeControl({ base: 5, inc: 0 }), null);
  assert.equal(parseTimeControl({ base: 600, inc: -1 }), null);
  assert.equal(parseTimeControl({ base: '600', inc: 0 }), null);
  assert.equal(parseTimeControl(null), null);
});

test('formatTimeControl', () => {
  assert.equal(formatTimeControl({ base: 600, inc: 5 }), '10+5');
  assert.equal(formatTimeControl({ base: 180, inc: 2 }), '3+2');
});

test('el bot nunca piensa más de un cuarto de su tiempo', () => {
  assert.ok(botThinkMs(60_000, 0) <= 15_000);
  assert.ok(botThinkMs(2_000, 0) <= 500);
  assert.ok(botThinkMs(500, 0) >= 50);
  // Con incremento puede pensar un poco más
  assert.ok(botThinkMs(60_000, 5_000) > botThinkMs(60_000, 0));
});

test('parseReviewInput valida jugadas y alinea tiempos/evaluaciones', () => {
  const tc = { base: 180, inc: 0 };
  assert.equal(parseReviewInput({ moves: ['e4', 'Ke7??x'] }, 'w', tc), null);
  const r = parseReviewInput({ moves: ['e4', 'e5'], times: [1000, 'x'], evals: ['0.3', '<script>'] }, 'w', tc)!;
  assert.deepEqual(r.times, [1000, 0]);
  assert.deepEqual(r.evals, ['0.3', null]);
});

test('el resumen detecta un error apurado y el apuro de tiempo', () => {
  // 2.Qh5 se piensa 160 s (apuro) y 3.Qxe5+?? cuelga la dama en menos de 1 s
  const r = parseReviewInput({
    moves: ['e4', 'e5', 'Qh5', 'Nc6', 'Qxe5+', 'Nxe5'],
    times: [2000, 1500, 160_000, 1000, 800, 1000],
    evals: ['0.3', '0.3', '0.0', '0.2', '-8.5', '-8.6'],
  }, 'w', { base: 180, inc: 0 })!;
  const s = summarizeTimeUsage(r);
  assert.match(s, /Control de tiempo: 3\+0/);
  assert.match(s, /3\.Qxe5\+: perdió ~8\.2 peones, jugada muy rápido/);
  assert.match(s, /apuro de tiempo a partir de 2\.Qh5/);
});

test("si pierde por tiempo, el resumen lo dice", () => {
  const r = parseReviewInput({ moves: ["e4", "e5"], times: [1000, 1000], flagged: "w" }, "w", { base: 60, inc: 0 })!;
  assert.match(summarizeTimeUsage(r), /PERDIÓ POR TIEMPO/);
  const win = parseReviewInput({ moves: ["e4", "e5"], times: [1000, 1000], flagged: "b" }, "w", { base: 60, inc: 0 })!;
  assert.match(summarizeTimeUsage(win), /a la computadora se le acabó el tiempo/);
});
