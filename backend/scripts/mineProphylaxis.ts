// ─── Generador de ejercicios de profilaxis ("el rival también juega") ───────
//
// Busca con Stockfish posiciones de partidas reales (autojuego desde las
// aperturas del repertorio) donde una jugada TENTADORA (una captura o un
// jaque) pierde por una respuesta del rival, mientras que hay una jugada
// tranquila que mantiene la posición. Cada ejercicio guarda la evaluación de
// TODAS las jugadas legales, así el front corrige cualquier intento sin
// depender del motor, y la amenaza del rival (qué jugaría si fuera su turno).
//
// La dificultad (1–9) sale de lo escondida que está la refutación: cuántas
// jugadas tarda en aparecer la ganancia, si empieza con una jugada tranquila,
// cuántas jugadas salvan la posición y cuántas trampas hay.
//
// Uso:  npx tsx scripts/mineProphylaxis.ts [partidas=160] [salida]
//       (partidas = 0: solo rearma los niveles con los candidatos ya guardados)
// Por defecto escribe ../frontend/src/prophylaxisExercises.json
import 'dotenv/config';
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Chess, type Move } from 'chess.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ENGINE = process.env.STOCKFISH_PATH;
if (!ENGINE || !fs.existsSync(ENGINE)) {
  console.error('Definí STOCKFISH_PATH en backend/.env');
  process.exit(1);
}
const GAMES = parseInt(process.argv[2] ?? '160', 10);
const OUT = process.argv[3] ?? path.join(__dirname, '../../frontend/src/prophylaxisExercises.json');
// Los candidatos se van guardando acá: se pueden sumar corridas y rearmar los
// niveles sin minar de nuevo (partidas = 0).
const RAW = path.join(__dirname, 'prophylaxis-candidates.json');
const WORKERS = Math.max(1, Math.min(10, os.availableParallelism() - 2));

const DEEP_DEPTH = 14;   // evaluación final de cada jugada
const QUICK_DEPTH = 7;   // filtro rápido
const TRAP_LOSS = 180;   // una trampa pierde al menos esto (cp)
const PER_LEVEL = 7;

// ─── Motor UCI mínimo ────────────────────────────────────────────────────────
interface Line { uci: string; cp: number; pv: string[] }  // cp: para el bando que mueve

class Engine {
  private p: ChildProcessWithoutNullStreams;
  private buf = '';
  private waiter: ((line: string) => boolean) | null = null;

  constructor() {
    this.p = spawn(ENGINE!);
    this.p.stdout.on('data', (d: Buffer) => {
      this.buf += d.toString();
      let i: number;
      while ((i = this.buf.indexOf('\n')) >= 0) {
        const line = this.buf.slice(0, i).trim();
        this.buf = this.buf.slice(i + 1);
        if (this.waiter && this.waiter(line)) this.waiter = null;
      }
    });
  }

  private send(cmd: string) { this.p.stdin.write(cmd + '\n'); }

  private until(pred: (line: string) => boolean, onLine?: (line: string) => void): Promise<void> {
    return new Promise(resolve => {
      this.waiter = (line) => {
        onLine?.(line);
        if (pred(line)) { resolve(); return true; }
        return false;
      };
    });
  }

  async init() {
    this.send('uci');
    await this.until(l => l === 'uciok');
    this.send('setoption name Threads value 1');
    this.send('setoption name Hash value 64');
    this.send('isready');
    await this.until(l => l === 'readyok');
  }

  /** Todas las líneas (multipv) de `fen` a `depth`. */
  async lines(fen: string, depth: number, multiPV: number): Promise<Line[]> {
    const byIdx = new Map<number, Line>();
    this.send(`setoption name MultiPV value ${multiPV}`);
    this.send(`position fen ${fen}`);
    this.send(`go depth ${depth}`);
    await this.until(l => l.startsWith('bestmove'), (l) => {
      if (!l.startsWith('info') || !l.includes(' pv ') || !l.includes(` depth ${depth} `)) return;
      if (l.includes('upperbound') || l.includes('lowerbound')) return;
      const mpv = parseInt(/ multipv (\d+)/.exec(l)?.[1] ?? '1', 10);
      const cpM = / score cp (-?\d+)/.exec(l);
      const mateM = / score mate (-?\d+)/.exec(l);
      const cp = cpM ? parseInt(cpM[1], 10)
        : mateM ? Math.sign(parseInt(mateM[1], 10) || -1) * (10_000 - Math.abs(parseInt(mateM[1], 10)))
        : 0;
      const pv = l.split(' pv ')[1].split(' ');
      byIdx.set(mpv, { uci: pv[0], cp, pv });
    });
    return [...byIdx.values()];
  }

