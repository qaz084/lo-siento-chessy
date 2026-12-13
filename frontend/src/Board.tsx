// ─── Tablero compartido por "Jugar", "Aperturas" y "En línea" ────────────────
//
// Envuelve react-chessboard y agrega lo que le falta para usarlo cómodo en el
// celular:
//  - Tocar para mover: tocás una pieza (se marcan sus jugadas legales) y
//    después la casilla de destino. Arrastrar sigue funcionando igual.
//  - Selector de coronación propio, centrado SOBRE el tablero. El de la
//    librería se dibuja medio casillero afuera del borde y en pantallas
//    angostas quedaba cortado.
//  - Resaltado de la última jugada y del rey en jaque.
//  - Premoves (con `premoveColor`): mientras juega el rival, dejás preparada
//    una jugada; apenas te toca, se juega sola si es legal (si no, se borra).
//
// Las reglas las decide quien lo usa: `onMove` devuelve si la jugada se aceptó.
import React, { useState, useMemo, useCallback, useEffect, useRef, memo } from 'react';
import { Chessboard } from 'react-chessboard';
import { TouchBackend } from 'react-dnd-touch-backend';
import { Chess, type Square, type PieceSymbol } from 'chess.js';
import type { Color } from './api';
import CapturedRow from './CapturedPieces';
import { playMoveSound, soundForTransition } from './sounds';
import { useBoardTheme, type BoardTheme } from './boardThemes';

export type PromotionPiece = 'q' | 'r' | 'b' | 'n';
export type BoardArrow = [Square, Square, string?];
// Igual a los tipos de react-chessboard (no los exporta desde la raíz)
type Piece = `${Color}${'P' | 'N' | 'B' | 'R' | 'Q' | 'K'}`;
type BoardPosition = Partial<Record<Square, Piece>>;

export interface BoardProps {
  fen: string;
  orientation: Color;
  /** Qué piezas puede mover el usuario: un color, las dos ('both') o ninguna (null). */
  movable: Color | 'both' | null;
  /** Se llama con una jugada legal. Devolvé false para rechazarla (la pieza vuelve). */
  onMove?: (from: Square, to: Square, promotion?: PromotionPiece) => boolean;
  arrows?: BoardArrow[];
  /** Estilos extra por casilla (pistas, etc.). Pisan a los propios del tablero. */
  squareStyles?: Record<string, React.CSSProperties>;
  lastMove?: { from: string; to: string } | null;
  animationDuration?: number;
  /** Atenúa el tablero (p.ej. mientras piensa la PC o sin conexión). */
  dimmed?: boolean;
  /** Piezas comidas arriba y abajo del tablero (cada bando de su lado). */
  showCaptures?: boolean;
  /** Color que puede dejar un premove mientras juega el rival (null = sin premoves). */
  premoveColor?: Color | null;
  /** Tema fijo (p.ej. una vista previa). Sin esto, el tema elegido por el usuario. */
  theme?: BoardTheme;
}

const BOARD_STYLE  = { borderRadius: '8px' };
// Coordenadas: mínimo 12px y en blanco con halo oscuro, legibles sobre cualquier casilla y tema
const NOTATION_STYLE: Record<string, string | number> = {
  fontSize: 'max(var(--fs-xs), min(1.5vw, var(--fs-md)))', fontWeight: 700, color: '#ffffff',
  textShadow: '0 0 2px rgba(0, 0, 0, .95), 0 1px 2px rgba(0, 0, 0, .8)',
};

/** Estilos de casillas que dependen del tema. */
function themeStyles(t: BoardTheme) {
  return {
    dark: { backgroundColor: t.dark } as Record<string, string>,
    light: { backgroundColor: t.light } as Record<string, string>,
    lastMove: { background: t.lastMove } as React.CSSProperties,
    selected: { background: t.selected } as React.CSSProperties,
    check: { background: `radial-gradient(circle, ${t.check} 0%, ${t.check} 30%, transparent 75%)` } as React.CSSProperties,
  };
}
const MOVE_DOT_STYLE: React.CSSProperties = {
  background: 'radial-gradient(circle, rgba(15, 23, 42, 0.45) 22%, transparent 24%)',
};
const PREMOVE_STYLE: React.CSSProperties = { background: 'rgba(96, 165, 250, 0.5)' };
const CAPTURE_RING_STYLE: React.CSSProperties = {
  background: 'radial-gradient(circle, transparent 58%, rgba(15, 23, 42, 0.45) 60%)',
};

