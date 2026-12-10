// ─── Reloj visible de un jugador ─────────────────────────────────────────────
// Solo este componente se re-renderiza mientras corre el tiempo.
import React, { memo, useEffect, useState } from 'react';
import { formatClock } from './clock';

interface Props {
  remainingMs: number;   // sin contar el tramo en curso
  since: number;         // performance.now() en que arrancó el tramo
  running: boolean;
  label: string;         // "Tu reloj" / "Reloj de la computadora"
  lowMs: number;         // por debajo de esto se pinta en rojo
}

const ChessClock: React.FC<Props> = ({ remainingMs, since, running, label, lowMs }) => {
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
  return (
    <div className={`chess-clock${running ? ' chess-clock--running' : ''}${left <= lowMs ? ' chess-clock--low' : ''}`}
      role="timer" aria-label={`${label}: ${text}`}>
      {text}
    </div>
  );
};

export default memo(ChessClock);
