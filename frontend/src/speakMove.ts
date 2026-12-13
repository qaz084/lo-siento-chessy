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
