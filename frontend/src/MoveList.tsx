// ─── Lista de jugadas (columna izquierda en pantallas anchas) ────────────────
// Tabla de la partida: número, jugada de blancas y de negras. Tocar una jugada
// lleva el tablero a esa posición; la actual queda resaltada.
import React, { memo, useEffect, useRef } from 'react';
import { ChevronFirst, ChevronLast, ChevronLeft, ChevronRight, ListOrdered } from 'lucide-react';

// Figura de la pieza en lugar de la letra (♘f3 en vez de Nf3)
const FIGURINE: Record<string, [string, string]> = {
  K: ['♔︎', '♚︎'], Q: ['♕︎', '♛︎'], R: ['♖︎', '♜︎'], B: ['♗︎', '♝︎'], N: ['♘︎', '♞︎'],
};

const MoveSan: React.FC<{ san: string; white: boolean }> = ({ san, white }) => {
  const fig = FIGURINE[san[0]];
  if (!fig) return <>{san}</>;
  return (
    <>
      <span className="move-list__figurine" aria-hidden="true">{fig[white ? 0 : 1]}</span>
      <span className="sr-only">{san[0]}</span>
      {san.slice(1)}
    </>
  );
};

interface MoveListProps {
  sans: string[];
  /** Posición que se está viendo: 0 = inicio, i = después de la jugada i. */
  current: number;
  onSelect: (step: number) => void;
  disabled?: boolean;
}

const MoveList: React.FC<MoveListProps> = ({ sans, current, onSelect, disabled }) => {
  const bodyRef = useRef<HTMLDivElement>(null);

  // Mantener visible la jugada actual (solo scrollea la lista, no la página)
  useEffect(() => {
    const body = bodyRef.current;
    if (!body) return;
    const active = body.querySelector<HTMLElement>('.move-list__move--active');
    if (!active) { if (current === 0) body.scrollTop = 0; return; }
    const top = active.offsetTop; // .move-list__body es position: relative
    if (top < body.scrollTop) body.scrollTop = top - 8;
    else if (top + active.offsetHeight > body.scrollTop + body.clientHeight) {
      body.scrollTop = top + active.offsetHeight - body.clientHeight + 8;
    }
  }, [current, sans.length]);

  const rows: { n: number; w?: string; b?: string }[] = [];
  for (let i = 0; i < sans.length; i += 2) rows.push({ n: i / 2 + 1, w: sans[i], b: sans[i + 1] });
  const last = sans.length;

  const cell = (san: string | undefined, step: number, white: boolean) => san ? (
    <button type="button" disabled={disabled}
      className={`move-list__move${step === current ? ' move-list__move--active' : ''}`}
      aria-current={step === current ? 'step' : undefined}
      onClick={() => onSelect(step)}>
      <MoveSan san={san} white={white} />
    </button>
  ) : <span />;

  return (
    <section className="move-list" aria-label="Jugadas de la partida">
      <header className="move-list__header">
        <ListOrdered size={14} aria-hidden="true" />
        <span>Jugadas</span>
        <span className="move-list__hint" title="Usá las flechas del teclado para moverte">← →</span>
      </header>

      <div ref={bodyRef} className="move-list__body">
        {rows.length === 0
          ? <p className="move-list__empty">Todavía no hay jugadas.</p>
          : (
            <ol className="move-list__rows">
              {rows.map((r, i) => (
                <li key={r.n} className="move-list__row">
                  <span className="move-list__num">{r.n}.</span>
                  {cell(r.w, i * 2 + 1, true)}
                  {cell(r.b, i * 2 + 2, false)}
                </li>
              ))}
            </ol>
          )}
      </div>

      <nav className="move-list__nav" aria-label="Navegar jugadas">
        <button type="button" className="btn-icon" onClick={() => onSelect(0)}
          disabled={disabled || current === 0} aria-label="Ir al inicio" title="Inicio (Home)">
          <ChevronFirst size={18} aria-hidden="true" />
        </button>
        <button type="button" className="btn-icon" onClick={() => onSelect(current - 1)}
          disabled={disabled || current === 0} aria-label="Jugada anterior" title="Anterior (←)">
          <ChevronLeft size={18} aria-hidden="true" />
        </button>
        <button type="button" className="btn-icon" onClick={() => onSelect(current + 1)}
          disabled={disabled || current === last} aria-label="Jugada siguiente" title="Siguiente (→)">
          <ChevronRight size={18} aria-hidden="true" />
        </button>
        <button type="button" className="btn-icon" onClick={() => onSelect(last)}
          disabled={disabled || current === last} aria-label="Ir a la última jugada" title="Última (End)">
          <ChevronLast size={18} aria-hidden="true" />
        </button>
      </nav>
    </section>
  );
};

export default memo(MoveList);
