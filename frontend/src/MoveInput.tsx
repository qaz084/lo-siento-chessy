// ─── Campo de jugada en notación ─────────────────────────────────────────────
//
// Debajo de los controles del tablero: escribís "Nf3", "Cf3", "g1f3" u "O-O"
// y se juega en el tablero que está en pantalla (boardControl.ts), con sus
// mismas reglas (turno, PC pensando, partida terminada, premoves). Si no se
// puede, el error dice por qué (role="alert", ligado al campo).
import React, { useId, useState } from 'react';
import { Keyboard, ScanEye, CornerDownLeft } from 'lucide-react';
import { activeBoard, shortcutsOpen } from './boardControl';
import { announce } from './announce';

const MoveInput: React.FC<{ showInput?: boolean }> = ({ showInput = true }) => {
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const inputId = useId();
  const errorId = useId();
  const hintId = useId();
  const [, openShortcuts] = shortcutsOpen.use();

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const board = activeBoard();
    if (!board) return;
    const r = board.play(text);
    if (r.ok) {
      setText('');
      setError(null);
      if (r.message) announce(r.message);
    } else {
      setError(r.error);
    }
  };

  const readPosition = () => {
    const board = activeBoard();
    if (board) announce(board.describe());
  };

  return (
    <form className="move-input" onSubmit={submit} aria-label="Jugar con el teclado">
      {showInput && (
        <>
          <label htmlFor={inputId} className="sr-only">Jugada en notación</label>
          <input id={inputId} data-move-input className="move-input__field" type="text" value={text}
            onChange={e => { setText(e.target.value); if (error) setError(null); }}
            placeholder="Jugada: Nf3, Cf3, g1f3…" autoComplete="off" autoCapitalize="off"
            spellCheck={false} maxLength={12}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? `${errorId} ${hintId}` : hintId} />
          <span id={hintId} className="sr-only">
            Acepta notación en inglés (Nf3), en español (Cf3), en portugués y UCI (g1f3). Enter para jugar.
          </span>
          <button type="submit" className="btn-icon move-input__go" aria-label="Jugar" title="Jugar">
            <CornerDownLeft size={16} aria-hidden="true" />
          </button>
        </>
      )}
      <button type="button" className="btn-icon move-input__read" onClick={readPosition}
        aria-label="Leer la posición (L)" title="Leer la posición (L)">
        <ScanEye size={16} aria-hidden="true" />
      </button>
      <button type="button" className="btn-icon move-input__help" onClick={() => openShortcuts(true)}
        aria-label="Atajos de teclado (?)" title="Atajos de teclado (?)">
        <Keyboard size={16} aria-hidden="true" />
      </button>
      {error && <p id={errorId} className="move-input__error" role="alert">{error}</p>}
    </form>
  );
};

export default MoveInput;
