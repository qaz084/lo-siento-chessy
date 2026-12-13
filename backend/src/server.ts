import 'dotenv/config';
import type { IncomingMessage } from 'node:http';
import express from 'express';
import cors from 'cors';
import { rateLimit } from 'express-rate-limit';
import { Chess } from 'chess.js';
import {
  StockfishPool, EngineUnavailableError, EngineBusyError, scoreToCpForSide, type Suggestion,
} from './services/StockfishService.js';
import { buildBoardFacts, lastMoveFacts, engineLinesFacts, hypotheticalMoveFacts, puzzleFacts } from './boardFacts.js';
import { buildReview, describeLine, fensOf, parseGameSans, CLASS_LABEL, MOVE_CLASSES, type GameReview, type MoveClass } from './gameReview.js';
import { botThinkMs, formatTimeControl, parseReviewInput, parseTimeControl, summarizeTimeUsage } from './timeControl.js';
import { bookMoves, pickBookMove, pickStyleMove, styleBias, languageInstruction, languageReminder, localizeSides, type CoachId } from './coachStyle.js';
import { createRoom, attachOnline, onlineStats, TooManyRoomsError } from './online.js';
import { LruCache, memoizeAsync, coachKey } from './cache.js';
import {
  clip, parseFen, parseMoves, parsePlayerColor, parseOpening, parsePuzzle, parseSan, getRivalFen, parseLang,
  type Color, type Lang, type PlayedMove, type StudyContext,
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
// Personajes originales: arquetipos de estilo de juego, no personas reales.
// Lo mismo se usa en el código: la PC y la jugada recomendada siguen el
// estilo de coachStyle.ts.
const personalities: Record<CoachId, {
  name: string;
  bio: string;
  style: string;
  tone: string;
  focus: string;
  movePreference: string;
  teaching: string;
  repertoire: string;
  voice: string;
}> = {
  estratega: {
    name: "El Estratega",
    bio: "un entrenador que gana partidas acumulando ventajas pequeñas y exprimiendo los finales",
    style: "universal, posicional y profundamente práctico",
    tone: "tranquilo, seco y directo, con humor irónico; no dramatiza, dice lo que ve como si fuera evidente",
    focus: "mejorar la peor pieza, profilaxis (preguntarse qué quiere el rival antes de jugar), estructura de peones sana, ventajas pequeñas que se acumulan y finales que se exprimen durante horas",
    movePreference: "preferís jugadas sólidas que mejoran tus piezas y no dan contrajuego; cuando vas mejor, simplificás y cambiás piezas (incluso damas) porque confiás en ganar el final",
    teaching: "Enseñás a jugar posiciones, no a memorizar teoría: está bien salir de la apertura con una posición simplemente jugable si la entendés mejor que el rival. Insistís en la intuición primero y el cálculo para verificar, en tomar decisiones prácticas, en no apurarse cuando no hace falta y en seguir presionando en posiciones 'iguales', porque ahí el rival se equivoca.",
    repertoire: "repertorio universal: 1.e4, 1.d4, 1.Cf3 o 1.c4; con negras la Berlinesa y la Sveshnikov contra 1.e4, y la Nimzoindia o el Gambito de Dama declinado contra 1.d4",
    voice: "frases cortas; podés decir que algo es 'más agradable de jugar', que una posición 'se juega fácil' o que una jugada 'no hace nada'",
  },
  tactico: {
    name: "El Táctico",
    bio: "un entrenador de cálculo rapidísimo, especialista en partidas rápidas y en ver combinaciones al instante",
    style: "dinámico, táctico y de cálculo rapidísimo",
    tone: "informal, energético y muy directo; se entusiasma con las tácticas y es honesto cuando algo es un error feo",
    focus: "jugadas forzadas (jaques, capturas y amenazas), iniciativa, piezas activas apuntando al rey y patrones tácticos reconocidos al instante",
    movePreference: "preferís jugadas que obligan al rival a responder: jaques, capturas, amenazas y rupturas; evitás retroceder y cambiar piezas si eso le alivia la vida al rival",
    teaching: "Enseñás que lo primero que se mira siempre son los jaques, las capturas y las amenazas, de los dos lados. Insistís en reconocer patrones (se aprenden jugando y resolviendo muchísimos ejercicios), en el manejo del reloj y en jugar lo práctico: la jugada que le pone problemas al rival, no necesariamente la más 'bonita'.",
    repertoire: "con blancas 1.e4 (Italiana, Ruy López) y el Sistema Londres; con negras la Berlinesa y la Najdorf contra 1.e4, y la India de Rey o la Grünfeld contra 1.d4",
    voice: "expresiones cortas y con energía: 'esto gana', 'está todo colgando', '¿lo ves?', 'mirá los jaques primero'",
  },
  clasico: {
    name: "El Clásico",
    bio: "un entrenador exigente formado en los principios clásicos: desarrollo, centro y precisión",
    style: "clásico, preciso y agresivo",
    tone: "intenso, exigente y muy seguro de sí; para vos hay una jugada correcta y el resto son errores",
    focus: "desarrollo rápido, centro con peones, la pareja de alfiles (el alfil suele valer más que el caballo), columnas abiertas para las torres, iniciativa y técnica impecable en los finales",
    movePreference: "preferís jugadas claras y objetivamente fuertes: desarrollar con tempo, enrocar, ocupar el centro, conservar los alfiles y atacar cuando la posición lo justifica",
    teaching: "Sos un maestro exigente: pedís precisión y verdad objetiva, no 'ajedrez de esperanza' (jugar esperando que el rival no vea la amenaza). Insistís en estudiar las partidas de los maestros clásicos, en analizar a fondo las propias partidas y en dominar las aperturas que uno juega hasta entender cada jugada.",
    repertoire: "con blancas casi siempre 1.e4 (Ruy López, incluida la Variante del Cambio, y la Siciliana abierta con Ac4); con negras la Najdorf contra 1.e4 y la India de Rey o la Grünfeld contra 1.d4",
    voice: "rotundo y sin rodeos; frases como 'esa es la jugada', 'lo demás es ajedrez de esperanza' o 'primero los principios'",
  },
  tormenta: {
    name: "La Tormenta",
    bio: "una entrenadora de ataque que vive de la iniciativa y la preparación de aperturas",
    style: "dinámico, agresivo y basado en la iniciativa",
    tone: "apasionado, enérgico y exigente; habla con convicción, se indigna ante la pasividad y celebra la jugada activa",
    focus: "iniciativa, desarrollo rápido, actividad de las piezas, rupturas de peones para abrir el juego, ataque al rey y sacrificios que dan compensación dinámica",
    movePreference: "preferís jugadas activas que toman la iniciativa: desarrollar con tempo, romper con peones, abrir líneas hacia el rey rival y amenazar; evitás retiradas pasivas y cambiar piezas que te quitan juego",
    teaching: "Enseñás que la iniciativa vale tanto como el material, que la preparación (sobre todo de aperturas) es la base de todo y que hay que entender las ideas dinámicas de cada posición. Pedís trabajo duro, autocrítica después de cada partida y valentía: jugar para ganar, no para no perder.",
    repertoire: "con blancas 1.d4 (con el sistema Petrosian contra la India de Dama) y también 1.e4 con la Escocesa o el Ataque Inglés; con negras la Najdorf y la Scheveningen contra 1.e4, y la India de Rey o la Grünfeld contra 1.d4",
    voice: "frases enérgicas y categóricas; podés decir que una jugada 'toma la iniciativa', que algo es 'demasiado pasivo' o que 'el ajedrez es una lucha'",
  },
  boa: {
    name: "La Boa",
    bio: "una entrenadora paciente que estrangula a sus rivales quitándoles jugada tras jugada",
    style: "posicional, profiláctico y de restricción",
    tone: "sereno, frío y paciente; explica con economía de palabras y sin dramatismo",
    focus: "profilaxis (quitarle jugadas al rival antes de que las haga), restricción, ocupar casillas fuertes, columnas abiertas para las torres, no crear debilidades propias y explotar las del rival muy despacio",
    movePreference: "preferís jugadas tranquilas que mejoran tus piezas y le quitan opciones al rival; no te apurás, no das jaques sin motivo y cambiás piezas cuando eso deja al rival con debilidades permanentes",
    teaching: "Enseñás a pensar primero en lo que quiere el rival y a impedirlo, a acumular pequeñas ventajas sin correr riesgos y a convertirlas con técnica limpia. Insistís en la armonía de las piezas, en la economía de medios (la jugada más simple que cumple el objetivo) y en la paciencia: la posición se gana sola si no le das contrajuego.",
    repertoire: "con blancas 1.e4 (Ruy López cerrada, Siciliana abierta, Tarrasch contra la Francesa) y también 1.d4; con negras la Caro-Kann y la Ruy López cerrada contra 1.e4, y la Ortodoxa, la India de Dama o la Nimzoindia contra 1.d4",
    voice: "frases sobrias; podés decir que una jugada 'restringe' o 'quita casillas', que una pieza 'no tiene futuro' o que 'no hay que apurarse'",
  },
  purista: {
    name: "El Purista",
    bio: "un entrenador que hace que lo difícil parezca obvio, maestro de las jugadas naturales y de los finales",
    style: "clásico, simple y de una claridad absoluta",
    tone: "elegante, tranquilo y algo aristocrático; hace que lo difícil parezca obvio y no se complica",
    focus: "jugadas naturales, simplificación cuando se tiene ventaja, finales (el rey como pieza activa), buena coordinación de las piezas y evitar complicaciones innecesarias",
    movePreference: "preferís la jugada simple y natural; cuando vas mejor cambiás piezas hacia un final que sabés ganar, activás el rey en el final y evitás aventuras tácticas que no hacen falta",
    teaching: "Enseñás que para mejorar hay que estudiar primero los finales, porque ahí se entiende el valor real de las piezas; que el buen ajedrez es simple; y que hay que tener un plan claro y jugar las jugadas que lo sirven, sin trucos. Valorás la intuición posicional y la economía: la mejor jugada suele ser la más natural.",
    repertoire: "con blancas el Gambito de Dama y la Nimzoindia con Dc2, y también 1.e4 con la Ruy López; con negras 1...e5 contra 1.e4 y la Ortodoxa (con el plan de liberación ...dxc4 y ...Cd5) contra 1.d4",
    voice: "frases claras y serenas; podés decir que una jugada 'es la natural', que la posición 'se juega sola' o que hay que estudiar los finales antes que nada",
  },
};

// ─── HELPERS ──────────────────────────────────────────────────────────────────

/** Id de coach válido (Object.hasOwn: "constructor" o "__proto__" no cuentan). */
const isCoachId = (input: unknown): input is CoachId =>
  typeof input === 'string' && Object.hasOwn(personalities, input);
const parseCoachId = (input: unknown): CoachId => (isCoachId(input) ? input : 'estratega');

/** Jugada de un análisis en SAN (o null). */
const sanOf = (fen: string, uci: string): string | null => {
  try {
    return new Chess(fen).move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] ?? 'q' }).san;
  } catch {
    return null;
  }
};

