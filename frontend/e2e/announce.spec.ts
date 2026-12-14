// Anuncios para lectores de pantalla: la jugada de la PC llega a la región
// aria-live, en orden (primero tu jugada, después la de la computadora).
import { test, expect } from '@playwright/test';
import { openApp, savedGame, typeMove, waitTurn } from './helpers';

test('al mover la PC, la jugada aparece en la región aria-live', async ({ page }) => {
  await openApp(page, { game: savedGame([]) });
  await page.getByRole('navigation', { name: /Secciones|Sections|Seções/ }).getByRole('button').nth(1).click();
  const polite = page.locator('#announcer-polite');
  await typeMove(page, 'e4');
  await expect(polite).toContainText(/Jugaste peón de e2 a e4|You played/);
  await waitTurn(page, 'w');
  await expect(polite).toContainText(/La computadora (jugó|capturó)|computadora: enroque|The computer/);
  // Orden: tu jugada antes que la de la PC
  const texts = await polite.locator('p').allTextContents();
  const mine = texts.findIndex(t => /Jugaste/.test(t));
  const pc = texts.findIndex(t => /computadora/i.test(t));
  expect(mine).toBeGreaterThanOrEqual(0);
  expect(pc).toBeGreaterThan(mine);
});

test('detalle breve: solo la jugada', async ({ page }) => {
  await openApp(page, { game: savedGame([]), prefs: { 'chessy.a11y.announce': 'brief' } });
  await page.getByRole('navigation', { name: /Secciones|Sections|Seções/ }).getByRole('button').nth(1).click();
  await typeMove(page, 'Nf3');
  await expect(page.locator('#announcer-polite')).toContainText('Vos: caballo a f3');
});
