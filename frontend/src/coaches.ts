// ─── Entrenadores ─────────────────────────────────────────────────────────────
// Personajes originales: arquetipos de estilo de juego, con arte propio. Los
// ids coinciden con CoachId del backend (coachStyle.ts).

export type CoachId = 'estratega' | 'tactico' | 'clasico' | 'tormenta' | 'boa' | 'purista';

export interface CoachInfo {
  id: CoachId;
  label: string;
  avatar: string;
  blurb: string;
}

const avatarUrl = (id: CoachId) => `${import.meta.env?.BASE_URL ?? "/"}coaches/${id}.jpg`;

export const COACH_LIST: CoachInfo[] = [
  { id: 'estratega', label: 'El Estratega', avatar: avatarUrl('estratega'), blurb: 'Posicional, práctico, exprime los finales' },
  { id: 'tactico',   label: 'El Táctico',   avatar: avatarUrl('tactico'),   blurb: 'Jugadas forzadas, cálculo rápido, iniciativa' },
  { id: 'clasico',   label: 'El Clásico',   avatar: avatarUrl('clasico'),   blurb: '1.e4, pareja de alfiles, precisión' },
  { id: 'tormenta',  label: 'La Tormenta',  avatar: avatarUrl('tormenta'),  blurb: 'Dinámica, iniciativa, ataque al rey' },
  { id: 'boa',       label: 'La Boa',       avatar: avatarUrl('boa'),       blurb: 'Profilaxis y restricción: te quita el aire' },
  { id: 'purista',   label: 'El Purista',   avatar: avatarUrl('purista'),   blurb: 'Simple y natural, maestro de los finales' },
];

export const DEFAULT_COACH: CoachId = 'estratega';

export const COACHES = Object.fromEntries(COACH_LIST.map(c => [c.id, c])) as Record<CoachId, CoachInfo>;

export const isCoachId = (v: unknown): v is CoachId =>
  typeof v === 'string' && Object.hasOwn(COACHES, v);

export const coachInfo = (id: string): CoachInfo => (isCoachId(id) ? COACHES[id] : COACHES[DEFAULT_COACH]);
