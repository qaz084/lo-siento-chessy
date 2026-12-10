import React, {
  useState,
  useEffect,
  useCallback,
  useMemo,
  useRef,
  useId,
  useSyncExternalStore,
  lazy,
  Suspense,
} from 'react';
import { Chess, type Square } from 'chess.js';
import { API_URL, askCoach, sanitizeQuestion, type ChatMessage, type Color } from './api';
import { Collapsible, ChatPanel } from './ui';
import Board, { type BoardArrow, type PromotionPiece } from './Board';
import { roomFromUrl } from './onlineUrl';
import MoveList from './MoveList';

// Las otras secciones se cargan recién cuando se abren (bundle inicial más chico)
const OpeningStudy = lazy(() => import('./OpeningStudy'));
const OnlineGame   = lazy(() => import('./OnlineGame'));
import {
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  RotateCcw,
  Eye,
  EyeOff,
  Loader2,
  Target,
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
} from 'lucide-react';

// ─── TIPOS ────────────────────────────────────────────────────────────────────
// `score` viene del backend en perspectiva de blancas: "1.3", "-0.8", "#3", "#-2"
interface Suggestion { uci: string; san: string; score: string; }
interface AnalysisResponse {
  suggestions: Suggestion[];
  explanation: string;
  threatSuggestions?: Suggestion[];
  coachAvailable?: boolean;
  coachNotice?: string; // p.ej. aviso de rate limit (429)
}

// ─── CONSTANTES ───────────────────────────────────────────────────────────────
const COACHES: Record<string, { label: string; avatar: string; blurb: string }> = {
  magnus:  { label: 'Magnus Carlsen',  avatar: 'MC', blurb: 'Posicional, práctico, exprime los finales' },
  hikaru:  { label: 'Hikaru Nakamura', avatar: 'HN', blurb: 'Táctico, jugadas forzadas, iniciativa' },
  fischer: { label: 'Bobby Fischer',   avatar: 'BF', blurb: 'Clásico, 1.e4, pareja de alfiles, precisión' },
};

const DIFFICULTY_LABELS: Record<number, string> = {
  1: 'Principiante', 2: 'Fácil', 3: 'Fácil+', 4: 'Intermedio',
  5: 'Intermedio+',  6: 'Avanzado', 7: 'Experto', 8: 'Maestro',
};

const ARROW_COLORS_OWN = [
  'rgba(100, 220, 100, 0.85)',
  'rgba(100, 200, 100, 0.50)',
  'rgba(100, 180, 100, 0.28)',
];

const ARROW_COLORS_THREAT = [
  'rgba(255, 80, 80, 0.75)',
  'rgba(255, 80, 80, 0.42)',
  'rgba(255, 80, 80, 0.22)',
];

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

// ─── UTILIDAD: puntaje (perspectiva blancas) → peones ────────────────────────
function scoreToPawns(score: string): number {
  if (score === '1-0') return 20;
  if (score === '0-1') return -20;
  if (score.startsWith('#')) {
    const m = parseInt(score.slice(1), 10);
    return m > 0 ? 20 : m < 0 ? -20 : 0;
  }
  const n = parseFloat(score);
  return Number.isFinite(n) ? n : 0;
}

const COACH_UNAVAILABLE_TEXT =
  'El coach no está disponible en este momento. Las jugadas de Stockfish siguen disponibles en "Mejores jugadas".';

// ─── COMPONENTE: EvalBar ──────────────────────────────────────────────────────
const EvalBar: React.FC<{ score: string; loading: boolean; flipped?: boolean }> = ({ score, loading, flipped }) => {
  // El relleno blanco crece desde el lado de las blancas (abajo, o arriba si el
  // tablero está dado vuelta): ventaja blanca (n > 0) → más blanco.
  const n = scoreToPawns(score);
  const whitePct = Math.max(5, Math.min(95, 50 + n * 5));
  return (
    <div role="meter" aria-label={`Evaluación: ${score}`}
      aria-valuenow={Math.max(-10, Math.min(10, n))} aria-valuemin={-10} aria-valuemax={10} className="eval-bar">
      <div className="eval-bar__fill"
        style={{
          height: `${whitePct}%`, opacity: loading ? 0.5 : 1,
          ...(flipped ? { top: 0, bottom: 'auto' } : {}),
        }} aria-hidden="true" />
      <span className="eval-bar__label" aria-hidden="true">{loading ? '…' : score}</span>
    </div>
  );
};

