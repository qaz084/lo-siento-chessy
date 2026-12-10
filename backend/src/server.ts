import 'dotenv/config';
import type { IncomingMessage } from 'node:http';
import express from 'express';
import cors from 'cors';
import { rateLimit } from 'express-rate-limit';
import { StockfishPool, EngineUnavailableError, EngineBusyError, type Suggestion } from './services/StockfishService.js';
import { createRoom, attachOnline, onlineStats, TooManyRoomsError } from './online.js';
import { LruCache, memoizeAsync } from './cache.js';
import {
  clip, parseFen, parseMoves, parsePlayerColor, parseOpening, parseSan, getRivalFen,
  type Color, type PlayedMove, type StudyContext,
} from './validation.js';

const app = express();
app.disable('x-powered-by');

// Cabeceras de seguridad (la API solo devuelve JSON: nada se debería
// interpretar como HTML ni embeberse en otra página).
app.use((_req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'no-referrer',
    'Cross-Origin-Resource-Policy': 'same-site',
    'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
  });
  next();
});

// Detrás de un proxy (Render, etc.) la IP real viene en X-Forwarded-For.
// Sin esto el rate limit vería a todos los usuarios como una sola IP.
// TRUST_PROXY = cantidad de proxies delante del servidor (0 = ninguno), o un
// valor de Express como "loopback" (lo usa npm run share: túnel → Vite → backend).
const trustProxyRaw = process.env.TRUST_PROXY ?? '1';
const trustProxy: number | string = /^\d+$/.test(trustProxyRaw) ? parseInt(trustProxyRaw, 10) : trustProxyRaw;
app.set('trust proxy', trustProxy);

// IP real de una conexión WebSocket (no pasa por Express, así que no hay
// req.ip). Misma regla que TRUST_PROXY: N saltos de proxy, o "loopback".
const isLoopback = (ip: string) => /^(::1|127\.|::ffff:127\.)/.test(ip);
function clientIp(req: IncomingMessage): string {
  const forwarded = String(req.headers['x-forwarded-for'] ?? '')
    .split(',').map(s => s.trim()).filter(Boolean).reverse();
  const chain = [req.socket.remoteAddress ?? '', ...forwarded];
  if (typeof trustProxy === 'number') return chain[Math.min(trustProxy, chain.length - 1)];
  if (trustProxy === 'loopback') {
    let i = 0;
    while (i < chain.length - 1 && isLoopback(chain[i])) i++;
    return chain[i];
  }
  return chain[0];
}
const allowedOrigins = (process.env.ALLOWED_ORIGINS ?? 'http://localhost:5173')
  .split(',')
  .map(o => o.trim());

const isAllowedOrigin = (origin: string | undefined) => !origin || allowedOrigins.includes(origin);

app.use(cors({
  origin: (origin, callback) => {
    if (isAllowedOrigin(origin)) {
      callback(null, true);
    } else {
      callback(new Error('CORS no permitido'));
    }
  }
}));

app.use(express.json({ limit: '64kb' }));

// ─── RATE LIMIT ───────────────────────────────────────────────────────────────
const envInt = (name: string, fallback: number) => {
  const n = parseInt(process.env[name] ?? '', 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
};

// Healthcheck (load balancer, monitoreo, pruebas de carga): sin rate limit
const stockfish = new StockfishPool();
const startedAt = Date.now();
app.get('/health', (_req, res) => {
  const ok = stockfish.available;
  res.status(ok ? 200 : 503).json({
    ok,
    uptimeSec: Math.round((Date.now() - startedAt) / 1000),
    engine: { available: ok, engines: stockfish.size, load: stockfish.load },
    online: onlineStats(),
    memoryMb: Math.round(process.memoryUsage().rss / 1_048_576),
  });
});

// General: protege a Stockfish de floods (todas las rutas)
app.use(rateLimit({
  windowMs: 60_000,
  limit: envInt('RATE_LIMIT_PER_MIN', 120),
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: 'Demasiadas solicitudes. Esperá un momento.' },
}));

// Crear salas: cada una ocupa memoria hasta que vence, así que pocas por IP
const roomsLimiter = rateLimit({
  windowMs: 60_000,
  limit: envInt('ROOMS_RATE_LIMIT_PER_MIN', 10),
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: 'Creaste muchas partidas seguidas. Esperá un minuto.' },
});

