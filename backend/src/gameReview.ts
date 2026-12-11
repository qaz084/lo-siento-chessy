// ─── Revisión de partida: clasificación de jugadas y precisión ───────────────
//
// Para cada posición de la partida se usa el análisis de Stockfish (las 3
// mejores jugadas, en perspectiva de blancas). Con eso:
//  - Probabilidad de ganar (0–100) a partir de la evaluación.
//  - Pérdida de cada jugada = cuánto bajó la probabilidad de ganar de quien movió.
//  - Clasificación (teórica, brillante, genial, mejor, excelente, buena,
//    imprecisión, error, omisión, error grave) y precisión (0–100).
import { Chess, type PieceSymbol, type Square } from 'chess.js';
import { scoreToCpForSide, type Suggestion } from './services/StockfishService.js';
import { isTheoryMove } from './coachStyle.js';

type Color = 'w' | 'b';

export const MOVE_CLASSES = [
  'book', 'brilliant', 'great', 'best', 'excellent', 'good',
  'inaccuracy', 'mistake', 'miss', 'blunder',
] as const;
export type MoveClass = typeof MOVE_CLASSES[number];

export const CLASS_LABEL: Record<MoveClass, string> = {
  book: 'una jugada teórica', brilliant: 'una jugada brillante', great: 'una jugada genial',
  best: 'la mejor jugada', excellent: 'una jugada excelente', good: 'una buena jugada',
  inaccuracy: 'una imprecisión', mistake: 'un error', miss: 'una oportunidad perdida',
  blunder: 'un error grave',
};

export interface ReviewedMove {
  san: string;
  uci: string;
  color: Color;
  cls: MoveClass;
  /** Precisión de la jugada, 0–100. */
  accuracy: number;
  /** Puntos de probabilidad de ganar que perdió quien movió (0–100). */
  loss: number;
  /** Mejor jugada en la posición anterior (null si el motor no dio datos). */
  best: { san: string; uci: string; score: string; pv: string[] } | null;
  /** Mejor respuesta del rival después de la jugada (null si terminó o sin datos). */
  reply: { san: string; uci: string; score: string; pv: string[] } | null;
}

export interface ReviewedPosition {
  /** Evaluación (perspectiva blancas): "1.3", "#-2", o "1-0"/"0-1"/"½-½" si terminó. */
  eval: string;
  /** Probabilidad de ganar de las blancas, 0–100. */
  win: number;
}

export interface GameReview {
  moves: ReviewedMove[];
  positions: ReviewedPosition[];
  accuracy: Record<Color, number>;
  counts: Record<Color, Record<MoveClass, number>>;
  /** Faltaron datos del motor en alguna posición (no se guarda en caché). */
  incomplete?: boolean;
}

// ─── Probabilidad de ganar y precisión (fórmulas públicas de lichess) ────────
/** Centipeones (perspectiva blancas) → probabilidad de ganar de blancas. */
export function winPercent(cp: number): number {
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * cp)) - 1);
}

/** Precisión de una jugada según cuánta probabilidad de ganar perdió. */
export function moveAccuracy(loss: number): number {
  const acc = 103.1668 * Math.exp(-0.04354 * Math.max(0, loss)) - 3.1669 + 1;
  return Math.max(0, Math.min(100, acc));
}

/** Precisión de la partida: promedio entre la media y la media armónica (castiga los errores graves). */
export function gameAccuracy(accs: number[]): number {
  if (accs.length === 0) return 100;
  const mean = accs.reduce((a, b) => a + b, 0) / accs.length;
  const harmonic = accs.length / accs.reduce((a, b) => a + 1 / Math.max(1, b), 0);
  return Math.round(((mean + harmonic) / 2) * 10) / 10;
}

const scoreWin = (score: string) => winPercent(scoreToCpForSide(score, 'w'));
const forColor = (winWhite: number, c: Color) => (c === 'w' ? winWhite : 100 - winWhite);

// ─── Sacrificio ──────────────────────────────────────────────────────────────
const VALUE: Record<PieceSymbol, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };

/**
 * ¿La jugada deja una pieza (no peón) donde el rival se la puede comer y
 * ganar material? Versión simple de "intercambio estático": la pieza queda
 * atacada y sin defensa, o atacada por una pieza de menos valor.
 */
