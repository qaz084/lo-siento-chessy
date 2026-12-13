// ─── Componentes compartidos por "Jugar" y "Aperturas" ───────────────────────
import React, { useState, useEffect, useRef, useId } from 'react';
import { ChevronDown, Loader2, Send, Square, Volume2, X } from 'lucide-react';
import type { ChatMessage } from './api';
import { announcements } from './announce';
import { useT } from './i18n';
import { toggleSpeech, useSpeakingKey, useVoiceOn } from './speech';

// ─── Announcer ────────────────────────────────────────────────────────────────
// Las dos regiones aria-live de la app (montado una sola vez, en App). Los
// mensajes llegan con announce()/useAnnounce() de announce.ts.
export const Announcer: React.FC = () => {
  const [list] = announcements.use();
  return (
    <div className="sr-only">
      <div id="announcer-polite" aria-live="polite" aria-atomic="false" aria-relevant="additions">
        {list.filter(m => m.politeness === 'polite').map(m => <p key={m.id}>{m.text}</p>)}
      </div>
      <div id="announcer-assertive" aria-live="assertive" aria-atomic="false" aria-relevant="additions">
        {list.filter(m => m.politeness === 'assertive').map(m => <p key={m.id}>{m.text}</p>)}
      </div>
    </div>
  );
};

// ─── Modal ────────────────────────────────────────────────────────────────────
// Diálogo con el foco atrapado: Tab no sale, Escape cierra y el foco vuelve a
// donde estaba al abrirlo.
const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export const Modal: React.FC<{
  title: string; onClose: () => void; children: React.ReactNode;
  className?: string; closeLabel?: string;
}> = ({ title, onClose, children, className, closeLabel: closeLabelProp }) => {
  const { t } = useT();
  const closeLabel = closeLabelProp ?? t('common.close');
  const ref = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const onCloseRef = useRef(onClose);
  useEffect(() => { onCloseRef.current = onClose; }, [onClose]);

  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    const first = ref.current?.querySelector<HTMLElement>(FOCUSABLE);
    (first ?? ref.current)?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.stopPropagation(); onCloseRef.current(); return; }
      if (e.key !== 'Tab' || !ref.current) return;
      const items = Array.from(ref.current.querySelectorAll<HTMLElement>(FOCUSABLE));
      if (items.length === 0) return;
      const i = items.indexOf(document.activeElement as HTMLElement);
      const next = e.shiftKey ? (i <= 0 ? items.length - 1 : i - 1) : (i === items.length - 1 ? 0 : i + 1);
      e.preventDefault();
      items[next].focus();
    };
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('keydown', onKey, true);
      if (prev && document.contains(prev)) prev.focus();
    };
  }, []);

  return (
    <div className="modal-backdrop" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={ref} className={`modal${className ? ` ${className}` : ''}`} role="dialog" aria-modal="true"
        aria-labelledby={titleId} tabIndex={-1}>
        <div className="modal__header">
          <h2 id={titleId} className="modal__title">{title}</h2>
          <button className="modal__close" onClick={onClose} aria-label={closeLabel} title={closeLabel}>
            <X size={16} aria-hidden="true" />
          </button>
        </div>
        <div className="modal__body">{children}</div>
      </div>
    </div>
  );
};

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
  /** Coach que "habla" los mensajes (voz del coach). Sin él, no hay botón ▶. */
  voiceCoachId?: string;
}> = ({
  log, value, onChange, onSend, loading,
  emptyText, placeholder, title, inputLabel, maxLength = 500, voiceCoachId,
}) => {
  const { t } = useT();
  const voiceOn = useVoiceOn() && !!voiceCoachId;
  const speakingKey = useSpeakingKey();
  emptyText ??= t('chat.empty');
  placeholder ??= t('chat.placeholder');
  title ??= t('chat.title');
  inputLabel ??= t('chat.inputLabel');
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
            {voiceOn && msg.role === 'coach' && (
              <button type="button" className="voice-btn chat-bubble__voice"
                onClick={() => toggleSpeech(msg.text, voiceCoachId!, `chat-${i}`)}
                aria-pressed={speakingKey === `chat-${i}`}
                aria-label={speakingKey === `chat-${i}` ? t('voice.stop') : t('voice.listenMessage')}
                title={speakingKey === `chat-${i}` ? t('voice.stop') : t('voice.listenMessage')}>
                {speakingKey === `chat-${i}` ? <Square size={12} aria-hidden="true" /> : <Volume2 size={13} aria-hidden="true" />}
              </button>
            )}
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
        <button onClick={onSend} disabled={loading || !value.trim()} className="chat-panel__send" aria-label={t('common.send')}>
          {loading ? <Loader2 size={16} className="spin" aria-hidden="true" /> : <Send size={16} aria-hidden="true" />}
        </button>
      </div>
    </section>
  );
};

/** Texto traducido con negritas marcadas como <b>…</b> (sin HTML: se arma con nodos de React). */
export const RichText: React.FC<{ text: string }> = ({ text }) => (
  <>{text.split(/<b>(.*?)<\/b>/g).map((part, i) => (i % 2 ? <strong key={i}>{part}</strong> : part))}</>
);