// Coach (LLM): cuida la cuota de Groq
const coachLimiter = rateLimit({
  windowMs: 60_000,
  limit: envInt('COACH_RATE_LIMIT_PER_MIN', 20),
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: 'Le hiciste muchas consultas al coach seguidas. Esperá un minuto y probá de nuevo.' },
});

const GROQ_API_KEY = process.env.GROQ_API_KEY || '';
const GROQ_TIMEOUT_MS = envInt('GROQ_TIMEOUT_MS', 20_000);
if (!GROQ_API_KEY) {
  console.warn('⚠️  GROQ_API_KEY no está definida. El coaching no funcionará.');
}

// ─── PERSONALIDADES ────────────────────────────────────────────────────────────
const personalities: Record<string, {
  name: string;
  style: string;
  tone: string;
  focus: string;
  movePreference: string;
}> = {
  magnus: {
    name: "Magnus Carlsen",
    style: "posicional y técnico",
    tone: "seco, directo y confiado — como si la respuesta fuera obvia",
    focus: "control del centro, estructura de peones sólida, actividad de piezas a largo plazo y explotación de pequeñas ventajas posicionales",
    movePreference: "preferís jugadas que mejoran la coordinación de piezas o consolidan ventajas posicionales sutiles sobre ataques directos",
  },
  hikaru: {
    name: "Hikaru Nakamura",
    style: "dinámico, táctico y agresivo",
    tone: "informal, energético y directo — como si estuvieras transmitiendo en vivo",
    focus: "iniciativa, velocidad de desarrollo, presión constante sobre el rival y creación de complicaciones tácticas",
    movePreference: "preferís jugadas que generan presión inmediata, complican la posición o fuerzan errores del rival",
  },
  fischer: {
    name: "Bobby Fischer",
    style: "clásico, agresivo y dominante",
    tone: "intenso, seguro de sí mismo y algo arrogante — como si solo hubiera una jugada correcta",
    focus: "dominio del centro, ataques al rey, desarrollo rápido y destrucción de la estructura del rival",
    movePreference: "preferís jugadas que atacan directamente, generan debilidades en el campo rival o aceleran el desarrollo con presión",
  },
};

// ─── HELPERS ──────────────────────────────────────────────────────────────────

/** Id de coach válido (Object.hasOwn: "constructor" o "__proto__" no cuentan). */
const parseCoachId = (input: unknown): string =>
  typeof input === 'string' && Object.hasOwn(personalities, input) ? input : 'magnus';

/** Errores del motor → respuesta HTTP. 503 = probá de nuevo más tarde. */
function sendEngineError(res: express.Response, label: string, error: unknown, fallback: string) {
  if (error instanceof EngineUnavailableError || error instanceof EngineBusyError) {
    if (error instanceof EngineBusyError) res.set('Retry-After', '5');
    return res.status(503).json({ error: error.message });
  }
  console.error(`[${label}] Error:`, error instanceof Error ? error.message : error);
  return res.status(500).json({ error: fallback });
}

async function callGroq(
  messages: { role: string; content: string }[],
  maxTokens = 450,
): Promise<string> {
  const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${GROQ_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: process.env.GROQ_MODEL || 'openai/gpt-oss-120b',
      max_tokens: maxTokens + 800,
      reasoning_effort: 'low',
      messages,
    }),
    // Sin timeout, una request colgada de Groq deja colgado al endpoint
    signal: AbortSignal.timeout(GROQ_TIMEOUT_MS),
  });

  let data: any = null;
  try {
    data = await response.json();
  } catch {
    // respuesta no-JSON (502 de un proxy, etc.)
  }
  if (!response.ok || data?.error) {
    throw new Error(data?.error?.message || `Groq HTTP ${response.status}`);
  }
  return data?.choices?.[0]?.message?.content?.trim() || '';
}

// Llama a Groq y, si falla, devuelve null en vez de propagar el error:
// las líneas de Stockfish tienen que llegar igual al frontend.
async function tryCallGroq(
  label: string,
  messages: { role: string; content: string }[],
  maxTokens?: number,
): Promise<string | null> {
  if (!GROQ_API_KEY) return null;
  try {
    return await callGroq(messages, maxTokens);
  } catch (e: any) {
    console.error(`[${label}] Groq no disponible:`, e?.message ?? e);
    return null;
  }
}

const COACH_UNAVAILABLE_MSG =
  'El coach no está disponible en este momento. Probá de nuevo en unos segundos.';

