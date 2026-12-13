// ─── Sección "Puzzles": táctica a tu nivel, explicada por tu coach ───────────
//
// Los puzzles salen de la base de Lichess (dominio público, CC0), muestreados
// por scripts/build-puzzles.mjs. Cada uno arranca con la jugada del rival que
// crea la oportunidad; después tenés que encontrar la línea entera. Resolverlo
// sin ayuda suma rating de puzzles; equivocarte, pedir pista o ver la solución
// cuenta como no resuelto. Al terminar, el coach explica la idea (con la
// solución verificada en el servidor, para que no invente).
import React, { useState, useMemo, useEffect, useCallback, useRef } from 'react';
import { Chess, type Square } from 'chess.js';
import Board, { type PromotionPiece } from './Board';
import MoveInput from './MoveInput';
import {
  Puzzle as PuzzleIcon, Lightbulb, Eye, ChevronRight, Check, X, HelpCircle, Sparkles, TrendingUp, TrendingDown,
} from 'lucide-react';
import { askCoach, sanitizeQuestion, type ChatMessage, type Color } from './api';
import { ChatPanel } from './ui';
import { useProgress, getProgress, recordPuzzle } from './progress';
import PUZZLES from './puzzles.json';
import { actorsFor } from './speakMove';

interface PuzzleData { id: string; fen: string; moves: string[]; rating: number; themes: string[]; }

const THEME_NAMES: Record<string, string> = {
  fork: 'Ataque doble', pin: 'Clavada', skewer: 'Enfilada', discoveredAttack: 'Ataque a la descubierta',
  doubleCheck: 'Jaque doble', hangingPiece: 'Pieza colgada', trappedPiece: 'Pieza atrapada',
  deflection: 'Desviación', attraction: 'Atracción', clearance: 'Despeje', interference: 'Interferencia',
  intermezzo: 'Jugada intermedia', sacrifice: 'Sacrificio', xRayAttack: 'Rayos X',
  capturingDefender: 'Eliminar al defensor', backRankMate: 'Mate del pasillo', smotheredMate: 'Mate ahogado',
  mateIn1: 'Mate en 1', mateIn2: 'Mate en 2', mateIn3: 'Mate en 3', mate: 'Mate',
  promotion: 'Coronación', advancedPawn: 'Peón avanzado', quietMove: 'Jugada tranquila',
  defensiveMove: 'Jugada defensiva', exposedKing: 'Rey expuesto', kingsideAttack: 'Ataque al enroque',
  queensideAttack: 'Ataque en el flanco de dama', zugzwang: 'Zugzwang',
  endgame: 'Final', opening: 'Apertura', middlegame: 'Medio juego',
};

const RIVAL_DELAY_MS = 550;
const HINT_STYLE = { background: 'color-mix(in srgb, var(--c-info) 45%, transparent)', boxShadow: 'inset 0 0 0 3px var(--c-info)' };

const ALL = PUZZLES as PuzzleData[];

/** Un puzzle cerca de tu rating que no hayas visto hace poco. */
function pickPuzzle(rating: number, seen: string[], avoid?: string): PuzzleData {
  const recent = new Set(seen);
  for (const width of [100, 200, 350, 600, 3000]) {
    const pool = ALL.filter(p => Math.abs(p.rating - rating) <= width && !recent.has(p.id) && p.id !== avoid);
    if (pool.length >= 3 || width === 3000) {
      if (pool.length) return pool[Math.floor(Math.random() * pool.length)];
    }
  }
  // Viste todos: cualquiera menos el actual
  const rest = ALL.filter(p => p.id !== avoid);
  return rest[Math.floor(Math.random() * rest.length)];
}

const uci = (m: string) => ({ from: m.slice(0, 2) as Square, to: m.slice(2, 4) as Square, promotion: m[4] });

/** FEN después de las primeras `n` jugadas del puzzle. */
function fenAt(p: PuzzleData, n: number): string {
  const g = new Chess(p.fen);
  for (const m of p.moves.slice(0, n)) g.move(uci(m));
  return g.fen();
}

