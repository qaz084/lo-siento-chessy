// ─── Aperturas → Repasar: las jugadas que fallaste vuelven, espaciadas ───────
//
// Cada jugada que erraste (o en la que pediste pista) practicando queda como
// una tarjeta. Acá aparece la posición de antes de esa jugada y tenés que
// encontrarla. Acertar a la primera la pasa a la caja siguiente (se vuelve a
// preguntar en 1, 3, 7, 16 y 35 días); errar la devuelve al principio y,
// en esta misma tanda, te la vuelve a preguntar al final.
import React, { useState, useMemo, useCallback, useEffect, useRef } from 'react';
import { Chess, type Square } from 'chess.js';
import Board, { type BoardArrow, type PromotionPiece } from './Board';
import MoveInput from './MoveInput';
import { actorsFor } from './speakMove';
import { Check, X, Lightbulb, Eye, ChevronRight, Repeat, Trophy, HelpCircle, CalendarClock } from 'lucide-react';
import { OPENINGS } from './openings';
import { lineOf, buildSteps, START_FEN, MAIN_LINE } from './openingLines';
import {
  useProgress, getProgress, dueReviews, reviewHit, reviewMiss, recordReviewSession, type ReviewCard,
} from './progress';
import { askCoach, sanitizeQuestion, type ChatMessage } from './api';
import { ChatPanel } from './ui';

const NEXT_ARROW_COLOR = 'rgba(201, 168, 76, 0.85)';
const HINT_STYLE = { background: 'rgba(96, 165, 250, 0.45)', boxShadow: 'inset 0 0 0 3px rgba(96, 165, 250, 0.9)' };
/** Una tanda corta: mejor varias por día que una eterna. */
const SESSION_SIZE = 12;
/** Desde cuántas tarjetas la tanda cuenta para la racha. */
const MIN_FOR_STREAK = 3;

/** La tarjeta, ya resuelta contra los datos (null si la apertura o la jugada ya no existen). */
function resolve(card: ReviewCard) {
  const opening = OPENINGS.find(o => o.id === card.openingId);
  if (!opening) return null;
  const line = lineOf(opening, card.lineId);
  if (line.id !== card.lineId) return null;
  const { steps } = buildSteps(line.moves);
  const expected = steps[card.ply];
  if (!expected || expected.color !== opening.side) return null;
  return { card, opening, line, steps, expected, fen: card.ply > 0 ? steps[card.ply - 1].fen : START_FEN };
}

const keyOf = (c: ReviewCard) => `${c.openingId}|${c.lineId}|${c.ply}`;