// Arrastre con eventos de mouse/táctiles (no el drag nativo del navegador):
// con el nativo, mientras arrastrás el navegador no avisa de otros clicks y no
// se puede cancelar con el botón derecho. Así funciona igual en mouse,
// trackpad y pantalla táctil, y Escape también cancela.
const DND_OPTIONS = { enableMouseEvents: true, enableKeyboardEvents: true, ignoreContextMenu: true };

/** Cancela el arrastre en curso (el backend lo hace al recibir Escape). */
const cancelDrag = () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));

const PROMOTION_CHOICES: { piece: PromotionPiece; label: string; glyph: string }[] = [
  { piece: 'q', label: 'Dama',    glyph: '♛︎' },
  { piece: 'r', label: 'Torre',   glyph: '♜︎' },
  { piece: 'b', label: 'Alfil',   glyph: '♝︎' },
  { piece: 'n', label: 'Caballo', glyph: '♞︎' },
];

const isPromotionMove = (game: Chess, from: Square, to: Square) => {
  const p = game.get(from);
  return p?.type === 'p' && (to[1] === '8' || to[1] === '1');
};

/** FEN → objeto { e4: 'wP', ... } que entiende react-chessboard. */
function toPosition(game: Chess): BoardPosition {
  const pos: BoardPosition = {};
  for (const row of game.board()) {
    for (const cell of row) {
      if (cell) pos[cell.square] = (cell.color + cell.type.toUpperCase()) as Piece;
    }
  }
  return pos;
}

interface Pending { from: Square; to: Square; color: Color; }

const FILES = 'abcdefgh';
const sq = (f: number, r: number) => (f >= 0 && f < 8 && r >= 0 && r < 8 ? (FILES[f] + (r + 1)) as Square : null);

/**
 * Casillas a las que podría ir una pieza en un premove. Como en lichess, se
 * ignoran las demás piezas (la posición va a cambiar): solo la geometría. La
 * legalidad se verifica al ejecutarlo.
 */
function premoveTargets(game: Chess, from: Square): Square[] {
  const p = game.get(from);
  if (!p) return [];
  const f = FILES.indexOf(from[0]);
  const r = Number(from[1]) - 1;
  const out: Square[] = [];
  const add = (s: Square | null) => { if (s) out.push(s); };
  const ray = (df: number, dr: number) => { for (let i = 1; i < 8; i++) add(sq(f + df * i, r + dr * i)); };
  switch (p.type) {
    case 'p': {
      const dir = p.color === 'w' ? 1 : -1;
      add(sq(f, r + dir));
      if ((p.color === 'w' && r === 1) || (p.color === 'b' && r === 6)) add(sq(f, r + 2 * dir));
      add(sq(f - 1, r + dir)); add(sq(f + 1, r + dir));
      break;
    }
    case 'n':
      for (const [a, b] of [[1, 2], [2, 1], [-1, 2], [-2, 1], [1, -2], [2, -1], [-1, -2], [-2, -1]]) add(sq(f + a, r + b));
      break;
    case 'k':
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) if (a || b) add(sq(f + a, r + b));
      if (f === 4 && (r === 0 || r === 7)) { add(sq(6, r)); add(sq(2, r)); } // enroques
      break;
    default:
      if (p.type !== 'b') { ray(1, 0); ray(-1, 0); ray(0, 1); ray(0, -1); }
      if (p.type !== 'r') { ray(1, 1); ray(1, -1); ray(-1, 1); ray(-1, -1); }
  }
  // No a una casilla con una pieza propia que no se va a mover... salvo que
  // la capture el rival antes (recaptura): se permite igual
  return out;
}

