// Partidas en línea de punta a punta: servidor HTTP real + clientes WebSocket.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { WebSocket } from 'ws';
import { createRoom, attachOnline, onlineStats } from '../src/online.js';

let server: http.Server;
let online: { close: () => void };
let url: string;

before(async () => {
  server = http.createServer();
  online = attachOnline(server, () => true);
  await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
  url = `ws://127.0.0.1:${(server.address() as AddressInfo).port}/ws`;
});

after(async () => {
  online.close();
  await new Promise(r => server.close(r));
});

type Msg = { t: string; [k: string]: any };

/** Cliente de prueba: guarda los mensajes y permite esperar uno que cumpla una condición. */
async function connect() {
  const ws = new WebSocket(url);
  const inbox: Msg[] = [];
  const waiters: { pred: (m: Msg) => boolean; resolve: (m: Msg) => void }[] = [];
  ws.on('message', (raw) => {
    const m = JSON.parse(raw.toString()) as Msg;
    const i = waiters.findIndex(w => w.pred(m));
    if (i >= 0) waiters.splice(i, 1)[0].resolve(m); else inbox.push(m);
  });
  await new Promise((res, rej) => { ws.once('open', res); ws.once('error', rej); });
  return {
    ws,
    send: (m: Msg) => ws.send(JSON.stringify(m)),
    next: (pred: (m: Msg) => boolean, timeoutMs = 2000) => new Promise<Msg>((resolve, reject) => {
      const i = inbox.findIndex(pred);
      if (i >= 0) return resolve(inbox.splice(i, 1)[0]);
      const timer = setTimeout(() => reject(new Error('timeout esperando mensaje')), timeoutMs);
      waiters.push({ pred, resolve: (m) => { clearTimeout(timer); resolve(m); } });
    }),
    close: () => ws.close(),
  };
}

const token = (n: number) => `token-de-prueba-${n}`.padEnd(20, 'x');

test('dos jugadores se unen, mueven y el servidor rechaza jugadas inválidas', async () => {
  const room = createRoom('w');
  const white = await connect();
  const black = await connect();

  white.send({ t: 'join', room, token: token(1), name: 'Ana' });
  const s1 = await white.next(m => m.t === 'state');
  assert.equal(s1.you, 'w');

  black.send({ t: 'join', room, token: token(2), name: 'Beto' });
  const s2 = await black.next(m => m.t === 'state' && m.you === 'b');
  assert.equal(s2.players.w.name, 'Ana');
  assert.equal(s2.players.b.name, 'Beto');

  // Negras no pueden mover en el turno de blancas: el servidor resincroniza
  black.send({ t: 'move', from: 'e7', to: 'e5' });
  const resync = await black.next(m => m.t === 'state');
  assert.deepEqual(resync.moves, []);

  // Jugada ilegal de blancas: tampoco se aplica
  white.send({ t: 'move', from: 'e2', to: 'e5' });
  assert.deepEqual((await white.next(m => m.t === 'state')).moves, []);

  // Jugada válida: les llega a los dos
  white.send({ t: 'move', from: 'e2', to: 'e4' });
  const afterW = await black.next(m => m.t === 'state' && m.moves.length === 1);
  assert.deepEqual(afterW.moves, ['e4']);
  assert.deepEqual(afterW.lastMove, { from: 'e2', to: 'e4' });

  white.close(); black.close();
});

test('mate del pastor: el servidor detecta el resultado', async () => {
  const room = createRoom('w');
  const w = await connect(); const b = await connect();
  w.send({ t: 'join', room, token: token(3), name: 'W' });
  await w.next(m => m.t === 'state');
  b.send({ t: 'join', room, token: token(4), name: 'B' });
  await b.next(m => m.t === 'state' && m.you === 'b');

  const line: [typeof w, string, string][] = [
    [w, 'e2', 'e4'], [b, 'e7', 'e5'], [w, 'f1', 'c4'], [b, 'b8', 'c6'],
    [w, 'd1', 'h5'], [b, 'g8', 'f6'], [w, 'h5', 'f7'],
  ];
  for (const [i, [who, from, to]] of line.entries()) {
    who.send({ t: 'move', from, to });
    await w.next(m => m.t === 'state' && m.moves.length === i + 1);
  }
  const final = await b.next(m => m.t === 'state' && m.result);
  assert.deepEqual(final.result, { winner: 'w', reason: 'checkmate' });
  w.close(); b.close();
});

test('sala inexistente devuelve error not-found', async () => {
  const c = await connect();
  c.send({ t: 'join', room: 'noexiste1', token: token(5), name: 'X' });
  const err = await c.next(m => m.t === 'error');
  assert.equal(err.code, 'not-found');
  c.close();
});

test('el chat limpia caracteres de control y respeta el largo máximo', async () => {
  const room = createRoom('w');
  const c = await connect();
  c.send({ t: 'join', room, token: token(6), name: 'Chat' });
  await c.next(m => m.t === 'state');
  c.send({ t: 'chat', text: `hola\u0000\nmundo${'!'.repeat(400)}` });
  const s = await c.next(m => m.t === 'state' && m.chat.length === 1);
  assert.ok(!/[\u0000\n]/.test(s.chat[0].text));
  assert.ok(s.chat[0].text.length <= 300);
  c.close();
});

test('onlineStats cuenta salas y clientes', async () => {
  const stats = onlineStats();
  assert.ok(stats.rooms >= 1);
  assert.equal(typeof stats.clients, 'number');
});
