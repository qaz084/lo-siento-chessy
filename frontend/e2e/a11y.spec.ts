// Accesibilidad automática con axe: todas las pantallas, en los tres idiomas,
// con contraste normal y alto. Falla con cualquier violación seria o crítica.
// (`npm run test:a11y`; queda fuera de `test:e2e` por la etiqueta @axe.)
import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { openApp, savedGame } from './helpers';

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const LANGS = ['es', 'en', 'pt'] as const;
const CONTRASTS = ['normal', 'more'] as const;

/** Botones de la barra de secciones, en orden: inicio, jugar, aperturas, profilaxis, puzzles, en línea. */
const goTo = async (page: Page, index: number) => {
  await page.locator('nav.view-tabs button').nth(index).click();
  await page.locator('.view-loading').waitFor({ state: 'detached' });
};

async function check(page: Page, where: string) {
  // Sin animaciones a medias (axe mide colores con opacidad intermedia)
  await page.waitForTimeout(400);
  const { violations } = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  const bad = violations.filter(v => v.impact === 'serious' || v.impact === 'critical');
  const report = bad.map(v => `${v.id} (${v.impact}): ${v.help}\n  ${v.nodes.slice(0, 3).map(n => `${n.target.join(" ")} :: ${n.html.slice(0, 140)}`).join("\n  ")}`);
  expect.soft(report, `${where}\n${report.join("\n")}`).toEqual([]);
}

for (const lang of LANGS) {
  for (const contrast of CONTRASTS) {
    test(`axe: todas las pantallas · ${lang} · contraste ${contrast} @axe`, async ({ page }) => {
      test.setTimeout(240_000);
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await openApp(page, {
        game: savedGame(['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'a6']),
        prefs: { 'chessy.lang': lang, 'chessy.a11y.contrast': contrast },
      });
      const where = (p: string) => `${p} · ${lang} · ${contrast}`;

      await check(page, where('Inicio'));

      await goTo(page, 1);
      await expect(page.locator('.board-grid').first()).toBeVisible();
      await check(page, where('Jugar'));

      // Revisión de la partida (análisis del motor)
      await page.locator('.board-controls .btn-labeled').first().click();
      await expect(page.locator('.review-summary')).toBeVisible({ timeout: 120_000 });
      await check(page, where('Revisión'));

      await goTo(page, 2);
      await expect(page.locator('.study-picker')).toBeVisible();
      await check(page, where('Aperturas'));

      // Repaso de aperturas: el tercer botón del selector de modo
      await page.locator('.mode-switch [role="radio"]').nth(2).click();
      await expect(page.locator('.study-panel')).toBeVisible();
      await check(page, where('Repaso de aperturas'));

      await goTo(page, 3);
      await expect(page.locator('.prophylaxis-levels')).toBeVisible();
      await check(page, where('Profilaxis'));

      await goTo(page, 4);
      await expect(page.locator('.puzzle-info')).toBeVisible();
      await check(page, where('Puzzles'));

      await goTo(page, 5);
      await expect(page.locator('.online-lobby')).toBeVisible();
      await check(page, where('En línea'));
    });
  }
}
