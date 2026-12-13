// ─── Estilo de juego de cada entrenador ─────────────────────────────────────
//
// Dos piezas, usadas tanto por la PC (cuando jugás contra ella) como por el
// coach (cuando te recomienda una jugada):
//
//  1. Repertorio de aperturas: líneas clásicas que encajan con el carácter de
//     cada arquetipo (Clásico: 1.e4, Ruy López, Najdorf, India de Rey; Estratega:
//     repertorio universal, Berlinesa, Sveshnikov; Táctico: 1.e4/Londres,
//     India de Rey, Najdorf, Berlinesa; Tormenta: 1.d4/1.e4, Najdorf, India
//     de Rey, Grünfeld; Boa: 1.e4 con Ruy López, Caro-Kann, Ortodoxa;
//     Purista: Gambito de Dama, Ruy López, 1...e5). Mientras la partida siga dentro del
//     repertorio, se juega de ahí.
//  2. Preferencias de jugada: entre jugadas de calidad parecida según
//     Stockfish, un sesgo (en centipeones) hacia lo que ese arquetipo elegiría.
//     El sesgo es chico a propósito: cambia el CARÁCTER de la partida sin
//     regalar material ni bajar la fuerza del nivel elegido.
import { Chess, type Square, type PieceSymbol, type Color } from 'chess.js';

export type CoachId = 'estratega' | 'tactico' | 'clasico' | 'tormenta' | 'boa' | 'purista';

// ─── 1. REPERTORIOS ─────────────────────────────────────────────────────────
// Cada línea es una secuencia de jugadas en SAN desde la posición inicial.
// Solo se toman las jugadas del color del repertorio; las del rival marcan
// el camino (si el rival se sale de la línea, se deja de usar el libro).
interface Repertoire { white: string[]; black: string[]; }