// ─── CACHÉS ───────────────────────────────────────────────────────────────────
// Guardamos la PROMESA: dos pedidos simultáneos de la misma posición comparten
// el mismo trabajo (p.ej. /analyze y /explain llegando juntos).
const engineCache = new LruCache<Promise<Suggestion[]>>(envInt('ENGINE_CACHE_SIZE', 5000));

// Un análisis vacío (motor reiniciado) no se guarda
const analyzeCached = (fen: string, depth: number) =>
  memoizeAsync(engineCache, `${depth}|${fen}`, () => stockfish.analyze(fen, depth), r => r.length > 0);

async function analyzePosition(fen: string) {
  const rivalFen = getRivalFen(fen);
  // Las búsquedas que no están en caché tienen que entrar todas juntas
  const missing = [`12|${fen}`, rivalFen && `10|${rivalFen}`]
    .filter((k): k is string => !!k && !engineCache.get(k)).length;
  if (missing > 0) stockfish.reserve(missing);
  // Con el pool de motores las dos búsquedas corren en paralelo
  const [suggestions, threatSuggestions] = await Promise.all([
    analyzeCached(fen, 12),
    rivalFen ? analyzeCached(rivalFen, 10) : Promise.resolve([] as Suggestion[]),
  ]);
  return { suggestions, threatSuggestions };
}

// Textos del coach por posición + coach. Solo se guardan respuestas exitosas.
const coachCache = new LruCache<Promise<string | null>>(envInt('COACH_CACHE_SIZE', 2000));
const coachCached = (key: string, produce: () => Promise<string | null>) =>
  memoizeAsync(coachCache, key, produce, r => !!r);

const colorName = (c: Color) => (c === 'w' ? 'Blancas' : 'Negras');

// Contexto de la partida para el prompt: jugadas, turno, quién hizo la última
// jugada y con qué color juega el usuario (sin esto el modelo adivina y se
// confunde, p.ej. le atribuye al jugador la jugada de la computadora).
// `moves` = null si el historial no vino o no es válido.
function buildGameContext(
  fen: string, moves: PlayedMove[] | null, playerColor: Color | null, study: StudyContext | null = null,
): string {
  let line = '';
  (moves ?? []).forEach((m, i) => {
    if (m.color === 'w') line += `${Math.floor(i / 2) + 1}.`;
    line += m.san + ' ';
  });

  const turn: Color = fen.split(' ')[1] === 'b' ? 'b' : 'w';
  const last = moves?.[moves.length - 1];
  const who = (c: Color) =>
    playerColor ? (c === playerColor ? 'el jugador' : 'la computadora (rival)') : colorName(c);

  const role = study
    ? `- El jugador está ESTUDIANDO una apertura desde el lado de ${colorName(study.side).toUpperCase()} (no es una partida en juego). "Mis jugadas" = jugadas de ${colorName(study.side)}; las del otro bando son "el rival".`
    : playerColor
    ? `- El jugador (la persona con la que hablás) juega con ${colorName(playerColor).toUpperCase()}. Su rival es la computadora, que juega con ${colorName(playerColor === 'w' ? 'b' : 'w').toUpperCase()}. "Tus jugadas"/"mis jugadas" = jugadas de ${colorName(playerColor)}.`
    : '- El jugador está analizando la partida y mueve ambos bandos. No le atribuyas un color: hablá de "Blancas" y "Negras".';

  const history = moves === null
    ? '(historial no disponible)'
    : line.trim() || '(ninguna jugada aún — posición inicial)';

  return `CONTEXTO DE LA PARTIDA:
${role}
- Jugadas hasta ahora: ${history}
- Última jugada: ${last ? `${last.san}, jugada por ${who(last.color)}${playerColor ? ` (${colorName(last.color)})` : ''}` : moves === null ? 'desconocida' : 'ninguna'}
- Le toca mover a: ${colorName(turn)}${playerColor ? (turn === playerColor ? ' (el jugador)' : ' (la computadora)') : ''}
- Posición actual (FEN): ${fen}`;
}