// ─── COMPONENTE: SuggestionRow ────────────────────────────────────────────────
const SuggestionRow: React.FC<{ suggestion: Suggestion; rank: number; isThreat?: boolean }> = ({ suggestion, rank, isThreat }) => (
  <div className={`suggestion-row${isThreat ? ' suggestion-row--threat' : ''}`} role="listitem">
    <span className="suggestion-row__rank">{rank}</span>
    <span className="suggestion-row__san">{suggestion.san}</span>
    <span className={`suggestion-row__score${isThreat ? ' suggestion-row__score--threat' : ''}`}>{suggestion.score}</span>
  </div>
);

// ─── COMPONENTE: ArrowToggle ──────────────────────────────────────────────────
const ArrowToggle: React.FC<{ checked: boolean; onChange: (v: boolean) => void; label?: string }> = ({ checked, onChange, label = 'Ayudas visuales' }) => {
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
        <span className="sr-only">{checked ? 'Desactivar' : 'Activar'} {label}</span>
      </button>
    </div>
  );
};

// ─── COMPONENTE: VsComputerPanel ──────────────────────────────────────────────
const VsComputerPanel: React.FC<{
  enabled: boolean; level: number; onToggle: () => void;
  onLevelChange: (l: number) => void; isComputerTurn: boolean; gameOver: string | null;
  playerColor: Color; onColorChange: (c: Color) => void; coachLabel: string;
}> = ({ enabled, level, onToggle, onLevelChange, isComputerTurn, gameOver, playerColor, onColorChange, coachLabel }) => (
  <div className="vs-computer-panel">
    <div className="vs-computer-panel__header">
      <div className="vs-computer-panel__title-row">
        <Bot size={14} aria-hidden="true" className="vs-computer-panel__icon" />
        <span className="vs-computer-panel__title">vs Computadora</span>
      </div>
      <button role="switch" aria-checked={enabled} onClick={onToggle}
        className={`arrow-toggle__switch${enabled ? ' arrow-toggle__switch--on' : ''}`}
        aria-label={enabled ? 'Desactivar modo vs computadora' : 'Activar modo vs computadora'}>
        <span className="arrow-toggle__thumb" />
      </button>
    </div>
    {enabled && (
      <div className="vs-computer-panel__body">
        <p className="vs-computer-panel__style">Juega al estilo de <strong>{coachLabel}</strong></p>
        <div className="vs-computer-panel__level-row">
          <label className="vs-computer-panel__level-label">
            Nivel: <strong>{DIFFICULTY_LABELS[level]}</strong>
          </label>
          <input type="range" min={1} max={8} step={1} value={level}
            onChange={e => onLevelChange(parseInt(e.target.value))}
            className="vs-computer-panel__slider"
            aria-label={`Nivel de dificultad: ${DIFFICULTY_LABELS[level]}`} />
          <div className="vs-computer-panel__level-ticks"><span>1</span><span>8</span></div>
        </div>
        <div className="color-picker" role="radiogroup" aria-label="Color con el que jugás">
          <span className="color-picker__label"><User size={12} aria-hidden="true" /> Jugás con</span>
          {(['w', 'b'] as const).map(c => (
            <button key={c} role="radio" aria-checked={playerColor === c}
              className={`color-picker__option${playerColor === c ? ' color-picker__option--active' : ''}`}
              onClick={() => onColorChange(c)}>
              <span className={`color-picker__swatch color-picker__swatch--${c}`} aria-hidden="true" />
              {c === 'w' ? 'Blancas' : 'Negras'}
            </button>
          ))}
        </div>
        {isComputerTurn && !gameOver && (
          <div className="vs-computer-panel__thinking" role="status">
            <Loader2 size={12} className="spin" aria-hidden="true" />
            La computadora está pensando…
          </div>
        )}
        {gameOver && <div className="vs-computer-panel__gameover" role="status">{gameOver}</div>}
      </div>
    )}
  </div>
);

