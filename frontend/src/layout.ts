// ─── Cortes de pantalla compartidos (los mismos que usa index.css) ───────────
import { useCallback, useSyncExternalStore } from 'react';

/** Tablero + panel lateral en dos columnas (escritorio, tablet, celular acostado). */
export const TWO_COLUMNS_QUERY = '(min-width: 860px), (min-width: 640px) and (orientation: landscape)';
/** Tres columnas: lugar para una columna extra a la izquierda del tablero. */
export const WIDE_QUERY = '(min-width: 1180px)';

export function useMediaQuery(query: string): boolean {
  const subscribe = useCallback((onChange: () => void) => {
    const mql = window.matchMedia(query);
    mql.addEventListener('change', onChange);
    return () => mql.removeEventListener('change', onChange);
  }, [query]);
  return useSyncExternalStore(subscribe, () => window.matchMedia(query).matches);
}
