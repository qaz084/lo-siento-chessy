// ─── Reloj visible de un jugador ─────────────────────────────────────────────
// Solo este componente se re-renderiza mientras corre el tiempo.
import React, { memo, useEffect, useRef, useState } from 'react';
import { formatClock } from './clock';
import { announce } from './announce';
import { t } from './i18n';

interface Props {
  remainingMs: number;   // sin contar el tramo en curso
  since: number;         // performance.now() en que arrancó el tramo
  running: boolean;
  label: string;         // "Tu reloj" / "Reloj de la computadora"
  lowMs: number;         // por debajo de esto se pinta en rojo
  /** Avisar al lector de pantalla cuando quedan 10 s y después cada 5 (tu reloj). */
  announceLow?: boolean;
}

const ChessClock: React.FC<Props> = ({ remainingMs, since, running, label, lowMs, announceLow = false }) => {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    if (!running) return;
    const tick = () => setNow(performance.now());
    const id = setInterval(tick, 100);
    tick();
    return () => clearInterval(id);
  }, [running, since]);

  const left = running && now !== null ? Math.max(0, remainingMs - (now - since)) : remainingMs;
  const text = formatClock(left);

  // Quedan 10 segundos, y después cada 5: aviso crítico (una vez por umbral)
  const seconds = Math.ceil(left / 1000);
  const warnedRef = useRef<number | null>(null);
  useEffect(() => {
    if (!announceLow || !running) return;
    if (seconds > 10) { warnedRef.current = null; return; }
    const mark = seconds === 10 ? 10 : seconds > 0 && seconds % 5 === 0 ? seconds : null;
    if (mark !== null && warnedRef.current !== mark) {
      warnedRef.current = mark;
      announce(t('clock.secondsLeft', { count: mark }), { assertive: true });
    }
  }, [seconds, announceLow, running]);
  return (
    <div className={`chess-clock${running ? ' chess-clock--running' : ''}${left <= lowMs ? ' chess-clock--low' : ''}`}
      role="timer" aria-label={`${label}: ${text}`}>
      {text}
    </div>
  );
};

export default memo(ChessClock);
