// Arma frontend/src/puzzles.json a partir de la base de puzzles de Lichess
// (dominio público, CC0: https://database.lichess.org/#puzzles).
//
// Uso:
//   curl -r 0-25000000 -o puzzles.zst https://database.lichess.org/lichess_db_puzzle.csv.zst
//   node scripts/build-puzzles.mjs puzzles.zst
//
// Alcanza con un pedazo del archivo (el principio): se descomprime en
// streaming y, si está cortado, se usan las filas que llegaron. Se quedan los
// puzzles populares y bien medidos, repartidos por rating y por tema.
import { createReadStream, writeFileSync } from 'node:fs';
import { createZstdDecompress } from 'node:zlib';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const src = process.argv[2];
if (!src) {
  console.error('Uso: node scripts/build-puzzles.mjs <lichess_db_puzzle.csv.zst>');
  process.exit(1);
}
const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'frontend', 'src', 'puzzles.json');

const MIN_RATING = 500, MAX_RATING = 2600, BUCKET = 100;
const PER_BUCKET = 24;          // ~500 puzzles en total
const PER_THEME_IN_BUCKET = 4;  // variedad: pocos del mismo tema principal por franja

// Temas que se muestran (y que le pasamos al coach). El resto se ignora.
const THEMES = new Set([
  'fork', 'pin', 'skewer', 'discoveredAttack', 'doubleCheck', 'hangingPiece', 'trappedPiece',
  'deflection', 'attraction', 'clearance', 'interference', 'intermezzo', 'sacrifice', 'xRayAttack',
  'capturingDefender', 'backRankMate', 'smotheredMate', 'mateIn1', 'mateIn2', 'mateIn3', 'mate',
  'promotion', 'advancedPawn', 'quietMove', 'defensiveMove', 'exposedKing', 'kingsideAttack',
  'queensideAttack', 'zugzwang', 'endgame', 'opening', 'middlegame',
]);
// Para repartir: el tema "táctico" más informativo de cada puzzle
const PHASE = new Set(['endgame', 'opening', 'middlegame', 'mate']);

const buckets = new Map();      // rating bucket → puzzles
const themeCount = new Map();   // `${bucket}|${tema}` → cuántos
let rows = 0;

const lines = createInterface({
  input: createReadStream(src).pipe(createZstdDecompress()).on('error', () => { /* archivo cortado: se usa lo leído */ }),
  crlfDelay: Infinity,
});

try {
  for await (const line of lines) {
    if (!line || line.startsWith('PuzzleId')) continue;
    rows++;
    // PuzzleId,FEN,Moves,Rating,RatingDeviation,Popularity,NbPlays,Themes,GameUrl,OpeningTags
    const [id, fen, moves, rating, dev, pop, plays, themes] = line.split(',');
    const r = +rating, mv = moves?.split(' ') ?? [];
    if (!fen || r < MIN_RATING || r >= MAX_RATING) continue;
    if (+dev > 90 || +pop < 90 || +plays < 500) continue;
    // Moves[0] es la jugada del rival que arma el puzzle; después, la solución
    if (mv.length < 2 || mv.length > 7) continue;
    const tags = themes.split(' ').filter(t => THEMES.has(t));
    const main = tags.find(t => !PHASE.has(t)) ?? tags[0] ?? 'otro';
    const b = Math.floor(r / BUCKET) * BUCKET;
    const list = buckets.get(b) ?? [];
    const tk = `${b}|${main}`;
    if (list.length >= PER_BUCKET || (themeCount.get(tk) ?? 0) >= PER_THEME_IN_BUCKET) continue;
    list.push({ id, fen, moves: mv, rating: r, themes: tags });
    buckets.set(b, list);
    themeCount.set(tk, (themeCount.get(tk) ?? 0) + 1);
  }
} catch {
  // Fin abrupto del archivo comprimido: nos quedamos con lo que hay
}

const puzzles = [...buckets.keys()].sort((a, b) => a - b).flatMap(b => buckets.get(b));
writeFileSync(OUT, JSON.stringify(puzzles) + '\n');
console.log(`${rows} filas leídas → ${puzzles.length} puzzles en ${path.relative(process.cwd(), OUT)}`);
for (const b of [...buckets.keys()].sort((a, b) => a - b)) console.log(`  ${b}–${b + BUCKET - 1}: ${buckets.get(b).length}`);