// System prompt base — mismo para /analyze y /chat (coherencia garantizada)
function buildCoachSystem(
  coachId: string,
  fen: string,
  moves: PlayedMove[] | null,
  playerColor: Color | null,
  study: StudyContext | null = null,
): string {
  const coach = personalities[coachId] ?? personalities.magnus;
  return `Sos el coach de ajedrez ${coach.name}. Tu estilo de juego es ${coach.style}.
Tu tono es ${coach.tone}.
Tu enfoque al analizar: ${coach.focus}.
Cuando sugerís jugadas, ${coach.movePreference}.

${buildGameContext(fen, moves, playerColor, study)}

REGLAS ESTRICTAS — NUNCA las rompas:
1. JAMÁS sugerís jugadas de piezas que no están en la casilla de origen según el FEN actual. Siempre verificá el FEN antes de mencionar una casilla.
2. Sos el MISMO coach en el análisis del tablero y en el chat. Tus sugerencias son 100% coherentes.
3. Respondé SIEMPRE en español.
4. No uses números de evaluación numérica (centipawns, +0.3, etc.).
5. Nombrá piezas y casillas concretas cuando describas jugadas.
6. Respetá el CONTEXTO DE LA PARTIDA: nunca le atribuyas al jugador una jugada que hizo su rival, ni confundas a quién le toca mover.
7. Escribí texto plano: sin markdown (nada de **, #, listas con guiones).`;
}

// ─── ENDPOINT 1: Análisis de Stockfish (rápido, sin LLM) ─────────────────────
app.post('/analyze', async (req, res) => {
  const fen = parseFen(req.body?.fen);
  if (!fen) return res.status(400).json({ error: 'FEN inválido' });

  try {
    res.json(await analyzePosition(fen));
  } catch (error) {
    sendEngineError(res, '/analyze', error, 'No se pudo analizar la posición');
  }
});

// ─── ENDPOINT 2: Explicación del coach (LLM) ──────────────────────────────────
app.post('/explain', coachLimiter, async (req, res) => {
  const fen = parseFen(req.body?.fen);
  if (!fen) return res.status(400).json({ error: 'FEN inválido' });

  const coachId    = parseCoachId(req.body?.coachId);
  const playerColor = parsePlayerColor(req.body?.playerColor);
  const moves      = parseMoves(req.body?.moves, fen);
  const coach      = personalities[coachId];

  try {
    const explanation = await coachCached(`explain|${coachId}|${playerColor ?? 'libre'}|${fen}`, async () => {
      // Sale de la caché si /analyze ya lo calculó (o lo está calculando)
      const { suggestions, threatSuggestions } = await analyzePosition(fen);
      const bestMove   = suggestions[0]?.san ?? 'sin datos';
      const bestMoves  = suggestions.map(s => s.san).join(', ');
      const bestThreat = threatSuggestions[0]?.san ?? null;

      return tryCallGroq('/explain', [
        {
          role: 'system',
          content: buildCoachSystem(coachId, fen, moves, playerColor),
        },
        {
          role: 'user',
          content: `Le toca mover a ${colorName(fen.split(' ')[1] === 'b' ? 'b' : 'w')}. Stockfish sugiere para ese bando (en orden de calidad técnica): ${bestMoves}.
${bestThreat ? `La mejor respuesta disponible para el rival sería: ${bestThreat}.` : ''}

Como ${coach.name}, con tu estilo ${coach.style}, respondé con EXACTAMENTE 3 frases:
1. La idea principal detrás de ${bestMove} desde TU filosofía — qué ventaja genera o qué plan activa.
2. ${bestThreat ? `Qué está planeando el rival con ${bestThreat} y por qué es relevante o peligroso.` : 'Cuál es el aspecto más crítico de esta posición ahora mismo.'}
3. Tu consejo característico: qué harías vos en esta posición y por qué.`,
        },
      ]);
    });

    res.json({ explanation: explanation ?? '', coachAvailable: explanation !== null });
  } catch (error: any) {
    console.error('[/explain] Error:', error.message);
    res.json({ explanation: '', coachAvailable: false });
  }
});

