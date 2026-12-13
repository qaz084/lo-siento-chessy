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
import { useT } from './i18n';

const MoveInput: React.FC<{ showInput?: boolean }> = ({ showInput = true }) => {
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const inputId = useId();
  const errorId = useId();
  const hintId = useId();
  const [, openShortcuts] = shortcutsOpen.use();
  const { t } = useT();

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
    <form className="move-input" onSubmit={submit} aria-label={t('board.input.form')}>
      {showInput && (
        <>
          <label htmlFor={inputId} className="sr-only">{t('board.input.label')}</label>
          <input id={inputId} data-move-input className="move-input__field" type="text" value={text}
            onChange={e => { setText(e.target.value); if (error) setError(null); }}
            placeholder={t('board.input.placeholder')} autoComplete="off" autoCapitalize="off"
            spellCheck={false} maxLength={12}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? `${errorId} ${hintId}` : hintId} />
          <span id={hintId} className="sr-only">
            {t('board.input.hint')}
          </span>
          <button type="submit" className="btn-icon move-input__go" aria-label={t('board.input.play')} title={t('board.input.play')}>
            <CornerDownLeft size={16} aria-hidden="true" />
          </button>
        </>
      )}
      <button type="button" className="btn-icon move-input__read" onClick={readPosition}
        aria-label={t('board.input.read')} title={t('board.input.read')}>
        <ScanEye size={16} aria-hidden="true" />
      </button>
      <button type="button" className="btn-icon move-input__help" onClick={() => openShortcuts(true)}
        aria-label={t('board.input.shortcuts')} title={t('board.input.shortcuts')}>
        <Keyboard size={16} aria-hidden="true" />
      </button>
      {error && <p id={errorId} className="move-input__error" role="alert">{error}</p>}
    </form>
  );
};

export default MoveInput;
