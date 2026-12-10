// ─── Prueba de carga ─────────────────────────────────────────────────────────
//
// Uso (con el backend corriendo):
//   npm run loadtest -- --scenario mix --concurrency 50 --duration 30
//
// Opciones:
//   --url          URL del backend                  (http://localhost:3000)
//   --scenario     health | analyze | move | ws | mix   (mix)
//   --concurrency  usuarios simultáneos              (20)
//   --duration     segundos                          (20)
//   --unique       posiciones nuevas en cada pedido (evita la caché del servidor)
//   --think        ms que 'piensa' cada jugador antes de mover, en el escenario ws (400).
//                  El servidor acepta hasta 30 mensajes cada 5 s por socket: un bot
//                  que mueve sin pausa mide ese límite, no al servidor.
//
// El rate limit por IP corta la prueba enseguida (todo sale de tu IP). Para
// medir el servidor y no el limitador, levantalo así:
//   RATE_LIMIT_PER_MIN=1000000 COACH_RATE_LIMIT_PER_MIN=1000000 ROOMS_RATE_LIMIT_PER_MIN=1000000 WS_MAX_CLIENTS_PER_IP=100000 npm run dev
//
// No llama a los endpoints del coach (/explain, /chat): gastarían tu cuota de Groq.
import { Chess } from 'chess.js';
import { WebSocket } from 'ws';

const args = process.argv.slice(2);
const opt = (name: string, fallback: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : fallback;
};
const URL_BASE    = opt('url', 'http://localhost:3000').replace(/\/$/, '');
const SCENARIO    = opt('scenario', 'mix');
const CONCURRENCY = Math.max(1, parseInt(opt('concurrency', '20'), 10));
const DURATION_S  = Math.max(1, parseInt(opt('duration', '20'), 10));
const UNIQUE      = args.includes('--unique');
const THINK_MS    = Math.max(0, parseInt(opt('think', '400'), 10));

// ─── Métricas ────────────────────────────────────────────────────────────────
interface Stats { latencies: number[]; codes: Map<string, number>; }
const stats = new Map<string, Stats>();
function record(name: string, ms: number, code: string) {
  let s = stats.get(name);
  if (!s) { s = { latencies: [], codes: new Map() }; stats.set(name, s); }
  s.latencies.push(ms);
  s.codes.set(code, (s.codes.get(code) ?? 0) + 1);
}
const pct = (sorted: number[], p: number) =>
  sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))] : 0;

// ─── Posiciones ──────────────────────────────────────────────────────────────
// Partidas al azar (jugadas legales) para que haya posiciones variadas.
const POOL: string[] = [];
function randomPosition(): string {
  const g = new Chess();
  const plies = 4 + Math.floor(Math.random() * 30);
  for (let i = 0; i < plies && !g.isGameOver(); i++) {
    const moves = g.moves();
    g.move(moves[Math.floor(Math.random() * moves.length)]);
  }
  return g.isGameOver() ? new Chess().fen() : g.fen();
}
for (let i = 0; i < 40; i++) POOL.push(randomPosition());
const position = () => (UNIQUE ? randomPosition() : POOL[Math.floor(Math.random() * POOL.length)]);

// ─── Escenarios HTTP ─────────────────────────────────────────────────────────
async function timed(name: string, fn: () => Promise<Response>) {
  const t0 = performance.now();
  try {
    const res = await fn();
    await res.arrayBuffer();
    record(name, performance.now() - t0, String(res.status));
  } catch (e) {
    record(name, performance.now() - t0, `ERR ${(e as Error).name}`);
  }
}
const post = (path: string, body: unknown) => fetch(`${URL_BASE}${path}`, {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  signal: AbortSignal.timeout(30_000),
});

const scenarios: Record<string, () => Promise<void>> = {
  health:  () => timed('GET /health', () => fetch(`${URL_BASE}/health`)),
  analyze: () => timed('POST /analyze', () => post('/analyze', { fen: position() })),
  move:    () => timed('POST /move', () => post('/move', { fen: position(), level: 1 + Math.floor(Math.random() * 8) })),
};

// ─── Escenario WebSocket: salas con dos jugadores moviendo al azar ──────────
function wsUrl() {
  const u = new URL(URL_BASE);
  u.protocol = u.protocol === 'https:' ? 'wss:' : 'ws:';
  u.pathname = u.pathname.replace(/\/$/, '') + '/ws';
  return u.toString();
}