// ─── COMPONENTE: ExportModal ──────────────────────────────────────────────────
const ExportModal: React.FC<{ pgn: string; fen: string; onClose: () => void }> = ({ pgn, fen, onClose }) => {
  const [copied, setCopied] = useState<'pgn' | 'fen' | null>(null);
  const copy = (text: string, type: 'pgn' | 'fen') => {
    navigator.clipboard.writeText(text).then(() => { setCopied(type); setTimeout(() => setCopied(null), 1800); });
  };
  const downloadPGN = () => {
    const blob = new Blob([pgn], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = `partida-${Date.now()}.pgn`; a.click();
    URL.revokeObjectURL(url);
  };
  useEffect(() => {
    const h = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', h);
    return () => document.removeEventListener('keydown', h);
  }, [onClose]);

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Exportar partida"
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal">
        <div className="modal__header">
          <span className="modal__title">Exportar partida</span>
          <button className="modal__close" onClick={onClose} aria-label="Cerrar modal"><X size={16} aria-hidden="true" /></button>
        </div>
        <div className="modal__body">
          <p className="modal__label">PGN</p>
          <pre className="modal__pre">{pgn || '(partida vacía)'}</pre>
          <div className="modal__actions">
            <button className="btn-secondary" onClick={() => copy(pgn, 'pgn')}><Copy size={13} aria-hidden="true" />{copied === 'pgn' ? '¡Copiado!' : 'Copiar'}</button>
            <button className="btn-secondary" onClick={downloadPGN}><Download size={13} aria-hidden="true" />Descargar .pgn</button>
          </div>
          <p className="modal__label" style={{ marginTop: '1rem' }}>FEN actual</p>
          <pre className="modal__pre modal__pre--fen">{fen}</pre>
          <div className="modal__actions">
            <button className="btn-secondary" onClick={() => copy(fen, 'fen')}><Copy size={13} aria-hidden="true" />{copied === 'fen' ? '¡Copiado!' : 'Copiar FEN'}</button>
          </div>
        </div>
      </div>
    </div>
  );
};

// ─── HOOK: media query ───────────────────────────────────────────────────────
const TWO_COLUMNS_QUERY = '(min-width: 860px), (min-width: 640px) and (orientation: landscape)';
// Lista de jugadas a la izquierda: solo con lugar para tres columnas
const MOVE_LIST_QUERY = '(min-width: 1180px)';

function useMediaQuery(query: string): boolean {
  const subscribe = useCallback((onChange: () => void) => {
    const mql = window.matchMedia(query);
    mql.addEventListener('change', onChange);
    return () => mql.removeEventListener('change', onChange);
  }, [query]);
  return useSyncExternalStore(subscribe, () => window.matchMedia(query).matches);
}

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
}> = ({ showArrows, onArrowsChange, showThreats, onThreatsChange }) => {
  const { open, setOpen, ref } = usePopover();
  return (
    <div ref={ref} className="board-settings">
      <button onClick={() => setOpen(v => !v)} className={`btn-icon${open ? ' btn-icon--active' : ''}`}
        aria-label="Configuración del tablero" title="Configuración" aria-haspopup="true" aria-expanded={open}>
        <Settings size={18} aria-hidden="true" />
      </button>
      {open && (
        <div className="board-settings__menu" role="group" aria-label="Ayudas sobre el tablero">
          <p className="header-settings__section-label board-settings__title">Visualización</p>
          <ArrowToggle checked={showArrows} onChange={onArrowsChange} label="Mis mejores jugadas" />
          <ArrowToggle checked={showThreats} onChange={onThreatsChange} label="Amenazas del rival" />
        </div>
      )}
    </div>
  );
};

