// ─── Validación de lo que manda el cliente ───────────────────────────────────
// Todo lo que llega del navegador pasa por acá antes de tocar Stockfish o el
// prompt del LLM. Funciones puras: se testean en test/validation.test.ts.
import { Chess } from 'chess.js';

export type Color = 'w' | 'b';
export interface PlayedMove { san: string; color: Color; }
/** Apertura que el jugador está estudiando (sección "Aperturas"). */
export interface StudyContext { name: string; side: Color; line: string; }

export const clip = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '');

/**
 * El FEN termina en el stdin de Stockfish (`position fen ...`): un salto de
 * línea permitiría inyectar comandos UCI. Solo aceptamos FENs que chess.js
 * parsea, y usamos SU serialización (nunca el string crudo del cliente).
 */
export function parseFen(input: unknown): string | null {
  if (typeof input !== 'string' || input.length > 100) return null;
  if (/[^\x20-\x7E]/.test(input)) return null; // control chars, \n, \r, unicode
  try {
    return new Chess(input).fen();
  } catch {
    return null;
  }
}

/**
 * Lista de jugadas SAN desde la posición inicial. Se reproduce UNA vez con
 * chess.js (valida cada jugada y obtiene el color). Si alguna es ilegal, o si
 * no termina en `fen`, el historial se descarta: mejor sin historial que uno
 * que contradiga el tablero.
 */
export function parseMoves(input: unknown, fen: string): PlayedMove[] | null {
  if (!Array.isArray(input) || input.length > 600) return null;
  const game = new Chess();
  const result: PlayedMove[] = [];
  for (const san of input) {
    if (typeof san !== 'string' || san.length > 10) return null;
    try {
      const m = game.move(san);
      result.push({ san: m.san, color: m.color });
    } catch {
      return null;
    }
  }
  // Comparamos tablero + turno (los contadores de jugadas pueden diferir)
  const key = (f: string) => f.split(' ').slice(0, 2).join(' ');
  return key(game.fen()) === key(fen) ? result : null;
}

/** 'w' | 'b' si el usuario juega contra la PC con ese color; null = análisis libre. */
export function parsePlayerColor(input: unknown): Color | null {
  return input === 'w' || input === 'b' ? input : null;
}

export function parseOpening(input: unknown): StudyContext | null {
  if (!input || typeof input !== 'object') return null;
  const o = input as Record<string, unknown>;
  const side = parsePlayerColor(o.side);
  // Solo letras, números y puntuación simple: el nombre va dentro del prompt
  const name = clip(o.name, 80).replace(/[^\p{L}\p{N} ()\-–.,]/gu, '').trim();
  if (!side || !name || !Array.isArray(o.line) || o.line.length > 60) return null;

  // La línea de referencia se valida igual que el historial: reproduciéndola
  const game = new Chess();
  let text = '';
  for (const [i, san] of (o.line as unknown[]).entries()) {
    if (typeof san !== 'string' || san.length > 10) return null;
    try {
      const m = game.move(san);
      text += (i % 2 === 0 ? `${i / 2 + 1}.` : '') + m.san + ' ';
    } catch {
      return null;
    }
  }
  return { name, side, line: text.trim() };
}

/** SAN de una jugada que viene del cliente (solo para mostrar en el prompt). */
export function parseSan(input: unknown): string | null {
  const san = clip(input, 10);
  return /^[A-Za-z0-9+#=\-]+$/.test(san) ? san : null;
}

/**
 * FEN con turno invertido para analizar amenazas del rival (null si no aplica).
 * Si el bando que mueve está en jaque, invertir el turno dejaría al rival
 * "capturando el rey": una posición ilegal que no se le manda a Stockfish.
 */
export function getRivalFen(fen: string): string | null {
  try {
    if (new Chess(fen).isCheck()) return null;
    const parts = fen.split(' ');
    if (parts.length < 2) return null;
    parts[1] = parts[1] === 'w' ? 'b' : 'w';
    if (parts.length >= 4) parts[3] = '-'; // la captura al paso no vale para el otro bando
    if (parts.length >= 5) parts[4] = '0';
    return new Chess(parts.join(' ')).fen();
  } catch {
    return null;
  }
}

/** Puzzle que el jugador está resolviendo (sección "Puzzles"). */
export interface PuzzleContext {
  /** Solución desde `fen`, en SAN, ya reproducida (alterna jugador y rival). */
  solution: string[];
  side: Color;
  themes: string[];
}

/**
 * La solución se valida reproduciéndola desde el FEN del puzzle: así el coach
 * explica una línea que existe en ese tablero, no la que diga el cliente.
 */
export function parsePuzzle(input: unknown, fen: string): PuzzleContext | null {
  if (!input || typeof input !== 'object') return null;
  const o = input as Record<string, unknown>;
  if (!Array.isArray(o.solution) || o.solution.length === 0 || o.solution.length > 16) return null;
  const g = new Chess(fen);
  const side = g.turn();
  const solution: string[] = [];
  for (const san of o.solution) {
    if (typeof san !== 'string' || san.length > 10) return null;
    try { solution.push(g.move(san).san); } catch { return null; }
  }
  const themes = (Array.isArray(o.themes) ? o.themes : [])
    .slice(0, 6)
    .map(t => clip(t, 40).replace(/[^\p{L}\p{N} \-]/gu, '').trim())
    .filter(Boolean);
  return { solution, side, themes };
}

/** Idioma de las respuestas del coach: 'es' (por defecto), 'en' o 'pt'. */
export type Lang = 'es' | 'en' | 'pt';
export function parseLang(input: unknown): Lang {
  return input === 'en' || input === 'pt' || input === 'es' ? input : 'es';
}