async function wsGame(deadline: number) {
  const res = await post('/rooms', { color: 'w' }).catch(() => null);
  if (!res || !res.ok) { record('WS partida', 0, `rooms ${res?.status ?? 'ERR'}`); return; }
  const { id } = await res.json() as { id: string };

  const open = (n: number) => new Promise<WebSocket>((resolve, reject) => {
    const ws = new WebSocket(wsUrl());
    ws.once('open', () => {
      ws.send(JSON.stringify({ t: 'join', room: id, token: `carga-${id}-${n}`.padEnd(20, 'x'), name: `bot${n}` }));
      resolve(ws);
    });
    ws.once('error', reject);
  });

  let white: WebSocket, black: WebSocket;
  try { white = await open(1); black = await open(2); }
  catch { record('WS partida', 0, 'ERR conexión'); return; }

  const game = new Chess();
  let sentAt = 0;
  let waiting = false;
  let ply = 0; // game.history() rehace toda la partida: es caro llamarlo por mensaje

  await new Promise<void>((done) => {
    const finish = () => { white.close(); black.close(); done(); };
    const playNext = () => {
      if (Date.now() > deadline || game.isGameOver()) return finish();
      const moves = game.moves({ verbose: true });
      const m = moves[Math.floor(Math.random() * moves.length)];
      const ws = game.turn() === 'w' ? white : black;
      sentAt = performance.now();
      waiting = true;
      ws.send(JSON.stringify({ t: 'move', from: m.from, to: m.to, promotion: m.promotion }));
    };
    // Medimos cuánto tarda en volver el estado con la jugada aplicada
    white.on('message', (raw) => {
      const msg = JSON.parse(raw.toString());
      if (msg.t !== 'state') return;
      if (msg.players?.b && msg.moves.length === 0 && !waiting) return playNext(); // ya están los dos
      if (waiting && msg.moves.length === ply + 1) {
        waiting = false;
        record('WS jugada (ida y vuelta)', performance.now() - sentAt, 'ok');
        game.move(msg.moves[msg.moves.length - 1]);
        ply++;
        setTimeout(playNext, THINK_MS * (0.5 + Math.random()));
      }
    });
    white.on('close', () => done());
    setTimeout(finish, Math.max(0, deadline - Date.now()) + 5_000);
  });
}

// ─── Ejecución ───────────────────────────────────────────────────────────────
async function worker(i: number, deadline: number) {
  const pick = (): (() => Promise<void>) => {
    if (SCENARIO === 'mix') {
      const r = Math.random();
      return r < 0.6 ? scenarios.analyze : r < 0.9 ? scenarios.move : scenarios.health;
    }
    return scenarios[SCENARIO];
  };
  if (SCENARIO === 'ws' || (SCENARIO === 'mix' && i % 5 === 0)) {
    while (Date.now() < deadline) await wsGame(deadline);
    return;
  }
  while (Date.now() < deadline) await pick()();
}

async function main() {
  if (SCENARIO !== 'mix' && SCENARIO !== 'ws' && !scenarios[SCENARIO]) {
    console.error(`Escenario desconocido: ${SCENARIO}`);
    process.exit(1);
  }
  const health = await fetch(`${URL_BASE}/health`).then(r => r.json()).catch(() => null);
  if (!health) { console.error(`No responde ${URL_BASE}/health. ¿Está corriendo el backend?`); process.exit(1); }
  console.log(`Backend OK — motores: ${health.engine?.engines}, disponible: ${health.engine?.available}`);
  console.log(`Escenario "${SCENARIO}", ${CONCURRENCY} usuarios, ${DURATION_S}s${UNIQUE ? ', posiciones únicas' : ''}…\n`);

  const t0 = Date.now();
  const deadline = t0 + DURATION_S * 1000;
  const progress = setInterval(() => {
    const total = [...stats.values()].reduce((a, s) => a + s.latencies.length, 0);
    process.stdout.write(`\r  ${Math.round((Date.now() - t0) / 1000)}s · ${total} operaciones`);
  }, 1000);
  await Promise.all(Array.from({ length: CONCURRENCY }, (_, i) => worker(i, deadline)));
  clearInterval(progress);
  const elapsed = (Date.now() - t0) / 1000;

  console.log('\n');
  const rows = [...stats.entries()].map(([name, s]) => {
    const sorted = [...s.latencies].sort((a, b) => a - b);
    return {
      operación: name,
      total: sorted.length,
      'por seg': +(sorted.length / elapsed).toFixed(1),
      'p50 ms': Math.round(pct(sorted, 50)),
      'p95 ms': Math.round(pct(sorted, 95)),
      'p99 ms': Math.round(pct(sorted, 99)),
      'máx ms': Math.round(sorted[sorted.length - 1] ?? 0),
      códigos: [...s.codes.entries()].map(([c, n]) => `${c}×${n}`).join(' '),
    };
  });
  console.table(rows);
  const after = await fetch(`${URL_BASE}/health`).then(r => r.json()).catch(() => null);
  if (after) console.log(`Servidor al terminar: ${after.memoryMb} MB, salas ${after.online?.rooms}, sockets ${after.online?.clients}`);
  const has429 = [...stats.values()].some(s => s.codes.has('429'));
  if (has429) console.log('\n⚠️  Hubo 429: es el rate limit por IP. Mirá el comentario al principio de este archivo.');
}

main();
