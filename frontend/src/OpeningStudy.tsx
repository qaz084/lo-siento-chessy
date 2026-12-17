// ─── Sección "Aperturas": estudiar una línea paso a paso, o practicarla ──────
//
// Estudiar: recorrés la línea con explicaciones (flechas, teclado, lista).
// Variantes (al estudiar): movés cualquier pieza y, si no es la jugada de la
//   línea, se abre una variante desde ahí. El motor sugiere las mejores
//   jugadas con flechas y un botón te devuelve a la línea principal.
// Practicar: movés vos las piezas de tu color y el rival responde solo según
//   la línea. Si te desviás, la pieza vuelve y podés pedir pistas o
//   preguntarle al coach qué principio estás olvidando. Con "Al azar", el
//   rival elige una de sus variantes y tenés que saber contestarla.
// Repasar: las jugadas que fallaste vuelven, espaciadas (Leitner).
import React, { useState, useMemo, useEffect, useCallback } from 'react';
import { Chess, type Square } from 'chess.js';
import Board, { type BoardArrow, type PromotionPiece } from './Board';
import MoveInput from './MoveInput';
import { actorsFor } from './speakMove';
import {
  ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight,
  Eye, EyeOff, HelpCircle, AlertTriangle, RotateCcw, Lightbulb,
  BookOpen, Dumbbell, Check, X, Trophy, GitBranch, CornerUpLeft, Cpu, Loader2, Flag,
  Shuffle, Repeat, ChevronDown,
} from 'lucide-react';
import { OPENINGS } from './openings';
import { linesOf, lineOf, masteryKey, myPliesByKey, buildSteps, START_FEN, MAIN_LINE } from './openingLines';
import {
  useProgress, openingMastery, recordOpeningMove, recordOpeningLine, reviewMiss, reviewHit, dueReviews,
} from './progress';
import OpeningReview from './OpeningReview';
import { API_URL, askCoach, sanitizeQuestion, type ChatMessage, type Color } from './api';
import { Collapsible, ChatPanel, RichText } from './ui';
import { useT } from './i18n';
import { TWO_COLUMNS_QUERY, WIDE_QUERY, useMediaQuery } from './layout';
import { formatScoreForSide } from './score';


type Mode = 'study' | 'practice' | 'review';
/** Línea elegida: la principal, una variante, o (practicando) al azar. */
const RANDOM_LINE = 'random';

/** Jugada de una variante (fuera de la línea principal). */
interface VarMove { fen: string; san: string; from: Square; to: Square; color: Color; label: string; }

/** Variante abierta: sale de la línea después de `branch` jugadas. */
interface Variation { branch: number; moves: VarMove[]; cursor: number; }

interface EngineMove { uci: string; san: string; score: string; }

/** Etiqueta "6.e4" / "6...Nc6" para la jugada número `ply` (0 = la primera). */
const plyLabel = (ply: number, san: string) =>
  `${Math.floor(ply / 2) + 1}${ply % 2 === 0 ? '.' : '...'}${san}`;


/**
 * Mejores jugadas del motor para `fen` (null = apagado). Guarda lo ya
 * analizado: volver a una posición de la variante no repite el pedido.
 */
function useEngineMoves(fen: string | null) {
  const [results, setResults] = useState<Record<string, EngineMove[] | 'error'>>({});
  const known = fen ? results[fen] : undefined;
  useEffect(() => {
    if (!fen || known !== undefined) return;
    const ctrl = new AbortController();
    fetch(`${API_URL}/analyze`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fen }), signal: ctrl.signal,
    })
      .then(r => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then(d => setResults(prev => ({ ...prev, [fen]: Array.isArray(d?.suggestions) ? d.suggestions : [] })))
      .catch(err => { if (err?.name !== 'AbortError') setResults(prev => ({ ...prev, [fen]: 'error' })); });
    return () => ctrl.abort();
  }, [fen, known]);
  return {
    moves: Array.isArray(known) ? known : [],
    loading: !!fen && known === undefined,
    error: known === 'error',
  };
}

/** Resultado de tu último intento en modo práctica. */
type Feedback =
  | { kind: 'none' }
  | { kind: 'correct'; label: string }
  | { kind: 'wrong'; san: string };



const HINT_STYLE      = { background: 'color-mix(in srgb, var(--c-info) 45%, transparent)', boxShadow: 'inset 0 0 0 3px var(--c-info)' };
const RIVAL_DELAY_MS   = 700;