const REPERTOIRES: Record<CoachId, Repertoire> = {
  clasico: {
    white: [
      // 1.e4 siempre. Ruy López, incluida la Variante del Cambio
      'e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7 Re1 b5 Bb3 d6 c3 O-O h3',
      'e4 e5 Nf3 Nc6 Bb5 a6 Bxc6 dxc6 O-O',
      'e4 e5 Nf3 Nc6 Bb5 Nf6 O-O',
      'e4 e5 Nf3 Nf6 Nxe5 d6 Nf3 Nxe4 d4',
      // Contra la Siciliana: abierta, con el ataque Sozin (Bc4)
      'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6 Bc4',
      'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 g6 Be3',
      'e4 c5 Nf3 Nc6 d4 cxd4 Nxd4 Nf6 Nc3 d6 Bc4',
      'e4 c5 Nf3 e6 d4 cxd4 Nxd4 a6 Bd3',
      // Francesa Winawer y Caro-Kann de Dos Caballos
      'e4 e6 d4 d5 Nc3 Bb4 e5 c5 a3',
      'e4 e6 d4 d5 Nc3 Nf6 Bg5',
      'e4 c6 Nc3 d5 Nf3 Bg4 h3',
      'e4 d5 exd5 Qxd5 Nc3 Qa5 d4 Nf6 Nf3',
      'e4 Nf6 e5 Nd5 d4 d6 Nf3',
      'e4 g6 d4 Bg7 Nc3 d6 Nf3',
      'e4 d6 d4 Nf6 Nc3 g6 Nf3',
    ],
    black: [
      // Najdorf, incluido el "peón envenenado" (Qb6)
      'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6 Bg5 e6 f4 Qb6',
      'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6 Be3 e5',
      'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6 Be2 e5',
      'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6 Bc4 e6',
      'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6 f3 e5',
      'e4 c5 Nf3 d6 Bb5+ Bd7',
      'e4 c5 Nc3 Nc6',
      'e4 c5 c3 d5',
      // India de Rey y Grünfeld
      'd4 Nf6 c4 g6 Nc3 Bg7 e4 d6 Nf3 O-O Be2 e5',
      'd4 Nf6 c4 g6 Nc3 Bg7 e4 d6 f3 O-O',
      'd4 Nf6 c4 g6 Nc3 d5 cxd5 Nxd5 e4 Nxc3 bxc3 Bg7',
      'd4 Nf6 c4 g6 g3 Bg7 Bg2 O-O',
      'd4 Nf6 Nf3 g6 c4 Bg7 Nc3 O-O',
      'd4 Nf6 Nf3 g6 Bf4 Bg7',
      'd4 Nf6 Bg5 Ne4',
      'c4 Nf6 Nc3 g6',
      'Nf3 Nf6 c4 g6',
    ],
  },
  estratega: {
    white: [
      // Universal: e4, d4, Nf3 y c4. Busca posiciones jugables, no teoría forzada
      'e4 e5 Nf3 Nc6 Bb5 Nf6 d3',
      'e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7 Re1',
      'e4 e5 Nf3 Nc6 Bc4 Bc5 c3 Nf6 d3',
      'e4 c5 Nf3 d6 Bb5+',
      'e4 c5 Nf3 Nc6 Bb5',
      'e4 c5 Nf3 e6 d4 cxd4 Nxd4',
      'e4 e6 d4 d5 Nd2 Nf6 e5',
      'e4 c6 d4 d5 Nc3 dxe4 Nxe4 Bf5 Ng3',
      'd4 Nf6 c4 e6 Nf3 d5 Nc3 Be7 Bf4',
      'd4 d5 c4 e6 Nc3 Nf6 cxd5 exd5 Bg5',
      'd4 Nf6 c4 g6 Nc3 d5 cxd5 Nxd5 e4 Nxc3 bxc3 Bg7 Nf3',
      'd4 Nf6 c4 g6 Nc3 Bg7 e4 d6 Nf3 O-O Be2 e5 O-O',
      'Nf3 d5 g3 Nf6 Bg2',
      'Nf3 Nf6 c4 g6 Nc3',
      'c4 e5 Nc3 Nf6 Nf3 Nc6 g3',
    ],
    black: [
      // Berlinesa (con el final sin damas) y Sveshnikov
      'e4 e5 Nf3 Nc6 Bb5 Nf6 O-O Nxe4 d4 Nd6 Bxc6 dxc6 dxe5 Nf5 Qxd8+ Kxd8',
      'e4 e5 Nf3 Nc6 Bb5 Nf6 d3 Bc5',
      'e4 e5 Nf3 Nc6 Bc4 Bc5 c3 Nf6 d3 d6',
      'e4 c5 Nf3 Nc6 d4 cxd4 Nxd4 Nf6 Nc3 e5 Ndb5 d6 Bg5 a6 Na3 b5',
      'e4 c5 Nf3 Nc6 Bb5 g6',
      // Contra 1.d4: Nimzoindia y Gambito de Dama declinado
      'd4 Nf6 c4 e6 Nc3 Bb4 e3 O-O',
      'd4 Nf6 c4 e6 Nf3 d5 Nc3 Be7',
      'd4 Nf6 c4 e6 g3 d5 Bg2 Be7',
      'd4 d5 c4 e6 Nc3 Nf6 Nf3 Be7',
      'd4 Nf6 Bf4 d5',
      'Nf3 Nf6 c4 e6',
      'c4 e5 Nc3 Nf6',
    ],
  },
  tactico: {
    white: [
      // 1.e4 con Italiana/Ruy López, y el Sistema Londres (práctico para el blitz)
      'e4 e5 Nf3 Nc6 Bc4 Bc5 c3 Nf6 d3',
      'e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7 Re1',
      'e4 e5 Nf3 Nc6 Bb5 Nf6 O-O Nxe4 Re1',
      'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6 Be3',
      'e4 c5 Nf3 Nc6 Bb5',
      'e4 c5 Nf3 e6 d4 cxd4 Nxd4',
      'e4 e6 d4 d5 Nc3 Nf6 e5',
      'e4 c6 d4 d5 e5 Bf5 Nf3',
      'd4 d5 Bf4 Nf6 e3 e6 Nf3',
      'd4 Nf6 Bf4 g6 e3 Bg7 Nf3',
      'd4 Nf6 Bf4 e6 e3 c5 Nd2',
    ],
    black: [
      // Berlinesa y Najdorf contra 1.e4; India de Rey y Grünfeld contra 1.d4
      'e4 e5 Nf3 Nc6 Bb5 Nf6 O-O Nxe4 d4 Nd6',
      'e4 e5 Nf3 Nc6 Bc4 Nf6',
      'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6',
      'd4 Nf6 c4 g6 Nc3 Bg7 e4 d6 Nf3 O-O Be2 e5',
      'd4 Nf6 c4 g6 Nf3 Bg7 g3 O-O Bg2 d6',
      'd4 Nf6 c4 g6 Nc3 d5 cxd5 Nxd5 e4 Nxc3 bxc3 Bg7',
      'd4 Nf6 Bf4 g6',
      'd4 Nf6 Nf3 g6',
      'c4 e5',
      'Nf3 Nf6 c4 g6',
    ],
  },
  tormenta: {
    white: [
      // Sobre todo 1.d4 (con el sistema Petrosian contra la India de Dama) y,
      // también 1.e4 con el Ataque Inglés y la Escocesa
      'd4 Nf6 c4 e6 Nf3 b6 a3',
      'd4 Nf6 c4 e6 Nc3 Bb4 Qc2',
      'd4 Nf6 c4 e6 Nf3 d5 Nc3 Be7 Bf4',
      'd4 Nf6 c4 g6 Nc3 Bg7 e4 d6 Nf3 O-O Be2 e5 O-O',
      'd4 Nf6 c4 g6 Nc3 d5 cxd5 Nxd5 e4 Nxc3 bxc3 Bg7 Nf3',
      'd4 d5 c4 e6 Nc3 Be7 cxd5 exd5 Bf4',
      'd4 d5 c4 c6 Nf3 Nf6 Nc3 dxc4 a4',
      'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6 Be3',
      'e4 c5 Nf3 e6 d4 cxd4 Nxd4 Nc6 Nc3',
      'e4 c5 Nf3 Nc6 d4 cxd4 Nxd4 Nf6 Nc3 d6 Bg5',
      'e4 e5 Nf3 Nc6 d4 exd4 Nxd4 Nf6 Nxc6 bxc6 e5',
      'e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7 Re1 b5 Bb3 d6 c3 O-O h3',
      'e4 e6 d4 d5 Nc3 Nf6 e5 Nfd7 f4',
      'e4 c6 d4 d5 Nc3 dxe4 Nxe4 Bf5 Ng3 Bg6 h4',
    ],
    black: [
      // Najdorf y Scheveningen contra 1.e4; India de Rey y Grünfeld contra 1.d4
      'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6 Be3 e5',
      'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6 Bg5 e6',
      'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6 Be2 e6',
      'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6 Bc4 e6',
      'e4 c5 Nf3 e6 d4 cxd4 Nxd4 Nf6 Nc3 d6',
      'e4 c5 Nf3 d6 Bb5+ Bd7',
      'e4 c5 Nc3 Nc6',
      'e4 c5 c3 d5',
      'd4 Nf6 c4 g6 Nc3 Bg7 e4 d6 Nf3 O-O Be2 e5',
      'd4 Nf6 c4 g6 Nc3 Bg7 e4 d6 f3 O-O',
      'd4 Nf6 c4 g6 Nc3 d5 cxd5 Nxd5 e4 Nxc3 bxc3 Bg7',
      'd4 Nf6 c4 g6 Nf3 Bg7 g3 O-O Bg2 d6',
      'd4 Nf6 Nf3 g6',
      'd4 Nf6 Bf4 g6',
      'c4 Nf6 Nc3 g6',
      'Nf3 Nf6 c4 g6',
    ],
  },
  boa: {
    white: [
      // 1.e4 clásico: Ruy López cerrada, Siciliana abierta con Nb5/c4 para
      // ahogar, Tarrasch contra la Francesa; después también 1.d4
      'e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7 Re1 b5 Bb3 d6 c3 O-O h3',
      'e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Nxe4 d4 b5 Bb3 d5 dxe5 Be6',
      'e4 e5 Nf3 Nf6 Nxe5 d6 Nf3 Nxe4 d4',
      'e4 c5 Nf3 e6 d4 cxd4 Nxd4 Nc6 Nb5 d6 c4 Nf6 N1c3 a6 Na3',
      'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6 Be2 e5 Nb3',
      'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 e6 Be2',
      'e4 c5 Nf3 Nc6 d4 cxd4 Nxd4 Nf6 Nc3 e5 Ndb5 d6 Bg5',
      'e4 e6 d4 d5 Nd2 c5 exd5 exd5 Ngf3 Nc6 Bb5',
      'e4 e6 d4 d5 Nd2 Nf6 e5 Nfd7 Bd3 c5 c3',
      'e4 c6 d4 d5 Nc3 dxe4 Nxe4 Bf5 Ng3 Bg6 h4 h6 Nf3',
      'e4 d6 d4 Nf6 Nc3 g6 Nf3',
      'd4 Nf6 c4 e6 Nf3 d5 Nc3 Be7 Bg5',
      'd4 Nf6 c4 e6 Nf3 b6 g3',
    ],
    black: [
      // Caro-Kann y la Ruy López cerrada (Zaitsev) contra 1.e4; Ortodoxa,
      // India de Dama y Nimzoindia contra 1.d4
      'e4 c6 d4 d5 Nc3 dxe4 Nxe4 Nd7',
      'e4 c6 d4 d5 e5 Bf5',
      'e4 c6 d4 d5 exd5 cxd5',
      'e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7 Re1 b5 Bb3 d6 c3 O-O h3 Bb7',
      'e4 e5 Nf3 Nc6 Bc4 Nf6',
      'd4 Nf6 c4 e6 Nf3 b6 g3 Bb7 Bg2 Be7',
      'd4 Nf6 c4 e6 Nf3 d5 Nc3 Be7',
      'd4 Nf6 c4 e6 Nc3 Bb4 e3 O-O',
      'd4 Nf6 c4 e6 Nc3 Bb4 Qc2 O-O',
      'd4 Nf6 Nf3 e6',
      'd4 Nf6 Bf4 e6',
      'c4 Nf6 Nc3 e6',
      'Nf3 Nf6 c4 e6',
    ],
  },
  purista: {
    white: [
      // Gambito de Dama con el plan de liberación clásico, la Nimzoindia con
      // Qc2 y 1.e4 con Ruy López
      'd4 d5 Nf3 Nf6 c4 e6 Bg5 Nbd7 e3 Be7 Nc3 O-O Rc1',
      'd4 d5 c4 e6 Nc3 Nf6 Bg5 Be7 e3 O-O Nf3 Nbd7 Rc1 c6 Bd3 dxc4 Bxc4',
      'd4 d5 c4 c6 Nf3 Nf6 e3',
      'd4 d5 c4 dxc4 Nf3 Nf6 e3 e6 Bxc4',
      'd4 Nf6 c4 e6 Nc3 Bb4 Qc2',
      'd4 Nf6 Nf3 e6 c4 b6 g3',
      'd4 Nf6 c4 g6 Nc3 d5 cxd5 Nxd5 e4',
      'e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7 Re1 b5 Bb3 d6 c3',
      'e4 e5 Nf3 Nc6 Bb5 Nf6 O-O d6 d4',
      'e4 e6 d4 d5 Nc3 Nf6 Bg5',
      'e4 c5 Nf3 Nc6 d4 cxd4 Nxd4',
      'e4 c6 d4 d5 Nc3 dxe4 Nxe4',
    ],
    black: [
      // 1...e5 contra 1.e4 y la Ortodoxa (con ...dxc4 y ...Nd5 para liberar)
      'e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7 Re1 b5 Bb3 d6 c3 O-O',
      'e4 e5 Nf3 Nc6 Bb5 a6 Bxc6 dxc6',
      'e4 e5 Nf3 Nc6 Bc4 Bc5 c3 Nf6',
      'e4 e5 Nf3 Nc6 d4 exd4 Nxd4 Nf6',
      'e4 e5 Nf3 Nc6 Nc3 Nf6',
      'e4 e5 Nc3 Nf6',
      'd4 d5 c4 e6 Nc3 Nf6 Bg5 Be7 e3 O-O Nf3 Nbd7 Rc1 c6 Bd3 dxc4 Bxc4 Nd5',
      'd4 d5 c4 e6 Nf3 Nf6',
      'd4 Nf6 c4 e6 Nc3 Bb4',
      'd4 Nf6 c4 e6 Nf3 b6',
      'd4 d5 Nf3 Nf6',
      'c4 e5',
      'Nf3 d5',
    ],
  },
};