export function isSacrifice(fen: string, uci: string): boolean {
  const g = new Chess(fen);
  let m;
  try { m = g.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }); } catch { return false; }
  if (m.promotion || m.piece === 'p' || m.piece === 'k' || g.isCheckmate()) return false;
  const to = m.to as Square;
  const them = g.turn();
  const defended = g.attackers(to, m.color).length > 0;
  // El rey solo puede comer una pieza que no esté defendida
  const attackers = g.attackers(to, them).filter(s => g.get(s)!.type !== 'k' || !defended);
  if (attackers.length === 0) return false;
  const v = VALUE[m.piece];
  const cheapest = Math.min(...attackers.map(s => VALUE[g.get(s)!.type] || 100));
  const lost = !defended ? v : cheapest < v ? v - cheapest : 0;
  const captured = m.captured ? VALUE[m.captured] : 0;
  return lost - captured >= 2;
}

const replyOf = (s: Suggestion | undefined) =>
  s ? { san: s.san, uci: s.uci, score: s.score, pv: s.pv ?? [s.san] } : null;

// ─── Clasificación ───────────────────────────────────────────────────────────
export interface ReviewInput {
  /** Jugadas en SAN desde la posición inicial (ya validadas). */
  sans: string[];
  /** Análisis de cada posición (sans.length + 1), del motor. Vacío = sin datos o terminada. */
  analyses: Suggestion[][];
}

/** Arma la revisión a partir de los análisis de cada posición. Función pura. */
export function buildReview({ sans, analyses }: ReviewInput): GameReview {
  const g = new Chess();
  const fens = [g.fen()];
  const ucis: string[] = [];
  const captures: (Square | null)[] = [];
  const colors: Color[] = [];
  for (const san of sans) {
    const m = g.move(san);
    fens.push(g.fen());
    ucis.push(m.from + m.to + (m.promotion ?? ''));
    captures.push(m.captured ? (m.to as Square) : null);
    colors.push(m.color);
  }

  // Evaluación de cada posición
  const positions: ReviewedPosition[] = [];
  let lastWin = 50;
  for (let i = 0; i < fens.length; i++) {
    const pos = new Chess(fens[i]);
    if (pos.isCheckmate()) {
      positions.push(pos.turn() === 'w' ? { eval: '0-1', win: 0 } : { eval: '1-0', win: 100 });
    } else if (pos.isDraw()) {
      positions.push({ eval: '½-½', win: 50 });
    } else if (analyses[i]?.[0]) {
      const s = analyses[i][0].score;
      positions.push({ eval: s, win: scoreWin(s) });
    } else {
      // Sin datos del motor: mantenemos la última evaluación conocida
      positions.push({ eval: positions[i - 1]?.eval ?? '0.0', win: lastWin });
    }
    lastWin = positions[i].win;
  }

  const moves: ReviewedMove[] = [];
  let inBook = true;
  for (let i = 0; i < sans.length; i++) {
    const c = colors[i];
    const sugg = analyses[i] ?? [];
    const bestS = sugg[0] ?? null;
    const played = sugg.find(s => s.uci === ucis[i]);

    const winBefore = forColor(positions[i].win, c);
    // Si la jugada está entre las analizadas, su puntaje sale de la misma
    // búsqueda que la mejor (más coherente que comparar dos búsquedas)
    const winAfter = played && !new Chess(fens[i + 1]).isGameOver()
      ? forColor(scoreWin(played.score), c)
      : forColor(positions[i + 1].win, c);
    const isBest = !!bestS && bestS.uci === ucis[i];
    const loss = isBest || !bestS ? 0 : Math.max(0, winBefore - winAfter);

    let cls: MoveClass;
    if (inBook && i < 30 && isTheoryMove(fens[i], ucis[i])) {
      cls = 'book';
    } else {
      inBook = false;
      cls = isBest ? 'best'
        : loss <= 2 ? 'excellent'
        : loss <= 5 ? 'good'
        : loss <= 10 ? 'inaccuracy'
        : loss <= 20 ? 'mistake'
        : 'blunder';

      // Omisión: el rival acababa de regalar algo y no se aprovechó
      const prev = moves[i - 1];
      if (prev && (prev.cls === 'mistake' || prev.cls === 'blunder' || prev.cls === 'miss') && loss > 10) {
        const winPrev = forColor(positions[i - 1].win, c); // antes del regalo
        if (winAfter >= winPrev - 10 && winAfter <= winPrev + 5) cls = 'miss';
      }

      if (loss <= 2 && bestS) {
        // Brillante: sacrificio correcto, sin estar ya totalmente ganado ni perdido
        if (winBefore <= 90 && winAfter >= 45 && isSacrifice(fens[i], ucis[i])) {
          cls = 'brilliant';
        } else if (isBest && sugg[1]) {
          // Genial: la única jugada buena (la segunda opción es mucho peor),
          // salvo una recaptura obvia
          const gap = forColor(scoreWin(bestS.score), c) - forColor(scoreWin(sugg[1].score), c);
          const recapture = i > 0 && captures[i - 1] !== null && ucis[i].slice(2, 4) === captures[i - 1];
          // (si ya estaba ganado de sobra, no es "la única": hay muchas que ganan)
          if (gap >= 15 && !recapture && winBefore <= 85) cls = 'great';
        }
      }
    }

    moves.push({
      san: sans[i], uci: ucis[i], color: c, cls,
      accuracy: cls === 'book' ? 100 : Math.round(moveAccuracy(loss) * 10) / 10,
      loss: Math.round(loss * 10) / 10,
      best: bestS ? { san: bestS.san, uci: bestS.uci, score: bestS.score, pv: bestS.pv ?? [bestS.san] } : null,
      reply: replyOf(analyses[i + 1]?.[0]),
    });
  }

  const emptyCounts = () => Object.fromEntries(MOVE_CLASSES.map(k => [k, 0])) as Record<MoveClass, number>;
  const counts = { w: emptyCounts(), b: emptyCounts() };
  for (const m of moves) counts[m.color][m.cls]++;
  const accuracy = {
    w: gameAccuracy(moves.filter(m => m.color === 'w').map(m => m.accuracy)),
    b: gameAccuracy(moves.filter(m => m.color === 'b').map(m => m.accuracy)),
  };
  return { moves, positions, accuracy, counts };
}

