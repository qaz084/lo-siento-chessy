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

// ─── Efectos de la última jugada ────────────────────────────────────────────
// Sin esto el modelo explica jugadas con frases de manual que no son ciertas
// en la posición ("conecta las torres", "abre la diagonal a1-h8").

const ALL_SQUARES: Square[] = [];
for (let r = 1; r <= 8; r++) for (const f of 'abcdefgh') ALL_SQUARES.push(`${f}${r}` as Square);
const sqAt = (f: number, r: number) => `${String.fromCharCode(97 + f)}${r + 1}` as Square;

/** Casillas que ataca/controla la pieza que está en `from`. */
function controlled(g: Chess, from: Square): Square[] {
  const p = g.get(from);
  if (!p) return [];
  return ALL_SQUARES.filter(sq => sq !== from && g.attackers(sq, p.color).includes(from));
}

/** Diagonales, columna y fila de una casilla, con sus extremos (p.ej. "b1-h7"). */
function linesThrough(sq: Square, type: PieceSymbol): string[] {
  const f = sq.charCodeAt(0) - 97;
  const r = sq.charCodeAt(1) - 49;
  const out: string[] = [];
  if (type === 'b' || type === 'q') {
    const a = Math.min(f, r), b = Math.min(7 - f, 7 - r);
    const d1 = `${sqAt(f - a, r - a)}-${sqAt(f + b, r + b)}`;
    const c = Math.min(f, 7 - r), d = Math.min(7 - f, r);
    const d2 = `${sqAt(f - c, r + c)}-${sqAt(f + d, r - d)}`;
    for (const dg of [d1, d2]) if (dg.slice(0, 2) !== dg.slice(3)) out.push(`diagonal ${dg}`);
  }
  if (type === 'r' || type === 'q') out.push(`columna ${sq[0]}`, `fila ${sq[1]}`);
  return out;
}

/** ¿Las dos torres de `color` se ven entre sí (misma fila o columna, sin nada en el medio)? */
function rooksConnected(g: Chess, color: Color): string {
  const rooks: Square[] = [];
  for (const row of g.board()) for (const c of row) if (c && c.type === 'r' && c.color === color) rooks.push(c.square);
  if (rooks.length < 2) return `no aplica (tiene ${rooks.length} torre${rooks.length === 1 ? '' : 's'})`;
  const [a, b] = rooks;
  if (g.attackers(b, color).includes(a)) return `sí (${a} y ${b} se defienden entre sí)`;
  const sameLine = a[0] === b[0] || a[1] === b[1];
  if (!sameLine) return `no (${a} y ${b} no están en la misma fila ni columna)`;
  // Piezas en el medio
  const fa = a.charCodeAt(0), fb = b.charCodeAt(0), ra = +a[1], rb = +b[1];
  const between: string[] = [];
  if (ra === rb) for (let x = Math.min(fa, fb) + 1; x < Math.max(fa, fb); x++) {
    const sq = `${String.fromCharCode(x)}${ra}` as Square; if (g.get(sq)) between.push(describe(g, sq));
  } else for (let y = Math.min(ra, rb) + 1; y < Math.max(ra, rb); y++) {
    const sq = `${a[0]}${y}` as Square; if (g.get(sq)) between.push(describe(g, sq));
  }
  return `no (entre ${a} y ${b} están: ${between.join(', ')})`;
}

/** Enroques que `color` podría hacer si le tocara mover ahora. */
function castlingNow(fen: string, color: Color): string[] {
  const parts = fen.split(' ');
  parts[1] = color; parts[3] = '-';
  try {
    const g = new Chess(parts.join(' '));
    if (g.inCheck()) return [];
    return g.moves().filter(m => m.startsWith('O-O')).map(m => (m.startsWith('O-O-O') ? 'largo' : 'corto'));
  } catch {
    return [];
  }
}

