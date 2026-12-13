// ─── Revisión de partida: tipos, API y textos ────────────────────────────────
import { API_URL, type Color } from './api';
import { Chess, type PieceSymbol } from 'chess.js';
import { openingAt } from './openingNames';
import { formatPercent, lang, t } from './i18n';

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
  /** Resultado para el usuario (contra la PC): define el tono del resumen. */
  outcome?: 'win' | 'loss' | 'draw' | null;
  /** Vueltas atrás: jugadas previas y las que se descartaron desde ahí. */
  takebacks?: { base: string[]; moves: string[] }[];
}

/** Una jugada que el usuario hizo y después retiró (volviendo atrás). */
export interface RetractedMove {
  /** Línea completa en la que se jugó (hasta esa jugada, inclusive). */
  line: string[];
  move: ReviewedMove;
}

/**
 * La partida "de verdad": precisión y conteos del bando del usuario sumando
 * las jugadas que retiró. Volver atrás no borra un error.
 */
export function withRetracted(data: GameReviewData, color: Color | null, retracted: RetractedMove[]): GameReviewData {
  if (!color || retracted.length === 0) return data;
  const mine = data.moves.filter(m => m.color === color);
  const n = mine.length + retracted.length;
  const accuracy = { ...data.accuracy };
  accuracy[color] = (data.accuracy[color] * mine.length + retracted.reduce((a, r) => a + r.move.accuracy, 0)) / Math.max(1, n);
  const counts = { ...data.counts, [color]: { ...data.counts[color] } };
  for (const r of retracted) counts[color][r.move.cls]++;
  return { ...data, accuracy, counts };
}

interface ClassInfo {
  /** Nombre corto para tablas: "Brillante". */
  name: string;
  /** Para frases: "es una jugada brillante". */
  phrase: string;
  /** Símbolo del distintivo. */
  symbol: string;
  /** Color para CSS ("var(--cls-best)"): cambia con el modo para daltonismo. */
  color: string;
  /** El token detrás de color, para resolverlo donde CSS no llega (SVG en data URI). */
  token: string;
}

