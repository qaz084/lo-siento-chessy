// ─── Sección "Aperturas": estudiar una línea paso a paso, o practicarla ──────
//
// Estudiar: recorrés la línea con explicaciones (flechas, teclado, lista).
// Practicar: movés vos las piezas de tu color y el rival responde solo según
//   la línea. Si te desviás, la pieza vuelve y podés pedir pistas o
//   preguntarle al coach qué principio estás olvidando.
import React, { useState, useMemo, useEffect, useCallback } from 'react';
import { Chess, type Square } from 'chess.js';
import Board, { type BoardArrow, type PromotionPiece } from './Board';
import {
  ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight,
  Eye, EyeOff, HelpCircle, AlertTriangle, RotateCcw, Lightbulb,
  BookOpen, Dumbbell, Check, X, Trophy,
} from 'lucide-react';
import { OPENINGS, type Opening } from './openings';
import { askCoach, sanitizeQuestion, type ChatMessage, type Color } from './api';
import { Collapsible, ChatPanel } from './ui';
import { WIDE_QUERY, useMediaQuery } from './layout';

interface Step {
  fen: string;          // posición DESPUÉS de la jugada
  san: string;
  from: Square;
  to: Square;
  color: Color;
  label: string;        // "3.Bc4" o "3...Bc5"
  explanation: string;
}

type Mode = 'study' | 'practice';

/** Resultado de tu último intento en modo práctica. */
type Feedback =
  | { kind: 'none' }
  | { kind: 'correct'; label: string }
  | { kind: 'wrong'; san: string };

const START_FEN = new Chess().fen();

/** Reproduce la línea con chess.js. Si una jugada es ilegal, corta ahí y avisa. */
function buildSteps(opening: Opening): { steps: Step[]; error: string | null } {
  const game = new Chess();
  const steps: Step[] = [];
  for (const [i, m] of opening.moves.entries()) {
    try {
      const mv = game.move(m.san);
      const n = Math.floor(i / 2) + 1;
      steps.push({
        fen: game.fen(),
        san: mv.san,
        from: mv.from,
        to: mv.to,
        color: mv.color,
        label: mv.color === 'w' ? `${n}.${mv.san}` : `${n}...${mv.san}`,
        explanation: m.explanation,
      });
    } catch {
      return { steps, error: `La jugada ${i + 1} ("${m.san}") no es legal: la línea se muestra hasta ahí.` };
    }
  }
  return { steps, error: null };
}

const NEXT_ARROW_COLOR = 'rgba(201, 168, 76, 0.85)';
const HINT_STYLE      = { background: 'rgba(96, 165, 250, 0.45)', boxShadow: 'inset 0 0 0 3px rgba(96, 165, 250, 0.9)' };
const RIVAL_DELAY_MS   = 700;