// Clave de posición: piezas, turno y enroques (sin contadores ni captura al
// paso, así las transposiciones caen en la misma entrada).
const positionKey = (fen: string) => fen.split(' ').slice(0, 3).join(' ');

type Book = Map<string, string[]>; // posición → jugadas UCI candidatas

function buildBook(rep: Repertoire): Book {
  const book: Book = new Map();
  const add = (lines: string[], side: Color) => {
    for (const line of lines) {
      const g = new Chess();
      for (const san of line.split(' ')) {
        const key = positionKey(g.fen());
        const turn = g.turn();
        const m = g.move(san); // tira si la línea está mal escrita (lo cubre un test)
        if (turn !== side) continue;
        const uci = m.from + m.to + (m.promotion ?? '');
        const list = book.get(key) ?? [];
        if (!list.includes(uci)) list.push(uci);
        book.set(key, list);
      }
    }
  };
  add(rep.white, 'w');
  add(rep.black, 'b');
  return book;
}

const BOOKS: Record<CoachId, Book> = {
  clasico: buildBook(REPERTOIRES.clasico),
  estratega:  buildBook(REPERTOIRES.estratega),
  tactico:  buildBook(REPERTOIRES.tactico),
  tormenta:   buildBook(REPERTOIRES.tormenta),
  boa:     buildBook(REPERTOIRES.boa),
  purista: buildBook(REPERTOIRES.purista),
};