/** Qué le falta a `color` para cada enroque al que todavía tiene derecho. */
function castlingBlockers(g: Chess, color: Color): string[] {
  const rights = g.fen().split(' ')[2];
  const rank = color === 'w' ? '1' : '8';
  const sides: [string, string, string[]][] = [
    ['corto', color === 'w' ? 'K' : 'k', ['f', 'g']],
    ['largo', color === 'w' ? 'Q' : 'q', ['b', 'c', 'd']],
  ];
  const out: string[] = [];
  for (const [name, flag, files] of sides) {
    if (!rights.includes(flag)) continue;
    const blockers = files.map(f => `${f}${rank}` as Square).filter(sq => g.get(sq)).map(sq => describe(g, sq));
    if (blockers.length) out.push(`Para enrocar ${name}, a ${colorName(color)} todavía les falta sacar: ${blockers.join(', ')}.`);
  }
  return out;
}

/**
 * Qué cambió con la última jugada (`moves` en SAN desde el inicio). Solo
 * hechos verificables: control de casillas, líneas, ataques, defensas,
 * líneas que se abrieron para otras piezas, torres y enroque.
 */
export function lastMoveFacts(moves: string[]): string | null {
  if (moves.length === 0) return null;
  const before = new Chess();
  try { for (const san of moves.slice(0, -1)) before.move(san); } catch { return null; }
  const after = new Chess(before.fen());
  let m;
  try { m = after.move(moves[moves.length - 1]); } catch { return null; }
  const me = m.color;
  const them = other(me);
  const n = Math.floor((moves.length - 1) / 2) + 1;
  const label = `${n}${me === 'w' ? '.' : '...'}${m.san}`;
  const to = m.to as Square;
  const from = m.from as Square;
  const pieceType = m.promotion ?? m.piece;

  const nowCtrl = controlled(after, to);
  const beforeCtrl = new Set(controlled(before, from));
  const gained = nowCtrl.filter(sq => !beforeCtrl.has(sq));
  const attacks = nowCtrl.filter(sq => after.get(sq)?.color === them).map(sq => describe(after, sq));
  // Para cada pieza propia que defiende: si ya la defendía antes y quién más la
  // defiende (sin esto el modelo inventa "queda solo bajo la protección de X").
  const defends = nowCtrl.filter(sq => after.get(sq)?.color === me).map(sq => {
    const already = before.attackers(sq, me).includes(from);
    const others = after.attackers(sq, me).filter(s => s !== to);
    return `${describe(after, sq)} (${already ? `ya lo defendía desde ${from}` : 'defensa nueva'}; otros defensores: ${list(after, others)})`;
  });

  // Otras piezas propias que ahora ven más casillas (la pieza movida les dejó paso)
  const opened: string[] = [];
  for (const row of after.board()) for (const c of row) {
    if (!c || c.color !== me || c.square === to || c.type === 'p' || c.type === 'k') continue;
    const prev = new Set(controlled(before, c.square));
    // Solo casillas a las que podría ir: "la dama ahora ve a8" con su propia
    // torre en a8 hacía que el modelo dijera "libera la dama hacia a8"
    const extra = controlled(after, c.square).filter(sq => !prev.has(sq) && after.get(sq)?.color !== me);
    if (extra.length) opened.push(`${describe(after, c.square)} ahora ve ${extra.join(' ')}`);
  }

  const lines = linesThrough(to, pieceType);
  const castleBefore = castlingNow(before.fen(), me);
  const castleAfter = castlingNow(after.fen(), me);
  const castleNew = castleAfter.filter(c => !castleBefore.includes(c));

  const out = [
    `EFECTOS DE LA ÚLTIMA JUGADA ${label} (${NAME[m.piece]} ${me === 'w' ? 'blanco' : 'negro'} de ${from} a ${to}${m.captured ? `, captura ${NAME[m.captured]}` : ''}) — usá SOLO esto para explicarla:`,
    `- Casillas que controla ahora desde ${to}: ${nowCtrl.join(' ') || 'ninguna'}.`,
    `- Casillas que antes no controlaba (ganó control): ${gained.join(' ') || 'ninguna'}.`,
    lines.length ? `- Está sobre: ${lines.join('; ')} (NINGUNA otra diagonal, columna ni fila).` : '',
    `- Piezas rivales que ataca: ${attacks.join(', ') || 'ninguna'}.`,
    `- Piezas propias que defiende: ${defends.join(', ') || 'ninguna'}.`,
    `- Líneas que les abrió a otras piezas propias al salir de ${from}: ${opened.join('; ') || 'ninguna'}.`,
    `- Torres de ${colorName(me)} conectadas después de la jugada: ${rooksConnected(after, me)}.`,
    castleNew.length
      ? `- Gracias a esta jugada, ${colorName(me)} ya pueden enrocar ${castleNew.join(' y ')} (antes no podían).`
      : `- Enroques posibles para ${colorName(me)} ahora: ${castleAfter.join(' y ') || 'ninguno'}.`,
    ...castlingBlockers(after, me).map(b => `- ${b}`),
    after.inCheck() ? `- Da jaque al rey ${them === 'w' ? 'blanco' : 'negro'}.` : '',
  ];
  return out.filter(Boolean).join('\n');
}