// ─── COMPONENTE: HeaderSettings (elegir entrenador) ───────────────────────────
const HeaderSettings: React.FC<{
  coachId: string; onCoachChange: (id: string) => void;
}> = ({ coachId, onCoachChange }) => {
  const { open, setOpen, ref } = usePopover();

  const coachInfo = COACHES[coachId] ?? COACHES.magnus;

  return (
    <div ref={ref} className="header-settings">
      <button className="header-settings__trigger" aria-haspopup="true" aria-expanded={open}
        aria-label={`Elegir entrenador — actual: ${coachInfo.label}`} onClick={() => setOpen(v => !v)}>
        <span className="coach-avatar" aria-hidden="true">{coachInfo.avatar}</span>
        <span className="header-settings__name">{coachInfo.label}</span>
        <ChevronDown size={14} aria-hidden="true" className="header-settings__gear" />
      </button>
      {open && (
        <div className="header-settings__dropdown" role="menu" aria-label="Elegir entrenador">
          <p className="header-settings__section-label">Entrenador</p>
          {Object.entries(COACHES).map(([id, { label, avatar, blurb }]) => (
            <button key={id} role="menuitem"
              className={`header-settings__option${coachId === id ? ' header-settings__option--active' : ''}`}
              onClick={() => { onCoachChange(id); setOpen(false); }}>
              <span className="coach-avatar coach-avatar--sm" aria-hidden="true">{avatar}</span>
              <span className="header-settings__option-text">
                <span>{label}</span>
                <span className="header-settings__option-blurb">{blurb}</span>
              </span>
            </button>
          ))}
          <p className="header-settings__note">
            Entrenadores de IA inspirados en el estilo de cada jugador. Contra la computadora, la PC juega con el estilo del entrenador elegido.
          </p>
        </div>
      )}
    </div>
  );
};

