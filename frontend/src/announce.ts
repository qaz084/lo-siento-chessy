// ─── Anuncios para lectores de pantalla ──────────────────────────────────────
//
// Una sola fuente de mensajes para las dos regiones aria-live de <Announcer>
// (ui.tsx), montado una vez en App: "polite" para lo normal y "assertive"
// para lo crítico. Cada mensaje es un nodo nuevo dentro de la región, así el
// lector los lee en orden y uno no pisa al anterior.
import { useCallback } from 'react';
import { createStore } from './store';

export type Politeness = 'polite' | 'assertive';

export interface Announcement { id: number; text: string; politeness: Politeness; }

/** Mensajes visibles en las regiones (los últimos de cada una). */
export const announcements = createStore<Announcement[]>([]);

const KEEP = 3;           // nodos por región (los viejos se quitan sin leerse)
const LIFETIME_MS = 12_000;
let nextId = 1;

export interface AnnounceOptions {
  /** Evento crítico (jaque, mate, fin de partida, reloj, desconexión). */
  assertive?: boolean;
}

const GAP_MS = 350;       // respiro entre dos mensajes, para que no se pisen
let lastAt = 0;
let queue: Promise<void> = Promise.resolve();

/**
 * Anuncia `text`. Vacío no anuncia nada. Los mensajes salen en el orden en
 * que se pidieron y nunca dos en el mismo instante: primero la jugada,
 * después la reacción del coach.
 */
export function announce(text: string, opts: AnnounceOptions = {}): void {
  const clean = text.trim();
  if (!clean) return;
  queue = queue.then(() => new Promise<void>(resolve => {
    const wait = Math.max(0, lastAt + GAP_MS - Date.now());
    setTimeout(() => { lastAt = Date.now(); show(clean, opts); resolve(); }, wait);
  }));
}

function show(clean: string, opts: AnnounceOptions): void {
  const politeness: Politeness = opts.assertive ? 'assertive' : 'polite';
  const msg: Announcement = { id: nextId++, text: clean, politeness };
  const list = announcements.get();
  const same = list.filter(m => m.politeness === politeness);
  const drop = new Set(same.slice(0, Math.max(0, same.length - (KEEP - 1))).map(m => m.id));
  announcements.set([...list.filter(m => !drop.has(m.id)), msg]);
  setTimeout(() => announcements.set(announcements.get().filter(m => m.id !== msg.id)), LIFETIME_MS);
}

/** Hook: la función para anunciar (estable entre renders). */
export function useAnnounce(): (text: string, opts?: AnnounceOptions) => void {
  return useCallback((text: string, opts?: AnnounceOptions) => announce(text, opts), []);
}
