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
import { useT } from './i18n';

const TYPING = 'input, textarea, select, [contenteditable="true"], [role="dialog"]';

// Teclas (las que tienen nombre se traducen: "a11y.keys.*") y su explicación
const SHORTCUTS: { keys: string[]; text: string }[] = [
  { keys: ['/'], text: 'notation' },
  { keys: ['B'], text: 'board' },
  { keys: ['L'], text: 'read' },
  { keys: ['?'], text: 'help' },
  { keys: ['←', '→', '↑', '↓'], text: 'arrows' },
  { keys: ['Enter', 'a11y.keys.space'], text: 'select' },
  { keys: ['Esc'], text: 'escape' },
  { keys: ['a11y.keys.home', 'a11y.keys.end'], text: 'homeEnd' },
  { keys: ['←', '→'], text: 'history' },
];

const KeyboardShortcuts: React.FC = () => {
  const [open, setOpen] = shortcutsOpen.use();
  const { t } = useT();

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
    <Modal title={t('a11y.shortcuts.title')} onClose={() => setOpen(false)} className="shortcuts-modal">
      <dl className="shortcuts">
        {SHORTCUTS.map((s, i) => (
          <div key={i} className="shortcuts__row">
            <dt>{s.keys.map((k, j) => <kbd key={j}>{k.startsWith('a11y.') ? t(k) : k}</kbd>)}</dt>
            <dd>{t(`a11y.shortcuts.${s.text}`)}</dd>
          </div>
        ))}
      </dl>
    </Modal>
  );
};

export default KeyboardShortcuts;
