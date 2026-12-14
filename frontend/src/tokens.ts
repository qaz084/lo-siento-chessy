// ─── Tokens de color resueltos ───────────────────────────────────────────────
// Casi todo usa los tokens de index.css directo (var(--c-good)…). Lo que no
// puede leer CSS —un SVG en data URI, por ejemplo— necesita el color ya
// resuelto: este hook lo lee con getComputedStyle y se vuelve a calcular
// cuando cambia el modo (data-cvd, data-contrast) o el contraste del sistema.
import { useSyncExternalStore } from 'react';

let version = 0;
const listeners = new Set<() => void>();
let stop: (() => void) | null = null;

function start() {
  const bump = () => { version++; listeners.forEach(l => l()); };
  const mo = new MutationObserver(bump);
  mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-cvd', 'data-contrast', 'style', 'class'] });
  const mq = window.matchMedia?.('(prefers-contrast: more)');
  mq?.addEventListener?.('change', bump);
  return () => { mo.disconnect(); mq?.removeEventListener?.('change', bump); };
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  if (!stop && typeof document !== 'undefined') stop = start();
  return () => {
    listeners.delete(cb);
    if (!listeners.size && stop) { stop(); stop = null; }
  };
}

/** Cambia cada vez que pueden haber cambiado los tokens: usalo como dependencia. */
export const useTokenVersion = () => useSyncExternalStore(subscribe, () => version, () => 0);

/** Valor actual de un token ("--cls-best" → "#84c45a"). */
export function cssToken(name: string, fallback = '#888888'): string {
  try {
    return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
  } catch { return fallback; }
}