/** La solución (tus jugadas y las del rival) en SAN, desde tu primera jugada. */
function solutionSan(p: PuzzleData): string[] {
  const g = new Chess(fenAt(p, 1));
  return p.moves.slice(1).map(m => g.move(uci(m)).san);
}

type Status = 'intro' | 'solving' | 'solved' | 'failed';

const Puzzles: React.FC<{ coachId: string }> = ({ coachId }) => {
  const progress = useProgress();
  const [puzzle, setPuzzle] = useState<PuzzleData>(() => pickPuzzle(getProgress().puzzleRating, getProgress().puzzleSeen));
  const [ply, setPly]       = useState(0);            // jugadas del puzzle ya hechas
  const [status, setStatus] = useState<Status>('intro');
  const [assisted, setAssisted] = useState(false);    // error, pista o solución: ya no suma
  const [hint, setHint]     = useState(false);
  const [wrong, setWrong]   = useState<string | null>(null);
  const [revealing, setRevealing] = useState(false);
  const [delta, setDelta]   = useState<number | null>(null);
  const recordedRef = useRef(false);

  const [chatLog, setChatLog]         = useState<ChatMessage[]>([]);
  const [chatInput, setChatInput]     = useState('');
  const [loadingChat, setLoadingChat] = useState(false);

  const fen      = useMemo(() => fenAt(puzzle, ply), [puzzle, ply]);
  const startFen = useMemo(() => fenAt(puzzle, 1), [puzzle]);
  const me: Color = startFen.split(' ')[1] === 'b' ? 'b' : 'w';
  const myTurn   = status === 'solving' && ply < puzzle.moves.length && ply % 2 === 1 && !revealing;
  const finished = status === 'solved' || status === 'failed';
  const solution = useMemo(() => solutionSan(puzzle), [puzzle]);
  const themes   = puzzle.themes.map(t => THEME_NAMES[t]).filter(Boolean);

  /** Registra el resultado una sola vez por puzzle. */
  const record = useCallback((solved: boolean) => {
    if (recordedRef.current) return;
    recordedRef.current = true;
    setDelta(recordPuzzle(puzzle.id, puzzle.rating, solved));
  }, [puzzle]);

  const markAssisted = useCallback(() => {
    setAssisted(true);
    record(false);
  }, [record]);

  // La jugada del rival (la que arma el puzzle y sus respuestas) sale sola
  useEffect(() => {
    const rivalPending = (status === 'intro' && ply === 0) || (status === 'solving' && ply % 2 === 0 && ply < puzzle.moves.length);
    if (!rivalPending && !revealing) return;
    if (revealing && ply >= puzzle.moves.length) return;
    const t = setTimeout(() => {
      setPly(n => n + 1);
      if (status === 'intro') setStatus('solving');
    }, ply === 0 ? 700 : revealing ? 800 : RIVAL_DELAY_MS);
    return () => clearTimeout(t);
  }, [status, ply, puzzle, revealing]);

  // Fin de la solución mostrada
  useEffect(() => {
    if (!revealing || ply < puzzle.moves.length) return;
    const t = setTimeout(() => { setRevealing(false); setStatus('failed'); }, 0);
    return () => clearTimeout(t);
  }, [revealing, ply, puzzle]);

  const onMove = useCallback((from: Square, to: Square, promotion?: PromotionPiece): boolean => {
    if (!myTurn) return false;
    const g = new Chess(fen);
    let played;
    try { played = g.move({ from, to, promotion }); } catch { return false; }
    const expected = puzzle.moves[ply];
    const isExpected = `${played.from}${played.to}${played.promotion ?? ''}` === expected;
    // Como en Lichess: cualquier mate también vale
    if (isExpected || g.isCheckmate()) {
      setWrong(null);
      setHint(false);
      if (g.isCheckmate() || ply + 1 >= puzzle.moves.length) {
        // Si fue otro mate, la "jugada" que queda en el tablero es la tuya
        if (!isExpected) setPuzzle(p => ({ ...p, moves: [...p.moves.slice(0, ply), `${played.from}${played.to}${played.promotion ?? ''}`] }));
        setPly(ply + 1);
        setStatus('solved');
        record(!assisted);
      } else {
        setPly(ply + 1);
      }
      return true;
    }
    setWrong(played.san);
    markAssisted();
    return false;
  }, [myTurn, fen, puzzle, ply, assisted, record, markAssisted]);

  const giveHint = useCallback(() => {
    setHint(true);
    markAssisted();
  }, [markAssisted]);

  const reveal = useCallback(() => {
    markAssisted();
    setHint(false);
    setWrong(null);
    setRevealing(true);
  }, [markAssisted]);

  const nextPuzzle = useCallback(() => {
    const s = getProgress();
    setPuzzle(pickPuzzle(s.puzzleRating, s.puzzleSeen, puzzle.id));
    setPly(0);
    setStatus('intro');
    setAssisted(false);
    setHint(false);
    setWrong(null);
    setRevealing(false);
    setDelta(null);
    recordedRef.current = false;
    setChatLog([]);
    setChatInput('');
  }, [puzzle.id]);

  const ask = useCallback(async (raw: string, asHint = false) => {
    const q = sanitizeQuestion(raw);
    if (!q || loadingChat) return;
    if (asHint && !finished) markAssisted();
    const updated: ChatMessage[] = [...chatLog, { role: 'user', text: q }];
    setChatLog(updated);
    setChatInput('');
    setLoadingChat(true);
    const answer = await askCoach({
      fen: startFen,
      question: q,
      history: updated,
      coachId,
      lastExplanation: finished
        ? (status === 'solved' && !assisted ? 'El jugador lo resolvió solo.' : 'El jugador ya vio la solución.')
        : 'El jugador todavía NO lo resolvió: no le digas la solución.',
      puzzle: { solution, themes },
    });
    setChatLog(prev => [...prev, { role: 'coach', text: answer }]);
    setLoadingChat(false);
  }, [loadingChat, chatLog, startFen, coachId, finished, status, assisted, solution, themes, markAssisted]);

  // ─── Tablero ───────────────────────────────────────────────────────────────
  const next = ply < puzzle.moves.length ? uci(puzzle.moves[ply]) : null;
  const squareStyles = useMemo(() => {
    const st: Record<string, React.CSSProperties> = {};
    if (hint && myTurn && next) st[next.from] = HINT_STYLE;
    return st;
  }, [hint, myTurn, next]);
  const last = ply > 0 ? uci(puzzle.moves[ply - 1]) : null;

  const numbered = solution.map((san, i) => {
    const startNo = Number(startFen.split(' ')[5]);
    const n = startNo + Math.floor((i + (me === 'b' ? 1 : 0)) / 2);
    const mine = i % 2 === 0;
    return (mine && me === 'w') || (!mine && me === 'b') ? `${n}.${san}` : (i === 0 ? `${n}...${san}` : san);
  }).join(' ');

  return (
    <>
      <section className="board-section" aria-label="Tablero del puzzle">
        <Board
          fen={fen}
          orientation={me}
          movable={myTurn ? me : null}
          onMove={onMove}
          squareStyles={squareStyles}
          lastMove={last && { from: last.from, to: last.to }}
          animationDuration={220}
          actors={actorsFor(me, 'rival')}
        />
      </section>
      <nav className="board-controls" aria-label="Puzzle">
        <span className="board-controls__step">
          <PuzzleIcon size={14} aria-hidden="true" /> Tu rating de puzzles: <strong>{progress.puzzleRating}</strong>
        </span>
        <MoveInput />
      </nav>

      <aside className="study-picker" aria-label="Sobre el puzzle">
        <div className="opening-picker puzzle-info">
          <p className="opening-picker__title">Puzzle</p>
          <p className="puzzle-info__rating">Dificultad ~{finished ? puzzle.rating : '?'}</p>
          {finished && themes.length > 0 && (
            <div className="puzzle-info__themes">
              {themes.map(t => <span key={t} className="puzzle-theme">{t}</span>)}
            </div>
          )}
          <p className="puzzle-info__hint">
            Resolverlo sin ayuda suma rating. Equivocarte, pedir pista o ver la solución cuenta como no resuelto.
            {progress.puzzleAttempts > 0 && <> Llevás {progress.puzzleAttempts} intentados.</>}
          </p>
          <p className="puzzle-info__credit">
            Puzzles de la base abierta de <a href="https://database.lichess.org/#puzzles" target="_blank" rel="noreferrer">Lichess</a> (CC0).
          </p>
        </div>
      </aside>

      <aside className="side-panel study-panel" aria-label="Resolver el puzzle">
        <div className={`practice-status${status === 'solved' ? ' practice-status--done' : wrong || status === 'failed' ? ' practice-status--wrong' : ''}`}
          role="status" aria-live="polite">
          {status === 'intro' ? (
            <p className="practice-status__title">Mirá la jugada del rival…</p>
          ) : finished ? (
            <>
              <p className="practice-status__title">
                {status === 'solved' && !assisted
                  ? <><Check size={16} aria-hidden="true" /> ¡Resuelto!</>
                  : status === 'solved'
                  ? <><Check size={16} aria-hidden="true" /> Llegaste, con ayuda.</>
                  : <><X size={16} aria-hidden="true" /> Esta era la solución.</>}
                {delta !== null && (
                  <span className={`puzzle-delta${delta >= 0 ? ' puzzle-delta--up' : ' puzzle-delta--down'}`}>
                    {delta >= 0 ? <TrendingUp size={13} aria-hidden="true" /> : <TrendingDown size={13} aria-hidden="true" />}
                    {delta >= 0 ? `+${delta}` : delta}
                  </span>
                )}
              </p>
              <p className="practice-status__text puzzle-solution">{numbered}</p>
              <div className="practice-status__actions">
                <button className="btn-primary" onClick={nextPuzzle}>
                  Siguiente puzzle <ChevronRight size={14} aria-hidden="true" />
                </button>
                <button className="btn-secondary" disabled={loadingChat}
                  onClick={() => ask('¿Cuál es la idea de este puzzle? Explicame por qué funciona la solución.')}>
                  <Sparkles size={13} aria-hidden="true" /> Que me lo explique el coach
                </button>
              </div>
            </>
          ) : revealing ? (
            <p className="practice-status__title"><Eye size={16} aria-hidden="true" /> Mirá la solución…</p>
          ) : (
            <>
              <p className="practice-status__title">
                {wrong
                  ? <><X size={16} aria-hidden="true" /> {wrong} no es. Probá otra vez.</>
                  : ply > 1
                  ? <><Check size={16} aria-hidden="true" /> Bien. Seguí: ¿cómo continúa?</>
                  : <>Juegan {me === 'w' ? 'blancas' : 'negras'}: encontrá la mejor jugada.</>}
              </p>
              <div className="practice-status__actions">
                <button className="btn-secondary" onClick={giveHint} disabled={hint}>
                  <Lightbulb size={13} aria-hidden="true" /> Qué pieza mover
                </button>
                <button className="btn-secondary" disabled={loadingChat}
                  onClick={() => ask('Sin decirme la solución, ¿qué tengo que mirar en esta posición?', true)}>
                  <HelpCircle size={13} aria-hidden="true" /> Pedile una idea al coach
                </button>
                <button className="btn-secondary" onClick={reveal}>
                  <Eye size={13} aria-hidden="true" /> Ver la solución
                </button>
              </div>
            </>
          )}
        </div>

        <ChatPanel
          log={chatLog} value={chatInput}
          onChange={setChatInput} onSend={() => ask(chatInput, !finished)} loading={loadingChat}
          emptyText={finished
            ? 'Preguntale al coach por qué funciona, qué pasaba con otra jugada o cómo reconocer el patrón.'
            : 'Si te trabás, pedile una idea al coach (no te va a decir la solución, pero cuenta como ayuda).'}
          placeholder={finished ? '¿Por qué funciona? ¿Y si el rival…?' : '¿Qué tengo que mirar?'}
        />
      </aside>
    </>
  );
};

export default Puzzles;
