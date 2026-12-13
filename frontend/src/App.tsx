import React, {
  useState,
  useEffect,
  useCallback,
  useMemo,
  useRef,
  useId,
  lazy,
  Suspense,
} from 'react';
import { Chess, type Square, type PieceSymbol } from 'chess.js';
import { API_URL, askCoach, sanitizeQuestion, type ChatMessage, type Color } from './api';
import { Collapsible, ChatPanel, Announcer } from './ui';
import MoveInput from './MoveInput';
import KeyboardShortcuts from './KeyboardShortcuts';
import A11yPanel, { A11yButton, LanguageSelect } from './A11yPanel';
import { a11yPanelOpen } from './a11yPrefs';
import Board, { type BoardArrow, type PromotionPiece } from './Board';
import { roomFromUrl } from './onlineUrl';
import { useSoundEnabled } from './sounds';
import { APP_NAME } from './brand';
import MoveList from './MoveList';
import { TWO_COLUMNS_QUERY, WIDE_QUERY, useMediaQuery } from './layout';
import ChessClock from './ChessClock';
import EvalBar from './EvalBar';
import { scoreToPawns } from './score';
import { TIME_CONTROLS, timeControlById, tcLabel, quickTip, useChessClock, type TimeControl, type TipInput } from './clock';
import { COACH_LIST, DEFAULT_COACH, coachInfo, isCoachId } from './coaches';
import { BOTS, botById, botByLevel, unlockedBots, type Bot as BotInfo } from './bots';
import Home, { type PlaySetup } from './Home';
import CoachPresence from './CoachPresence';
import { actorsFor } from './speakMove';
import { announce } from './announce';
import { lang, t as tNow, useT } from './i18n';
import { stopSpeech } from './speech';
import { classifyMove, lostPiece, type EngineLine } from './moveClassify';
import { MOOD_OF, reactionFor, idleLine, resultLine, type LiveClass, type CoachMood } from './coachReactions';
import {
  loadSavedGame, saveGame, loadCoachId, saveCoachId, recordGame, useProgress,
  HINTS_PER_GAME,
  type SavedGame, type GameRecord, type GameResult, type Takeback, type GameMode,
} from './progress';

// Las otras secciones se cargan recién cuando se abren (bundle inicial más chico)
const OpeningStudy = lazy(() => import('./OpeningStudy'));
const OnlineGame   = lazy(() => import('./OnlineGame'));
const GameReview   = lazy(() => import('./GameReview'));
const Prophylaxis  = lazy(() => import('./Prophylaxis'));
const Puzzles      = lazy(() => import('./Puzzles'));
import type { ReviewRequest } from './review';
import {
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  RotateCcw,
  Eye,
  EyeOff,
  Loader2,
  BookOpen,
  Swords,
  Download,
  Copy,
  Settings,
  X,
  Bot,
  User,
  AlertTriangle,
  Users,
  Timer,
  ClipboardCheck,
  Volume2,
  VolumeX,
  ShieldAlert,
  Puzzle,
  Flag,
  Home as HomeIcon,
  Lightbulb,
  Undo2,
  Handshake,
  Trophy,
  Dumbbell,
  Palette,
} from 'lucide-react';

// ─── TIPOS ────────────────────────────────────────────────────────────────────
// `score` viene del backend en perspectiva de blancas: "1.3", "-0.8", "#3", "#-2"
interface Suggestion { uci: string; san: string; score: string; }
interface AnalysisResponse {
  /** Posición analizada (para no usar el análisis de otra). */
  fen?: string;
  suggestions: Suggestion[];
  explanation: string;
  threatSuggestions?: Suggestion[];
  coachAvailable?: boolean;
  coachNotice?: string; // p.ej. aviso de rate limit (429)
}

// ─── CONSTANTES ───────────────────────────────────────────────────────────────
/** Partida guardada → estado inicial del tablero (o partida nueva). */
function restoreGame() {
  const saved = loadSavedGame();
  const fresh = { saved: null as SavedGame | null, fens: [new Chess().fen()], sans: [] as string[] };
  if (!saved) return fresh;
  // Una partida con reloj a medio jugar no se puede retomar (el reloj no corre
  // con la página cerrada): se conserva la configuración, no las jugadas.
  const timedMidGame = saved.vsComputer && saved.timeControlId !== 'none' && !saved.gameOver;
  const g = new Chess();
  const fens = [g.fen()];
  const sans: string[] = [];
  if (!timedMidGame) {
    for (const san of saved.moves) {
      try { sans.push(g.move(san).san); fens.push(g.fen()); } catch { break; }
    }
  }
  return {
    saved: {
      ...saved,
      moves: sans,
      step: Math.max(0, Math.min(sans.length, saved.step ?? sans.length)),
      gameOver: timedMidGame ? null : saved.gameOver,
    },
    fens, sans,
  };
}

// ─── UTILIDAD: exportar PGN ───────────────────────────────────────────────────
function buildPGN(sanMoves: string[]): string {
  const game = new Chess();
  for (const san of sanMoves) game.move(san);
  return game.pgn();
}

// Qué texto del coach pedir después del análisis de Stockfish
type CoachMode =
  | { kind: 'explain' }                        // /explain: consejo sobre la posición
  | { kind: 'moveComment'; moveSAN: string }   // /move-comment: tras jugar la PC
  | { kind: 'none' };                          // solo Stockfish

// ─── HOOK: pedidos al coach (/analyze, /explain, /move-comment) ─────────────
// Un solo pedido "vigente" a la vez: empezar uno nuevo (o invalidar) aborta el
// anterior y cambia el id, así una respuesta vieja nunca pisa a una nueva.
function useCoachRequests() {
  const controllerRef = useRef<AbortController | null>(null);
  const requestIdRef  = useRef(0);

  const invalidate = useCallback(() => {
    controllerRef.current?.abort();
    controllerRef.current = null;
    requestIdRef.current += 1;
  }, []);

  const begin = useCallback(() => {
    invalidate();
    const controller = new AbortController();
    controllerRef.current = controller;
    const id = requestIdRef.current;
    return { signal: controller.signal, isCurrent: () => id === requestIdRef.current };
  }, [invalidate]);

  useEffect(() => () => controllerRef.current?.abort(), []);
  return { begin, invalidate };
}


// ─── COMPONENTE: SuggestionRow ────────────────────────────────────────────────
const SuggestionRow: React.FC<{ suggestion: Suggestion; rank: number; isThreat?: boolean }> = ({ suggestion, rank, isThreat }) => (
  <div className={`suggestion-row${isThreat ? ' suggestion-row--threat' : ''}`} role="listitem">
    <span className="suggestion-row__rank">{rank}</span>
    <span className="suggestion-row__san">{suggestion.san}</span>
    <span className={`suggestion-row__score${isThreat ? ' suggestion-row__score--threat' : ''}`}>{suggestion.score}</span>
  </div>
);

// ─── COMPONENTE: ArrowToggle ──────────────────────────────────────────────────
const ArrowToggle: React.FC<{ checked: boolean; onChange: (v: boolean) => void; label?: string }> = ({ checked, onChange, label: labelProp }) => {
  const { t } = useT();
  const label = labelProp ?? t('play.toggle.default');
  const id = useId();
  return (
    <div className="arrow-toggle">
      <label htmlFor={id} className="arrow-toggle__label">
        {checked ? <Eye size={14} aria-hidden="true" /> : <EyeOff size={14} aria-hidden="true" />}
        <span>{label}</span>
      </label>
      <button id={id} role="switch" aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={`arrow-toggle__switch${checked ? ' arrow-toggle__switch--on' : ''}`}>
        <span className="arrow-toggle__thumb" />
        <span className="sr-only">{t(checked ? 'play.toggle.off' : 'play.toggle.on', { label })}</span>
      </button>
    </div>
  );
};

