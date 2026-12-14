// ─── Preferencias de accesibilidad ───────────────────────────────────────────
// Cada una en localStorage (con try/catch), con su hook y su setter, igual
// que sounds.ts y boardThemes.ts. Se eligen en el panel "Accesibilidad e
// idioma" (A11yPanel.tsx).
import { createPref, createStore } from './store';
import type { AnnounceDetail } from './speakMove';
import { BOARD_THEMES, getBoardThemeId, setBoardTheme, type BoardThemeId } from './boardThemes';

/** Detalle de los anuncios: "brief" solo la jugada; "full" también captura, jaque y reacción del coach. */
export const announceDetail = createPref<AnnounceDetail>('chessy.a11y.announce', 'full', ['brief', 'full']);
export const useAnnounceDetail = () => announceDetail.use();

/** Panel "Accesibilidad e idioma" abierto (desde el header o la tuerca). */
export const a11yPanelOpen = createStore(false);

/** Modo para daltonismo: cambia los colores con significado (ver index.css). */
export type CvdMode = 'none' | 'protan-deutan' | 'tritan';
export const cvdMode = createPref<CvdMode>('chessy.a11y.cvd', 'none', ['none', 'protan-deutan', 'tritan']);
export const useCvdMode = () => cvdMode.use();

/** Refleja una preferencia como atributo de <html> (data-cvd, data-contrast…). */
export function reflectOnRoot(attr: string, store: { get(): string; subscribe(cb: () => void): () => void }) {
  const put = () => {
    try { document.documentElement.setAttribute(attr, store.get()); } catch { /* sin DOM */ }
  };
  put();
  store.subscribe(put);
}
reflectOnRoot('data-cvd', cvdMode);

/** Alto contraste: "auto" sigue al sistema (prefers-contrast: more). */
export type ContrastMode = 'auto' | 'more' | 'normal';
export const contrastMode = createPref<ContrastMode>('chessy.a11y.contrast', 'auto', ['auto', 'more', 'normal']);
export const useContrastMode = () => contrastMode.use();

const systemMore = (() => {
  try { return window.matchMedia('(prefers-contrast: more)'); } catch { return null; }
})();
const wantsMore = () => {
  const m = contrastMode.get();
  return m === 'more' || (m === 'auto' && !!systemMore?.matches);
};
/** Si el alto contraste está activo ahora (por el usuario o por el sistema). */
export const highContrast = createStore<'more' | 'normal'>(wantsMore() ? 'more' : 'normal');
const syncContrast = () => highContrast.set(wantsMore() ? 'more' : 'normal');
contrastMode.subscribe(syncContrast);
systemMore?.addEventListener?.('change', syncContrast);
reflectOnRoot('data-contrast', highContrast);

// Con alto contraste se pasa al tablero "Alto contraste"; al salir, se vuelve
// al que estaba (salvo que el usuario haya elegido otro mientras tanto).
const THEME_BEFORE_HC = 'chessy.a11y.themeBeforeHC';
function followContrast() {
  try {
    if (highContrast.get() === 'more') {
      if (localStorage.getItem(THEME_BEFORE_HC) !== null) return; // ya se cambió antes
      localStorage.setItem(THEME_BEFORE_HC, getBoardThemeId());
      if (getBoardThemeId() !== 'alto-contraste') setBoardTheme('alto-contraste');
    } else {
      const before = localStorage.getItem(THEME_BEFORE_HC) as BoardThemeId | null;
      if (before === null) return;
      localStorage.removeItem(THEME_BEFORE_HC);
      if (getBoardThemeId() === 'alto-contraste' && BOARD_THEMES.some(t => t.id === before)) setBoardTheme(before);
    }
  } catch { /* modo privado: sin recordar el tema anterior */ }
}
followContrast();
highContrast.subscribe(followContrast);

/** Tamaño del texto: 100, 115 o 130 % (data-font-scale → --font-scale). */
export type FontScale = '100' | '115' | '130';
export const fontScale = createPref<FontScale>('chessy.a11y.fontScale', '100', ['100', '115', '130']);
export const useFontScale = () => fontScale.use();
reflectOnRoot('data-font-scale', fontScale);
