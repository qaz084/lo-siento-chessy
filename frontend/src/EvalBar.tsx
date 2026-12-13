import React from 'react';
import { scoreToPawns } from './score';

/** Número corto de la barra: "+1.3", "−0.8", "M3" (sin signo: el lado lo dice el lugar). */
function barLabel(score: string, n: number): { sign: string; value: string } {
  if (score === '1-0' || score === '0-1') return { sign: '', value: score };
  if (score === '½-½') return { sign: '', value: '½' };
  if (score.startsWith('#')) return { sign: '', value: `M${Math.abs(parseInt(score.slice(1), 10))}` };
  const a = Math.abs(n);
  const value = a >= 10 ? a.toFixed(0) : a.toFixed(1);
  return { sign: n > 0 ? '+' : n < 0 ? '−' : '', value };
}

/** Texto para lectores de pantalla: "Blancas ganan por 1,3 peones". */
function spokenEval(score: string, n: number): string {
  if (score === '1-0') return 'Ganan las blancas';
  if (score === '0-1') return 'Ganan las negras';
  if (score === '½-½') return 'Tablas';
  if (score.startsWith('#')) {
    const m = parseInt(score.slice(1), 10);
    return `${m > 0 ? 'Blancas' : 'Negras'} dan mate en ${Math.abs(m)}`;
  }
  const a = Math.abs(n);
  if (a < 0.05) return 'Igualdad';
  const pawns = a.toFixed(1).replace('.', ',');
  return `${n > 0 ? 'Blancas' : 'Negras'} ganan por ${pawns} ${pawns === '1,0' ? 'peón' : 'peones'}`;
}

/**
 * Barra de evaluación vertical. `score` en perspectiva de blancas.
 * `flashKey`: cambia cuando tu última jugada perdió 2 peones o más (misma
 * detección que la reacción del coach): la barra destella en rojo.
 */
const EvalBar: React.FC<{
  score: string; loading: boolean; flipped?: boolean; hidden?: boolean; flashKey?: number | null;
}> = ({ score, loading, flipped, hidden, flashKey = null }) => {
  // Oculta (partida en curso sin ayudas): la barra queda en su lugar, vacía
  if (hidden) return <div className="eval-bar eval-bar--hidden" role="img" aria-label="Evaluación oculta durante la partida" />;
  // El relleno blanco crece desde el lado de las blancas (abajo, o arriba si el
  // tablero está dado vuelta): ventaja blanca (n > 0) → más blanco.
  const n = scoreToPawns(score);
  const whitePct = Math.max(5, Math.min(95, 50 + n * 5));
  const label = barLabel(score, n);
  // El número va en la punta del bando que gana (con igualdad, del lado blanco)
  const whiteWins = n >= 0;
  const atBottom = whiteWins !== !!flipped;
  return (
    <div role="meter" aria-label="Evaluación"
      aria-valuenow={Math.max(-10, Math.min(10, n))} aria-valuemin={-10} aria-valuemax={10}
      aria-valuetext={loading ? 'Evaluando…' : spokenEval(score, n)}
      aria-busy={loading}
      className={`eval-bar${flashKey !== null ? ' eval-bar--drop' : ''}`}>
      <div className="eval-bar__fill"
        style={{
          height: `${whitePct}%`, opacity: loading ? 0.5 : 1,
          ...(flipped ? { top: 0, bottom: 'auto' } : {}),
        }} aria-hidden="true" />
      {flashKey !== null && <div key={flashKey} className="eval-bar__flash" aria-hidden="true" />}
      <span aria-hidden="true"
        className={`eval-bar__label eval-bar__label--${atBottom ? 'bottom' : 'top'} eval-bar__label--${whiteWins ? 'on-white' : 'on-black'}`}>
        {loading ? '…' : <><span className="eval-bar__sign">{label.sign}</span>{label.value}</>}
      </span>
    </div>
  );
};

export default EvalBar;