// ─── ENDPOINT 3: Comentario del movimiento de la PC (LLM) ─────────────────────
app.post('/move-comment', coachLimiter, async (req, res) => {
  const fenAfter = parseFen(req.body?.fenAfter);
  const moveSAN  = parseSan(req.body?.moveSAN);
  if (!fenAfter || !moveSAN) {
    return res.status(400).json({ error: 'Parámetros inválidos' });
  }

  const coachId    = parseCoachId(req.body?.coachId);
  const moves      = parseMoves(req.body?.moves, fenAfter);
  const coach      = personalities[coachId];
  // Movió la PC → ahora le toca al jugador: su color es el del turno
  const playerColor: Color = fenAfter.split(' ')[1] === 'b' ? 'b' : 'w';

  try {
    const comment = await coachCached(`move|${coachId}|${moveSAN}|${fenAfter}`, async () => {
      // Mejor respuesta para el jugador tras el movimiento de la PC
      const { suggestions } = await analyzePosition(fenAfter);
      const bestReply = suggestions[0]?.san ?? null;

      return tryCallGroq('/move-comment', [
        {
          role: 'system',
          content: buildCoachSystem(coachId, fenAfter, moves, playerColor),
        },
        {
          role: 'user',
          content: `La computadora (tu rival) acaba de jugar ${moveSAN}.

Como ${coach.name}, respondé con EXACTAMENTE 2 frases:
1. Cuál es la idea o amenaza detrás de ${moveSAN}: qué está planeando el rival, qué debilidad explota o qué plan activa.
2. Qué deberías hacer ahora${bestReply ? ` — la mejor respuesta parece ser ${bestReply}` : ''} y por qué, con tu estilo característico.`,
        },
      ]);
    });

    res.json({ comment: comment ?? '', coachAvailable: comment !== null });
  } catch (error: any) {
    console.error('[/move-comment] Error:', error.message);
    res.json({ comment: '', coachAvailable: false });
  }
});

// ─── ENDPOINT 4: Chat interactivo ─────────────────────────────────────────────
app.post('/chat', coachLimiter, async (req, res) => {
  const fen      = parseFen(req.body?.fen);
  const question = clip(req.body?.question, 500).trim();
  if (!fen || !question) return res.status(400).json({ error: 'Parámetros inválidos' });

  const coachId         = parseCoachId(req.body?.coachId);
  const playerColor     = parsePlayerColor(req.body?.playerColor);
  const moves           = parseMoves(req.body?.moves, fen);
  const lastExplanation = clip(req.body?.lastExplanation, 2000);
  const coach           = personalities[coachId];
  const study           = parseOpening(req.body?.opening);

  const sanList = (v: unknown) =>
    (Array.isArray(v) ? v : [])
      .slice(0, 3)
      .map((s: any) => clip(s?.san, 10))
      .filter(Boolean);

  const lastSuggestions       = sanList(req.body?.lastSuggestions);
  const lastThreatSuggestions = sanList(req.body?.lastThreatSuggestions);

  // Últimos mensajes del chat (sin la pregunta actual), acotados
  const rawHistory: any[] = Array.isArray(req.body?.history) ? req.body.history : [];
  const chatHistory = rawHistory
    .slice(0, -1)
    .slice(-20)
    .filter(msg => typeof msg?.text === 'string' && msg.text.trim())
    .map(msg => ({
      role: msg.role === 'user' ? 'user' : 'assistant',
      content: clip(msg.text, 2000),
    }));

  const suggestionsText = lastSuggestions.length > 0
    ? lastSuggestions.map((san, i) => `${i + 1}. ${san}`).join(', ')
    : 'no disponibles';

  const threatsText = lastThreatSuggestions.length > 0
    ? lastThreatSuggestions.map((san, i) => `${i + 1}. ${san}`).join(', ')
    : null;

  // Sección "Aperturas": el jugador sigue una línea con explicaciones escritas
  // y pregunta el porqué de las jugadas.
  const studyPrompt = study && `\n\nESTUDIO DE APERTURA: ${study.name} (el jugador la estudia con ${colorName(study.side)}).
Línea principal de referencia: ${study.line}
La posición actual es la de "Jugadas hasta ahora" dentro de esa línea.

EXPLICACIÓN QUE EL JUGADOR ESTÁ LEYENDO SOBRE LA ÚLTIMA JUGADA:
"${lastExplanation || '(posición inicial)'}"

Respondé como un profesor de aperturas, con tu estilo:
- Explicá el PORQUÉ con principios concretos: desarrollo, control del centro, seguridad del rey, estructura de peones, planes típicos y casillas clave.
- Si pregunta por alternativas ("¿y si juego X?"), decí si son jugables y qué cambia, y mencioná errores o trampas típicas de la apertura cuando vengan al caso.
- Sé coherente con la explicación de arriba: ampliala, no la contradigas.
- Máximo 5 frases.`;

  // El system prompt incluye exactamente lo que el coach dijo en el panel —
  // así el chat sabe lo que "ya dijo" y no contradice ni repite sin contexto
  const systemPrompt = study
    ? buildCoachSystem(coachId, fen, moves, null, study) + studyPrompt
    : buildCoachSystem(coachId, fen, moves, playerColor) +
    `\n\nLO QUE VOS (${coach.name}) ACABÁS DE DECIRLE AL JUGADOR EN EL PANEL DE ANÁLISIS:
"${lastExplanation || '(aún no analizaste esta posición)'}"

Jugadas que recomendaste: ${suggestionsText}
${threatsText ? `Amenazas del rival que identificaste: ${threatsText}` : ''}

El jugador te hace una pregunta. Respondé siendo COHERENTE con lo que dijiste arriba.
Si pregunta sobre alguna jugada que sugeriste, explicala en detalle.
Si pregunta por qué sugeriste algo, justificalo desde tu filosofía de juego.
Máximo 4 frases. No repitas lo que ya dijiste textualmente — profundizá o ampliá.`;

  const messages = [
    { role: 'system', content: systemPrompt },
    ...chatHistory,
    { role: 'user', content: question },
  ];

  const answer = await tryCallGroq('/chat', messages, 350);
  if (answer === null) {
    return res.status(503).json({ error: COACH_UNAVAILABLE_MSG });
  }
  res.json({ answer: answer || 'No pude entender la pregunta.' });
});