// Teoría: TODAS las jugadas de todas las líneas (de ambos bandos), para marcar
// jugadas "teóricas" al revisar una partida.
const THEORY: Set<string> = (() => {
  const set = new Set<string>();
  for (const rep of Object.values(REPERTOIRES)) {
    for (const line of [...rep.white, ...rep.black]) {
      const g = new Chess();
      for (const san of line.split(' ')) {
        const key = positionKey(g.fen());
        const m = g.move(san);
        set.add(key + '|' + m.from + m.to + (m.promotion ?? ''));
      }
    }
  }
  return set;
})();

/** ¿La jugada (UCI) en esta posición es parte de alguna línea teórica conocida? */
export function isTheoryMove(fen: string, uci: string): boolean {
  return THEORY.has(positionKey(fen) + '|' + uci);
}

/** Jugadas de repertorio del coach en esta posición (UCI). Vacío = fuera del libro. */
export function bookMoves(coach: CoachId, fen: string): string[] {
  return BOOKS[coach].get(positionKey(fen)) ?? [];
}

/** Una jugada de repertorio al azar (UCI), o null. */
export function pickBookMove(coach: CoachId, fen: string, random = Math.random): string | null {
  const moves = bookMoves(coach, fen);
  return moves.length ? moves[Math.floor(random() * moves.length)] : null;
}

