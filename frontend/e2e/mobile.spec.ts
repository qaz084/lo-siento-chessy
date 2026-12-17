// Celular parado: en aperturas, puzzles y profilaxis la consigna y sus botones
// se ven sin scrollear, y la apertura se elige desde la barra de arriba.
import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { openApp } from './helpers';

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

/** Barra de abajo: inicio, jugar, aperturas, profilaxis, puzzles, en línea. */
const goTo = async (page: Page, index: number) => {
  await page.locator('nav.bottom-nav button').nth(index).click();
  await page.locator('.view-loading').waitFor({ state: 'detached' });
};

async function noSeriousAxe(page: Page, where: string) {
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
  const bad = violations.filter(v => v.impact === 'serious' || v.impact === 'critical').map(v => `${v.id}: ${v.nodes[0]?.target.join(' ')}`);
  expect.soft(bad, where).toEqual([]);
}

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openApp(page, { prefs: { 'chessy.lang': 'es' } });
});

test('puzzles: la consigna y sus botones, abajo del tablero y a la vista', async ({ page }) => {
  await goTo(page, 4);
  const task = page.locator('.study-task .practice-status');
  await expect(task).toContainText(/encontrá la mejor jugada/);
  await expect(task).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole('button', { name: 'Ver la solución' })).toBeInViewport();
  // Antes que los controles en el orden de lectura
  const order = await page.evaluate(() => {
    const t = document.querySelector('.study-task')!, c = document.querySelector('.board-controls')!;
    return t.compareDocumentPosition(c) & Node.DOCUMENT_POSITION_FOLLOWING;
  });
  expect(order).toBeTruthy();

  await page.getByRole('button', { name: 'Ver la solución' }).click();
  await expect(page.getByRole('button', { name: /Siguiente puzzle/ })).toBeInViewport({ timeout: 20_000 });
  await noSeriousAxe(page, 'Puzzles');
});

test('profilaxis: el paso a resolver se ve sin scrollear; los niveles, al final', async ({ page }) => {
  await goTo(page, 3);
  await expect(page.locator('.study-task .practice-status')).toBeInViewport({ ratio: 1 });
  await expect(page.locator('.study-task')).toContainText(/Paso 1/);
  await expect(page.getByRole('radiogroup', { name: /nivel/i })).toBeAttached();
  await noSeriousAxe(page, 'Profilaxis');
});

test('aperturas: barra para elegir apertura y la explicación a la vista', async ({ page }) => {
  await goTo(page, 2);
  const toggle = page.locator('.opening-bar__toggle');
  await expect(toggle).toContainText('Italiana');
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator('.study-task .move-explainer__label')).toBeInViewport();

  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await noSeriousAxe(page, 'Aperturas, lista abierta');
  await page.getByRole('radio', { name: /Caro-Kann/ }).click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(toggle).toContainText('Caro-Kann');
  await expect(toggle).toContainText('Con negras');

  // Practicar: la consigna va antes que los controles, a la vista
  await page.getByRole('radio', { name: 'Practicar' }).click();
  await expect(page.locator('.study-task .practice-status')).toBeInViewport();
  await noSeriousAxe(page, 'Aperturas, practicar');
});
