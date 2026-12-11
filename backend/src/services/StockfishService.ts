import { spawn, ChildProcessWithoutNullStreams } from 'child_process';
import { Chess } from 'chess.js';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/**
 * `score` está SIEMPRE normalizado a la perspectiva de las blancas:
 *  "1.3"  → blancas +1.3     "-0.8" → negras mejor
 *  "#3"   → blancas dan mate en 3     "#-2" → negras dan mate en 2
 */
export interface Suggestion {
  uci: string; san: string; score: string;
  /** Línea principal en SAN (primeras jugadas), empezando por esta jugada. */
  pv?: string[];
}

/** Opciones UCI que cambian entre búsquedas (análisis vs. jugada de la PC). */
interface EngineOptions {
  multiPV: number;
  skill: number;          // Skill Level 0–20 (20 = sin limitar)
  elo: number | null;     // UCI_Elo (≥1320) con UCI_LimitStrength; null = sin límite
}

interface SearchResult {
  suggestions: Suggestion[];
  bestmove: string | null; // con Skill/Elo puede NO ser la primera línea del análisis
}

interface Job {
  fen: string;
  go: string;              // argumentos de `go`, construidos solo internamente
  options: EngineOptions;
  resolve: (result: SearchResult) => void;
  reject: (err: Error) => void;
}

const ANALYSIS_OPTIONS: EngineOptions = { multiPV: 3, skill: 20, elo: null };

/**
 * Fuerza de la computadora por nivel (1–8).
 *
 * - 1–4 ("sample"): el motor calcula sus N mejores jugadas y elegimos una al
 *   azar, con probabilidad ∝ exp(-pérdida / temperatura). Juega jugadas
 *   plausibles pero a veces se equivoca, como un humano. Menos temperatura y
 *   más profundidad = más fuerte.
 * - 5–7: Skill Level de Stockfish.
 * - 8: fuerza completa.
 *
 * Por qué no Skill Level / UCI_Elo en los niveles bajos: medido con
 * mini-matches, Skill 0 perdió 5.5–0.5 contra el muestreo con temperatura 70,
 * o sea que no alcanza para un principiante. Y UCI_Elo es solo un atajo:
 * Stockfish lo convierte a Skill Level (Elo ≈ 1347 + 143·skill^0.806, mínimo
 * 1320), así que no agrega nada.
 * Verificado con mini-matches entre niveles consecutivos: cada nivel le gana
 * al anterior.
 */
type LevelConfig =
  // styleWindowCp: con estilo de coach, cuánto peor (en cp) que la jugada
  // elegida por el motor puede ser una alternativa "más de su estilo".
  | { kind: 'engine'; options: EngineOptions; movetime: number; styleWindowCp: number }
  | { kind: 'sample'; multiPV: number; depth: number; temperatureCp: number };

export const LEVELS: Record<number, LevelConfig> = {
  1: { kind: 'sample', multiPV: 12, depth: 6,  temperatureCp: 150 },
  2: { kind: 'sample', multiPV: 12, depth: 6,  temperatureCp: 100 },
  3: { kind: 'sample', multiPV: 10, depth: 8,  temperatureCp: 60 },
  4: { kind: 'sample', multiPV: 9,  depth: 9,  temperatureCp: 45 },
  5: { kind: 'engine', options: { multiPV: 1, skill: 10, elo: null }, movetime: 400,  styleWindowCp: 40 },
  6: { kind: 'engine', options: { multiPV: 1, skill: 13, elo: null }, movetime: 600,  styleWindowCp: 30 },
  7: { kind: 'engine', options: { multiPV: 1, skill: 16, elo: null }, movetime: 900,  styleWindowCp: 25 },
  8: { kind: 'engine', options: { multiPV: 1, skill: 20, elo: null }, movetime: 1500, styleWindowCp: 15 },
};

/**
 * Preferencia de estilo para una jugada candidata, en centipeones (puede ser
 * negativa). `evalCp` = evaluación de la posición para el bando que mueve.
 */