// ─── 2. PREFERENCIAS DE JUGADA ──────────────────────────────────────────────
const VALUE: Record<PieceSymbol, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
const fileOf = (sq: Square) => sq.charCodeAt(0) - 97; // 0..7
const rankOf = (sq: Square) => sq.charCodeAt(1) - 49; // 0..7
const dist = (a: Square, b: Square) =>
  Math.max(Math.abs(fileOf(a) - fileOf(b)), Math.abs(rankOf(a) - rankOf(b)));
const centerDist = (sq: Square) =>
  Math.max(Math.abs(fileOf(sq) - 3.5), Math.abs(rankOf(sq) - 3.5));

function findKing(g: Chess, color: Color): Square | null {
  for (const row of g.board()) for (const c of row) {
    if (c && c.type === 'k' && c.color === color) return c.square;
  }
  return null;
}

/** Peones doblados + aislados de un color (debilidades de estructura). */
function pawnWeaknesses(g: Chess, color: Color): number {
  const files = new Array(8).fill(0);
  for (const row of g.board()) for (const c of row) {
    if (c && c.type === 'p' && c.color === color) files[fileOf(c.square)]++;
  }
  let weak = 0;
  for (let f = 0; f < 8; f++) {
    if (files[f] > 1) weak += files[f] - 1;
    if (files[f] > 0 && !(files[f - 1] > 0) && !(files[f + 1] > 0)) weak += files[f];
  }
  return weak;
}

/** Material sin peones de los dos bandos (para saber si es un final). */
function pieceMaterial(g: Chess): number {
  let total = 0;
  for (const row of g.board()) for (const c of row) {
    if (c && c.type !== 'p' && c.type !== 'k') total += VALUE[c.type];
  }
  return total;
}

