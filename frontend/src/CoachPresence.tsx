// ─── El coach, pegado al tablero ─────────────────────────────────────────────
//
// Avatar con una expresión (color del aro, distintivo y una micro-animación)
// y un globo con una frase corta. La reacción a tu jugada sale al instante
// (coachReactions.ts); la explicación larga del LLM queda en el panel.
import React from 'react';
import { CLASS_INFO } from './review';
import type { CoachInfo } from './coaches';
import type { CoachMood, LiveClass } from './coachReactions';

export interface CoachPresenceProps {
  coach: CoachInfo;
  mood: CoachMood;
  /** Clase de la última jugada (para el distintivo), si hay reacción. */
  cls: LiveClass | null;
  text: string;
  /** Cambia con cada reacción nueva: vuelve a disparar la animación. */
  reactionKey: number;
  /** Hay explicación larga del coach para leer. */
  hasFullText?: boolean;
  onShowFull?: () => void;
  /** Pensando (el coach está escribiendo la explicación larga). */
  busy?: boolean;
}

const MOOD_LABEL: Record<CoachMood, string> = {
  neutral: 'atento', contento: 'contento', sorprendido: 'sorprendido',
  preocupado: 'preocupado', horrorizado: 'horrorizado',
};

const CoachPresence: React.FC<CoachPresenceProps> = ({
  coach, mood, cls, text, reactionKey, hasFullText, onShowFull, busy,
}) => {
  const info = cls ? CLASS_INFO[cls] : null;
  const motion = mood === 'preocupado' || mood === 'horrorizado' ? 'shake'
    : mood === 'contento' || mood === 'sorprendido' ? 'bounce' : null;
  return (
    <section className={`coach-presence coach-presence--${mood}`} aria-label={`Tu coach, ${coach.label}`}
      style={info ? { '--coach-ring': info.color } as React.CSSProperties : undefined}>
      <div key={reactionKey} className={`coach-presence__avatar${motion ? ` coach-presence__avatar--${motion}` : ''}`}>
        <img src={coach.avatar} alt="" aria-hidden="true" width={60} height={60} />
        {info && (
          <span className="coach-presence__badge" aria-hidden="true" style={{ background: info.color }}>
            {info.symbol}
          </span>
        )}
      </div>
      <div className="coach-presence__bubble">
        <p className="coach-presence__name">
          {coach.label}
          <span className="sr-only"> ({MOOD_LABEL[mood]})</span>
          {info && <span className="coach-presence__class" style={{ color: info.color }}>{info.name}</span>}
        </p>
        {/* Se anuncia completo: "El Estratega: ¡Uy! Eso regala la dama" */}
        <p className="coach-presence__text" aria-live="polite" aria-atomic="true">
          <span className="sr-only">{coach.label}: </span>{text}
        </p>
        {(hasFullText || busy) && onShowFull && (
          <button type="button" className="coach-presence__more" onClick={onShowFull} disabled={!hasFullText}>
            {busy && !hasFullText ? 'Escribiendo la explicación…' : 'Ver explicación completa'}
          </button>
        )}
      </div>
    </section>
  );
};

export default CoachPresence;
