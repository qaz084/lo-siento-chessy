// ─── Hechos del tablero para el coach ────────────────────────────────────────
//
// El modelo de lenguaje no "ve" el tablero: con solo el FEN inventa ataques
// (p.ej. "Cc3 ataca al caballo de c6"). Acá calculamos con chess.js lo que es
// verdad en la posición —piezas, capturas legales, piezas atacadas y, para
// las casillas que nombra el jugador, quién las ataca y cómo atacarlas— y se
// lo pasamos al prompt como única fuente válida.
import { Chess, type Square, type PieceSymbol, type Color } from 'chess.js';

const NAME: Record<PieceSymbol, string> = {
  k: 'rey', q: 'dama', r: 'torre', b: 'alfil', n: 'caballo', p: 'peón',
};
const PLURAL: Record<PieceSymbol, string> = {
  k: 'rey', q: 'dama', r: 'torres', b: 'alfiles', n: 'caballos', p: 'peones',
};
const VALUE: Record<PieceSymbol, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };
const ORDER: PieceSymbol[] = ['k', 'q', 'r', 'b', 'n', 'p'];
const colorName = (c: Color) => (c === 'w' ? 'Blancas' : 'Negras');
const other = (c: Color): Color => (c === 'w' ? 'b' : 'w');

const describe = (g: Chess, sq: Square) => {
  const p = g.get(sq);
  const fem = p && (p.type === 'q' || p.type === 'r');
  return p
    ? `${NAME[p.type]} ${p.color === 'w' ? (fem ? 'blanca' : 'blanco') : (fem ? 'negra' : 'negro')} de ${sq}`
    : `casilla ${sq}`;
};
const list = (g: Chess, squares: Square[]) =>
  squares.length ? squares.map(s => describe(g, s)).join(', ') : 'nadie';

function pieceList(g: Chess, color: Color): string {
  const by = new Map<PieceSymbol, Square[]>();
  for (const row of g.board()) for (const c of row) {
    if (c && c.color === color) by.set(c.type, [...(by.get(c.type) ?? []), c.square]);
  }
  return ORDER.filter(t => by.has(t)).map(t => {
    const sqs = by.get(t)!;
    return `${sqs.length > 1 ? PLURAL[t] : NAME[t]} ${sqs.join(' ')}`;
  }).join('; ');
}

/** Piezas de `color` atacadas por el rival, con atacantes y defensores. */
function attackedPieces(g: Chess, color: Color): string[] {
  const out: string[] = [];
  for (const row of g.board()) for (const c of row) {
    if (!c || c.color !== color || c.type === 'k') continue;
    const attackers = g.attackers(c.square, other(color));
    if (!attackers.length) continue;
    const defenders = g.attackers(c.square, color);
    const cheapest = Math.min(...attackers.map(s => VALUE[g.get(s)!.type]));
    const danger = !defenders.length ? ' — SIN DEFENSA (colgada)'
      : cheapest < VALUE[c.type] ? ' — atacada por una pieza de menos valor' : '';
    out.push(`${describe(g, c.square)}: la atacan ${list(g, attackers)}; la defienden ${list(g, defenders)}${danger}`);
  }
  return out;
}

/** Casillas que nombra el texto ("c6", "E4"), sin repetir, como mucho 3. */
export function squaresIn(text: string): Square[] {
  const found = text.toLowerCase().match(/\b[a-h][1-8]\b/g) ?? [];
  return [...new Set(found)].slice(0, 3) as Square[];
}

/** Lo que hay que saber de una casilla puntual para el bando que mueve. */
function squareFacts(g: Chess, sq: Square): string {
  const me = g.turn();
  const lines = [`Casilla ${sq}: ${g.get(sq) ? `hay: ${describe(g, sq)}` : 'vacía'}.`];
  lines.push(`  La atacan ahora las ${colorName(me)}: ${list(g, g.attackers(sq, me))}.`);
  lines.push(`  La atacan ahora las ${colorName(other(me))}: ${list(g, g.attackers(sq, other(me)))}.`);

  const moves = g.moves({ verbose: true });
  const onto = moves.filter(m => m.to === sq).map(m => m.san);
  const target = g.get(sq);
  if (target && target.color !== me) {
    lines.push(`  Capturas legales de ${colorName(me)} sobre ${sq} en esta jugada: ${onto.length ? onto.join(', ') : 'NINGUNA'}.`);
  } else {
    lines.push(`  Jugadas legales de ${colorName(me)} que van a ${sq}: ${onto.length ? onto.join(', ') : 'ninguna'}.`);
  }

  // Jugadas que suman un atacante nuevo sobre la casilla (la pieza movida)
  const willAttack: string[] = [];
  for (const m of moves) {
    if (m.to === sq) continue;
    const after = new Chess(g.fen());
    after.move(m.san);
    if (after.attackers(sq, me).includes(m.to as Square)) willAttack.push(m.san);
  }
  lines.push(`  Jugadas de ${colorName(me)} tras las cuales la pieza movida ataca ${sq}: ${willAttack.length ? willAttack.join(', ') : 'ninguna'}.`);
  return lines.join('\n');
}

/**
 * Bloque de texto para el prompt. `question` (opcional) agrega el detalle de
 * las casillas que el jugador nombró.
 */
export function buildBoardFacts(fen: string, question = ''): string {
  const g = new Chess(fen);
  const me = g.turn();
  const moves = g.moves({ verbose: true });
  const captures = moves.filter(m => m.captured)
    .map(m => `${m.san} (${NAME[m.piece]} de ${m.from} captura ${NAME[m.captured!]} de ${m.to})`);

  const parts = [
    'HECHOS DEL TABLERO (calculados con un motor de reglas: son la ÚNICA verdad sobre la posición):',
    `- Piezas blancas: ${pieceList(g, 'w')}.`,
    `- Piezas negras: ${pieceList(g, 'b')}.`,
    `- Le toca a ${colorName(me)}${g.inCheck() ? ' y está EN JAQUE' : ''}.`,
    `- Jugadas legales de ${colorName(me)}: ${moves.map(m => m.san).join(', ') || 'ninguna'}.`,
    `- Capturas posibles ahora para ${colorName(me)}: ${captures.length ? captures.join('; ') : 'ninguna'}.`,
  ];
  for (const c of ['w', 'b'] as const) {
    const attacked = attackedPieces(g, c);
    parts.push(`- Piezas ${c === 'w' ? 'blancas' : 'negras'} atacadas: ${attacked.length ? '\n    ' + attacked.join('\n    ') : 'ninguna'}`);
  }
  const squares = squaresIn(question);
  if (squares.length) {
    parts.push('', 'SOBRE LAS CASILLAS QUE NOMBRA EL JUGADOR:', ...squares.map(sq => squareFacts(g, sq)));
  }
  return parts.join('\n');
}