// ─── COMPONENTE: VsComputerPanel ──────────────────────────────────────────────
const VsComputerPanel: React.FC<{
  enabled: boolean; onToggle: () => void;
  bot: BotInfo; onBotChange: (id: string) => void; unlocked: Set<string>;
  mode: GameMode; onModeChange: (m: GameMode) => void;
  isComputerTurn: boolean; gameOver: string | null;
  playerColor: Color; onColorChange: (c: Color) => void;
  timeControlId: string; onTimeControlChange: (id: string) => void;
  /** Partida en curso (ya jugaste): no se cambia rival, modo, color ni reloj. */
  locked: boolean;
  /** La partida recién terminada, ya registrada en el historial. */
  lastRecord: GameRecord | null;
  inProgress: boolean;
  /** Pistas que quedan (null = sin límite). */
  hintsLeft: number | null; canHint: boolean; onHint: () => void;
  canUndo: boolean; onUndo: () => void;
  canOfferDraw: boolean; onOfferDraw: () => void; drawNote: string | null;
  onResign: () => void;
}> = ({
  enabled, onToggle, bot, onBotChange, unlocked, mode, onModeChange, isComputerTurn, gameOver,
  playerColor, onColorChange, timeControlId, onTimeControlChange, locked, lastRecord, inProgress,
  hintsLeft, canHint, onHint, canUndo, onUndo, canOfferDraw, onOfferDraw, drawNote, onResign,
}) => {
  const { t } = useT();
  const progress = useProgress();
  const clockId = useId();
  const botId = useId();
  return (
  <div className="vs-computer-panel">
    <div className="vs-computer-panel__header">
      <div className="vs-computer-panel__title-row">
        <Bot size={14} aria-hidden="true" className="vs-computer-panel__icon" />
        <span className="vs-computer-panel__title">{t('play.vs.title')}</span>
      </div>
      <button role="switch" aria-checked={enabled} onClick={onToggle}
        className={`arrow-toggle__switch${enabled ? ' arrow-toggle__switch--on' : ''}`}
        aria-label={t(enabled ? 'play.vs.toAnalysis' : 'play.vs.toComputer')} title={t(enabled ? 'play.vs.toAnalysis' : 'play.vs.toComputer')}>
        <span className="arrow-toggle__thumb" />
      </button>
    </div>
    {enabled && (
      <div className="vs-computer-panel__body">
        <div className="rival-card">
          <img className="rival-card__avatar" src={bot.avatar} alt="" aria-hidden="true" />
          <div className="rival-card__text">
            <p className="rival-card__name">{bot.name} <span className="rival-card__elo">~{bot.elo}</span></p>
            <p className="rival-card__quote">“{bot.quote}”</p>
          </div>
        </div>
        {!locked && (
          <div className="time-control">
            <label htmlFor={botId} className="color-picker__label"><Swords size={12} aria-hidden="true" /> {t('play.vs.rival')}</label>
            <select id={botId} className="time-control__select" value={bot.id} onChange={e => onBotChange(e.target.value)}>
              {BOTS.map(b => (
                <option key={b.id} value={b.id} disabled={!unlocked.has(b.id)}>
                  {b.name} (~{b.elo}){unlocked.has(b.id) ? '' : t('play.vs.locked')}
                </option>
              ))}
            </select>
          </div>
        )}
        <div className="mode-switch mode-switch--game" role="radiogroup" aria-label={t('play.modeLabel')}>
          {(['partida', 'entrenamiento'] as const).map(m => (
            <button key={m} role="radio" aria-checked={mode === m} disabled={locked}
              className={`mode-switch__option${mode === m ? ' mode-switch__option--active' : ''}`}
              onClick={() => onModeChange(m)}>
              {m === 'partida' ? <Trophy size={13} aria-hidden="true" /> : <Dumbbell size={13} aria-hidden="true" />} {t(`play.mode.${m}`)}
            </button>
          ))}
        </div>
        <p className={`rated-badge${mode === 'partida' ? ' rated-badge--on' : ''}`}>
          {mode === 'partida'
            ? <>{t('play.vs.ratedOn', { hints: HINTS_PER_GAME })} <strong>{progress.rating}</strong></>
            : t('play.vs.ratedOff')}
        </p>
        <div className="color-picker" role="radiogroup" aria-label={t('play.colorLabel')}>
          <span className="color-picker__label"><User size={12} aria-hidden="true" /> {t('play.vs.youPlay')}</span>
          {(['w', 'b'] as const).map(c => (
            <button key={c} role="radio" aria-checked={playerColor === c} disabled={locked}
              className={`color-picker__option${playerColor === c ? ' color-picker__option--active' : ''}`}
              onClick={() => onColorChange(c)}>
              <span className={`color-picker__swatch color-picker__swatch--${c}`} aria-hidden="true" />
              {t(`play.color.${c}`)}
            </button>
          ))}
        </div>
        <div className="time-control">
          <label htmlFor={clockId} className="color-picker__label"><Timer size={12} aria-hidden="true" /> {t('play.vs.clock')}</label>
          <select id={clockId} className="time-control__select" value={timeControlId} disabled={locked}
            onChange={e => onTimeControlChange(e.target.value)}>
            <option value="none">{t('play.vs.noClock')}</option>
            {TIME_CONTROLS.map(g => (
              <optgroup key={g.group} label={t(`clock.group.${g.group}`)}>
                {g.items.map(i => <option key={i.id} value={i.id}>{i.id} · {t(`clock.group.${g.group}`)}</option>)}
              </optgroup>
            ))}
          </select>
        </div>
        <p className="time-control__hint">
          {locked
            ? t('play.vs.lockedHint')
            : t('play.vs.lockHint')}
        </p>
        {isComputerTurn && !gameOver && (
          <div className="vs-computer-panel__thinking" role="status">
            <Loader2 size={12} className="spin" aria-hidden="true" />
            {t('play.vs.thinking', { name: bot.name })}
          </div>
        )}
        {gameOver && (
          <div className="vs-computer-panel__gameover" role="status">
            {gameOver}
            {lastRecord?.rated && (
              <span className="vs-computer-panel__elo">
                {t('play.vs.elo', { rating: String(progress.rating), delta: `${lastRecord.ratingDelta >= 0 ? '+' : ''}${lastRecord.ratingDelta}` })}
              </span>
            )}
          </div>
        )}
        {drawNote && <p className="draw-note" role="status">{drawNote}</p>}
        {inProgress && (
          <div className="game-actions">
            <button className="btn-secondary" onClick={onHint} disabled={!canHint}
              title={hintsLeft === null ? t('play.vs.hint') : t('play.vs.hintsLeft', { count: hintsLeft })}>
              <Lightbulb size={13} aria-hidden="true" /> {t('play.vs.hint')}{hintsLeft !== null && ` (${hintsLeft})`}
            </button>
            {mode === 'entrenamiento' && (
              <button className="btn-secondary" onClick={onUndo} disabled={!canUndo}>
                <Undo2 size={13} aria-hidden="true" /> {t('play.vs.undo')}
              </button>
            )}
            <button className="btn-secondary" onClick={onOfferDraw} disabled={!canOfferDraw}>
              <Handshake size={13} aria-hidden="true" /> {t('play.vs.draw')}
            </button>
            <button className="btn-secondary btn-secondary--danger" onClick={onResign}>
              <Flag size={13} aria-hidden="true" /> {t('play.vs.resign')}
            </button>
          </div>
        )}
      </div>
    )}
  </div>
  );
};

/** ¿Le alcanza el material a `color` para dar mate? (si no, perder por tiempo es tablas) */
function canStillWin(g: Chess, color: Color): boolean {
  let minors = 0;
  for (const row of g.board()) for (const c of row) {
    if (!c || c.color !== color) continue;
    if (c.type === 'p' || c.type === 'r' || c.type === 'q') return true;
    if (c.type === 'n' || c.type === 'b') minors++;
  }
  return minors >= 2;
}

/** Puntaje de Stockfish (blancas) → peones para `color`. */
const pawnsFor = (score: string, color: Color) => (color === 'w' ? 1 : -1) * scoreToPawns(score);

/** Jugada esperando su clasificación en vivo (llega con el análisis de la posición nueva). */
interface PendingLiveMove {
  ply: number; fenBefore: string; fenAfter: string; uci: string;
  before: EngineLine[]; evalBefore: string | null; prevCapture: string | null;
}
/** Reacción del coach a la última jugada (la misma detección alimenta la barra de evaluación). */
interface LiveMove { ply: number; cls: LiveClass; drop: number; text: string; key: number; }

// ─── COMPONENTE: ExportModal ──────────────────────────────────────────────────
const ExportModal: React.FC<{ pgn: string; fen: string; onClose: () => void }> = ({ pgn, fen, onClose }) => {
  const { t } = useT();
  const [copied, setCopied] = useState<'pgn' | 'fen' | null>(null);
  const copy = (text: string, type: 'pgn' | 'fen') => {
    navigator.clipboard.writeText(text).then(() => { setCopied(type); setTimeout(() => setCopied(null), 1800); });
  };
  const downloadPGN = () => {
    const blob = new Blob([pgn], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = `${t('play.export.fileName')}-${Date.now()}.pgn`; a.click();
    URL.revokeObjectURL(url);
  };
  useEffect(() => {
    const h = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', h);
    return () => document.removeEventListener('keydown', h);
  }, [onClose]);

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label={t('play.export.title')}
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal">
        <div className="modal__header">
          <span className="modal__title">{t('play.export.title')}</span>
          <button className="modal__close" onClick={onClose} aria-label={t('play.export.close')} title={t('play.export.close')}><X size={16} aria-hidden="true" /></button>
        </div>
        <div className="modal__body">
          <p className="modal__label">PGN</p>
          <pre className="modal__pre">{pgn || t('play.export.empty')}</pre>
          <div className="modal__actions">
            <button className="btn-secondary" onClick={() => copy(pgn, 'pgn')}><Copy size={13} aria-hidden="true" />{copied === 'pgn' ? t('play.export.copied') : t('play.export.copy')}</button>
            <button className="btn-secondary" onClick={downloadPGN}><Download size={13} aria-hidden="true" />{t('play.export.download')}</button>
          </div>
          <p className="modal__label" style={{ marginTop: '1rem' }}>{t('play.export.fen')}</p>
          <pre className="modal__pre modal__pre--fen">{fen}</pre>
          <div className="modal__actions">
            <button className="btn-secondary" onClick={() => copy(fen, 'fen')}><Copy size={13} aria-hidden="true" />{copied === 'fen' ? t('play.export.copied') : t('play.export.copyFen')}</button>
          </div>
        </div>
      </div>
    </div>
  );
};

// ─── HOOK: menú desplegable (se cierra al tocar afuera o con Escape) ─────────
function usePopover() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return { open, setOpen, ref };
}

// ─── COMPONENTE: BoardSettings (tuerca: ayudas visuales del tablero) ─────────
const BoardSettings: React.FC<{
  showArrows: boolean; onArrowsChange: (v: boolean) => void;
  showThreats: boolean; onThreatsChange: (v: boolean) => void;
  /** Partida sin ayudas en curso: las flechas no se pueden prender. */
  locked?: boolean;
}> = ({ showArrows, onArrowsChange, showThreats, onThreatsChange, locked }) => {
  const { t } = useT();
  const { open, setOpen, ref } = usePopover();
  return (
    <div ref={ref} className="board-settings">
      <button onClick={() => setOpen(v => !v)} className={`btn-icon${open ? ' btn-icon--active' : ''}`}
        aria-label={t('play.settings.label')} title={t('play.settings.short')} aria-haspopup="true" aria-expanded={open}>
        <Settings size={18} aria-hidden="true" />
      </button>
      {open && (
        <div className="board-settings__menu" role="group" aria-label={t('play.settings.group')}>
          <p className="header-settings__section-label board-settings__title">{t('play.settings.title')}</p>
          {/* El tema del tablero vive en el panel de accesibilidad: acá, un acceso directo */}
          <button type="button" className="btn-secondary board-settings__theme"
            onClick={() => { setOpen(false); a11yPanelOpen.set(true); }}>
            <Palette size={14} aria-hidden="true" /> {t('play.settings.theme')}
          </button>
          {locked ? (
            <p className="board-settings__locked">{t('play.settings.locked')}</p>
          ) : (<>
            <ArrowToggle checked={showArrows} onChange={onArrowsChange} label={t('play.settings.own')} />
            <ArrowToggle checked={showThreats} onChange={onThreatsChange} label={t('play.settings.threats')} />
          </>)}
        </div>
      )}
    </div>
  );
};

// ─── COMPONENTE: SoundToggle (sonido de las piezas) ──────────────────────────
const SoundToggle: React.FC = () => {
  const [on, setOn] = useSoundEnabled();
  const { t } = useT();
  const label = t(on ? 'play.sound.mute' : 'play.sound.unmute');
  return (
    <button onClick={() => setOn(!on)} className="btn-icon btn-icon--header"
      aria-label={label} title={label} aria-pressed={on}>
      {on ? <Volume2 size={18} aria-hidden="true" /> : <VolumeX size={18} aria-hidden="true" />}
    </button>
  );
};

// ─── COMPONENTE: HeaderSettings (elegir entrenador) ───────────────────────────
const HeaderSettings: React.FC<{
  coachId: string; onCoachChange: (id: string) => void;
}> = ({ coachId, onCoachChange }) => {
  const { open, setOpen, ref } = usePopover();

  const { t } = useT();
  const current = coachInfo(coachId);

  return (
    <div ref={ref} className="header-settings">
      <button className="header-settings__trigger" aria-haspopup="true" aria-expanded={open}
        aria-label={t('play.coachPicker.label', { name: current.label })} onClick={() => setOpen(v => !v)}>
        <img className="coach-avatar" src={current.avatar} alt="" aria-hidden="true" />
        <span className="header-settings__name">{current.label}</span>
        <ChevronDown size={14} aria-hidden="true" className="header-settings__gear" />
      </button>
      {open && (
        <div className="header-settings__dropdown" role="menu" aria-label={t('play.coachPicker.menu')}>
          <p className="header-settings__section-label">{t('play.coachPicker.title')}</p>
          {COACH_LIST.map(({ id, label, avatar, blurb }) => (
            <button key={id} role="menuitem"
              className={`header-settings__option${coachId === id ? ' header-settings__option--active' : ''}`}
              onClick={() => { onCoachChange(id); setOpen(false); }}>
              <img className="coach-avatar coach-avatar--sm" src={avatar} alt="" aria-hidden="true" loading="lazy" />
              <span className="header-settings__option-text">
                <span>{label}</span>
                <span className="header-settings__option-blurb">{blurb}</span>
              </span>
            </button>
          ))}
          <p className="header-settings__note">
            {t('play.coachPicker.note')}
          </p>
        </div>
      )}
    </div>
  );
};

