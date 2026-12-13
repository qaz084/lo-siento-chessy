// ─── Atajos de teclado ───────────────────────────────────────────────────────
//
//   /  enfoca el campo de jugada        B  enfoca el tablero
//   L  lee la posición                  ?  abre esta ayuda
//
// Se ignoran mientras escribís (inputs, textareas, el chat) y dentro de un
// diálogo. Montado una sola vez, en App.
import React, { useEffect } from 'react';
import { activeBoard, focusMoveInput, shortcutsOpen } from './boardControl';
import { announce } from './announce';
import { Modal } from './ui';

const TYPING = 'input, textarea, select, [contenteditable="true"], [role="dialog"]';

const SHORTCUTS: { keys: string[]; text: string }[] = [
  { keys: ['/'], text: 'Escribir una jugada en notación (Nf3, Cf3, g1f3, O-O).' },
  { keys: ['B'], text: 'Ir al tablero.' },
  { keys: ['L'], text: 'Leer la posición: piezas, turno, jaque y material.' },
  { keys: ['?'], text: 'Abrir esta ayuda.' },
  { keys: ['←', '→', '↑', '↓'], text: 'En el tablero: moverse por las casillas (respetan la orientación).' },
  { keys: ['Enter', 'Espacio'], text: 'En el tablero: elegir una pieza y después la casilla de destino.' },
  { keys: ['Esc'], text: 'Cancelar la selección, el premove o la coronación.' },
  { keys: ['Inicio', 'Fin'], text: 'En el tablero: primera y última casilla de la fila. Fuera del tablero: primera y última jugada.' },
  { keys: ['←', '→'], text: 'Fuera del tablero: jugada anterior y siguiente.' },
];

const KeyboardShortcuts: React.FC = () => {
  const [open, setOpen] = shortcutsOpen.use();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t?.closest(TYPING)) return;
      const k = e.key;
      if (k === '?') { e.preventDefault(); shortcutsOpen.set(true); return; }
      if (k === '/') { if (focusMoveInput()) e.preventDefault(); return; }
      if (k === 'b' || k === 'B') {
        const board = activeBoard();
        if (board) { e.preventDefault(); board.focus(); }
        return;
      }
      if (k === 'l' || k === 'L') {
        const board = activeBoard();
        if (board) { e.preventDefault(); announce(board.describe()); }
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  if (!open) return null;
  return (
    <Modal title="Atajos de teclado" onClose={() => setOpen(false)} className="shortcuts-modal">
      <dl className="shortcuts">
        {SHORTCUTS.map((s, i) => (
          <div key={i} className="shortcuts__row">
            <dt>{s.keys.map((k, j) => <kbd key={j}>{k}</kbd>)}</dt>
            <dd>{s.text}</dd>
          </div>
        ))}
      </dl>
    </Modal>
  );
};

export default KeyboardShortcuts;
