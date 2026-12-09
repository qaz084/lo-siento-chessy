import { spawn, ChildProcessWithoutNullStreams } from 'child_process';
import { Chess } from 'chess.js';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/**
 * `score` está SIEMPRE normalizado a la perspectiva de las blancas:
 *  "1.3"  → blancas +1.3     "-0.8" → negras mejor
 *  "#3"   → blancas dan mate en 3     "#-2" → negras dan mate en 2
 */
export interface Suggestion { uci: string; san: string; score: string; }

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
  | { kind: 'engine'; options: EngineOptions; movetime: number }
  | { kind: 'sample'; multiPV: number; depth: number; temperatureCp: number };

export const LEVELS: Record<number, LevelConfig> = {
  1: { kind: 'sample', multiPV: 12, depth: 6,  temperatureCp: 150 },
  2: { kind: 'sample', multiPV: 12, depth: 6,  temperatureCp: 100 },
  3: { kind: 'sample', multiPV: 10, depth: 8,  temperatureCp: 60 },
  4: { kind: 'sample', multiPV: 8,  depth: 10, temperatureCp: 30 },
  5: { kind: 'engine', options: { multiPV: 1, skill: 10, elo: null }, movetime: 400 },
  6: { kind: 'engine', options: { multiPV: 1, skill: 13, elo: null }, movetime: 600 },
  7: { kind: 'engine', options: { multiPV: 1, skill: 16, elo: null }, movetime: 900 },
  8: { kind: 'engine', options: { multiPV: 1, skill: 20, elo: null }, movetime: 1500 },
};

/** Puntaje (perspectiva blancas: "1.3", "#-2") → centipeones para el bando que mueve. */
function scoreToCpForSide(score: string, sideToMove: 'w' | 'b'): number {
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

// Si el motor se cierra esta cantidad de veces seguidas sin llegar a estar
// listo, no tiene sentido seguir reintentando (binario incompatible, etc.).
const MAX_FAILED_STARTS = 3;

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

  /** Jugada de la computadora con la fuerza del nivel (1–8). UCI, o null si no hay. */
  async getMove(fen: string, level: number): Promise<string | null> {
    const cfg = LEVELS[level] ?? LEVELS[4];

    if (cfg.kind === 'engine') {
      // Con Skill/Elo la jugada elegida viene en `bestmove`, no en la 1ra línea
      const { bestmove } = await this.search(fen, `movetime ${cfg.movetime}`, cfg.options);
      return bestmove;
    }

    const { suggestions, bestmove } = await this.search(
      fen, `depth ${cfg.depth}`, { multiPV: cfg.multiPV, skill: 20, elo: null },
    );
    if (suggestions.length === 0) return bestmove;

    const side = fen.split(' ')[1] === 'b' ? 'b' : 'w';
    const cps = suggestions.map(s => scoreToCpForSide(s.score, side));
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
        suggestions.push({ uci: uciMove, san: moveObj.san, score });
      } catch {
        suggestions.push({ uci: uciMove, san: uciMove, score });
      }
    }

    // Se respeta el orden de multipv: Stockfish ya las ordena de mejor a peor
    // para el bando que mueve (ordenar por número rompía con negras y con mates).
    return suggestions;
  }
}