/**
 * Bloque de texto para el prompt. `question` (opcional) agrega el detalle de
 * las casillas que el jugador nombró.
 */
export function buildBoardFacts(fen: string, question = '', played: string[] = []): string {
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
  const last = lastMoveFacts(played);
  if (last) parts.push('', last);
  const squares = squaresIn(question);
  if (squares.length) {
    parts.push('', 'SOBRE LAS CASILLAS QUE NOMBRA EL JUGADOR:', ...squares.map(sq => squareFacts(g, sq)));
  }
  const hypo = movesIn(question, fen).map(san => hypotheticalMoveFacts(fen, san)).filter(Boolean) as string[];
  if (hypo.length) parts.push('', 'JUGADAS QUE NOMBRA EL JUGADOR (calculado después de jugarlas):', ...hypo);
  return parts.join('\n');
}

// ─── Jugadas hipotéticas y líneas del motor ─────────────────────────────────
// "¿Y si juego exd5?": los hechos de arriba describen la posición ACTUAL, así
// que el modelo inventaba quién defendería la pieza después de la jugada.

const PIECE_VALUE: Record<PieceSymbol, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };

/** Material de `color` menos el del rival, en peones. */
function materialBalance(g: Chess, color: Color): number {
  let n = 0;
  for (const row of g.board()) for (const c of row) {
    if (c) n += (c.color === color ? 1 : -1) * PIECE_VALUE[c.type];
  }
  return n;
}

function describeBalance(diff: number, color: Color): string {
  if (diff === 0) return 'material igualado';
  const who = diff > 0 ? colorName(color) : colorName(other(color));
  const abs = Math.abs(diff);
  return `${who} con ${abs === 1 ? 'un peón' : `${abs} puntos de material`} de más`;
}

