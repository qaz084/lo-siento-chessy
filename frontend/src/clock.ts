// ─── Partidas con reloj: controles de tiempo, reloj y consejos rápidos ──────
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Color } from './api';

export interface TimeControl { base: number; inc: number; } // segundos

export const TIME_CONTROLS: { group: string; items: { id: string; tc: TimeControl }[] }[] = [
  { group: 'Bala',    items: [{ id: '1+0', tc: { base: 60, inc: 0 } }, { id: '2+1', tc: { base: 120, inc: 1 } }] },
  { group: 'Blitz',   items: [
    { id: '3+0', tc: { base: 180, inc: 0 } }, { id: '3+2', tc: { base: 180, inc: 2 } },
    { id: '5+0', tc: { base: 300, inc: 0 } }, { id: '5+3', tc: { base: 300, inc: 3 } },
  ] },
  { group: 'Rápida',  items: [
    { id: '10+0', tc: { base: 600, inc: 0 } }, { id: '10+5', tc: { base: 600, inc: 5 } },
    { id: '15+10', tc: { base: 900, inc: 10 } },
  ] },
  { group: 'Clásica', items: [{ id: '30+0', tc: { base: 1800, inc: 0 } }, { id: '30+20', tc: { base: 1800, inc: 20 } }] },
];

export const timeControlById = (id: string): TimeControl | null => {
  for (const g of TIME_CONTROLS) for (const i of g.items) if (i.id === id) return i.tc;
  return null;
};

export const tcLabel = (tc: TimeControl) => `${tc.base / 60}+${tc.inc}`;

