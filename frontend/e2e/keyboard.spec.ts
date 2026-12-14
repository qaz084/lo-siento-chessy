// Jugar sin mouse: contra la PC con la grilla y con el campo de notación
// (enroque y coronación incluidos), y un puzzle resuelto con el teclado.
import { test, expect, type Page } from '@playwright/test';
import { Chess } from 'chess.js';
import fs from 'node:fs';
import {
  openApp, boardFen, waitTurn, gridMove, typeMove, nextWhiteMove, savedGame, PROMOTION_LINE,
} from './helpers';

async function goToPlay(page: Page) {
  const tab = page.getByRole('navigation', { name: /Secciones|Sections|Seções/ }).getByRole('button').nth(1);
  await tab.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.board-grid')).toBeVisible();
}

/** Juega con blancas hasta enrocar corto (y una jugada más), con `play`. */
async function playUntilCastled(page: Page, play: (m: { san: string; from: string; to: string }) => Promise<void>) {
  let castled = false;
  for (let i = 0; i < 12 && !castled; i++) {
    await waitTurn(page, 'w');
    const m = nextWhiteMove(await boardFen(page));
    await play(m);
    if (m.san.startsWith('O-O')) castled = true;
    await waitTurn(page, 'b');
  }
  expect(castled).toBe(true);
  const fen = await boardFen(page);
  expect(new Chess(fen).get('g1')).toEqual({ type: 'k', color: 'w' });
}

test('partida contra la PC solo con la grilla: enroque y coronación', async ({ page }) => {
  await openApp(page, { game: savedGame([]) });
  await goToPlay(page);
  await playUntilCastled(page, m => gridMove(page, m.from, m.to));

  // Coronación: desde una partida guardada con un peón en a7
  await openApp(page, { game: savedGame(PROMOTION_LINE) });
  await goToPlay(page);
  await waitTurn(page, 'w');
  await gridMove(page, 'a7', 'b8');
  const picker = page.getByRole('dialog', { name: /coronar|promote|promover/i });
  await expect(picker).toBeVisible();
  // Foco atrapado en el selector: flechas para elegir (Dama → Torre → Dama)
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('Enter');
  await expect.poll(async () => new Chess(await boardFen(page)).get('b8')).toEqual({ type: 'q', color: 'w' });
});

test('partida contra la PC con el campo de notación: enroque y coronación', async ({ page }) => {
  await openApp(page, { game: savedGame([]) });
  await goToPlay(page);
  // Notación española para las piezas, y el enroque con ceros
  const toSpanish = (san: string) => san.replace(/^N/, 'C').replace(/^B/, 'A').replace(/^O-O/, '0-0');
  await playUntilCastled(page, m => typeMove(page, toSpanish(m.san)));

  // Un error accesible: la jugada no existe
  await waitTurn(page, 'w');
  await typeMove(page, 'Dh8');
  await expect(page.getByRole('alert')).toContainText(/h8/);
  await expect(page.locator('[data-move-input]')).toHaveAttribute('aria-invalid', 'true');

  await openApp(page, { game: savedGame(PROMOTION_LINE) });
  await goToPlay(page);
  await waitTurn(page, 'w');
  await typeMove(page, 'axb8=D');
  await expect.poll(async () => new Chess(await boardFen(page)).get('b8')).toEqual({ type: 'q', color: 'w' });
});

test('el campo de notación explica la ambigüedad', async ({ page }) => {
  // Caballos en b1 y f3 pueden ir a d2: 1.Nf3 Nf6 2.d3 Nc6 (blancas mueven)
  await openApp(page, { game: { ...savedGame(['Nf3', 'Nf6', 'd3', 'Nc6']), vsComputer: false } });
  await goToPlay(page);
  await typeMove(page, 'Nd2');
  await expect(page.getByRole('alert')).toContainText(/Nbd2.*Nfd2/);
});

test('un puzzle resuelto con el teclado', async ({ page }) => {
  const puzzles = JSON.parse(fs.readFileSync(new URL('../src/puzzles.json', import.meta.url), 'utf8')) as
    { fen: string; moves: string[] }[];
  await openApp(page);
  const tab = page.getByRole('navigation', { name: /Secciones|Sections|Seções/ }).getByRole('button').nth(4);
  await tab.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.board-grid')).toBeVisible();
  // Después de la jugada del rival, buscamos el puzzle por su posición
  let puzzle: { fen: string; moves: string[] } | undefined;
  await expect.poll(async () => {
    const fen = await boardFen(page);
    puzzle = puzzles.find(p => {
      const g = new Chess(p.fen);
      const m = p.moves[0];
      g.move({ from: m.slice(0, 2), to: m.slice(2, 4), promotion: m[4] });
      return g.fen() === fen;
    });
    return !!puzzle;
  }, { timeout: 20_000 }).toBe(true);
  const orientation = new Chess(await boardFen(page)).turn();
  for (let i = 1; i < puzzle!.moves.length; i += 2) {
    const m = puzzle!.moves[i];
    await waitTurn(page, orientation);
    // Una con la grilla y otra con la notación UCI, alternadas
    if (i % 4 === 1) {
      await gridMove(page, m.slice(0, 2), m.slice(2, 4), orientation);
      if (m[4]) {
        await expect(page.getByRole('dialog', { name: /coronar|promote|promover/i })).toBeVisible();
        const idx = 'qrbn'.indexOf(m[4]);
        for (let k = 0; k < idx; k++) await page.keyboard.press('ArrowRight');
        await page.keyboard.press('Enter');
      }
    } else {
      await typeMove(page, m);
    }
  }
  await expect(page.locator('.practice-status--done')).toBeVisible({ timeout: 20_000 });
});
