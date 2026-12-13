// ─── Revisión de la partida ──────────────────────────────────────────────────
//
// Al terminar (o cuando quieras), el motor analiza cada jugada: precisión de
// cada bando, cuántas jugadas brillantes, errores, omisiones… Después se
// repasa jugada por jugada con el coach: qué fue cada una, cuál era la mejor
// y, a pedido, la explicación de por qué.
import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { Chess, type Square } from 'chess.js';
import {
  ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, Lightbulb, Star,
  ArrowRight, Loader2, X, RefreshCw, ArrowDownUp, AlertTriangle, BookOpen, Undo2,
} from 'lucide-react';
import Board, { type BoardArrow } from './Board';
import { openingAt } from './openingNames';
import EvalBar from './EvalBar';
import MoveInput from './MoveInput';
import { cssToken, useTokenVersion } from './tokens';
import type { Color } from './api';
import { formatScore } from './score';
import { RichText } from './ui';
import { formatFixed, useT } from './i18n';
import {
  CLASS_INFO, NOTABLE, SHOW_BEST, SUMMARY_ORDER, badgeImage, fetchMoveExplanation, fetchReview,
  moveComment, summaryComment, withRetracted,
  type GameReviewData, type MoveClass, type ReviewRequest, type ReviewedMove, type RetractedMove,
} from './review';

/** Número de jugada en notación: 12. Dxh7 / 12... Dxh7 */
const moveLabel = (ply: number, san: string) => `${Math.floor(ply / 2) + 1}.${ply % 2 ? '..' : ''} ${san}`;

interface Props {
  request: ReviewRequest;
  coachId: string;
  coachName: string;
  coachAvatar: string;
  onClose: () => void;
}

type LoadState =
  | { status: 'loading' }
  | { status: 'error'; error: string }
  | { status: 'done'; data: GameReviewData };

const BEST_ARROW = 'var(--c-arrow-best)';

const uciParts = (uci: string) =>
  ({ from: uci.slice(0, 2) as Square, to: uci.slice(2, 4) as Square, promotion: uci[4] });

const plyLabel = (ply: number, san: string) =>
  `${Math.floor((ply - 1) / 2) + 1}${ply % 2 === 1 ? '.' : '...'}${san}`;

// ─── Distintivo de clasificación ─────────────────────────────────────────────
const ClassBadge: React.FC<{ cls: MoveClass; size?: 'sm' | 'md' }> = ({ cls, size = 'sm' }) => {
  const info = CLASS_INFO[cls];
  return (
    <span className={`class-badge class-badge--${size}`} style={{ background: info.color }}
      role="img" title={info.name} aria-label={info.name}>
      {cls === 'book' ? <BookOpen size={size === 'sm' ? 9 : 12} aria-hidden="true" />
        : cls === 'best' ? <Star size={size === 'sm' ? 9 : 12} fill="currentColor" aria-hidden="true" />
        : <span aria-hidden="true">{info.symbol}</span>}
    </span>
  );
};

// ─── Gráfico de evaluación ───────────────────────────────────────────────────
const EvalGraph: React.FC<{
  data: GameReviewData; ply: number; flipped: boolean; onSelect: (ply: number) => void;
}> = ({ data, ply, flipped, onSelect }) => {
  const { t } = useT();
  const n = data.positions.length - 1;
  const W = Math.max(1, n) * 10;
  // y: 0 arriba. El área clara es la ventaja de blancas (o de negras si está dado vuelta)
  const y = (win: number) => (flipped ? win : 100 - win);
  const points = data.positions.map((p, i) => `${i * 10},${y(p.win).toFixed(2)}`).join(' ');
  const area = `0,100 ${points} ${n * 10},100`;

  const pick = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    onSelect(Math.round(((e.clientX - rect.left) / rect.width) * n));
  };

  return (
    <div className="eval-graph" onClick={pick} role="img"
      aria-label={t('review.ui.graph')}>
      <svg viewBox={`0 0 ${W} 100`} preserveAspectRatio="none" aria-hidden="true">
        <polygon points={area} className="eval-graph__area" />
        <line x1="0" y1="50" x2={W} y2="50" className="eval-graph__mid" />
      </svg>
      {n > 0 && <span className="eval-graph__cursor" style={{ left: `${(ply / n) * 100}%` }} aria-hidden="true" />}
      {data.moves.map((m, i) => NOTABLE.has(m.cls) && (
        <span key={i} className="eval-graph__dot" aria-hidden="true"
          style={{
            left: `${((i + 1) / Math.max(1, n)) * 100}%`,
            top: `${y(data.positions[i + 1].win)}%`,
            background: CLASS_INFO[m.cls].color,
          }}>{CLASS_INFO[m.cls].symbol}</span>
      ))}
    </div>
  );
};

