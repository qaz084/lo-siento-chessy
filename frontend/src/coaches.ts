// ─── Entrenadores ─────────────────────────────────────────────────────────────
// Personajes originales: arquetipos de estilo de juego, con arte propio. Los
// ids coinciden con CoachId del backend (coachStyle.ts).

export type CoachId = 'estratega' | 'tactico' | 'clasico' | 'tormenta' | 'boa' | 'purista';

export interface CoachInfo {
  id: CoachId;
  label: string;
  avatar: string;
  blurb: string;
  /** Voz del coach (texto a voz): tono y velocidad, según su personaje. */
  voice: { pitch: number; rate: number };
}

import { t } from './i18n';

const avatarUrl = (id: CoachId) => `${import.meta.env?.BASE_URL ?? "/"}coaches/${id}.jpg`;

// Cada uno suena distinto: el táctico y la tormenta, rápidos y agudos; la
// boa, grave y lenta; el clásico, pausado.
const VOICES: Record<CoachId, CoachInfo['voice']> = {
  estratega: { pitch: 1, rate: 0.95 },
  tactico: { pitch: 1.15, rate: 1.1 },
  clasico: { pitch: 0.9, rate: 0.9 },
  tormenta: { pitch: 1.2, rate: 1.15 },
  boa: { pitch: 0.75, rate: 0.85 },
  purista: { pitch: 1.05, rate: 0.95 },
};

// Nombre y descripción en el idioma elegido (coaches.<id>.* en i18n/*.json)
const coach = (id: CoachId): CoachInfo => ({
  id,
  avatar: avatarUrl(id),
  voice: VOICES[id],
  get label() { return t(`coaches.${id}.label`); },
  get blurb() { return t(`coaches.${id}.blurb`); },
});

export const COACH_LIST: CoachInfo[] = (['estratega', 'tactico', 'clasico', 'tormenta', 'boa', 'purista'] as CoachId[]).map(coach);

export const DEFAULT_COACH: CoachId = 'estratega';

export const COACHES = Object.fromEntries(COACH_LIST.map(c => [c.id, c])) as Record<CoachId, CoachInfo>;

export const isCoachId = (v: unknown): v is CoachId =>
  typeof v === 'string' && Object.hasOwn(COACHES, v);

export const coachInfo = (id: string): CoachInfo => (isCoachId(id) ? COACHES[id] : COACHES[DEFAULT_COACH]);