  async pick(fen: string, depth: number, n: number, temperature: number): Promise<string | null> {
    const ls = await this.lines(fen, depth, n);
    if (ls.length === 0) return null;
    const best = Math.max(...ls.map(l => l.cp));
    const w = ls.map(l => Math.exp(-(best - l.cp) / temperature));
    let r = Math.random() * w.reduce((a, b) => a + b, 0);
    for (let i = 0; i < ls.length; i++) { r -= w[i]; if (r <= 0) return ls[i].uci; }
    return ls[0].uci;
  }

  quit() { this.send('quit'); }
}

// ─── Aperturas de partida (del repertorio del front) ─────────────────────────
function openingLines(): string[][] {
  const src = fs.readFileSync(path.join(__dirname, '../../frontend/src/openings.ts'), 'utf8');
  const lines: string[][] = [];
  for (const block of src.split(/\n\s*id: '/).slice(1)) {
    const sans = [...block.matchAll(/san: '([^']+)'/g)].map(m => m[1]);
    if (sans.length) lines.push(sans);
  }
  return lines;
}

const VALUE: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };

const toMove = (game: Chess, uci: string): Move | null => {
  try { return game.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }); } catch { return null; }
};

function pvToSan(fen: string, pv: string[], max: number): string[] {
  const g = new Chess(fen);
  const out: string[] = [];
  for (const u of pv.slice(0, max)) {
    const m = toMove(g, u);
    if (!m) break;
    out.push(m.san);
  }
  return out;
}

/** Jugada tentadora: captura algo, da jaque o corona. */
const isTempting = (m: Move) => !!m.captured || m.san.includes('+') || !!m.promotion;

/** FEN con el turno del rival (para ver qué amenaza). null si hay jaque. */
function nullMoveFen(fen: string): string | null {
  const g = new Chess(fen);
  if (g.inCheck()) return null;
  const parts = fen.split(' ');
  parts[1] = parts[1] === 'w' ? 'b' : 'w';
  parts[3] = '-';
  try {
    const f = parts.join(' ');
    const ng = new Chess(f);
    if (ng.inCheck()) return null;   // el rey contrario quedaría en jaque
    return ng.fen();
  } catch { return null; }
}

/**
 * ¿La jugada tienta? Tiene que parecer que gana o que no pierde material a
 * primera vista: una captura o un jaque que el rival NO castiga simplemente
 * recapturando la pieza (eso se ve enseguida y no es una trampa, es un regalo).
 */
function looksTempting(fen: string, san: string, reply: string | undefined): boolean {
  const g = new Chess(fen);
  let m: Move;
  try { m = g.move(san); } catch { return false; }
  if (!isTempting(m)) return false;
  let naive = m.captured ? VALUE[m.captured] : 0;
  if (reply) {
    try {
      const r = g.move(reply);
      if (r.to === m.to && r.captured) naive -= VALUE[m.piece];
    } catch { /* línea cortada */ }
  }
  return naive >= 0;
}

/**
 * Cuántas jugadas (plies) de la refutación pasan hasta que el rival concreta
 * la ganancia: primera captura del rival que deja el material a su favor.
 */
function refutationDepth(fenAfterTrap: string, sans: string[]): number {
  const g = new Chess(fenAfterTrap);
  const rival = g.turn();
  let balance = 0;   // material ganado por el rival en la línea
  for (let i = 0; i < sans.length; i++) {
    let m: Move;
    try { m = g.move(sans[i]); } catch { break; }
    if (m.captured) balance += (m.color === rival ? 1 : -1) * VALUE[m.captured];
    if (m.promotion) balance += (m.color === rival ? 1 : -1) * (VALUE[m.promotion] - 1);
    if (g.isCheckmate()) return i + 1;
    if (m.color === rival && balance >= 2) return i + 1;
  }
  return 7;  // ganancia posicional o más profunda
}

export interface MoveEval { san: string; uci: string; loss: number; refutation: string[] }
export interface Exercise {
  id: string;
  level: number;
  fen: string;
  /** Evaluación con la mejor jugada, en cp para quien mueve. */
  evalCp: number;
  /** Jugadas del rival si le tocara (la amenaza), y cuánto ganaría. */
  threat: { moves: string[]; line: string[]; gain: number } | null;
  /** La jugada tentadora que pierde (la "trampa" principal). */
  trap: string;
  /** Todas las jugadas legales, de mejor a peor. */
  moves: MoveEval[];
  score: number;
}

