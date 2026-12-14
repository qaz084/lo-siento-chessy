// ─── Cachés en memoria ───────────────────────────────────────────────────────

/** LRU simple sobre Map (que mantiene el orden de inserción). */
export class LruCache<V> {
  private map = new Map<string, V>();
  constructor(private max: number) {}

  get size(): number { return this.map.size; }

  get(key: string): V | undefined {
    const v = this.map.get(key);
    if (v !== undefined) { this.map.delete(key); this.map.set(key, v); }
    return v;
  }

  set(key: string, value: V): void {
    this.map.delete(key);
    this.map.set(key, value);
    if (this.map.size > this.max) this.map.delete(this.map.keys().next().value!);
  }

  delete(key: string): void { this.map.delete(key); }
}

/**
 * Caché de PROMESAS: dos pedidos simultáneos de la misma clave comparten el
 * mismo trabajo (p.ej. /analyze y /explain de la misma posición). Si el
 * trabajo falla, o `keep` dice que el resultado no sirve, se borra para que
 * el próximo pedido lo reintente.
 */
export function memoizeAsync<T>(
  cache: LruCache<Promise<T>>,
  key: string,
  produce: () => Promise<T>,
  keep: (result: T) => boolean = () => true,
): Promise<T> {
  let p = cache.get(key);
  if (!p) {
    p = produce();
    cache.set(key, p);
    const current = p;
    // Solo borramos si la entrada sigue siendo ESTA promesa
    const drop = () => { if (cache.get(key) === current) cache.delete(key); };
    p.then(r => { if (!keep(r)) drop(); }, drop);
  }
  return p;
}

/**
 * Clave de caché de un texto del coach: el idioma va primero, así la misma
 * posición en español y en inglés no comparten respuesta.
 */
export const coachKey = (lang: string, ...parts: (string | number)[]) => [lang, ...parts].join('|');