/** Rasgos de una jugada que distinguen un estilo de otro. */
export interface MoveFeatures {
  check: boolean;
  mate: boolean;
  captured: number;          // valor de lo capturado (0 = no captura)
  equalTrade: boolean;       // cambio de piezas de igual valor (no peones)
  queenTrade: boolean;
  bishopForKnight: boolean;  // entrega la pareja de alfiles
  knightTakesBishop: boolean;
  development: boolean;      // pieza menor sale de la primera fila en la apertura
  castle: boolean;
  earlyQueen: boolean;       // salida temprana de la dama
  centralPawn: boolean;      // avance de peón d/e en la apertura
  towardKing: number;        // cuánto se acerca la pieza al rey rival
  nearKing: boolean;         // termina a 2 casillas o menos del rey rival
  threats: number;           // piezas rivales de más valor que pasa a atacar
  retreat: boolean;          // vuelve hacia su campo sin capturar
  centralize: number;        // cuánto se acerca al centro
  kingActivity: boolean;     // rey que se centraliza en el final
  openFileRook: boolean;     // torre a una columna sin peones propios
  pawnLever: boolean;        // peón que pasa a atacar un peón rival (ruptura)
  weaknessDelta: number;     // debilidades de peones propias creadas (+) o arregladas (-)
}

export function moveFeatures(fen: string, uci: string): MoveFeatures | null {
  const g = new Chess(fen);
  const me = g.turn();
  const them: Color = me === 'w' ? 'b' : 'w';
  const fullmove = parseInt(fen.split(' ')[5] ?? '1', 10) || 1;
  const weakBefore = pawnWeaknesses(g, me);
  const endgame = pieceMaterial(g) <= 26; // p.ej. torre + pieza menor por bando

  let m;
  try {
    m = g.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] ?? 'q' });
  } catch {
    return null;
  }
  const from = m.from as Square;
  const to = m.to as Square;
  const piece = m.piece;
  const captured = m.captured ? VALUE[m.captured] : 0;
  const enemyKing = findKing(g, them);
  const backRank = me === 'w' ? 0 : 7;
  const relRank = (sq: Square) => (me === 'w' ? rankOf(sq) : 7 - rankOf(sq));

  let threats = 0;
  if (piece !== 'k') {
    for (const row of g.board()) for (const c of row) {
      if (!c || c.color !== them || c.type === 'k') continue;
      if (VALUE[c.type] > VALUE[piece] && g.attackers(c.square, me).includes(to)) threats++;
    }
  }

  let pawnLever = false;
  if (piece === 'p') {
    const dir = me === 'w' ? 1 : -1;
    for (const df of [-1, 1]) {
      const f = fileOf(to) + df;
      const r = rankOf(to) + dir;
      if (f < 0 || f > 7 || r < 0 || r > 7) continue;
      const target = g.get(`${String.fromCharCode(97 + f)}${r + 1}` as Square);
      if (target && target.type === 'p' && target.color === them) pawnLever = true;
    }
  }

  let openFileRook = false;
  if (piece === 'r' && fileOf(from) !== fileOf(to)) {
    openFileRook = true;
    for (const row of g.board()) for (const c of row) {
      if (c && c.type === 'p' && c.color === me && fileOf(c.square) === fileOf(to)) openFileRook = false;
    }
  }

  return {
    check: m.san.includes('+') || m.san.includes('#'),
    mate: m.san.includes('#'),
    captured,
    equalTrade: !!m.captured && piece !== 'p' && VALUE[m.captured] === VALUE[piece],
    queenTrade: piece === 'q' && m.captured === 'q',
    bishopForKnight: piece === 'b' && m.captured === 'n',
    knightTakesBishop: piece === 'n' && m.captured === 'b',
    development: (piece === 'n' || piece === 'b') && rankOf(from) === backRank && fullmove <= 12,
    castle: m.flags.includes('k') || m.flags.includes('q'),
    earlyQueen: piece === 'q' && fullmove <= 8 && !m.captured,
    centralPawn: piece === 'p' && (fileOf(from) === 3 || fileOf(from) === 4) && fullmove <= 10,
    towardKing: enemyKing && piece !== 'k' ? dist(from, enemyKing) - dist(to, enemyKing) : 0,
    nearKing: !!enemyKing && piece !== 'k' && dist(to, enemyKing) <= 2,
    threats,
    retreat: !m.captured && piece !== 'p' && piece !== 'k' && relRank(to) < relRank(from),
    centralize: piece !== 'p' && piece !== 'k' ? centerDist(from) - centerDist(to) : 0,
    kingActivity: piece === 'k' && endgame && centerDist(to) < centerDist(from),
    openFileRook,
    pawnLever,
    weaknessDelta: pawnWeaknesses(g, me) - weakBefore,
  };
}

