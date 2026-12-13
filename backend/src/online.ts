// ─── Partidas online entre jugadores (WebSocket) ─────────────────────────────
//
// Flujo: POST /rooms crea una sala y devuelve su id. Cada jugador abre el link
// ?sala=<id> y se conecta por WebSocket a /ws. El servidor es la única fuente
// de verdad: valida cada jugada con chess.js y manda el estado completo a todos.
//
// Reloj (opcional, al crear la sala): lo lleva el servidor. Corre desde que
// las dos partes hicieron su primera jugada; quien se queda sin tiempo pierde
// (o tablas, si al rival no le alcanza el material para dar mate).
// Desconexión: quien se va a mitad de partida tiene un tiempo de gracia para
// volver (ONLINE_GRACE_MS, 60 s por defecto); si no vuelve, pierde.
//
// Las salas viven en memoria: si reiniciás el backend, se pierden.
// Cada navegador se identifica con un token aleatorio (guardado en
// localStorage), así si recargás la página o se corta la conexión volvés a tu
// lugar en la partida.
import type { Server, IncomingMessage } from 'node:http';
import { randomBytes } from 'node:crypto';
import { WebSocketServer, WebSocket } from 'ws';
import { Chess } from 'chess.js';

type Color = 'w' | 'b';

type ResultReason =
  | 'checkmate' | 'resign' | 'stalemate' | 'repetition'
  | 'insufficient' | 'fifty-moves' | 'agreement' | 'timeout' | 'abandon';

/** Control de tiempo en segundos. */
interface TimeControl { base: number; inc: number; }

interface Clock {
  remaining: Record<Color, number>; // ms, sin contar el tramo en curso
  turnStart: number | null;          // Date.now() en que arrancó el tramo (null = parado)
  flagTimer: ReturnType<typeof setTimeout> | null;
}

interface Result { winner: Color | null; reason: ResultReason; }

interface Seat { token: string; name: string; }

interface ChatLine { color: Color | null; name: string; text: string; at: number; }

interface Room {
  id: string;
  game: Chess;
  moves: string[];
  lastMove: { from: string; to: string } | null;
  hostColor: Color;
  seats: Record<Color, Seat | null>;
  result: Result | null;
  drawOffer: Color | null;
  rematch: Set<Color>;
  chat: ChatLine[];
  clients: Set<Client>;
  lastActivity: number;
  tc: TimeControl | null;
  clock: Clock | null;
  /** Desconectado a mitad de partida: hasta cuándo puede volver. */
  grace: Record<Color, { deadline: number; timer: ReturnType<typeof setTimeout> } | null>;
}

interface Client {
  ws: WebSocket;
  ip: string;
  room: Room | null;
  token: string | null;
  alive: boolean;
  // Límite simple de mensajes por socket
  windowStart: number;
  count: number;
}

const MAX_ROOMS          = 500;
const ROOM_TTL_MS        = 6 * 60 * 60_000;  // sala sin actividad: se borra a las 6 h
const EMPTY_ROOM_TTL_MS  = 30 * 60_000;      // sala que nadie abrió: a los 30 min
const MAX_CHAT_LINES     = 60;
const MAX_CHAT_LENGTH    = 300;
const MAX_NAME_LENGTH    = 20;
const MSG_WINDOW_MS      = 5_000;
const MAX_MSGS_PER_WINDOW = 30;

