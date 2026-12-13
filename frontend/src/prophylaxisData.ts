// ─── Profilaxis: datos, corrección y progreso ────────────────────────────────
//
// Los ejercicios salen de backend/scripts/mineProphylaxis.ts: posiciones de
// partidas donde una jugada tentadora (captura o jaque) pierde por una
// respuesta del rival. Cada uno trae la evaluación de Stockfish de TODAS las
// jugadas legales, así que cualquier intento se corrige acá, sin motor.
import { Chess } from 'chess.js';
import type { Color } from './api';
import raw from './prophylaxisExercises.json';
import { formatFixed, t } from './i18n';

export interface MoveEval {
  san: string;
  /** Cuánto peor que la mejor jugada, en centipeones (0 = la mejor). */
  loss: number;
  /** Mejor respuesta del rival y cómo sigue (vacía en jugadas buenas). */
  refutation: string[];
}

export interface Exercise {
  id: string;
  level: number;
  fen: string;
  evalCp: number;
  threat: { moves: string[]; line: string[]; gain: number } | null;
  trap: string;
  moves: MoveEval[];
}

export const EXERCISES: Exercise[] = (raw as Exercise[]).map(e => ({
  id: e.id, level: e.level, fen: e.fen, evalCp: e.evalCp, threat: e.threat, trap: e.trap, moves: e.moves,
}));

export const LEVELS = [...new Set(EXERCISES.map(e => e.level))].sort((a, b) => a - b);

export const exercisesOf = (level: number) => EXERCISES.filter(e => e.level === level);

export const sideToMove = (fen: string): Color => (fen.split(' ')[1] === 'b' ? 'b' : 'w');

// ─── Corrección ──────────────────────────────────────────────────────────────

/**
 * Cuánto se puede perder respecto de la mejor jugada y que siga contando como
 * resuelto. En los niveles altos hay que encontrar la jugada precisa.
 */
export const toleranceCp = (level: number) => (level <= 3 ? 70 : level <= 6 ? 50 : 35);

/** Desde acá la jugada ya regala algo: se muestra cómo la castiga el rival. */
export const BLUNDER_CP = 150;

export type GoodVerdict = { kind: 'best' | 'good'; move: MoveEval };
export type BadVerdict = { kind: 'inaccuracy' | 'blunder'; move: MoveEval; isTrap: boolean };
export type Verdict = GoodVerdict | BadVerdict;
export const isGood = (v: Verdict): v is GoodVerdict => v.kind === 'best' || v.kind === 'good';

export function judge(ex: Exercise, san: string): Verdict | null {
  const move = ex.moves.find(m => m.san === san);
  if (!move) return null;
  if (move.loss <= 10) return { kind: 'best', move };
  if (move.loss <= toleranceCp(ex.level)) return { kind: 'good', move };
  return { kind: move.loss < BLUNDER_CP ? 'inaccuracy' : 'blunder', move, isTrap: san === ex.trap };
}

/** Jugadas que resuelven el ejercicio, de mejor a peor. */
export const solutions = (ex: Exercise) => ex.moves.filter(m => m.loss <= toleranceCp(ex.level));

/** "0.8 peones" / "mate": cuánto pierde una jugada, en palabras. */
export function lossText(loss: number): string {
  if (loss >= 5000) return t('prophylaxis.loss.mate');
  const p = loss / 100;
  return t('prophylaxis.loss.pawns', { count: p === 1 ? 1 : 2, n: formatFixed(p) });
}

const VALUE: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
const PIECE = (p: string) => t(`reactions.piece.${p}`);

/** Posición sin turno: el rival juega como si le tocara (para ver su amenaza). */
export function rivalFen(fen: string): string {
  const parts = fen.split(' ');
  parts[1] = parts[1] === 'w' ? 'b' : 'w';
  parts[3] = '-';
  return new Chess(parts.join(' ')).fen();
}

export interface LinePly { fen: string; san: string; from: string; to: string; color: Color }

/** Reproduce `sans` desde `fen` (corta en la primera jugada ilegal). */
export function playLine(fen: string, sans: string[]): LinePly[] {
  const g = new Chess(fen);
  const out: LinePly[] = [];
  for (const san of sans) {
    try {
      const m = g.move(san);
      out.push({ fen: g.fen(), san: m.san, from: m.from, to: m.to, color: m.color });
    } catch { break; }
  }
  return out;
}

