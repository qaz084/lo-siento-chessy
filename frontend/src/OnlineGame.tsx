// ─── Sección "En línea": partidas entre jugadores con un link ────────────────
//
// Quien crea la partida elige color y recibe un link (?sala=<id>). El que lo
// abre ocupa el otro color. El servidor valida las jugadas y manda el estado
// completo por WebSocket; acá solo se muestra y se envían las acciones.
import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { Chess, type Square } from 'chess.js';
import Board, { type PromotionPiece } from './Board';
import MoveInput from './MoveInput';
import {
  Link2, Copy, Check, Flag, Handshake, RotateCcw, LogOut, Users, Loader2,
  WifiOff, Circle, Plus, ClipboardCheck, Share2, Timer,
} from 'lucide-react';
import ChessClock from './ChessClock';
import { TIME_CONTROLS, timeControlById, tcLabel, type TimeControl } from './clock';
import { API_URL, onlineSocketUrl, type Color, type ChatMessage } from './api';
import { Collapsible, ChatPanel } from './ui';
import { roomFromUrl, setRoomInUrl, roomLink } from './onlineUrl';
import { useMediaQuery, TWO_COLUMNS_QUERY } from './layout';
import { APP_NAME } from './brand';
import type { ReviewRequest } from './review';
import { actorsFor } from './speakMove';
import { announce } from './announce';

const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

// ─── Tipos del protocolo (espejo de backend/src/online.ts) ────────────────────
type ResultReason =
  | 'checkmate' | 'resign' | 'stalemate' | 'repetition'
  | 'insufficient' | 'fifty-moves' | 'agreement' | 'timeout' | 'abandon';

interface RoomState {
  room: string;
  fen: string;
  moves: string[];
  lastMove: { from: string; to: string } | null;
  you: Color | null;
  players: Record<Color, { name: string; online: boolean } | null>;
  result: { winner: Color | null; reason: ResultReason } | null;
  drawOffer: Color | null;
  rematch: Color[];
  chat: { color: Color | null; name: string; text: string; at: number }[];
  /** Reloj (null = partida sin reloj). `remaining` es al momento de enviar el estado. */
  clock: { tc: TimeControl; remaining: Record<Color, number>; active: Color | null } | null;
  /** Desconectados a mitad de partida: ms que les quedan para volver. */
  grace: Record<Color, number | null>;
  /** performance.now() al recibirlo (desde ahí corre el reloj en pantalla). */
  receivedAt?: number;
}

type ConnStatus = 'connecting' | 'open' | 'reconnecting';

// ─── Identidad local (token y nombre) ─────────────────────────────────────────
const TOKEN_KEY = 'chessy-online-token';
const NAME_KEY  = 'chessy-online-name';

function randomToken(): string {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
}

function loadToken(): string {
  try {
    const saved = localStorage.getItem(TOKEN_KEY);
    if (saved && /^[A-Za-z0-9_-]{16,64}$/.test(saved)) return saved;
    const token = randomToken();
    localStorage.setItem(TOKEN_KEY, token);
    return token;
  } catch {
    return randomToken(); // sin localStorage: vale para esta pestaña
  }
}

function loadName(): string {
  try { return localStorage.getItem(NAME_KEY) ?? ''; } catch { return ''; }
}

function saveName(name: string): void {
  try { localStorage.setItem(NAME_KEY, name); } catch { /* sin localStorage */ }
}

const COLOR_NAME: Record<Color, string> = { w: 'blancas', b: 'negras' };
const other = (c: Color): Color => (c === 'w' ? 'b' : 'w');

