// ─── Revisión de partida: tipos, API y textos ────────────────────────────────
import { API_URL, type Color } from './api';
import { Chess, type PieceSymbol } from 'chess.js';
import { openingAt } from './openingNames';

export type MoveClass =
  | 'book' | 'brilliant' | 'great' | 'best' | 'excellent' | 'good'
  | 'inaccuracy' | 'mistake' | 'miss' | 'blunder';

export interface ReviewedMove {
  san: string;
  uci: string;
  color: Color;
  cls: MoveClass;
  accuracy: number;
  loss: number;
  best: { san: string; uci: string; score: string; pv: string[] } | null;
  /** Mejor respuesta del rival después de la jugada. */
  reply: { san: string; uci: string; score: string; pv: string[] } | null;
}

export interface GameReviewData {
  moves: ReviewedMove[];
  /** Una por posición (moves.length + 1). eval en perspectiva de blancas; win = % de blancas. */
  positions: { eval: string; win: number }[];
  accuracy: Record<Color, number>;
  counts: Record<Color, Record<MoveClass, number>>;
}

/** Lo que hace falta para abrir la revisión de una partida (desde cualquier modo). */
export interface ReviewRequest {
  moves: string[];
  players: Record<Color, string>;
  orientation: Color;
  /** Color del usuario contra la computadora (para el coach); null = ambos bandos. */
  playerColor: Color | null;
  result: string | null;
}

interface ClassInfo {
  /** Nombre corto para tablas: "Brillante". */
  name: string;
  /** Para frases: "es una jugada brillante". */
  phrase: string;
  /** Símbolo del distintivo. */
  symbol: string;
  color: string;
}

export const CLASS_INFO: Record<MoveClass, ClassInfo> = {
  brilliant:  { name: 'Brillante',   phrase: 'una jugada brillante',     symbol: '!!', color: '#22b8a0' },
  great:      { name: 'Genial',      phrase: 'una jugada genial',        symbol: '!',  color: '#5a8fd8' },
  best:       { name: 'Mejor',       phrase: 'la mejor jugada',          symbol: '★',  color: '#6fae3f' },
  excellent:  { name: 'Excelente',   phrase: 'una jugada excelente',     symbol: '✓',  color: '#8cbf5a' },
  good:       { name: 'Buena',       phrase: 'una buena jugada',         symbol: '✓',  color: '#8aa37a' },
  book:       { name: 'Teórica',     phrase: 'una jugada teórica',       symbol: 'T',  color: '#b08a5a' },
  inaccuracy: { name: 'Imprecisión', phrase: 'una imprecisión',          symbol: '?!', color: '#e3b341' },
  mistake:    { name: 'Error',       phrase: 'un error',                 symbol: '?',  color: '#e8842c' },
  miss:       { name: 'Omisión',     phrase: 'una oportunidad perdida',  symbol: '✗',  color: '#e05f4f' },
  blunder:    { name: 'Error grave', phrase: 'un error grave',           symbol: '??', color: '#d63a2f' },
};

/** Orden de la tabla del resumen. */
export const SUMMARY_ORDER: MoveClass[] = [
  'brilliant', 'great', 'best', 'excellent', 'good', 'book',
  'inaccuracy', 'mistake', 'miss', 'blunder',
];

/** Las que se marcan en la lista de jugadas y en el gráfico. */
export const NOTABLE: ReadonlySet<MoveClass> = new Set<MoveClass>([
  'brilliant', 'great', 'inaccuracy', 'mistake', 'miss', 'blunder',
]);

/** Clasificaciones donde vale la pena mostrar la mejor jugada. */
export const SHOW_BEST: ReadonlySet<MoveClass> = new Set<MoveClass>([
  'excellent', 'good', 'inaccuracy', 'mistake', 'miss', 'blunder',
]);