// ─── APP PRINCIPAL ────────────────────────────────────────────────────────────
const App: React.FC = () => {
  const { t: tr } = useT();
  // Partida guardada (se retoma al recargar la página)
  const [restored] = useState(restoreGame);
  const saved = restored.saved;
  const [game, setGame]               = useState(() => new Chess(restored.fens[saved?.step ?? 0]));
  const gameRef                       = useRef(game);
  const [history, setHistory]         = useState<string[]>(restored.fens);
  const historyRef                    = useRef<string[]>(restored.fens);
  // Jugadas en SAN, en paralelo a `history`: sanHistory[i] lleva de history[i]
  // a history[i + 1]. Es lo que se manda al backend (no se reconstruye de FENs).
  const [sanHistory, setSanHistory]   = useState<string[]>(restored.sans);
  const sanHistoryRef                 = useRef<string[]>(restored.sans);
  const [currentStep, setCurrentStep] = useState(saved?.step ?? 0);
  const currentStepRef                = useRef(saved?.step ?? 0);

  const [coachId, setCoachId]         = useState<string>(() => { const c = loadCoachId(); return isCoachId(c) ? c : DEFAULT_COACH; });
  const coachIdRef                    = useRef(coachId);
  const [analysis, setAnalysis]       = useState<AnalysisResponse | null>(null);
  const analysisRef                   = useRef<AnalysisResponse | null>(null);
  const [loadingAnalysis, setLoadingAnalysis] = useState(false);
  // Contra la PC, las flechas arrancan apagadas: así la partida suma al ELO
  const [showArrows, setShowArrows]   = useState(() => !(saved?.vsComputer ?? true));
  const [showThreats, setShowThreats] = useState(() => !(saved?.vsComputer ?? true));
  const showArrowsRef                 = useRef(showArrows);
  const showThreatsRef                = useRef(showThreats);


  // Modo vs Computadora (es el modo por defecto; sin él, análisis libre)
  const [vsComputer, setVsComputer]         = useState(saved?.vsComputer ?? true);
  const vsComputerRef                       = useRef(vsComputer);
  useEffect(() => { vsComputerRef.current = vsComputer; }, [vsComputer]);
  const [playerColor, setPlayerColor]       = useState<Color>(saved?.playerColor ?? 'w');
  const playerColorRef                      = useRef<Color>(playerColor);
  useEffect(() => { playerColorRef.current = playerColor; }, [playerColor]);
  // Rival de la escalera (su nivel es la fuerza de la PC; su estilo, cómo juega)
  const [botId, setBotId]                   = useState(() =>
    (saved?.botId ? botById(saved.botId) : botByLevel(saved?.difficulty ?? 3)).id);
  const bot                                 = botById(botId);
  const difficulty                          = bot.level;
  const botRef                              = useRef(bot);
  const difficultyRef                       = useRef(difficulty);
  useEffect(() => { botRef.current = bot; difficultyRef.current = bot.level; }, [bot]);
  // Partida (sin ayudas, puntuable) o Entrenamiento (ayudas y deshacer libres)
  const [mode, setMode]                     = useState<GameMode>(saved?.mode ?? 'partida');
  const modeRef                             = useRef(mode);
  useEffect(() => { modeRef.current = mode; }, [mode]);
  const [hintsUsed, setHintsUsed]           = useState(saved?.hintsUsed ?? 0);
  const hintsUsedRef                        = useRef(hintsUsed);
  useEffect(() => { hintsUsedRef.current = hintsUsed; }, [hintsUsed]);
  // Pista vigente: para qué posición y cuánto muestra (1 = la pieza, 2 = la jugada)
  const [hint, setHint]                     = useState<{ fen: string; level: 1 | 2 } | null>(null);
  const [drawNote, setDrawNote]             = useState<string | null>(null);
  const lastDrawOfferRef                    = useRef(-99);
  const [gameOver, setGameOver]             = useState<string | null>(saved?.gameOver ?? null);
  const gameOverRef                         = useRef(gameOver);
  useEffect(() => { gameOverRef.current = gameOver; }, [gameOver]);
  // Partida con ayudas (flechas, volver atrás, cambiar de color): no suma al ELO
  const [assisted, setAssisted]             = useState(saved?.assisted ?? false);
  const assistedRef                         = useRef(assisted);
  const markAssisted = useCallback(() => { assistedRef.current = true; setAssisted(true); }, []);
  // Ya quedó en el historial (no registrar dos veces la misma partida)
  const recordedRef                         = useRef(saved?.recorded ?? false);
  // Cada vuelta atrás: jugadas previas y las descartadas (para la revisión)
  const takebacksRef                        = useRef<Takeback[]>(saved?.takebacks ?? []);
  // Nivel más bajo que usó la PC en esta partida (cambiar a un nivel fácil al
  // final no cuenta como victoria contra el difícil)
  const minLevelRef                         = useRef<number>(saved?.difficulty ?? 4);
  const [lastRecord, setLastRecord]         = useState<GameRecord | null>(null);
  // Clasificación en vivo de la última jugada (reacción del coach y destello de la barra)
  const [liveMove, setLiveMove]             = useState<LiveMove | null>(null);
  const pendingMoveRef                      = useRef<PendingLiveMove | null>(null);
  const liveKeyRef                          = useRef(0);
  // Le toca a la PC: se deriva del tablero (no es un estado aparte que se
  // pueda desincronizar). Solo en la última posición de la partida.
  const isComputerTurn = vsComputer && !gameOver && !game.isGameOver()
    && currentStep === history.length - 1 && game.turn() !== playerColor;
  const computerMovingRef                   = useRef(false);
  // Cambia cada vez que el usuario altera el tablero (mover, navegar, reiniciar,
  // activar/desactivar vs PC). Un /move que vuelve con otra versión se descarta.
  const boardVersionRef                     = useRef(0);

  // ─── Partidas con reloj (solo vs Computadora) ──────────────────────────────
  const [timeControlId, setTimeControlId]   = useState(saved?.timeControlId ?? 'none');
  // timeControlById devuelve siempre el mismo objeto: referencia estable
  const timeControl: TimeControl | null     = vsComputer ? timeControlById(timeControlId) : null;
  const timed                               = !!timeControl;
  const timeControlRef                      = useRef<TimeControl | null>(null);
  useEffect(() => { timeControlRef.current = timeControl; }, [timeControl]);
  // Por jugada (mismo índice que sanHistory): ms usados y evaluación posterior
  const moveTimesRef                        = useRef<number[]>([]);
  const evalsRef                            = useRef<(string | null)[]>([]);
  const [quickTipText, setQuickTipText]     = useState<string | null>(null);
  // Última jugada del jugador con su consejo: se corrige al llegar la evaluación
  const lastTipRef                          = useRef<(TipInput & { ply: number }) | null>(null);
  const [review, setReview]                 = useState<{ status: 'loading' | 'done' | 'error'; text: string } | null>(null);
  const gameIdRef                           = useRef(0); // cambia al reiniciar: descarta repasos viejos

  // Repaso del coach al terminar una partida con reloj (una sola llamada al LLM)
  const requestReview = useCallback(async (result: string, flagged: Color | null = null) => {
    const tc = timeControlRef.current;
    const moves = sanHistoryRef.current;
    if (!tc || moves.length < 2) return;
    const gameId = gameIdRef.current;
    setReview({ status: 'loading', text: '' });
    try {
      const res = await fetch(`${API_URL}/time-review`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          coachId: coachIdRef.current, playerColor: playerColorRef.current, timeControl: tc,
          moves, times: moveTimesRef.current.map(Math.round), evals: evalsRef.current, result, flagged,
          lang: lang.get(),
        }),
      });
      const data = await res.json().catch(() => null);
      if (gameId !== gameIdRef.current) return;
      setReview(res.ok && typeof data?.review === 'string'
        ? { status: 'done', text: data.review }
        : { status: 'error', text: typeof data?.error === 'string' ? data.error : tNow('play.review.error') });
    } catch {
      if (gameId === gameIdRef.current) setReview({ status: 'error', text: tNow('play.review.offline') });
    }
  }, []);

  // Partida terminada contra la PC: al historial (y al ELO, si fue sin ayudas)
  const timeControlIdRef = useRef(timeControlId);
  useEffect(() => { timeControlIdRef.current = timeControlId; }, [timeControlId]);
  const recordFinish = useCallback((text: string, winner: Color | null) => {
    if (!vsComputerRef.current || recordedRef.current) return;
    const moves = sanHistoryRef.current;
    const me = playerColorRef.current;
    const myMoves = me === 'w' ? Math.ceil(moves.length / 2) : Math.floor(moves.length / 2);
    if (myMoves < 1) return; // no jugaste nada: no cuenta
    recordedRef.current = true;
    const result: GameResult = winner === null ? 'draw' : winner === me ? 'win' : 'loss';
    const coach = coachIdRef.current;
    setLastRecord(recordGame({
      coachId: isCoachId(coach) ? coach : DEFAULT_COACH,
      level: Math.min(minLevelRef.current, difficultyRef.current),
      playerColor: me, result, endText: text, moves: [...moves],
      timeControlId: timeControlIdRef.current,
      rated: modeRef.current === 'partida' && !assistedRef.current,
      botId: botRef.current.id, mode: modeRef.current, hintsUsed: hintsUsedRef.current,
      takebacks: takebacksRef.current.length ? [...takebacksRef.current] : undefined,
    }));
  }, []);

  // Se acabó el tiempo de `c`
  const handleFlag = useCallback((c: Color) => {
    boardVersionRef.current += 1; // descarta un /move en vuelo
    computerMovingRef.current = false;
    const winner: Color = c === 'w' ? 'b' : 'w';
    const who = tNow(c === playerColorRef.current ? 'play.over.flagYou' : 'play.over.flagPc');
    const canWin = canStillWin(gameRef.current, winner);
    const text = canWin
      ? tNow('play.over.flagWin', { who, side: tNow(`play.color.${winner}`) })
      : tNow('play.over.flagDraw', { who, side: tNow(`play.color.${winner}`) });
    setGameOver(text);
    announce(text, { assertive: true });
    recordFinish(text, canWin ? winner : null);
    requestReview(text, c);
  }, [requestReview, recordFinish]);

  const {
    state: clockState, timeLeft: clockTimeLeft, press: clockPress, stop: clockStop, reset: clockReset,
  } = useChessClock(timeControl, handleFlag);

  const [chatLog, setChatLog]         = useState<ChatMessage[]>([]);
  const [chatInput, setChatInput]     = useState('');
  const [loadingChat, setLoadingChat] = useState(false);
  const [showExport, setShowExport]   = useState(false);
  // Celular: pestañas debajo del tablero (Coach / Jugadas / Chat)
  const [sideTab, setSideTab]         = useState<'coach' | 'moves' | 'chat'>('coach');
  // Sección visible. La partida sigue en memoria mientras estudiás aperturas.
  // Si abriste un link de partida (?sala=...), arranca en la pestaña En línea
  const [view, setView]               = useState<'home' | 'play' | 'study' | 'prophylaxis' | 'puzzles' | 'online' | 'review'>(() => (roomFromUrl() ? 'online' : 'home'));
  // Cambiar de sección corta la voz del coach
  useEffect(() => stopSpeech(), [view]);
  // Revisión abierta: la partida y a qué vista se vuelve al cerrarla
  const [reviewing, setReviewing]     = useState<{ req: ReviewRequest; from: 'home' | 'play' | 'online'; key: number } | null>(null);
  const openReview = useCallback((req: ReviewRequest, from: 'home' | 'play' | 'online') => {
    setReviewing({ req, from, key: Date.now() });
    setView('review');
    window.scrollTo({ top: 0 });
  }, []);

  const [analysisError, setAnalysisError] = useState<string | null>(null);
  const [loadingCoach, setLoadingCoach]   = useState(false);

  const coachRequests = useCoachRequests();

  // ─── Clasificación en vivo de tu jugada ─────────────────────────────────────
  // Con el análisis de la posición nueva (la evaluación de después) y el de la
  // anterior, la jugada se clasifica con los mismos umbrales que la revisión.
  const resolveLiveMove = useCallback((fen: string, after: Suggestion[]) => {
    const pend = pendingMoveRef.current;
    if (!pend || pend.fenAfter !== fen) return;
    // La partida cambió (deshacer, reiniciar): esa jugada ya no está
    if (historyRef.current[pend.ply + 1] !== fen) { pendingMoveRef.current = null; return; }
    pendingMoveRef.current = null;
    const r = classifyMove({
      fenBefore: pend.fenBefore, uci: pend.uci, before: pend.before,
      evalBefore: pend.evalBefore, evalAfter: after[0]?.score ?? null, prevCapture: pend.prevCapture,
    });
    const lost = lostPiece(fen, after[0]?.uci);
    const coach = isCoachId(coachIdRef.current) ? coachIdRef.current : DEFAULT_COACH;
    liveKeyRef.current += 1;
    setLiveMove({ ply: pend.ply, cls: r.cls, drop: r.drop, text: reactionFor(coach, r.cls, lost as PieceSymbol | null), key: liveKeyRef.current });
  }, []);

  /** Si el análisis de tu jugada se canceló (movió la PC), se pide aparte. */
  const ensureLiveMove = useCallback(() => {
    const pend = pendingMoveRef.current;
    if (!pend) return;
    fetch(`${API_URL}/analyze`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ fen: pend.fenAfter }),
    })
      .then(r => (r.ok ? r.json() : null))
      .then(d => { if (d && Array.isArray(d.suggestions)) resolveLiveMove(pend.fenAfter, d.suggestions); })
      .catch(() => { /* sin reacción: no pasa nada */ });
  }, [resolveLiveMove]);

  // ─── fetchAnalysis: 1) Stockfish (/analyze, rápido) → flechas y barra
  //                    2) texto del coach (/explain o /move-comment, LLM)
  // Todo comparte el mismo pedido vigente: si la posición cambia, se aborta.
  const fetchAnalysis = useCallback(async (
    fen: string, coach: string, moves: string[], mode: CoachMode = { kind: 'explain' },
  ) => {
    // Partida sin ayudas en curso: el coach mira en silencio (habla en la revisión)
    if (vsComputerRef.current && modeRef.current === 'partida' && !gameOverRef.current) mode = { kind: 'none' };
    const { signal, isCurrent } = coachRequests.begin();
    const post = (path: string, body: unknown) => fetch(`${API_URL}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal,
    });
    const isAbort = (err: unknown) => err instanceof Error && err.name === 'AbortError';

    setLoadingAnalysis(true);
    setLoadingCoach(mode.kind !== 'none');
    setAnalysisError(null);

    // 1) Stockfish
    let serverMessage: string | null = null; // p.ej. "motor no disponible" (503) o rate limit (429)
    try {
      const res = await post('/analyze', { fen });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        if (typeof body?.error === 'string' && (res.status === 503 || res.status === 429)) {
          serverMessage = body.error;
        }
        throw new Error(`HTTP ${res.status}`);
      }
      const data = await res.json();
      if (!isCurrent()) return;
      const next: AnalysisResponse = {
        fen,
        suggestions: data.suggestions ?? [],
        threatSuggestions: data.threatSuggestions ?? [],
        explanation: '',
      };
      setAnalysis(next);
      analysisRef.current = next;
      setLoadingAnalysis(false);

      // La jugada que llevó acá, si esperaba su clasificación: reacción del coach
      resolveLiveMove(fen, next.suggestions);

      // Evaluación tras la jugada que llevó a esta posición (para el repaso)
      const idx = historyRef.current.lastIndexOf(fen);
      if (idx > 0 && next.suggestions[0]) {
        evalsRef.current[idx - 1] = next.suggestions[0].score;
        // Si esa fue la última jugada del jugador en una partida con reloj y
        // perdió mucho, el consejo rápido pasa a hablar de eso
        const tip = lastTipRef.current;
        // En modo Partida el consejo no delata errores (sería una ayuda)
        if (tip && tip.ply === idx - 1 && modeRef.current !== 'partida') {
          const before = evalsRef.current[idx - 2] ?? '0.2';
          const drop = pawnsFor(before, playerColorRef.current) - pawnsFor(next.suggestions[0].score, playerColorRef.current);
          if (drop >= 2) setQuickTipText(quickTip({ ...tip, evalDrop: drop }));
        }
      }
    } catch (err: unknown) {
      if (!isCurrent() || isAbort(err)) return;
      console.error('[análisis]', err instanceof Error ? err.message : err);
      // No dejar flechas/jugadas de otra posición en pantalla
      setAnalysis(null);
      analysisRef.current = null;
      setAnalysisError(serverMessage ?? tNow('play.analysisError'));
      setLoadingAnalysis(false);
      setLoadingCoach(false);
      return;
    }

    if (mode.kind === 'none') return;

    // 2) Coach. Al navegar rápido por el historial no pedimos texto para cada
    // posición intermedia: esperamos un momento y seguimos solo si sigue vigente.
    if (mode.kind === 'explain') {
      await new Promise(r => setTimeout(r, 400));
      if (!isCurrent()) return;
    }

    try {
      const res = mode.kind === 'explain'
        ? await post('/explain', {
            fen, coachId: coach, moves,
            playerColor: vsComputerRef.current ? playerColorRef.current : null,
            lang: lang.get(),
          })
        : await post('/move-comment', {
            fenAfter: fen, moveSAN: mode.moveSAN, coachId: coach, moves, lang: lang.get(),
          });
      const data = await res.json().catch(() => null);
      if (!isCurrent()) return;

      const text: string = res.ok
        ? (mode.kind === 'explain' ? data?.explanation : data?.comment) ?? ''
        : '';
      const updated: AnalysisResponse = {
        ...(analysisRef.current ?? { suggestions: [] }),
        explanation: text,
        coachAvailable: res.ok && data?.coachAvailable !== false,
        // 429 del rate limit: el backend manda un mensaje entendible
        coachNotice: !res.ok && typeof data?.error === 'string' ? data.error : undefined,
      };
      setAnalysis(updated);
      analysisRef.current = updated;
    } catch (err: unknown) {
      if (!isCurrent() || isAbort(err)) return;
      console.error('[coach]', err instanceof Error ? err.message : err);
      const updated: AnalysisResponse = {
        ...(analysisRef.current ?? { suggestions: [] }),
        explanation: '',
        coachAvailable: false,
      };
      setAnalysis(updated);
      analysisRef.current = updated;
    } finally {
      if (isCurrent()) setLoadingCoach(false);
    }
  }, [coachRequests, resolveLiveMove]);

  useEffect(() => {
    fetchAnalysis(gameRef.current.fen(), coachId, sanHistoryRef.current.slice(0, currentStepRef.current));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ─── checkGameOver ─────────────────────────────────────────────────────────
  const checkGameOver = useCallback((g: Chess): string | null => {
    const text = g.isCheckmate() ? tNow('play.over.mate', { side: tNow(`play.color.${g.turn() === 'w' ? 'b' : 'w'}`) })
      : g.isStalemate() ? tNow('play.over.stalemate')
      : g.isDraw() ? tNow('play.over.draw')
      : null;
    setGameOver(text);
    return text;
  }, []);

  // ─── commitMove: agrega una jugada tras la posición actual ──────────────────
  // Si estabas viendo una jugada vieja, lo que venía después se descarta.
  const commitMove = useCallback((after: Chess, san: string) => {
    const step    = currentStepRef.current;
    const newFen  = after.fen();
    const newHist = [...historyRef.current.slice(0, step + 1), newFen];
    const newSans = [...sanHistoryRef.current.slice(0, step), san];
    const newStep = newHist.length - 1;
    // Contra la PC, jugar desde una posición vieja es volver atrás: se pierde
    // lo puntuable, pero las jugadas descartadas quedan para la revisión
    if (vsComputerRef.current && step < historyRef.current.length - 1) {
      markAssisted();
      takebacksRef.current = [...takebacksRef.current, {
        base: sanHistoryRef.current.slice(0, step), moves: sanHistoryRef.current.slice(step),
      }];
    }

    boardVersionRef.current += 1;
    gameRef.current        = after;
    historyRef.current     = newHist;
    sanHistoryRef.current  = newSans;
    currentStepRef.current = newStep;

    // Reloj: descuenta lo que pensó quien movió (0 si no hay reloj)
    const mover: Color = after.turn() === 'w' ? 'b' : 'w';
    const spent = clockPress(mover);
    moveTimesRef.current = [...moveTimesRef.current.slice(0, step), spent];
    evalsRef.current = evalsRef.current.slice(0, step);
    if (after.isCheckmate()) evalsRef.current[step] = mover === 'w' ? '1-0' : '0-1';

    setGame(new Chess(newFen));
    setHistory(newHist);
    setSanHistory(newSans);
    setCurrentStep(newStep);
    const over = checkGameOver(after);
    if (over) recordFinish(over, after.isCheckmate() ? mover : null);
    if (over && timeControlRef.current) {
      clockStop();
      requestReview(over);
    }
    return { newFen, newSans, spent };
  }, [checkGameOver, clockPress, clockStop, requestReview, recordFinish, markAssisted]);

  // ─── doComputerMove: mueve la PC y luego pide comentario del coach ─────────
  const doComputerMove = useCallback(async (fen: string, level: number) => {
    if (computerMovingRef.current) return;
    computerMovingRef.current = true;
    minLevelRef.current = Math.min(minLevelRef.current, level);
    const boardVersion = boardVersionRef.current;
    const stillValid = () => boardVersion === boardVersionRef.current;

    try {
      if (!stillValid()) return;
      const res = await fetch(`${API_URL}/move`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        // La PC juega con el estilo (y el repertorio) del entrenador elegido
        body: JSON.stringify({
          fen, level, coachId: botRef.current.style,
          // Con reloj, el bot reparte su tiempo (si no, perdería por tiempo)
          clock: timeControlRef.current ? {
            timeLeftMs: Math.round(clockTimeLeft(fen.split(' ')[1] === 'b' ? 'b' : 'w')),
            incMs: timeControlRef.current.inc * 1000,
          } : undefined,
        }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      // Si el usuario reinició/navegó mientras la PC pensaba, descartar
      if (!stillValid()) return;
      const moveStr: string = data.move;
      if (!moveStr) throw new Error('No se recibió movimiento');

      const copy = new Chess(fen);
      const moveResult = copy.move(moveStr);
      if (!moveResult) throw new Error(`Movimiento inválido: ${moveStr}`);

      // commitMove cambia boardVersion: liberamos el flag acá mismo
      computerMovingRef.current = false;
      ensureLiveMove();
      const { newFen, newSans } = commitMove(copy, moveResult.san);

      // Análisis de la posición nueva + comentario del movimiento de la PC.
      // Reemplaza (y aborta) lo pendiente de la posición anterior.
      // Con reloj no se comenta cada jugada con el LLM (sería lento y gastaría
      // la cuota): los consejos son locales y el repaso llega al final.
      fetchAnalysis(newFen, coachIdRef.current, newSans, timeControlRef.current
        ? { kind: 'none' }
        : { kind: 'moveComment', moveSAN: moveResult.san });

    } catch (err) {
      console.error('[doComputerMove]', err);
    } finally {
      // Si el tablero cambió, otro flujo (reset / nuevo turno de la PC) ya maneja estos flags
      if (stillValid()) {
        computerMovingRef.current = false;
      }
    }
  }, [commitMove, fetchAnalysis, clockTimeLeft, ensureLiveMove]);

  // ─── Flechas ───────────────────────────────────────────────────────────────
  const ownArrows = useMemo<BoardArrow[]>(() => {
    if (!showArrows || !analysis?.suggestions) return [];
    // El color sale de --c-arrow-own-1..3 según el orden (ver BoardArrows.tsx)
    return analysis.suggestions.slice(0, 3).map(s => [
      s.uci.slice(0, 2) as Square, s.uci.slice(2, 4) as Square, undefined, 'own',
    ]);
  }, [analysis, showArrows]);

  const threatArrows = useMemo<BoardArrow[]>(() => {
    if (!showThreats || !analysis?.threatSuggestions) return [];
    return analysis.threatSuggestions.slice(0, 3).map(s => [
      s.uci.slice(0, 2) as Square, s.uci.slice(2, 4) as Square, undefined, 'threat',
    ]);
  }, [analysis, showThreats]);

  const arrows = useMemo<BoardArrow[]>(() => [...ownArrows, ...threatArrows], [ownArrows, threatArrows]);

  // ─── onMove: jugada del usuario (Board ya verificó que es legal y, si
  // corona, ya preguntó la pieza) ────────────────────────────────────────────
  const onMove = useCallback((from: Square, to: Square, promotion?: PromotionPiece): boolean => {
    if (vsComputer && (isComputerTurn || gameOver || computerMovingRef.current)) return false;
    if (vsComputer && gameRef.current.turn() !== playerColorRef.current) return false;

    try {
      const before = gameRef.current;
      const copy = new Chess(before.fen());
      const move = copy.move({ from, to, promotion });

      // En modo Partida no se reescribe la historia: solo se mueve en la última
      // posición (mirar jugadas anteriores sí se puede). En Entrenamiento, jugar
      // desde una posición anterior es deshacer.
      const rewinding = vsComputer && currentStepRef.current < historyRef.current.length - 1;
      if (rewinding && modeRef.current === 'partida') return false;

      // Jugada tuya con las flechas prendidas: ya no es puntuable
      if (vsComputer && (showArrowsRef.current || showThreatsRef.current)) markAssisted();
      // Para la reacción del coach: el análisis de la posición de antes (si ya
      // llegó) y la jugada previa (la recaptura obvia no es "genial")
      const step = currentStepRef.current;
      const pre = analysisRef.current?.fen === before.fen() ? analysisRef.current.suggestions : [];
      let prevCapture: string | null = null;
      if (step > 0) {
        try {
          const pm = new Chess(historyRef.current[step - 1]).move(sanHistoryRef.current[step - 1]);
          prevCapture = pm.captured ? pm.to : null;
        } catch { /* sin jugada previa */ }
      }
      const { newFen, newSans, spent } = commitMove(copy, move.san);
      const uci = move.from + move.to + (move.promotion ?? '');
      // En Partida sin ayudas el coach no reacciona: ni se clasifica
      if (!(vsComputerRef.current && modeRef.current === 'partida')) pendingMoveRef.current = {
        ply: step, fenBefore: before.fen(), fenAfter: newFen, uci,
        before: pre.map(s => ({ uci: s.uci, score: s.score })),
        evalBefore: pre[0]?.score ?? evalsRef.current[step - 1] ?? (step === 0 ? '0.2' : null),
        prevCapture,
      };
      // Mate: no hay análisis de después, la reacción sale ya
      if (copy.isCheckmate()) resolveLiveMove(newFen, []);

      // Partida con reloj: consejo de manejo del tiempo, al instante
      const tc = timeControlRef.current;
      if (tc && !copy.isGameOver()) {
        const me = playerColorRef.current;
        const tip: TipInput = {
          coachId: coachIdRef.current, tc, spentMs: spent,
          myLeftMs: clockTimeLeft(me), oppLeftMs: clockTimeLeft(me === 'w' ? 'b' : 'w'),
          moveNumber: parseInt(before.fen().split(' ')[5], 10) || 1,
          forced: before.moves().length <= 1,
          evalDrop: null, // llega después, con el análisis (ver fetchAnalysis)
        };
        lastTipRef.current = { ...tip, ply: newSans.length - 1 };
        setQuickTipText(quickTip(tip));
      }
      // Contra la PC esta posición dura un instante (enseguida mueve ella, ver
      // el efecto de abajo): solo Stockfish, sin gastar una llamada al LLM.
      const vsPcTurn = vsComputer && !copy.isGameOver();
      fetchAnalysis(newFen, coachIdRef.current, newSans, { kind: vsPcTurn ? 'none' : 'explain' });
      return true;
    } catch { return false; }
  }, [vsComputer, isComputerTurn, gameOver, fetchAnalysis, commitMove, clockTimeLeft, markAssisted, resolveLiveMove]);

  // ─── Turno de la PC ─────────────────────────────────────────────────────────
  // Mueve cuando le toca en la última posición de la partida: después de tu
  // jugada, al empezar con negras, al cambiar de color o al reiniciar.
  // (No al navegar a jugadas viejas: eso reescribiría la historia.)
  useEffect(() => {
    if (!vsComputer || gameOver) return;
    if (currentStep !== history.length - 1) return;
    if (game.isGameOver() || game.turn() === playerColor) return;
    // Pausa breve para que se vea tu jugada antes de la respuesta. Si algo
    // cambia antes (reiniciar, cambiar de color/nivel), el timer se cancela.
    const fen = game.fen();
    // Con reloj, la pausa es más corta (corre contra el reloj de la PC)
    const timer = setTimeout(() => { doComputerMove(fen, difficulty); }, timed ? 250 : 600);
    return () => clearTimeout(timer);
  }, [vsComputer, playerColor, game, currentStep, history.length, gameOver, difficulty, doComputerMove, timed]);

  // ─── navigate ───────────────────────────────────────────────────────────────
  // goTo: salta a una posición de la partida (0 = inicio). navigate: ±1.
  const goTo = useCallback((next: number) => {
    if (next === currentStepRef.current) return;
    if (next < 0 || next >= historyRef.current.length) return;
    const fen = historyRef.current[next];
    const ng  = new Chess(fen);
    boardVersionRef.current += 1;
    gameRef.current        = ng;
    currentStepRef.current = next;
    setGame(ng);
    setCurrentStep(next);
    // Pasamos las jugadas hasta ese punto para que el coach sepa qué se jugó
    fetchAnalysis(fen, coachIdRef.current, sanHistoryRef.current.slice(0, next));
  }, [fetchAnalysis]);
  const navigate = useCallback((dir: number) => goTo(currentStepRef.current + dir), [goTo]);

  // Partida con reloj en curso: no se vuelve atrás (ni se cambia reloj/color)
  const timedRunning = timed && !gameOver && sanHistory.length > 0;
  // Mientras piensa la PC no se navega (mismo criterio que los botones)
  const canNavigate = !(vsComputer && isComputerTurn) && !timedRunning;

  // ─── Teclado: ← → jugada anterior/siguiente, Inicio/Fin ─────────────────────
  useEffect(() => {
    if (view !== 'play' || showExport || !canNavigate) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      // No robar las flechas al escribir en el chat ni a un slider/radio enfocado
      const t = e.target as HTMLElement | null;
      // Dentro de la grilla del tablero, las flechas mueven el foco entre casillas
      if (t?.closest('input, textarea, select, [contenteditable="true"], [role="radiogroup"], [role="dialog"], [role="grid"]')) return;
      const last = historyRef.current.length - 1;
      const target =
        e.key === 'ArrowLeft'  ? currentStepRef.current - 1 :
        e.key === 'ArrowRight' ? currentStepRef.current + 1 :
        e.key === 'Home'       ? 0 :
        e.key === 'End'        ? last : null;
      if (target === null) return;
      e.preventDefault();
      goTo(Math.max(0, Math.min(last, target)));
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [view, showExport, canNavigate, goTo]);

  // ─── handleCoachChange ──────────────────────────────────────────────────────
  const handleCoachChange = useCallback((id: string) => {
    setCoachId(id);
    coachIdRef.current = id;
    saveCoachId(id);
    fetchAnalysis(gameRef.current.fen(), id, sanHistoryRef.current.slice(0, currentStepRef.current));
  }, [fetchAnalysis]);

  // ─── handleColorChange ──────────────────────────────────────────────────────
  // Si después del cambio le toca a la PC (p.ej. elegiste negras al empezar),
  // el efecto de "Turno de la PC" la hace mover.
  const handleColorChange = useCallback((c: Color) => {
    if (c === playerColorRef.current) return;
    boardVersionRef.current += 1; // descarta un /move en vuelo
    computerMovingRef.current = false;
    // Cambiar de bando a mitad de partida: deja de ser puntuable
    if (sanHistoryRef.current.length > 0) markAssisted();
    playerColorRef.current = c;
    setPlayerColor(c);
  }, [markAssisted]);

  // ─── toggleVsComputer ───────────────────────────────────────────────────────
  const toggleVsComputer = useCallback(() => {
    // Pasar a análisis libre a mitad de una partida puntuable: avisar antes
    if (vsComputerRef.current && modeRef.current === 'partida' && !assistedRef.current && sanHistoryRef.current.length > 0 && !gameOver
      && !window.confirm(tNow('play.confirm.toAnalysis'))) return;
    boardVersionRef.current += 1; // descarta un /move en vuelo
    computerMovingRef.current = false;
    // En análisis libre movés los dos bandos: esta partida ya no es puntuable
    if (sanHistoryRef.current.length > 0) markAssisted();
    setGameOver(null);
    setVsComputer(v => !v);
  }, [markAssisted, gameOver]);

  // Flechas de ayuda durante una partida contra la PC: deja de ser puntuable
  const setArrowHelp = (kind: 'own' | 'threat', on: boolean) => {
    // En modo Partida (en curso) las flechas no se prenden: ver BoardSettings
    if (on && vsComputer && mode === 'partida' && !gameOver && sanHistory.length > 0) return;
    if (kind === 'own') { showArrowsRef.current = on; setShowArrows(on); }
    else { showThreatsRef.current = on; setShowThreats(on); }
    if (on && vsComputer && !gameOver && sanHistory.length > 0) markAssisted();
  };

  // ─── sendChat: envía historial completo + lo que el coach dijo ──────────────
  const sendChat = useCallback(async () => {
    const safeQ = sanitizeQuestion(chatInput);
    if (!safeQ || loadingChat) return;

    const updated: ChatMessage[] = [...chatLog, { role: 'user', text: safeQ }];
    setChatLog(updated);
    setChatInput('');
    setLoadingChat(true);

    const currentAnalysis = analysisRef.current;
    const answer = await askCoach({
      fen: gameRef.current.fen(),
      question: safeQ,
      history: updated,
      coachId: coachIdRef.current,
      moves: sanHistoryRef.current.slice(0, currentStepRef.current),
      // Pasamos exactamente lo que el coach dijo en el panel
      lastExplanation: currentAnalysis?.explanation || '',
      lastSuggestions: currentAnalysis?.suggestions ?? [],
      lastThreatSuggestions: currentAnalysis?.threatSuggestions ?? [],
      playerColor: vsComputerRef.current ? playerColorRef.current : null,
    });
    setChatLog(prev => [...prev, { role: 'coach', text: answer }]);
    setLoadingChat(false);
  }, [chatInput, chatLog, loadingChat]);

  // Partida contra la PC en curso, con jugadas tuyas, todavía sin terminar
  const myMoveCount = playerColor === 'w' ? Math.ceil(sanHistory.length / 2) : Math.floor(sanHistory.length / 2);
  const gameInProgress = vsComputer && !gameOver && myMoveCount >= 1;

  // Termina la partida en curso con un resultado (abandonar, tablas acordadas)
  const finishNow = useCallback((text: string, winner: Color | null) => {
    boardVersionRef.current += 1; // descarta un /move en vuelo
    computerMovingRef.current = false;
    clockStop();
    setGameOver(text);
    announce(text, { assertive: true });
    setHint(null);
    recordFinish(text, winner);
    if (timeControlRef.current) requestReview(text);
  }, [clockStop, recordFinish, requestReview]);

  // ─── Abandonar (con confirmación: cuenta como derrota) ────────────────────
  const resign = () => {
    if (!gameInProgress) return;
    if (!window.confirm(tNow(mode === 'partida' ? 'play.confirm.resignRated' : 'play.confirm.resign'))) return;
    finishNow(tNow('play.over.resigned', { name: bot.name }), playerColor === 'w' ? 'b' : 'w');
  };

  // ─── Ofrecer tablas: el rival decide según la posición ────────────────────
  // Acepta si va peor, o si está pareja y la partida ya avanzó; si no, sigue.
  // Una oferta cada 6 jugadas, para que no sea un botón de "probar suerte".
  const atLastPosition = currentStep === history.length - 1;
  const canOfferDraw = gameInProgress && !isComputerTurn && atLastPosition;
  const offerDraw = () => {
    if (!canOfferDraw) return;
    const plies = sanHistory.length;
    if (plies - lastDrawOfferRef.current < 6) {
      setDrawNote(tNow('play.drawNote.tooSoon', { name: bot.name }));
      return;
    }
    lastDrawOfferRef.current = plies;
    const score = analysis?.suggestions[0]?.score;
    if (!score) { setDrawNote(tNow('play.drawNote.keepPlaying', { name: bot.name })); return; }
    const pc: Color = playerColor === 'w' ? 'b' : 'w';
    const pcAdv = pawnsFor(score, pc);
    const accept = game.isInsufficientMaterial() || pcAdv <= -1 || (Math.abs(pcAdv) <= 0.3 && plies >= 40);
    if (accept) {
      setDrawNote(null);
      finishNow(tNow('play.over.agreed', { name: bot.name }), null);
    } else {
      setDrawNote(pcAdv > 0.3
        ? tNow('play.drawNote.better', { name: bot.name })
        : tNow('play.drawNote.early', { name: bot.name }));
    }
  };

  // ─── Pista: primero la pieza, después la jugada ───────────────────────────
  // En Partida hay HINTS_PER_GAME por partida (cada nivel de pista gasta una).
  const hintsLeft = mode === 'partida' ? Math.max(0, HINTS_PER_GAME - hintsUsed) : null;
  const myTurnNow = gameInProgress && !isComputerTurn && atLastPosition && game.turn() === playerColor;
  const hintHere = hint && hint.fen === game.fen() ? hint : null;
  const canHint = myTurnNow && !!analysis?.suggestions[0] && (hintHere?.level ?? 0) < 2
    && (hintsLeft === null || hintsLeft > 0);
  const giveHint = () => {
    if (!canHint) return;
    if (mode === 'partida') setHintsUsed(h => h + 1);
    setHint({ fen: game.fen(), level: hintHere ? 2 : 1 });
  };

  // ─── Deshacer (solo Entrenamiento y sin reloj) ────────────────────────────
  // Vuelve a la posición anterior a tu última jugada (y a la respuesta de la
  // PC). Lo descartado queda guardado para la revisión.
  const canUndo = mode === 'entrenamiento' && !timed && gameInProgress;
  const undo = () => {
    if (!canUndo) return;
    const sans = sanHistoryRef.current;
    let i = sans.length - 1;
    while (i >= 0 && ((i % 2 === 0) !== (playerColorRef.current === 'w'))) i--;
    if (i < 0) return;
    boardVersionRef.current += 1; // descarta un /move en vuelo
    computerMovingRef.current = false;
    takebacksRef.current = [...takebacksRef.current, { base: sans.slice(0, i), moves: sans.slice(i) }];
    const newHist = historyRef.current.slice(0, i + 1);
    const newSans = sans.slice(0, i);
    const g = new Chess(newHist[i]);
    gameRef.current = g;
    historyRef.current = newHist;
    sanHistoryRef.current = newSans;
    currentStepRef.current = i;
    evalsRef.current = evalsRef.current.slice(0, i);
    moveTimesRef.current = moveTimesRef.current.slice(0, i);
    setGame(g);
    setHistory(newHist);
    setSanHistory(newSans);
    setCurrentStep(i);
    setHint(null);
    pendingMoveRef.current = null;
    setLiveMove(null);
    fetchAnalysis(g.fen(), coachIdRef.current, newSans);
  };

  // ─── resetGame ──────────────────────────────────────────────────────────────
  // Una partida contra la PC a medio jugar se abandona: cuenta como derrota
  // (si no, reiniciar sería una forma de no perder nunca). Devuelve false si
  // el usuario prefiere seguir jugando.
  const resetGame = (): boolean => {
    if (gameInProgress && myMoveCount >= 2) {
      if (!window.confirm(tNow('play.confirm.resignOngoing'))) return false;
      recordFinish(tNow('play.over.resigned', { name: bot.name }), playerColorRef.current === 'w' ? 'b' : 'w');
    }
    const fresh = new Chess();
    boardVersionRef.current += 1; // descarta un /move en vuelo
    coachRequests.invalidate();   // y cualquier /analyze o /move-comment pendiente
    gameRef.current        = fresh;
    historyRef.current     = [fresh.fen()];
    sanHistoryRef.current  = [];
    currentStepRef.current = 0;
    computerMovingRef.current = false;
    analysisRef.current    = null;

    setGame(fresh);
    setHistory([fresh.fen()]);
    setSanHistory([]);
    setCurrentStep(0);
    setAnalysis(null);
    setChatLog([]);
    setGameOver(null);
    // Reloj y datos de la partida con reloj
    gameIdRef.current += 1;
    clockReset();
    moveTimesRef.current = [];
    evalsRef.current = [];
    lastTipRef.current = null;
    setQuickTipText(null);
    setReview(null);
    // Progreso de la partida nueva
    assistedRef.current = false;
    setAssisted(false);
    recordedRef.current = false;
    takebacksRef.current = [];
    minLevelRef.current = difficultyRef.current;
    setLastRecord(null);
    hintsUsedRef.current = 0;
    setHintsUsed(0);
    setHint(null);
    setDrawNote(null);
    lastDrawOfferRef.current = -99;
    pendingMoveRef.current = null;
    setLiveMove(null);
    // Si jugás con negras, el efecto "Turno de la PC" hace la primera jugada
    fetchAnalysis(fresh.fen(), coachIdRef.current, []);
    return true;
  };

  // Cambiar el reloj empieza una partida nueva
  const handleTimeControlChange = (id: string) => {
    if (!resetGame()) return;
    setTimeControlId(id);
    timeControlIdRef.current = id;
  };

  // Cambiar de rival o de modo (antes de empezar)
  const chooseBot = (id: string) => {
    const b = botById(id);
    botRef.current = b;
    difficultyRef.current = b.level;
    minLevelRef.current = b.level;
    setBotId(b.id);
  };
  const chooseMode = (m: GameMode) => {
    modeRef.current = m;
    setMode(m);
    // Entrenamiento arranca con las flechas; Partida, sin ninguna ayuda
    setArrowHelp('own', m === 'entrenamiento');
    setArrowHelp('threat', m === 'entrenamiento');
  };

  // ─── Inicio: empezar una partida contra un rival de la escalera ───────────
  const startGame = (setup: PlaySetup) => {
    if (!resetGame()) return;
    const color: Color = setup.color === 'random' ? (Math.random() < 0.5 ? 'w' : 'b') : setup.color;
    playerColorRef.current = color;
    setPlayerColor(color);
    chooseBot(setup.botId);
    vsComputerRef.current = true;
    setVsComputer(true);
    chooseMode(setup.mode);
    setView('play');
    window.scrollTo({ top: 0 });
  };

  // Análisis libre: tablero sin rival, con todas las ayudas
  const openAnalysis = () => {
    if (vsComputer) {
      if (!resetGame()) return;
      toggleVsComputer();
    }
    setArrowHelp('own', true);
    setArrowHelp('threat', true);
    setView('play');
  };

  // ─── Guardar la partida en curso (se retoma al recargar) ──────────────────
  useEffect(() => {
    saveGame(sanHistory.length === 0 && !vsComputer ? null : {
      moves: sanHistory, step: currentStep, vsComputer, playerColor, difficulty,
      timeControlId, gameOver, assisted, recorded: recordedRef.current,
      takebacks: takebacksRef.current, botId, mode, hintsUsed,
    });
  }, [sanHistory, currentStep, vsComputer, playerColor, difficulty, timeControlId, gameOver, assisted, botId, mode, hintsUsed]);

  // En mate no hay líneas de Stockfish: el resultado lo da el propio tablero
  const evalScore     = game.isCheckmate()
    ? (game.turn() === 'w' ? '0-1' : '1-0')
    : analysis?.suggestions[0]?.score ?? '0.0';
  const pgn           = useMemo(() => buildPGN(sanHistory), [sanHistory]);
  const orientation: Color = vsComputer ? playerColor : 'w';
  const boardDisabled = vsComputer && (isComputerTurn || !!gameOver);
  const fen           = game.fen();

  // Última jugada que llevó a la posición que estás viendo (para resaltarla)
  const lastMove = useMemo(() => {
    if (currentStep === 0) return null;
    try {
      const m = new Chess(history[currentStep - 1]).move(sanHistory[currentStep - 1]);
      return { from: m.from, to: m.to };
    } catch { return null; }
  }, [history, sanHistory, currentStep]);

  // Revisión de la partida de "Jugar" (siempre la partida completa)
  const canReview = sanHistory.length > 0 && !timedRunning && !isComputerTurn;
  const reviewPlay = () => {
    if (!canReview) return;
    const other: Color = playerColor === 'w' ? 'b' : 'w';
    const players = vsComputer
      ? { [playerColor]: tr('play.you'), [other]: `${bot.name} (~${bot.elo})` } as Record<Color, string>
      : { w: 'Blancas', b: 'Negras' };
    openReview({
      moves: sanHistory, players, orientation,
      playerColor: vsComputer ? playerColor : null, result: gameOver,
      outcome: vsComputer && gameOver ? lastRecord?.result ?? null : null,
      takebacks: vsComputer ? takebacksRef.current : undefined,
    }, 'play');
  };

  // Revisión de una partida del historial
  const reviewRecord = (g: GameRecord) => {
    const other: Color = g.playerColor === 'w' ? 'b' : 'w';
    openReview({
      moves: g.moves,
      players: { [g.playerColor]: tr('play.you'), [other]: (b => `${b.name} (~${b.elo})`)(g.botId ? botById(g.botId) : botByLevel(g.level)) } as Record<Color, string>,
      orientation: g.playerColor, playerColor: g.playerColor, result: g.endText,
      outcome: g.result, takebacks: g.takebacks,
    }, 'home');
  };

  const progress = useProgress();
  const unlocked = useMemo(() => unlockedBots(progress.beatenBots, progress.rating), [progress.beatenBots, progress.rating]);

  // Pista en el tablero: la pieza (nivel 1) y la jugada (nivel 2)
  const hintMove = hintHere ? analysis?.suggestions[0] ?? null : null;
  const hintStyles = useMemo<Record<string, React.CSSProperties> | undefined>(() => (hintMove
    ? { [hintMove.uci.slice(0, 2)]: { background: 'color-mix(in srgb, var(--c-info) 45%, transparent)', boxShadow: 'inset 0 0 0 3px var(--c-info)' } }
    : undefined), [hintMove]);
  const hintArrows = useMemo<BoardArrow[]>(() => (hintMove && hintHere?.level === 2
    ? [...arrows, [hintMove.uci.slice(0, 2) as Square, hintMove.uci.slice(2, 4) as Square, undefined, 'hint']]
    : arrows), [arrows, hintMove, hintHere]);

  // Mismo corte que el CSS de dos columnas (ver .app-main en index.css)
  const twoColumns = useMediaQuery(TWO_COLUMNS_QUERY);
  // Lista de jugadas a la izquierda: solo con lugar para tres columnas
  const showMoveList = useMediaQuery(WIDE_QUERY) && view === 'play';
  const vsPanel = (
    <VsComputerPanel
      enabled={vsComputer} onToggle={toggleVsComputer}
      bot={bot} onBotChange={chooseBot} unlocked={unlocked}
      mode={mode} onModeChange={chooseMode}
      isComputerTurn={isComputerTurn} gameOver={gameOver}
      playerColor={playerColor} onColorChange={handleColorChange}
      timeControlId={timeControlId} onTimeControlChange={handleTimeControlChange}
      locked={gameInProgress} lastRecord={lastRecord} inProgress={gameInProgress}
      hintsLeft={hintsLeft} canHint={canHint} onHint={giveHint}
      canUndo={canUndo} onUndo={undo}
      canOfferDraw={canOfferDraw} onOfferDraw={offerDraw} drawNote={gameOver ? null : drawNote}
      onResign={resign}
    />
  );

  // Panel del coach en partidas con reloj: consejos rápidos y, al final, el repaso
  const timedPanelText = !timeControl ? null
    : gameOver
      ? (review ? (review.status === 'loading' ? tr('play.panel.reviewingClock') : review.text) : null)
      : quickTipText ?? tr('play.panel.clockRunning', { tc: tcLabel(timeControl) });
  const coachPanelTitle = tr(!timeControl ? 'play.panel.coachTip'
    : gameOver ? 'play.panel.gameReview' : 'play.panel.quickTip');
  const lowMs = timeControl ? Math.max(10_000, timeControl.base * 100) : 0;
  const clockFor = (c: Color) => (
    <ChessClock
      remainingMs={clockState.remaining[c]} since={clockState.since}
      running={clockState.active === c} lowMs={lowMs}
      label={tr(c === playerColor ? 'play.panel.yourClock' : 'play.panel.pcClock')}
      announceLow={c === playerColor}
    />
  );

  // El texto del panel del coach: si hay comentario de movimiento de PC, lo mostramos primero
  const coachPanelText = analysisError
    || analysis?.explanation
    || analysis?.coachNotice
    || (analysis?.coachAvailable === false ? tr('play.coachUnavailable') : null)
    || (vsComputer ? tr('play.panel.vsStart', { name: bot.name }) : tr('play.panel.freeStart'));
  // Partida sin ayudas en curso: el coach no da consejos hasta el final
  const quietCoach = vsComputer && mode === 'partida' && !gameOver;
  // El coach pegado al tablero: expresión y frase corta (la explicación larga, en el panel)
  const presenceCoach = coachInfo(coachId);
  const resultSeed = sanHistory.length;
  const presence: { mood: CoachMood; cls: LiveClass | null; text: string; key: number } =
    quietCoach ? { mood: 'neutral', cls: null, text: tr('play.panel.silent'), key: 0 }
    : vsComputer && gameOver && lastRecord
      ? { mood: lastRecord.result === 'win' ? 'contento' : lastRecord.result === 'loss' ? 'preocupado' : 'neutral',
          cls: null, text: resultLine(presenceCoach.id, lastRecord.result, resultSeed), key: -1 }
    : liveMove ? { mood: MOOD_OF[liveMove.cls], cls: liveMove.cls, text: liveMove.text, key: liveMove.key }
    : { mood: 'neutral', cls: null, text: idleLine(presenceCoach.id, resultSeed), key: 0 };
  const hasFullText = !quietCoach && !loadingCoach && !!analysis?.explanation;
  // Si la PC ya respondió cuando llega la reacción, se aclara de qué jugada habla
  const reactionPrefix = liveMove && presence.key === liveMove.key && sanHistory.length - 1 > liveMove.ply
    ? tr('play.panel.aboutMove', { san: sanHistory[liveMove.ply] }) : '';
  const showFullExplanation = () => {
    if (!twoColumns && sideTab !== 'coach') { setSideTab('coach'); setTimeout(showFullExplanation, 0); return; }
    const el = document.getElementById('coach-full');
    if (!el) return;
    el.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'nearest' });
    el.focus({ preventScroll: true });
  };
  const coachPresence = (
    <CoachPresence coach={presenceCoach} mood={presence.mood} cls={presence.cls} text={presence.text}
      reactionKey={presence.key} hasFullText={hasFullText} onShowFull={showFullExplanation}
      busy={!quietCoach && loadingCoach} announcePrefix={reactionPrefix} />
  );
  const quietText = tr('play.panel.quiet', { name: coachInfo(coachId).label });

  // Secciones: pestañas en el header (escritorio) o barra fija abajo (celular)
  const NAV: { id: typeof view; label: string; icon: React.ReactNode }[] = [
    { id: 'home', label: tr('nav.home'), icon: <HomeIcon size={twoColumns ? 14 : 20} aria-hidden="true" /> },
    { id: 'play', label: tr('nav.play'), icon: <Swords size={twoColumns ? 14 : 20} aria-hidden="true" /> },
    { id: 'study', label: tr('nav.study'), icon: <BookOpen size={twoColumns ? 14 : 20} aria-hidden="true" /> },
    { id: 'prophylaxis', label: tr('nav.prophylaxis'), icon: <ShieldAlert size={twoColumns ? 14 : 20} aria-hidden="true" /> },
    { id: 'puzzles', label: tr('nav.puzzles'), icon: <Puzzle size={twoColumns ? 14 : 20} aria-hidden="true" /> },
    { id: 'online', label: tr('nav.online'), icon: <Users size={twoColumns ? 14 : 20} aria-hidden="true" /> },
  ];
  const mainNav = (
    <nav className={twoColumns ? 'view-tabs' : 'bottom-nav'} aria-label={tr('nav.label')}>
      {NAV.map(n => (
        <button key={n.id} className={`${twoColumns ? 'view-tabs__tab' : 'bottom-nav__item'}${view === n.id ? (twoColumns ? ' view-tabs__tab--active' : ' bottom-nav__item--active') : ''}`}
          aria-current={view === n.id ? 'page' : undefined} onClick={() => setView(n.id)}>
          {n.icon} <span>{n.label}</span>
        </button>
      ))}
    </nav>
  );

  // Pestañas del celular: con Chat oculto (Partida sin ayudas) se vuelve a Coach
  const playTabs = [
    { id: 'coach' as const, label: tr('play.tabs.coach') },
    { id: 'moves' as const, label: tr('play.tabs.moves') },
    ...(quietCoach ? [] : [{ id: 'chat' as const, label: tr('play.tabs.chat') }]),
  ];
  const activeTab = playTabs.some(t => t.id === sideTab) ? sideTab : 'coach';
  // Jugadas y Chat: la barra de pestañas sube arriba, para que el panel entre en pantalla
  const selectTab = (id: 'coach' | 'moves' | 'chat') => {
    setSideTab(id);
    if (id === 'coach') return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    requestAnimationFrame(() => document.querySelector('.play-tabs')?.scrollIntoView({ block: 'start', behavior: reduce ? 'auto' : 'smooth' }));
  };
  const onTabKey = (e: React.KeyboardEvent) => {
    const i = playTabs.findIndex(t => t.id === activeTab);
    const next = e.key === 'ArrowRight' ? (i + 1) % playTabs.length
      : e.key === 'ArrowLeft' ? (i - 1 + playTabs.length) % playTabs.length
      : e.key === 'Home' ? 0 : e.key === 'End' ? playTabs.length - 1 : -1;
    if (next < 0) return;
    e.preventDefault();
    setSideTab(playTabs[next].id);
    document.getElementById(`play-tab-${playTabs[next].id}`)?.focus();
  };
  const tabbed = !twoColumns;
  const panelProps = (id: 'coach' | 'moves' | 'chat') => (tabbed
    ? { role: 'tabpanel', id: `play-panel-${id}`, 'aria-labelledby': `play-tab-${id}`, className: 'play-tabpanel' }
    : { className: 'play-tabpanel' });

  return (
    <>
      <a href="#main-content" className="skip-link">{tr('nav.skip')}</a>
      <div className="app-shell">
        <header className="app-header" role="banner">
          <button className="app-header__brand" onClick={() => setView('home')} aria-label={tr('nav.goHome', { name: APP_NAME })}>
            <img src={`${import.meta.env.BASE_URL}logo.svg`} alt="" aria-hidden="true" width={24} height={24} className="app-header__logo" />
            <h1 className="app-header__title">{APP_NAME}</h1>
          </button>
          {twoColumns && mainNav}
          <SoundToggle />
          <LanguageSelect />
          <A11yButton />
          <HeaderSettings coachId={coachId} onCoachChange={handleCoachChange} />
        </header>

        <main id="main-content" className={`app-main${showMoveList ? ' app-main--moves' : ''}${view === 'study' || view === 'prophylaxis' || view === 'puzzles' ? ' app-main--study' : ''}`}>
          {view === 'home' ? (
            <Home
              onPlay={startGame}
              resumable={gameInProgress ? { botId, moves: sanHistory.length, mode } : null}
              onResume={() => setView('play')}
              onOpenings={() => setView('study')}
              onOnline={() => setView('online')}
              onProphylaxis={() => setView('prophylaxis')}
              onPuzzles={() => setView('puzzles')}
              onAnalysis={openAnalysis}
              onReviewGame={reviewRecord}
            />
          ) : view !== 'play' ? (
            <Suspense fallback={<div className="view-loading" role="status"><Loader2 size={18} className="spin" aria-hidden="true" /> {tr('common.loading')}</div>}>
              {view === 'review' && reviewing ? (
                <GameReview key={reviewing.key} request={reviewing.req} coachId={coachId}
                  coachName={coachInfo(coachId).label}
                  coachAvatar={coachInfo(coachId).avatar}
                  onClose={() => setView(reviewing.from)} />
              ) : view === 'online' ? <OnlineGame onReview={req => openReview(req, 'online')} />
                : view === 'prophylaxis' ? <Prophylaxis coachId={coachId} />
                : view === 'puzzles' ? <Puzzles coachId={coachId} />
                : <OpeningStudy coachId={coachId} />}
            </Suspense>
          ) : (<>
          {showMoveList && (
            <MoveList sans={sanHistory} current={currentStep} onSelect={goTo} disabled={!canNavigate} />
          )}
          <section className="board-section" aria-label={tr('play.boardLabel')}>
            <EvalBar score={evalScore} loading={loadingAnalysis} flipped={orientation === 'b'} hidden={quietCoach}
              flashKey={!quietCoach && liveMove && liveMove.drop >= 2 && currentStep > liveMove.ply && currentStep - liveMove.ply <= 2 ? liveMove.key : null} />
            <div className={`board-clocks${timeControl ? ' board-clocks--timed' : ''}`}>
            <Board
              fen={fen}
              orientation={orientation}
              // Contra la PC solo movés tus piezas, y no mientras ella piensa
              // (en Partida, solo en la última posición: mirar atrás sí, reescribir no)
              movable={vsComputer
                ? (boardDisabled || (mode === 'partida' && !atLastPosition) ? null : playerColor)
                : 'both'}
              onMove={onMove}
              arrows={hintArrows}
              squareStyles={hintStyles}
              lastMove={lastMove}
              animationDuration={180}
              // Con reloj, mientras piensa la PC no se atenúa: podés dejar un premove
              dimmed={boardDisabled && !gameOver && !timed}
              premoveColor={vsComputer && timed && !gameOver && atLastPosition ? playerColor : null}
              actors={vsComputer ? actorsFor(playerColor, 'computer') : undefined}
            />
            {timeControl && (
              <>
                <div className="board-clocks__slot board-clocks__slot--top">{clockFor(orientation === 'w' ? 'b' : 'w')}</div>
                <div className="board-clocks__slot board-clocks__slot--bottom">{clockFor(orientation)}</div>
              </>
            )}
            </div>
          </section>

          {!twoColumns && <div className="play-presence">{coachPresence}</div>}

          <nav className="board-controls" aria-label={tr('play.controls.label')}>
            <button onClick={() => navigate(-1)} disabled={currentStep === 0 || !canNavigate}
              className="btn-icon" aria-label={tr('play.controls.prev')} title={tr('play.controls.prev')}>
              <ChevronLeft size={20} aria-hidden="true" />
            </button>
            <span className="board-controls__step" aria-live="polite" aria-atomic="true">
              {currentStep > 0 ? <><span className="board-controls__step-word">{tr('play.controls.move')} </span>{currentStep}</> : tr('play.controls.start')}
            </span>
            <button onClick={() => navigate(1)} disabled={currentStep === history.length - 1 || !canNavigate}
              className="btn-icon" aria-label={tr('play.controls.next')} title={tr('play.controls.next')}>
              <ChevronRight size={20} aria-hidden="true" />
            </button>
            <BoardSettings
              locked={quietCoach}
              showArrows={showArrows} onArrowsChange={v => setArrowHelp('own', v)}
              showThreats={showThreats} onThreatsChange={v => setArrowHelp('threat', v)}
            />
            {/* Acciones con nombre visible: al lado del ícono en escritorio, debajo en celular */}
            <button onClick={reviewPlay} disabled={!canReview} className="btn-icon btn-labeled"
              title={tr(canReview ? 'play.controls.reviewTitle' : 'play.controls.reviewDisabled')}>
              <ClipboardCheck size={18} aria-hidden="true" /><span className="btn-labeled__text">{tr('play.controls.review')}</span>
            </button>
            <button onClick={() => setShowExport(true)} className="btn-icon btn-labeled" title={tr('play.controls.exportTitle')}>
              <Download size={18} aria-hidden="true" /><span className="btn-labeled__text">{tr('play.controls.export')}</span>
            </button>
            <button onClick={resetGame} className="btn-icon btn-icon--danger btn-labeled" title={tr('play.controls.resetTitle')}>
              <RotateCcw size={18} aria-hidden="true" /><span className="btn-labeled__text">{tr('play.controls.reset')}</span>
            </button>
            <MoveInput />
          </nav>

          <aside className="side-panel side-panel--play" aria-label={tr('play.panel.label')}>
            {twoColumns && coachPresence}
            {tabbed && (
              <div className="play-tabs" role="tablist" aria-label={tr('play.panel.label')} onKeyDown={onTabKey}>
                {playTabs.map(t => (
                  <button key={t.id} id={`play-tab-${t.id}`} role="tab" type="button"
                    aria-selected={activeTab === t.id} aria-controls={`play-panel-${t.id}`}
                    tabIndex={activeTab === t.id ? 0 : -1}
                    className={`play-tabs__tab${activeTab === t.id ? ' play-tabs__tab--active' : ''}`}
                    onClick={() => selectTab(t.id)}>
                    {t.label}
                  </button>
                ))}
              </div>
            )}
            {(!tabbed || activeTab === 'coach') && <div {...panelProps('coach')}>
            {vsPanel}

            {gameOver && canReview && (
              <button className="btn-primary review-cta" onClick={reviewPlay}>
                <ClipboardCheck size={16} aria-hidden="true" /> {tr('play.panel.reviewGame')}
              </button>
            )}

            {!quietCoach && <Collapsible
              defaultOpen={false}
              title={
                loadingAnalysis
                  ? <><Loader2 size={12} className="spin" aria-hidden="true" /><span style={{ marginLeft: 6 }}>{tr('play.panel.analyzing')}</span></>
                  : tr('play.panel.bestMoves')
              }
            >
              <div role="list" aria-label={tr('play.panel.suggested')} aria-busy={loadingAnalysis} className="suggestion-list">
                {analysis?.suggestions.length
                  ? analysis.suggestions.map((s, i) => <SuggestionRow key={s.uci} suggestion={s} rank={i + 1} />)
                  : <p className="panel-empty">{loadingAnalysis ? '' : tr('play.panel.noData')}</p>}
              </div>

              {analysis?.threatSuggestions && analysis.threatSuggestions.length > 0 && (
                <>
                  <div className="threats-heading">
                    <AlertTriangle size={11} aria-hidden="true" />
                    <span>{tr('play.panel.threats')}</span>
                  </div>
                  <div role="list" aria-label={tr('play.panel.threats')}>
                    {analysis.threatSuggestions.map((s, i) => (
                      <SuggestionRow key={`threat-${s.uci}`} suggestion={s} rank={i + 1} isThreat />
                    ))}
                  </div>
                </>
              )}
            </Collapsible>}

            <div id="coach-full" tabIndex={-1} className="coach-full-anchor">
            <Collapsible title={coachPanelTitle} defaultOpen={true} accentBorder={true}>
              <p className="panel-body" aria-live="polite" aria-atomic="true">
                {quietCoach && !timeControl ? quietText : timedPanelText ?? (loadingCoach ? tr('play.panel.thinking') : coachPanelText)}
              </p>
            </Collapsible>
            </div>
            </div>}

            {tabbed && activeTab === 'moves' && <div {...panelProps('moves')}>
              <MoveList sans={sanHistory} current={currentStep} onSelect={goTo} disabled={!canNavigate} />
            </div>}

            {quietCoach || (tabbed && activeTab !== 'chat') ? null : <div {...panelProps('chat')}><ChatPanel
              log={chatLog} value={chatInput} voiceCoachId={coachId}
              onChange={setChatInput} onSend={sendChat} loading={loadingChat}
            /></div>}
          </aside>
          </>)}
        </main>
        {!twoColumns && mainNav}
      </div>

      {view === 'play' && showExport && <ExportModal pgn={pgn} fen={fen} onClose={() => setShowExport(false)} />}
      <KeyboardShortcuts />
      <A11yPanel />
      <Announcer />
    </>
  );
};

export default App;