const envInt = (name: string, fallback: number) => {
  const n = parseInt(process.env[name] ?? '', 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
};
// Topes de conexiones abiertas: global (memoria del servidor) y por IP
// (que una sola máquina no acapare el servidor abriendo sockets).
const MAX_CLIENTS        = envInt('WS_MAX_CLIENTS', 2000);
const MAX_CLIENTS_PER_IP = envInt('WS_MAX_CLIENTS_PER_IP', 20);

const rooms = new Map<string, Room>();
const allClients = new Set<Client>();
const clientsPerIp = new Map<string, number>();

const ROOM_ID_RE = /^[A-Za-z0-9_-]{6,16}$/;
const TOKEN_RE   = /^[A-Za-z0-9_-]{16,64}$/;
const SQUARE_RE  = /^[a-h][1-8]$/;

// eslint-disable-next-line no-control-regex
const cleanText = (s: string, max: number) => s.replace(/[\x00-\x1F\x7F]/g, ' ').trim().slice(0, max);

function cleanName(input: unknown): string {
  const name = typeof input === 'string' ? cleanText(input, MAX_NAME_LENGTH) : '';
  return name || 'Jugador';
}

const other = (c: Color): Color => (c === 'w' ? 'b' : 'w');

/** Tiempo de gracia para reconectarse (se lee en cada uso: las pruebas lo achican). */
const graceMs = () => envInt('ONLINE_GRACE_MS', 60_000);

function parseTimeControl(input: unknown): TimeControl | null {
  if (!input || typeof input !== 'object') return null;
  const base = Number((input as any).base);
  const inc = Number((input as any).inc);
  if (!Number.isFinite(base) || !Number.isFinite(inc)) return null;
  if (base < 30 || base > 3 * 3600 || inc < 0 || inc > 60) return null;
  return { base: Math.round(base), inc: Math.round(inc) };
}

const freshClock = (tc: TimeControl | null): Clock | null =>
  tc ? { remaining: { w: tc.base * 1000, b: tc.base * 1000 }, turnStart: null, flagTimer: null } : null;

/** ¿Le alcanza el material a `color` para dar mate? (si no, ganarle por tiempo es tablas) */
function canStillWin(game: Chess, color: Color): boolean {
  let minors = 0;
  for (const row of game.board()) for (const c of row) {
    if (!c || c.color !== color) continue;
    if (c.type === 'p' || c.type === 'r' || c.type === 'q') return true;
    if (c.type === 'n' || c.type === 'b') minors++;
  }
  return minors >= 2;
}

// ─── API pública (la usa server.ts) ──────────────────────────────────────────

export class TooManyRoomsError extends Error {}

/** Crea una sala. `color` es el color de quien la crea; `timeControl`, el reloj (opcional). */
export function createRoom(color: unknown, timeControl?: unknown): string {
  sweepRooms();
  if (rooms.size >= MAX_ROOMS) throw new TooManyRoomsError('Hay demasiadas partidas abiertas. Probá en un rato.');

  const hostColor: Color = color === 'w' || color === 'b' ? color : (Math.random() < 0.5 ? 'w' : 'b');
  const tc = parseTimeControl(timeControl);
  let id: string;
  do { id = randomBytes(6).toString('base64url'); } while (rooms.has(id));

  rooms.set(id, {
    id,
    game: new Chess(),
    moves: [],
    lastMove: null,
    hostColor,
    seats: { w: null, b: null },
    result: null,
    drawOffer: null,
    rematch: new Set(),
    chat: [],
    clients: new Set(),
    lastActivity: Date.now(),
    tc,
    clock: freshClock(tc),
    grace: { w: null, b: null },
  });
  return id;
}

/** Números para /health y para las pruebas de carga. */
export function onlineStats() {
  return { rooms: rooms.size, clients: allClients.size };
}

/**
 * Monta el WebSocket en /ws sobre el servidor HTTP de Express.
 * `clientIp` resuelve la IP real del visitante (respetando TRUST_PROXY).
 */
export function attachOnline(
  server: Server,
  isAllowedOrigin: (origin: string | undefined) => boolean,
  clientIp: (req: IncomingMessage) => string = (req) => req.socket.remoteAddress ?? '',
): { close: () => void } {
  const wss = new WebSocketServer({
    server, path: '/ws', maxPayload: 4 * 1024,
    perMessageDeflate: false, // comprimir cada mensaje cuesta CPU y son chicos
  });

  wss.on('connection', (ws: WebSocket, req: IncomingMessage) => {
    if (!isAllowedOrigin(req.headers.origin)) {
      ws.close(1008, 'Origen no permitido');
      return;
    }
    const ip = clientIp(req);
    if (allClients.size >= MAX_CLIENTS || (clientsPerIp.get(ip) ?? 0) >= MAX_CLIENTS_PER_IP) {
      ws.close(1013, 'Servidor ocupado'); // 1013 = "try again later"
      return;
    }
    clientsPerIp.set(ip, (clientsPerIp.get(ip) ?? 0) + 1);
    const client: Client = { ws, ip, room: null, token: null, alive: true, windowStart: Date.now(), count: 0 };
    allClients.add(client);

    ws.on('pong', () => { client.alive = true; });
    ws.on('message', (raw) => {
      const now = Date.now();
      if (now - client.windowStart > MSG_WINDOW_MS) { client.windowStart = now; client.count = 0; }
      if (++client.count > MAX_MSGS_PER_WINDOW) return;

      let msg: any;
      try { msg = JSON.parse(raw.toString()); } catch { return; }
      if (!msg || typeof msg !== 'object' || typeof msg.t !== 'string') return;
      try {
        handleMessage(client, msg);
      } catch (err) {
        console.error('[online] Error procesando mensaje:', err);
      }
    });
    ws.on('error', (err) => console.error('[online] error de socket:', err.message));
    ws.on('close', () => {
      allClients.delete(client);
      const n = (clientsPerIp.get(ip) ?? 1) - 1;
      if (n <= 0) clientsPerIp.delete(ip); else clientsPerIp.set(ip, n);
      const room = client.room;
      if (!room) return;
      room.clients.delete(client);
      checkAbsent(room);
      broadcast(room); // los demás ven que te desconectaste
    });
  });

  // Ping cada 25 s: detecta conexiones muertas y mantiene vivo el túnel/proxy
  const heartbeat = setInterval(() => {
    for (const c of allClients) {
      if (!c.alive) { c.ws.terminate(); continue; }
      c.alive = false;
      try { c.ws.ping(); } catch { /* ya cerrado */ }
    }
  }, 25_000);
  const sweeper = setInterval(sweepRooms, 10 * 60_000);
  heartbeat.unref();
  sweeper.unref();

  return {
    close: () => {
      clearInterval(heartbeat);
      clearInterval(sweeper);
      for (const c of allClients) c.ws.close(1001, 'El servidor se está reiniciando');
      wss.close();
    },
  };
}

// ─── Mensajes ────────────────────────────────────────────────────────────────

function handleMessage(client: Client, msg: any): void {
  if (msg.t === 'join') return join(client, msg);

  const room = client.room;
  if (!room) return sendError(client, 'Todavía no entraste a ninguna partida.');
  const color = seatOf(room, client.token);

  switch (msg.t) {
    case 'move':          return move(client, room, color, msg);
    case 'resign':        return resign(room, color);
    case 'draw-offer':    return offerDraw(room, color);
    case 'draw-accept':   return acceptDraw(room, color);
    case 'draw-decline':  return declineDraw(room, color);
    case 'rematch':       return rematch(room, color);
    case 'chat':          return chat(room, color, msg);
  }
}

function join(client: Client, msg: any): void {
  const roomId = typeof msg.room === 'string' && ROOM_ID_RE.test(msg.room) ? msg.room : null;
  const room = roomId ? rooms.get(roomId) : undefined;
  if (!room) return sendError(client, 'La partida no existe o ya expiró.', 'not-found');
  if (typeof msg.token !== 'string' || !TOKEN_RE.test(msg.token)) return sendError(client, 'Token inválido.');

  // Si este socket ya estaba en otra sala, sale de ella
  if (client.room && client.room !== room) {
    client.room.clients.delete(client);
    broadcast(client.room);
  }

  const token: string = msg.token;
  const name = cleanName(msg.name);
  client.room = room;
  client.token = token;
  room.clients.add(client);

  // ¿Ya tenía lugar? Si no, ocupa el del creador o el que quede libre.
  let color = seatOf(room, token);
  if (!color) {
    if (!room.seats[room.hostColor]) color = room.hostColor;
    else if (!room.seats[other(room.hostColor)]) color = other(room.hostColor);
    if (color) room.seats[color] = { token, name };
  } else {
    room.seats[color]!.name = name; // por si cambió el nombre
  }
  // Volvió a tiempo: se cancela la cuenta regresiva por abandono
  if (color && room.grace[color]) {
    clearTimeout(room.grace[color]!.timer);
    room.grace[color] = null;
  }

  touch(room);
  broadcast(room);
}

// ─── Reloj ───────────────────────────────────────────────────────────────────

/** Tiempo que le queda a `c` ahora mismo (descontando el tramo en curso). */
function timeLeft(room: Room, c: Color, now = Date.now()): number {
  const clock = room.clock!;
  const running = clock.turnStart !== null && room.game.turn() === c && !room.result;
  return clock.remaining[c] - (running ? now - clock.turnStart! : 0);
}

function stopClock(room: Room): void {
  const clock = room.clock;
  if (!clock) return;
  if (clock.turnStart !== null) {
    const c = room.game.turn();
    clock.remaining[c] = Math.max(0, timeLeft(room, c));
    clock.turnStart = null;
  }
  if (clock.flagTimer) { clearTimeout(clock.flagTimer); clock.flagTimer = null; }
}

/** Programa la caída de bandera del bando que mueve. */
function armFlag(room: Room): void {
  const clock = room.clock!;
  if (clock.flagTimer) clearTimeout(clock.flagTimer);
  const c = room.game.turn();
  clock.flagTimer = setTimeout(() => {
    clock.flagTimer = null;
    if (room.result || room.game.turn() !== c) return;
    if (timeLeft(room, c) > 0) { armFlag(room); return; } // por las dudas (timers imprecisos)
    stopClock(room);
    room.clock!.remaining[c] = 0;
    finish(room, { winner: canStillWin(room.game, other(c)) ? other(c) : null, reason: 'timeout' });
  }, Math.max(0, timeLeft(room, c)) + 20);
  clock.flagTimer.unref?.();
}

/** Termina la partida: para relojes y cuentas regresivas, y avisa a todos. */
function finish(room: Room, result: Result): void {
  room.result = result;
  room.drawOffer = null;
  stopClock(room);
  for (const c of ['w', 'b'] as const) {
    if (room.grace[c]) { clearTimeout(room.grace[c]!.timer); room.grace[c] = null; }
  }
  touch(room);
  broadcast(room);
}

// ─── Desconexión a mitad de partida ─────────────────────────────────────────

/** Si un jugador quedó sin conexión en una partida empezada, arranca su tiempo de gracia. */
function checkAbsent(room: Room): void {
  if (room.result || room.moves.length === 0 || !room.seats.w || !room.seats.b) return;
  const connected = new Set([...room.clients].map(c => c.token));
  for (const c of ['w', 'b'] as const) {
    if (connected.has(room.seats[c]!.token) || room.grace[c]) continue;
    const ms = graceMs();
    const timer = setTimeout(() => {
      room.grace[c] = null;
      if (room.result) return;
      const back = [...room.clients].some(cl => cl.token === room.seats[c]?.token);
      if (!back) finish(room, { winner: other(c), reason: 'abandon' });
    }, ms);
    timer.unref?.();
    room.grace[c] = { deadline: Date.now() + ms, timer };
  }
}

function move(client: Client, room: Room, color: Color | null, msg: any): void {
  if (!color) return sendError(client, 'Estás mirando la partida: no podés mover.');
  if (room.result) return sendState(client); // ya terminó
  if (room.game.turn() !== color) return sendState(client); // no es tu turno: resincroniza
  if (typeof msg.from !== 'string' || !SQUARE_RE.test(msg.from) ||
      typeof msg.to !== 'string' || !SQUARE_RE.test(msg.to)) return sendState(client);

  const promotion = typeof msg.promotion === 'string' && /^[qrbn]$/.test(msg.promotion) ? msg.promotion : undefined;
  // Con reloj: si ya no le quedaba tiempo, la jugada llega tarde
  const now = Date.now();
  if (room.clock && room.clock.turnStart !== null && timeLeft(room, color, now) <= 0) {
    stopClock(room);
    room.clock.remaining[color] = 0;
    return finish(room, { winner: canStillWin(room.game, other(color)) ? other(color) : null, reason: 'timeout' });
  }

  let san: string;
  try {
    const mv = room.game.move({ from: msg.from, to: msg.to, promotion });
    san = mv.san;
    room.lastMove = { from: mv.from, to: mv.to };
  } catch {
    return sendState(client); // ilegal: le devolvemos el estado real
  }

  room.moves.push(san);
  room.drawOffer = null; // jugar rechaza una oferta de tablas pendiente

  // Reloj: descuenta lo que pensó quien movió, suma el incremento y arranca el
  // del rival (desde que los dos hicieron su primera jugada)
  const clock = room.clock;
  if (clock) {
    if (clock.turnStart !== null) {
      clock.remaining[color] = clock.remaining[color] - (now - clock.turnStart) + room.tc!.inc * 1000;
    }
    clock.turnStart = room.moves.length >= 2 ? now : null;
  }

  const result = detectResult(room.game);
  if (result) return finish(room, result);
  if (clock && clock.turnStart !== null) armFlag(room);
  touch(room);
  broadcast(room);
}

function detectResult(game: Chess): Result | null {
  if (game.isCheckmate())            return { winner: other(game.turn()), reason: 'checkmate' };
  if (game.isStalemate())            return { winner: null, reason: 'stalemate' };
  if (game.isThreefoldRepetition())  return { winner: null, reason: 'repetition' };
  if (game.isInsufficientMaterial()) return { winner: null, reason: 'insufficient' };
  if (game.isDraw())                 return { winner: null, reason: 'fifty-moves' };
  return null;
}

function resign(room: Room, color: Color | null): void {
  if (!color || room.result) return;
  finish(room, { winner: other(color), reason: 'resign' });
}

function offerDraw(room: Room, color: Color | null): void {
  if (!color || room.result || room.drawOffer) return;
  room.drawOffer = color;
  touch(room);
  broadcast(room);
}

function acceptDraw(room: Room, color: Color | null): void {
  if (!color || room.result || room.drawOffer !== other(color)) return;
  finish(room, { winner: null, reason: 'agreement' });
}

function declineDraw(room: Room, color: Color | null): void {
  if (!color || room.drawOffer !== other(color)) return;
  room.drawOffer = null;
  touch(room);
  broadcast(room);
}

/** Cuando los dos piden revancha, empieza otra partida con los colores cambiados. */
function rematch(room: Room, color: Color | null): void {
  if (!color || !room.result) return;
  room.rematch.add(color);
  if (room.rematch.size === 2 && room.seats.w && room.seats.b) {
    room.seats = { w: room.seats.b, b: room.seats.w };
    room.hostColor = other(room.hostColor);
    room.game = new Chess();
    room.moves = [];
    room.lastMove = null;
    room.result = null;
    room.drawOffer = null;
    room.rematch.clear();
    stopClock(room);
    room.clock = freshClock(room.tc);
  }
  touch(room);
  broadcast(room);
}

function chat(room: Room, color: Color | null, msg: any): void {
  if (typeof msg.text !== 'string') return;
  const text = cleanText(msg.text, MAX_CHAT_LENGTH);
  if (!text) return;
  const name = color ? room.seats[color]!.name : 'Espectador';
  room.chat.push({ color, name, text, at: Date.now() });
  if (room.chat.length > MAX_CHAT_LINES) room.chat.splice(0, room.chat.length - MAX_CHAT_LINES);
  touch(room);
  broadcast(room);
}

// ─── Estado ──────────────────────────────────────────────────────────────────

function seatOf(room: Room, token: string | null): Color | null {
  if (!token) return null;
  if (room.seats.w?.token === token) return 'w';
  if (room.seats.b?.token === token) return 'b';
  return null;
}

function snapshot(room: Room, you: Color | null) {
  const connected = new Set<string>();
  for (const c of room.clients) if (c.token) connected.add(c.token);
  const player = (c: Color) => {
    const seat = room.seats[c];
    return seat ? { name: seat.name, online: connected.has(seat.token) } : null;
  };
  return {
    t: 'state',
    room: room.id,
    fen: room.game.fen(),
    moves: room.moves,
    lastMove: room.lastMove,
    you,
    players: { w: player('w'), b: player('b') },
    result: room.result,
    drawOffer: room.drawOffer,
    rematch: [...room.rematch],
    chat: room.chat,
    // Reloj: lo que le queda a cada uno ahora (el cliente cuenta desde que
    // recibe el mensaje, así no importa si su hora difiere de la del servidor)
    clock: room.clock ? {
      tc: room.tc,
      remaining: { w: Math.max(0, timeLeft(room, 'w')), b: Math.max(0, timeLeft(room, 'b')) },
      active: room.clock.turnStart !== null && !room.result ? room.game.turn() : null,
    } : null,
    // Desconectados a mitad de partida: ms que les quedan para volver
    grace: {
      w: room.grace.w ? Math.max(0, room.grace.w.deadline - Date.now()) : null,
      b: room.grace.b ? Math.max(0, room.grace.b.deadline - Date.now()) : null,
    },
  };
}

function sendState(client: Client): void {
  if (!client.room) return;
  send(client, snapshot(client.room, seatOf(client.room, client.token)));
}

/** Manda el estado a toda la sala. El JSON solo cambia según `you`, así que
 *  se serializa a lo sumo 3 veces (blancas, negras, espectadores). */
function broadcast(room: Room): void {
  const cache = new Map<Color | null, string>();
  for (const c of room.clients) {
    if (c.ws.readyState !== WebSocket.OPEN) continue;
    const you = seatOf(room, c.token);
    let json = cache.get(you);
    if (json === undefined) { json = JSON.stringify(snapshot(room, you)); cache.set(you, json); }
    c.ws.send(json);
  }
}

function sendError(client: Client, message: string, code?: string): void {
  send(client, { t: 'error', message, code });
}

function send(client: Client, data: unknown): void {
  if (client.ws.readyState === WebSocket.OPEN) client.ws.send(JSON.stringify(data));
}

function touch(room: Room): void { room.lastActivity = Date.now(); }

function sweepRooms(): void {
  const now = Date.now();
  for (const [id, room] of rooms) {
    if (room.clients.size > 0) continue;
    const neverUsed = !room.seats.w && !room.seats.b;
    const ttl = neverUsed ? EMPTY_ROOM_TTL_MS : ROOM_TTL_MS;
    if (now - room.lastActivity > ttl) {
      stopClock(room);
      for (const c of ['w', 'b'] as const) if (room.grace[c]) clearTimeout(room.grace[c]!.timer);
      rooms.delete(id);
    }
  }
}