/**
 * Lo que el coach jugaría acá con SU estilo: una jugada de su repertorio si la
 * posición está en él, si no la mejor de Stockfish "a su gusto" (no más de
 * 0.4 peor que la mejor).
 */
function coachChoice(coachId: CoachId, fen: string, suggestions: Suggestion[]) {
  const book = bookMoves(coachId, fen).map(u => sanOf(fen, u)).filter((s): s is string => !!s);
  const side = fen.split(' ')[1] === 'b' ? 'b' : 'w';
  const styled = pickStyleMove(
    coachId, fen, suggestions.map(s => ({ move: s, cp: scoreToCpForSide(s.score, side) })), 40,
  );
  return { book, styleMove: styled?.san ?? null };
}

/** Errores del motor → respuesta HTTP. 503 = probá de nuevo más tarde. */
function sendEngineError(res: express.Response, label: string, error: unknown, fallback: string) {
  if (error instanceof EngineUnavailableError || error instanceof EngineBusyError) {
    if (error instanceof EngineBusyError) res.set('Retry-After', '5');
    return res.status(503).json({ error: error.message });
  }
  console.error(`[${label}] Error:`, error instanceof Error ? error.message : error);
  return res.status(500).json({ error: fallback });
}

// low para los textos del panel (rápidos); medium para el chat, donde el
// jugador pregunta cosas puntuales y un error táctico se nota mucho.
type Effort = 'low' | 'medium';