function resultText(result: NonNullable<RoomState['result']>, state: RoomState): string {
  const { winner, reason } = result;
  if (winner) {
    const loser = state.players[other(winner)]?.name ?? COLOR_NAME[other(winner)];
    const head = state.you ? (state.you === winner ? '¡Ganaste!' : 'Perdiste.') : `Ganan las ${COLOR_NAME[winner]}.`;
    if (reason === 'checkmate') return `${head} Jaque mate.`;
    if (reason === 'timeout') return `${head} ${loser} se quedó sin tiempo.`;
    if (reason === 'abandon') return `${head} ${loser} se desconectó y no volvió a tiempo.`;
    return `${head} ${loser} abandonó.`;
  }
  const why: Record<ResultReason, string> = {
    stalemate: 'por ahogado',
    repetition: 'por triple repetición',
    insufficient: 'por material insuficiente',
    'fifty-moves': 'por la regla de las 50 jugadas',
    agreement: 'de común acuerdo',
    timeout: 'por tiempo: al rival no le alcanzaba el material para dar mate',
    checkmate: '', resign: '', abandon: '',
  };
  return `Tablas ${why[reason]}.`;
}

// ─── Componente principal: lobby o sala ──────────────────────────────────────
const OnlineGame: React.FC<{ onReview?: (req: ReviewRequest) => void }> = ({ onReview }) => {
  const [token] = useState(loadToken);
  const [name, setName] = useState(loadName);
  const [roomId, setRoomId] = useState<string | null>(roomFromUrl);
  // Si entraste por un link y nunca pusiste nombre, primero te lo pedimos
  const [nameConfirmed, setNameConfirmed] = useState(() => loadName() !== '');

  const enterRoom = useCallback((id: string) => {
    setRoomInUrl(id);
    setRoomId(id);
  }, []);

  const leaveRoom = useCallback(() => {
    setRoomInUrl(null);
    setRoomId(null);
  }, []);

  const confirmName = useCallback((n: string) => {
    const clean = n.trim().slice(0, 20);
    setName(clean);
    saveName(clean);
    setNameConfirmed(true);
  }, []);

  if (roomId && nameConfirmed) {
    return <OnlineRoom key={roomId} roomId={roomId} token={token} name={name || 'Jugador'} onLeave={leaveRoom} onReview={onReview} />;
  }
  return (
    <Lobby
      joining={roomId !== null}
      name={name}
      onNameChange={setName}
      onCreate={(id) => { confirmName(name); enterRoom(id); }}
      onJoin={() => confirmName(name)}
      onCancelJoin={leaveRoom}
    />
  );
};

