// ─── Reacciones instantáneas del coach ───────────────────────────────────────
//
// Frases cortas (≤ 140 caracteres) para el globo de CoachPresence. Salen al
// instante, sin LLM: dependen solo de la clase de la jugada (moveClassify.ts).
// El texto largo del coach (LLM) llega después y queda en el panel lateral.
import type { PieceSymbol } from 'chess.js';
import type { CoachId } from './coaches';
import type { LiveMoveResult } from './moveClassify';
import { LANGS, t, tList } from './i18n';

export type LiveClass = LiveMoveResult['cls'];
export type CoachMood = 'neutral' | 'contento' | 'sorprendido' | 'preocupado' | 'horrorizado';

export const MOOD_OF: Record<LiveClass, CoachMood> = {
  brilliant: 'sorprendido', great: 'sorprendido',
  best: 'contento', excellent: 'contento',
  good: 'neutral',
  inaccuracy: 'preocupado', mistake: 'preocupado',
  blunder: 'horrorizado',
};

// Grupos de frases por coach: idle (antes de la primera jugada), byClass (una
// lista por clase), loses (error que deja una pieza colgada: {piece} = "la
// dama", "una torre"…), win, loss y draw.

// Las frases viven en i18n/*.json (reactions.<coach>.<grupo>): listas de
// 2 a 3 variantes por idioma.
type Group = 'idle' | 'loses' | 'win' | 'loss' | 'draw';
const lines = (coach: CoachId, group: Group | `byClass.${LiveClass}`) => tList(`reactions.${coach}.${group}`);



const pick = (list: string[]) => list[Math.floor(Math.random() * list.length)];

/**
 * Frase para la jugada recién hecha. Si fue un error que deja una pieza
 * colgada (no un peón), la frase nombra la pieza: los errores van primero.
 */
export function reactionFor(coach: CoachId, cls: LiveClass, lost: PieceSymbol | null = null): string {
  if ((cls === 'blunder' || cls === 'mistake') && lost && lost !== 'p' && lost !== 'k') {
    const text = pick(lines(coach, 'loses')).replace('{piece}', t(`reactions.piece.${lost}`));
    return text.charAt(0).toUpperCase() + text.slice(1);
  }
  return pick(lines(coach, `byClass.${cls}`));
}

/** Frases estables (misma partida → misma frase): se eligen por `seed`, no al azar. */
export const idleLine = (coach: CoachId, seed = 0) => { const l = lines(coach, 'idle'); return l[seed % l.length]; };
export const resultLine = (coach: CoachId, r: 'win' | 'loss' | 'draw', seed = 0) => { const l = lines(coach, r); return l[seed % l.length]; };

/** Todas las frases, en todos los idiomas (para el test de largo). */
export const ALL_LINES: string[] = LANGS.flatMap(lg => (['estratega', 'tactico', 'clasico', 'tormenta', 'boa', 'purista'] as CoachId[]).flatMap(c =>
  (['idle', 'loses', 'win', 'loss', 'draw', ...Object.keys(MOOD_OF).map(k => `byClass.${k}`)] as const).flatMap(g => tList(`reactions.${c}.${g}`, lg))));