const OpeningStudy: React.FC<{ coachId: string }> = ({ coachId }) => {
  const { t } = useT();
  // Celular (una columna): qué estudiás va arriba del tablero, en una barra que
  // se despliega; la consigna de la práctica, pegada abajo del tablero
  const stacked = !useMediaQuery(TWO_COLUMNS_QUERY);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [openingId, setOpeningId] = useState(OPENINGS[0].id);
  const [mode, setMode]           = useState<Mode>('study');
  const [step, setStep]           = useState(0);   // jugadas ya hechas (0 = posición inicial)
  const [showNext, setShowNext]   = useState(true);
  const [variation, setVariation] = useState<Variation | null>(null);
  const [lineSel, setLineSel]     = useState<string>(MAIN_LINE);
  const [lineId, setLineId]       = useState<string>(MAIN_LINE);

  // Modo práctica
  const [feedback, setFeedback]   = useState<Feedback>({ kind: 'none' });
  const [hintLevel, setHintLevel] = useState(0);   // 0 = sin pista, 1 = pieza, 2 = flecha
  const [mistakes, setMistakes]   = useState(0);
  const [hintsUsed, setHintsUsed] = useState(0);
  // Esta jugada ya tuvo un error o una pista: no cuenta como dominada
  const [stepMissed, setStepMissed] = useState(false);
  const progress = useProgress();

  const [chatLog, setChatLog]         = useState<ChatMessage[]>([]);
  const [chatInput, setChatInput]     = useState('');
  const [loadingChat, setLoadingChat] = useState(false);

  const opening = OPENINGS.find(o => o.id === openingId) ?? OPENINGS[0];
  const lines   = useMemo(() => linesOf(opening), [opening]);
  const line    = useMemo(() => lineOf(opening, lineId), [opening, lineId]);
  const { steps, error } = useMemo(() => buildSteps(line.moves), [line]);
  const dueCount = dueReviews(progress).length;

  const current = step > 0 ? steps[step - 1] : null;
  const next    = step < steps.length ? steps[step] : null;
  const fen     = current?.fen ?? START_FEN;

  // Variante: posición que se ve y jugadas hasta ahí (línea + variante)
  const inVar     = mode === 'study' && variation !== null;
  const branchFen = variation ? (variation.branch > 0 ? steps[variation.branch - 1].fen : START_FEN) : fen;
  const varMove   = variation && variation.cursor > 0 ? variation.moves[variation.cursor - 1] : null;
  const viewFen   = inVar ? (varMove?.fen ?? branchFen) : fen;
  const lineNextAtBranch = variation ? steps[variation.branch] ?? null : null;
  const engine    = useEngineMoves(inVar ? viewFen : null);

  const practicing = mode === 'practice';
  const myTurn     = practicing && next !== null && next.color === opening.side;
  const rivalTurn  = practicing && next !== null && next.color !== opening.side;
  const finished   = practicing && step === steps.length && steps.length > 0;
  const atLineEnd  = !inVar && step === steps.length && steps.length > 0;

  /**
   * Vuelve al inicio de la línea y borra el progreso de la práctica. Con "Al
   * azar", el rival elige de nuevo qué variante jugar.
   */
  const restart = useCallback((sel: string = lineSel, id: string = openingId, m: Mode = mode) => {
    const all = linesOf(OPENINGS.find(o => o.id === id) ?? OPENINGS[0]);
    if (sel === RANDOM_LINE && m === 'practice') setLineId(all[Math.floor(Math.random() * all.length)].id);
    else setLineId(all.some(l => l.id === sel) ? sel : MAIN_LINE);
    setStep(0);
    setVariation(null);
    setFeedback({ kind: 'none' });
    setHintLevel(0);
    setMistakes(0);
    setHintsUsed(0);
    setStepMissed(false);
  }, [lineSel, openingId, mode]);

  const selectOpening = useCallback((id: string) => {
    if (id === openingId) return;
    setOpeningId(id);
    // Al cambiar de apertura se vuelve a la principal (salvo "Al azar")
    const sel = lineSel === RANDOM_LINE ? RANDOM_LINE : MAIN_LINE;
    setLineSel(sel);
    restart(sel, id);
    setChatLog([]);   // cada apertura tiene su propia conversación
    setChatInput('');
  }, [openingId, lineSel, restart]);

  const selectMode = useCallback((m: Mode) => {
    if (m === mode) return;
    setMode(m);
    // "Al azar" es solo para practicar
    const sel = m !== 'practice' && lineSel === RANDOM_LINE ? MAIN_LINE : lineSel;
    setLineSel(sel);
    restart(sel, openingId, m);
  }, [mode, lineSel, openingId, restart]);

  const selectLine = useCallback((sel: string) => {
    setLineSel(sel);
    restart(sel);
  }, [restart]);

  // Ir a una jugada de la línea principal (cierra la variante, si había)
  const goTo = useCallback((s: number) => {
    setVariation(null);
    setStep(Math.max(0, Math.min(steps.length, s)));
  }, [steps.length]);

  /** Moverse dentro de la variante (0 = el punto donde sale de la línea). */
  const varGoTo = useCallback((c: number) => {
    setVariation(v => (v ? { ...v, cursor: Math.max(0, Math.min(v.moves.length, c)) } : v));
  }, []);

  /** Vuelve a la línea principal, en el punto donde salió la variante. */
  const backToLine = useCallback(() => {
    if (variation) setStep(variation.branch);
    setVariation(null);
  }, [variation]);

  /**
   * Estudiar: una jugada en el tablero. Si es la de la línea, avanza; si no,
   * abre (o continúa) una variante desde la posición que se está viendo.
   */
  const studyMove = useCallback((san: string, from: Square, to: Square, after: Chess) => {
    const v = variation;
    // En la línea (o al principio de la variante) y es la jugada de la línea: seguir la línea
    const atLine = !v || v.cursor === 0;
    const lineStep = v ? v.branch : step;
    if (atLine && steps[lineStep]?.san === san) {
      setVariation(null);
      setStep(lineStep + 1);
      return;
    }
    const branch = v ? v.branch : step;
    const kept = v ? v.moves.slice(0, v.cursor) : [];
    const ply = branch + kept.length;
    const move: VarMove = {
      fen: after.fen(), san, from, to, color: ply % 2 === 0 ? 'w' : 'b', label: plyLabel(ply, san),
    };
    setVariation({ branch, moves: [...kept, move], cursor: kept.length + 1 });
  }, [variation, step, steps]);

  /** Jugar una sugerencia del motor (UCI) en la variante. */
  const playEngine = useCallback((uci: string) => {
    const g = new Chess(viewFen);
    try {
      const m = g.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] ?? 'q' });
      studyMove(m.san, m.from, m.to, g);
    } catch { /* la posición cambió: se ignora */ }
  }, [viewFen, studyMove]);

  // Estudiar: navegación con el teclado (←/→, Inicio/Fin), salvo mientras escribís
  // (dentro de una variante, las flechas recorren la variante)
  useEffect(() => {
    if (mode !== 'study') return;
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)) return;
      // Dentro de la grilla del tablero (o de un diálogo) las flechas son de ella
      if (el?.closest('[role="grid"], [role="dialog"]')) return;
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      const keys: Record<string, (n: number, max: number) => number> = {
        ArrowRight: (n, max) => Math.min(max, n + 1),
        ArrowLeft: n => Math.max(0, n - 1),
        Home: () => 0,
        End: (_n, max) => max,
      };
      const f = keys[e.key];
      if (!f) return;
      e.preventDefault();
      if (variation) varGoTo(f(variation.cursor, variation.moves.length));
      else setStep(s => f(s, steps.length));
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [mode, steps.length, variation, varGoTo]);

  // Practicar: el rival juega solo su jugada de la línea, tras una pausa breve
  useEffect(() => {
    if (!rivalTurn) return;
    const timer = setTimeout(() => setStep(s => s + 1), RIVAL_DELAY_MS);
    return () => clearTimeout(timer);
  }, [rivalTurn, step]);

  // Practicar: tu intento. Si coincide con la línea avanza; si no, la pieza vuelve.
  const onMove = useCallback((from: Square, to: Square, promotion?: PromotionPiece): boolean => {
    if (mode === 'study') {
      const g = new Chess(viewFen);
      try {
        const m = g.move({ from, to, promotion });
        studyMove(m.san, m.from, m.to, g);
        return true;
      } catch {
        return false;
      }
    }
    if (!myTurn || !next) return false;
    const game = new Chess(fen);

    let san: string;
    try {
      san = game.move({ from, to, promotion }).san;
    } catch {
      return false; // ilegal: no cuenta como error
    }

    const mk = masteryKey(opening.id, line, step);
    if (san === next.san) {
      const clean = !stepMissed && hintLevel === 0;
      recordOpeningMove(mk, step, clean);
      if (clean) reviewHit(opening.id, line.id, step);
      setStepMissed(false);
      setStep(s => s + 1);
      setFeedback({ kind: 'correct', label: next.label });
      setHintLevel(0);
      return true;
    }
    setMistakes(m => m + 1);
    setStepMissed(true);
    recordOpeningMove(mk, step, false);
    reviewMiss(opening.id, line.id, step);
    setFeedback({ kind: 'wrong', san });
    return false;
  }, [mode, viewFen, studyMove, myTurn, next, fen, opening.id, line, step, stepMissed, hintLevel]);

  const giveHint = useCallback(() => {
    setHintLevel(l => Math.min(2, l + 1));
    setHintsUsed(h => h + 1);
    setStepMissed(true);
    recordOpeningMove(masteryKey(opening.id, line, step), step, false);
    reviewMiss(opening.id, line.id, step);
  }, [opening.id, line, step]);

  // Línea completa: suma a la racha (y, sin errores ni pistas, al desafío del día).
  // Errores y pistas ya no cambian una vez terminada: se registra una sola vez.
  useEffect(() => {
    if (finished) recordOpeningLine(mistakes === 0 && hintsUsed === 0);
  }, [finished, mistakes, hintsUsed]);

  // ─── Chat con el coach ─────────────────────────────────────────────────────
  const ask = useCallback(async (raw: string) => {
    const q = sanitizeQuestion(raw);
    if (!q || loadingChat) return;
    const updated: ChatMessage[] = [...chatLog, { role: 'user', text: q }];
    setChatLog(updated);
    setChatInput('');
    setLoadingChat(true);
    // En una variante, el coach ve la posición de la variante y sabe de dónde salió
    const v = mode === 'study' ? variation : null;
    const played = v
      ? [...steps.slice(0, v.branch).map(s => s.san), ...v.moves.slice(0, v.cursor).map(m => m.san)]
      : steps.slice(0, step).map(s => s.san);
    const context = v
      ? `El jugador salió de la línea principal para probar una VARIANTE: después de ${v.branch > 0 ? steps[v.branch - 1].label : 'la posición inicial'}, ` +
        `la línea sigue con ${steps[v.branch]?.label ?? '(fin de la línea)'}, pero se jugó ${v.moves.slice(0, Math.max(1, v.cursor)).map(m => m.label).join(' ')}. ` +
        `La posición actual es la de esa variante: explicá qué cambia respecto de la línea y cómo conviene seguir.`
      : current?.explanation ?? opening.summary;
    const answer = await askCoach({
      fen: v ? viewFen : fen,
      question: q,
      history: updated,
      coachId,
      moves: played,
      lastExplanation: context,
      opening: {
        name: line.id === MAIN_LINE ? opening.name : `${opening.name}, variante ${line.name}`,
        side: opening.side, line: steps.map(s => s.san),
      },
    });
    setChatLog(prev => [...prev, { role: 'coach', text: answer }]);
    setLoadingChat(false);
  }, [chatLog, loadingChat, fen, viewFen, mode, variation, coachId, steps, step, current, opening, line]);

  // ─── Tablero ───────────────────────────────────────────────────────────────
  const arrows = useMemo<BoardArrow[]>(() => {
    // Variante: las mejores jugadas del motor (y, en el punto de quiebre, la de la línea)
    if (inVar && variation) {
      const out: BoardArrow[] = engine.moves.slice(0, 3).map(m =>
        [m.uci.slice(0, 2) as Square, m.uci.slice(2, 4) as Square, undefined, 'engine']);
      if (variation.cursor === 0 && lineNextAtBranch && showNext) {
        out.unshift([lineNextAtBranch.from, lineNextAtBranch.to, undefined, 'line']);
      }
      return out;
    }
    if (!next) return [];
    const visible = practicing ? (myTurn && hintLevel >= 2) : showNext;
    return visible ? [[next.from, next.to, undefined, practicing ? 'hint' : 'line']] : [];
  }, [inVar, variation, engine.moves, lineNextAtBranch, next, practicing, myTurn, hintLevel, showNext]);

  const squareStyles = useMemo(() => {
    const styles: Record<string, React.CSSProperties> = {};
    if (myTurn && next && hintLevel >= 1) styles[next.from] = HINT_STYLE;
    return styles;
  }, [myTurn, next, hintLevel]);
  const lastMove = useMemo(() => {
    const m = inVar && variation
      ? varMove ?? (variation.branch > 0 ? steps[variation.branch - 1] : null)
      : current;
    return m && { from: m.from, to: m.to };
  }, [inVar, variation, varMove, steps, current]);
  const viewTurn: Color = viewFen.split(' ')[1] === 'b' ? 'b' : 'w';

  const whiteOpenings = OPENINGS.filter(o => o.side === 'w');
  const blackOpenings = OPENINGS.filter(o => o.side === 'b');
  const sideName = t(`side.lower.${opening.side}`);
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
    <Collapsible title={t('openings.ideas')} defaultOpen={wide}>
      <ul className="opening-ideas">
        {opening.ideas.map((idea, i) => <li key={i}>{idea}</li>)}
      </ul>
    </Collapsible>
  );

  const modeSwitch = (
    <div className="mode-switch" role="radiogroup" aria-label={t('openings.mode.label')}>
      <button role="radio" aria-checked={mode === 'study'}
        className={`mode-switch__option${mode === 'study' ? ' mode-switch__option--active' : ''}`}
        onClick={() => selectMode('study')}>
        <BookOpen size={14} aria-hidden="true" /> {t('openings.mode.study')}
      </button>
      <button role="radio" aria-checked={mode === 'practice'}
        className={`mode-switch__option${mode === 'practice' ? ' mode-switch__option--active' : ''}`}
        onClick={() => selectMode('practice')}>
        <Dumbbell size={14} aria-hidden="true" /> {t('openings.mode.practice')}
      </button>
      <button role="radio" aria-checked={mode === 'review'}
        className={`mode-switch__option${mode === 'review' ? ' mode-switch__option--active' : ''}`}
        onClick={() => selectMode('review')}
        title={t('openings.mode.reviewHint')}>
        <Repeat size={14} aria-hidden="true" /> {t('openings.mode.review')}
        {dueCount > 0 && <span className="mode-switch__badge" aria-label={t('openings.mode.due', { count: dueCount })}>{dueCount}</span>}
      </button>
    </div>
  );
  const linePicker = lines.length > 1 && (
    <div className="line-picker">
      <p className="opening-picker__title"><GitBranch size={11} aria-hidden="true" /> {t('openings.rivalPlays')}</p>
      <div className="opening-picker__list" role="radiogroup" aria-label={t('openings.rivalLine')}>
        {[...lines.map(l => ({ id: l.id, label: l.id === MAIN_LINE ? t('openings.mainLine') : l.name })),
          ...(practicing ? [{ id: RANDOM_LINE, label: t('openings.random') }] : [])].map(l => (
          <button key={l.id} role="radio" aria-checked={lineSel === l.id}
            className={`opening-chip opening-chip--line${lineSel === l.id ? ' opening-chip--active' : ''}`}
            onClick={() => { selectLine(l.id); setPickerOpen(false); }}>
            {l.id === RANDOM_LINE && <Shuffle size={11} aria-hidden="true" />} {l.label}
          </button>
        ))}
      </div>
    </div>
  );

  const shortName = (name: string) => name.replace(/^(Apertura|Defensa) /, '');
  const openingGroups = (
    <>
      {([['w', whiteOpenings], ['b', blackOpenings]] as const).map(([side, list]) => (
        <div key={side} className="opening-picker__group">
          <p className="opening-picker__title">{t(side === 'w' ? 'openings.withWhite' : 'openings.withBlack')}</p>
          <div className="opening-picker__list" role="radiogroup" aria-label={t(side === 'w' ? 'openings.groupWhite' : 'openings.groupBlack')}>
            {list.map(o => (
              <button key={o.id} role="radio" aria-checked={o.id === opening.id}
                className={`opening-chip${o.id === opening.id ? ' opening-chip--active' : ''}`}
                onClick={() => { selectOpening(o.id); setPickerOpen(false); }}>
                {shortName(o.name)}
                {o.against && <span className="opening-chip__against">{t('openings.vs', { name: o.against })}</span>}
                {(() => {
                  const m = Object.entries(myPliesByKey(o))
                    .map(([k, plies]) => openingMastery(progress, k, plies))
                    .reduce((a, b) => ({ done: a.done + b.done, total: a.total + b.total }), { done: 0, total: 0 });
                  return m.done > 0 && (
                    <span className="opening-chip__mastery" title={t('openings.mastered')}>{m.done}/{m.total}</span>
                  );
                })()}
              </button>
            ))}
          </div>
        </div>
      ))}
    </>
  );
  // Celular: barra con la apertura elegida; al tocarla, despliega la lista
  const studyContext = (
    <div className="study-context">
      <div className="opening-bar">
        <button className="opening-bar__toggle" aria-expanded={pickerOpen} aria-controls="opening-bar-list"
          onClick={() => setPickerOpen(o => !o)}>
          <span className="opening-bar__name">
            {shortName(opening.name)}
            {lines.length > 1 && <span className="opening-bar__line"> · {line.id === MAIN_LINE ? t('openings.mainLine') : line.name}</span>}
          </span>
          <span className="opening-bar__side">{t(opening.side === 'w' ? 'openings.withWhite' : 'openings.withBlack')}</span>
          <span className="opening-bar__change">
            {t('openings.change')} <ChevronDown size={14} aria-hidden="true" className={`collapsible__chevron${pickerOpen ? ' collapsible__chevron--open' : ''}`} />
          </span>
        </button>
        {pickerOpen && (
          <div id="opening-bar-list" className="opening-picker opening-bar__list">
            {openingGroups}
            {linePicker}
          </div>
        )}
      </div>
      {modeSwitch}
    </div>
  );
  // Explicación de la jugada actual (y el fin de la línea): en celular es la consigna
  const explainer = (
    <>
      <div className={`move-explainer${current && current.color === opening.side ? ' move-explainer--mine' : ''}`}
        aria-live="polite">
        <p className="move-explainer__label">
          {current
            ? <>{current.label} <span className="move-explainer__who">{t(current.color === opening.side ? 'openings.yourMove' : 'openings.rival')}</span></>
            : t('openings.startPos')}
        </p>
        <p className="move-explainer__text">
          {current ? current.explanation : opening.summary}
        </p>
        {!current && !practicing && (
          <p className="move-explainer__hint">{t('openings.advanceHint')}</p>
        )}
        {!practicing && !inVar && !atLineEnd && (
          <p className="move-explainer__hint">
            <GitBranch size={12} aria-hidden="true" /> {t('openings.otherMoveHint')}
          </p>
        )}
        {!current && practicing && opening.side === 'w' && (
          <p className="move-explainer__hint">{t('openings.youStart')}</p>
        )}
        {current && (
          <button className="btn-secondary move-explainer__ask" disabled={loadingChat}
            onClick={() => ask(t('openings.askWhy', { move: current.label }))}>
            <HelpCircle size={13} aria-hidden="true" /> {t('openings.askCoach')}
          </button>
        )}
      </div>

      {/* Fin de la línea: termina la teoría y empieza el medio juego */}
      {atLineEnd && (
        <section className="line-end" aria-label={t('openings.lineEndLabel')}>
          <p className="line-end__title"><Flag size={14} aria-hidden="true" /> {t('openings.lineEndTitle')}</p>
          <p className="line-end__text">
            {t('openings.lineEndText')}
          </p>
          <ul className="line-end__plans">
            {line.plans.map((plan, i) => <li key={i}>{plan}</li>)}
          </ul>
          {!practicing && (
            <>
              <p className="move-explainer__hint">
                <GitBranch size={12} aria-hidden="true" /> {t('openings.keepPlaying')}
              </p>
              <button className="btn-secondary move-explainer__ask" disabled={loadingChat}
                onClick={() => ask(t('openings.askLineEnd', { name: opening.name, side: sideName }))}>
                <HelpCircle size={13} aria-hidden="true" /> {t('openings.howContinue')}
              </button>
            </>
          )}
        </section>
      )}
    </>
  );
  const practiceCard = practicing && (
    <div className={`practice-status${finished ? ' practice-status--done' : feedback.kind === 'wrong' && myTurn ? ' practice-status--wrong' : ''}`}
      role="status" aria-live="polite">
      {finished ? (
        <>
          <p className="practice-status__title"><Trophy size={16} aria-hidden="true" /> {t('openings.done')}</p>
          <p className="practice-status__text">
            {mistakes === 0 && hintsUsed === 0
              ? t('openings.perfect')
              : t('openings.result', { mistakes, hints: hintsUsed })}
          </p>
          <div className="practice-status__actions">
            <button className="btn-secondary" onClick={() => restart()}><RotateCcw size={13} aria-hidden="true" /> {t('openings.repeat')}</button>
            <button className="btn-secondary" onClick={() => selectMode('study')}><BookOpen size={13} aria-hidden="true" /> {t('openings.backToStudy')}</button>
          </div>
        </>
      ) : myTurn ? (
        <>
          {feedback.kind === 'wrong' ? (
            <p className="practice-status__title">
              <X size={16} aria-hidden="true" /> {t('openings.wrong', { san: feedback.san })}
            </p>
          ) : (
            <p className="practice-status__title">
              {feedback.kind === 'correct' && <span className="practice-status__ok"><Check size={15} aria-hidden="true" /> {feedback.label}</span>}
              {t('openings.yourTurn')}
            </p>
          )}
          <div className="practice-status__actions">
            <button className="btn-secondary" onClick={giveHint} disabled={hintLevel >= 2}>
              <Lightbulb size={13} aria-hidden="true" />
              {t(`openings.hint${Math.min(2, hintLevel)}`)}
            </button>
            {feedback.kind === 'wrong' && (
              <button className="btn-secondary" disabled={loadingChat}
                onClick={() => ask(t('openings.askWrong', { san: feedback.san }))}>
                <HelpCircle size={13} aria-hidden="true" /> {t('openings.whyNot', { san: feedback.san })}
              </button>
            )}
          </div>
        </>
      ) : (
        <p className="practice-status__title">
          {feedback.kind === 'correct' && <span className="practice-status__ok"><Check size={15} aria-hidden="true" /> {feedback.label}</span>}
          {t('openings.rivalToMove')}
        </p>
      )}
    </div>
  );

  // Repasar: otra pantalla (jugadas sueltas de todas las aperturas)
  if (mode === 'review') return <OpeningReview coachId={coachId} modeSwitch={modeSwitch} />;

  return (
    <>
      {stacked && studyContext}
      <section className="board-section" aria-label={t('openings.board')}>
        <Board
          fen={viewFen}
          orientation={opening.side}
          // Estudiando, se mueve cualquier pieza (para probar variantes)
          movable={practicing ? (myTurn ? opening.side : null) : 'both'}
          onMove={onMove}
          arrows={arrows}
          squareStyles={squareStyles}
          lastMove={lastMove}
          animationDuration={220}
          actors={practicing ? actorsFor(opening.side, 'rival') : undefined}
        />
      </section>
      {/* Celular, practicando: la consigna antes que los controles (como en puzzles) */}
      {stacked && practiceCard && <div className="study-task">{practiceCard}</div>}

      {practicing ? (
        <nav className="board-controls" aria-label={t('openings.practiceControls')}>
          <button onClick={() => restart()} className="btn-icon" aria-label={t('openings.restartPractice')} title={t('openings.restart')}>
            <RotateCcw size={18} aria-hidden="true" />
          </button>
          <span className="board-controls__step" aria-live="polite" aria-atomic="true">
            {step} / {steps.length}
          </span>
          <span className="practice-score" aria-label={t('openings.score', { mistakes, hints: hintsUsed })}>
            <X size={13} aria-hidden="true" /> {mistakes}
            <Lightbulb size={13} aria-hidden="true" /> {hintsUsed}
          </span>
          <MoveInput />
        </nav>
      ) : inVar && variation ? (
        <nav className="board-controls board-controls--steps" aria-label={t('openings.varNav')}>
          <button onClick={backToLine} className="btn-icon btn-icon--active" aria-label={t('openings.backToMain')} title={t('openings.backToLine')}>
            <CornerUpLeft size={18} aria-hidden="true" />
          </button>
          <button onClick={() => varGoTo(variation.cursor - 1)} disabled={variation.cursor === 0} className="btn-icon" aria-label={t('openings.varPrev')} title={t('openings.varPrev')}>
            <ChevronLeft size={20} aria-hidden="true" />
          </button>
          <span className="board-controls__step" aria-live="polite" aria-atomic="true">
            {t('openings.varStep', { cur: variation.cursor, total: variation.moves.length })}
          </span>
          <button onClick={() => varGoTo(variation.cursor + 1)} disabled={variation.cursor === variation.moves.length} className="btn-icon" aria-label={t('openings.varNext')} title={t('openings.varNext')}>
            <ChevronRight size={20} aria-hidden="true" />
          </button>
          {!stacked && <MoveInput />}
        </nav>
      ) : (
        <nav className="board-controls board-controls--steps" aria-label={t('openings.nav')}>
          <button onClick={() => goTo(0)} disabled={step === 0} className="btn-icon" aria-label={t('openings.toStart')} title={t('openings.toStart')}>
            <ChevronsLeft size={18} aria-hidden="true" />
          </button>
          <button onClick={() => goTo(step - 1)} disabled={step === 0} className="btn-icon" aria-label={t('play.controls.prev')} title={t('play.controls.prev')}>
            <ChevronLeft size={20} aria-hidden="true" />
          </button>
          <span className="board-controls__step" aria-live="polite" aria-atomic="true">
            {step === 0 ? t('play.controls.start') : `${step} / ${steps.length}`}
          </span>
          <button onClick={() => goTo(step + 1)} disabled={step === steps.length} className="btn-icon" aria-label={t('play.controls.next')} title={t('play.controls.next')}>
            <ChevronRight size={20} aria-hidden="true" />
          </button>
          <button onClick={() => goTo(steps.length)} disabled={step === steps.length} className="btn-icon" aria-label={t('openings.toEnd')} title={t('openings.toEnd')}>
            <ChevronsRight size={18} aria-hidden="true" />
          </button>
          <button onClick={() => setShowNext(v => !v)} className="btn-icon"
            aria-pressed={showNext} aria-label={t(showNext ? 'openings.hideNextArrow' : 'openings.showNextArrow')}
            title={t(showNext ? 'openings.hideNext' : 'openings.showNext')}>
            {showNext ? <Eye size={17} aria-hidden="true" /> : <EyeOff size={17} aria-hidden="true" />}
          </button>
          {!stacked && <MoveInput />}
        </nav>
      )}

      {stacked && <div className="study-task">{explainer}</div>}
      {/* Celular, estudiando: el campo de jugada va después de la explicación */}
      {stacked && !practicing && <div className="study-input"><MoveInput /></div>}

      {!stacked && <aside className="study-picker" aria-label={t('openings.pick')}>
        {/* Selector de apertura + modo */}
        <div className="opening-picker">
          {openingGroups}
          {modeSwitch}
          {linePicker}
        </div>
        {wide && ideasPanel}
      </aside>}

      <aside className="side-panel study-panel" aria-label={t('openings.panel')}>
        {/* Estado de la práctica (en celular va abajo del tablero) */}
        {!stacked && practiceCard}

        {/* Variante abierta */}
        {inVar && variation && (
          <section className="variation-card" aria-label={t('openings.variation')}>
            <header className="variation-card__header">
              <GitBranch size={14} aria-hidden="true" />
              <span className="variation-card__title">{t('openings.variation')}</span>
              <span className="variation-card__from">
                {variation.branch > 0 ? t('openings.from', { move: steps[variation.branch - 1].label }) : t('openings.fromStart')}
              </span>
              <button className="btn-secondary variation-card__back" onClick={backToLine}>
                <CornerUpLeft size={13} aria-hidden="true" /> {t('openings.backToLine')}
              </button>
            </header>

            {lineNextAtBranch && variation.moves[0] && (
              <p className="variation-card__note">
                <RichText text={t('openings.varNote', { line: lineNextAtBranch.label, tried: variation.moves[0].label })} />
              </p>
            )}

            <div className="variation-card__moves" role="list" aria-label={t('openings.varMoves')}>
              {variation.moves.map((m, i) => (
                <button key={i} role="listitem"
                  className={['move-chip', i + 1 === variation.cursor ? 'move-chip--current' : '', i + 1 > variation.cursor ? 'move-chip--future' : ''].filter(Boolean).join(' ')}
                  aria-current={i + 1 === variation.cursor ? 'step' : undefined}
                  onClick={() => varGoTo(i + 1)}>
                  {m.label}
                </button>
              ))}
            </div>

            <div className="variation-card__engine" aria-live="polite">
              <p className="variation-card__engine-title">
                <Cpu size={13} aria-hidden="true" /> {t('openings.engineFor', { side: t(`side.lower.${viewTurn}`) })}
                {engine.loading && <Loader2 size={12} className="spin" aria-hidden="true" />}
              </p>
              {engine.error ? (
                <p className="variation-card__empty">{t('openings.engineError')}</p>
              ) : !engine.loading && engine.moves.length === 0 ? (
                <p className="variation-card__empty">{t('openings.noMoves')}</p>
              ) : (
                engine.moves.slice(0, 3).map((m, i) => (
                  <button key={m.uci} className="engine-move" onClick={() => playEngine(m.uci)}
                    title={t('openings.playThis')}>
                    <span className="engine-move__rank" style={{ borderColor: `var(--c-arrow-own-${i + 1})` }} aria-hidden="true">{i + 1}</span>
                    <span className="engine-move__san">{m.san}</span>
                    <span className="engine-move__score" title={t('openings.advantage')}>{formatScoreForSide(m.score)}</span>
                  </button>
                ))
              )}
            </div>

            <button className="btn-secondary variation-card__ask" disabled={loadingChat}
              onClick={() => ask(lineNextAtBranch && variation.moves[0]
                ? t('openings.askVarTried', { line: lineNextAtBranch.label, tried: variation.moves[0].label, side: sideName })
                : t('openings.askVar', { side: sideName }))}>
              <HelpCircle size={13} aria-hidden="true" /> {t('openings.whatChanges')}
            </button>
            <p className="variation-card__hint">
              {t('openings.varHint')}
            </p>
          </section>
        )}

        {/* Apertura elegida + jugada actual */}
        <Collapsible accentBorder className="collapsible--tall" title={
          <span className="opening-title">
            {opening.name}
            <span className="opening-title__eco">{opening.eco}</span>
          </span>
        }>
          <p className="opening-meta">
            <RichText text={t(practicing ? 'openings.metaPractice' : 'openings.metaStudy', { side: sideName })} />
            {opening.against ? <RichText text={t('openings.metaAgainst', { name: opening.against })} /> : null}
            {line.id !== MAIN_LINE && (!practicing || lineSel !== RANDOM_LINE || step > line.from) && (
              <RichText text={t('openings.metaLine', { name: line.name })} />
            )}
          </p>
          {practicing && lineSel === RANDOM_LINE && line.id !== MAIN_LINE && step === line.from + 1 && (
            <p className="opening-deviation" role="status">
              <Shuffle size={13} aria-hidden="true" /> {t('openings.deviation', { name: line.name })}
            </p>
          )}

          {error && (
            <p className="opening-error" role="alert">
              <AlertTriangle size={13} aria-hidden="true" /> {error}
            </p>
          )}

          {!stacked && explainer}

          {/* Lista de jugadas en columnas (en práctica, solo las ya jugadas) */}
          {pairs.length > 0 && (
            <ol className="line-moves" aria-label={t('openings.lineMoves')}>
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
          log={chatLog} value={chatInput} voiceCoachId={coachId}
          onChange={setChatInput} onSend={() => ask(chatInput)} loading={loadingChat}
          emptyText={t('openings.chatEmpty')}
          placeholder={t('openings.chatPlaceholder')}
        />
      </aside>
    </>
  );
};

export default OpeningStudy;