/** Análisis de una posición (sin elegir trampa ni dificultad: eso es finalize). */
async function analyzeCandidate(eng: Engine, fen: string): Promise<Exercise | null> {
  const game = new Chess(fen);
  const legal = game.moves({ verbose: true });
  if (legal.length < 8) return null;
  const byUci = new Map(legal.map(m => [m.from + m.to + (m.promotion ?? ''), m]));

  // Filtro rápido: ¿hay una jugada tentadora que pierda?
  const quick = await eng.lines(fen, QUICK_DEPTH, legal.length);
  if (quick.length < legal.length * 0.8) return null;
  const qBest = Math.max(...quick.map(l => l.cp));
  if (qBest < -80 || qBest > 350) return null;
  const qTraps = quick.filter(l => {
    const m = byUci.get(l.uci);
    if (!m || qBest - l.cp < TRAP_LOSS) return false;
    const after = new Chess(fen); after.move(m);
    return looksTempting(fen, m.san, pvToSan(after.fen(), l.pv.slice(1), 1)[0]);
  });
  if (qTraps.length === 0) return null;

  // Análisis profundo de todas las jugadas
  const deep = await eng.lines(fen, DEEP_DEPTH, legal.length);
  if (deep.length < legal.length) return null;
  deep.sort((a, b) => b.cp - a.cp);
  const best = deep[0];
  if (best.cp < -60 || best.cp > 300) return null;

  const moves: MoveEval[] = deep.map(l => {
    const m = byUci.get(l.uci)!;
    const after = new Chess(fen); after.move(m);
    return { san: m.san, uci: l.uci, loss: Math.max(0, best.cp - l.cp), refutation: pvToSan(after.fen(), l.pv.slice(1), 8) };
  });

  // Amenaza: ¿qué haría el rival si fuera su turno?
  let threat: Exercise['threat'] = null;
  const nf = nullMoveFen(fen);
  if (nf) {
    const tl = await eng.lines(nf, 12, 3);
    tl.sort((a, b) => b.cp - a.cp);
    // gain: cuánto mejora el rival respecto de la evaluación actual (desde su lado)
    const gain = tl.length ? tl[0].cp - (-best.cp) : 0;
    if (gain >= 150) {
      const ok = tl.filter(l => tl[0].cp - l.cp <= 60);
      threat = {
        moves: ok.map(l => pvToSan(nf, [l.uci], 1)[0]).filter(Boolean),
        line: pvToSan(nf, tl[0].pv, 4),
        gain,
      };
    }
  }

  const ex: Exercise = { id: '', level: 0, fen, evalCp: best.cp, threat, trap: '', moves, score: 0 };
  return finalize(ex);
}

/**
 * Elige la trampa y calcula la dificultad, solo con lo ya analizado (sirve
 * para rearmar los niveles desde los candidatos guardados). null = no sirve
 * como ejercicio.
 */
function finalize(ex: Exercise): Exercise | null {
  const { fen, moves } = ex;
  const best = moves[0];
  if (!best || best.loss !== 0) return null;
  const game = new Chess(fen);
  const verbose = new Map(game.moves({ verbose: true }).map(m => [m.san, m]));
  const bestMove = verbose.get(best.san);
  // La solución tiene que ser tranquila: no una captura o un jaque (eso es táctica, no profilaxis)
  if (!bestMove || isTempting(bestMove)) return null;

  // Demasiadas jugadas buenas: no hay nada que pensar
  const good = moves.filter(m => m.loss <= 50);
  if (good.length > 5) return null;

  const traps = moves.filter(m => m.loss >= TRAP_LOSS && looksTempting(fen, m.san, m.refutation[0]));
  if (traps.length === 0) return null;
  // La trampa principal: la que más parece ganar (mayor captura); a igual, la que menos pierde
  const trap = [...traps].sort((a, b) =>
    (VALUE[verbose.get(b.san)?.captured ?? 'k']) - (VALUE[verbose.get(a.san)?.captured ?? 'k']) || a.loss - b.loss)[0];

  // ─── Dificultad ───
  const afterTrap = new Chess(fen); afterTrap.move(trap.san);
  const depthPlies = refutationDepth(afterTrap.fen(), trap.refutation);
  let quietReply = 0;
  try {
    const r = new Chess(afterTrap.fen()).move(trap.refutation[0]);
    quietReply = isTempting(r) ? 0 : 1;
  } catch { /* sin respuesta */ }
  const score =
    1.2 * Math.min(depthPlies, 7) +
    2.0 * quietReply +
    (good.length === 1 ? 2 : good.length === 2 ? 1 : 0) +
    (trap.loss < 350 ? 1.2 : trap.loss < 700 ? 0.5 : 0) +
    (traps.length >= 3 ? 1 : traps.length === 2 ? 0.5 : 0) +
    (ex.threat ? -1 : 0.8) +
    (moves.length > 35 ? 0.5 : 0);

  return { ...ex, trap: trap.san, score: Math.round(score * 10) / 10 };
}