/** Distintivo circular (SVG en data URI) para la casilla de destino. */
export function badgeImage(cls: MoveClass): string {
  const { symbol, color } = CLASS_INFO[cls];
  const size = symbol.length > 1 ? 11 : 14;
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'><circle cx='16' cy='16' r='15' fill='${color}' stroke='white' stroke-width='2'/><text x='16' y='16' dy='.36em' text-anchor='middle' font-family='Arial,sans-serif' font-weight='700' font-size='${size}' fill='white'>${symbol}</text></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}

const moveLabel = (ply: number, san: string) =>
  `${Math.floor(ply / 2) + 1}${ply % 2 === 0 ? '.' : '...'}${san}`;

const PIECE: Record<string, string> = { K: 'el rey', Q: 'la dama', R: 'la torre', B: 'el alfil', N: 'el caballo' };

/** "Nf3" → "el caballo a f3"; "exd5" → "el peón come en d5"; "O-O" → "el enroque corto". */
export function describeSan(san: string): string {
  if (san.startsWith('O-O-O')) return 'el enroque largo';
  if (san.startsWith('O-O')) return 'el enroque corto';
  const to = san.match(/([a-h][1-8])(=[QRBN])?[+#]?$/)?.[1] ?? '';
  const piece = PIECE[san[0]] ?? 'el peón';
  return san.includes('x') ? `${piece} que come en ${to}` : `${piece} a ${to}`;
}

/** Elige una frase de la lista de forma estable (misma jugada → misma frase). */
const pick = (ply: number, options: string[]) => options[ply % options.length];

// ─── Qué pasa en una línea del motor (material y mate) ───────────────────────
const VALUE: Record<PieceSymbol, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
const materialOf = (g: Chess, c: Color) =>
  g.board().flat().reduce((sum, sq) => sum + (sq && sq.color === c ? VALUE[sq.type] : 0), 0);

interface LineOutcome { mate: boolean; gain: number }

/**
 * Juega la línea y mide, para `side`, el material ganado en el último momento
 * tranquilo (sin cambio a medias) y si termina en mate a favor.
 */
function lineOutcome(fen: string, pv: string[], side: Color): LineOutcome {
  const g = new Chess(fen);
  const other: Color = side === 'w' ? 'b' : 'w';
  const diff = () => materialOf(g, side) - materialOf(g, other);
  const start = diff();
  let quiet = 0;
  for (const san of pv) {
    let m;
    try { m = g.move(san); } catch { break; }
    if (g.isCheckmate()) return { mate: m.color === side, gain: 0 };
    if (!m.captured && !g.isCheck()) quiet = diff() - start;
  }
  const last = pv[pv.length - 1] ?? '';
  return { mate: false, gain: /x|\+/.test(last) ? quiet : diff() - start };
}

const materialWord = (n: number) =>
  n >= 9 ? 'muchísimo material' : n >= 5 ? 'material importante' : n >= 3 ? 'una pieza'
    : n === 2 ? 'dos peones' : 'un peón';

const lineText = (pv: string[], k = 4) => pv.slice(0, k).join(' ') + (pv.length > k ? '…' : '');

interface CommentContext {
  /** Jugadas de la partida (para nombrar la apertura). */
  sans: string[];
  /** FEN de cada posición de la partida. */
  fens: string[];
  /** La jugada anterior de la partida (para avisar cuando se sale de la teoría). */
  prev: ReviewedMove | null;
}

/** Comentario inmediato (sin LLM) de la jugada `ply` (0 = la primera). */
export function moveComment(m: ReviewedMove, ply: number, ctx: CommentContext): string {
  const label = moveLabel(ply, m.san);
  const best = m.best && m.best.uci !== m.uci ? m.best.san : null;
  const what = describeSan(m.san);

  if (m.san.endsWith('#')) return `¡Jaque mate! Con ${what} se terminó la partida.`;

  if (m.cls === 'book') {
    const op = openingAt(ctx.sans, ply + 1, m.color);
    if (!op) return `${label} es una jugada conocida de la teoría de aperturas.`;
    return op.explanation
      ? `${op.name}. ${op.explanation}`
      : pick(ply, [
        `Seguimos en la ${op.name}: ${label} es teoría conocida.`,
        `${label} es teoría de la ${op.name}, todo según el libro.`,
      ]);
  }

  // Primera jugada fuera del libro: lo contamos
  let intro = '';
  if (ctx.prev?.cls === 'book') {
    const op = openingAt(ctx.sans, ply, ctx.prev.color);
    intro = op ? `Acá se sale de la teoría de la ${op.name}. ` : 'Acá termina la teoría. ';
  }

  const opp: Color = m.color === 'w' ? 'b' : 'w';
  // El material se mide desde antes de la secuencia de capturas en curso: si
  // no, una simple recaptura parecería "ganar una pieza"
  let start = ply;
  while (start > 0 && ctx.sans[start - 1].includes('x')) start--;
  const before = ctx.sans.slice(start, ply);
  const bestLine = m.best ? lineOutcome(ctx.fens[start], [...before, ...m.best.pv], m.color) : null;
  const replyLine = m.reply ? lineOutcome(ctx.fens[start], [...before, m.san, ...m.reply.pv], opp) : null;

  // Jugadas malas: comparamos las dos líneas desde la MISMA posición (la
  // jugada hecha + la respuesta del rival, contra la mejor). La diferencia de
  // material es lo que costó la jugada, sin contar cambios que venían de antes.
  let problem = '';
  let fix = '';
  if (m.reply && replyLine?.mate) {
    problem = ` Ojo: después de esto el rival tiene mate (${lineText(m.reply.pv, 5)}).`;
  }
  if (best && m.best) {
    const withBest = lineOutcome(ctx.fens[ply], m.best.pv, m.color);
    const withPlayed = lineOutcome(ctx.fens[ply], [m.san, ...(m.reply?.pv ?? [])], m.color);
    const cost = withBest.gain - withPlayed.gain;
    if (withBest.mate) fix = ` Con ${best} había mate: ${lineText(m.best.pv, 5)}.`;
    else if (cost >= 1 && !problem) {
      fix = m.reply
        ? ` Comparado con ${best}, esto cuesta ${materialWord(cost)}: el rival sigue con ${lineText(m.reply.pv)}.`
        : ` Con ${best} quedabas con ${materialWord(cost)} más.`;
    } else fix = ` Mejor era ${best}.`;
  }
  // Para jugadas buenas que ganan material
  const wins = m.best && !best && bestLine && bestLine.gain >= 2
    ? ` Y gana ${materialWord(bestLine.gain)}: ${lineText(m.best.pv)}.` : '';

  switch (m.cls) {
    case 'brilliant': return intro + `¡Qué jugada! Con ${what} entregás material, pero el motor confirma que funciona.` + wins;
    case 'great':     return intro + `¡Muy bien visto! ${label} era prácticamente la única jugada que sostenía la posición.` + wins;
    case 'best':      return intro + pick(ply, [
      `Bien jugado: ${what} era justo lo que pedía la posición.`,
      `Exacto, ${label} es la jugada que elige el motor.`,
      `${label}, la mejor. Nada que corregir acá.`,
    ]) + wins;
    case 'excellent': return intro + pick(ply, [
      `Muy bien, ${label} es casi tan buena como la mejor${best ? ` (${best})` : ''}.`,
      `Jugada sólida.${best ? ` ${best} era apenas más precisa, pero la diferencia es mínima.` : ''}`,
    ]);
    case 'good':      return intro + `${label} se puede jugar${best ? `, aunque ${best} aprovechaba mejor la posición` : ''}.`;
    case 'inaccuracy':return intro + `${label} no es grave, pero se escapó algo de ventaja.` + (problem || fix);
    case 'mistake':   return intro + `Acá se complicó: con ${what} se pierde ventaja.` + problem + fix;
    case 'miss':      return intro + `¡Se escapó una oportunidad! El rival había dejado algo.` + (fix || problem);
    case 'blunder':   return intro + `Uy, ${label} es un error grave.` + problem + fix;
  }
}

/** Comentario general de la partida para la pantalla de resumen. */
export function summaryComment(data: GameReviewData, playerColor: Color | null): string {
  const sides: Color[] = playerColor ? [playerColor] : ['w', 'b'];
  const name = (c: Color) => (playerColor ? 'Vos' : c === 'w' ? 'Blancas' : 'Negras');
  const parts = sides.map(c => {
    const acc = data.accuracy[c];
    const k = data.counts[c];
    const bad = k.blunder + k.mistake;
    const good = k.brilliant + k.great;
    const tone = acc >= 90 ? 'una partida muy precisa' : acc >= 75 ? 'una partida sólida' : acc >= 60 ? 'una partida con altibajos' : 'una partida difícil';
    let txt = `${name(c)}: ${tone} (${acc.toFixed(1)}% de precisión)`;
    if (good) txt += `, con ${good} jugada${good > 1 ? 's' : ''} destacada${good > 1 ? 's' : ''}`;
    if (bad) txt += `${good ? ' y' : ','} ${bad} error${bad > 1 ? 'es' : ''} para repasar`;
    return txt + '.';
  });
  return `${parts.join(' ')} Empezá la revisión y te explico cada jugada.`;
}

// ─── API ─────────────────────────────────────────────────────────────────────
export async function fetchReview(moves: string[], signal?: AbortSignal): Promise<GameReviewData> {
  const res = await fetch(`${API_URL}/review`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ moves }), signal,
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !Array.isArray(data?.moves)) {
    throw new Error(typeof data?.error === 'string' ? data.error : 'No se pudo revisar la partida.');
  }
  return data as GameReviewData;
}

/** Explicación del coach para la jugada `ply` (las jugadas hasta esa, inclusive). */
export async function fetchMoveExplanation(body: {
  moves: string[]; cls: MoveClass; coachId: string; playerColor: Color | null; opening?: string;
}): Promise<{ ok: boolean; text: string }> {
  try {
    const res = await fetch(`${API_URL}/review-explain`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      return { ok: false, text: typeof data?.error === 'string' ? data.error : 'No pude explicar esta jugada ahora. Probá de nuevo.' };
    }
    if (data?.coachAvailable === false || !data?.explanation) {
      return { ok: false, text: 'El coach no está disponible en este momento (puede ser el límite de consultas). Probá de nuevo en unos segundos.' };
    }
    return { ok: true, text: data.explanation as string };
  } catch {
    return { ok: false, text: 'No hay conexión con el servidor.' };
  }
}