// ─── Lobby: crear partida (o poner nombre antes de entrar por un link) ────────
const Lobby: React.FC<{
  joining: boolean;
  name: string;
  onNameChange: (n: string) => void;
  onCreate: (roomId: string) => void;
  onJoin: () => void;
  onCancelJoin: () => void;
}> = ({ joining, name, onNameChange, onCreate, onJoin, onCancelJoin }) => {
  const [color, setColor] = useState<Color | 'random'>('w');
  const [tcId, setTcId] = useState('5+0');
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const create = async () => {
    setCreating(true);
    setError(null);
    try {
      const res = await fetch(`${API_URL}/rooms`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ color, timeControl: timeControlById(tcId) }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || typeof data?.id !== 'string') {
        setError(typeof data?.error === 'string' ? data.error : 'No se pudo crear la partida.');
        return;
      }
      onCreate(data.id);
    } catch {
      setError('No hay conexión con el servidor. Revisá que el backend esté corriendo.');
    } finally {
      setCreating(false);
    }
  };

  return (
    <section className="online-lobby" aria-label={joining ? 'Entrar a la partida' : 'Nueva partida en línea'}>
      {/* Decorativo: la posición inicial con el tema elegido */}
      <div className="online-lobby__preview" aria-hidden="true" inert>
        <Board fen={START_FEN} orientation={color === 'b' ? 'b' : 'w'} movable={null} showCaptures={false} animationDuration={0} decorative />
      </div>
      <div className="online-card">
        <h2 className="online-card__title">
          <Users size={18} aria-hidden="true" />
          {joining ? 'Te invitaron a una partida' : 'Jugar con un amigo'}
        </h2>
        <p className="online-card__text">
          {joining
            ? 'Poné tu nombre para que tu rival sepa quién sos.'
            : 'Creá una partida y pasale el link a tu amigo: al abrirlo, juega con el otro color.'}
        </p>

        <label className="online-field">
          <span className="online-field__label">Tu nombre</span>
          <input className="online-field__input" type="text" value={name} maxLength={20}
            onChange={(e) => onNameChange(e.target.value)} placeholder="Jugador"
            autoComplete="nickname" spellCheck={false}
            onKeyDown={(e) => { if (e.key === 'Enter' && joining) onJoin(); }} />
        </label>

        {!joining && (
          <div className="online-field">
            <span className="online-field__label" id="online-color-label">Jugás con</span>
            <div className="color-picker" role="radiogroup" aria-labelledby="online-color-label">
              {([['w', 'Blancas'], ['b', 'Negras'], ['random', 'Al azar']] as const).map(([value, label]) => (
                <button key={value} role="radio" aria-checked={color === value}
                  className={`color-picker__option${color === value ? ' color-picker__option--active' : ''}`}
                  onClick={() => setColor(value)}>
                  {label}
                </button>
              ))}
            </div>
          </div>
        )}

        {!joining && (
          <label className="online-field">
            <span className="online-field__label"><Timer size={12} aria-hidden="true" /> Reloj</span>
            <select className="time-control__select" value={tcId} onChange={e => setTcId(e.target.value)}>
              <option value="none">Sin reloj</option>
              {TIME_CONTROLS.map(g => (
                <optgroup key={g.group} label={g.group}>
                  {g.items.map(i => <option key={i.id} value={i.id}>{i.id} · {g.group}</option>)}
                </optgroup>
              ))}
            </select>
            <span className="online-field__hint">
              Si alguien se desconecta en plena partida, tiene un minuto para volver; si no, pierde.
            </span>
          </label>
        )}

        {error && <p className="online-error" role="alert"><WifiOff size={13} aria-hidden="true" /> {error}</p>}

        <div className="online-card__actions">
          {joining ? (
            <>
              <button className="btn-primary" onClick={onJoin}>Entrar a la partida</button>
              <button className="btn-secondary" onClick={onCancelJoin}>Cancelar</button>
            </>
          ) : (
            <button className="btn-primary" onClick={create} disabled={creating}>
              {creating ? <Loader2 size={15} className="spin" aria-hidden="true" /> : <Plus size={15} aria-hidden="true" />}
              Crear partida
            </button>
          )}
        </div>
      </div>
    </section>
  );
};