// ─── ENDPOINT 5: Movimiento de la computadora ─────────────────────────────────
app.post('/move', async (req, res) => {
  const fen = parseFen(req.body?.fen);
  if (!fen) return res.status(400).json({ error: 'FEN inválido' });

  const lvl = Math.max(1, Math.min(8, parseInt(String(req.body?.level), 10) || 4));

  try {
    // Sin caché: con Skill Level el motor elige con algo de azar, así la PC
    // no juega siempre igual en la misma posición.
    stockfish.reserve(1);
    const move = await stockfish.getMove(fen, lvl);
    if (!move) return res.status(400).json({ error: 'No hay movimiento disponible' });
    res.json({ move });
  } catch (error) {
    sendEngineError(res, '/move', error, 'No se pudo calcular el movimiento');
  }
});

// ─── PARTIDAS ONLINE ──────────────────────────────────────────────────────────
// Crea una sala; el resto (unirse, mover, chat) va por WebSocket en /ws.
app.post('/rooms', roomsLimiter, (req, res) => {
  try {
    res.json({ id: createRoom(req.body?.color) });
  } catch (error: any) {
    if (error instanceof TooManyRoomsError) return res.status(503).json({ error: error.message });
    console.error('[/rooms] Error:', error.message);
    res.status(500).json({ error: 'No se pudo crear la partida' });
  }
});

// ─── ERRORES ──────────────────────────────────────────────────────────────────
// Siempre JSON y sin stack traces: un JSON mal formado es 400, CORS es 403.
app.use((_req, res) => { res.status(404).json({ error: 'No encontrado' }); });
// eslint-disable-next-line @typescript-eslint/no-unused-vars
app.use((err: any, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  if (err?.type === 'entity.parse.failed') return res.status(400).json({ error: 'JSON inválido' });
  if (err?.type === 'entity.too.large') return res.status(413).json({ error: 'Pedido demasiado grande' });
  if (err?.message === 'CORS no permitido') return res.status(403).json({ error: 'Origen no permitido' });
  console.error('[error]', err?.message ?? err);
  res.status(500).json({ error: 'Error interno' });
});

// ─── SERVIDOR ─────────────────────────────────────────────────────────────────
const PORT = envInt('PORT', 3000);
const server = app.listen(PORT, () => console.log(`🚀 Backend corriendo en puerto ${PORT}`));
// Conexiones keep-alive detrás de un proxy/load balancer: que el servidor no
// las corte antes que el proxy (evita 502 intermitentes bajo carga).
server.keepAliveTimeout = 65_000;
server.headersTimeout = 66_000;
server.requestTimeout = 60_000;
const online = attachOnline(server, isAllowedOrigin, clientIp);

// Apagado ordenado: deja de aceptar conexiones, cierra los sockets y los motores
let shuttingDown = false;
function shutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`\n[${signal}] apagando…`);
  online.close();
  stockfish.shutdown();
  server.close(() => process.exit(0));
  server.closeIdleConnections();
  setTimeout(() => process.exit(0), 5_000).unref();
}
process.on('SIGINT',  () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