/** 3:05 · 0:42 · con menos de 20 s, 0:07.3 */
export function formatClock(ms: number): string {
  const t = Math.max(0, ms);
  if (t < 20_000) return `0:${(t / 1000).toFixed(1).padStart(4, '0')}`;
  const total = Math.ceil(t / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}

export interface ClockState {
  remaining: Record<Color, number>; // ms, sin contar el tramo en curso
  active: Color | null;             // reloj que corre
  since: number;                    // performance.now() en que arrancó el tramo
  tc: TimeControl | null;           // control con el que se creó este estado
}

const freshState = (tc: TimeControl | null): ClockState => ({
  remaining: { w: (tc?.base ?? 0) * 1000, b: (tc?.base ?? 0) * 1000 },
  active: null,
  since: 0,
  tc,
});

/**
 * Reloj de ajedrez. El estado solo cambia en cada jugada (no re-renderiza a
 * 10 Hz): la cuenta regresiva visible la hace <ChessClock>. El "flag" se
 * detecta con un timeout al momento exacto en que se acaba el tiempo.
 */
export function useChessClock(tc: TimeControl | null, onFlag: (color: Color) => void) {
  const [state, setState] = useState<ClockState>(() => freshState(tc));
  const stateRef = useRef(state);
  const onFlagRef = useRef(onFlag);
  useEffect(() => { onFlagRef.current = onFlag; }, [onFlag]);

  const commit = useCallback((next: ClockState) => {
    stateRef.current = next;
    setState(next);
  }, []);

  /** Vuelve al tiempo inicial, parado. */
  const reset = useCallback(() => commit(freshState(tc)), [tc, commit]);

  // Otro control de tiempo = reloj nuevo: un estado de otro control se ignora
  const current = state.tc === tc ? state : freshState(tc);
  const latest = useCallback(() => (stateRef.current.tc === tc ? stateRef.current : freshState(tc)), [tc]);

  /** Tiempo que le queda a `color` ahora mismo (para usar en handlers). */
  const timeLeft = useCallback((color: Color) => {
    const s = latest();
    return s.active === color ? Math.max(0, s.remaining[color] - (performance.now() - s.since)) : s.remaining[color];
  }, [latest]);

  /**
   * `mover` terminó su jugada: se le descuenta lo que pensó, suma el
   * incremento y arranca el reloj del rival. Devuelve los ms que usó.
   */
  const press = useCallback((mover: Color): number => {
    if (!tc) return 0;
    const s = latest();
    const now = performance.now();
    const spent = s.active === mover ? now - s.since : 0;
    const remaining = { ...s.remaining };
    if (s.active === mover) remaining[mover] = Math.max(0, remaining[mover] - spent) + tc.inc * 1000;
    commit({ remaining, active: mover === 'w' ? 'b' : 'w', since: now, tc });
    return spent;
  }, [tc, commit, latest]);

  /** Para el reloj (fin de partida), guardando lo consumido. */
  const stop = useCallback(() => {
    const s = latest();
    if (!s.active) return;
    const remaining = { ...s.remaining };
    remaining[s.active] = Math.max(0, remaining[s.active] - (performance.now() - s.since));
    commit({ remaining, active: null, since: 0, tc });
  }, [commit, latest, tc]);

  // Flag: un timeout justo cuando se le acaba el tiempo al que mueve
  useEffect(() => {
    const { active, remaining, since } = current;
    if (!active) return;
    const left = remaining[active] - (performance.now() - since);
    const id = setTimeout(() => {
      const s = latest();
      if (s.active !== active) return;
      commit({ remaining: { ...s.remaining, [active]: 0 }, active: null, since: 0, tc });
      onFlagRef.current(active);
    }, Math.max(0, left));
    return () => clearTimeout(id);
  }, [current, commit, latest, tc]);

  return { state: current, timeLeft, press, stop, reset };
}

// ─── Consejos rápidos del coach (locales: instantáneos, sin LLM) ─────────────
export interface TipInput {
  coachId: string;
  tc: TimeControl;
  spentMs: number;        // lo que pensó el jugador en su última jugada
  myLeftMs: number;
  oppLeftMs: number;
  moveNumber: number;     // número de jugada (1, 2, ...)
  forced: boolean;        // tenía una sola jugada legal (o casi)
  evalDrop: number | null; // peones perdidos con la jugada (según Stockfish)
}

const DEFAULT_TIPS: Record<string, string[]> = {
  estratega: [
    'Jugá la primera jugada que te parezca sana y usá el reloj solo para verificar que no cuelga nada.',
    'En partidas rápidas gana el que comete menos errores, no el que juega las mejores jugadas: mantené la posición simple.',
    'Si no hay nada urgente, mejorá tu peor pieza y seguí. No hace falta encontrar la jugada perfecta.',
  ],
  tactico: [
    'Primero jaques, capturas y amenazas, de los dos lados. Si no hay nada forzado, jugá rápido algo útil.',
    'En blitz los patrones valen más que el cálculo: si la jugada se ve natural, probablemente sea buena. Jugala.',
    'Poné problemas: una amenaza obliga al rival a gastar tiempo pensando la respuesta.',
  ],
  tormenta: [
    'Gastá el tiempo en los momentos críticos, cuando la posición se abre. En las jugadas de desarrollo, jugá rápido.',
    'Con iniciativa, el reloj del rival corre más: cada amenaza lo obliga a pensar a él.',
    'Prepará tus aperturas: el tiempo que no gastás al principio es el que tenés para el ataque.',
  ],
  boa: [
    'Antes de cada jugada, una pregunta rápida: ¿qué quiere hacer el rival? Impedirlo suele ser la jugada.',
    'No hace falta calcular variantes largas en posiciones tranquilas: mejorá una pieza y pasale el turno.',
    'Con ventaja, jugá simple y seguro. Sin riesgos, el reloj no te puede traicionar.',
  ],
  purista: [
    'Jugá la jugada natural: casi siempre es la correcta y no cuesta tiempo encontrarla.',
    'Si vas mejor, simplificá: un final claro se juega rápido y sin sustos.',
    'No busques complicaciones con poco reloj. La claridad ahorra tiempo.',
  ],
  clasico: [
    'Desarrollá, enrocá y ocupá el centro sin pensar de más: los principios te ahorran tiempo.',
    'No juegues "por las dudas": cada jugada tiene que tener un propósito claro, y eso se decide rápido.',
    'Conocé bien tus aperturas: cada jugada que sale de memoria es tiempo que te queda para el medio juego.',
  ],
};

const secs = (ms: number) => `${Math.round(ms / 1000)} s`;

/** Consejo de manejo del tiempo tras una jugada del jugador. */
export function quickTip(t: TipInput): string {
  const baseMs = t.tc.base * 1000;
  const incMs = t.tc.inc * 1000;
  const budget = baseMs / 40 + incMs; // tiempo "sano" por jugada
  const low = Math.max(10_000, baseMs * 0.15);
  const label = tcLabel(t.tc);

  if (t.evalDrop !== null && t.evalDrop >= 2 && t.spentMs < Math.max(2000, budget * 0.5)) {
    return `Esa salió apurada y costó caro. Antes de soltar la pieza: ¿qué jaques, capturas o amenazas tiene el rival? Ese chequeo lleva dos segundos y vale la partida.`;
  }
  if (t.myLeftMs < low) {
    return incMs
      ? `Apuro de tiempo: jugadas simples y seguras, cambiá piezas y no calcules variantes largas. Cada jugada te suma ${t.tc.inc} s: jugando rápido, recuperás reloj.`
      : `Apuro de tiempo y sin incremento: jugadas simples y seguras, cambiá piezas, nada de cálculos largos. Ahora el reloj importa más que la posición.`;
  }
  if (t.forced && t.spentMs > 3000) {
    return `Era prácticamente la única jugada y te llevó ${secs(t.spentMs)}. Las forzadas se juegan al instante: guardá ese tiempo para las posiciones críticas.`;
  }
  if (t.spentMs > Math.max(budget * 3, 8000)) {
    return t.moveNumber <= 8
      ? `${secs(t.spentMs)} en la apertura es mucho para un ${label}. Jugá rápido lo que conocés: el tiempo que ganás ahora lo vas a necesitar después.`
      : `Pensaste ${secs(t.spentMs)}; en un ${label} tu ritmo sano ronda los ${secs(budget)} por jugada. Gastá así solo en momentos críticos (cambios, ataques al rey, finales).`;
  }
  if (t.oppLeftMs < t.myLeftMs * 0.5 && t.oppLeftMs < baseMs * 0.3) {
    return `Tu rival está apurado: mantené piezas en el tablero, jugá rápido y ponele problemas. Que cada jugada lo obligue a pensar.`;
  }
  if (t.evalDrop !== null && t.evalDrop >= 2) {
    return `Pensaste y aun así se escapó algo. Ordená la búsqueda: primero las amenazas del rival, después tus jugadas forzadas, recién ahí las tranquilas.`;
  }
  const tips = DEFAULT_TIPS[t.coachId] ?? DEFAULT_TIPS.estratega;
  return tips[t.moveNumber % tips.length];
}
