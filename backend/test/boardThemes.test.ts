// Contraste de las piezas contra las casillas de cada tema del tablero
// (WCAG 1.4.11: elementos gráficos, mínimo 3:1).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BOARD_THEMES } from '../../frontend/src/boardThemes.ts';
import { contrastRatio } from '../../frontend/src/contrast.ts';

const MIN = 3;

for (const t of BOARD_THEMES) {
  test(`tema ${t.id}: las piezas se distinguen de las casillas (≥ ${MIN}:1)`, () => {
    const pairs: [string, string, string][] = [
      ['negras', '#000000', t.dark],
      ['negras', '#000000', t.light],
      ['blancas', '#ffffff', t.dark],
    ];
    for (const [who, piece, square] of pairs) {
      const r = contrastRatio(piece, square);
      assert.ok(r >= MIN, `${t.id}: ${who} sobre ${square} da ${r.toFixed(2)}:1`);
    }
  });
}

for (const t of BOARD_THEMES) {
  test(`tema ${t.id}: el foco del teclado se ve sobre las dos casillas (≥ ${MIN}:1)`, () => {
    for (const square of [t.light, t.dark]) {
      const best = Math.max(contrastRatio(t.focus, square), contrastRatio(t.focusInner, square));
      assert.ok(best >= MIN, `${t.id}: foco sobre ${square} da ${best.toFixed(2)}:1`);
    }
  });
}

test('contrastRatio da los valores de referencia de WCAG', () => {
  assert.equal(contrastRatio('#000000', '#ffffff').toFixed(0), '21');
  assert.equal(contrastRatio('#777777', '#777777'), 1);
});