/** "14.Cxe5" / "14...Da5+": numeración de la jugada según el FEN de partida. */
export function numbered(fen: string, sans: string[]): string {
  const parts = fen.split(' ');
  let n = parseInt(parts[5], 10) || 1;
  let turn = parts[1];
  return sans.map((san, i) => {
    const label = turn === 'w' ? `${n}.${san}` : i === 0 ? `${n}...${san}` : san;
    if (turn === 'b') n++;
    turn = turn === 'w' ? 'b' : 'w';
    return label;
  }).join(' ');
}

/**
 * Qué pasa en la refutación, desde el lado de quien hizo la jugada mala:
 * "y el rival gana un caballo" / "y da mate". null si no hay ganancia
 * material visible en la línea (la ventaja es posicional o más profunda).
 */
export function refutationOutcome(fenBefore: string, sans: string[]): string | null {
  const me = sideToMove(fenBefore);
  const g = new Chess(fenBefore);
  const mine: string[] = [];
  const theirs: string[] = [];
  for (const san of sans) {
    let m;
    try { m = g.move(san); } catch { break; }
    if (g.isCheckmate()) return m.color === me ? null : t('prophylaxis.outcome.mate');
    if (m.captured) (m.color === me ? mine : theirs).push(m.captured);
    if (m.promotion) (m.color === me ? mine : theirs).push(m.promotion === 'q' ? 'q' : m.promotion);
  }
  const sum = (l: string[]) => l.reduce((s, p) => s + VALUE[p], 0);
  if (sum(theirs) - sum(mine) < 1) return null;
  const top = [...theirs].sort((a, b) => VALUE[b] - VALUE[a])[0];
  const gives = mine.length === 0 ? ''
    : mine.length === 1 ? t('prophylaxis.outcome.forPiece', { piece: PIECE(mine[0]) })
    : mine.every(p => p === 'p') ? t('prophylaxis.outcome.forPawns', { count: mine.length })
    : t('prophylaxis.outcome.forPoints', { count: sum(mine) });
  const takes = theirs.length === 1 || top !== 'p' ? PIECE(top) : t('prophylaxis.outcome.pawns', { count: theirs.length });
  return t('prophylaxis.outcome.gains', { takes, gives });
}

// ─── Progreso (se guarda en el navegador) ────────────────────────────────────

/** clean = resuelto al primer intento y sin pistas. */
export type Result = 'clean' | 'solved';
export type Progress = Record<string, Result>;

const STORAGE_KEY = 'chessy.prophylaxis.v1';

export function loadProgress(): Progress {
  try {
    const p = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}');
    return p && typeof p === 'object' ? p : {};
  } catch { return {}; }
}

export function saveProgress(p: Progress) {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(p)); } catch { /* modo privado */ }
}

/** Un resultado nuevo nunca empeora uno anterior. */
export function record(p: Progress, id: string, r: Result): Progress {
  if (p[id] === 'clean') return p;
  return { ...p, [id]: r };
}

/** Ejercicios limpios que hacen falta para superar un nivel. */
export const toPass = (level: number) => Math.ceil(exercisesOf(level).length * 0.6);

export const cleanCount = (p: Progress, level: number) =>
  exercisesOf(level).filter(e => p[e.id] === 'clean').length;

export const isPassed = (p: Progress, level: number) => cleanCount(p, level) >= toPass(level);

/** El nivel 1 siempre está abierto; los demás, al superar el anterior. */
export const isUnlocked = (p: Progress, level: number) =>
  level === LEVELS[0] || isPassed(p, LEVELS[LEVELS.indexOf(level) - 1]);

/** Nivel para seguir: el primero abierto y sin superar (o el último). */
export function currentLevel(p: Progress): number {
  return LEVELS.find(l => isUnlocked(p, l) && !isPassed(p, l)) ?? LEVELS[LEVELS.length - 1];
}

/**
 * Próximo ejercicio del nivel: primero los nunca resueltos, después los
 * resueltos con ayuda (para hacerlos limpios). null = todos limpios.
 */
export function nextExercise(p: Progress, level: number, afterId?: string): Exercise | null {
  const list = exercisesOf(level);
  const start = afterId ? list.findIndex(e => e.id === afterId) + 1 : 0;
  const rotated = [...list.slice(start), ...list.slice(0, start)];
  return rotated.find(e => !p[e.id]) ?? rotated.find(e => p[e.id] !== 'clean') ?? null;
}