export type MoveBias = (uci: string, evalCp: number) => number;

/** Puntaje (perspectiva blancas: "1.3", "#-2") → centipeones para el bando que mueve. */
export function scoreToCpForSide(score: string, sideToMove: 'w' | 'b'): number {
  const sign = sideToMove === 'w' ? 1 : -1;
  if (score.startsWith('#')) {
    const m = parseInt(score.slice(1), 10);
    // Mate: muy por encima de cualquier ventaja material; más cerca = mejor
    return sign * Math.sign(m) * (10_000 - Math.abs(m));
  }
  return sign * Math.round(parseFloat(score) * 100);
}

/** El motor no se puede usar (binario ausente, sin permisos o que no arranca). */
export class EngineUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'EngineUnavailableError';
  }
}

/** Todos los motores tienen la cola llena: el servidor está saturado. */
export class EngineBusyError extends Error {
  constructor() {
    super('El servidor está muy ocupado en este momento. Probá de nuevo en unos segundos.');
    this.name = 'EngineBusyError';
  }
}

// Si el motor se cierra esta cantidad de veces seguidas sin llegar a estar
// listo, no tiene sentido seguir reintentando (binario incompatible, etc.).
const MAX_FAILED_STARTS = 3;

const envInt = (name: string, fallback: number) => {
  const n = parseInt(process.env[name] ?? '', 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
};

// Pedidos en espera por motor. Pasado esto se responde 503 enseguida en vez
// de acumular requests que van a tardar minutos (o vencer en el cliente).
const PV_PLIES = 10;
const MAX_QUEUE = envInt('STOCKFISH_MAX_QUEUE', 64);
// Una búsqueda nunca debería tardar esto (la más larga es movetime 1500 ms o
// depth 12). Si pasa, el motor se colgó: se reinicia y el pedido se resuelve.
const JOB_TIMEOUT_MS = envInt('STOCKFISH_JOB_TIMEOUT_MS', 15_000);

export class StockfishService {
  // Prioridad: variable de entorno STOCKFISH_PATH > ruta por plataforma
  private enginePath = process.env.STOCKFISH_PATH || (
    process.platform === 'win32'
      ? 'C:\\chess\\stockfish-windows-x86-64-avx2\\stockfish\\stockfish-windows-x86-64-avx2.exe'
      : path.join(__dirname, '../../bin/stockfish')  // descargado por build.sh
  );

  private process: ChildProcessWithoutNullStreams | null = null;
  private ready = false;
  private stdoutBuffer = '';

  // Cola FIFO: cada pedido espera a que termine el anterior. Nunca se usa `stop`,
  // así ninguna promesa queda sin resolver.
  private queue: Job[] = [];
  private current: Job | null = null;
  private watchdog: NodeJS.Timeout | null = null;
  // Última línea "info ... multipv N ..." por índice de multipv (1..3)
  private currentPV = new Map<number, string>();

  // null = disponible. Si no, el motivo (se loguea y se devuelve en los errores).
  private unavailableReason: string | null = null;
  private failedStarts = 0;

  constructor() {
    console.log(`[Stockfish] usando binario: ${this.enginePath}`);
    if (!fs.existsSync(this.enginePath)) {
      this.markUnavailable(`No se encontró el binario de Stockfish en "${this.enginePath}".`);
      return;
    }
    this.start();
  }

  get available(): boolean {
    return this.unavailableReason === null;
  }

  /** Pedidos en curso + en espera (lo usa el pool para repartir carga). */
  get load(): number {
    return this.queue.length + (this.current ? 1 : 0);
  }

  /** Lugares libres en la cola (0 si el motor no está disponible). */
  get freeSlots(): number {
    return this.available ? Math.max(0, MAX_QUEUE - this.queue.length) : 0;
  }

  private markUnavailable(reason: string) {
    if (this.unavailableReason) return;
    this.unavailableReason = reason;
    this.ready = false;
    console.error(
      `\n[Stockfish] ✖ MOTOR NO DISPONIBLE: ${reason}\n` +
      '  Cómo arreglarlo:\n' +
      '   1. Descargá Stockfish desde https://stockfishchess.org/download/\n' +
      '      (si tu CPU es vieja o no sabés cuál elegir, usá la versión "universal"/"x86-64").\n' +
      '   2. En backend/.env poné la ruta completa al ejecutable, por ejemplo:\n' +
      '      STOCKFISH_PATH=C:\\chess\\stockfish\\stockfish-windows-x86-64.exe\n' +
      '   3. Reiniciá el backend.\n' +
      '  Mientras tanto, los endpoints que usan el motor responden 503.\n'
    );
    const err = new EngineUnavailableError('El motor de ajedrez no está disponible en el servidor.');
    const pending = [...(this.current ? [this.current] : []), ...this.queue];
    this.current = null;
    this.queue = [];
    for (const job of pending) job.reject(err);
  }

  private start() {
    try {
      this.process = spawn(this.enginePath);
    } catch (e: any) {
      this.markUnavailable(`No se pudo ejecutar "${this.enginePath}": ${e?.message ?? e}`);
      return;
    }

    // Escribir en el stdin de un proceso que murió tira EPIPE: que no tumbe el servidor
    this.process.stdin.on('error', (err) =>
      console.error('[Stockfish] error escribiendo al motor:', err.message)
    );

    this.stdoutBuffer = '';
    this.process.stdout.on('data', (data: Buffer) => {
      // Un chunk puede cortar una línea a la mitad: guardamos el resto.
      this.stdoutBuffer += data.toString();
      const lines = this.stdoutBuffer.split('\n');
      this.stdoutBuffer = lines.pop() ?? '';
      for (const line of lines) this.handleLine(line.trim());
    });

    this.process.stderr.on('data', (data: Buffer) =>
      console.error('[Stockfish stderr]', data.toString())
    );

    this.process.on('error', (err: NodeJS.ErrnoException) => {
      // spawn no tira excepción si falta el binario: emite 'error' (ENOENT)
      if (err.code === 'ENOENT' || err.code === 'EACCES' || err.code === 'EPERM') {
        this.markUnavailable(`No se pudo ejecutar "${this.enginePath}" (${err.code}).`);
      } else {
        console.error('[Stockfish] error del proceso:', err.message);
      }
    });

    this.process.on('close', (code) => {
      const wasReady = this.ready;
      this.ready = false;
      this.clearWatchdog();
      // El pedido en curso no va a recibir bestmove: lo resolvemos vacío
      // para no dejar la request HTTP colgada. La cola se procesa al reiniciar.
      const job = this.current;
      this.current = null;
      this.currentPV.clear();
      job?.resolve({ suggestions: [], bestmove: null });

      if (this.unavailableReason) return; // no reintentar: no va a funcionar

      this.failedStarts = wasReady ? 0 : this.failedStarts + 1;
      if (this.failedStarts >= MAX_FAILED_STARTS) {
        this.markUnavailable(
          `El binario "${this.enginePath}" se cierra al iniciar (código ${code}). ` +
          'Puede ser una versión incompatible con tu CPU (p.ej. avx2/bmi2): probá la "universal".'
        );
        return;
      }
      console.warn(`[Stockfish] cerrado (${code}). Reiniciando en 1s...`);
      setTimeout(() => this.start(), 1000);
    });

    this.engineOptions = null; // proceso nuevo: hay que mandar todas las opciones
    this.write('uci');
    this.write('isready');
  }

  // Opciones actualmente cargadas en el motor (null = desconocidas)
  private engineOptions: EngineOptions | null = null;

  /** Manda solo los setoption que cambian. Se llama con el motor detenido. */
  private applyOptions(opts: EngineOptions) {
    const prev = this.engineOptions;
    if (!prev || prev.multiPV !== opts.multiPV) {
      this.write(`setoption name MultiPV value ${opts.multiPV}`);
    }
    if (!prev || prev.skill !== opts.skill) {
      this.write(`setoption name Skill Level value ${opts.skill}`);
    }
    if (!prev || (prev.elo === null) !== (opts.elo === null)) {
      this.write(`setoption name UCI_LimitStrength value ${opts.elo !== null}`);
    }
    if (opts.elo !== null && (!prev || prev.elo !== opts.elo)) {
      this.write(`setoption name UCI_Elo value ${opts.elo}`);
    }
    this.engineOptions = { ...opts };
  }

  private write(cmd: string) {
    this.process?.stdin.write(cmd + '\n');
  }

  private handleLine(line: string) {
    if (!line) return;

    if (line === 'readyok') {
      this.ready = true;
      this.pump();
      return;
    }

    if (!this.current) return;

    if (line.startsWith('info ') && line.includes(' multipv ') && line.includes(' pv ')) {
      const mpv = line.match(/ multipv (\d+)/);
      if (mpv) this.currentPV.set(parseInt(mpv[1], 10), line);
      return;
    }

    if (line.startsWith('bestmove')) {
      this.clearWatchdog();
      const job = this.current;
      const lines = [...this.currentPV.entries()]
        .sort(([a], [b]) => a - b)
        .map(([, l]) => l);

      this.current = null;
      this.currentPV.clear();

      // "bestmove e2e4 ponder e7e5" | "bestmove (none)" (mate/ahogado)
      const bm = line.split(/\s+/)[1];
      const bestmove = bm && /^[a-h][1-8][a-h][1-8][qrbn]?$/.test(bm) ? bm : null;

      let suggestions: Suggestion[] = [];
      try {
        suggestions = this.parseMultiPV(lines, job.fen, job.options.multiPV);
      } catch (e) {
        console.error('[Stockfish] error parseando salida:', e);
      }
      job.resolve({ suggestions, bestmove });
      this.pump();
    }
  }

  /** Despacha el siguiente pedido de la cola si el motor está libre. */
  private pump() {
    if (!this.ready || this.current) return;
    const job = this.queue.shift();
    if (!job) return;

    this.current = job;
    this.currentPV.clear();
    this.applyOptions(job.options);
    this.write(`position fen ${job.fen}`);
    this.write(`go ${job.go}`);

    // Motor colgado: lo matamos. El handler de 'close' resuelve este pedido
    // vacío (la request no queda colgada) y reinicia el proceso.
    this.watchdog = setTimeout(() => {
      if (this.current !== job) return;
      console.error(`[Stockfish] la búsqueda superó ${JOB_TIMEOUT_MS} ms: reiniciando el motor.`);
      this.process?.kill();
    }, JOB_TIMEOUT_MS);
    this.watchdog.unref();
  }

  private clearWatchdog() {
    if (this.watchdog) clearTimeout(this.watchdog);
    this.watchdog = null;
  }

  private search(fen: string, go: string, options: EngineOptions): Promise<SearchResult> {
    // Defensa en profundidad: el FEN va directo al stdin del motor; un salto
    // de línea inyectaría comandos UCI. Los endpoints ya validan con chess.js.
    if (/[^\x20-\x7E]/.test(fen)) {
      return Promise.reject(new Error('Parámetros de análisis inválidos'));
    }
    if (this.unavailableReason) {
      return Promise.reject(new EngineUnavailableError('El motor de ajedrez no está disponible en el servidor.'));
    }
    if (this.queue.length >= MAX_QUEUE) {
      return Promise.reject(new EngineBusyError());
    }
    return new Promise((resolve, reject) => {
      this.queue.push({ fen, go, options, resolve, reject });
      this.pump();
    });
  }

  /** Análisis a fuerza completa: las 3 mejores jugadas para el bando que mueve. */
  async analyze(fen: string, depth = 12): Promise<Suggestion[]> {
    if (!Number.isInteger(depth) || depth < 1 || depth > 30) {
      throw new Error('Parámetros de análisis inválidos');
    }
    const { suggestions } = await this.search(fen, `depth ${depth}`, ANALYSIS_OPTIONS);
    return suggestions;
  }

  /**
   * Jugada de la computadora con la fuerza del nivel (1–8). UCI, o null si no hay.
   * Con `bias` (estilo de un coach), entre jugadas de calidad parecida elige
   * la que más le gusta a ese estilo. `maxMs`: tope de tiempo de búsqueda
   * (partidas con reloj; los niveles 1–4 ya responden en milisegundos).
   */
  async getMove(fen: string, level: number, bias?: MoveBias, maxMs?: number): Promise<string | null> {
    const cfg = LEVELS[level] ?? LEVELS[4];
    const side = fen.split(' ')[1] === 'b' ? 'b' : 'w';

    if (cfg.kind === 'engine') {
      // Con Skill/Elo la jugada elegida viene en `bestmove`, no en la 1ra línea.
      // Con estilo pedimos 4 líneas (Skill Level ya usa 4 internamente, así
      // que no cambia cómo elige el motor) para tener alternativas.
      const options = bias ? { ...cfg.options, multiPV: 4 } : cfg.options;
      // Partida con reloj: el motor no piensa más de lo que le permite su tiempo
      const movetime = maxMs ? Math.max(50, Math.min(cfg.movetime, Math.round(maxMs))) : cfg.movetime;
      const { suggestions, bestmove } = await this.search(fen, `movetime ${movetime}`, options);
      if (!bias || !bestmove) return bestmove;

      const chosen = suggestions.find(s => s.uci === bestmove);
      if (!chosen) return bestmove;
      const chosenCp = scoreToCpForSide(chosen.score, side);
      let pick = bestmove;
      let pickValue = chosenCp + bias(bestmove, chosenCp);
      for (const s of suggestions) {
        const cp = scoreToCpForSide(s.score, side);
        if (cp < chosenCp - cfg.styleWindowCp) continue;
        const value = cp + bias(s.uci, chosenCp);
        if (value > pickValue) { pick = s.uci; pickValue = value; }
      }
      return pick;
    }

    const { suggestions, bestmove } = await this.search(
      fen, `depth ${cfg.depth}`, { multiPV: cfg.multiPV, skill: 20, elo: null },
    );
    if (suggestions.length === 0) return bestmove;

    const rawCps = suggestions.map(s => scoreToCpForSide(s.score, side));
    const evalCp = Math.max(...rawCps);
    // El estilo corre la distribución, pero la temperatura del nivel sigue mandando
    const cps = bias ? rawCps.map((cp, i) => cp + bias(suggestions[i].uci, evalCp)) : rawCps;
    const best = Math.max(...cps);
    const weights = cps.map(cp => Math.exp(-(best - cp) / cfg.temperatureCp));
    let r = Math.random() * weights.reduce((a, b) => a + b, 0);
    for (let i = 0; i < suggestions.length; i++) {
      r -= weights[i];
      if (r <= 0) return suggestions[i].uci;
    }
    return suggestions[0].uci;
  }

  shutdown() {
    // Marcarlo no disponible evita que el handler de 'close' lo reinicie
    this.unavailableReason ??= 'apagado';
    this.ready = false;
    const err = new EngineUnavailableError('El servidor se está apagando.');
    for (const job of this.queue) job.reject(err);
    this.queue = [];
    this.clearWatchdog();
    this.write('quit');
    this.process?.kill();
  }

  private parseMultiPV(lines: string[], fen: string, multiPV: number): Suggestion[] {
    const suggestions: Suggestion[] = [];
    // Stockfish puntúa desde la perspectiva de quien mueve → pasamos a blancas.
    const sign = fen.split(' ')[1] === 'b' ? -1 : 1;

    for (const pvLine of lines.slice(0, multiPV)) {
      const parts = pvLine.split(' pv ');
      if (parts.length < 2) continue;

      const uciMove = parts[1].split(' ')[0];
      const cpMatch = pvLine.match(/score cp (-?\d+)/);
      const mateMatch = pvLine.match(/score mate (-?\d+)/);

      let score = '0.0';
      if (mateMatch) {
        score = `#${sign * parseInt(mateMatch[1], 10)}`;
      } else if (cpMatch) {
        score = ((sign * parseInt(cpMatch[1], 10)) / 100).toFixed(1);
        if (score === '-0.0') score = '0.0';
      }

      const tempGame = new Chess(fen);
      try {
        const moveObj = tempGame.move({
          from: uciMove.substring(0, 2),
          to: uciMove.substring(2, 4),
          promotion: uciMove[4] ?? 'q',
        });
        const pv = [moveObj.san];
        for (const u of parts[1].trim().split(/\s+/).slice(1, PV_PLIES)) {
          try {
            pv.push(tempGame.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }).san);
          } catch { break; }
        }
        suggestions.push({ uci: uciMove, san: moveObj.san, score, pv });
      } catch {
        suggestions.push({ uci: uciMove, san: uciMove, score });
      }
    }

    // Se respeta el orden de multipv: Stockfish ya las ordena de mejor a peor
    // para el bando que mueve (ordenar por número rompía con negras y con mates).
    return suggestions;
  }
}