/** Jugadas legales (SAN) que nombra el texto: "exd5", "...Nxd5", "11.d5". */
export function movesIn(text: string, fen: string): string[] {
  const g = new Chess(fen);
  const legal = new Map(g.moves().map(san => [san.replace(/[+#]/g, ''), san]));
  const found: string[] = [];
  for (const tok of text.match(/[KQRBNa-h1-8xO=-]{2,7}/g) ?? []) {
    // Una casilla suelta ("e5") cuenta si es un avance legal de peón: dar sus hechos no molesta
    const san = legal.get(tok.replace(/[+#]/g, ''));
    if (san && !found.includes(san)) found.push(san);
  }
  return found.slice(0, 3);
}

/** Qué pasa justo después de jugar `san`: quién ataca y defiende la pieza movida. */
export function hypotheticalMoveFacts(fen: string, san: string): string | null {
  const g = new Chess(fen);
  let m;
  try { m = g.move(san); } catch { return null; }
  const me = m.color;
  const to = m.to as Square;
  const attackers = g.attackers(to, other(me));
  const defenders = g.attackers(to, me);
  const attacks = controlled(g, to).filter(sq => g.get(sq)?.color === other(me)).map(sq => describe(g, sq));
  return [
    `SI ${colorName(me).toUpperCase()} JUEGAN ${m.san} (${NAME[m.piece]} de ${m.from} a ${to}${m.captured ? `, captura ${NAME[m.captured]}` : ''}):`,
    `  - La pieza en ${to} queda atacada por: ${list(g, attackers)}.`,
    `  - La pieza en ${to} queda defendida por: ${list(g, defenders)} (NINGUNA otra pieza la defiende).`,
    `  - Desde ${to} ataca: ${attacks.join(', ') || 'nada'}.`,
    `  - Material justo después de esta jugada (antes de la respuesta rival, que puede recuperarlo): ${describeBalance(materialBalance(g, me), me)}.`,
  ].join('\n');
}

/**
 * Las mejores jugadas del motor con cómo sigue cada una y el material al
 * final de los cambios, para que el coach no contradiga al motor.
 * `score` viene en perspectiva de blancas.
 */
export function engineLinesFacts(fen: string, lines: { san: string; score: string; pv?: string[] }[]): string | null {
  if (!lines.length) return null;
  const start = new Chess(fen);
  const me = start.turn();
  const out = [`ANÁLISIS DEL MOTOR para ${colorName(me)} (lo que dice el motor es correcto: no lo contradigas; explicalo):`];
  lines.slice(0, 3).forEach((l, i) => {
    const g = new Chess(fen);
    const played: string[] = [];
    // 4 jugadas como mínimo, y si se está en medio de un cambio, hasta que
    // termine (así el material no se cuenta con una pieza "en el aire")
    const pv = l.pv ?? [l.san];
    for (let k = 0; k < Math.min(pv.length, 10); k++) {
      let mv;
      try { mv = g.move(pv[k]); } catch { break; }
      played.push(mv.san);
      if (k >= 3 && !mv.captured) break;
    }
    const score = parseFloat(l.score);
    const verdict = l.score.startsWith('#') ? 'hay mate'
      : !Number.isFinite(score) || Math.abs(score) < 0.3 ? 'posición pareja'
      : `ventaja de ${score > 0 ? 'Blancas' : 'Negras'} (${Math.abs(score).toFixed(1)})`;
    out.push(`  ${i + 1}. ${l.san}: sigue ${played.join(' ')} → ${describeBalance(materialBalance(g, me), me)}; evaluación: ${verdict}.`);
  });
  return out.join('\n');
}

/**
 * Hechos de la solución de un puzzle: cada jugada del jugador con sus efectos
 * y cómo termina la línea (mate o material), para que el coach explique la
 * táctica sin inventar defensas que no existen.
 */
export function puzzleFacts(fen: string, solution: string[]): string {
  const g = new Chess(fen);
  const me = g.turn();
  const out = [`SOLUCIÓN VERIFICADA del puzzle (juegan ${colorName(me)}; es correcta: no la discutas, explicala):`];
  let line = '';
  solution.forEach((san, i) => {
    const before = g.fen();
    const mover = g.turn();
    let m;
    try { m = g.move(san); } catch { return; }
    const n = Math.floor(i / 2) + 1;
    line += `${mover === me ? `${n}.` : ''}${m.san}${mover === me ? ' ' : ', '}`;
    if (mover === me) {
      const f = hypotheticalMoveFacts(before, m.san);
      if (f) out.push(f);
      if (g.isCheck()) out.push(`  - ${m.san} da JAQUE.`);
    } else {
      out.push(`  Respuesta forzada (o la mejor) de ${colorName(mover)}: ${m.san}.`);
    }
  });
  out.splice(1, 0, `Línea: ${line.replace(/[ ,]+$/, '')}`);
  out.push(g.isCheckmate()
    ? 'FINAL: la línea termina en JAQUE MATE.'
    : `FINAL: al terminar la línea, ${describeBalance(materialBalance(g, me), me)}.`);
  return out.join('\n');
}