async function worker(id: number, jobs: number[], openings: string[][], found: Exercise[], seen: Set<string>) {
  const eng = new Engine();
  await eng.init();
  for (const n of jobs) {
    const line = openings[n % openings.length];
    const g = new Chess();
    // Arranca con parte de la línea de apertura (más o menos larga) y sigue con autojuego
    const cut = Math.min(line.length, 4 + Math.floor(Math.random() * Math.max(1, line.length - 3)));
    for (const san of line.slice(0, cut)) { try { g.move(san); } catch { break; } }
    // Autojuego "humano": a veces elige jugadas peores, como en partidas de club
    const temp = 25 + Math.random() * 60;
    for (let ply = 0; ply < 56 && !g.isGameOver(); ply++) {
      const fen = g.fen();
      const key = fen.split(' ').slice(0, 4).join(' ');
      if (g.history().length + cut >= 16 && !seen.has(key) && ply % 2 === 0) {
        seen.add(key);
        const ex = await analyzeCandidate(eng, fen);
        if (ex) {
          found.push(ex);
          fs.writeFileSync(RAW, JSON.stringify(found));
          console.log(`[w${id}] #${found.length} score ${ex.score} trampa ${ex.trap} ${fen}`);
        }
      }
      const u = await eng.pick(fen, 6, 4, temp);
      if (!u || !toMove(g, u)) break;
    }
  }
  eng.quit();
}

async function main() {
  const openings = openingLines();
  console.log(`${openings.length} aperturas, ${GAMES} partidas, ${WORKERS} motores`);
  const found: Exercise[] = fs.existsSync(RAW) ? JSON.parse(fs.readFileSync(RAW, 'utf8')) : [];
  const seen = new Set<string>(found.map(e => e.fen.split(' ').slice(0, 4).join(' ')));
  const jobs: number[][] = Array.from({ length: WORKERS }, () => []);
  for (let i = 0; i < GAMES; i++) jobs[i % WORKERS].push(i);
  await Promise.all(jobs.map((j, i) => worker(i, j, openings, found, seen)));

  // Trampa y dificultad se recalculan siempre (los criterios pueden cambiar
  // sin volver a minar). Variedad: un ejercicio por estructura de peones.
  const byStructure = new Map<string, number>();
  const usable = found.map(finalize).filter((e): e is Exercise => e !== null);
  const unique = usable.filter(e => {
    const pawns = e.fen.split(' ')[0].replace(/[^pP/]/g, '');
    const c = byStructure.get(pawns) ?? 0;
    byStructure.set(pawns, c + 1);
    return c < 1;
  });
  unique.sort((a, b) => a.score - b.score);
  console.log(`${found.length} candidatos, ${usable.length} sirven, ${unique.length} distintos`);

  // Repartir en 9 niveles por percentiles de dificultad
  const levels = 9;
  const per = Math.min(PER_LEVEL, Math.floor(unique.length / levels));
  if (per < 3) { console.error('Muy pocos ejercicios: corré más partidas.'); process.exit(1); }
  const out: Exercise[] = [];
  for (let lv = 1; lv <= levels; lv++) {
    const lo = Math.floor(((lv - 1) / levels) * unique.length);
    const hi = Math.floor((lv / levels) * unique.length);
    const bucket = unique.slice(lo, hi);
    // Tomamos ejercicios repartidos dentro del tramo
    for (let k = 0; k < per; k++) {
      const e = bucket[Math.floor((k * bucket.length) / per)];
      // id estable (sale de la posición): el progreso guardado sigue valiendo si se regenera
      out.push({ ...e, id: createHash('sha1').update(e.fen).digest('hex').slice(0, 10), level: lv });
    }
  }
  // Lo que el front no usa no se guarda: las jugadas que resuelven no llevan
  // refutación, y las demás solo las primeras jugadas de la línea
  const compact = out.map(({ score: _score, ...e }) => ({
    ...e,
    moves: e.moves.map(m => ({ san: m.san, loss: m.loss, refutation: m.loss <= 30 ? [] : m.refutation.slice(0, 5) })),
  }));
  fs.writeFileSync(OUT, JSON.stringify(compact));
  console.log(`✔ ${compact.length} ejercicios → ${OUT}`);
}

main().catch(e => { console.error(e); process.exit(1); });