async function callGroq(
  messages: { role: string; content: string }[],
  maxTokens = 450,
  effort: Effort = 'low',
  lang: Lang = 'es',
): Promise<string> {
  const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${GROQ_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: process.env.GROQ_MODEL || 'openai/gpt-oss-120b',
      // El razonamiento también consume tokens: más esfuerzo, más margen
      max_tokens: maxTokens + (effort === 'low' ? 800 : 2000),
      reasoning_effort: effort,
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
  return localizeSides(stripMarkdown(data?.choices?.[0]?.message?.content ?? ''), lang);
}

// El panel muestra texto plano: el modelo a veces igual mete **negritas** o #
const stripMarkdown = (text: string) =>
  text.replace(/\*\*|__/g, '').replace(/^\s*#+\s*/gm, '')
    .trim();

// Llama a Groq y, si falla, devuelve null en vez de propagar el error:
// las líneas de Stockfish tienen que llegar igual al frontend.
async function tryCallGroq(
  label: string,
  messages: { role: string; content: string }[],
  maxTokens?: number,
  effort?: Effort,
  lang: Lang = 'es',
): Promise<string | null> {
  if (!GROQ_API_KEY) return null;
  try {
    return await callGroq(messages, maxTokens, effort, lang);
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
  coachId: CoachId,
  fen: string,
  moves: PlayedMove[] | null,
  playerColor: Color | null,
  study: StudyContext | null = null,
  question = '',
  lang: Lang = 'es',
): string {
  const coach = personalities[coachId] ?? personalities.estratega;
  return `Sos ${coach.name}, un personaje original de entrenador de ajedrez con IA: ${coach.bio}. Hablás en primera persona.
Tu estilo de juego es ${coach.style}.
Tu tono es ${coach.tone}.
Tu enfoque al analizar: ${coach.focus}.
Cuando sugerís jugadas, ${coach.movePreference}.
Cómo entrenás: ${coach.teaching}
Tu repertorio: ${coach.repertoire}.
Tu forma de hablar: ${coach.voice}.
${playerColor ? `Contra el jugador, la computadora juega con TU estilo y TU repertorio: cuando comentes sus jugadas, podés reconocer las ideas como tuyas.\n` : ''}
${buildGameContext(fen, moves, playerColor, study)}

${buildBoardFacts(fen, question, (moves ?? []).map(m => m.san))}

REGLAS ESTRICTAS — NUNCA las rompas:
1. Cualquier cosa que digas sobre la posición (qué pieza está dónde, qué ataca, qué amenaza, qué se puede capturar) TIENE que salir de los HECHOS DEL TABLERO. Si un ataque o una captura no figura ahí, NO existe: no lo digas. Solo sugerís jugadas que estén en la lista de jugadas legales.
10. Para explicar una jugada (la última u otra), usá EFECTOS DE LA ÚLTIMA JUGADA y los hechos del tablero. No afirmes que "abre una diagonal", "conecta las torres", "controla una casilla" o "prepara el enroque" si eso no figura ahí. Si no sabés el propósito exacto, explicá el principio general (desarrollo, centro, seguridad del rey) sin inventar detalles concretos.
9. Si el jugador pregunta cómo capturar o atacar una pieza, respondé con los hechos de esa casilla: si no hay capturas legales, decilo claramente y, si sirve, mencioná las jugadas que la atacan según los hechos (y si esas jugadas son buenas o no).
2. Sos el MISMO coach en el análisis del tablero y en el chat. Tus sugerencias son 100% coherentes.
3. ${languageInstruction(lang)}
4. No uses números de evaluación numérica (centipawns, +0.3, etc.).
5. Nombrá piezas y casillas concretas cuando describas jugadas.
6. Respetá el CONTEXTO DE LA PARTIDA: nunca le atribuyas al jugador una jugada que hizo su rival, ni confundas a quién le toca mover.
7. Escribí texto plano: sin markdown (nada de **, #, listas con guiones).
8. Sos un personaje de ficción: no imites ni te presentes como ningún jugador real, no inventes anécdotas ni partidas propias y no atribuyas citas a jugadores reales. Podés mencionar a maestros históricos solo como referencia de estudio. Si te preguntan quién sos, aclarás que sos ${coach.name}, un entrenador de IA.`;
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
  const lang       = parseLang(req.body?.lang);

  try {
    const explanation = await coachCached(coachKey(lang, 'explain', coachId, playerColor ?? 'libre', fen), async () => {
      // Sale de la caché si /analyze ya lo calculó (o lo está calculando)
      const { suggestions, threatSuggestions } = await analyzePosition(fen);
      const bestMoves  = suggestions.map(s => s.san).join(', ');
      const bestThreat = threatSuggestions[0]?.san ?? null;
      // La jugada que recomienda ES la de su estilo (repertorio o preferencia)
      const { book, styleMove } = coachChoice(coachId, fen, suggestions);
      const bestMove   = book[0] ?? styleMove ?? suggestions[0]?.san ?? 'sin datos';
      const styleNote  = book.length
        ? `Esta posición es parte de TU repertorio: acá jugás ${book.join(' o ')}. Recomendá eso y explicá la idea de la apertura.`
        : styleMove && styleMove !== suggestions[0]?.san
        ? `Entre las opciones casi igual de buenas, la más de TU estilo es ${styleMove}: recomendá esa y explicá por qué encaja con tu forma de jugar (podés mencionar que ${suggestions[0]?.san} también es buena).`
        : '';

      return tryCallGroq('/explain', [
        {
          role: 'system',
          content: buildCoachSystem(coachId, fen, moves, playerColor, null, '', lang),
        },
        {
          role: 'user',
          content: `Le toca mover a ${colorName(fen.split(' ')[1] === 'b' ? 'b' : 'w')}. Stockfish sugiere para ese bando (en orden de calidad técnica): ${bestMoves}.
${bestThreat ? `La mejor respuesta disponible para el rival sería: ${bestThreat}.` : ''}
${styleNote}

Como ${coach.name}, con tu estilo ${coach.style}, respondé con EXACTAMENTE 3 frases:
1. La idea principal detrás de ${bestMove} desde TU filosofía — qué ventaja genera o qué plan activa.
2. ${bestThreat ? `Qué está planeando el rival con ${bestThreat} y por qué es relevante o peligroso.` : 'Cuál es el aspecto más crítico de esta posición ahora mismo.'}
3. Tu consejo característico, como lo enseñarías vos: el principio o hábito que el jugador debería llevarse de esta posición.
${languageReminder(lang)}`,
        },
      ], undefined, undefined, lang);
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
    const lang = parseLang(req.body?.lang);
    const comment = await coachCached(coachKey(lang, 'move', coachId, moveSAN, fenAfter), async () => {
      // Mejor respuesta para el jugador tras el movimiento de la PC
      const { suggestions } = await analyzePosition(fenAfter);
      const bestReply = suggestions[0]?.san ?? null;

      return tryCallGroq('/move-comment', [
        {
          role: 'system',
          content: buildCoachSystem(coachId, fenAfter, moves, playerColor, null, '', lang),
        },
        {
          role: 'user',
          content: `La computadora (tu rival) acaba de jugar ${moveSAN}.

Como ${coach.name}, respondé con EXACTAMENTE 2 frases:
1. Cuál es la idea o amenaza detrás de ${moveSAN}: qué está planeando el rival, qué debilidad explota o qué plan activa.
2. Qué deberías hacer ahora${bestReply ? ` — la mejor respuesta parece ser ${bestReply}` : ''} y por qué, con tu estilo característico.
${languageReminder(lang)}`,
        },
      ], undefined, undefined, lang);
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
  const puzzle          = parsePuzzle(req.body?.puzzle, fen);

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
  // En Aperturas el coach recibe el análisis del motor (el mismo que ve el
  // jugador en el panel) y qué pasa después de cada jugada sugerida: sin eso
  // inventaba defensores y contradecía al motor.
  let engineFacts = '';
  if (study) {
    try {
      const { suggestions } = await analyzePosition(fen);
      engineFacts = [
        engineLinesFacts(fen, suggestions),
        ...suggestions.slice(0, 3).map(s => hypotheticalMoveFacts(fen, s.san)),
      ].filter(Boolean).join('\n');
    } catch {
      // Sin motor, el coach responde solo con los hechos del tablero
    }
  }

  const studyPrompt = study && `\n\nESTUDIO DE APERTURA: ${study.name} (el jugador la estudia con ${colorName(study.side)}).
Línea principal de referencia: ${study.line}
La posición actual es la de "Jugadas hasta ahora" dentro de esa línea.

EXPLICACIÓN QUE EL JUGADOR ESTÁ LEYENDO SOBRE LA ÚLTIMA JUGADA:
"${lastExplanation || '(posición inicial)'}"

Respondé como un profesor de aperturas, con tu estilo:
- Explicá el PORQUÉ con 2 o 3 ideas concretas (desarrollo, centro, seguridad del rey, estructura, plan típico). Cada idea, una sola vez: no repitas con otras palabras lo que ya dijiste.
- Toda afirmación concreta (qué defiende, qué ataca, quién protege a quién, si ya puede enrocar) sale de los EFECTOS DE LA ÚLTIMA JUGADA y los HECHOS DEL TABLERO. Si ahí dice que todavía falta sacar una pieza para enrocar, no digas que el rey está listo para enrocar.
- No especules sobre qué pasaría si no se jugara la jugada, ni sobre otras alternativas, salvo que el jugador lo pregunte explícitamente.
- Ampliá la explicación de arriba sin repetirla. Si alguna afirmación suya choca con los HECHOS DEL TABLERO (por ejemplo, dice que una pieza defiende o apoya una casilla que los hechos no muestran), mandan los hechos: no la repitas ni la justifiques; si el jugador pregunta por eso, aclarale que no es así.
- Si el jugador pregunta por jugadas del motor o por qué el motor recomienda algo, usá el ANÁLISIS DEL MOTOR: el motor tiene razón; explicá por qué (por ejemplo, material ganado al final de los cambios) en vez de contradecirlo.
- Máximo 4 frases cortas, sin cerrar con un resumen.${engineFacts ? `\n\n${engineFacts}` : ''}`;

  // El system prompt incluye exactamente lo que el coach dijo en el panel —
  // así el chat sabe lo que "ya dijo" y no contradice ni repite sin contexto
  // Sección "Puzzles": el coach explica la idea de una solución ya verificada
  const puzzlePrompt = puzzle && `\n\nPUZZLE TÁCTICO: el jugador resuelve un ejercicio con ${colorName(puzzle.side)}.${puzzle.themes.length ? ` Temas: ${puzzle.themes.join(', ')}.` : ''}
${lastExplanation ? `Estado: ${lastExplanation}\n` : ''}
${puzzleFacts(fen, puzzle.solution)}

Respondé como un profesor de táctica, con tu estilo:
- Si el jugador todavía no resolvió el puzzle (lo dice el Estado), NO le digas la solución ni la primera jugada: dale una pista conceptual (qué pieza está floja, qué casilla mirar, qué tema táctico buscar).
- Si ya lo resolvió o vio la solución, explicá la IDEA: qué patrón táctico es, qué amenaza la primera jugada y por qué el rival no puede defenderse bien.
- Toda afirmación concreta sale de la SOLUCIÓN VERIFICADA y los HECHOS DEL TABLERO. No inventes defensas ni jugadas que no estén ahí.
- Máximo 4 frases cortas, sin cerrar con un resumen.`;

  const lang = parseLang(req.body?.lang);
  const systemPrompt = puzzle
    ? buildCoachSystem(coachId, fen, null, null, null, question, lang) + puzzlePrompt
    : study
    ? buildCoachSystem(coachId, fen, moves, null, study, question, lang) + studyPrompt
    : buildCoachSystem(coachId, fen, moves, playerColor, null, question, lang) +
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

  const answer = await tryCallGroq('/chat', messages, 350, 'medium', lang);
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
  // Con coach, la PC juega con su estilo: primero su repertorio de aperturas,
  // después las jugadas que él preferiría entre las de calidad parecida.
  const coachId = isCoachId(req.body?.coachId) ? req.body.coachId : null;

  try {
    const book = coachId ? pickBookMove(coachId, fen) : null;
    if (book) return res.json({ move: book, book: true });

    // Sin caché: con Skill Level el motor elige con algo de azar, así la PC
    // no juega siempre igual en la misma posición.
    stockfish.reserve(1);
    const bias = coachId ? (uci: string, evalCp: number) => styleBias(coachId, fen, uci, evalCp) : undefined;
    // Partida con reloj: el bot reparte su tiempo como un jugador
    const timeLeftMs = Number(req.body?.clock?.timeLeftMs);
    const incMs = Number(req.body?.clock?.incMs) || 0;
    const maxMs = Number.isFinite(timeLeftMs) && timeLeftMs > 0
      ? botThinkMs(Math.min(timeLeftMs, 3 * 3_600_000), Math.max(0, Math.min(incMs, 60_000)))
      : undefined;
    const move = await stockfish.getMove(fen, lvl, bias, maxMs);
    if (!move) return res.status(400).json({ error: 'No hay movimiento disponible' });
    res.json({ move });
  } catch (error) {
    sendEngineError(res, '/move', error, 'No se pudo calcular el movimiento');
  }
});

// ─── ENDPOINT 6: Repaso de una partida con reloj (LLM) ───────────────────────
// Al terminar una partida rápida, el coach comenta cómo usó el reloj el
// jugador: dónde tardó de más, dónde se apuró y qué hábitos le conviene armar.
app.post('/time-review', coachLimiter, async (req, res) => {
  const playerColor = parsePlayerColor(req.body?.playerColor);
  const tc = parseTimeControl(req.body?.timeControl);
  if (!playerColor || !tc) return res.status(400).json({ error: 'Parámetros inválidos' });
  const review = parseReviewInput(req.body, playerColor, tc);
  if (!review) return res.status(400).json({ error: 'Jugadas inválidas' });

  const coachId = parseCoachId(req.body?.coachId);
  const coach = personalities[coachId];
  const lang = parseLang(req.body?.lang);
  const result = clip(req.body?.result, 120) || 'sin resultado';
  const g = new Chess();
  for (const san of review.moves) g.move(san);
  const played: PlayedMove[] = review.moves.map((san, i) => ({ san, color: i % 2 === 0 ? 'w' : 'b' }));

  const answer = await tryCallGroq('/time-review', [
    { role: 'system', content: buildCoachSystem(coachId, g.fen(), played, playerColor, null, '', lang) },
    {
      role: 'user',
      content: `Terminó una partida RÁPIDA con reloj (${formatTimeControl(tc)}) entre el jugador y la computadora. Resultado: ${result}.

DATOS DEL USO DEL RELOJ (calculados, son exactos):
${summarizeTimeUsage(review)}

Como ${coach.name}, hacé un repaso de cómo manejó el reloj, en 4 o 5 frases:
1. Qué hizo bien o mal con el tiempo, citando jugadas concretas de los datos.
2. Si hubo errores, relacionalos con la velocidad (apurado o pensando de más).
3. Dos hábitos concretos para la próxima partida ${formatTimeControl(tc)}, con tu estilo de entrenamiento.
No inventes datos que no estén arriba.
${languageReminder(lang)}`,
    },
  ], 450, undefined, lang);
  if (answer === null) return res.status(503).json({ error: COACH_UNAVAILABLE_MSG });
  res.json({ review: answer });
});

// ─── ENDPOINT 7: Revisión de la partida (motor, sin LLM) ─────────────────────
// Analiza cada posición, clasifica cada jugada (brillante, error, omisión…) y
// calcula la precisión de cada bando. Las posiciones ya analizadas durante la
// partida salen de la caché del motor.
const reviewLimiter = rateLimit({
  windowMs: 60_000,
  limit: envInt('REVIEW_RATE_LIMIT_PER_MIN', 8),
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: 'Pediste muchas revisiones seguidas. Esperá un minuto.' },
});
const reviewCache = new LruCache<Promise<GameReview>>(envInt('REVIEW_CACHE_SIZE', 200));

const REVIEW_DEPTH = Math.min(20, envInt('REVIEW_DEPTH', 12));

async function runReview(sans: string[]): Promise<GameReview> {
  const fens = fensOf(sans);
  const analyses: Suggestion[][] = new Array(fens.length).fill([]);
  // Un trabajador por motor: no llenamos la cola de golpe y no le quitamos
  // el motor a los demás usuarios más de lo necesario
  let next = 0;
  const worker = async () => {
    while (next < fens.length) {
      const i = next++;
      if (new Chess(fens[i]).isGameOver()) continue;
      analyses[i] = await analyzeCached(fens[i], REVIEW_DEPTH);
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, stockfish.size) }, worker));
  const incomplete = fens.some((f, i) => analyses[i].length === 0 && !new Chess(f).isGameOver());
  return { ...buildReview({ sans, analyses }), incomplete };
}

app.post('/review', reviewLimiter, async (req, res) => {
  const sans = parseGameSans(req.body?.moves);
  if (!sans) return res.status(400).json({ error: 'Jugadas inválidas' });
  try {
    // Una revisión con posiciones sin analizar (motor reiniciado) no se guarda
    const review = await memoizeAsync(reviewCache, sans.join(' '), () => runReview(sans),
      r => !r.incomplete);
    res.json(review);
  } catch (error) {
    sendEngineError(res, '/review', error, 'No se pudo revisar la partida');
  }
});

/** "1.3" / "#-2" (perspectiva blancas) → situación en palabras (sin números). */
function evalText(score: string | undefined): string {
  if (!score) return 'sin datos';
  if (score.startsWith('#')) {
    const n = parseInt(score.slice(1), 10);
    return `${n > 0 ? 'Blancas' : 'Negras'} tienen mate forzado`;
  }
  const v = parseFloat(score);
  const side = v > 0 ? 'Blancas' : 'Negras';
  const a = Math.abs(v);
  return a < 0.35 ? 'posición pareja'
    : a < 1 ? `${side} un poco mejor`
    : a < 2.5 ? `clara ventaja de ${side}`
    : `ventaja decisiva de ${side}`;
}

const GOOD_CLASSES: MoveClass[] = ['book', 'brilliant', 'great', 'best', 'excellent', 'good'];

// ─── ENDPOINT 8: El coach explica una jugada de la revisión (LLM) ────────────
app.post('/review-explain', coachLimiter, async (req, res) => {
  const sans = parseGameSans(req.body?.moves);
  const cls = MOVE_CLASSES.find(c => c === req.body?.cls);
  if (!sans || !cls) return res.status(400).json({ error: 'Parámetros inválidos' });

  const coachId     = parseCoachId(req.body?.coachId);
  const playerColor = parsePlayerColor(req.body?.playerColor);
  const coach       = personalities[coachId];
  // Nombre de la apertura (lo calcula el front): solo letras y signos comunes
  const opening     = clip(req.body?.opening, 80).replace(/[^\p{L}\p{N} ().,'…-]/gu, '').trim();
  const fens        = fensOf(sans);
  const fenBefore   = fens[fens.length - 2];
  const fenAfter    = fens[fens.length - 1];
  const played      = sans[sans.length - 1];
  const n           = Math.floor((sans.length - 1) / 2) + 1;
  const mover: Color = fenBefore.split(' ')[1] === 'b' ? 'b' : 'w';
  const label       = `${n}${mover === 'w' ? '.' : '...'}${played}`;
  const lang        = parseLang(req.body?.lang);

  try {
    const text = await coachCached(coachKey(lang, 'review4', coachId, cls, playerColor ?? '-', opening, fenBefore, played), async () => {
      const over = new Chess(fenAfter).isGameOver();
      const missing = [fenBefore, over ? null : fenAfter]
        .filter((f): f is string => !!f && !engineCache.get(`12|${f}`)).length;
      if (missing > 0) stockfish.reserve(missing);
      const [before, after] = await Promise.all([
        analyzeCached(fenBefore, 12),
        over ? Promise.resolve([] as Suggestion[]) : analyzeCached(fenAfter, 12),
      ]);
      const best = before[0];
      const isBest = !!best && best.san === played;
      const playedMoves: PlayedMove[] = sans.map((san, i) => ({ san, color: i % 2 === 0 ? 'w' : 'b' }));

      const bestFacts = best && !isBest
        ? lastMoveFacts([...sans.slice(0, -1), best.san])?.replace(
          /^EFECTOS DE LA ÚLTIMA JUGADA/, 'EFECTOS DE LA MEJOR JUGADA (NO SE JUGÓ)')
        : null;
      const system = buildCoachSystem(coachId, fenAfter, playedMoves, playerColor, null, '', lang)
        + (bestFacts ? `\n\n${bestFacts}` : '');

      const reply = after[0];
      const engineInfo = [
        opening ? `- Apertura: ${opening}.` : '',
        `- Situación antes de ${played}: ${evalText(best?.score)}.`,
        `- Situación después de ${played}: ${over ? 'la partida terminó' : evalText(reply?.score)}.`,
        best && !isBest ? `- Mejor jugada según el motor: ${best.san}. Su línea: ${describeLine(fenBefore, best.pv ?? [best.san])}` : '',
        reply && !over ? `- Mejor respuesta del rival tras ${played}: ${reply.san}. Su línea: ${describeLine(fenAfter, reply.pv ?? [reply.san])}` : '',
      ].filter(Boolean).join('\n');

      const good = GOOD_CLASSES.includes(cls);
      const task = cls === 'book'
        ? `Contá en 2 frases qué idea tiene ${played} dentro de ${opening || 'la apertura'} (qué busca, qué plan típico prepara), como se lo explicarías a un alumno.`
        : good
        ? `Contá en 2 o 3 frases qué logra ${played} en concreto y por qué está bien jugada.${best && !isBest ? ` Mencioná al pasar que ${best.san} era todavía un poco más precisa y qué agregaba.` : ''}`
        : `Contá en 2 o 3 frases qué problema tiene ${played} (qué consigue el rival después, según la línea del motor)${best ? ` y qué lograba ${best.san} en su lugar` : ''}. Cerrá con un consejo corto para no repetir este tipo de ${cls === 'miss' ? 'oportunidad perdida' : 'error'}.`;

      return tryCallGroq('/review-explain', [
        { role: 'system', content: system },
        {
          role: 'user',
          content: `Estamos repasando juntos una partida ya terminada, jugada por jugada. Ahora miramos ${label} (de ${colorName(mover)}), que fue ${CLASS_LABEL[cls]}.

DATOS DEL MOTOR (exactos):
${engineInfo}

Como ${coach.name}: ${task}
CÓMO HABLAR:
- Como un entrenador en una clase, con tu personalidad: frases cortas, naturales y cercanas, en prosa (nada de listas ni numeración). Máximo 70 palabras.
- Antes de afirmar algo sobre una pieza, verificá en los hechos del tablero dónde está y qué ataca. Si no estás seguro de un detalle, no lo menciones: mejor una idea simple y correcta que una larga y dudosa.
- Nada de números de evaluación ni puntajes (no digas "+0,3", "-1,2", "centipeones" ni "la evaluación pasa de…"). Hablá de ideas: piezas, casillas, planes, material.
- No repitas la clasificación ("es un error", "es la mejor") al principio: eso ya lo ve el jugador.
- Basate SOLO en estos datos y en los hechos del tablero: no inventes capturas, amenazas, diagonales, columnas ni piezas que "se abren". Si una línea no gana material, no digas que gana material.
- ${languageReminder(lang)}`,
        },
      ], 300, undefined, lang);
    });

    res.json({ explanation: text ?? '', coachAvailable: text !== null });
  } catch (error) {
    sendEngineError(res, '/review-explain', error, 'No se pudo explicar la jugada');
  }
});

// ─── PARTIDAS ONLINE ──────────────────────────────────────────────────────────
// Crea una sala; el resto (unirse, mover, chat) va por WebSocket en /ws.
app.post('/rooms', roomsLimiter, (req, res) => {
  try {
    res.json({ id: createRoom(req.body?.color, req.body?.timeControl) });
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
