import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LruCache, memoizeAsync, coachKey } from '../src/cache.js';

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

test('coachKey: la misma posición en otro idioma es otra entrada de la caché', () => {
  const fen = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';
  const es = coachKey('es', 'explain', 'estratega', 'w', fen);
  const en = coachKey('en', 'explain', 'estratega', 'w', fen);
  const pt = coachKey('pt', 'explain', 'estratega', 'w', fen);
  assert.notEqual(es, en);
  assert.notEqual(es, pt);
  assert.notEqual(en, pt);
  assert.equal(es, coachKey('es', 'explain', 'estratega', 'w', fen));
});

test('memoizeAsync no comparte respuestas entre idiomas', async () => {
  const cache = new LruCache<Promise<string | null>>(10);
  let calls = 0;
  const ask = (lang: string) => memoizeAsync(cache, coachKey(lang, 'move', 'e4'), async () => { calls++; return `respuesta en ${lang}`; }, r => !!r);
  assert.equal(await ask('es'), 'respuesta en es');
  assert.equal(await ask('en'), 'respuesta en en');
  assert.equal(await ask('es'), 'respuesta en es');
  assert.equal(calls, 2);
});
