// ─── Estado compartido mínimo ────────────────────────────────────────────────
// Un valor global con suscripción para React (useSyncExternalStore), y su
// versión persistida en localStorage: el mismo patrón de sounds.ts y
// boardThemes.ts, en un solo lugar.
import { useSyncExternalStore } from 'react';

export interface Store<T> {
  get(): T;
  set(v: T): void;
  subscribe(cb: () => void): () => void;
  /** Hook: [valor, setter]. */
  use(): [T, (v: T) => void];
}

export function createStore<T>(initial: T, onSet?: (v: T) => void): Store<T> {
  let value = initial;
  const listeners = new Set<() => void>();
  const store: Store<T> = {
    get: () => value,
    set(v: T) {
      if (Object.is(v, value)) return;
      value = v;
      onSet?.(v);
      listeners.forEach(l => l());
    },
    subscribe(cb) { listeners.add(cb); return () => { listeners.delete(cb); }; },
    use() {
      const v = useSyncExternalStore(store.subscribe, store.get, store.get);
      return [v, store.set];
    },
  };
  return store;
}

/** Preferencia guardada en localStorage (con try/catch: modo privado, cuota). */
export function createPref<T extends string>(key: string, def: T, allowed: readonly T[]): Store<T> {
  const read = (): T => {
    try {
      const v = localStorage.getItem(key);
      return v !== null && (allowed as readonly string[]).includes(v) ? v as T : def;
    } catch { return def; }
  };
  return createStore<T>(read(), v => {
    try { localStorage.setItem(key, v); } catch { /* modo privado */ }
  });
}
