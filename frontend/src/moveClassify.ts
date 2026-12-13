// ─── Clasificación en vivo de una jugada ─────────────────────────────────────
//
// Los mismos umbrales y reglas que la revisión de partida (buildReview, en
// backend/src/gameReview.ts): pérdida de probabilidad de ganar de quien movió
// (fórmula de lichess) → mejor / excelente / buena / imprecisión / error /
// error grave, más brillante (sacrificio correcto) y genial (única jugada).
// backend/test/moveClassify.test.ts compara las dos: si cambia un umbral allá
// y no acá, el test falla.
//
// En vivo no se marcan "teórica" ni "omisión": las dos necesitan la partida
// entera (el libro de aperturas y la clasificación de la jugada anterior).
//
// Sin dependencias del navegador (solo chess.js): se puede importar desde
// los tests de Node.
import { Chess, type PieceSymbol, type Square } from 'chess.js';
import type { MoveClass } from './review';

type Color = 'w' | 'b';

/** Una línea del motor: jugada en UCI y puntaje en perspectiva de blancas. */
export interface EngineLine { uci: string; score: string }

/** Cortes de pérdida (puntos de probabilidad de ganar), iguales a buildReview. */
export const LOSS_LIMITS = { excellent: 2, good: 5, inaccuracy: 10, mistake: 20 } as const;
/** "Genial": la segunda mejor queda al menos esto peor (y no estaba ganado de sobra). */
export const GREAT_GAP = 15;

/** Centipeones (perspectiva blancas) → probabilidad de ganar de blancas (0–100). */
export function winPercent(cp: number): number {
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * cp)) - 1);
}

/** Puntaje del motor → centipeones para blancas. Mate: ±(10000 − jugadas). */
export function scoreToCp(score: string): number {
  if (score === '1-0') return 10_000;
  if (score === '0-1') return -10_000;
  if (score.startsWith('#')) {
    const m = parseInt(score.slice(1), 10);
    return Math.sign(m) * (10_000 - Math.abs(m));
  }
  const n = parseFloat(score);
  return Number.isFinite(n) ? Math.round(n * 100) : 0;
}

/** Puntaje → peones para `color`, con tope ±20 (mate = 20). */
export function pawnsFor(score: string, color: Color): number {
  const cp = Math.max(-2000, Math.min(2000, scoreToCp(score)));
  return (color === 'w' ? 1 : -1) * cp / 100;
}

const scoreWin = (score: string) => winPercent(scoreToCp(score));
const forColor = (winWhite: number, c: Color) => (c === 'w' ? winWhite : 100 - winWhite);

const VALUE: Record<PieceSymbol, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };

/** Igual que isSacrifice del backend: deja una pieza (no peón) que se pierde. */
export function isSacrifice(fen: string, uci: string): boolean {
  const g = new Chess(fen);
  let m;
  try { m = g.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }); } catch { return false; }
  if (m.promotion || m.piece === 'p' || m.piece === 'k' || g.isCheckmate()) return false;
  const to = m.to as Square;
  const them = g.turn();
  const defended = g.attackers(to, m.color).length > 0;
  const attackers = g.attackers(to, them).filter(s => g.get(s)!.type !== 'k' || !defended);
  if (attackers.length === 0) return false;
  const v = VALUE[m.piece];
  const cheapest = Math.min(...attackers.map(s => VALUE[g.get(s)!.type] || 100));
  const lost = !defended ? v : cheapest < v ? v - cheapest : 0;
  const captured = m.captured ? VALUE[m.captured] : 0;
  return lost - captured >= 2;
}

export interface LiveMoveInput {
  /** Posición antes de la jugada. */
  fenBefore: string;
  /** Jugada en UCI ("e2e4", "e7e8q"). */
  uci: string;
  /** Análisis de la posición anterior (las mejores líneas). Puede venir vacío. */
  before: EngineLine[];
  /**
   * Evaluación de la posición anterior si no hay `before` (por ejemplo, la
   * guardada después de la jugada previa). Perspectiva blancas.
   */
  evalBefore?: string | null;
  /** Evaluación de la posición después de la jugada (perspectiva blancas). */
  evalAfter: string | null;
  /** Casilla donde comió la jugada anterior del rival (null si no comió). */
  prevCapture?: string | null;
}

