// ─── Escalera de rivales ──────────────────────────────────────────────────────
// Cada nivel de la PC es un rival con identidad: nombre, retrato, frase y un
// ELO aproximado. Juegan con el estilo de uno de los arquetipos (coachStyle.ts
// del backend) y se desbloquean de a uno: ganándole al anterior en una
// Partida, o si tu ELO estimado ya está a la altura.

import type { CoachId } from './coaches';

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

export const BOTS: Bot[] = [
  { id: 'pipo',    name: 'Pipo',        level: 1, elo: 500,  style: 'tactico',   avatar: art('pipo'),
    quote: '¡Ya sé cómo se mueve el caballo! Casi siempre.', blurb: 'Recién empieza: deja piezas colgando.' },
  { id: 'lula',    name: 'Lula',        level: 2, elo: 750,  style: 'clasico',   avatar: art('lula'),
    quote: 'Primero desarrollo, después pienso. ¿O era al revés?', blurb: 'Conoce los principios, no siempre los aplica.' },
  { id: 'tobias',  name: 'Tobías',      level: 3, elo: 1000, style: 'estratega', avatar: art('tobias'),
    quote: 'Juego tranquilo. Si te apurás, te como algo.', blurb: 'Sólido, sin sustos, castiga los errores grandes.' },
  { id: 'mara',    name: 'Mara',        level: 4, elo: 1250, style: 'tormenta',  avatar: art('mara'),
    quote: 'Si veo un jaque, lo doy. Si veo dos, mejor.', blurb: 'Agresiva: busca tu rey desde la apertura.' },
  { id: 'bruno',   name: 'Don Bruno',   level: 5, elo: 1600, style: 'purista',   avatar: art('bruno'),
    quote: 'Las partidas se ganan en el final, pibe.', blurb: 'Simplifica y te gana el final.' },
  { id: 'vera',    name: 'Vera',        level: 6, elo: 1900, style: 'boa',       avatar: art('vera'),
    quote: 'No me voy a apurar. Vos sí.', blurb: 'Te quita jugadas hasta que no te queda ninguna.' },
  { id: 'ivan',    name: 'Iván',        level: 7, elo: 2200, style: 'tactico',   avatar: art('ivan'),
    quote: 'Calculo más rápido de lo que tardás en mover.', blurb: 'Táctico de nivel maestro.' },
  { id: 'oraculo', name: 'El Oráculo',  level: 8, elo: 2600, style: 'estratega', avatar: art('oraculo'),
    quote: 'Ya vi cómo termina esta partida.', blurb: 'La fuerza completa del motor.' },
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