// ─── APP PRINCIPAL ────────────────────────────────────────────────────────────
const App: React.FC = () => {
  const [game, setGame]               = useState(() => new Chess());
  const gameRef                       = useRef(game);
  const [history, setHistory]         = useState<string[]>([new Chess().fen()]);
  const historyRef                    = useRef<string[]>([new Chess().fen()]);
  // Jugadas en SAN, en paralelo a `history`: sanHistory[i] lleva de history[i]
  // a history[i + 1]. Es lo que se manda al backend (no se reconstruye de FENs).
  const [sanHistory, setSanHistory]   = useState<string[]>([]);
  const sanHistoryRef                 = useRef<string[]>([]);
  const [currentStep, setCurrentStep] = useState(0);
  const currentStepRef                = useRef(0);

  const [coachId, setCoachId]         = useState('magnus');
  const coachIdRef                    = useRef('magnus');
  const [analysis, setAnalysis]       = useState<AnalysisResponse | null>(null);
  const analysisRef                   = useRef<AnalysisResponse | null>(null);
  const [loadingAnalysis, setLoadingAnalysis] = useState(false);
  const [showArrows, setShowArrows]   = useState(true);
  const [showThreats, setShowThreats] = useState(true);


  // Modo vs Computadora
  const [vsComputer, setVsComputer]         = useState(false);
  const vsComputerRef                       = useRef(false);
  useEffect(() => { vsComputerRef.current = vsComputer; }, [vsComputer]);
  const [playerColor, setPlayerColor]       = useState<Color>('w');
  const playerColorRef                      = useRef<Color>('w');
  useEffect(() => { playerColorRef.current = playerColor; }, [playerColor]);
  const [difficulty, setDifficulty]         = useState(4);
  const [gameOver, setGameOver]             = useState<string | null>(null);
  // Le toca a la PC: se deriva del tablero (no es un estado aparte que se
  // pueda desincronizar). Solo en la última posición de la partida.
  const isComputerTurn = vsComputer && !gameOver && !game.isGameOver()
    && currentStep === history.length - 1 && game.turn() !== playerColor;
  const computerMovingRef                   = useRef(false);
  // Cambia cada vez que el usuario altera el tablero (mover, navegar, reiniciar,
  // activar/desactivar vs PC). Un /move que vuelve con otra versión se descarta.
  const boardVersionRef                     = useRef(0);

  const [chatLog, setChatLog]         = useState<ChatMessage[]>([]);
  const [chatInput, setChatInput]     = useState('');
  const [loadingChat, setLoadingChat] = useState(false);
  const [showExport, setShowExport]   = useState(false);
  // Sección visible. La partida sigue en memoria mientras estudiás aperturas.
  // Si abriste un link de partida (?sala=...), arranca en la pestaña En línea
  const [view, setView]               = useState<'play' | 'study' | 'online'>(() => (roomFromUrl() ? 'online' : 'play'));

  const [analysisError, setAnalysisError] = useState<string | null>(null);
  const [loadingCoach, setLoadingCoach]   = useState(false);

  const coachRequests = useCoachRequests();

  // ─── fetchAnalysis: 1) Stockfish (/analyze, rápido) → flechas y barra
  //                    2) texto del coach (/explain o /move-comment, LLM)
  // Todo comparte el mismo pedido vigente: si la posición cambia, se aborta.
  const fetchAnalysis = useCallback(async (
    fen: string, coach: string, moves: string[], mode: CoachMode = { kind: 'explain' },
  ) => {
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
        suggestions: data.suggestions ?? [],
        threatSuggestions: data.threatSuggestions ?? [],
        explanation: '',
      };
      setAnalysis(next);
      analysisRef.current = next;
      setLoadingAnalysis(false);
    } catch (err: unknown) {
      if (!isCurrent() || isAbort(err)) return;
      console.error('[análisis]', err instanceof Error ? err.message : err);
      // No dejar flechas/jugadas de otra posición en pantalla
      setAnalysis(null);
      analysisRef.current = null;
      setAnalysisError(serverMessage ?? 'No se pudo analizar la posición. Revisá la conexión con el servidor.');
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
          })
        : await post('/move-comment', {
            fenAfter: fen, moveSAN: mode.moveSAN, coachId: coach, moves,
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
  }, [coachRequests]);

  useEffect(() => {
    fetchAnalysis(gameRef.current.fen(), coachId, []);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ─── checkGameOver ─────────────────────────────────────────────────────────
  const checkGameOver = useCallback((g: Chess) => {
    if (g.isCheckmate()) {
      setGameOver(`¡Jaque mate! Ganaron ${g.turn() === 'w' ? 'Negras' : 'Blancas'}.`);
    } else if (g.isDraw() || g.isStalemate()) {
      setGameOver(g.isStalemate() ? 'Tablas por ahogado.' : '¡Tablas!');
    } else {
      setGameOver(null);
    }
  }, []);

  // ─── commitMove: agrega una jugada tras la posición actual ──────────────────
  // Si estabas viendo una jugada vieja, lo que venía después se descarta.
  const commitMove = useCallback((after: Chess, san: string) => {
    const step    = currentStepRef.current;
    const newFen  = after.fen();
    const newHist = [...historyRef.current.slice(0, step + 1), newFen];
    const newSans = [...sanHistoryRef.current.slice(0, step), san];
    const newStep = newHist.length - 1;

    boardVersionRef.current += 1;
    gameRef.current        = after;
    historyRef.current     = newHist;
    sanHistoryRef.current  = newSans;
    currentStepRef.current = newStep;

    setGame(new Chess(newFen));
    setHistory(newHist);
    setSanHistory(newSans);
    setCurrentStep(newStep);
    checkGameOver(after);
    return { newFen, newSans };
  }, [checkGameOver]);

  // ─── doComputerMove: mueve la PC y luego pide comentario del coach ─────────
  const doComputerMove = useCallback(async (fen: string, level: number) => {
    if (computerMovingRef.current) return;
    computerMovingRef.current = true;
    const boardVersion = boardVersionRef.current;
    const stillValid = () => boardVersion === boardVersionRef.current;

    try {
      if (!stillValid()) return;
      const res = await fetch(`${API_URL}/move`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        // La PC juega con el estilo (y el repertorio) del entrenador elegido
        body: JSON.stringify({ fen, level, coachId: coachIdRef.current }),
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
      const { newFen, newSans } = commitMove(copy, moveResult.san);

      // Análisis de la posición nueva + comentario del movimiento de la PC.
      // Reemplaza (y aborta) lo pendiente de la posición anterior.
      fetchAnalysis(newFen, coachIdRef.current, newSans, {
        kind: 'moveComment', moveSAN: moveResult.san,
      });

    } catch (err) {
      console.error('[doComputerMove]', err);
    } finally {
      // Si el tablero cambió, otro flujo (reset / nuevo turno de la PC) ya maneja estos flags
      if (stillValid()) {
        computerMovingRef.current = false;
      }
    }
  }, [commitMove, fetchAnalysis]);

  // ─── Flechas ───────────────────────────────────────────────────────────────
  const ownArrows = useMemo<BoardArrow[]>(() => {
    if (!showArrows || !analysis?.suggestions) return [];
    return analysis.suggestions.slice(0, 3).map((s, i) => [
      s.uci.slice(0, 2) as Square, s.uci.slice(2, 4) as Square,
      ARROW_COLORS_OWN[i] ?? ARROW_COLORS_OWN[2],
    ]);
  }, [analysis, showArrows]);

  const threatArrows = useMemo<BoardArrow[]>(() => {
    if (!showThreats || !analysis?.threatSuggestions) return [];
    return analysis.threatSuggestions.slice(0, 3).map((s, i) => [
      s.uci.slice(0, 2) as Square, s.uci.slice(2, 4) as Square,
      ARROW_COLORS_THREAT[i] ?? ARROW_COLORS_THREAT[2],
    ]);
  }, [analysis, showThreats]);

  const arrows = useMemo<BoardArrow[]>(() => [...ownArrows, ...threatArrows], [ownArrows, threatArrows]);

  // ─── onMove: jugada del usuario (Board ya verificó que es legal y, si
  // corona, ya preguntó la pieza) ────────────────────────────────────────────
  const onMove = useCallback((from: Square, to: Square, promotion?: PromotionPiece): boolean => {
    if (vsComputer && (isComputerTurn || gameOver || computerMovingRef.current)) return false;
    if (vsComputer && gameRef.current.turn() !== playerColorRef.current) return false;

    try {
      const copy = new Chess(gameRef.current.fen());
      const move = copy.move({ from, to, promotion });

      const { newFen, newSans } = commitMove(copy, move.san);
      // Contra la PC esta posición dura un instante (enseguida mueve ella, ver
      // el efecto de abajo): solo Stockfish, sin gastar una llamada al LLM.
      const vsPcTurn = vsComputer && !copy.isGameOver();
      fetchAnalysis(newFen, coachIdRef.current, newSans, { kind: vsPcTurn ? 'none' : 'explain' });
      return true;
    } catch { return false; }
  }, [vsComputer, isComputerTurn, gameOver, fetchAnalysis, commitMove]);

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
    const timer = setTimeout(() => { doComputerMove(fen, difficulty); }, 600);
    return () => clearTimeout(timer);
  }, [vsComputer, playerColor, game, currentStep, history.length, gameOver, difficulty, doComputerMove]);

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

  // Mientras piensa la PC no se navega (mismo criterio que los botones)
  const canNavigate = !(vsComputer && isComputerTurn);

  // ─── Teclado: ← → jugada anterior/siguiente, Inicio/Fin ─────────────────────
  useEffect(() => {
    if (view !== 'play' || showExport || !canNavigate) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      // No robar las flechas al escribir en el chat ni a un slider/radio enfocado
      const t = e.target as HTMLElement | null;
      if (t?.closest('input, textarea, select, [contenteditable="true"], [role="radiogroup"], [role="dialog"]')) return;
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
    fetchAnalysis(gameRef.current.fen(), id, sanHistoryRef.current.slice(0, currentStepRef.current));
  }, [fetchAnalysis]);

  // ─── handleColorChange ──────────────────────────────────────────────────────
  // Si después del cambio le toca a la PC (p.ej. elegiste negras al empezar),
  // el efecto de "Turno de la PC" la hace mover.
  const handleColorChange = useCallback((c: Color) => {
    if (c === playerColorRef.current) return;
    boardVersionRef.current += 1; // descarta un /move en vuelo
    computerMovingRef.current = false;
    playerColorRef.current = c;
    setPlayerColor(c);
  }, []);

  // ─── toggleVsComputer ───────────────────────────────────────────────────────
  const toggleVsComputer = useCallback(() => {
    boardVersionRef.current += 1; // descarta un /move en vuelo
    computerMovingRef.current = false;
    setGameOver(null);
    setVsComputer(v => !v);
  }, []);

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

  // ─── resetGame ──────────────────────────────────────────────────────────────
  const resetGame = () => {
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
    // Si jugás con negras, el efecto "Turno de la PC" hace la primera jugada
    fetchAnalysis(fresh.fen(), coachIdRef.current, []);
  };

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

  // Mismo corte que el CSS de dos columnas (ver .app-main en index.css)
  const twoColumns = useMediaQuery(TWO_COLUMNS_QUERY);
  const showMoveList = useMediaQuery(MOVE_LIST_QUERY) && view === 'play';
  const vsPanel = (
    <VsComputerPanel
      enabled={vsComputer} level={difficulty}
      onToggle={toggleVsComputer} onLevelChange={setDifficulty}
      isComputerTurn={isComputerTurn} gameOver={gameOver}
      playerColor={playerColor} onColorChange={handleColorChange}
      coachLabel={(COACHES[coachId] ?? COACHES.magnus).label}
    />
  );

  // El texto del panel del coach: si hay comentario de movimiento de PC, lo mostramos primero
  const coachPanelText = analysisError
    || analysis?.explanation
    || analysis?.coachNotice
    || (analysis?.coachAvailable === false ? COACH_UNAVAILABLE_TEXT : null)
    || 'Realizá un movimiento para recibir feedback.';

  return (
    <>
      <a href="#main-content" className="skip-link">Saltar al contenido principal</a>
      <div className="app-shell">
        <header className="app-header" role="banner">
          <Target size={18} aria-hidden="true" className="app-header__icon" />
          <h1 className="app-header__title">Chess Coach</h1>
          <nav className="view-tabs" aria-label="Secciones">
            <button className={`view-tabs__tab${view === 'play' ? ' view-tabs__tab--active' : ''}`}
              aria-current={view === 'play' ? 'page' : undefined} onClick={() => setView('play')}>
              <Swords size={14} aria-hidden="true" /> <span>Jugar</span>
            </button>
            <button className={`view-tabs__tab${view === 'study' ? ' view-tabs__tab--active' : ''}`}
              aria-current={view === 'study' ? 'page' : undefined} onClick={() => setView('study')}>
              <BookOpen size={14} aria-hidden="true" /> <span>Aperturas</span>
            </button>
            <button className={`view-tabs__tab${view === 'online' ? ' view-tabs__tab--active' : ''}`}
              aria-current={view === 'online' ? 'page' : undefined} onClick={() => setView('online')}>
              <Users size={14} aria-hidden="true" /> <span>En línea</span>
            </button>
          </nav>
          <HeaderSettings coachId={coachId} onCoachChange={handleCoachChange} />
        </header>

        <main id="main-content" className={`app-main${showMoveList ? ' app-main--moves' : ''}`}>
          {view !== 'play' ? (
            <Suspense fallback={<div className="view-loading" role="status"><Loader2 size={18} className="spin" aria-hidden="true" /> Cargando…</div>}>
              {view === 'online' ? <OnlineGame /> : <OpeningStudy coachId={coachId} />}
            </Suspense>
          ) : (<>
          {/* Celular: el panel vs Computadora va arriba del tablero */}
          {!twoColumns && <div className="play-top">{vsPanel}</div>}
          {showMoveList && (
            <MoveList sans={sanHistory} current={currentStep} onSelect={goTo} disabled={!canNavigate} />
          )}
          <section className="board-section" aria-label="Tablero de ajedrez">
            <EvalBar score={evalScore} loading={loadingAnalysis} flipped={orientation === 'b'} />
            <Board
              fen={fen}
              orientation={orientation}
              // Contra la PC solo movés tus piezas, y no mientras ella piensa
              movable={vsComputer ? (boardDisabled ? null : playerColor) : 'both'}
              onMove={onMove}
              arrows={arrows}
              lastMove={lastMove}
              animationDuration={180}
              dimmed={boardDisabled && !gameOver}
            />
          </section>

          <nav className="board-controls" aria-label="Controles del tablero">
            <button onClick={() => navigate(-1)} disabled={currentStep === 0 || (vsComputer && isComputerTurn)}
              className="btn-icon" aria-label="Jugada anterior">
              <ChevronLeft size={20} aria-hidden="true" />
            </button>
            <span className="board-controls__step" aria-live="polite" aria-atomic="true">
              {currentStep > 0 ? `Jugada ${currentStep}` : 'Inicio'}
            </span>
            <button onClick={() => navigate(1)} disabled={currentStep === history.length - 1 || (vsComputer && isComputerTurn)}
              className="btn-icon" aria-label="Jugada siguiente">
              <ChevronRight size={20} aria-hidden="true" />
            </button>
            <BoardSettings
              showArrows={showArrows} onArrowsChange={setShowArrows}
              showThreats={showThreats} onThreatsChange={setShowThreats}
            />
            <button onClick={() => setShowExport(true)} className="btn-icon" aria-label="Exportar partida">
              <Download size={18} aria-hidden="true" />
            </button>
            <button onClick={resetGame} className="btn-icon btn-icon--danger" aria-label="Reiniciar partida">
              <RotateCcw size={18} aria-hidden="true" />
            </button>
          </nav>

          <aside className="side-panel" aria-label="Panel del entrenador">
            {twoColumns && vsPanel}

            <Collapsible
              defaultOpen={false}
              title={
                loadingAnalysis
                  ? <><Loader2 size={12} className="spin" aria-hidden="true" /><span style={{ marginLeft: 6 }}>Analizando…</span></>
                  : 'Mejores jugadas'
              }
            >
              <div role="list" aria-label="Jugadas sugeridas" aria-busy={loadingAnalysis} className="suggestion-list">
                {analysis?.suggestions.length
                  ? analysis.suggestions.map((s, i) => <SuggestionRow key={s.uci} suggestion={s} rank={i + 1} />)
                  : <p className="panel-empty">{loadingAnalysis ? '' : 'Sin datos todavía.'}</p>}
              </div>

              {analysis?.threatSuggestions && analysis.threatSuggestions.length > 0 && (
                <>
                  <div className="threats-heading">
                    <AlertTriangle size={11} aria-hidden="true" />
                    <span>Amenazas del rival</span>
                  </div>
                  <div role="list" aria-label="Amenazas del rival">
                    {analysis.threatSuggestions.map((s, i) => (
                      <SuggestionRow key={`threat-${s.uci}`} suggestion={s} rank={i + 1} isThreat />
                    ))}
                  </div>
                </>
              )}
            </Collapsible>

            <Collapsible title="Consejo del entrenador" defaultOpen={true} accentBorder={true}>
              <p className="panel-body" aria-live="polite" aria-atomic="true">
                {loadingCoach ? 'El coach está pensando…' : coachPanelText}
              </p>
            </Collapsible>

            <ChatPanel
              log={chatLog} value={chatInput}
              onChange={setChatInput} onSend={sendChat} loading={loadingChat}
            />
          </aside>
          </>)}
        </main>
      </div>

      {view === 'play' && showExport && <ExportModal pgn={pgn} fen={fen} onClose={() => setShowExport(false)} />}
    </>
  );
};

export default App;