const Board: React.FC<BoardProps> = ({
  fen, orientation, movable, onMove, arrows, squareStyles, lastMove,
  animationDuration = 200, dimmed = false, showCaptures = true, premoveColor = null, theme,
}) => {
  const [userTheme] = useBoardTheme();
  const ts = useMemo(() => themeStyles(theme ?? userTheme), [theme, userTheme]);
  const game = useMemo(() => new Chess(fen), [fen]);
  const turn = game.turn();
  const pickerRef = useRef<HTMLDivElement>(null);

  // La selección y la coronación pendiente se guardan junto con la posición
  // en la que se hicieron: si cambia la posición (o quién puede mover), se
  // descartan solas, sin un efecto que las limpie.
  const boardKey = `${fen}|${movable}`;
  const [selState, setSelState] = useState<{ key: string; square: Square | null }>({ key: '', square: null });
  const [pendState, setPendState] = useState<{ key: string; value: Pending | null }>({ key: '', value: null });
  const selected = selState.key === boardKey ? selState.square : null;
  const pending  = pendState.key === boardKey ? pendState.value : null;
  const setSelected = useCallback((square: Square | null) => setSelState({ key: boardKey, square }), [boardKey]);
  const setPending  = useCallback((value: Pending | null) => setPendState({ key: boardKey, value }), [boardKey]);

  const canMoveColor = useCallback((c: Color) =>
    !!onMove && movable !== null && c === turn && (movable === 'both' || movable === c),
  [onMove, movable, turn]);
  // Premove: tus piezas mientras le toca al rival
  const canPremove = useCallback((c: Color) =>
    !!onMove && premoveColor === c && turn !== c, [onMove, premoveColor, turn]);

  // Premove pendiente (se descarta si se apagan los premoves)
  // `after`: posición en la que se dejó. Solo vale si la actual sale de esa con
  // una jugada del rival (no se arrastra a otra partida ni a otra posición).
  const [premoveState, setPremove] = useState<{ from: Square; to: Square; after: string } | null>(null);
  const premove = useMemo(() => {
    if (!premoveColor || !premoveState) return null;
    if (premoveState.after === fen) return premoveState;
    try {
      const g = new Chess(premoveState.after);
      return g.moves({ verbose: true }).some(m => m.after === fen) ? premoveState : null;
    } catch { return null; }
  }, [premoveColor, premoveState, fen]);

  const legalTargets = useMemo(() => {
    if (!selected) return [];
    const p = game.get(selected);
    if (p && canPremove(p.color)) return premoveTargets(game, selected).map(to => ({ to, captured: undefined }));
    return game.moves({ square: selected, verbose: true });
  }, [game, selected, canPremove]);

  /** Intenta la jugada. Si es coronación, primero pide la pieza. */
  const attempt = useCallback((from: Square, to: Square): boolean => {
    if (!onMove) return false;
    const mover = game.get(from);
    if (mover && canPremove(mover.color)) {
      setSelected(null);
      if (premoveTargets(game, from).includes(to)) setPremove({ from, to, after: game.fen() });
      return false;
    }
    const legal = game.moves({ square: from, verbose: true }).some(m => m.to === to);
    if (!legal) return false;
    setSelected(null);
    if (isPromotionMove(game, from, to)) {
      setPending({ from, to, color: game.get(from)!.color });
      return false; // la pieza queda "flotando" en la casilla (ver displayPosition)
    }
    return onMove(from, to);
  }, [game, onMove, setSelected, setPending, canPremove]);

  // Sonido de cada jugada, venga de donde venga (el usuario, la PC, el rival
  // en línea o navegar la lista). Si la pieza ya quedó en su casilla (soltada
  // al arrastrar o coronada), suena ya; si no, cuando termina la animación.
  const placedRef = useRef(false);
  const prevFenRef = useRef(fen);
  useEffect(() => {
    const prev = prevFenRef.current;
    prevFenRef.current = fen;
    const placed = placedRef.current;
    placedRef.current = false;
    const kind = soundForTransition(prev, fen);
    if (!kind) return;
    if (placed || animationDuration <= 0) { playMoveSound(kind); return; }
    const id = setTimeout(() => playMoveSound(kind), animationDuration);
    return () => clearTimeout(id);
  }, [fen, animationDuration]);

  // Te toca: se juega el premove si es legal (coronación: dama); si no, se borra
  useEffect(() => {
    if (!premove || !premoveColor || turn !== premoveColor) return;
    const pm = premove;
    const id = setTimeout(() => {
      setPremove(null);
      const legal = game.moves({ square: pm.from, verbose: true }).some(m => m.to === pm.to);
      if (legal && onMove) placedRef.current = onMove(pm.from, pm.to, isPromotionMove(game, pm.from, pm.to) ? 'q' : undefined);
    }, 0);
    return () => clearTimeout(id);
  }, [premove, premoveColor, turn, game, onMove]);

  const choosePromotion = useCallback((piece: PromotionPiece | null) => {
    const p = pending;
    setPending(null);
    if (p && piece) placedRef.current = !!onMove?.(p.from, p.to, piece);
  }, [pending, onMove, setPending]);

  // Teclado en el selector: Escape cancela, foco inicial en la dama
  useEffect(() => {
    if (!pending) return;
    pickerRef.current?.querySelector<HTMLButtonElement>('button')?.focus();
    const h = (e: KeyboardEvent) => { if (e.key === 'Escape') choosePromotion(null); };
    document.addEventListener('keydown', h);
    return () => document.removeEventListener('keydown', h);
  }, [pending, choosePromotion]);

  const onPieceDrop = useCallback((from: Square, to: Square): boolean => {
    const ok = attempt(from, to);
    if (ok) placedRef.current = true;
    return ok;
  }, [attempt]);

  const onSquareClick = useCallback((square: Square) => {
    if (pending) return;
    if (selected && legalTargets.some(m => m.to === square)) {
      attempt(selected, square);
      return;
    }
    const piece = game.get(square);
    if (piece && (canMoveColor(piece.color) || canPremove(piece.color)) && square !== selected) setSelected(square);
    else { setSelected(null); setPremove(null); } // tocar afuera borra el premove
  }, [pending, selected, legalTargets, attempt, game, canMoveColor, canPremove, setSelected]);

  const [dragging, setDragging] = useState(false);
  const onPieceDragBegin = useCallback((_piece: string, square: Square) => {
    const p = game.get(square);
    setSelected(p && (canMoveColor(p.color) || canPremove(p.color)) ? square : null);
    setDragging(true);
  }, [game, canMoveColor, canPremove, setSelected]);
  const onPieceDragEnd = useCallback(() => {
    setSelected(null);
    setDragging(false);
  }, [setSelected]);

  // Click derecho mientras arrastrás (con el principal apretado): la pieza
  // vuelve a su casilla, como en lichess y chess.com. Se escucha en toda la
  // ventana porque el cursor puede estar fuera del tablero.
  // El click secundario equivale a Escape. Según el dispositivo llega como
  // pointerdown, mousedown o solo como contextmenu (algunos trackpads), así
  // que se escuchan los tres.
  useEffect(() => {
    if (!dragging) return;
    const cancel = (e: Event) => {
      e.preventDefault();
      cancelDrag();
      setDragging(false);
      setSelected(null);
    };
    const onButton = (e: MouseEvent) => { if (e.button === 2) cancel(e); };
    const noMenu = (e: Event) => e.preventDefault();
    window.addEventListener('pointerdown', onButton, true);
    window.addEventListener('mousedown', onButton, true);
    window.addEventListener('contextmenu', cancel, true);
    return () => {
      window.removeEventListener('pointerdown', onButton, true);
      window.removeEventListener('mousedown', onButton, true);
      window.removeEventListener('contextmenu', cancel, true);
      // El menú contextual puede llegar al soltar el botón: lo bloqueamos un
      // instante más para que no aparezca después de cancelar
      window.addEventListener('contextmenu', noMenu, true);
      setTimeout(() => window.removeEventListener('contextmenu', noMenu, true), 400);
    };
  }, [dragging, setSelected]);

  const isDraggablePiece = useCallback(({ piece }: { piece: string }) =>
    !pending && (canMoveColor(piece[0] as Color) || canPremove(piece[0] as Color)),
  [pending, canMoveColor, canPremove]);

  // Mientras elegís la coronación, el peón se ve en la casilla de destino
  const displayPosition = useMemo<string | BoardPosition>(() => {
    if (!pending) return fen;
    const pos = toPosition(game);
    delete pos[pending.from];
    pos[pending.to] = `${pending.color}P`;
    return pos;
  }, [pending, fen, game]);

  const checkSquare = useMemo<Square | null>(() => {
    if (!game.inCheck()) return null;
    for (const row of game.board()) {
      for (const cell of row) {
        if (cell && cell.type === ('k' as PieceSymbol) && cell.color === turn) return cell.square;
      }
    }
    return null;
  }, [game, turn]);

  // react-chessboard identifica cada flecha por origen-destino: dos flechas
  // iguales (p. ej. la del motor y la de la línea) chocan en el key de React y
  // una queda dibujada para siempre. Nos quedamos con la primera de cada par.
  const uniqueArrows = useMemo(() => {
    if (!arrows) return arrows;
    const seen = new Set<string>();
    return arrows.filter(([from, to]) => {
      const k = from + to;
      if (from === to || seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  }, [arrows]);

  const mergedStyles = useMemo(() => {
    const s: Record<string, React.CSSProperties> = {};
    const lm = pending ? pending : lastMove;
    if (lm) { s[lm.from] = ts.lastMove; s[lm.to] = ts.lastMove; }
    if (checkSquare) s[checkSquare] = ts.check;
    if (premove) { s[premove.from] = PREMOVE_STYLE; s[premove.to] = PREMOVE_STYLE; }
    if (selected) {
      s[selected] = ts.selected;
      for (const m of legalTargets) s[m.to] = m.captured ? CAPTURE_RING_STYLE : MOVE_DOT_STYLE;
    }
    return squareStyles ? { ...s, ...squareStyles } : s;
  }, [pending, lastMove, checkSquare, selected, legalTargets, squareStyles, premove, ts]);

  // Click derecho = soltar la pieza elegida, como en lichess y chess.com.
  // Se hace al apretar (no al soltar) para que funcione también al arrastrar
  // con el botón derecho para dibujar una flecha.
  const onMouseDownCapture = useCallback((e: React.MouseEvent) => {
    if (e.button === 2) { if (selected) setSelected(null); setPremove(null); }
  }, [selected, setSelected]);
  const onContextMenuCapture = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    if (selected) setSelected(null);
    setPremove(null);
  }, [selected, setSelected]);

  const board = (
    <div className={`board-wrapper${dimmed ? ' board-wrapper--dimmed' : ''}`}
      onMouseDownCapture={onMouseDownCapture} onContextMenuCapture={onContextMenuCapture}>
      <Chessboard
        position={displayPosition}
        boardOrientation={orientation === 'w' ? 'white' : 'black'}
        onPieceDrop={onPieceDrop}
        onSquareClick={onSquareClick}
        onSquareRightClick={() => setSelected(null)}
        onPieceDragBegin={onPieceDragBegin}
        onPieceDragEnd={onPieceDragEnd}
        customDndBackend={TouchBackend}
        customDndBackendOptions={DND_OPTIONS}
        // La coronación la maneja este componente (ver PromotionPicker)
        onPromotionCheck={() => false}
        isDraggablePiece={isDraggablePiece}
        arePiecesDraggable={!!onMove && ((!dimmed && movable !== null) || !!premoveColor)}
        customArrows={uniqueArrows}
        customSquareStyles={mergedStyles}
        customDarkSquareStyle={ts.dark}
        customLightSquareStyle={ts.light}
        customBoardStyle={BOARD_STYLE}
        customNotationStyle={NOTATION_STYLE}
        animationDuration={animationDuration}
        arePremovesAllowed={false}
      />

      {pending && (
        <div className="promotion-overlay" onClick={() => choosePromotion(null)}
          onContextMenu={(e) => { e.preventDefault(); choosePromotion(null); }}>
          <div ref={pickerRef} className="promotion-picker" role="dialog" aria-modal="true"
            aria-label="Elegí la pieza para coronar" onClick={(e) => e.stopPropagation()}>
            <p className="promotion-picker__title">Coronar</p>
            <div className="promotion-picker__options">
              {PROMOTION_CHOICES.map(({ piece, label, glyph }) => (
                <button key={piece} type="button"
                  className={`promotion-picker__option promotion-picker__option--${pending.color}`}
                  onClick={() => choosePromotion(piece)} aria-label={label} title={label}>
                  <span className="promotion-picker__glyph" aria-hidden="true">{glyph}</span>
                  <span className="promotion-picker__label">{label}</span>
                </button>
              ))}
            </div>
            <button type="button" className="promotion-picker__cancel" onClick={() => choosePromotion(null)}>
              Cancelar
            </button>
          </div>
        </div>
      )}
    </div>
  );

  if (!showCaptures) return board;
  // Cada bando ve lo que comió de su lado: abajo, el color de abajo
  return (
    <div className="board-column">
      <CapturedRow fen={fen} by={orientation === 'w' ? 'b' : 'w'} />
      {board}
      <CapturedRow fen={fen} by={orientation} />
    </div>
  );
};

export default memo(Board);