const OpeningStudy: React.FC<{ coachId: string }> = ({ coachId }) => {
  const [openingId, setOpeningId] = useState(OPENINGS[0].id);
  const [mode, setMode]           = useState<Mode>('study');
  const [step, setStep]           = useState(0);   // jugadas ya hechas (0 = posición inicial)
  const [showNext, setShowNext]   = useState(true);

  // Modo práctica
  const [feedback, setFeedback]   = useState<Feedback>({ kind: 'none' });
  const [hintLevel, setHintLevel] = useState(0);   // 0 = sin pista, 1 = pieza, 2 = flecha
  const [mistakes, setMistakes]   = useState(0);
  const [hintsUsed, setHintsUsed] = useState(0);

  const [chatLog, setChatLog]         = useState<ChatMessage[]>([]);
  const [chatInput, setChatInput]     = useState('');
  const [loadingChat, setLoadingChat] = useState(false);

  const opening = OPENINGS.find(o => o.id === openingId) ?? OPENINGS[0];
  const { steps, error } = useMemo(() => buildSteps(opening), [opening]);

  const current = step > 0 ? steps[step - 1] : null;
  const next    = step < steps.length ? steps[step] : null;
  const fen     = current?.fen ?? START_FEN;

  const practicing = mode === 'practice';
  const myTurn     = practicing && next !== null && next.color === opening.side;
  const rivalTurn  = practicing && next !== null && next.color !== opening.side;
  const finished   = practicing && step === steps.length && steps.length > 0;

  /** Vuelve al inicio de la línea y borra el progreso de la práctica. */
  const restart = useCallback(() => {
    setStep(0);
    setFeedback({ kind: 'none' });
    setHintLevel(0);
    setMistakes(0);
    setHintsUsed(0);
  }, []);

  const selectOpening = useCallback((id: string) => {
    if (id === openingId) return;
    setOpeningId(id);
    restart();
    setChatLog([]);   // cada apertura tiene su propia conversación
    setChatInput('');
  }, [openingId, restart]);

  const selectMode = useCallback((m: Mode) => {
    if (m === mode) return;
    setMode(m);
    restart();
  }, [mode, restart]);

  const goTo = useCallback((s: number) => {
    setStep(Math.max(0, Math.min(steps.length, s)));
  }, [steps.length]);

  // Estudiar: navegación con el teclado (←/→, Inicio/Fin), salvo mientras escribís
  useEffect(() => {
    if (mode !== 'study') return;
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)) return;
      if (e.key === 'ArrowRight') { e.preventDefault(); setStep(s => Math.min(steps.length, s + 1)); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); setStep(s => Math.max(0, s - 1)); }
      else if (e.key === 'Home') { e.preventDefault(); setStep(0); }
      else if (e.key === 'End') { e.preventDefault(); setStep(steps.length); }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [mode, steps.length]);

  // Practicar: el rival juega solo su jugada de la línea, tras una pausa breve
  useEffect(() => {
    if (!rivalTurn) return;
    const timer = setTimeout(() => setStep(s => s + 1), RIVAL_DELAY_MS);
    return () => clearTimeout(timer);
  }, [rivalTurn, step]);

  // Practicar: tu intento. Si coincide con la línea avanza; si no, la pieza vuelve.
  const onMove = useCallback((from: Square, to: Square, promotion?: PromotionPiece): boolean => {
    if (!myTurn || !next) return false;
    const game = new Chess(fen);

    let san: string;
    try {
      san = game.move({ from, to, promotion }).san;
    } catch {
      return false; // ilegal: no cuenta como error
    }

    if (san === next.san) {
      setStep(s => s + 1);
      setFeedback({ kind: 'correct', label: next.label });
      setHintLevel(0);
      return true;
    }
    setMistakes(m => m + 1);
    setFeedback({ kind: 'wrong', san });
    return false;
  }, [myTurn, next, fen]);

  const giveHint = useCallback(() => {
    setHintLevel(l => Math.min(2, l + 1));
    setHintsUsed(h => h + 1);
  }, []);

  // ─── Chat con el coach ─────────────────────────────────────────────────────
  const ask = useCallback(async (raw: string) => {
    const q = sanitizeQuestion(raw);
    if (!q || loadingChat) return;
    const updated: ChatMessage[] = [...chatLog, { role: 'user', text: q }];
    setChatLog(updated);
    setChatInput('');
    setLoadingChat(true);
    const answer = await askCoach({
      fen,
      question: q,
      history: updated,
      coachId,
      moves: steps.slice(0, step).map(s => s.san),
      lastExplanation: current?.explanation ?? opening.summary,
      opening: { name: opening.name, side: opening.side, line: steps.map(s => s.san) },
    });
    setChatLog(prev => [...prev, { role: 'coach', text: answer }]);
    setLoadingChat(false);
  }, [chatLog, loadingChat, fen, coachId, steps, step, current, opening]);

  // ─── Tablero ───────────────────────────────────────────────────────────────
  const arrows = useMemo<BoardArrow[]>(() => {
    if (!next) return [];
    const visible = practicing ? (myTurn && hintLevel >= 2) : showNext;
    return visible ? [[next.from, next.to, NEXT_ARROW_COLOR]] : [];
  }, [next, practicing, myTurn, hintLevel, showNext]);

  const squareStyles = useMemo(() => {
    const styles: Record<string, React.CSSProperties> = {};
    if (myTurn && next && hintLevel >= 1) styles[next.from] = HINT_STYLE;
    return styles;
  }, [myTurn, next, hintLevel]);
  const lastMove = useMemo(() => current && { from: current.from, to: current.to }, [current]);

  const whiteOpenings = OPENINGS.filter(o => o.side === 'w');
  const blackOpenings = OPENINGS.filter(o => o.side === 'b');
  const sideName = opening.side === 'w' ? 'blancas' : 'negras';
  // En práctica no se muestran las jugadas que vienen (serían la respuesta)
  const visibleSteps = practicing ? steps.slice(0, step) : steps;
  // De a pares (1. e4 e5) para mostrarlas en columnas
  const pairs: { n: number; w?: number; b?: number }[] = [];
  visibleSteps.forEach((s, i) => {
    if (s.color === 'w' || pairs.length === 0) pairs.push({ n: Math.floor(i / 2) + 1 });
    pairs[pairs.length - 1][s.color] = i;
  });
  // Pantalla ancha: selector e ideas en una columna a la izquierda del tablero
  const wide = useMediaQuery(WIDE_QUERY);

  const moveChip = (i: number | undefined) => {
    if (i === undefined) return <span />;
    const s = visibleSteps[i];
    return (
      <button
        className={[
          'move-chip',
          s.color === opening.side ? 'move-chip--mine' : '',
          i + 1 === step ? 'move-chip--current' : '',
          i + 1 > step ? 'move-chip--future' : '',
        ].filter(Boolean).join(' ')}
        aria-current={i + 1 === step ? 'step' : undefined}
        disabled={practicing}
        onClick={() => goTo(i + 1)}>
        {s.san}
      </button>
    );
  };

  const ideasPanel = (
    <Collapsible title="Principios e ideas" defaultOpen={wide}>
      <ul className="opening-ideas">
        {opening.ideas.map((idea, i) => <li key={i}>{idea}</li>)}
      </ul>
    </Collapsible>
  );

  return (
    <>
      <section className="board-section" aria-label="Tablero de la apertura">
        <Board
          fen={fen}
          orientation={opening.side}
          movable={myTurn ? opening.side : null}
          onMove={onMove}
          arrows={arrows}
          squareStyles={squareStyles}
          lastMove={lastMove}
          animationDuration={220}
        />
      </section>

      {practicing ? (
        <nav className="board-controls" aria-label="Controles de la práctica">
          <button onClick={restart} className="btn-icon" aria-label="Reiniciar la práctica" title="Reiniciar">
            <RotateCcw size={18} aria-hidden="true" />
          </button>
          <span className="board-controls__step" aria-live="polite" aria-atomic="true">
            {step} / {steps.length}
          </span>
          <span className="practice-score" aria-label={`${mistakes} errores, ${hintsUsed} pistas`}>
            <X size={13} aria-hidden="true" /> {mistakes}
            <Lightbulb size={13} aria-hidden="true" /> {hintsUsed}
          </span>
        </nav>
      ) : (
        <nav className="board-controls" aria-label="Navegar la apertura">
          <button onClick={() => goTo(0)} disabled={step === 0} className="btn-icon" aria-label="Ir al inicio">
            <ChevronsLeft size={18} aria-hidden="true" />
          </button>
          <button onClick={() => goTo(step - 1)} disabled={step === 0} className="btn-icon" aria-label="Jugada anterior">
            <ChevronLeft size={20} aria-hidden="true" />
          </button>
          <span className="board-controls__step" aria-live="polite" aria-atomic="true">
            {step === 0 ? 'Inicio' : `${step} / ${steps.length}`}
          </span>
          <button onClick={() => goTo(step + 1)} disabled={step === steps.length} className="btn-icon" aria-label="Jugada siguiente">
            <ChevronRight size={20} aria-hidden="true" />
          </button>
          <button onClick={() => goTo(steps.length)} disabled={step === steps.length} className="btn-icon" aria-label="Ir al final">
            <ChevronsRight size={18} aria-hidden="true" />
          </button>
          <button onClick={() => setShowNext(v => !v)} className="btn-icon"
            aria-pressed={showNext} aria-label={showNext ? 'Ocultar la flecha de la próxima jugada' : 'Mostrar la flecha de la próxima jugada'}
            title={showNext ? 'Ocultar próxima jugada' : 'Mostrar próxima jugada'}>
            {showNext ? <Eye size={17} aria-hidden="true" /> : <EyeOff size={17} aria-hidden="true" />}
          </button>
        </nav>
      )}

      <aside className="study-picker" aria-label="Elegir apertura">
        {/* Selector de apertura + modo */}
        <div className="opening-picker">
          {([['Con blancas', whiteOpenings], ['Con negras', blackOpenings]] as const).map(([title, list]) => (
            <div key={title} className="opening-picker__group">
              <p className="opening-picker__title">{title}</p>
              <div className="opening-picker__list" role="radiogroup" aria-label={`Aperturas ${title.toLowerCase()}`}>
                {list.map(o => (
                  <button key={o.id} role="radio" aria-checked={o.id === opening.id}
                    className={`opening-chip${o.id === opening.id ? ' opening-chip--active' : ''}`}
                    onClick={() => selectOpening(o.id)}>
                    {o.name.replace(/^(Apertura|Defensa) /, '')}
                    {o.against && <span className="opening-chip__against">vs {o.against}</span>}
                  </button>
                ))}
              </div>
            </div>
          ))}

          <div className="mode-switch" role="radiogroup" aria-label="Modo">
            <button role="radio" aria-checked={mode === 'study'}
              className={`mode-switch__option${mode === 'study' ? ' mode-switch__option--active' : ''}`}
              onClick={() => selectMode('study')}>
              <BookOpen size={14} aria-hidden="true" /> Estudiar
            </button>
            <button role="radio" aria-checked={mode === 'practice'}
              className={`mode-switch__option${mode === 'practice' ? ' mode-switch__option--active' : ''}`}
              onClick={() => selectMode('practice')}>
              <Dumbbell size={14} aria-hidden="true" /> Practicar
            </button>
          </div>
        </div>
        {wide && ideasPanel}
      </aside>

      <aside className="side-panel study-panel" aria-label="Estudio de aperturas">
        {/* Estado de la práctica */}
        {practicing && (
          <div className={`practice-status${finished ? ' practice-status--done' : feedback.kind === 'wrong' && myTurn ? ' practice-status--wrong' : ''}`}
            role="status" aria-live="polite">
            {finished ? (
              <>
                <p className="practice-status__title"><Trophy size={16} aria-hidden="true" /> ¡Completaste la línea!</p>
                <p className="practice-status__text">
                  {mistakes === 0 && hintsUsed === 0
                    ? 'Perfecto: sin errores y sin pistas.'
                    : `Errores: ${mistakes} · Pistas: ${hintsUsed}. Repetila hasta hacerla sin ayuda.`}
                </p>
                <div className="practice-status__actions">
                  <button className="btn-secondary" onClick={restart}><RotateCcw size={13} aria-hidden="true" /> Repetir</button>
                  <button className="btn-secondary" onClick={() => selectMode('study')}><BookOpen size={13} aria-hidden="true" /> Volver a estudiar</button>
                </div>
              </>
            ) : myTurn ? (
              <>
                {feedback.kind === 'wrong' ? (
                  <p className="practice-status__title">
                    <X size={16} aria-hidden="true" /> {feedback.san} no es la jugada de la línea. Probá otra vez.
                  </p>
                ) : (
                  <p className="practice-status__title">
                    {feedback.kind === 'correct' && <span className="practice-status__ok"><Check size={15} aria-hidden="true" /> {feedback.label}</span>}
                    Tu turno: ¿qué jugarías?
                  </p>
                )}
                <div className="practice-status__actions">
                  <button className="btn-secondary" onClick={giveHint} disabled={hintLevel >= 2}>
                    <Lightbulb size={13} aria-hidden="true" />
                    {hintLevel === 0 ? 'Pista: qué pieza mover' : hintLevel === 1 ? 'Mostrar la jugada' : 'Jugada a la vista'}
                  </button>
                  {feedback.kind === 'wrong' && (
                    <button className="btn-secondary" disabled={loadingChat}
                      onClick={() => ask(
                        `Practicando esta apertura, acá jugué ${feedback.san} y no es la jugada de la línea. ` +
                        `¿Por qué ${feedback.san} no es lo mejor? No me digas cuál es la correcta: decime qué principio o idea estoy olvidando.`,
                      )}>
                      <HelpCircle size={13} aria-hidden="true" /> ¿Por qué no {feedback.san}?
                    </button>
                  )}
                </div>
              </>
            ) : (
              <p className="practice-status__title">
                {feedback.kind === 'correct' && <span className="practice-status__ok"><Check size={15} aria-hidden="true" /> {feedback.label}</span>}
                El rival está por jugar…
              </p>
            )}
          </div>
        )}

        {/* Apertura elegida + jugada actual */}
        <Collapsible accentBorder className="collapsible--tall" title={
          <span className="opening-title">
            {opening.name}
            <span className="opening-title__eco">{opening.eco}</span>
          </span>
        }>
          <p className="opening-meta">
            La {practicing ? 'practicás' : 'estudiás'} con <strong>{sideName}</strong>
            {opening.against ? <> · contra <strong>{opening.against}</strong></> : null}
          </p>

          {error && (
            <p className="opening-error" role="alert">
              <AlertTriangle size={13} aria-hidden="true" /> {error}
            </p>
          )}

          <div className={`move-explainer${current && current.color === opening.side ? ' move-explainer--mine' : ''}`}
            aria-live="polite">
            <p className="move-explainer__label">
              {current
                ? <>{current.label} <span className="move-explainer__who">{current.color === opening.side ? 'tu jugada' : 'el rival'}</span></>
                : 'Posición inicial'}
            </p>
            <p className="move-explainer__text">
              {current ? current.explanation : opening.summary}
            </p>
            {!current && !practicing && (
              <p className="move-explainer__hint">Avanzá con → o con los botones debajo del tablero.</p>
            )}
            {!current && practicing && opening.side === 'w' && (
              <p className="move-explainer__hint">Empezás vos: arrastrá la pieza que jugarías.</p>
            )}
            {current && (
              <button className="btn-secondary move-explainer__ask" disabled={loadingChat}
                onClick={() => ask(`¿Por qué se juega ${current.label} en esta posición? ¿Qué pasa si no se juega?`)}>
                <HelpCircle size={13} aria-hidden="true" /> Preguntarle al coach por esta jugada
              </button>
            )}
          </div>

          {/* Lista de jugadas en columnas (en práctica, solo las ya jugadas) */}
          {pairs.length > 0 && (
            <ol className="line-moves" aria-label="Jugadas de la línea">
              {pairs.map(pr => (
                <li key={pr.n} className="line-moves__pair">
                  <span className="line-moves__num">{pr.n}.</span>
                  {moveChip(pr.w)}
                  {moveChip(pr.b)}
                </li>
              ))}
            </ol>
          )}
        </Collapsible>

        {!wide && ideasPanel}

        <ChatPanel
          log={chatLog} value={chatInput}
          onChange={setChatInput} onSend={() => ask(chatInput)} loading={loadingChat}
          emptyText="Preguntale al coach sobre esta apertura: por qué se juega cada jugada, qué pasa si el rival se desvía, qué planes vienen después…"
          placeholder="¿Por qué esta jugada? ¿Y si el rival juega…?"
        />
      </aside>
    </>
  );
};

export default OpeningStudy;
