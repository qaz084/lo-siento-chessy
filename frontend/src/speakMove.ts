// ─── El tablero en palabras ──────────────────────────────────────────────────
//
// Textos para lectores de pantalla (y para la voz del coach): el nombre de
// cada casilla, la pieza elegida con sus jugadas y la posición completa.
// Sin dependencias del navegador: chess.js y los textos de i18n (en el
// idioma elegido, con la concordancia de cada uno en el diccionario).
import { Chess, type Square, type PieceSymbol, type Color } from 'chess.js';
import { LOCALE, lang, t } from './i18n';

/** Nombre de la pieza en el idioma actual: "caballo", "knight", "cavalo". */
export const pieceName = (p: PieceSymbol) => t(`speak.piece.${p}`);
const piecesName = (p: PieceSymbol) => t(`speak.pieces.${p}`);
/** Con artículo: "la dama", "the queen", "a dama". */
const thePiece = (p: PieceSymbol) => t(`speak.the.${p}`);

/** "peón blanco", "dama negra" (con la concordancia de cada idioma). */
export function pieceWithColor(p: PieceSymbol, c: Color): string {
  return t(`speak.${c === 'w' ? 'white' : 'black'}.${p}`);
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** "a1 y f1", "a2, b2 y c2" (Intl.ListFormat: "and", "e"…). */
function joinList(items: string[]): string {
  try {
    return new Intl.ListFormat(LOCALE[lang.get()], { type: 'conjunction' }).format(items);
  } catch {
    return items.join(', ');
  }
}

export interface SquareState {
  piece: { type: PieceSymbol; color: Color } | null;
  /** Destino posible de la pieza elegida. */
  target?: boolean;
  /** Rey en jaque. */
  check?: boolean;
  selected?: boolean;
  /** Parte del premove cargado. */
  premove?: boolean;
}

/** Nombre accesible de una casilla: "e4, peón blanco", "d5, vacía, jugada posible". */
export function squareLabel(sq: Square, s: SquareState): string {
  const parts: string[] = [sq, s.piece ? pieceWithColor(s.piece.type, s.piece.color) : t('speak.square.empty')];
  if (s.selected) parts.push(t(`speak.selected.${s.piece?.type ?? 'p'}`));
  if (s.check) parts.push(t('speak.square.inCheck'));
  if (s.target) parts.push(t(s.piece ? 'speak.square.capturable' : 'speak.square.target'));
  if (s.premove) parts.push(t('speak.square.premove'));
  return parts.join(', ');
}

/** "Caballo en g1 seleccionado. 2 jugadas: f3, h3". */
export function selectionText(p: PieceSymbol, sq: Square, targets: string[]): string {
  const head = t('speak.selection', { piece: cap(pieceName(p)), square: sq, selected: t(`speak.selected.${p}`) });
  if (targets.length === 0) return `${head} ${t('speak.noMoves')}`;
  return `${head} ${t('speak.movesList', { count: targets.length, list: targets.join(', ') })}`;
}

const VALUE: Record<PieceSymbol, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
const ORDER: PieceSymbol[] = ['k', 'q', 'r', 'b', 'n', 'p'];

/** Diferencia de material (blancas − negras), en puntos. */
export function materialBalance(fen: string): number {
  let diff = 0;
  for (const row of new Chess(fen).board()) for (const c of row) {
    if (c) diff += (c.color === 'w' ? 1 : -1) * VALUE[c.type];
  }
  return diff;
}

/**
 * La posición completa: "Blancas: rey g1, dama d1, torres a1 y f1… Negras: …",
 * con el turno, si hay jaque y la diferencia de material.
 */
export function describePosition(fen: string): string {
  const g = new Chess(fen);
  const bySide = (c: Color) => {
    const groups = ORDER.map(type => {
      const squares: string[] = [];
      for (const row of g.board()) for (const cell of row) {
        if (cell && cell.color === c && cell.type === type) squares.push(cell.square);
      }
      squares.sort((a, b) => (a[0] === b[0] ? a[1].localeCompare(b[1]) : a[0].localeCompare(b[0])));
      if (squares.length === 0) return null;
      return `${squares.length === 1 ? pieceName(type) : piecesName(type)} ${joinList(squares)}`;
    }).filter(Boolean);
    return `${t(`speak.side.${c}`)}: ${groups.join(', ')}.`;
  };
  const parts = [bySide('w'), bySide('b')];
  if (g.isCheckmate()) parts.push(`${t(g.turn() === 'w' ? 'speak.end.mateB' : 'speak.end.mateW')}.`);
  else if (g.isStalemate()) parts.push(`${t('speak.end.stalemate')}.`);
  else {
    parts.push(`${t(`speak.turn.${g.turn()}`)}.`);
    if (g.inCheck()) parts.push(`${t('speak.check')}.`);
  }
  const m = materialBalance(fen);
  parts.push(`${m === 0 ? t('speak.materialEven') : t(`speak.materialUp.${m > 0 ? 'w' : 'b'}`, { count: Math.abs(m) })}.`);
  return parts.join(' ');
}

// ─── Jugadas en palabras ─────────────────────────────────────────────────────

/** Quién hizo la jugada, para armar la frase. */
export type MoveActor = 'you' | 'computer' | 'rival' | 'white' | 'black';

export type AnnounceDetail = 'brief' | 'full';

interface VerboseMove {
  color: Color; piece: PieceSymbol; from: string; to: string;
  captured?: PieceSymbol; promotion?: PieceSymbol; flags: string; san: string;
}

/** La jugada que lleva de `prevFen` a `fen` (solo hacia adelante), o null. */
export function moveBetween(prevFen: string, fen: string): VerboseMove | null {
  const place = (f: string) => f.split(' ').slice(0, 2).join(' ');
  if (place(prevFen) === place(fen)) return null;
  try {
    const g = new Chess(prevFen);
    for (const m of g.moves({ verbose: true })) {
      g.move(m);
      const hit = place(g.fen()) === place(fen);
      g.undo();
      if (hit) return m as VerboseMove;
    }
  } catch { /* FEN inválido */ }
  return null;
}

/** Sujeto y verbo de cada actor: "La computadora jugó", "Jugaste" (speak.actor.*). */
const subject = (actor: MoveActor) => ({
  played: t(`speak.actor.${actor}.played`),
  captured: t(`speak.actor.${actor}.captured`),
  short: t(`speak.actor.${actor}.short`),
});

export interface SpokenMove {
  text: string;
  /** Jaque, mate o fin de partida: va a la región "assertive". */
  critical: boolean;
}

/**
 * Una jugada de chess.js en una frase natural:
 *   "La computadora jugó caballo de g8 a f6"
 *   "Tu rival capturó en e4 con el alfil. Jaque"
 *   "Enroque corto" · "El peón corona dama en e8" · "Jaque mate. Ganaste"
 * `fenAfter` (la posición después) sirve para saber si hay jaque, mate o tablas.
 * En "brief" solo va la jugada (y el jaque o el mate, que son críticos).
 */
export function speakMove(m: VerboseMove, fenAfter: string, actor: MoveActor, detail: AnnounceDetail = 'full', you: Color | null = null): SpokenMove {
  const subj = subject(actor);
  let body: string;
  if (m.flags.includes('k') || m.flags.includes('q')) {
    const castle = t(m.flags.includes('k') ? 'speak.castle.short' : 'speak.castle.long');
    body = actor === 'you' ? cap(castle) : t('speak.castleBy', { who: subj.short, castle });
  } else if (detail === 'brief') {
    body = t(m.captured ? 'speak.brief.capture' : 'speak.brief.move', { who: subj.short, piece: pieceName(m.piece), to: m.to })
      + (m.promotion ? t('speak.promotesTo', { piece: pieceName(m.promotion) }) : '');
  } else if (m.promotion) {
    body = t(m.captured ? 'speak.promoteCapture' : 'speak.promote', { who: subj.short, piece: pieceName(m.promotion), to: m.to });
  } else if (m.captured) {
    body = t('speak.capture', { subject: subj.captured, captured: thePiece(m.captured), to: m.to, piece: thePiece(m.piece) });
  } else {
    body = t('speak.move', { subject: subj.played, piece: pieceName(m.piece), from: m.from, to: m.to });
  }

  const g = new Chess(fenAfter);
  const parts = [body];
  let critical = false;
  if (g.isCheckmate()) {
    critical = true;
    const winner = m.color;
    parts.push(t(you ? (winner === you ? 'speak.end.mateYouWin' : 'speak.end.mateYouLose')
      : winner === 'w' ? 'speak.end.mateW' : 'speak.end.mateB'));
  } else if (g.isStalemate()) {
    critical = true;
    parts.push(t('speak.end.stalemate'));
  } else if (g.isDraw()) {
    critical = true;
    parts.push(t(g.isInsufficientMaterial() ? 'speak.end.insufficient'
      : g.isThreefoldRepetition() ? 'speak.end.threefold' : 'speak.end.draw'));
  } else if (g.inCheck()) {
    critical = true;
    parts.push(t('speak.check'));
  }
  return { text: parts.join('. ') + '.', critical };
}

/** SAN suelta en palabras, para la voz: "Nf3" → "caballo a f3", "O-O" → "enroque corto". */
export function sanToWords(san: string): string {
  const clean = san.replace(/[!?]+$/, '');
  if (/^O-O-O/.test(clean)) return t('speak.castle.long');
  if (/^O-O/.test(clean)) return t('speak.castle.short');
  const m = clean.match(/^([KQRBN])?([a-h]?[1-8]?)(x)?([a-h][1-8])(=([QRBN]))?([+#])?$/);
  if (!m) return san;
  const letter: Record<string, PieceSymbol> = { K: 'k', Q: 'q', R: 'r', B: 'b', N: 'n' };
  const piece = pieceName(letter[m[1] ?? ''] ?? 'p');
  let out = t(m[3] ? 'speak.san.takes' : 'speak.san.to', { piece, to: m[4] });
  if (m[6]) out += t('speak.promotesTo', { piece: pieceName(letter[m[6]]) });
  if (m[7] === '+') out += t('speak.san.check');
  if (m[7] === '#') out += t('speak.san.mate');
  return out;
}

/**
 * Reemplaza las jugadas SAN dentro de un texto por palabras (para la voz).
 * Una casilla sola ("e4") es ambigua: puede ser la jugada de peón o la
 * casilla misma ("controla e4"). Se lee como jugada solo si tiene número
 * ("1. e4", "12...d5") o sigue a otra jugada ("1. e4 e5"); si no, queda
 * como casilla. Las de pieza, capturas, coronaciones, jaques y enroques son
 * siempre jugadas.
 */
export function sanInTextToWords(text: string): string {
  const SAN = /(^|[^\w.])(\d+\.(?:\.\.)?\s?)?(O-O(?:-O)?[+#]?|[KQRBN][a-h]?[1-8]?x?[a-h][1-8][+#]?|[a-h]x[a-h][1-8](?:=[QRBN])?[+#]?|[a-h][1-8](?:=[QRBN])?[+#]?)(?=[\s.,;:!?)]|$)/g;
  let lastMoveEnd = -1;
  return text.replace(SAN, (all: string, pre: string, num: string | undefined, san: string, offset: number) => {
    const start = offset + pre.length;
    const bare = /^[a-h][1-8]$/.test(san);
    const afterMove = lastMoveEnd >= 0 && /^\s+$/.test(text.slice(lastMoveEnd, start));
    if (bare && !num && !afterMove) return all;
    lastMoveEnd = offset + all.length;
    return pre + sanToWords(san);
  });
}

const ACTORS_CACHE = new Map<string, Partial<Record<Color, MoveActor>>>();
/**
 * Actores de una partida en la que jugás con `you` contra `other` (la
 * computadora o un rival). Devuelve siempre el mismo objeto para los mismos
 * datos (Board está memoizado). `you` null: sin actores (blancas/negras).
 */
export function actorsFor(you: Color | null, other: 'computer' | 'rival'): Partial<Record<Color, MoveActor>> | undefined {
  if (!you) return undefined;
  const key = `${you}|${other}`;
  let a = ACTORS_CACHE.get(key);
  if (!a) {
    a = { [you]: 'you', [you === 'w' ? 'b' : 'w']: other };
    ACTORS_CACHE.set(key, a);
  }
  return a;
}
