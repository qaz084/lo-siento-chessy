// Ayudas compartidas por los tests de punta a punta.
import { expect, type Page } from '@playwright/test';
import { Chess } from 'chess.js';

export const GAME_KEY = 'chessy.currentGame.v1';

/** Abre la app con localStorage limpio (y, si se pasa, una partida guardada). */
export async function openApp(page: Page, opts: { game?: object; prefs?: Record<string, string> } = {}) {
  await page.goto('/');
  await page.evaluate(({ game, prefs, key }) => {
    localStorage.clear();
    if (game) localStorage.setItem(key, JSON.stringify(game));
    for (const [k, v] of Object.entries(prefs ?? {})) localStorage.setItem(k, v);
  }, { game: opts.game, prefs: opts.prefs, key: GAME_KEY });
  await page.reload();
}

export const boardFen = async (page: Page) =>
  (await page.locator('.board-grid').first().getAttribute('data-fen')) ?? '';

/** Espera a que le toque mover a `color` en el tablero. */
export async function waitTurn(page: Page, color: 'w' | 'b') {
  await expect.poll(async () => (await boardFen(page)).split(' ')[1], { timeout: 60_000 }).toBe(color);
}

const FILES = 'abcdefgh';

/** Lleva el foco de la grilla a `target` con las flechas (tablero con blancas abajo). */
export async function arrowTo(page: Page, target: string, orientation: 'w' | 'b' = 'w') {
  for (let guard = 0; guard < 20; guard++) {
    const cur = await page.evaluate(() => document.activeElement?.getAttribute('data-square') ?? null);
    if (!cur) throw new Error('El foco no está en la grilla');
    if (cur === target) return;
    const df = FILES.indexOf(target[0]) - FILES.indexOf(cur[0]);
    const dr = Number(target[1]) - Number(cur[1]);
    const sign = orientation === 'w' ? 1 : -1;
    if (dr !== 0) await page.keyboard.press(dr * sign > 0 ? 'ArrowUp' : 'ArrowDown');
    else await page.keyboard.press(df * sign > 0 ? 'ArrowRight' : 'ArrowLeft');
  }
  throw new Error(`No llegué a ${target}`);
}

/** Juega from→to solo con el teclado, usando la grilla. */
export async function gridMove(page: Page, from: string, to: string, orientation: 'w' | 'b' = 'w') {
  await page.keyboard.press('b');
  await arrowTo(page, from, orientation);
  await page.keyboard.press('Enter');
  await arrowTo(page, to, orientation);
  await page.keyboard.press('Enter');
}

/** Juega una jugada escrita en el campo de notación ("/" para enfocarlo). */
export async function typeMove(page: Page, text: string) {
  const input = page.locator('[data-move-input]');
  // "/" enfoca el campo (si ya tiene el foco, se escribiría adentro)
  if (!(await input.evaluate(el => el === document.activeElement))) await page.keyboard.press('/');
  await expect(input).toBeFocused();
  await page.keyboard.press('Control+A');
  await page.keyboard.type(text);
  await page.keyboard.press('Enter');
}

/** Una jugada razonable para blancas: enroca si puede; si no, prepara el enroque. */
export function nextWhiteMove(fen: string): { san: string; from: string; to: string } {
  const g = new Chess(fen);
  const moves = g.moves({ verbose: true });
  const prefer = ['O-O', 'Nf3', 'e3', 'e4', 'Be2', 'Bd3', 'Bc4', 'g3', 'Bg2', 'd3', 'd4', 'h3', 'a3'];
  for (const san of prefer) {
    const m = moves.find(x => x.san.replace(/[+#]$/, '') === san);
    if (m) return { san: m.san, from: m.from, to: m.to };
  }
  const m = moves.find(x => !x.captured && x.piece !== 'k') ?? moves[0];
  return { san: m.san, from: m.from, to: m.to };
}

/** Partida guardada contra la PC (Pipo, nivel 1), en Entrenamiento y sin reloj. */
export const savedGame = (moves: string[]) => ({
  moves, step: moves.length, vsComputer: true, playerColor: 'w', difficulty: 1,
  timeControlId: 'none', gameOver: null, assisted: false, recorded: false,
  takebacks: [], botId: 'pipo', mode: 'entrenamiento', hintsUsed: 0,
});

/** Blancas tienen un peón en a7 que corona comiendo en b8. */
export const PROMOTION_LINE = ['a4', 'b5', 'axb5', 'a6', 'bxa6', 'Bb7', 'a7', 'Nf6'];