export const CLASS_INFO: Record<MoveClass, ClassInfo> = {
  brilliant:  { get name() { return t('review.class.brilliant.name'); }, get phrase() { return t('review.class.brilliant.phrase'); }, symbol: '!!', color: 'var(--cls-brilliant)', token: '--cls-brilliant' },
  great:      { get name() { return t('review.class.great.name'); }, get phrase() { return t('review.class.great.phrase'); }, symbol: '!',  color: 'var(--cls-great)', token: '--cls-great' },
  best:       { get name() { return t('review.class.best.name'); }, get phrase() { return t('review.class.best.phrase'); }, symbol: '★',  color: 'var(--cls-best)', token: '--cls-best' },
  excellent:  { get name() { return t('review.class.excellent.name'); }, get phrase() { return t('review.class.excellent.phrase'); }, symbol: '✓',  color: 'var(--cls-excellent)', token: '--cls-excellent' },
  good:       { get name() { return t('review.class.good.name'); }, get phrase() { return t('review.class.good.phrase'); }, symbol: '•',  color: 'var(--cls-good)', token: '--cls-good' },
  book:       { get name() { return t('review.class.book.name'); }, get phrase() { return t('review.class.book.phrase'); }, symbol: 'T',  color: 'var(--cls-book)', token: '--cls-book' },
  inaccuracy: { get name() { return t('review.class.inaccuracy.name'); }, get phrase() { return t('review.class.inaccuracy.phrase'); }, symbol: '?!', color: 'var(--cls-inaccuracy)', token: '--cls-inaccuracy' },
  mistake:    { get name() { return t('review.class.mistake.name'); }, get phrase() { return t('review.class.mistake.phrase'); }, symbol: '?',  color: 'var(--cls-mistake)', token: '--cls-mistake' },
  miss:       { get name() { return t('review.class.miss.name'); }, get phrase() { return t('review.class.miss.phrase'); }, symbol: '✗',  color: 'var(--cls-miss)', token: '--cls-miss' },
  blunder:    { get name() { return t('review.class.blunder.name'); }, get phrase() { return t('review.class.blunder.phrase'); }, symbol: '??', color: 'var(--cls-blunder)', token: '--cls-blunder' },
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

/**
 * Distintivo circular (SVG en data URI) para la casilla de destino. Un data
 * URI no lee variables CSS: pasale el color ya resuelto (cssToken(info.token)).
 */
export function badgeImage(cls: MoveClass, color: string, ink = '#0b1220'): string {
  const { symbol } = CLASS_INFO[cls];
  const size = symbol.length > 1 ? 13 : 16;
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'><circle cx='16' cy='16' r='15' fill='${color}' stroke='white' stroke-width='2'/><text x='16' y='16' dy='.36em' text-anchor='middle' font-family='Arial,sans-serif' font-weight='800' font-size='${size}' fill='${ink}'>${symbol}</text></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}

const moveLabel = (ply: number, san: string) =>
  `${Math.floor(ply / 2) + 1}${ply % 2 === 0 ? '.' : '...'}${san}`;

/** "Nf3" → "el caballo a f3"; "exd5" → "el peón que come en d5"; "O-O" → "el enroque corto". */
export function describeSan(san: string): string {
  if (san.startsWith('O-O-O')) return t('review.san.castleLong');
  if (san.startsWith('O-O')) return t('review.san.castleShort');
  const to = san.match(/([a-h][1-8])(=[QRBN])?[+#]?$/)?.[1] ?? '';
  const piece = t(`review.san.${/^[KQRBN]/.test(san) ? san[0] : 'P'}`);
  return t(san.includes('x') ? 'review.san.takes' : 'review.san.to', { piece, to });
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

const materialWord = (n: number) => t(`review.material.${
  n >= 9 ? 'lots' : n >= 5 ? 'big' : n >= 3 ? 'piece' : n === 2 ? 'twoPawns' : 'pawn'}`);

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

  if (m.san.endsWith('#')) return t('review.comment.mate', { what });

  if (m.cls === 'book') {
    const op = openingAt(ctx.sans, ply + 1, m.color);
    if (!op) return t('review.comment.bookKnown', { label });
    return op.explanation
      ? `${op.name}. ${op.explanation}`
      : pick(ply, [
        t('review.comment.book1', { opening: op.name, label }),
        t('review.comment.book2', { opening: op.name, label }),
      ]);
  }

  // Primera jugada fuera del libro: lo contamos
  let intro = '';
  if (ctx.prev?.cls === 'book') {
    const op = openingAt(ctx.sans, ply, ctx.prev.color);
    intro = op ? t('review.comment.outOfBook', { opening: op.name }) : t('review.comment.bookEnds');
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
    problem = t('review.comment.rivalMates', { line: lineText(m.reply.pv, 5) });
  }
  if (best && m.best) {
    const withBest = lineOutcome(ctx.fens[ply], m.best.pv, m.color);
    const withPlayed = lineOutcome(ctx.fens[ply], [m.san, ...(m.reply?.pv ?? [])], m.color);
    const cost = withBest.gain - withPlayed.gain;
    if (withBest.mate) fix = t('review.comment.bestMates', { best, line: lineText(m.best.pv, 5) });
    else if (cost >= 1 && !problem) {
      fix = m.reply
        ? t('review.comment.costReply', { best, material: materialWord(cost), line: lineText(m.reply.pv) })
        : t('review.comment.costNoReply', { best, material: materialWord(cost) });
    } else fix = t('review.comment.betterWas', { best });
  }
  // Para jugadas buenas que ganan material
  const wins = m.best && !best && bestLine && bestLine.gain >= 2
    ? t('review.comment.wins', { material: materialWord(bestLine.gain), line: lineText(m.best.pv) }) : '';

  switch (m.cls) {
    case 'brilliant': return intro + t('review.comment.brilliant', { what }) + wins;
    case 'great':     return intro + t('review.comment.great', { label }) + wins;
    case 'best':      return intro + pick(ply, [
      t('review.comment.best1', { what }),
      t('review.comment.best2', { label }),
      t('review.comment.best3', { label }),
    ]) + wins;
    case 'excellent': return intro + pick(ply, [
      best ? t('review.comment.excellent1Best', { label, best }) : t('review.comment.excellent1', { label }),
      best ? t('review.comment.excellent2Best', { best }) : t('review.comment.excellent2'),
    ]);
    case 'good':      return intro + (best ? t('review.comment.goodBest', { label, best }) : t('review.comment.good', { label }));
    case 'inaccuracy':return intro + t('review.comment.inaccuracy', { label }) + (problem || fix);
    case 'mistake':   return intro + t('review.comment.mistake', { what }) + problem + fix;
    case 'miss':      return intro + t('review.comment.miss') + (fix || problem);
    case 'blunder':   return intro + t('review.comment.blunder', { label }) + problem + fix;
  }
}

/** Comentario general de la partida para la pantalla de resumen. */
export function summaryComment(
  data: GameReviewData, playerColor: Color | null,
  opts: { outcome?: 'win' | 'loss' | 'draw' | null; retracted?: RetractedMove[] } = {},
): string {
  const { outcome = null, retracted = [] } = opts;
  const sides: Color[] = playerColor ? [playerColor] : ['w', 'b'];
  const name = (c: Color) => (playerColor ? t('review.summary.you') : t(`speak.side.${c}`));
  const myMoves = playerColor ? data.moves.filter(m => m.color === playerColor).length : 0;
  const parts = sides.map(c => {
    const acc = data.accuracy[c];
    const k = data.counts[c];
    const bad = k.blunder + k.mistake;
    const good = k.brilliant + k.great;
    // El tono acompaña al resultado: una derrota no se festeja
    const tone = t(`review.summary.tone.${outcome === 'loss'
      ? (acc >= 75 ? 'lossGood' : acc >= 60 ? 'mixed' : 'hard')
      : acc >= 90 ? 'precise' : acc >= 75 ? 'solid' : acc >= 60 ? 'mixed' : 'hard'}`);
    let txt = t('review.summary.side', {
      name: name(c), tone, accuracy: formatPercent(acc, 1),
      retracted: c === playerColor && retracted.length ? t('review.summary.withRetracted') : '',
    });
    if (good) txt += t('review.summary.good', { count: good });
    if (bad) txt += t(good ? 'review.summary.badAfterGood' : 'review.summary.bad', { count: bad });
    return txt + '.';
  });
  const intro = outcome === 'win' ? t('review.summary.win')
    : outcome === 'draw' ? t('review.summary.draw')
    : outcome === 'loss' ? t(myMoves < 10 ? 'review.summary.lossShort' : 'review.summary.loss')
    : '';
  const badRetracted = retracted.filter(r => r.move.cls === 'blunder' || r.move.cls === 'mistake').length;
  const tb = retracted.length === 0 ? ''
    : t('review.summary.retracted', {
      count: retracted.length,
      bad: badRetracted ? t('review.summary.retractedBad', { count: badRetracted }) : '',
    });
  return `${intro}${parts.join(' ')}${tb}${t('review.summary.start')}`;
}

// ─── API ─────────────────────────────────────────────────────────────────────
export async function fetchReview(moves: string[], signal?: AbortSignal): Promise<GameReviewData> {
  const res = await fetch(`${API_URL}/review`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ moves }), signal,
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !Array.isArray(data?.moves)) {
    throw new Error(typeof data?.error === 'string' ? data.error : t('review.error.review'));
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
      body: JSON.stringify({ ...body, lang: lang.get() }),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      return { ok: false, text: typeof data?.error === 'string' ? data.error : t('review.error.explain') };
    }
    if (data?.coachAvailable === false || !data?.explanation) {
      return { ok: false, text: t('review.error.coachUnavailable') };
    }
    return { ok: true, text: data.explanation as string };
  } catch {
    return { ok: false, text: t('common.noConnection') };
  }
}
