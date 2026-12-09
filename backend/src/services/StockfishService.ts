import { spawn, ChildProcessWithoutNullStreams } from 'child_process';
import { Chess } from 'chess.js';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/**
 * `score` está SIEMPRE normalizado a la perspectiva de las blancas:
 *  "1.3"  → blancas +1.3     "-0.8" → negras mejor
 *  "#3"   → blancas dan mate en 3     "#-2" → negras dan mate en 2
 */
export interface Suggestion { uci: string; san: string; score: string; }

interface Job {
  fen: string;
  depth: number;
  resolve: (suggestions: Suggestion[]) => void;
}

const MULTIPV = 3;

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

  constructor() {
    console.log(`[Stockfish] usando binario: ${this.enginePath}`);
    this.start();
  }

  private start() {
    try {
      this.process = spawn(this.enginePath);
    } catch (e) {
      console.error('[Stockfish] No se pudo iniciar el motor:', e);
      return;
    }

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

    this.process.on('error', (err) => {
      console.error('[Stockfish] error del proceso:', err.message);
    });

    this.process.on('close', (code) => {
      console.warn(`[Stockfish] cerrado (${code}). Reiniciando en 1s...`);
      this.ready = false;
      // El pedido en curso no va a recibir bestmove: lo resolvemos vacío
      // para no dejar la request HTTP colgada. La cola se procesa al reiniciar.
      const job = this.current;
      this.current = null;
      this.currentPV.clear();
      job?.resolve([]);
      setTimeout(() => this.start(), 1000);
    });

    this.write('uci');
    this.write(`setoption name MultiPV value ${MULTIPV}`);
    this.write('isready');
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

      let suggestions: Suggestion[] = [];
      try {
        suggestions = this.parseMultiPV(lines, job.fen);
      } catch (e) {
        console.error('[Stockfish] error parseando salida:', e);
      }
      job.resolve(suggestions);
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
    this.write(`position fen ${job.fen}`);
    this.write(`go depth ${job.depth}`);
  }

  analyze(fen: string, depth = 12): Promise<Suggestion[]> {
    // Defensa en profundidad: el FEN va directo al stdin del motor; un salto
    // de línea inyectaría comandos UCI. Los endpoints ya validan con chess.js.
    if (/[^\x20-\x7E]/.test(fen) || !Number.isInteger(depth) || depth < 1 || depth > 30) {
      return Promise.reject(new Error('Parámetros de análisis inválidos'));
    }
    return new Promise((resolve) => {
      this.queue.push({ fen, depth, resolve });
      this.pump();
    });
  }

  shutdown() {
    this.write('quit');
    this.process?.kill();
  }

  private parseMultiPV(lines: string[], fen: string): Suggestion[] {
    const suggestions: Suggestion[] = [];
    // Stockfish puntúa desde la perspectiva de quien mueve → pasamos a blancas.
    const sign = fen.split(' ')[1] === 'b' ? -1 : 1;

    for (const pvLine of lines.slice(0, MULTIPV)) {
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

  async getBestMove(fen: string, depth = 8): Promise<string | null> {
    const suggestions = await this.analyze(fen, depth);
    return suggestions[0]?.uci ?? null;
  }
}
