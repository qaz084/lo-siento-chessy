// ─── El tablero en palabras ──────────────────────────────────────────────────
//
// Textos para lectores de pantalla (y para la voz del coach): el nombre de
// cada casilla, la pieza elegida con sus jugadas y la posición completa.
// Sin dependencias del navegador: solo chess.js.
import { Chess, type Square, type PieceSymbol, type Color } from 'chess.js';

const PIECE: Record<PieceSymbol, string> = {
  p: 'peón', n: 'caballo', b: 'alfil', r: 'torre', q: 'dama', k: 'rey',
};
const PIECES: Record<PieceSymbol, string> = {
  p: 'peones', n: 'caballos', b: 'alfiles', r: 'torres', q: 'damas', k: 'reyes',
};
/** Torre y dama son femeninas: "torre blanca", "dama seleccionada". */
const FEMININE: ReadonlySet<PieceSymbol> = new Set<PieceSymbol>(['r', 'q']);

export const pieceName = (p: PieceSymbol) => PIECE[p];

/** "peón blanco", "dama negra". */
export function pieceWithColor(p: PieceSymbol, c: Color): string {
  const fem = FEMININE.has(p);
  return `${PIECE[p]} ${c === 'w' ? (fem ? 'blanca' : 'blanco') : (fem ? 'negra' : 'negro')}`;
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** "a1 y f1", "a2, b2 y c2". */
function joinList(items: string[]): string {
  if (items.length <= 1) return items.join('');
  return `${items.slice(0, -1).join(', ')} y ${items[items.length - 1]}`;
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
  const parts: string[] = [sq, s.piece ? pieceWithColor(s.piece.type, s.piece.color) : 'vacía'];
  if (s.selected) parts.push(s.piece && FEMININE.has(s.piece.type) ? 'seleccionada' : 'seleccionado');
  if (s.check) parts.push('en jaque');
  if (s.target) parts.push(s.piece ? 'se puede capturar' : 'jugada posible');
  if (s.premove) parts.push('premove');
  return parts.join(', ');
}

/** "Caballo en g1 seleccionado. 2 jugadas: f3, h3". */
export function selectionText(p: PieceSymbol, sq: Square, targets: string[]): string {
  const head = `${cap(PIECE[p])} en ${sq} ${FEMININE.has(p) ? 'seleccionada' : 'seleccionado'}.`;
  if (targets.length === 0) return `${head} No tiene jugadas.`;
  return `${head} ${targets.length} ${targets.length === 1 ? 'jugada' : 'jugadas'}: ${targets.join(', ')}.`;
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
      return `${squares.length === 1 ? PIECE[type] : PIECES[type]} ${joinList(squares)}`;
    }).filter(Boolean);
    return `${c === 'w' ? 'Blancas' : 'Negras'}: ${groups.join(', ')}.`;
  };
  const parts = [bySide('w'), bySide('b')];
  if (g.isCheckmate()) parts.push(`Jaque mate. Ganan las ${g.turn() === 'w' ? 'negras' : 'blancas'}.`);
  else if (g.isStalemate()) parts.push('Ahogado: tablas.');
  else {
    parts.push(`Juegan ${g.turn() === 'w' ? 'blancas' : 'negras'}.`);
    if (g.inCheck()) parts.push('Jaque.');
  }
  const m = materialBalance(fen);
  parts.push(m === 0 ? 'Material igualado.'
    : `${m > 0 ? 'Blancas' : 'Negras'} tienen ${Math.abs(m)} ${Math.abs(m) === 1 ? 'punto' : 'puntos'} más de material.`);
  return parts.join(' ');
}

// ─── Jugadas en palabras ─────────────────────────────────────────────────────

/** Quién hizo la jugada, para armar la frase. */
export type MoveActor = 'you' | 'computer' | 'rival' | 'white' | 'black';

export type AnnounceDetail = 'brief' | 'full';

const ARTICLE: Record<PieceSymbol, string> = {
  p: 'el peón', n: 'el caballo', b: 'el alfil', r: 'la torre', q: 'la dama', k: 'el rey',
};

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

