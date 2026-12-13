// ─── Sección "Profilaxis": el rival también juega ────────────────────────────
//
// Cada ejercicio es una posición donde una jugada tentadora (una captura, un
// jaque) pierde por una respuesta del rival. Antes de mover hay que preguntarse
// qué quiere el rival y qué contesta a cada candidata.
//
// Niveles 1–4: primero se pide la amenaza del rival (movés una pieza SUYA como
//   si le tocara), después tu jugada.
// Niveles 5–9: directo a tu jugada; la amenaza queda como pista.
// Cada intento se corrige con la evaluación de Stockfish de todas las jugadas
// (ver prophylaxisData.ts). Si la jugada pierde, el tablero muestra cómo la castiga
// el rival y se vuelve a intentar. Un nivel se supera resolviendo la mayoría
// de sus ejercicios al primer intento y sin pistas, y eso abre el siguiente.
import React, { useState, useMemo, useEffect, useCallback } from 'react';
import { Chess, type Square } from 'chess.js';
import Board, { type BoardArrow, type PromotionPiece } from './Board';
import MoveInput from './MoveInput';
import {
  ShieldAlert, Lightbulb, RotateCcw, Check, X, Trophy, Lock, HelpCircle,
  ChevronRight, Eye, Swords, Target,
} from 'lucide-react';
import { askCoach, sanitizeQuestion, type ChatMessage, type Color } from './api';
import { Collapsible, ChatPanel } from './ui';
import { recordProphylaxisSolved } from './progress';
import {
  LEVELS, EXERCISES, exercisesOf, sideToMove, judge, solutions, lossText, rivalFen, playLine,
  numbered, refutationOutcome, loadProgress, saveProgress, record, toPass, cleanCount, isPassed,
  isUnlocked, currentLevel, nextExercise, toleranceCp, isGood, type Exercise, type Verdict, type BadVerdict, type LinePly,
  type Progress,
} from './prophylaxisData';

/** Hasta qué nivel se pide primero la amenaza del rival. */
const GUIDED_UNTIL = 4;
const REPLAY_MS = 900;

const THREAT_ARROW = 'rgba(239, 68, 68, 0.85)';
const TRAP_STYLE   = { background: 'rgba(239, 68, 68, 0.35)', boxShadow: 'inset 0 0 0 3px rgba(239, 68, 68, 0.8)' };
const HINT_STYLE   = { background: 'rgba(96, 165, 250, 0.45)', boxShadow: 'inset 0 0 0 3px rgba(96, 165, 250, 0.9)' };

const LEVEL_NAMES: Record<number, string> = {
  1: 'Primeros pasos', 2: 'Mirá sus capturas', 3: 'Jaques y dobles',
  4: 'Respuestas tranquilas', 5: 'Sin ayuda', 6: 'Una sola salida',
  7: 'Refutaciones largas', 8: 'Varias tentaciones', 9: 'Maestro',
};

type Phase =
  | { kind: 'threat'; wrong: string | null; found: boolean }
  | { kind: 'move' }
  | { kind: 'wrong'; verdict: BadVerdict; line: LinePly[]; shown: number }
  | { kind: 'solved'; verdict: Verdict; line: LinePly[]; shown: number; replay: 'none' | 'trap' };

const colorName = (c: Color) => (c === 'w' ? 'blancas' : 'negras');

const uciOf = (fen: string, san: string): { from: Square; to: Square } | null => {
  try {
    const m = new Chess(fen).move(san);
    return { from: m.from, to: m.to };
  } catch { return null; }
};

