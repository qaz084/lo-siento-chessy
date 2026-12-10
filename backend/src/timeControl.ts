// ─── Partidas con reloj ──────────────────────────────────────────────────────
// - Cuánto puede pensar el bot sin perder por tiempo.
// - Resumen de cómo usó el reloj el jugador, para el repaso del coach.
import { Chess } from 'chess.js';
import type { Color } from './validation.js';

export interface TimeControl { base: number; inc: number; } // segundos

/** Valida "base + incremento" (de 30 s a 3 h; incremento hasta 60 s). */
export function parseTimeControl(input: unknown): TimeControl | null {
  if (!input || typeof input !== 'object') return null;
  const { base, inc } = input as Record<string, unknown>;
  if (typeof base !== 'number' || typeof inc !== 'number') return null;
  if (!Number.isFinite(base) || !Number.isFinite(inc)) return null;
  if (base < 30 || base > 10_800 || inc < 0 || inc > 60) return null;
  return { base: Math.round(base), inc: Math.round(inc) };
}

export const formatTimeControl = (tc: TimeControl) =>
  `${tc.base % 60 === 0 ? tc.base / 60 : (tc.base / 60).toFixed(1)}+${tc.inc}`;

/**
 * Tiempo máximo de búsqueda del bot (ms): ~1/30 de lo que le queda más casi
 * todo el incremento, dejando margen para la red y la animación.
 */
export function botThinkMs(timeLeftMs: number, incMs: number): number {
  const budget = timeLeftMs / 30 + incMs * 0.7 - 300;
  return Math.max(50, Math.min(timeLeftMs * 0.25, budget));
}

/** Puntaje de Stockfish (perspectiva blancas) → peones para `color`. */
function pawnsFor(score: string | null, color: Color): number | null {
  if (!score) return null;
  let n: number;
  if (score.startsWith('#')) n = parseInt(score.slice(1), 10) > 0 ? 20 : -20;
  else if (score === '1-0') n = 20;
  else if (score === '0-1') n = -20;
  else n = parseFloat(score);
  if (!Number.isFinite(n)) return null;
  return color === 'w' ? n : -n;
}

export interface ReviewInput {
  moves: string[];            // SAN desde la posición inicial
  times: number[];            // ms usados en cada jugada (mismo índice que moves)
  evals: (string | null)[];   // evaluación después de cada jugada (blancas)
  playerColor: Color;
  tc: TimeControl;
  flagged: Color | null;      // a quién se le acabó el tiempo (si pasó)
}

/** Valida y alinea los datos del repaso. null si las jugadas no son legales. */
export function parseReviewInput(body: any, playerColor: Color, tc: TimeControl): ReviewInput | null {
  const raw = body?.moves;
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > 600) return null;
  const g = new Chess();
  const moves: string[] = [];
  for (const san of raw) {
    if (typeof san !== 'string' || san.length > 10) return null;
    try { moves.push(g.move(san).san); } catch { return null; }
  }
  const times = moves.map((_, i) => {
    const t = Array.isArray(body?.times) ? body.times[i] : null;
    return typeof t === 'number' && Number.isFinite(t) && t >= 0 ? Math.min(t, tc.base * 1000 * 2) : 0;
  });
  const evals = moves.map((_, i) => {
    const e = Array.isArray(body?.evals) ? body.evals[i] : null;
    return typeof e === 'string' && /^(#-?\d{1,3}|-?\d{1,3}(\.\d)?|1-0|0-1)$/.test(e) ? e : null;
  });
  const flagged = body?.flagged === 'w' || body?.flagged === 'b' ? body.flagged : null;
  return { moves, times, evals, playerColor, tc, flagged };
}

const secs = (ms: number) => `${(ms / 1000).toFixed(ms < 10_000 ? 1 : 0)} s`;
const moveLabel = (i: number, san: string) => `${Math.floor(i / 2) + 1}${i % 2 === 0 ? '.' : '...'}${san}`;

/** Resumen en texto del uso del reloj para el prompt del coach. */
export function summarizeTimeUsage(r: ReviewInput): string {
  const mine = r.moves.map((san, i) => ({ san, i, t: r.times[i] }))
    .filter(m => (m.i % 2 === 0 ? 'w' : 'b') === r.playerColor);
  if (mine.length === 0) return 'El jugador no llegó a hacer jugadas.';

  const baseMs = r.tc.base * 1000;
  const incMs = r.tc.inc * 1000;
  const total = mine.reduce((a, m) => a + m.t, 0);
  const avg = total / mine.length;
  const budget = baseMs / 40 + incMs;

  const opening = mine.slice(0, 10);
  const rest = mine.slice(10);
  const avgOf = (xs: typeof mine) => xs.reduce((a, m) => a + m.t, 0) / Math.max(1, xs.length);

  // Reloj restante después de cada jugada propia
  let clock = baseMs;
  let troubleAt: string | null = null;
  let minClock = baseMs;
  for (const m of mine) {
    clock = clock - m.t + incMs;
    minClock = Math.min(minClock, clock);
    if (!troubleAt && clock < Math.max(10_000, baseMs * 0.15)) troubleAt = moveLabel(m.i, m.san);
  }

  const longest = [...mine].sort((a, b) => b.t - a.t).slice(0, 3)
    .map(m => `${moveLabel(m.i, m.san)} (${secs(m.t)})`);

  // Errores: la evaluación (para el jugador) cae mucho tras su jugada
  const errors: string[] = [];
  for (const m of mine) {
    const before = pawnsFor(m.i > 0 ? r.evals[m.i - 1] : '0.2', r.playerColor);
    const after = pawnsFor(r.evals[m.i], r.playerColor);
    if (before === null || after === null) continue;
    const drop = Math.min(before, 8) - Math.max(after, -8);
    if (drop >= 1.5) {
      const speed = m.t < Math.max(2000, budget * 0.4) ? 'jugada muy rápido' : m.t > budget * 2 ? 'después de pensar mucho' : 'a ritmo normal';
      errors.push(`${moveLabel(m.i, m.san)}: perdió ~${drop.toFixed(1)} peones, ${speed} (${secs(m.t)})`);
    }
  }

  return [
    `Control de tiempo: ${formatTimeControl(r.tc)}. Jugadas del jugador: ${mine.length}.`,
    `Tiempo promedio por jugada: ${secs(avg)} (referencia sana para este control: ~${secs(budget)}).`,
    `Promedio en las primeras 10 jugadas: ${secs(avgOf(opening))}${rest.length ? `; en el resto: ${secs(avgOf(rest))}` : ''}.`,
    `Las jugadas que más tiempo le llevaron: ${longest.join(', ')}.`,
    `Tiempo mínimo que le quedó en el reloj: ${secs(Math.max(0, minClock))}.`,
    r.flagged === r.playerColor
      ? `PERDIÓ POR TIEMPO: se quedó sin reloj pensando su jugada ${Math.floor(r.moves.length / 2) + 1}${troubleAt ? ` (el apuro empezó en ${troubleAt})` : ''}.`
      : troubleAt ? `Entró en apuro de tiempo a partir de ${troubleAt}.` : 'No llegó a estar en apuro de tiempo.',
    r.flagged && r.flagged !== r.playerColor ? 'Ganó porque a la computadora se le acabó el tiempo.' : '',
    errors.length ? `Errores grandes: ${errors.slice(0, 4).join('; ')}.` : 'No hubo errores grandes detectados por el motor (o faltan evaluaciones).',
  ].filter(Boolean).join('\n');
}