const MAX_BIAS = 40;
const clampBias = (n: number) => Math.max(-MAX_BIAS, Math.min(MAX_BIAS, Math.round(n)));

/**
 * Cuánto le "gusta" una jugada a cada coach, en centipeones (±40 como máximo).
 * `evalCp` = evaluación de la posición para el bando que mueve.
 */
export function styleBias(coach: CoachId, fen: string, uci: string, evalCp = 0): number {
  const f = moveFeatures(fen, uci);
  if (!f) return 0;
  let b = 0;

  switch (coach) {
    // Estratega: mejorar piezas sin apuro, estructura sana, simplificar cuando va
    // ganando y exprimir el final; nada de jaques o aventuras sin motivo.
    case 'estratega':
      b += Math.max(-2, Math.min(2, f.centralize)) * 5;
      if (f.kingActivity) b += 14;
      if (evalCp >= 60 && f.equalTrade) b += 12;
      if (evalCp >= 40 && f.queenTrade) b += 18;
      b -= f.weaknessDelta * 10;
      if (f.earlyQueen) b -= 12;
      if (f.check && !f.mate && !f.captured) b -= 6;
      if (f.development) b += 5;
      if (f.castle) b += 8;
      break;

    // Táctico: jugadas forzadas primero (jaques, capturas, amenazas), ir al
    // rey, mantener piezas en el tablero y no retroceder si se puede evitar.
    case 'tactico':
      if (f.check) b += 20;
      if (f.captured) b += 8;
      b += Math.min(2, f.threats) * 12;
      b += Math.max(0, Math.min(3, f.towardKing)) * 4;
      if (f.nearKing) b += 6;
      if (f.pawnLever) b += 6;
      if (f.retreat) b -= 10;
      if (f.queenTrade) b -= 12;
      else if (f.equalTrade) b -= 5;
      break;

    // Clásico: desarrollo rápido y enroque, centro con peones, la pareja de
    // alfiles como tesoro, torres a columnas abiertas y presión directa.
    case 'clasico':
      if (f.development) b += 12;
      if (f.castle) b += 14;
      if (f.centralPawn) b += 10;
      if (f.earlyQueen) b -= 15;
      if (f.bishopForKnight) b -= 18;
      if (f.knightTakesBishop) b += 8;
      if (f.openFileRook) b += 10;
      if (f.check) b += 8;
      if (f.captured) b += 4;
      if (f.nearKing) b += 6;
      b += Math.max(0, Math.min(3, f.towardKing)) * 3;
      b -= f.weaknessDelta * 6;
      break;

    // Tormenta: iniciativa a cualquier precio, desarrollo rápido, rupturas de
    // peón, piezas activas contra el rey; nunca una retirada pasiva.
    case 'tormenta':
      if (f.development) b += 10;
      if (f.check) b += 12;
      b += Math.min(2, f.threats) * 10;
      b += Math.max(0, Math.min(3, f.towardKing)) * 5;
      if (f.nearKing) b += 8;
      if (f.pawnLever) b += 10;
      if (f.centralPawn) b += 6;
      if (f.captured) b += 4;
      if (f.retreat) b -= 8;
      if (f.queenTrade) b -= 10;
      break;

    // Boa: profilaxis y restricción ("la boa"): mejorar piezas, columnas
    // abiertas, cero debilidades propias; cambiar cuando va mejor.
    case 'boa':
      b += Math.max(-2, Math.min(2, f.centralize)) * 6;
      b -= f.weaknessDelta * 12;
      if (f.openFileRook) b += 10;
      if (f.kingActivity) b += 10;
      if (evalCp >= 50 && f.equalTrade) b += 10;
      if (evalCp >= 50 && f.queenTrade) b += 14;
      if (f.castle) b += 8;
      if (f.development) b += 6;
      if (f.earlyQueen) b -= 12;
      if (f.check && !f.mate && !f.captured) b -= 8;
      if (f.threats) b += 4;
      break;

    // Purista: sencillez y claridad: desarrollar, simplificar en cuanto hay
    // ventaja, rey activo y técnica de finales; nada de complicaciones gratis.
    case 'purista':
      if (f.development) b += 8;
      if (f.castle) b += 8;
      if (evalCp >= 40 && f.equalTrade) b += 14;
      if (evalCp >= 30 && f.queenTrade) b += 18;
      if (f.kingActivity) b += 16;
      b += Math.max(-2, Math.min(2, f.centralize)) * 4;
      if (f.openFileRook) b += 8;
      b -= f.weaknessDelta * 8;
      if (f.earlyQueen) b -= 12;
      if (f.check && !f.mate && !f.captured) b -= 6;
      break;
  }
  return clampBias(b);
}

