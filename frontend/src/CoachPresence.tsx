// ─── El coach, pegado al tablero ─────────────────────────────────────────────
//
// Avatar con una expresión (color del aro, distintivo y una micro-animación)
// y un globo con una frase corta. La reacción a tu jugada sale al instante
// (coachReactions.ts); la explicación larga del LLM queda en el panel.
import React, { useEffect, useRef } from 'react';
import { Square, Volume2 } from 'lucide-react';
import { CLASS_INFO } from './review';
import { useAnnounce } from './announce';
import { useAnnounceDetail } from './a11yPrefs';
import { useT } from './i18n';
import { autoRead, speakCoach, toggleSpeech, useSpeakingKey, useVoiceOn } from './speech';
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
  /** Antes del anuncio de la reacción (p. ej. "Sobre tu jugada Cf3: "). */
  announcePrefix?: string;
}

/** Ánimo en palabras para lectores de pantalla: coach.mood.* (atento, contento…). */
const moodLabel = (t: (k: string) => string, mood: CoachMood) => t(`coach.mood.${mood}`);

const CoachPresence: React.FC<CoachPresenceProps> = ({
  coach, mood, cls, text, reactionKey, hasFullText, onShowFull, busy, announcePrefix = '',
}) => {
  // La reacción se anuncia por el Announcer (después de la jugada, nunca
  // junto con ella) y solo con el detalle "Completo". Sin aria-live propio:
  // así no se lee dos veces.
  const { t } = useT();
  const say = useAnnounce();
  const voiceOn = useVoiceOn();
  const speaking = useSpeakingKey() === 'presence';
  const [detail] = useAnnounceDetail();
  const lastKey = useRef(reactionKey);
  useEffect(() => {
    if (reactionKey === lastKey.current) return;
    lastKey.current = reactionKey;
    if (reactionKey === 0 || !text) return;
    // La voz lee sola solo estas frases cortas (las explicaciones, con ▶)
    if (autoRead.get() === 'on') speakCoach(text, coach.id, 'presence');
    if (detail !== 'full') return;
    say(`${announcePrefix}${coach.label}${cls ? ` (${CLASS_INFO[cls].name})` : ''}: ${text}`);
  }, [reactionKey, detail, text, coach.id, coach.label, cls, announcePrefix, say]);
  const info = cls ? CLASS_INFO[cls] : null;
  const motion = mood === 'preocupado' || mood === 'horrorizado' ? 'shake'
    : mood === 'contento' || mood === 'sorprendido' ? 'bounce' : null;
  return (
    <section className={`coach-presence coach-presence--${mood}`} aria-label={t('coach.presence.label', { name: coach.label })}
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
          <span className="sr-only"> ({moodLabel(t, mood)})</span>
          {info && <span className="coach-presence__class" style={{ color: info.color }}>{info.name}</span>}
        </p>
        {/* Se anuncia por el Announcer: "El Estratega (Error grave): ¡Uy! Eso regala la dama" */}
        <p className="coach-presence__text">{text}</p>
        {voiceOn && text && (
          <button type="button" className="voice-btn coach-presence__voice" onClick={() => toggleSpeech(text, coach.id, 'presence')}
            aria-label={speaking ? t('voice.stop') : t('voice.listen', { name: coach.label })} aria-pressed={speaking}
            title={speaking ? t('voice.stop') : t('voice.listen', { name: coach.label })}>
            {speaking ? <Square size={13} aria-hidden="true" /> : <Volume2 size={14} aria-hidden="true" />}
          </button>
        )}
        {(hasFullText || busy) && onShowFull && (
          <button type="button" className="coach-presence__more" onClick={onShowFull} disabled={!hasFullText}>
            {busy && !hasFullText ? t('coach.presence.writing') : t('coach.presence.more')}
          </button>
        )}
      </div>
    </section>
  );
};

export default CoachPresence;
