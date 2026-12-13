// ─── Preferencias de accesibilidad ───────────────────────────────────────────
// Cada una en localStorage (con try/catch), con su hook y su setter, igual
// que sounds.ts y boardThemes.ts. Se eligen en el panel "Accesibilidad e
// idioma" (A11yPanel.tsx).
import { createPref, createStore } from './store';
import type { AnnounceDetail } from './speakMove';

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
