// ─── Nombres de aperturas (para la revisión de partidas) ─────────────────────
//
// Se busca la línea con nombre más larga que coincide con el comienzo de la
// partida. Las aperturas de la sección "Aperturas" además traen una
// explicación de cada jugada, que se usa en el comentario.
import { OPENINGS } from './openings';
import type { Color } from './api';

const NAMED: [string, string][] = [
  ['e4', 'Apertura del Peón Rey'],
  ['d4', 'Apertura del Peón Dama'],
  ['c4', 'Apertura Inglesa'],
  ['Nf3', 'Apertura Réti'],
  ['e4 e5', 'Juego Abierto'],
  ['e4 c5', 'Defensa Siciliana'],
  ['e4 e6', 'Defensa Francesa'],
  ['e4 c6', 'Defensa Caro-Kann'],
  ['e4 d5', 'Defensa Escandinava'],
  ['e4 d6', 'Defensa Pirc'],
  ['e4 g6', 'Defensa Moderna'],
  ['e4 Nf6', 'Defensa Alekhine'],
  ['e4 e5 Nf3 Nc6', 'Juego Abierto con …Cc6'],
  ['e4 e5 Nf3 Nc6 Bc4', 'Apertura Italiana'],
  ['e4 e5 Nf3 Nc6 Bc4 Bc5', 'Giuoco Piano (Italiana)'],
  ['e4 e5 Nf3 Nc6 Bc4 Nf6', 'Defensa de los Dos Caballos'],
  ['e4 e5 Nf3 Nc6 Bb5', 'Apertura Española (Ruy López)'],
  ['e4 e5 Nf3 Nc6 Bb5 a6', 'Española, Variante Morphy'],
  ['e4 e5 Nf3 Nc6 Bb5 Nf6', 'Española, Defensa Berlinesa'],
  ['e4 e5 Nf3 Nc6 d4', 'Apertura Escocesa'],
  ['e4 e5 Nf3 Nc6 Nc3', 'Apertura de los Tres Caballos'],
  ['e4 e5 Nf3 Nc6 Nc3 Nf6', 'Apertura de los Cuatro Caballos'],
  ['e4 e5 Nf3 Nf6', 'Defensa Petrov'],
  ['e4 e5 Nf3 d6', 'Defensa Philidor'],
  ['e4 e5 f4', 'Gambito de Rey'],
  ['e4 e5 Nc3', 'Apertura Vienesa'],
  ['e4 e5 Bc4', 'Apertura del Alfil'],
  ['e4 e5 Qh5', 'Ataque Parham (la dama sale temprano)'],
  ['e4 c5 Nf3', 'Siciliana Abierta'],
  ['e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6', 'Siciliana Najdorf'],
  ['e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 g6', 'Siciliana Dragón'],
  ['e4 c5 Nc3', 'Siciliana Cerrada'],
  ['e4 c5 c3', 'Siciliana Alapin'],
  ['e4 e6 d4 d5', 'Defensa Francesa'],
  ['e4 c6 d4 d5', 'Defensa Caro-Kann'],
  ['e4 d6 d4 Nf6 Nc3 g6', 'Defensa Pirc'],
  ['d4 d5', 'Juego Cerrado'],
  ['d4 d5 c4', 'Gambito de Dama'],
  ['d4 d5 c4 e6', 'Gambito de Dama Declinado'],
  ['d4 d5 c4 dxc4', 'Gambito de Dama Aceptado'],
  ['d4 d5 c4 c6', 'Defensa Eslava'],
  ['d4 d5 Bf4', 'Sistema Londres'],
  ['d4 Nf6 Bf4', 'Sistema Londres'],
  ['d4 d5 Nf3 Nf6 Bf4', 'Sistema Londres'],
  ['d4 Nf6', 'Defensa India'],
  ['d4 Nf6 c4 g6', 'Defensa India de Rey'],
  ['d4 Nf6 c4 g6 Nc3 d5', 'Defensa Grünfeld'],
  ['d4 Nf6 c4 e6 Nc3 Bb4', 'Defensa Nimzo-India'],
  ['d4 Nf6 c4 e6 Nf3 b6', 'Defensa India de Dama'],
  ['d4 Nf6 c4 c5', 'Defensa Benoni'],
  ['d4 f5', 'Defensa Holandesa'],
  ['c4 e5', 'Inglesa (Siciliana invertida)'],
  ['Nf3 d5 c4', 'Apertura Réti'],
];

const NAMED_LINES = NAMED.map(([seq, name]) => ({ name, moves: seq.split(' ') }));

export interface OpeningInfo {
  name: string;
  /** Explicación de la jugada número `ply` en esa apertura, si la tiene. */
  explanation: string | null;
}

const matches = (line: string[], sans: string[], n: number) =>
  line.length >= n && line.slice(0, n).every((m, i) => m === sans[i]);

/** Apertura que describe las primeras `ply` jugadas (1 = solo la primera). */
export function openingAt(sans: string[], ply: number, mover?: Color): OpeningInfo | null {
  // Nombre: la línea con nombre más larga que ya se jugó entera
  let name: string | null = null;
  let len = 0;
  for (const line of NAMED_LINES) {
    if (line.moves.length > len && line.moves.length <= ply && matches(line.moves, sans, line.moves.length)) {
      name = line.name; len = line.moves.length;
    }
  }
  if (!name) return null;
  // Explicación: de una apertura de la sección "Aperturas" que siga esta partida,
  // estudiada desde el bando que movió (las explicaciones le hablan a ese bando)
  const study = OPENINGS.find(o => (!mover || o.side === mover) && matches(o.moves.map(m => m.san), sans, ply));
  return { name, explanation: study ? study.moves[ply - 1].explanation : null };
}