export interface LiveMoveResult {
  cls: Exclude<MoveClass, 'book' | 'miss'>;
  /** Puntos de probabilidad de ganar que perdió quien movió (0–100). */
  loss: number;
  /** Peones que perdió quien movió (antes − después, desde su lado). */
  drop: number;
}

/**
 * Clasifica una jugada recién hecha. Con el análisis de la posición anterior
 * aplica exactamente las reglas de buildReview. Sin él (moviste antes de que
 * llegara), usa la evaluación previa que haya: así un error grave igual se
 * detecta, aunque no se puedan marcar "mejor", "genial" ni "brillante".
 */
export function classifyMove({ fenBefore, uci, before, evalBefore = null, evalAfter, prevCapture = null }: LiveMoveInput): LiveMoveResult {
  const pos = new Chess(fenBefore);
  const c: Color = pos.turn();
  let after: Chess | null = null;
  try {
    after = new Chess(fenBefore);
    after.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
  } catch { after = null; }

  const bestS = before[0] ?? null;
  const played = before.find(s => s.uci === uci);

  // Evaluación de cada posición, como en buildReview (mate y tablas, del tablero)
  const evalAfterPos = after?.isCheckmate() ? (c === 'w' ? '1-0' : '0-1')
    : after?.isDraw() ? '0.0'
    : evalAfter;
  const beforeScore = bestS?.score ?? evalBefore;
  const winBefore = beforeScore !== null ? forColor(scoreWin(beforeScore), c) : null;
  const winAfter = played && after && !after.isGameOver()
    ? forColor(scoreWin(played.score), c)
    : evalAfterPos !== null ? forColor(scoreWin(evalAfterPos), c) : null;

  const isBest = !!bestS && bestS.uci === uci;
  const loss = isBest || winBefore === null || winAfter === null ? 0 : Math.max(0, winBefore - winAfter);
  const drop = beforeScore !== null && evalAfterPos !== null
    ? Math.max(0, pawnsFor(beforeScore, c) - pawnsFor(evalAfterPos, c)) : 0;

  let cls: LiveMoveResult['cls'] = isBest ? 'best'
    : loss <= LOSS_LIMITS.excellent ? 'excellent'
    : loss <= LOSS_LIMITS.good ? 'good'
    : loss <= LOSS_LIMITS.inaccuracy ? 'inaccuracy'
    : loss <= LOSS_LIMITS.mistake ? 'mistake'
    : 'blunder';

  if (loss <= LOSS_LIMITS.excellent && bestS && winBefore !== null && winAfter !== null) {
    if (winBefore <= 90 && winAfter >= 45 && isSacrifice(fenBefore, uci)) {
      cls = 'brilliant';
    } else if (isBest && before[1]) {
      const gap = forColor(scoreWin(bestS.score), c) - forColor(scoreWin(before[1].score), c);
      // La recaptura obvia no es "genial" (la jugada anterior comió ahí)
      const recapture = prevCapture !== null && uci.slice(2, 4) === prevCapture;
      if (gap >= GREAT_GAP && !recapture && winBefore <= 85) cls = 'great';
    }
  }
  return { cls, loss: Math.round(loss * 10) / 10, drop: Math.round(drop * 10) / 10 };
}

/** Qué pieza propia queda perdida según la mejor respuesta del rival (si come). */
export function lostPiece(fenAfter: string, replyUci: string | null | undefined): PieceSymbol | null {
  if (!replyUci) return null;
  try {
    const g = new Chess(fenAfter);
    const victim = g.get(replyUci.slice(2, 4) as Square);
    return victim && victim.color !== g.turn() ? victim.type : null;
  } catch { return null; }
}
