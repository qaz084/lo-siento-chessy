// ─── Componentes compartidos por "Jugar" y "Aperturas" ───────────────────────
import React, { useState, useEffect, useRef, useId } from 'react';
import { ChevronDown, Loader2, Send } from 'lucide-react';
import type { ChatMessage } from './api';

// ─── Collapsible ──────────────────────────────────────────────────────────────
export const Collapsible: React.FC<{
  title: React.ReactNode; defaultOpen?: boolean;
  accentBorder?: boolean; className?: string; children: React.ReactNode;
}> = ({ title, defaultOpen = true, accentBorder = false, className, children }) => {
  const [open, setOpen] = useState(defaultOpen);
  const id = useId();
  return (
    <div className={`collapsible${accentBorder ? ' collapsible--accent' : ''}${className ? ` ${className}` : ''}`}>
      <button className="collapsible__trigger" aria-expanded={open}
        aria-controls={id} onClick={() => setOpen(v => !v)}>
        <span className="collapsible__title">{title}</span>
        <ChevronDown size={14} aria-hidden="true"
          className={`collapsible__chevron${open ? ' collapsible__chevron--open' : ''}`} />
      </button>
      <div id={id} className={`collapsible__body${open ? ' collapsible__body--open' : ''}`} aria-hidden={!open}>
        {children}
      </div>
    </div>
  );
};

// ─── ChatPanel ────────────────────────────────────────────────────────────────
export const ChatPanel: React.FC<{
  log: ChatMessage[]; value: string;
  onChange: (v: string) => void; onSend: () => void; loading: boolean;
  emptyText?: string; placeholder?: string;
  title?: string; inputLabel?: string; maxLength?: number;
}> = ({
  log, value, onChange, onSend, loading,
  emptyText = 'Hacé una pregunta sobre la posición o las sugerencias del coach.',
  placeholder = '¿Por qué esa jugada? ¿Qué hago si…?',
  title = 'Chat con el coach', inputLabel = 'Pregunta al entrenador', maxLength = 500,
}) => {
  const logRef    = useRef<HTMLDivElement>(null);
  const regionId  = useId();
  const inputId   = useId();
  // Con un mensaje nuevo, el chat baja hasta el final. Solo se scrollea la caja
  // del chat: scrollIntoView movía toda la página (y el tablero quedaba fuera
  // de vista al abrir Aperturas).
  useEffect(() => {
    const el = logRef.current;
    if (el && log.length > 0) el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
  }, [log]);

  return (
    <section className="chat-panel" aria-label={title}>
      <header className="chat-panel__header">
        <span className="chat-panel__title">{title}</span>
      </header>
      <div ref={logRef} id={regionId} role="log" aria-live="polite" className="chat-panel__log">
        {log.length === 0 && <p className="chat-panel__empty">{emptyText}</p>}
        {log.map((msg, i) => (
          <div key={i} className={`chat-bubble chat-bubble--${msg.role}`}>
            <p className="chat-bubble__text">{msg.text}</p>
          </div>
        ))}
      </div>
      <div className="chat-panel__input-row">
        <label htmlFor={inputId} className="sr-only">{inputLabel}</label>
        <input id={inputId} type="text" value={value}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); onSend(); } }}
          placeholder={placeholder} disabled={loading}
          autoComplete="off" spellCheck={false} maxLength={maxLength}
          className="chat-panel__input" />
        <button onClick={onSend} disabled={loading || !value.trim()} className="chat-panel__send" aria-label="Enviar">
          {loading ? <Loader2 size={16} className="spin" aria-hidden="true" /> : <Send size={16} aria-hidden="true" />}
        </button>
      </div>
    </section>
  );
};
