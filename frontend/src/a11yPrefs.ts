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