/**
 * Varios procesos de Stockfish atendiendo en paralelo. Cada proceso analiza de
 * a una posición (protocolo UCI), así que con un solo motor los pedidos de
 * todos los usuarios hacen fila. El pool reparte cada pedido al motor con
 * menos carga.
 *
 * Tamaño: STOCKFISH_POOL_SIZE (por defecto 2, o 1 si la máquina tiene un solo
 * núcleo). Cada motor usa un núcleo mientras busca: no conviene pasar la
 * cantidad de núcleos disponibles.
 */
export class StockfishPool {
  private engines: StockfishService[];

  constructor(size = envInt('STOCKFISH_POOL_SIZE', Math.min(2, os.availableParallelism()))) {
    const n = Math.max(1, Math.min(16, size));
    console.log(`[Stockfish] pool de ${n} motor${n === 1 ? '' : 'es'}`);
    this.engines = Array.from({ length: n }, () => new StockfishService());
  }

  get available(): boolean {
    return this.engines.some(e => e.available);
  }

  /** Pedidos en curso + en espera, sumando todos los motores. */
  get load(): number {
    return this.engines.reduce((sum, e) => sum + e.load, 0);
  }

  get size(): number {
    return this.engines.length;
  }

  /**
   * Admisión atómica: si un pedido necesita varias búsquedas (/analyze hace
   * dos), o entran todas o ninguna. Si no, con la cola llena entraba la
   * primera, se rechazaba la segunda y la primera quedaba ocupando el motor
   * para un pedido que ya había fallado.
   * Lanza EngineBusyError si no hay lugar (y no tira nada si el motor no
   * está disponible: eso lo informa analyze/getMove con su propio error).
   */
  reserve(jobs: number): void {
    if (!this.available) return;
    const free = this.engines.reduce((sum, e) => sum + e.freeSlots, 0);
    if (free < jobs) throw new EngineBusyError();
  }

  private pick(): StockfishService {
    let best: StockfishService | null = null;
    for (const e of this.engines) {
      if (e.available && (!best || e.load < best.load)) best = e;
    }
    // Ninguno disponible: cualquiera rechaza con el error correcto
    return best ?? this.engines[0];
  }

  analyze(fen: string, depth = 12): Promise<Suggestion[]> {
    return this.pick().analyze(fen, depth);
  }

  getMove(fen: string, level: number, bias?: MoveBias, maxMs?: number): Promise<string | null> {
    return this.pick().getMove(fen, level, bias, maxMs);
  }

  shutdown() {
    for (const e of this.engines) e.shutdown();
  }
}
