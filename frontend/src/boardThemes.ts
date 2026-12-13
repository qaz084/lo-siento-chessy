// ─── Temas del tablero ──────────────────────────────────────────────────────
//
// Colores de casillas y resaltados. El tema elegido vale para todos los
// tableros de la app y se guarda en localStorage (como el sonido).
// El contraste se controla en backend/test/boardThemes.test.ts:
// las piezas negras (#000) contra las dos casillas y las blancas (#fff)
// contra la casilla oscura tienen que llegar a 3:1 (WCAG, elementos gráficos).
// Las blancas sobre casilla clara se leen por su contorno negro.
import { useSyncExternalStore } from 'react';

export type BoardThemeId = 'pizarra' | 'clasico' | 'madera' | 'alto-contraste';

export interface BoardTheme {
  id: BoardThemeId;
  name: string;
  light: string;
  dark: string;
  lastMove: string;
  selected: string;
  check: string;
  /**
   * Foco del teclado en la grilla accesible: un aro de 3 px (`focus`) con un
   * borde interior (`focusInner`) de luminancia opuesta, así uno de los dos
   * contrasta ≥ 3:1 con cualquier casilla del tema (ver el test).
   */
  focus: string;
  focusInner: string;
  /** Reservado para temas que se desbloquean (todavía sin lógica). */
  locked?: boolean;
}

export const BOARD_THEMES: BoardTheme[] = [
  {
    id: 'pizarra', name: 'Pizarra',
    // La oscura, más clara que antes (#334155): las negras no se perdían
    light: '#b4c0d0', dark: '#5b6e8f',
    lastMove: 'rgba(201, 168, 76, 0.5)', selected: 'rgba(201, 168, 76, 0.7)', check: 'rgba(239, 68, 68, 0.9)',
    focus: '#fde047', focusInner: '#0b1220',
  },
  {
    id: 'clasico', name: 'Clásico',
    light: '#eeeed2', dark: '#769656',
    lastMove: 'rgba(246, 246, 105, 0.6)', selected: 'rgba(186, 202, 68, 0.85)', check: 'rgba(239, 68, 68, 0.9)',
    focus: '#1e3a8a', focusInner: '#ffffff',
  },
  {
    id: 'madera', name: 'Madera',
    light: '#f0d9b5', dark: '#b58863',
    lastMove: 'rgba(205, 210, 106, 0.6)', selected: 'rgba(170, 162, 58, 0.8)', check: 'rgba(220, 38, 38, 0.9)',
    focus: '#1e3a8a', focusInner: '#ffffff',
  },
  {
    id: 'alto-contraste', name: 'Alto contraste',
    light: '#ffffff', dark: '#4b7399',
    lastMove: 'rgba(250, 204, 21, 0.75)', selected: 'rgba(34, 211, 238, 0.75)', check: 'rgba(220, 38, 38, 1)',
    focus: '#000000', focusInner: '#facc15',
  },
];

export const DEFAULT_BOARD_THEME: BoardThemeId = 'pizarra';

export const boardThemeById = (id: string): BoardTheme =>
  BOARD_THEMES.find(t => t.id === id) ?? BOARD_THEMES[0];

// ─── Contraste WCAG ─────────────────────────────────────────────────────────
const channel = (v: number) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
export function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map(i => channel(parseInt(hex.slice(i, i + 2), 16) / 255));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
export function contrastRatio(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

// ─── Tema elegido (compartido por todos los tableros) ───────────────────────
const STORAGE_KEY = 'chess-board-theme';
let current: BoardThemeId = (() => {
  try {
    const v = localStorage.getItem(STORAGE_KEY);
    return v && BOARD_THEMES.some(t => t.id === v) ? v as BoardThemeId : DEFAULT_BOARD_THEME;
  } catch { return DEFAULT_BOARD_THEME; }
})();
const listeners = new Set<() => void>();

export function setBoardTheme(id: BoardThemeId) {
  current = id;
  try { localStorage.setItem(STORAGE_KEY, id); } catch { /* modo privado */ }
  listeners.forEach(l => l());
}

export function useBoardTheme(): [BoardTheme, (id: BoardThemeId) => void] {
  const id = useSyncExternalStore(
    cb => { listeners.add(cb); return () => listeners.delete(cb); },
    () => current,
  );
  return [boardThemeById(id), setBoardTheme];
}
