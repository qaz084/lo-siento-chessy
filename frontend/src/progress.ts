// ─── Progreso del jugador (local, en este navegador) ─────────────────────────
//
// Todo lo que da una razón para volver: historial de partidas contra la PC,
// ELO estimado, racha diaria, desafío del día y progreso por apertura. Se
// guarda en localStorage y se comparte entre componentes con
// useSyncExternalStore (cualquier pestaña abierta se actualiza sola).

import { useSyncExternalStore } from 'react';
import type { Color } from './api';
import { COACH_LIST, coachInfo, type CoachId } from './coaches';

// ─── Tipos ───────────────────────────────────────────────────────────────────
export type GameResult = 'win' | 'loss' | 'draw';

export interface GameRecord {
  id: string;
  /** ISO de cuando terminó. */
  date: string;
  coachId: CoachId;
  level: number;
  playerColor: Color;
  result: GameResult;
  /** Texto del final ("¡Jaque mate! Ganaron Blancas.", "Te rendiste."...). */
  endText: string;
  moves: string[];
  timeControlId: string;
  /** Puntuable: sin flechas de ayuda ni volver atrás. */
  rated: boolean;
  ratingDelta: number;
  /** Jugadas que volviste atrás (la historia real, para la revisión). */
  takebacks?: Takeback[];
}

/** Una vuelta atrás: las jugadas previas y las que se descartaron desde ahí. */
export interface Takeback {
  base: string[];
  moves: string[];
}

/** Jugadas propias mínimas para que una partida cuente para la racha y los desafíos. */
export const MIN_STREAK_MOVES = 10;
export const ownMoveCount = (moves: number, color: Color) =>
  color === 'w' ? Math.ceil(moves / 2) : Math.floor(moves / 2);

interface DayStats {
  games: number;
  /** Partidas con al menos MIN_STREAK_MOVES jugadas tuyas (las que suman a la racha). */
  longGames?: number;
  /** Partidas puntuables y largas (desafío "partida seria"). */
  ratedLong?: number;
  /** Líneas de apertura completas (con o sin errores). */
  openingDone?: number;
  wins: number;
  /** Nivel más alto al que le ganaste ese día (0 = ninguno). */
  bestWinLevel: number;
  ratedGames: number;
  openingClean: number;
  prophylaxis: number;
}

interface ProgressState {
  v: 1;
  rating: number;
  ratedGames: number;
  peak: number;
  games: GameRecord[];          // la más nueva primero
  days: Record<string, DayStats>;
  /** Apertura → índice de jugada (ply) → la última vez salió sin errores ni pistas. */
  openings: Record<string, Record<number, boolean>>;
}

// ─── Persistencia ────────────────────────────────────────────────────────────
const KEY = 'chessy.progress.v1';
const MAX_GAMES = 50;
const MAX_DAYS = 120;
export const START_RATING = 800;

const empty = (): ProgressState => ({
  v: 1, rating: START_RATING, ratedGames: 0, peak: START_RATING, games: [], days: {}, openings: {},
});

function load(): ProgressState {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return empty();
    const p = JSON.parse(raw);
    if (p?.v !== 1) return empty();
    return { ...empty(), ...p };
  } catch {
    return empty();
  }
}

let state: ProgressState = load();
const listeners = new Set<() => void>();

function commit(next: ProgressState) {
  // Solo se guardan los últimos días: alcanza para la racha
  const dayKeys = Object.keys(next.days).sort();
  if (dayKeys.length > MAX_DAYS) {
    const days = { ...next.days };
    for (const k of dayKeys.slice(0, dayKeys.length - MAX_DAYS)) delete days[k];
    next = { ...next, days };
  }
  state = next;
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* sin espacio: sigue en memoria */ }
  listeners.forEach(l => l());
}

if (typeof window !== 'undefined') {
  window.addEventListener('storage', e => {
    if (e.key !== KEY) return;
    state = load();
    listeners.forEach(l => l());
  });
}

const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
export const useProgress = () => useSyncExternalStore(subscribe, () => state);
export const getProgress = () => state;