/**
 * Entre las mejores jugadas de Stockfish (ordenadas de mejor a peor, con su
 * evaluación para el bando que mueve), la que elegiría el coach: la de más
 * puntaje + sesgo, sin alejarse más de `windowCp` de la mejor.
 */
export function pickStyleMove<T extends { uci: string }>(
  coach: CoachId, fen: string, candidates: { move: T; cp: number }[], windowCp: number,
): T | null {
  if (candidates.length === 0) return null;
  const best = Math.max(...candidates.map(c => c.cp));
  let pick = candidates[0];
  let pickValue = -Infinity;
  for (const c of candidates) {
    if (c.cp < best - windowCp) continue;
    const value = c.cp + styleBias(coach, fen, c.move.uci, best);
    if (value > pickValue) { pick = c; pickValue = value; }
  }
  return pick.move;
}

// ─── Idioma de las respuestas del coach ──────────────────────────────────────
// El prompt del sistema (server.ts, buildCoachSystem) está escrito en
// español; esta regla le dice al modelo en qué idioma contestar.
export type CoachLang = 'es' | 'en' | 'pt';

/** Nombre de los bandos en cada idioma (lo que el coach tiene que usar). */
export const SIDE_NAMES: Record<CoachLang, { w: string; b: string }> = {
  es: { w: 'Blancas', b: 'Negras' },
  en: { w: 'White', b: 'Black' },
  pt: { w: 'Brancas', b: 'Pretas' },
};

/** Regla del prompt del sistema: en qué idioma responder y con qué términos. */
export function languageInstruction(lang: CoachLang): string {
  switch (lang) {
    case 'en':
      return 'Respondé SIEMPRE en INGLÉS (English), aunque estas instrucciones estén en español; nunca uses palabras en español. Los bandos son "White" y "Black". Usá la terminología estándar del ajedrez en inglés: king, queen, rook, bishop, knight, pawn, check, checkmate, castling, y la notación con K, Q, R, B, N.';
    case 'pt':
      return 'Respondé SIEMPRE en PORTUGUÉS DE BRASIL, aunque estas instrucciones estén en español; nunca uses palabras en español. Los bandos son "Brancas" y "Pretas". Usá la terminología estándar del ajedrez en portugués: rei, dama, torre, bispo, cavalo, peão, xeque, xeque-mate, roque.';
    default:
      return 'Respondé SIEMPRE en español, sin palabras en inglés: los bandos son "Blancas" y "Negras", nunca "White" o "Black".';
  }
}

/** Recordatorio corto para el final del mensaje del usuario. */
export function languageReminder(lang: CoachLang): string {
  switch (lang) {
    case 'en': return 'Write your answer in English; the sides are White and Black.';
    case 'pt': return 'Escreva a resposta em português do Brasil; os lados são Brancas e Pretas.';
    default: return 'Español rioplatense; los bandos son Blancas y Negras.';
  }
}

/**
 * A veces el modelo nombra los bandos en inglés aunque se le pida otro
 * idioma: los pasamos al idioma pedido (en inglés no se toca nada).
 */
export function localizeSides(text: string, lang: CoachLang): string {
  if (lang === 'en') return text;
  const { w, b } = SIDE_NAMES[lang];
  return text.replace(/\bWhite\b/g, w).replace(/\bBlack\b/g, b);
}