/** Sujeto y verbo de cada actor: "La computadora jugó", "Jugaste". */
const SUBJECT: Record<MoveActor, { played: string; captured: string; short: string }> = {
  you:      { played: 'Jugaste',            captured: 'Capturaste',             short: 'Vos' },
  computer: { played: 'La computadora jugó', captured: 'La computadora capturó', short: 'Computadora' },
  rival:    { played: 'Tu rival jugó',      captured: 'Tu rival capturó',        short: 'Rival' },
  white:    { played: 'Blancas jugaron',    captured: 'Blancas capturaron',      short: 'Blancas' },
  black:    { played: 'Negras jugaron',     captured: 'Negras capturaron',       short: 'Negras' },
};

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
  const subj = SUBJECT[actor];
  let body: string;
  if (m.flags.includes('k') || m.flags.includes('q')) {
    const castle = m.flags.includes('k') ? 'enroque corto' : 'enroque largo';
    body = actor === 'you' ? cap(castle) : `${subj.short}: ${castle}`;
  } else if (detail === 'brief') {
    body = `${subj.short}: ${PIECE[m.piece]} ${m.captured ? 'captura en' : 'a'} ${m.to}${m.promotion ? `, corona ${PIECE[m.promotion]}` : ''}`;
  } else if (m.promotion) {
    const how = m.captured ? `capturando en ${m.to}` : `en ${m.to}`;
    body = `${subj.short}: el peón corona ${PIECE[m.promotion]} ${how}`;
  } else if (m.captured) {
    body = `${subj.captured} ${ARTICLE[m.captured]} en ${m.to} con ${ARTICLE[m.piece]}`;
  } else {
    body = `${subj.played} ${PIECE[m.piece]} de ${m.from} a ${m.to}`;
  }

  const g = new Chess(fenAfter);
  const parts = [body];
  let critical = false;
  if (g.isCheckmate()) {
    critical = true;
    const winner = m.color;
    parts.push(you ? (winner === you ? 'Jaque mate. Ganaste' : 'Jaque mate. Perdiste')
      : `Jaque mate. Ganan las ${winner === 'w' ? 'blancas' : 'negras'}`);
  } else if (g.isStalemate()) {
    critical = true;
    parts.push('Ahogado: tablas');
  } else if (g.isDraw()) {
    critical = true;
    parts.push(g.isInsufficientMaterial() ? 'Tablas por material insuficiente'
      : g.isThreefoldRepetition() ? 'Tablas por triple repetición' : 'Tablas');
  } else if (g.inCheck()) {
    critical = true;
    parts.push('Jaque');
  }
  return { text: parts.join('. ') + '.', critical };
}

/** SAN suelta en palabras, para la voz: "Nf3" → "caballo a f3", "O-O" → "enroque corto". */
export function sanToWords(san: string): string {
  const clean = san.replace(/[!?]+$/, '');
  if (/^O-O-O/.test(clean)) return 'enroque largo';
  if (/^O-O/.test(clean)) return 'enroque corto';
  const m = clean.match(/^([KQRBN])?([a-h]?[1-8]?)(x)?([a-h][1-8])(=([QRBN]))?([+#])?$/);
  if (!m) return san;
  const letter: Record<string, PieceSymbol> = { K: 'k', Q: 'q', R: 'r', B: 'b', N: 'n' };
  const piece = PIECE[letter[m[1] ?? ''] ?? 'p'];
  let out = m[3] ? `${piece} captura en ${m[4]}` : `${piece} a ${m[4]}`;
  if (m[6]) out += `, corona ${PIECE[letter[m[6]]]}`;
  if (m[7] === '+') out += ', jaque';
  if (m[7] === '#') out += ', jaque mate';
  return out;
}

/** Reemplaza las jugadas SAN dentro de un texto por palabras (para la voz). */
export function sanInTextToWords(text: string): string {
  return text.replace(/\b(\d+\.(?:\.\.)?\s?)?(O-O(?:-O)?|[KQRBN]?[a-h]?[1-8]?x?[a-h][1-8](?:=[QRBN])?[+#]?)(?=[\s.,;:!?)]|$)/g,
    (_all, _num, san: string) => sanToWords(san));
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