// ─── Días ────────────────────────────────────────────────────────────────────
/** Fecha local "YYYY-MM-DD". */
export function dayKey(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
const addDays = (d: Date, n: number) => { const c = new Date(d); c.setDate(c.getDate() + n); return c; };

const emptyDay = (): DayStats => ({
  games: 0, longGames: 0, ratedLong: 0, openingDone: 0, wins: 0, bestWinLevel: 0, ratedGames: 0, openingClean: 0, prophylaxis: 0,
});

function bumpToday(s: ProgressState, f: (d: DayStats) => DayStats): ProgressState {
  const k = dayKey();
  return { ...s, days: { ...s.days, [k]: f(s.days[k] ?? emptyDay()) } };
}

// Rendirse a las 3 jugadas no suma: solo partidas de verdad o ejercicios terminados
const isActive = (d: DayStats | undefined) =>
  !!d && ((d.longGames ?? 0) > 0 || (d.openingDone ?? 0) > 0 || d.openingClean > 0 || d.prophylaxis > 0);

/**
 * Racha: días seguidos con actividad (una partida de al menos
 * MIN_STREAK_MOVES jugadas tuyas, una línea de apertura completa o un
 * ejercicio de profilaxis resuelto). Si hoy todavía no
 * jugaste, la racha de ayer sigue viva hasta la medianoche.
 */
export function streakOf(s: ProgressState, now = new Date()): { days: number; activeToday: boolean } {
  const activeToday = isActive(s.days[dayKey(now)]);
  let d = activeToday ? now : addDays(now, -1);
  let n = 0;
  while (isActive(s.days[dayKey(d)])) { n++; d = addDays(d, -1); }
  return { days: n, activeToday };
}

// ─── ELO estimado ────────────────────────────────────────────────────────────
/** Fuerza aproximada de cada nivel de la PC (estimada, no oficial). */
export const LEVEL_RATING: Record<number, number> = {
  1: 500, 2: 750, 3: 1000, 4: 1250, 5: 1600, 6: 1900, 7: 2200, 8: 2600,
};

/** Variación de ELO por una partida. K alto al principio para ubicarte rápido. */
export function eloDelta(rating: number, ratedGames: number, level: number, result: GameResult): number {
  const opp = LEVEL_RATING[level] ?? 1250;
  const expected = 1 / (1 + 10 ** ((opp - rating) / 400));
  const score = result === 'win' ? 1 : result === 'draw' ? 0.5 : 0;
  const k = ratedGames < 10 ? 48 : ratedGames < 30 ? 32 : 20;
  return Math.round(k * (score - expected));
}

/** Nivel recomendado: el más fuerte que todavía te queda parejo. */
export function suggestedLevel(rating: number): number {
  let best = 1;
  for (const [lv, r] of Object.entries(LEVEL_RATING)) if (r <= rating + 150) best = Math.max(best, Number(lv));
  return best;
}

// ─── Registrar actividad ─────────────────────────────────────────────────────
export function recordGame(g: Omit<GameRecord, 'id' | 'date' | 'ratingDelta'>): GameRecord {
  const delta = g.rated ? eloDelta(state.rating, state.ratedGames, g.level, g.result) : 0;
  const rec: GameRecord = { ...g, id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, date: new Date().toISOString(), ratingDelta: delta };
  let next: ProgressState = { ...state, games: [rec, ...state.games].slice(0, MAX_GAMES) };
  if (g.rated) {
    const rating = Math.max(100, state.rating + delta);
    next = { ...next, rating, ratedGames: state.ratedGames + 1, peak: Math.max(state.peak, rating) };
  }
  const long = ownMoveCount(g.moves.length, g.playerColor) >= MIN_STREAK_MOVES;
  next = bumpToday(next, d => ({
    ...d,
    games: d.games + 1,
    longGames: (d.longGames ?? 0) + (long ? 1 : 0),
    ratedLong: (d.ratedLong ?? 0) + (long && g.rated ? 1 : 0),
    wins: d.wins + (g.result === 'win' ? 1 : 0),
    bestWinLevel: g.result === 'win' ? Math.max(d.bestWinLevel, g.level) : d.bestWinLevel,
    ratedGames: d.ratedGames + (g.rated ? 1 : 0),
  }));
  commit(next);
  return rec;
}

/** Terminaste una línea de apertura en modo práctica (clean: sin errores ni pistas). */
export function recordOpeningLine(clean: boolean) {
  commit(bumpToday(state, d => ({
    ...d,
    openingDone: (d.openingDone ?? 0) + 1,
    openingClean: d.openingClean + (clean ? 1 : 0),
  })));
}

export function recordProphylaxisSolved() {
  commit(bumpToday(state, d => ({ ...d, prophylaxis: d.prophylaxis + 1 })));
}

/** Una jugada tuya de una línea de apertura: dominada si salió sin errores ni pistas. */
export function recordOpeningMove(openingId: string, ply: number, mastered: boolean) {
  const cur = state.openings[openingId] ?? {};
  if (cur[ply] === mastered) return;
  commit({ ...state, openings: { ...state.openings, [openingId]: { ...cur, [ply]: mastered } } });
}

export function openingMastery(s: ProgressState, openingId: string, myPlies: number[]): { done: number; total: number } {
  const m = s.openings[openingId] ?? {};
  return { done: myPlies.filter(p => m[p]).length, total: myPlies.length };
}

export function clearProgress() { commit(empty()); }

// ─── Desafío del día ─────────────────────────────────────────────────────────
export interface DailyChallenge {
  title: string;
  detail: string;
  done: boolean;
  /** Avance: "1/3". */
  progress?: string;
  action: 'play' | 'openings' | 'prophylaxis';
  /** Para 'play': con quién y a qué nivel. */
  coachId?: CoachId;
  level?: number;
}

/** Número estable por fecha (mismo desafío todo el día). */
function seedOf(key: string): number {
  let h = 2166136261;
  for (const c of key) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

export function dailyChallenge(s: ProgressState, now = new Date()): DailyChallenge {
  const key = dayKey(now);
  const seed = seedOf(key);
  const today = s.days[key] ?? emptyDay();
  const coach = COACH_LIST[seed % COACH_LIST.length];
  switch (seed % 4) {
    case 0: {
      const level = suggestedLevel(s.rating);
      return {
        title: `Ganale a ${coach.label}`,
        detail: `Ganá una partida en nivel ${level} o más.`,
        done: today.bestWinLevel >= level,
        action: 'play', coachId: coach.id, level,
      };
    }
    case 1:
      return {
        title: 'Línea perfecta',
        detail: 'Practicá una línea de apertura de memoria, sin errores y sin pistas.',
        done: today.openingClean >= 1,
        action: 'openings',
      };
    case 2:
      return {
        title: 'Pensá como el rival',
        detail: 'Resolvé 3 ejercicios de profilaxis.',
        done: today.prophylaxis >= 3,
        progress: `${Math.min(3, today.prophylaxis)}/3`,
        action: 'prophylaxis',
      };
    default:
      return {
        title: `Partida seria contra ${coachInfo(coach.id).label}`,
        detail: `Terminá una partida puntuable de al menos ${MIN_STREAK_MOVES} jugadas (sin flechas de ayuda ni volver atrás).`,
        done: (today.ratedLong ?? 0) >= 1,
        action: 'play', coachId: coach.id, level: suggestedLevel(s.rating),
      };
  }
}

// ─── Partida en curso (contra la PC o análisis) ──────────────────────────────
export interface SavedGame {
  moves: string[];
  step: number;
  vsComputer: boolean;
  playerColor: Color;
  difficulty: number;
  timeControlId: string;
  gameOver: string | null;
  assisted: boolean;
  recorded: boolean;
  takebacks?: Takeback[];
}

const GAME_KEY = 'chessy.currentGame.v1';
const COACH_KEY = 'chessy.coach';

export function loadSavedGame(): SavedGame | null {
  try {
    const raw = localStorage.getItem(GAME_KEY);
    if (!raw) return null;
    const g = JSON.parse(raw) as SavedGame;
    if (!Array.isArray(g?.moves)) return null;
    return g;
  } catch {
    return null;
  }
}

export function saveGame(g: SavedGame | null) {
  try {
    if (g) localStorage.setItem(GAME_KEY, JSON.stringify(g));
    else localStorage.removeItem(GAME_KEY);
  } catch { /* nada */ }
}

export function loadCoachId(): string | null {
  try { return localStorage.getItem(COACH_KEY); } catch { return null; }
}
export function saveCoachId(id: string) {
  try { localStorage.setItem(COACH_KEY, id); } catch { /* nada */ }
}