const Prophylaxis: React.FC<{ coachId: string }> = ({ coachId }) => {
  const [progress, setProgress] = useState<Progress>(loadProgress);
  const [level, setLevel]       = useState(() => currentLevel(loadProgress()));
  const [exId, setExId]         = useState(() => {
    const p = loadProgress();
    return (nextExercise(p, currentLevel(p)) ?? exercisesOf(currentLevel(p))[0]).id;
  });
  const ex: Exercise = EXERCISES.find(e => e.id === exId) ?? EXERCISES[0];
  const side   = sideToMove(ex.fen);
  const rival: Color = side === 'w' ? 'b' : 'w';
  const guided = !!ex.threat && ex.level <= GUIDED_UNTIL;

  const initialPhase = useCallback((e: Exercise): Phase =>
    (e.threat && e.level <= GUIDED_UNTIL ? { kind: 'threat', wrong: null, found: false } : { kind: 'move' }), []);

  const [phase, setPhase]         = useState<Phase>(() => initialPhase(ex));
  const [mistakes, setMistakes]   = useState(0);
  const [hints, setHints]         = useState(0);   // 1 = amenaza o trampa marcadas, 2 = pieza a mover
  const [threatShown, setThreatShown] = useState(false);
  const [levelUp, setLevelUp]     = useState<number | null>(null);

  const [chatLog, setChatLog]         = useState<ChatMessage[]>([]);
  const [chatInput, setChatInput]     = useState('');
  const [loadingChat, setLoadingChat] = useState(false);

  useEffect(() => { saveProgress(progress); }, [progress]);

  const openExercise = useCallback((e: Exercise) => {
    setExId(e.id);
    setPhase(initialPhase(e));
    setMistakes(0);
    setHints(0);
    setThreatShown(false);
    setLevelUp(null);
    setChatLog([]);
  }, [initialPhase]);

  const selectLevel = (lv: number) => {
    if (!isUnlocked(progress, lv)) return;
    setLevel(lv);
    openExercise(nextExercise(progress, lv) ?? exercisesOf(lv)[0]);
  };

  const goNext = () => {
    if (levelUp) { selectLevel(levelUp); return; }
    const list = exercisesOf(level);
    const next = nextExercise(progress, level, ex.id)
      ?? list[(list.findIndex(e => e.id === ex.id) + 1) % list.length];
    openExercise(next);
  };

  // ─── Repetición animada de una línea (refutación o trampa) ───
  const replaying = (phase.kind === 'wrong' || phase.kind === 'solved') && phase.shown < phase.line.length;
  useEffect(() => {
    if (!replaying) return;
    const t = setTimeout(() => setPhase(p =>
      (p.kind === 'wrong' || p.kind === 'solved') ? { ...p, shown: p.shown + 1 } : p), REPLAY_MS);
    return () => clearTimeout(t);
  }, [replaying, phase]);

  // ─── Jugadas en el tablero ───
  const onMove = useCallback((from: Square, to: Square, promotion?: PromotionPiece): boolean => {
    if (phase.kind === 'threat') {
      if (phase.found || !ex.threat) return false;
      const g = new Chess(rivalFen(ex.fen));
      let san: string;
      try { san = g.move({ from, to, promotion }).san; } catch { return false; }
      setPhase(ex.threat.moves.includes(san)
        ? { kind: 'threat', wrong: null, found: true }
        : { kind: 'threat', wrong: san, found: false });
      return false;   // la pieza vuelve: solo era una pregunta
    }
    if (phase.kind !== 'move') return false;

    const g = new Chess(ex.fen);
    let san: string;
    try { san = g.move({ from, to, promotion }).san; } catch { return false; }
    const verdict = judge(ex, san);
    if (!verdict) return false;

    if (isGood(verdict)) {
      const clean = mistakes === 0 && hints === 0 && !threatShown;
      const wasPassed = isPassed(progress, ex.level);
      const updated = record(progress, ex.id, clean ? 'clean' : 'solved');
      recordProphylaxisSolved();
      setProgress(updated);
      const idx = LEVELS.indexOf(ex.level);
      if (!wasPassed && isPassed(updated, ex.level) && idx < LEVELS.length - 1) setLevelUp(LEVELS[idx + 1]);
      setPhase({ kind: 'solved', verdict, line: playLine(ex.fen, [san]), shown: 1, replay: 'none' });
    } else {
      setMistakes(m => m + 1);
      setPhase({
        kind: 'wrong', verdict,
        line: playLine(ex.fen, [san, ...verdict.move.refutation.slice(0, 4)]),
        shown: 1,
      });
    }
    return true;
  }, [phase, ex, mistakes, hints, threatShown, progress]);

  const retry = () => setPhase({ kind: 'move' });

  const revealThreat = () => {
    setThreatShown(true);
    if (phase.kind === 'threat') setPhase({ kind: 'threat', wrong: null, found: true });
  };

  const giveHint = () => {
    if (hints === 0 && ex.threat && !threatShown) { setThreatShown(true); setHints(1); return; }
    setHints(h => Math.min(2, h + 1));
  };

  const showTrap = () => {
    const trap = ex.moves.find(m => m.san === ex.trap);
    if (!trap || phase.kind !== 'solved') return;
    setPhase({ ...phase, line: playLine(ex.fen, [trap.san, ...trap.refutation.slice(0, 4)]), shown: 1, replay: 'trap' });
  };

  // ─── Lo que muestra el tablero ───
  let boardFen = ex.fen;
  let lastMove: { from: string; to: string } | null = null;
  if (phase.kind === 'threat') boardFen = rivalFen(ex.fen);
  if (phase.kind === 'wrong' || phase.kind === 'solved') {
    const ply = phase.line[Math.min(phase.shown, phase.line.length) - 1];
    if (ply) { boardFen = ply.fen; lastMove = { from: ply.from, to: ply.to }; }
  }

  const threatMove = ex.threat ? uciOf(rivalFen(ex.fen), ex.threat.moves[0]) : null;
  const best = solutions(ex)[0];
  const bestMove = best ? uciOf(ex.fen, best.san) : null;
  const trapMove = uciOf(ex.fen, ex.trap);

  const arrows: BoardArrow[] = [];
  const squareStyles: Record<string, React.CSSProperties> = {};
  const showThreatArrow = threatMove && (
    (phase.kind === 'threat' && phase.found) || (phase.kind === 'move' && threatShown));
  if (showThreatArrow) arrows.push([threatMove.from, threatMove.to, THREAT_ARROW]);
  if (phase.kind === 'move' && hints >= 1 && !ex.threat && trapMove) {
    squareStyles[trapMove.from] = TRAP_STYLE;
    squareStyles[trapMove.to] = TRAP_STYLE;
  }
  if (phase.kind === 'move' && hints >= 2 && bestMove) squareStyles[bestMove.from] = HINT_STYLE;

  // ─── Coach ───
  const facts = useMemo(() => {
    const trap = ex.moves.find(m => m.san === ex.trap);
    const parts = [
      `Ejercicio de profilaxis ("el rival también juega"). Juegan ${colorName(side)}.`,
      ex.threat ? `Si fuera el turno del rival, jugaría ${numbered(rivalFen(ex.fen), ex.threat.line)}: esa es su amenaza.` : 'El rival no tiene una amenaza inmediata: el peligro está en lo que contesta a ciertas jugadas.',
      trap ? `La jugada tentadora ${ex.trap} pierde ${lossText(trap.loss)} según Stockfish por ${numbered(ex.fen, [trap.san, ...trap.refutation.slice(0, 4)])}.` : '',
    ];
    if (phase.kind === 'wrong') {
      parts.push(`El jugador probó ${phase.verdict.move.san}, que pierde ${lossText(phase.verdict.move.loss)}: el rival contesta ${numbered(ex.fen, [phase.verdict.move.san, ...phase.verdict.move.refutation.slice(0, 4)])}.`);
    }
    if (phase.kind === 'solved') {
      parts.push(`Ya lo resolvió con ${phase.verdict.move.san}. Jugadas buenas según Stockfish: ${solutions(ex).map(m => m.san).join(', ')}.`);
    } else {
      parts.push('Todavía NO lo resolvió: no le digas cuál es la jugada correcta, ayudalo a ver qué quiere el rival.');
    }
    return parts.filter(Boolean).join(' ');
  }, [ex, side, phase]);

  const ask = useCallback(async (rawQ: string) => {
    const q = sanitizeQuestion(rawQ);
    if (!q || loadingChat) return;
    const updated: ChatMessage[] = [...chatLog, { role: 'user', text: q }];
    setChatLog(updated);
    setChatInput('');
    setLoadingChat(true);
    const answer = await askCoach({
      fen: ex.fen, question: q, history: updated, coachId,
      playerColor: side, lastExplanation: facts,
      lastSuggestions: phase.kind === 'solved' ? solutions(ex).slice(0, 3).map(m => ({ san: m.san })) : [],
      lastThreatSuggestions: ex.threat ? ex.threat.moves.slice(0, 3).map(san => ({ san })) : [],
    });
    setChatLog(prev => [...prev, { role: 'coach', text: answer }]);
    setLoadingChat(false);
  }, [chatLog, loadingChat, ex, coachId, side, facts, phase.kind]);

  // ─── Paneles ───
  const levelExercises = exercisesOf(level);
  const exIndex = levelExercises.findIndex(e => e.id === ex.id) + 1;

  const statusCard = (() => {
    if (phase.kind === 'threat') {
      return (
        <div className={`practice-status${phase.wrong ? ' practice-status--wrong' : ''}`} role="status" aria-live="polite">
          {phase.found ? (
            <>
              <p className="practice-status__title">
                <span className="practice-status__ok"><Check size={15} aria-hidden="true" /> {threatShown ? 'Esta es' : 'Exacto'}</span>
                la amenaza del rival
              </p>
              <p className="practice-status__text">
                Si le tocara, jugaría <strong>{numbered(rivalFen(ex.fen), ex.threat!.line)}</strong>. Ahora sí: tu jugada.
                Cuidado con las capturas y los jaques: antes de jugarlos, mirá qué te contesta.
              </p>
              <div className="practice-status__actions">
                <button className="btn-primary" onClick={() => setPhase({ kind: 'move' })}>
                  Elegir mi jugada <ChevronRight size={14} aria-hidden="true" />
                </button>
              </div>
            </>
          ) : (
            <>
              <p className="practice-status__title">
                {phase.wrong
                  ? <><X size={16} aria-hidden="true" /> {phase.wrong} no es lo más peligroso. Buscá algo más fuerte.</>
                  : <><ShieldAlert size={16} aria-hidden="true" /> Paso 1: ¿qué quiere el rival?</>}
              </p>
              <p className="practice-status__text">
                Imaginá que le toca a {colorName(rival)}. Mové una pieza <strong>{rival === 'w' ? 'blanca' : 'negra'}</strong>: la jugada
                que más te molestaría.
              </p>
              <div className="practice-status__actions">
                <button className="btn-secondary" onClick={revealThreat}>
                  <Eye size={13} aria-hidden="true" /> Mostrame la amenaza
                </button>
              </div>
            </>
          )}
        </div>
      );
    }

    if (phase.kind === 'move') {
      return (
        <div className="practice-status" role="status" aria-live="polite">
          <p className="practice-status__title">
            <Swords size={16} aria-hidden="true" /> {guided ? 'Paso 2: tu jugada' : `Juegan ${colorName(side)}: tu jugada`}
          </p>
          <p className="practice-status__text">
            {hints >= 1 && !ex.threat
              ? <>Antes de jugar <strong>{ex.trap}</strong> (marcada en rojo), preguntate: ¿qué me contesta el rival?</>
              : threatShown && ex.threat
                ? <>La flecha roja es lo que quiere jugar el rival. Tu jugada tiene que tenerlo en cuenta.</>
                : <>Antes de mover, revisá cada candidata: ¿qué contesta el rival? Desconfiá de lo que parece gratis.</>}
            {hints >= 2 && <> La pieza que conviene mover está marcada en azul.</>}
          </p>
          <div className="practice-status__actions">
            <button className="btn-secondary" onClick={giveHint} disabled={hints >= 2}>
              <Lightbulb size={13} aria-hidden="true" />
              {hints === 0 ? (ex.threat && !threatShown ? 'Pista: ¿qué amenaza?' : 'Pista: ¿dónde está el peligro?')
                : hints === 1 ? 'Pista: qué pieza mover' : 'Sin más pistas'}
            </button>
          </div>
        </div>
      );
    }

    if (phase.kind === 'wrong') {
      const v = phase.verdict;
      const outcome = refutationOutcome(ex.fen, [v.move.san, ...v.move.refutation.slice(0, 4)]);
      const reply = v.move.refutation[0];
      return (
        <div className="practice-status practice-status--wrong" role="status" aria-live="polite">
          <p className="practice-status__title">
            <X size={16} aria-hidden="true" />
            {v.kind === 'blunder'
              ? (v.isTrap ? `${v.move.san}? Era la trampa: el rival también juega.` : `${v.move.san}? El rival también juega.`)
              : `${v.move.san} no pierde nada grave, pero hay algo mejor.`}
          </p>
          <p className="practice-status__text">
            {reply
              ? <>Después de {v.move.san} viene <strong>{reply}</strong>: {numbered(ex.fen, [v.move.san, ...v.move.refutation.slice(0, 4)])}
                {outcome ? <>, {outcome}.</> : '.'} </>
              : null}
            Perdés {lossText(v.move.loss)} respecto de la mejor jugada.
          </p>
          <div className="practice-status__actions">
            <button className="btn-primary" onClick={retry} disabled={replaying}>
              <RotateCcw size={13} aria-hidden="true" /> Volver a intentar
            </button>
            <button className="btn-secondary" disabled={loadingChat}
              onClick={() => ask(`Jugué ${v.move.san} y el rival contestó ${reply ?? '…'}. ¿Qué no vi? No me digas la jugada correcta.`)}>
              <HelpCircle size={13} aria-hidden="true" /> ¿Qué no vi?
            </button>
          </div>
        </div>
      );
    }

    // Resuelto
    const v = phase.verdict;
    const others = solutions(ex).filter(m => m.san !== v.move.san).map(m => m.san);
    const trap = ex.moves.find(m => m.san === ex.trap);
    const clean = mistakes === 0 && hints === 0 && !threatShown;
    return (
      <div className="practice-status practice-status--done" role="status" aria-live="polite">
        {levelUp && (
          <p className="practice-status__title prophylaxis-levelup">
            <Trophy size={16} aria-hidden="true" /> ¡Nivel {ex.level} superado! Se abrió el nivel {levelUp}.
          </p>
        )}
        <p className="practice-status__title">
          <span className="practice-status__ok"><Check size={15} aria-hidden="true" /> {v.move.san}</span>
          {v.kind === 'best' ? '¡La mejor jugada!' : 'Buena jugada: mantiene la posición.'}
        </p>
        <p className="practice-status__text">
          {clean ? 'Resuelto al primer intento y sin pistas.' : `Resuelto con ${mistakes} ${mistakes === 1 ? 'error' : 'errores'}${hints || threatShown ? ' y ayuda' : ''}: volvé a intentarlo más adelante para que cuente como limpio.`}
          {others.length > 0 && <> También servían: {others.join(', ')}.</>}
        </p>
        {trap && trap.san !== v.move.san && (
          <p className="practice-status__text">
            La tentación era <strong>{trap.san}</strong>: {numbered(ex.fen, [trap.san, ...trap.refutation.slice(0, 4)])}
            {(() => { const o = refutationOutcome(ex.fen, [trap.san, ...trap.refutation.slice(0, 4)]); return o ? `, ${o}.` : '.'; })()}
          </p>
        )}
        <div className="practice-status__actions">
          <button className="btn-primary" onClick={goNext} disabled={replaying}>
            {levelUp ? `Ir al nivel ${levelUp}` : 'Siguiente ejercicio'} <ChevronRight size={14} aria-hidden="true" />
          </button>
          {trap && trap.san !== v.move.san && (
            <button className="btn-secondary" onClick={showTrap} disabled={replaying}>
              <Eye size={13} aria-hidden="true" /> Ver la trampa en el tablero
            </button>
          )}
          <button className="btn-secondary" onClick={() => openExercise(ex)}>
            <RotateCcw size={13} aria-hidden="true" /> Repetir
          </button>
        </div>
      </div>
    );
  })();

  const levelPicker = (
    <div className="opening-picker">
      <div className="opening-picker__group">
        <p className="opening-picker__title">Niveles</p>
        <div className="prophylaxis-levels" role="radiogroup" aria-label="Nivel">
          {LEVELS.map(lv => {
            const open = isUnlocked(progress, lv);
            const passed = isPassed(progress, lv);
            return (
              <button key={lv} role="radio" aria-checked={lv === level} disabled={!open}
                className={['prophylaxis-level', lv === level ? 'prophylaxis-level--active' : '',
                  passed ? 'prophylaxis-level--passed' : '', !open ? 'prophylaxis-level--locked' : ''].filter(Boolean).join(' ')}
                title={open ? LEVEL_NAMES[lv] : `Se abre al superar el nivel ${lv - 1}`}
                onClick={() => selectLevel(lv)}>
                <span className="prophylaxis-level__num">
                  {!open ? <Lock size={11} aria-hidden="true" /> : passed ? <Check size={11} aria-hidden="true" /> : null}
                  {lv}
                </span>
                <span className="prophylaxis-level__count">{cleanCount(progress, lv)}/{exercisesOf(lv).length}</span>
              </button>
            );
          })}
        </div>
      </div>
      <p className="opening-meta">
        <strong>Nivel {level}: {LEVEL_NAMES[level] ?? ''}.</strong> Para superarlo, resolvé {toPass(level)} de {levelExercises.length} ejercicios
        al primer intento y sin pistas ({cleanCount(progress, level)} hasta ahora).
        {level > GUIDED_UNTIL ? ' Desde este nivel no se pide la amenaza: tenés que verla solo.' : ''}
      </p>
      <div className="prophylaxis-dots" aria-label="Ejercicios del nivel">
        {levelExercises.map((e, i) => (
          <button key={e.id}
            className={['prophylaxis-dot', progress[e.id] ? `prophylaxis-dot--${progress[e.id]}` : '', e.id === ex.id ? 'prophylaxis-dot--current' : ''].filter(Boolean).join(' ')}
            aria-label={`Ejercicio ${i + 1}${progress[e.id] === 'clean' ? ', resuelto limpio' : progress[e.id] ? ', resuelto con ayuda' : ''}`}
            aria-current={e.id === ex.id ? 'step' : undefined}
            onClick={() => openExercise(e)}>
            {i + 1}
          </button>
        ))}
      </div>
    </div>
  );

  return (
    <>
      <section className="board-section" aria-label="Tablero del ejercicio">
        <Board
          fen={boardFen}
          orientation={side}
          movable={phase.kind === 'threat' ? (phase.found ? null : rival) : phase.kind === 'move' ? side : null}
          onMove={onMove}
          arrows={arrows}
          squareStyles={squareStyles}
          lastMove={lastMove}
          animationDuration={220}
        />
      </section>

      <nav className="board-controls" aria-label="Ejercicio">
        <button onClick={() => openExercise(ex)} className="btn-icon" aria-label="Reiniciar el ejercicio" title="Reiniciar">
          <RotateCcw size={18} aria-hidden="true" />
        </button>
        <span className="board-controls__step" aria-live="polite" aria-atomic="true">
          Nivel {ex.level} · {exIndex}/{levelExercises.length}
        </span>
        <span className="practice-score" aria-label={`${mistakes} errores, ${hints} pistas`}>
          <X size={13} aria-hidden="true" /> {mistakes}
          <Lightbulb size={13} aria-hidden="true" /> {hints + (threatShown && hints === 0 ? 1 : 0)}
        </span>
        <MoveInput />
      </nav>

      <aside className="study-picker" aria-label="Elegir nivel">
        {levelPicker}
      </aside>

      <aside className="side-panel study-panel" aria-label="Ejercicio de profilaxis">
        {statusCard}

        <Collapsible accentBorder className="collapsible--tall" title={
          <span className="opening-title"><Target size={14} aria-hidden="true" /> El rival también juega</span>
        } defaultOpen={false}>
          <div className="move-explainer">
            <p className="move-explainer__text">
              La profilaxis es pensar en el plan del rival antes que en el propio. En cada posición hay una jugada que
              tienta (una captura, un jaque) y que pierde por una respuesta que no se ve a primera vista.
            </p>
            <p className="move-explainer__text">
              Antes de mover: 1) ¿qué quiere jugar el rival? 2) Para cada candidata, ¿qué me contesta? 3) Elegí la
              que no le deja nada. Tolerancia de este nivel: hasta {lossText(toleranceCp(ex.level))} peor que la mejor.
            </p>
            <p className="move-explainer__hint">
              Las jugadas se corrigen con la evaluación de Stockfish de todas las jugadas posibles.
            </p>
          </div>
        </Collapsible>

        <ChatPanel
          log={chatLog} value={chatInput}
          onChange={setChatInput} onSend={() => ask(chatInput)} loading={loadingChat}
          emptyText="Preguntale al coach qué quiere el rival en esta posición o por qué una jugada no sirve. No te va a decir la solución."
          placeholder="¿Qué amenaza el rival? ¿Por qué no puedo comer?"
        />
      </aside>
    </>
  );
};

export default Prophylaxis;