// ─── Sala: tablero + estado + chat ───────────────────────────────────────────
const OnlineRoom: React.FC<{
  roomId: string; token: string; name: string; onLeave: () => void;
  onReview?: (req: ReviewRequest) => void;
}> = ({ roomId, token, name, onLeave, onReview }) => {
  const [state, setState]           = useState<RoomState | null>(null);
  const [conn, setConn]             = useState<ConnStatus>('connecting');
  const [fatal, setFatal]           = useState<string | null>(null);
  const [notice, setNotice]         = useState<string | null>(null);
  const [pendingFen, setPendingFen] = useState<string | null>(null); // jugada propia aún sin confirmar
  const [chatInput, setChatInput]   = useState('');
  const [copied, setCopied]         = useState(false);
  const [confirmResign, setConfirmResign] = useState(false);
  const twoColumns = useMediaQuery(TWO_COLUMNS_QUERY);
  const wsRef = useRef<WebSocket | null>(null);

  // Conexión con reconexión automática (backoff hasta 10 s)
  useEffect(() => {
    let closedByUs = false;
    let retry = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const connect = () => {
      const ws = new WebSocket(onlineSocketUrl());
      wsRef.current = ws;
      ws.onopen = () => {
        retry = 0;
        setConn('open');
        ws.send(JSON.stringify({ t: 'join', room: roomId, token, name }));
      };
      ws.onmessage = (ev) => {
        let msg: { t?: string; message?: string; code?: string } & Partial<RoomState>;
        try { msg = JSON.parse(ev.data); } catch { return; }
        if (msg.t === 'state') {
          setState({ ...(msg as RoomState), receivedAt: performance.now() } as RoomState);
          setPendingFen(null);
        } else if (msg.t === 'error') {
          if (msg.code === 'not-found') { closedByUs = true; setFatal(msg.message ?? 'La partida no existe.'); ws.close(); }
          else setNotice(msg.message ?? null);
        }
      };
      ws.onclose = () => {
        if (wsRef.current === ws) wsRef.current = null;
        if (closedByUs) return;
        setConn('reconnecting');
        setPendingFen(null);
        timer = setTimeout(connect, Math.min(10_000, 1000 * 2 ** retry++));
      };
    };
    connect();

    return () => {
      closedByUs = true;
      clearTimeout(timer);
      wsRef.current?.close();
      wsRef.current = null;
    };
  }, [roomId, token, name]);

  const send = useCallback((data: Record<string, unknown>) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) { ws.send(JSON.stringify(data)); return true; }
    return false;
  }, []);

  // Avisos breves (ej. "estás mirando la partida"): se van solos
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), 4000);
    return () => clearTimeout(t);
  }, [notice]);

  const fen   = pendingFen ?? state?.fen ?? new Chess().fen();
  const you   = state?.you ?? null;
  const turn  = (fen.split(' ')[1] ?? 'w') as Color;
  const over  = !!state?.result;
  const rival = you ? state?.players[other(you)] ?? null : null;
  const canMove = conn === 'open' && !!you && !over && turn === you && !pendingFen && !!rival;
  // Premove: mientras juega el rival, dejás tu jugada preparada
  const premoveColor = conn === 'open' && you && !over && rival ? you : null;
  const clock = state?.clock ?? null;
  const clockFor = (c: Color) => clock && (
    <ChessClock
      remainingMs={clock.remaining[c]} since={state?.receivedAt ?? 0}
      running={clock.active === c && !over} lowMs={Math.max(10_000, clock.tc.base * 100)}
      label={c === you ? 'Tu reloj' : 'Reloj del rival'}
      announceLow={c === you}
    />
  );
  // Cuenta regresiva del rival desconectado
  const rivalGrace = you && !over ? state?.grace?.[other(you)] ?? null : null;
  const [now, setNow] = useState(0);
  useEffect(() => {
    if (rivalGrace === null) return;
    const id = setInterval(() => setNow(performance.now()), 500);
    return () => clearInterval(id);
  }, [rivalGrace]);
  const graceLeft = rivalGrace !== null && state?.receivedAt !== undefined
    ? Math.max(0, Math.ceil((rivalGrace - Math.max(0, now - state.receivedAt)) / 1000)) : null;

  const onMove = useCallback((from: Square, to: Square, promotion?: PromotionPiece): boolean => {
    if (!canMove) return false;
    const game = new Chess(fen);
    try {
      game.move({ from, to, promotion });
    } catch {
      return false;
    }
    if (!send({ t: 'move', from, to, promotion })) return false;
    setPendingFen(game.fen()); // se ve al instante; el servidor confirma
    return true;
  }, [canMove, fen, send]);

  // Eventos críticos para el lector de pantalla: el rival se desconecta o
  // vuelve, se corta tu conexión, termina la partida, te ofrecen tablas
  const rivalOnline = rival ? rival.online : null;
  const prevRivalOnline = useRef<boolean | null>(null);
  useEffect(() => {
    const prev = prevRivalOnline.current;
    prevRivalOnline.current = rivalOnline;
    if (prev === null || rivalOnline === null || prev === rivalOnline || over) return;
    const who = rival?.name ?? 'Tu rival';
    announce(rivalOnline ? `${who} volvió a conectarse.` : `${who} se desconectó. Tiene un minuto para volver.`, { assertive: true });
  }, [rivalOnline, rival?.name, over]);
  const prevConn = useRef(conn);
  useEffect(() => {
    const prev = prevConn.current;
    prevConn.current = conn;
    if (prev === conn) return;
    if (conn === 'reconnecting') announce('Se cortó la conexión. Reconectando…', { assertive: true });
    else if (conn === 'open' && prev === 'reconnecting') announce('Conexión recuperada.', { assertive: true });
  }, [conn]);
  const resultKey = state?.result ? `${state.result.winner}|${state.result.reason}` : null;
  const prevResult = useRef(resultKey);
  useEffect(() => {
    const prev = prevResult.current;
    prevResult.current = resultKey;
    if (!resultKey || prev === resultKey || !state?.result) return;
    // Mate y ahogado ya los anuncia el tablero con la jugada
    if (state.result.reason === 'checkmate' || state.result.reason === 'stalemate' || state.result.reason === 'insufficient') return;
    announce(resultText(state.result, state), { assertive: true });
  }, [resultKey, state]);
  const offerFromRival = !!you && state?.drawOffer === other(you);
  useEffect(() => {
    if (offerFromRival) announce(`${rival?.name ?? 'Tu rival'} te ofrece tablas.`);
  }, [offerFromRival, rival?.name]);

  const lastMove = pendingFen ? null : state?.lastMove ?? null;
  const inCheck  = useMemo(() => new Chess(fen).inCheck(), [fen]);

  const link = roomLink(roomId);
  const waiting = !!state && !rival && !!you && !state.result;
  const canShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';
  const shareLink = () => {
    navigator.share({ title: APP_NAME, text: '¿Jugamos una partida?', url: link })
      .catch(() => { /* cancelado: no pasa nada */ });
  };
  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setNotice('No pude copiar el link: seleccionalo y copialo a mano.');
    }
  };

  const chatLog: ChatMessage[] = useMemo(() => (state?.chat ?? []).map(line => ({
    role: you && line.color === you ? 'user' : 'coach',
    text: you && line.color === you ? line.text : `${line.name}: ${line.text}`,
  })), [state?.chat, you]);

  const sendChat = () => {
    const text = chatInput.trim();
    if (!text) return;
    if (send({ t: 'chat', text })) setChatInput('');
  };

  // ─── Sala inexistente ───────────────────────────────────────────────────────
  if (fatal) {
    return (
      <section className="online-lobby" aria-label="Partida no encontrada">
        <div className="online-card">
          <h2 className="online-card__title"><WifiOff size={18} aria-hidden="true" /> {fatal}</h2>
          <p className="online-card__text">
            Las partidas se guardan mientras el servidor está prendido. Si se reinició, creá una nueva.
          </p>
          <div className="online-card__actions">
            <button className="btn-primary" onClick={onLeave}><Plus size={15} aria-hidden="true" /> Crear otra partida</button>
          </div>
        </div>
      </section>
    );
  }

  // ─── Texto de estado ────────────────────────────────────────────────────────
  let status: string;
  if (!state) status = 'Conectando…';
  else if (state.result) status = resultText(state.result, state);
  else if (!you) status = `Estás mirando la partida. Juegan las ${COLOR_NAME[turn]}.`;
  else if (!rival) status = 'Esperando a tu rival. Pasale el link.';
  else if (pendingFen) status = 'Enviando jugada…';
  else if (turn === you) status = inCheck ? '¡Jaque! Te toca.' : 'Te toca.';
  else status = `Le toca a ${rival.name}.`;

  const opponentOffersDraw = !!you && state?.drawOffer === other(you);
  const iOfferedDraw       = !!you && state?.drawOffer === you;
  const iWantRematch       = !!you && !!state?.rematch.includes(you);
  const rivalWantsRematch  = !!you && !!state?.rematch.includes(other(you));
  const myTurnNow          = canMove;

  // Recién creada: el link es lo principal (en celular, justo debajo del tablero)
  const inviteHero = waiting && (
        <section className="online-invite online-invite--hero" aria-labelledby="invite-title">
          <h2 id="invite-title" className="online-invite__title"><Link2 size={16} aria-hidden="true" /> Invitá a tu amigo</h2>
          <p className="online-invite__text">Pasale este link: al abrirlo, juega con el otro color.</p>
          <input className="online-invite__link online-invite__link--hero" readOnly value={link}
            onFocus={(e) => e.currentTarget.select()} aria-label="Link de la partida" />
          <div className="online-invite__actions">
            <button className="btn-primary" onClick={copyLink}>
              {copied ? <Check size={15} aria-hidden="true" /> : <Copy size={15} aria-hidden="true" />}
              {copied ? '¡Copiado!' : 'Copiar link'}
            </button>
            {canShare && (
              <button className="btn-secondary" onClick={shareLink}>
                <Share2 size={15} aria-hidden="true" /> Compartir
              </button>
            )}
          </div>
          <p className="sr-only" aria-live="polite">{copied ? 'Link copiado' : ''}</p>
        </section>
  );

  return (
    <>
      <section className="board-section" aria-label="Tablero de la partida en línea">
        <div className={`board-clocks${clock ? ' board-clocks--timed' : ''}`}>
          <Board
            fen={fen}
            orientation={you === 'b' ? 'b' : 'w'}
            movable={canMove ? you : null}
            onMove={onMove}
            lastMove={lastMove}
            dimmed={conn !== 'open'}
            premoveColor={premoveColor}
            actors={actorsFor(you, 'rival')}
          />
          {clock && (
            <>
              <div className="board-clocks__slot board-clocks__slot--top">{clockFor(you === 'b' ? 'w' : 'b')}</div>
              <div className="board-clocks__slot board-clocks__slot--bottom">{clockFor(you === 'b' ? 'b' : 'w')}</div>
            </>
          )}
        </div>
      </section>

      {!twoColumns && inviteHero && <div className="play-presence">{inviteHero}</div>}

      <nav className="board-controls" aria-label="Acciones de la partida">
        {!over && you && (
          confirmResign ? (
            <>
              <span className="online-confirm">¿Abandonar?</span>
              <button className="btn-secondary online-danger" onClick={() => { send({ t: 'resign' }); setConfirmResign(false); }}>Sí, abandono</button>
              <button className="btn-secondary" onClick={() => setConfirmResign(false)}>No</button>
            </>
          ) : (
            <>
              <button className="btn-icon btn-icon--danger" onClick={() => setConfirmResign(true)}
                disabled={!rival || conn !== 'open'} aria-label="Abandonar" title="Abandonar">
                <Flag size={17} aria-hidden="true" />
              </button>
              <button className="btn-icon" onClick={() => send({ t: 'draw-offer' })}
                disabled={!rival || conn !== 'open' || !!state?.drawOffer} aria-label="Ofrecer tablas" title="Ofrecer tablas">
                <Handshake size={17} aria-hidden="true" />
              </button>
            </>
          )
        )}
        <button className="btn-icon" onClick={onLeave} aria-label="Salir de la partida" title="Salir">
          <LogOut size={17} aria-hidden="true" />
        </button>
        <MoveInput />
      </nav>

      <aside className="side-panel" aria-label="Partida en línea">
        {/* Estado */}
        <div className={`online-status${myTurnNow ? ' online-status--turn' : ''}${over ? ' online-status--over' : ''}`}
          role="status" aria-live="polite">
          {conn !== 'open' && (
            <p className="online-status__conn">
              <Loader2 size={13} className="spin" aria-hidden="true" />
              {conn === 'connecting' ? 'Conectando con el servidor…' : 'Se cortó la conexión. Reconectando…'}
            </p>
          )}
          <p className="online-status__text">{status}</p>
          {clock && <p className="online-status__hint">Reloj {tcLabel(clock.tc)}{clock.active === null && !over ? ': empieza a correr después de la primera jugada de cada uno.' : ''}</p>}
          {graceLeft !== null && (
            <p className="online-status__grace" role="status">
              {rival?.name ?? 'Tu rival'} se desconectó. Si no vuelve en {graceLeft} s, ganás la partida.
            </p>
          )}

          <ul className="online-players">
            {(['w', 'b'] as const).map(c => {
              const p = state?.players[c];
              return (
                <li key={c} className={`online-player${turn === c && !over ? ' online-player--turn' : ''}`}>
                  <span className={`online-player__piece online-player__piece--${c}`} aria-hidden="true" />
                  <span className="online-player__name">
                    {p ? p.name : <em>esperando…</em>}
                    {you === c && <span className="online-player__you"> (vos)</span>}
                  </span>
                  {p && (
                    <span className={`online-player__dot${p.online ? ' online-player__dot--on' : ''}`}
                      title={p.online ? 'Conectado' : 'Desconectado'}>
                      <Circle size={8} aria-hidden="true" />
                      <span className="sr-only">{p.online ? 'conectado' : 'desconectado'}</span>
                    </span>
                  )}
                </li>
              );
            })}
          </ul>

          {opponentOffersDraw && !over && (
            <div className="online-offer">
              <p>{rival?.name ?? 'Tu rival'} te ofrece tablas.</p>
              <div className="online-offer__actions">
                <button className="btn-secondary" onClick={() => send({ t: 'draw-accept' })}><Check size={13} aria-hidden="true" /> Aceptar</button>
                <button className="btn-secondary" onClick={() => send({ t: 'draw-decline' })}>Rechazar</button>
              </div>
            </div>
          )}
          {iOfferedDraw && !over && <p className="online-status__hint">Ofreciste tablas. Esperando respuesta…</p>}

          {over && you && (
            <div className="online-offer">
              {rivalWantsRematch && !iWantRematch && <p>{rival?.name ?? 'Tu rival'} quiere la revancha.</p>}
              <div className="online-offer__actions">
                <button className="btn-secondary" onClick={() => send({ t: 'rematch' })} disabled={iWantRematch || !rival}>
                  <RotateCcw size={13} aria-hidden="true" />
                  {iWantRematch ? 'Esperando a tu rival…' : rivalWantsRematch ? 'Aceptar revancha' : 'Revancha'}
                </button>
                <button className="btn-secondary" onClick={onLeave}><Plus size={13} aria-hidden="true" /> Nueva partida</button>
              </div>
            </div>
          )}

          {over && state && state.moves.length > 0 && onReview && (
            <button className="btn-primary review-cta" onClick={() => onReview({
              moves: state.moves,
              players: { w: state.players.w?.name ?? 'Blancas', b: state.players.b?.name ?? 'Negras' },
              orientation: you ?? 'w', playerColor: null, result: status,
            })}>
              <ClipboardCheck size={16} aria-hidden="true" /> Revisar partida
            </button>
          )}

          {notice && <p className="online-status__hint">{notice}</p>}
        </div>

        {twoColumns && inviteHero}

        {/* Invitación (ya hay rival: queda a mano para mandarle a alguien que mire) */}
        {!waiting && <Collapsible title="Invitar" defaultOpen={false}>
          <div className="online-invite">
            <p className="online-invite__text">
              Mandale este link a tu amigo. Si ya hay dos jugadores, el que entre mira la partida.
            </p>
            <div className="online-invite__row">
              <Link2 size={14} aria-hidden="true" className="online-invite__icon" />
              <input className="online-invite__link" readOnly value={link}
                onFocus={(e) => e.currentTarget.select()} aria-label="Link de la partida" />
              <button className="btn-secondary" onClick={copyLink}>
                {copied ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}
                {copied ? 'Copiado' : 'Copiar'}
              </button>
            </div>
          </div>
        </Collapsible>}

        {/* Jugadas */}
        <Collapsible title={`Jugadas${state?.moves.length ? ` (${state.moves.length})` : ''}`}>
          {state && state.moves.length > 0 ? (
            <ol className="line-moves line-moves--scroll" aria-label="Jugadas de la partida">
              {state.moves.filter((_, i) => i % 2 === 0).map((_, p) => (
                <li key={p} className="line-moves__pair">
                  <span className="line-moves__num">{p + 1}.</span>
                  {[p * 2, p * 2 + 1].map(i => i < state.moves.length ? (
                    <span key={i} className={`move-chip${i === state.moves.length - 1 ? ' move-chip--current' : ''}${you && (i % 2 === 0 ? 'w' : 'b') === you ? ' move-chip--mine' : ''}`}>
                      {state.moves[i]}
                    </span>
                  ) : <span key={i} />)}
                </li>
              ))}
            </ol>
          ) : (
            <p className="online-invite__text">Todavía no hay jugadas.</p>
          )}
        </Collapsible>

        <ChatPanel
          title="Chat de la partida"
          inputLabel="Mensaje para tu rival"
          log={chatLog} value={chatInput}
          onChange={setChatInput} onSend={sendChat} loading={conn !== 'open'}
          emptyText="Saludá a tu rival 👋"
          placeholder="Escribí un mensaje…"
          maxLength={300}
        />
      </aside>
    </>
  );
};

export default OnlineGame;