const OpeningReview: React.FC<{ coachId: string; modeSwitch: React.ReactNode }> = ({ coachId, modeSwitch }) => {
  const progress = useProgress();
  // La tanda se arma al entrar: no cambia mientras la hacés
  const [queue, setQueue] = useState<ReviewCard[]>(() =>
    dueReviews(getProgress()).filter(c => resolve(c)).slice(0, SESSION_SIZE));
  const [idx, setIdx]           = useState(0);
  const [failed, setFailed]     = useState(false);   // esta tarjeta ya tuvo error, pista o respuesta
  const [hint, setHint]         = useState(0);       // 0 nada, 1 pieza, 2 jugada
  const [solved, setSolved]     = useState(false);
  const [wrongSan, setWrongSan] = useState<string | null>(null);
  const [requeued, setRequeued] = useState<Set<string>>(() => new Set());
  const [firstTry, setFirstTry] = useState(0);
  const [missedKeys, setMissedKeys] = useState<Set<string>>(() => new Set());

  const [chatLog, setChatLog]         = useState<ChatMessage[]>([]);
  const [chatInput, setChatInput]     = useState('');
  const [loadingChat, setLoadingChat] = useState(false);

  const cur = useMemo(() => (idx < queue.length ? resolve(queue[idx]) : null), [queue, idx]);
  const done = queue.length > 0 && idx >= queue.length;
  const uniqueCards = useMemo(() => new Set(queue.map(keyOf)).size, [queue]);

  // Tanda terminada: cuenta para la racha (una sola vez)
  const recorded = useRef(false);
  useEffect(() => {
    if (!done || recorded.current || uniqueCards < MIN_FOR_STREAK) return;
    recorded.current = true;
    recordReviewSession(missedKeys.size === 0);
  }, [done, uniqueCards, missedKeys]);

  const markFailed = useCallback(() => {
    if (!cur) return;
    setFailed(true);
    reviewMiss(cur.card.openingId, cur.card.lineId, cur.card.ply);
    setMissedKeys(prev => new Set(prev).add(keyOf(cur.card)));
  }, [cur]);

  const onMove = useCallback((from: Square, to: Square, promotion?: PromotionPiece): boolean => {
    if (!cur || solved) return false;
    let san: string;
    try {
      san = new Chess(cur.fen).move({ from, to, promotion }).san;
    } catch {
      return false;
    }
    if (san === cur.expected.san) {
      setSolved(true);
      setWrongSan(null);
      if (!failed) {
        reviewHit(cur.card.openingId, cur.card.lineId, cur.card.ply);
        setFirstTry(n => n + 1);
      }
      return true;
    }
    setWrongSan(san);
    if (!failed) markFailed();
    return false;
  }, [cur, solved, failed, markFailed]);

  const giveHint = useCallback(() => {
    setHint(h => Math.min(2, h + 1));
    if (!failed) markFailed();
  }, [failed, markFailed]);

  const next = useCallback(() => {
    if (!cur) return;
    // La que fallaste vuelve al final de la tanda (una vez)
    const k = keyOf(cur.card);
    if (failed && !requeued.has(k)) {
      setQueue(q => [...q, cur.card]);
      setRequeued(prev => new Set(prev).add(k));
    }
    setIdx(i => i + 1);
    setFailed(false);
    setHint(0);
    setSolved(false);
    setWrongSan(null);
    setChatLog([]);
  }, [cur, failed, requeued]);

  const restartSession = useCallback(() => {
    setQueue(dueReviews(getProgress()).filter(c => resolve(c)).slice(0, SESSION_SIZE));
    setIdx(0);
    setFailed(false);
    setHint(0);
    setSolved(false);
    setWrongSan(null);
    setRequeued(new Set());
    setFirstTry(0);
    setMissedKeys(new Set());
    recorded.current = false;
  }, []);

  const ask = useCallback(async (raw: string) => {
    const q = sanitizeQuestion(raw);
    if (!q || loadingChat || !cur) return;
    const updated: ChatMessage[] = [...chatLog, { role: 'user', text: q }];
    setChatLog(updated);
    setChatInput('');
    setLoadingChat(true);
    const answer = await askCoach({
      fen: cur.fen,
      question: q,
      history: updated,
      coachId,
      moves: cur.steps.slice(0, cur.card.ply).map(s => s.san),
      lastExplanation: solved
        ? `La jugada de la línea acá es ${cur.expected.label}: ${cur.expected.explanation}`
        : 'El jugador está repasando esta posición y todavía no encontró la jugada: no se la digas, dale una pista conceptual.',
      opening: {
        name: cur.line.id === MAIN_LINE ? cur.opening.name : `${cur.opening.name}, variante ${cur.line.name}`,
        side: cur.opening.side, line: cur.steps.map(s => s.san),
      },
    });
    setChatLog(prev => [...prev, { role: 'coach', text: answer }]);
    setLoadingChat(false);
  }, [chatLog, loadingChat, cur, coachId, solved]);

  const arrows = useMemo<BoardArrow[]>(() =>
    cur && hint >= 2 && !solved ? [[cur.expected.from, cur.expected.to, NEXT_ARROW_COLOR]] : [],
  [cur, hint, solved]);
  const squareStyles = useMemo(() => {
    const st: Record<string, React.CSSProperties> = {};
    if (cur && hint >= 1 && !solved) st[cur.expected.from] = HINT_STYLE;
    return st;
  }, [cur, hint, solved]);
  const shown = cur ? (solved ? cur.expected : cur.card.ply > 0 ? cur.steps[cur.card.ply - 1] : null) : null;

  // Cuándo vuelve la próxima, para el estado vacío
  const upcoming = Object.values(progress.reviews).map(c => c.due).sort()[0];

  const sidePanel = !cur ? (
    <div className={`practice-status${done ? ' practice-status--done' : ''}`} role="status">
      {done ? (
        <>
          <p className="practice-status__title"><Trophy size={16} aria-hidden="true" /> ¡Tanda terminada!</p>
          <p className="practice-status__text">
            {firstTry} de {uniqueCards} a la primera.{' '}
            {missedKeys.size > 0
              ? 'Las que fallaste vuelven a aparecer mañana.'
              : 'Las vas a volver a ver más adelante, cada vez más espaciadas.'}
          </p>
          {dueReviews(progress).length > 0 && (
            <div className="practice-status__actions">
              <button className="btn-secondary" onClick={restartSession}><Repeat size={13} aria-hidden="true" /> Otra tanda</button>
            </div>
          )}
        </>
      ) : (
        <>
          <p className="practice-status__title"><Check size={16} aria-hidden="true" /> No tenés jugadas para repasar</p>
          <p className="practice-status__text">
            Cuando practicás una apertura y fallás una jugada (o pedís pista), queda guardada acá. Te la volvemos a
            preguntar hoy, mañana, en 3 días, en una semana… hasta que la sepas sin pensar.
          </p>
          {upcoming && (
            <p className="practice-status__text">
              <CalendarClock size={13} aria-hidden="true" /> Próximo repaso: {upcoming.split('-').reverse().join('/')}.
            </p>
          )}
        </>
      )}
    </div>
  ) : (
    <>
      <div className={`practice-status${solved ? ' practice-status--done' : wrongSan ? ' practice-status--wrong' : ''}`}
        role="status" aria-live="polite">
        <p className="review-card__where">
          {cur.opening.name}{cur.line.id !== MAIN_LINE && <> · {cur.line.name}</>}
          <span className="review-card__count">{Math.min(idx + 1, queue.length)} / {queue.length}</span>
        </p>
        {solved ? (
          <>
            <p className="practice-status__title">
              <span className="practice-status__ok"><Check size={15} aria-hidden="true" /> {cur.expected.label}</span>
              {failed ? 'Ahí está. La vas a volver a ver.' : '¡A la primera!'}
            </p>
            <p className="practice-status__text">{cur.expected.explanation}</p>
            <div className="practice-status__actions">
              <button className="btn-primary" onClick={next}>
                {idx + 1 < queue.length || failed ? 'Siguiente' : 'Terminar'} <ChevronRight size={14} aria-hidden="true" />
              </button>
            </div>
          </>
        ) : (
          <>
            <p className="practice-status__title">
              {wrongSan
                ? <><X size={16} aria-hidden="true" /> {wrongSan} no es la jugada de la línea. Probá otra vez.</>
                : <>Jugás con {cur.opening.side === 'w' ? 'blancas' : 'negras'}: ¿qué va acá?</>}
            </p>
            {cur.card.ply > 0 && (
              <p className="practice-status__text review-card__moves">
                {cur.steps.slice(0, cur.card.ply).map(s => s.label).join(' ')}
              </p>
            )}
            <div className="practice-status__actions">
              <button className="btn-secondary" onClick={giveHint} disabled={hint >= 2}>
                {hint === 0 ? <><Lightbulb size={13} aria-hidden="true" /> Qué pieza mover</> : <><Eye size={13} aria-hidden="true" /> Mostrar la jugada</>}
              </button>
              <button className="btn-secondary" disabled={loadingChat}
                onClick={() => ask('Estoy repasando esta apertura y no me sale la jugada. Sin decirme cuál es, ¿qué idea o principio tengo que tener en cuenta acá?')}>
                <HelpCircle size={13} aria-hidden="true" /> Pedile una idea al coach
              </button>
            </div>
          </>
        )}
      </div>
      <ChatPanel
        log={chatLog} value={chatInput}
        onChange={setChatInput} onSend={() => ask(chatInput)} loading={loadingChat}
        emptyText="Si no te acordás por qué se juega, preguntale al coach."
        placeholder="¿Por qué esta jugada?"
      />
    </>
  );

  return (
    <>
      <section className="board-section" aria-label="Tablero del repaso">
        <Board
          fen={cur ? (solved ? cur.expected.fen : cur.fen) : START_FEN}
          orientation={cur?.opening.side ?? 'w'}
          movable={cur && !solved ? cur.opening.side : null}
          onMove={onMove}
          arrows={arrows}
          squareStyles={squareStyles}
          lastMove={shown && { from: shown.from, to: shown.to }}
          animationDuration={220}
          actors={actorsFor(cur?.opening.side ?? null, 'rival')}
        />
      </section>
      <nav className="board-controls" aria-label="Repaso">
        <span className="board-controls__step">
          {cur ? `Repaso ${Math.min(idx + 1, queue.length)} / ${queue.length}` : 'Repaso'}
        </span>
        <MoveInput />
      </nav>
      <aside className="study-picker" aria-label="Modo">
        <div className="opening-picker">{modeSwitch}</div>
      </aside>
      <aside className="side-panel study-panel" aria-label="Repaso de aperturas">
        {sidePanel}
      </aside>
    </>
  );
};

export default OpeningReview;