/** Valida las jugadas (SAN desde la posición inicial). null si alguna es ilegal. */
export function parseGameSans(input: unknown, max = 400): string[] | null {
  if (!Array.isArray(input) || input.length === 0 || input.length > max) return null;
  const g = new Chess();
  const out: string[] = [];
  for (const san of input) {
    if (typeof san !== 'string' || san.length > 10) return null;
    try { out.push(g.move(san).san); } catch { return null; }
  }
  return out;
}

/** FEN de cada posición (sans.length + 1). */
export function fensOf(sans: string[]): string[] {
  const g = new Chess();
  return [g.fen(), ...sans.map(s => { g.move(s); return g.fen(); })];
}

// ─── Líneas del motor en palabras (para el coach) ────────────────────────────
const PIECE_NAME: Record<PieceSymbol, string> = {
  p: 'peón', n: 'caballo', b: 'alfil', r: 'torre', q: 'dama', k: 'rey',
};
const colorWord = (c: Color, type: PieceSymbol) =>
  (type === 'q' || type === 'r') ? (c === 'w' ? 'blanca' : 'negra') : (c === 'w' ? 'blanco' : 'negro');

const material = (g: Chess, c: Color) =>
  g.board().flat().reduce((sum, sq) => sum + (sq && sq.color === c ? VALUE[sq.type] : 0), 0);

/**
 * Describe una línea del motor jugada a jugada (qué pieza va adónde, qué
 * captura, jaques) y el balance de material al final. Así el modelo no tiene
 * que deducir la táctica: la lee.
 */
export function describeLine(fen: string, pv: string[]): string {
  const g = new Chess(fen);
  const startDiff = material(g, 'w') - material(g, 'b');
  const parts: string[] = [];
  // Balance en el último momento "tranquilo" (sin captura ni jaque pendiente):
  // cortar la línea en medio de un cambio daría un balance engañoso
  let quietDelta = 0;
  for (const san of pv) {
    let m;
    try { m = g.move(san); } catch { break; }
    let txt = `${m.san} (${PIECE_NAME[m.piece]} ${colorWord(m.color, m.piece)} de ${m.from} a ${m.to}`;
    if (m.captured) txt += `, captura ${PIECE_NAME[m.captured]}`;
    if (m.promotion) txt += `, corona ${PIECE_NAME[m.promotion]}`;
    txt += g.isCheckmate() ? ', JAQUE MATE' : g.isCheck() ? ', jaque' : '';
    parts.push(txt + ')');
    if (g.isGameOver()) break;
    if (!m.captured && !g.isCheck()) quietDelta = (material(g, 'w') - material(g, 'b')) - startDiff;
  }
  const last = parts.length ? pv[parts.length - 1] : '';
  const forcing = /x|\+/.test(last);
  const delta = forcing ? quietDelta : (material(g, 'w') - material(g, 'b')) - startDiff;
  const balance = delta === 0
    ? 'material parejo respecto de antes de la línea'
    : `${delta > 0 ? 'Blancas' : 'Negras'} ganan ${Math.abs(delta)} punto${Math.abs(delta) === 1 ? '' : 's'} de material (peón=1, pieza menor=3, torre=5, dama=9)`;
  return `${parts.join(' → ')}. Balance de la línea: ${balance}${forcing ? ' (la línea termina en medio de un cambio: el balance es hasta antes de ese cambio)' : ''}.`;
}
