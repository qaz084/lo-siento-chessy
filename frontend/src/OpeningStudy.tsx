// ─── Sección "Aperturas": seguir una línea paso a paso con explicaciones ─────
import React, { useState, useMemo, useEffect, useCallback } from 'react';
import { Chessboard } from 'react-chessboard';
import { Chess, type Square } from 'chess.js';
import {
  ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight,
  Eye, EyeOff, HelpCircle, AlertTriangle,
} from 'lucide-react';
import { OPENINGS, type Opening } from './openings';
import { askCoach, sanitizeQuestion, type ChatMessage, type Color } from './api';
import { Collapsible, ChatPanel } from './ui';

interface Step {
  fen: string;          // posición DESPUÉS de la jugada
  san: string;
  from: Square;
  to: Square;
  color: Color;
  label: string;        // "3.Bc4" o "3...Bc5"
  explanation: string;
}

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

const NEXT_ARROW_COLOR  = 'rgba(201, 168, 76, 0.85)';
const LAST_MOVE_STYLE   = { background: 'rgba(201, 168, 76, 0.32)' };

const OpeningStudy: React.FC<{ coachId: string }> = ({ coachId }) => {
  const [openingId, setOpeningId] = useState(OPENINGS[0].id);
  const [step, setStep]           = useState(0);   // 0 = posición inicial
  const [showNext, setShowNext]   = useState(true);

  const [chatLog, setChatLog]         = useState<ChatMessage[]>([]);
  const [chatInput, setChatInput]     = useState('');
  const [loadingChat, setLoadingChat] = useState(false);

  const opening = OPENINGS.find(o => o.id === openingId) ?? OPENINGS[0];
  const { steps, error } = useMemo(() => buildSteps(opening), [opening]);

  const current = step > 0 ? steps[step - 1] : null;
  const next    = step < steps.length ? steps[step] : null;
  const fen     = current?.fen ?? START_FEN;

  const selectOpening = useCallback((id: string) => {
    if (id === openingId) return;
    setOpeningId(id);
    setStep(0);
    setChatLog([]);   // cada apertura tiene su propia conversación
    setChatInput('');
  }, [openingId]);

  const goTo = useCallback((s: number) => {
    setStep(Math.max(0, Math.min(steps.length, s)));
  }, [steps.length]);

  // Navegación con el teclado (←/→, Inicio/Fin), salvo mientras escribís
  useEffect(() => {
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
  }, [steps.length]);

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
  const arrows = useMemo<[Square, Square, string][]>(
    () => (showNext && next ? [[next.from, next.to, NEXT_ARROW_COLOR]] : []),
    [showNext, next],
  );
  const squareStyles = useMemo(
    () => (current ? { [current.from]: LAST_MOVE_STYLE, [current.to]: LAST_MOVE_STYLE } : {}),
    [current],
  );

  const whiteOpenings = OPENINGS.filter(o => o.side === 'w');
  const blackOpenings = OPENINGS.filter(o => o.side === 'b');
  const sideName = opening.side === 'w' ? 'blancas' : 'negras';

  return (
    <>
      <section className="board-section" aria-label="Tablero de la apertura">
        <div className="board-wrapper">
          <Chessboard
            position={fen}
            boardOrientation={opening.side === 'w' ? 'white' : 'black'}
            arePiecesDraggable={false}
            customArrows={arrows}
            customSquareStyles={squareStyles}
            customDarkSquareStyle={{ backgroundColor: '#334155' }}
            customLightSquareStyle={{ backgroundColor: '#94a3b8' }}
            animationDuration={220}
          />
        </div>
      </section>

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

      <aside className="side-panel" aria-label="Estudio de aperturas">
        {/* Selector */}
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
        </div>

        {/* Apertura elegida + jugada actual */}
        <Collapsible accentBorder className="collapsible--tall" title={
          <span className="opening-title">
            {opening.name}
            <span className="opening-title__eco">{opening.eco}</span>
          </span>
        }>
          <p className="opening-meta">
            La estudiás con <strong>{sideName}</strong>{opening.against ? <> · contra <strong>{opening.against}</strong></> : null}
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
            {!current && (
              <p className="move-explainer__hint">Avanzá con → o con los botones debajo del tablero.</p>
            )}
            {current && (
              <button className="btn-secondary move-explainer__ask" disabled={loadingChat}
                onClick={() => ask(`¿Por qué se juega ${current.label} en esta posición? ¿Qué pasa si no se juega?`)}>
                <HelpCircle size={13} aria-hidden="true" /> Preguntarle al coach por esta jugada
              </button>
            )}
          </div>

          {/* Lista de jugadas */}
          <ol className="move-list" aria-label="Jugadas de la línea">
            {steps.map((s, i) => (
              <li key={i} className="move-list__item">
                <button
                  className={[
                    'move-chip',
                    s.color === opening.side ? 'move-chip--mine' : '',
                    i + 1 === step ? 'move-chip--current' : '',
                    i + 1 > step ? 'move-chip--future' : '',
                  ].filter(Boolean).join(' ')}
                  aria-current={i + 1 === step ? 'step' : undefined}
                  onClick={() => goTo(i + 1)}>
                  {s.color === 'w' && <span className="move-chip__num">{Math.floor(i / 2) + 1}.</span>}
                  {s.san}
                </button>
              </li>
            ))}
          </ol>
        </Collapsible>

        <Collapsible title="Principios e ideas" defaultOpen={false}>
          <ul className="opening-ideas">
            {opening.ideas.map((idea, i) => <li key={i}>{idea}</li>)}
          </ul>
        </Collapsible>

        <ChatPanel
          log={chatLog} value={chatInput}
          onChange={setChatInput} onSend={() => ask(chatInput)} loading={loadingChat}
          emptyText={`Preguntale al coach sobre esta apertura: por qué se juega cada jugada, qué pasa si el rival se desvía, qué planes vienen después…`}
          placeholder="¿Por qué esta jugada? ¿Y si el rival juega…?"
        />
      </aside>
    </>
  );
};

export default OpeningStudy;
