// ─── Escalera de rivales ──────────────────────────────────────────────────────
// Cada nivel de la PC es un rival con identidad: nombre, retrato, frase y un
// ELO aproximado. Juegan con el estilo de uno de los arquetipos (coachStyle.ts
// del backend) y se desbloquean de a uno: ganándole al anterior en una
// Partida, o si tu ELO estimado ya está a la altura.

import type { CoachId } from './coaches';
import { t } from './i18n';

export interface Bot {
  id: string;
  name: string;
  /** Nivel de la PC (1–8) que usa el backend. */
  level: number;
  /** ELO aproximado (estimado, no oficial). */
  elo: number;
  /** Estilo de juego (repertorio y preferencias de jugada). */
  style: CoachId;
  avatar: string;
  quote: string;
  blurb: string;
}

const art = (id: string) => `${import.meta.env?.BASE_URL ?? '/'}bots/${id}.svg`;

// Nombre, frase y descripción en el idioma elegido (bots.<id>.* en i18n/*.json)
const bot = (id: string, level: number, elo: number, style: CoachId): Bot => ({
  id, level, elo, style, avatar: art(id),
  get name() { return t(`bots.${id}.name`); },
  get quote() { return t(`bots.${id}.quote`); },
  get blurb() { return t(`bots.${id}.blurb`); },
});

export const BOTS: Bot[] = [
  bot('pipo',    1, 500,  'tactico'),
  bot('lula',    2, 750,  'clasico'),
  bot('tobias',  3, 1000, 'estratega'),
  bot('mara',    4, 1250, 'tormenta'),
  bot('bruno',   5, 1600, 'purista'),
  bot('vera',    6, 1900, 'boa'),
  bot('ivan',    7, 2200, 'tactico'),
  bot('oraculo', 8, 2600, 'estratega'),
];

export const DEFAULT_BOT = BOTS[2];

export const botById = (id: string | null | undefined): Bot => BOTS.find(b => b.id === id) ?? DEFAULT_BOT;
export const botByLevel = (level: number): Bot => BOTS.find(b => b.level === level) ?? DEFAULT_BOT;

/**
 * Rivales desbloqueados: los dos primeros siempre; después, cada uno al
 * ganarle al anterior en una Partida, o si tu ELO ya está a su altura.
 */
export function unlockedBots(beaten: readonly string[], rating: number): Set<string> {
  const out = new Set<string>();
  BOTS.forEach((b, i) => {
    if (i < 2 || b.elo <= rating + 150 || beaten.includes(BOTS[i - 1].id)) out.add(b.id);
  });
  return out;
}
