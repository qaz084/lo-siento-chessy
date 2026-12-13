import React from 'react';
import { scoreToPawns } from './score';

/** Barra de evaluación vertical. `score` en perspectiva de blancas. */
const EvalBar: React.FC<{ score: string; loading: boolean; flipped?: boolean; hidden?: boolean }> = ({ score, loading, flipped, hidden }) => {
  // Oculta (partida en curso sin ayudas): la barra queda en su lugar, vacía
  if (hidden) return <div className="eval-bar eval-bar--hidden" aria-label="Evaluación oculta durante la partida" />;
  // El relleno blanco crece desde el lado de las blancas (abajo, o arriba si el
  // tablero está dado vuelta): ventaja blanca (n > 0) → más blanco.
  const n = scoreToPawns(score);
  const whitePct = Math.max(5, Math.min(95, 50 + n * 5));
  return (
    <div role="meter" aria-label={`Evaluación: ${score}`}
      aria-valuenow={Math.max(-10, Math.min(10, n))} aria-valuemin={-10} aria-valuemax={10} className="eval-bar">
      <div className="eval-bar__fill"
        style={{
          height: `${whitePct}%`, opacity: loading ? 0.5 : 1,
          ...(flipped ? { top: 0, bottom: 'auto' } : {}),
        }} aria-hidden="true" />
      <span className="eval-bar__label" aria-hidden="true">{loading ? '…' : score}</span>
    </div>
  );
};

export default EvalBar;
