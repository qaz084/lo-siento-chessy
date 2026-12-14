// ─── El tablero activo, para el teclado ──────────────────────────────────────
//
// Cada <Board> interactivo se registra acá. Así el campo de jugada, el atajo
// "B" (enfocar el tablero) y "L" (leer la posición) hablan con el tablero que
// está en pantalla, sin que cada vista tenga que pasarle nada.
import { createStore } from './store';

export type PlayResult = { ok: true; message?: string } | { ok: false; error: string };

export interface BoardHandle {
  /** Se puede mover (tiene onMove). Los tableros de solo mirar quedan detrás. */
  interactive: boolean;
  /** Lleva el foco a la grilla accesible. */
  focus(): void;
  /** La posición en palabras. */
  describe(): string;
  /** Juega una jugada escrita a mano (SAN, notación española/portuguesa o UCI). */
  play(text: string): PlayResult;
}

const boards: BoardHandle[] = [];

export function registerBoard(h: BoardHandle): () => void {
  boards.push(h);
  return () => {
    const i = boards.indexOf(h);
    if (i >= 0) boards.splice(i, 1);
  };
}

/** El último tablero interactivo montado (o, si no hay, el último). */
export function activeBoard(): BoardHandle | null {
  for (let i = boards.length - 1; i >= 0; i--) if (boards[i].interactive) return boards[i];
  return boards[boards.length - 1] ?? null;
}

/** Diálogo de ayuda con los atajos de teclado (lo abre "?" o el botón). */
export const shortcutsOpen = createStore(false);

/** Campo de jugada visible (para el atajo "/"). */
export function focusMoveInput(): boolean {
  const el = document.querySelector<HTMLInputElement>('[data-move-input]');
  if (!el) return false;
  el.focus();
  return true;
}
