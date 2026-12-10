import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LruCache, memoizeAsync } from '../src/cache.js';

test('LruCache descarta la entrada usada hace más tiempo', () => {
  const c = new LruCache<number>(2);
  c.set('a', 1);
  c.set('b', 2);
  c.get('a');        // "a" pasa a ser la más reciente
  c.set('c', 3);     // se va "b"
  assert.equal(c.get('b'), undefined);
  assert.equal(c.get('a'), 1);
  assert.equal(c.get('c'), 3);
  assert.equal(c.size, 2);
});

test('memoizeAsync comparte el trabajo entre pedidos simultáneos', async () => {
  const cache = new LruCache<Promise<number>>(10);
  let calls = 0;
  const produce = async () => { calls++; await new Promise(r => setTimeout(r, 10)); return 7; };
  const [a, b, c] = await Promise.all([
    memoizeAsync(cache, 'k', produce),
    memoizeAsync(cache, 'k', produce),
    memoizeAsync(cache, 'k', produce),
  ]);
  assert.deepEqual([a, b, c], [7, 7, 7]);
  assert.equal(calls, 1);
});

test('memoizeAsync no guarda errores ni resultados descartados', async () => {
  const cache = new LruCache<Promise<number[]>>(10);
  await assert.rejects(memoizeAsync(cache, 'x', async () => { throw new Error('motor caído'); }));
  await new Promise(r => setImmediate(r));
  assert.equal(cache.get('x'), undefined, 'un error no debe quedar cacheado');

  await memoizeAsync(cache, 'y', async () => [], r => r.length > 0);
  await new Promise(r => setImmediate(r));
  assert.equal(cache.get('y'), undefined, 'un resultado vacío no debe quedar cacheado');

  await memoizeAsync(cache, 'z', async () => [1], r => r.length > 0);
  assert.ok(cache.get('z'), 'un resultado válido sí se guarda');
});