// ─── Componente principal ────────────────────────────────────────────────────
const GameReview: React.FC<Props> = ({ request, coachId, coachName, coachAvatar, onClose }) => {
  const { t } = useT();
  const { moves, players, playerColor, result, outcome = null, takebacks } = request;
  const [load, setLoad] = useState<LoadState>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const [phase, setPhase] = useState<'summary' | 'review'>('summary');
  const [ply, setPly] = useState(moves.length);
  const [showBest, setShowBest] = useState(false);
  const [orientation, setOrientation] = useState<Color>(request.orientation);
  const [autoExplain, setAutoExplain] = useState(false);
  const [explanations, setExplanations] = useState<Record<number, { loading: boolean; text?: string; failed?: boolean }>>({});
  const requested = useRef(new Set<number>());

  useEffect(() => {
    const ctrl = new AbortController();
    fetchReview(moves, ctrl.signal)
      .then(data => setLoad({ status: 'done', data }))
      .catch(err => {
        if (err?.name !== 'AbortError') setLoad({ status: 'error', error: err?.message ?? t('review.ui.failed') });
      });
    return () => ctrl.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- el texto de error no relanza el análisis
  }, [moves, attempt]);

  const retry = () => { setLoad({ status: 'loading' }); setAttempt(a => a + 1); };

  // ─── Jugadas retiradas: volver atrás no borra lo que pasó ──────────────────
  // Cada línea descartada se analiza aparte (de a una, para no saturar al
  // motor) y sus jugadas del usuario se suman a la precisión y a los errores.
  const [retracted, setRetracted] = useState<RetractedMove[]>([]);
  const [retractedView, setRetractedView] = useState<number | null>(null);
  useEffect(() => {
    if (!takebacks?.length) return;
    const ctrl = new AbortController();
    (async () => {
      const found: RetractedMove[] = [];
      for (const tb of takebacks) {
        const line = [...tb.base, ...tb.moves];
        try {
          const rev = await fetchReview(line, ctrl.signal);
          tb.moves.forEach((_, i) => {
            const ply = tb.base.length + i;
            const m = rev.moves[ply];
            if (m && (!playerColor || m.color === playerColor)) found.push({ line: line.slice(0, ply + 1), move: m });
          });
        } catch (err) {
          if ((err as Error)?.name === 'AbortError') return;
          // Si una línea no se pudo analizar, se muestran las demás
        }
      }
      setRetracted(found);
    })();
    return () => ctrl.abort();
  }, [takebacks, playerColor]);

  const fens = useMemo(() => {
    const g = new Chess();
    return [g.fen(), ...moves.map(s => { g.move(s); return g.fen(); })];
  }, [moves]);

  const data = load.status === 'done' ? load.data : null;
  // La partida "de verdad" (con las jugadas retiradas) para el resumen
  const shown = useMemo(() => (data ? withRetracted(data, playerColor, retracted) : null), [data, playerColor, retracted]);
  // Jugada retirada que se está mirando: posición antes y después
  const rView = retractedView !== null ? retracted[retractedView] ?? null : null;
  const rFens = useMemo(() => {
    if (!rView) return null;
    const g = new Chess();
    return [g.fen(), ...rView.line.map(san => { g.move(san); return g.fen(); })];
  }, [rView]);
  const n = moves.length;
  const move: ReviewedMove | null = data && ply > 0 ? data.moves[ply - 1] : null;
  const canShowBest = !!move?.best && SHOW_BEST.has(move.cls) && move.best.uci !== move.uci;

  // ─── Explicaciones del coach (a pedido, una vez por jugada) ─────────────────
  const explain = useCallback((p: number) => {
    if (!data || p < 1 || requested.current.has(p)) return;
    requested.current.add(p);
    setExplanations(prev => ({ ...prev, [p]: { loading: true } }));
    fetchMoveExplanation({
      moves: moves.slice(0, p), cls: data.moves[p - 1].cls, coachId, playerColor,
      opening: openingAt(moves, p)?.name,
    })
      .then(({ ok, text }) => {
        // Si falló (p. ej. límite de consultas), se puede volver a pedir
        if (!ok) requested.current.delete(p);
        setExplanations(prev => ({ ...prev, [p]: { loading: false, text, failed: !ok } }));
      });
  }, [data, moves, coachId, playerColor]);

  // Automático solo en errores y jugadas destacadas: cada explicación gasta
  // cuota del modelo, y las jugadas normales se entienden con el comentario base
  const isNotable = useCallback((p: number) =>
    !!data && p > 0 && NOTABLE.has(data.moves[p - 1].cls), [data]);

  const goTo = useCallback((p: number) => {
    setRetractedView(null);
    const next = Math.max(0, Math.min(n, p));
    setPly(next);
    setShowBest(false);
    setPhase('review');
    if (autoExplain && isNotable(next)) explain(next);
  }, [n, autoExplain, explain, isNotable]);

  const toggleAuto = (on: boolean) => {
    setAutoExplain(on);
    if (on && phase === 'review' && isNotable(ply)) explain(ply);
  };

  const startReview = () => goTo(0);

  // Flechas del teclado (en la revisión)
  useEffect(() => {
    if (!data) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      const t = e.target as HTMLElement | null;
      if (t?.closest('input, textarea, select, [contenteditable="true"], [role="dialog"], [role="grid"]')) return;
      if (e.key === 'ArrowLeft') goTo(ply - 1);
      else if (e.key === 'ArrowRight') goTo(ply + 1);
      else if (e.key === 'Home') goTo(0);
      else if (e.key === 'End') goTo(n);
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [data, ply, n, goTo]);

  // La lista acompaña a la jugada actual (scrolleando solo la lista, no la página)
  const listRef = useRef<HTMLOListElement>(null);
  useEffect(() => {
    const list = listRef.current;
    const el = list?.querySelector<HTMLElement>('[aria-current="step"]');
    if (!list || !el) { if (list && ply === 0) list.scrollTop = 0; return; }
    const top = el.offsetTop;
    if (top < list.scrollTop) list.scrollTop = top - 6;
    else if (top + el.offsetHeight > list.scrollTop + list.clientHeight) {
      list.scrollTop = top + el.offsetHeight - list.clientHeight + 6;
    }
  }, [ply, phase]);

  // ─── Tablero ────────────────────────────────────────────────────────────────
  const bestPreview = useMemo(() => {
    if (!showBest || !canShowBest || !move?.best) return null;
    try {
      const g = new Chess(fens[ply - 1]);
      const m = g.move(uciParts(move.best.uci));
      return { fen: g.fen(), from: m.from as Square, to: m.to as Square };
    } catch { return null; }
  }, [showBest, canShowBest, move, fens, ply]);

  const boardFen = rFens ? rFens[rFens.length - 1] : bestPreview?.fen ?? fens[ply];

  const tokens = useTokenVersion();
  const squareStyles = useMemo(() => {
    void tokens; // el distintivo lleva el color resuelto: se rehace al cambiar el modo
    const styles: Record<string, React.CSSProperties> = {};
    const mark = (from: Square, to: Square, cls: MoveClass) => {
      const { color, token } = CLASS_INFO[cls];
      styles[from] = { backgroundColor: `color-mix(in srgb, ${color} 33%, transparent)` };
      styles[to] = {
        backgroundColor: `color-mix(in srgb, ${color} 47%, transparent)`,
        backgroundImage: badgeImage(cls, cssToken(token), cssToken('--cls-ink', '#0b1220')),
        backgroundSize: '38%', backgroundPosition: 'top 3% right 3%', backgroundRepeat: 'no-repeat',
      };
    };
    if (rView) { const { from, to } = uciParts(rView.move.uci); mark(from, to, rView.move.cls); }
    else if (bestPreview) mark(bestPreview.from, bestPreview.to, 'best');
    else if (move) { const { from, to } = uciParts(move.uci); mark(from, to, move.cls); }
    return styles;
  }, [bestPreview, move, rView, tokens]);

  const arrows = useMemo<BoardArrow[]>(() => {
    if (rView) {
      if (!rView.move.best || rView.move.best.uci === rView.move.uci) return [];
      const { from, to } = uciParts(rView.move.best.uci);
      return [[from, to, BEST_ARROW, 'best']];
    }
    if (bestPreview || !canShowBest || !move?.best || phase !== 'review') return [];
    const { from, to } = uciParts(move.best.uci);
    return [[from, to, BEST_ARROW, 'best']];
  }, [bestPreview, canShowBest, move, phase, rView]);

  const evalNow = rView ? (rView.move.best?.score ?? '0.0') : bestPreview && move?.best ? move.best.score : data?.positions[ply]?.eval ?? '0.0';

  // ─── Panel ──────────────────────────────────────────────────────────────────
  const expl = explanations[ply];
  let bubble: React.ReactNode;
  if (load.status === 'loading') {
    bubble = <p className="review-bubble__text"><Loader2 size={13} className="spin" aria-hidden="true" /> {t('review.ui.analyzing', { count: n })}</p>;
  } else if (load.status === 'error') {
    bubble = (
      <>
        <p className="review-bubble__text"><AlertTriangle size={13} aria-hidden="true" /> {load.error}</p>
        <button className="btn-secondary" onClick={retry}><RefreshCw size={13} aria-hidden="true" /> {t('common.retry')}</button>
      </>
    );
  } else if (rView && rFens) {
    const rPly = rView.line.length - 1;
    bubble = (
      <>
        <div className="review-bubble__head">
          <ClassBadge cls={rView.move.cls} size="md" />
          <span className="review-bubble__title">{t('review.ui.retractedTitle', { move: moveLabel(rPly, rView.move.san), phrase: CLASS_INFO[rView.move.cls].phrase })}</span>
        </div>
        <p className="review-bubble__text">
          {moveComment(rView.move, rPly, { sans: rView.line, fens: rFens, prev: null })}
          {' '}{t('review.ui.retractedNote')}
        </p>
        <button className="btn-secondary" onClick={() => setRetractedView(null)}>{t('review.ui.backToSummary')}</button>
      </>
    );
  } else if (phase === 'summary') {
    bubble = <p className="review-bubble__text">{summaryComment(shown ?? load.data, playerColor, { outcome, retracted })}</p>;
  } else if (!move) {
    bubble = <p className="review-bubble__text"><RichText text={t('review.ui.startHint')} /></p>;
  } else {
    bubble = (
      <>
        <div className="review-bubble__head">
          <ClassBadge cls={bestPreview ? 'best' : move.cls} size="md" />
          <span className="review-bubble__title">
            {bestPreview && move.best
              ? t('review.ui.wasBest', { san: move.best.san })
              : t('review.ui.is', { san: move.san, phrase: CLASS_INFO[move.cls].phrase })}
          </span>
          <span className="review-bubble__eval">{formatScore(evalNow)}</span>
        </div>
        <p className="review-bubble__text" aria-live="polite">
          {bestPreview && move.best
            ? <RichText text={t('review.ui.engineLine', { line: move.best.pv.join(' '), san: move.san })} />
            : expl?.text ?? moveComment(move, ply - 1, {
              sans: moves, fens,
              prev: ply > 1 ? load.data.moves[ply - 2] : null,
            })}
        </p>
        {expl?.loading && <p className="review-bubble__hint"><Loader2 size={12} className="spin" aria-hidden="true" /> {t('review.ui.thinking', { name: coachName })}</p>}
      </>
    );
  }

  const names = (c: Color) => players[c];

  return (
    <>
      <section className="board-section" aria-label={t('review.ui.board')}>
        <EvalBar score={evalNow} loading={!data} flipped={orientation === 'b'} />
        <div className="board-clocks">
          <Board
            fen={boardFen}
            orientation={orientation}
            movable={null}
            arrows={arrows}
            squareStyles={squareStyles}
            lastMove={null}
            animationDuration={180}
          />
        </div>
      </section>

      <nav className="board-controls" aria-label={t('review.ui.nav')}>
        <button className="btn-icon" onClick={() => goTo(0)} disabled={!data || ply === 0} aria-label={t('review.ui.first')} title={t('review.ui.first')}>
          <ChevronsLeft size={18} aria-hidden="true" />
        </button>
        <button className="btn-icon" onClick={() => goTo(ply - 1)} disabled={!data || ply === 0} aria-label={t('play.controls.prev')} title={t('play.controls.prev')}>
          <ChevronLeft size={20} aria-hidden="true" />
        </button>
        <span className="board-controls__step" aria-live="polite" aria-atomic="true">
          {ply === 0 ? t('play.controls.start') : `${ply} / ${n}`}
        </span>
        <button className="btn-icon" onClick={() => goTo(ply + 1)} disabled={!data || ply === n} aria-label={t('play.controls.next')} title={t('play.controls.next')}>
          <ChevronRight size={20} aria-hidden="true" />
        </button>
        <button className="btn-icon" onClick={() => goTo(n)} disabled={!data || ply === n} aria-label={t('review.ui.last')} title={t('review.ui.last')}>
          <ChevronsRight size={18} aria-hidden="true" />
        </button>
        <button className="btn-icon" onClick={() => setOrientation(o => (o === 'w' ? 'b' : 'w'))}
          aria-label={t('review.ui.flip')} title={t('review.ui.flip')}>
          <ArrowDownUp size={17} aria-hidden="true" />
        </button>
        <button className="btn-icon" onClick={onClose} aria-label={t('review.ui.close')} title={t('review.ui.back')}>
          <X size={18} aria-hidden="true" />
        </button>
        <MoveInput showInput={false} />
      </nav>

      <aside className="side-panel review-panel" aria-label={t('review.ui.title')}>
        <div className="review-panel__header">
          <h2 className="review-panel__title">{t('review.ui.title')}</h2>
          {result && <span className="review-panel__result">{result}</span>}
        </div>

        <div className="review-bubble">
          <img className="review-bubble__avatar" src={coachAvatar} alt="" aria-hidden="true" />
          <div className="review-bubble__body">{bubble}</div>
        </div>

        {data && phase === 'review' && (
          <div className="review-actions">
            <button className="btn-secondary" onClick={() => { setShowBest(false); explain(ply); }}
              disabled={ply === 0 || (!!expl && !expl.failed && !showBest)}>
              <Lightbulb size={14} aria-hidden="true" /> {t('review.ui.explain')}
            </button>
            {canShowBest && (
              <button className={`btn-secondary${showBest ? ' btn-secondary--active' : ''}`}
                onClick={() => setShowBest(v => !v)} aria-pressed={showBest}>
                <Star size={14} aria-hidden="true" /> {t('review.ui.best')}
              </button>
            )}
            <button className="btn-primary review-actions__next" onClick={() => (ply < n ? goTo(ply + 1) : setPhase('summary'))}>
              {ply < n ? <>{t('review.ui.next')} <ArrowRight size={14} aria-hidden="true" /></> : t('review.ui.seeSummary')}
            </button>
          </div>
        )}
        {data && phase === 'review' && (
          <label className="review-auto">
            <input type="checkbox" checked={autoExplain} onChange={e => toggleAuto(e.target.checked)} />
            {t('review.ui.auto', { name: coachName })}
          </label>
        )}

        {data && <EvalGraph data={data} ply={phase === 'review' ? ply : n} flipped={orientation === 'b'} onSelect={goTo} />}

        {data && phase === 'summary' && (
          <>
            <table className="review-summary">
              <thead>
                <tr>
                  <th scope="col"><span className="sr-only">{t('review.ui.move')}</span></th>
                  <th scope="col">{names('w')}</th>
                  <th scope="col" aria-hidden="true" />
                  <th scope="col">{names('b')}</th>
                </tr>
              </thead>
              <tbody>
                <tr className="review-summary__accuracy">
                  <th scope="row">{t('review.ui.accuracy')}</th>
                  <td><span className="accuracy-box accuracy-box--w">{formatFixed((shown ?? data).accuracy.w)}</span></td>
                  <td />
                  <td><span className="accuracy-box accuracy-box--b">{formatFixed((shown ?? data).accuracy.b)}</span></td>
                </tr>
                {SUMMARY_ORDER.map(cls => (
                  <tr key={cls}>
                    <th scope="row">{CLASS_INFO[cls].name}</th>
                    <td style={{ color: CLASS_INFO[cls].color }}>{(shown ?? data).counts.w[cls]}</td>
                    <td><ClassBadge cls={cls} /></td>
                    <td style={{ color: CLASS_INFO[cls].color }}>{(shown ?? data).counts.b[cls]}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {retracted.length > 0 && (
              <div className="retracted">
                <p className="retracted__title"><Undo2 size={14} aria-hidden="true" /> {t('review.ui.retracted')}</p>
                <ul className="retracted__list">
                  {retracted.map((r, i) => (
                    <li key={i}>
                      <button className={`retracted__item${retractedView === i ? ' retracted__item--active' : ''}`}
                        onClick={() => setRetractedView(i)}>
                        <ClassBadge cls={r.move.cls} />
                        <span className="retracted__san">{moveLabel(r.line.length - 1, r.move.san)}</span>
                        <span className="retracted__cls" style={{ color: CLASS_INFO[r.move.cls].color }}>{CLASS_INFO[r.move.cls].name}</span>
                        {r.move.best && r.move.best.uci !== r.move.uci && (
                          <span className="retracted__best">{t('review.ui.bestWas', { san: r.move.best.san })}</span>
                        )}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <button className="btn-primary review-start" onClick={startReview}>{t('review.ui.start')}</button>
          </>
        )}

        {data && phase === 'review' && (
          <ol ref={listRef} className="review-moves" aria-label={t('review.ui.moves')}>
            {Array.from({ length: Math.ceil(n / 2) }, (_, row) => (
              <li key={row} className="review-moves__row">
                <span className="review-moves__num">{row + 1}.</span>
                {[0, 1].map(k => {
                  const p = row * 2 + k + 1;
                  const m = data.moves[p - 1];
                  if (!m) return <span key={k} />;
                  const marked = NOTABLE.has(m.cls) || m.cls === 'book' || m.cls === 'best';
                  return (
                    <button key={k} className={`review-moves__move${p === ply ? ' review-moves__move--active' : ''}`}
                      onClick={() => goTo(p)} aria-current={p === ply ? 'step' : undefined}
                      aria-label={`${plyLabel(p, m.san)}, ${CLASS_INFO[m.cls].name}`}>
                      {marked ? <ClassBadge cls={m.cls} /> : <span className="class-badge-space" />}
                      <span style={NOTABLE.has(m.cls) ? { color: CLASS_INFO[m.cls].color } : undefined}>{m.san}</span>
                    </button>
                  );
                })}
              </li>
            ))}
          </ol>
        )}
      </aside>
    </>
  );
};

export default GameReview;
