// Voz del coach: lectura automática de la reacción, botón ▶ y cortes.
// La Web Speech API se reemplaza por un doble que anota lo que se dice (en
// CI no hay voces ni audio).
import { test, expect, type Page } from '@playwright/test';
import { openApp, savedGame, typeMove, waitTurn } from './helpers';

async function fakeSpeech(page: Page) {
  await page.addInitScript(() => {
    const log: { text: string; lang: string; pitch: number; rate: number }[] = [];
    let cancels = 0;
    let current: { onend?: () => void } | null = null;
    class Utterance {
      text: string; lang = ''; pitch = 1; rate = 1; voice: unknown = null;
      onend?: () => void; onerror?: () => void;
      constructor(text: string) { this.text = text; }
    }
    const synth = {
      speak(u: Utterance) { log.push({ text: u.text, lang: u.lang, pitch: u.pitch, rate: u.rate }); current = u; },
      cancel() { cancels++; const c = current; current = null; c?.onend?.(); },
      getVoices: () => [{ lang: 'es-AR', name: 'Prueba', localService: true, default: true }],
      addEventListener() {},
    };
    Object.defineProperty(window, 'speechSynthesis', { value: synth, configurable: true });
    Object.defineProperty(window, 'SpeechSynthesisUtterance', { value: Utterance, configurable: true });
    Object.assign(window, { __speech: { log, cancels: () => cancels } });
  });
}

const spoken = (page: Page) => page.evaluate(() => (window as unknown as { __speech: { log: { text: string }[] } }).__speech.log.map(l => l.text));
/** Deja sonando el globo (puede estar sonando ya: una reacción nueva se lee sola). */
async function ensurePlaying(page: Page) {
  const play = page.locator('.coach-presence__voice');
  if ((await play.getAttribute('aria-pressed')) !== 'true') await play.click();
  await expect(play).toHaveAttribute('aria-pressed', 'true');
}
const cancels = (page: Page) => page.evaluate(() => (window as unknown as { __speech: { cancels: () => number } }).__speech.cancels());

test('apagada por defecto: sin botones de voz', async ({ page }) => {
  await fakeSpeech(page);
  await openApp(page, { game: savedGame([]) });
  await page.getByRole('navigation', { name: 'Secciones' }).getByRole('button', { name: 'Jugar' }).click();
  await typeMove(page, 'e4');
  await expect(page.locator('.coach-presence__text')).not.toBeEmpty();
  await expect(page.locator('.voice-btn')).toHaveCount(0);
  expect(await spoken(page)).toEqual([]);
});

test('prendida: lee sola la reacción, ▶ la repite y Escape la corta', async ({ page }) => {
  await fakeSpeech(page);
  await openApp(page, { game: savedGame([]), prefs: { 'chessy.a11y.announce': 'brief' } });
  // Se prende desde el panel, con el teclado
  await page.getByRole('button', { name: 'Accesibilidad e idioma' }).click();
  const voice = page.getByRole('switch', { name: 'Leer en voz alta' });
  await voice.focus();
  await page.keyboard.press('Space');
  await expect(voice).toBeChecked();
  await expect(page.getByRole('switch', { name: 'Leer solas las reacciones cortas' })).toBeChecked();
  await page.keyboard.press('Escape'); // cierra el panel
  await page.getByRole('navigation', { name: 'Secciones' }).getByRole('button', { name: 'Jugar' }).click();

  await typeMove(page, 'e4');
  // La reacción a la jugada se lee sola, con la voz en español
  await expect.poll(async () => (await spoken(page)).length, { timeout: 60_000 }).toBeGreaterThan(0);
  const reaction = await page.locator('.coach-presence__text').textContent();
  expect((await spoken(page))[0]).toBe(reaction);
  const first = await page.evaluate(() => (window as unknown as { __speech: { log: { lang: string; pitch: number }[] } }).__speech.log[0]);
  expect(first.lang).toBe('es-AR');

  // Mientras lee, el botón del globo es "Detener"; Escape corta la voz
  const play = page.locator('.coach-presence__voice');
  await expect(play).toHaveAttribute('aria-pressed', 'true');
  await expect(play).toHaveAccessibleName('Detener la voz');
  const before = await cancels(page);
  await page.keyboard.press('Escape');
  await expect(play).toHaveAttribute('aria-pressed', 'false');
  await expect(play).toHaveAccessibleName(/^Escuchar a /);
  expect(await cancels(page)).toBeGreaterThan(before);

  // ▶ vuelve a leer la reacción
  const count = (await spoken(page)).length;
  await play.click();
  await expect(play).toHaveAttribute('aria-pressed', 'true');
  expect((await spoken(page)).length).toBe(count + 1);
  // Mover corta la voz
  await waitTurn(page, 'w');
  await ensurePlaying(page);
  const beforeMove = await cancels(page);
  await typeMove(page, 'd4');
  await expect.poll(() => cancels(page)).toBeGreaterThan(beforeMove);

  // Cambiar de sección también la corta
  await waitTurn(page, 'w');
  await ensurePlaying(page);
  const beforeNav = await cancels(page);
  await page.getByRole('navigation', { name: 'Secciones' }).getByRole('button', { name: 'Aperturas' }).click();
  expect(await cancels(page)).toBeGreaterThan(beforeNav);
});

test('con anuncios "Completo" ofrece no leer dos veces', async ({ page }) => {
  await fakeSpeech(page);
  await openApp(page, { prefs: { 'chessy.a11y.coachVoice': 'on', 'chessy.a11y.announce': 'full' } });
  await page.getByRole('button', { name: 'Accesibilidad e idioma' }).click();
  const off = page.getByRole('button', { name: 'Desactivar la lectura automática' });
  await expect(off).toBeVisible();
  await off.click();
  await expect(page.getByRole('switch', { name: 'Leer solas las reacciones cortas' })).not.toBeChecked();
  await expect(off).toHaveCount(0);
});

test('sin Web Speech no se ofrece la voz', async ({ page }) => {
  await page.addInitScript(() => { delete (window as unknown as { speechSynthesis?: unknown }).speechSynthesis; });
  await openApp(page);
  await page.getByRole('button', { name: 'Accesibilidad e idioma' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page.getByText('Voz del coach')).toHaveCount(0);
});
