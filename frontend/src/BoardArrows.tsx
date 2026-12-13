// ─── Flechas del tablero que no dependen del color ───────────────────────────
// react-chessboard 4.x solo dibuja [desde, hasta, color]. Las dibujamos acá,
// en un SVG encima del tablero, para que cada tipo se distinga también por la
// forma: las amenazas van cortadas, las tuyas llevan 1-2-3 en el destino y
// las del rival un "!". Una leyenda abajo del tablero explica cada una.
import React from 'react';
import type { Square } from 'chess.js';
import { useT } from './i18n';

/** Qué es cada flecha: define el trazo, la marca y la leyenda. */
export type ArrowKind = 'own' | 'threat' | 'engine' | 'hint' | 'best' | 'line';
export type BoardArrow = [Square, Square, string?, ArrowKind?];

const KIND_STYLE: Record<ArrowKind, { dashed: boolean; mark: (i: number) => string; color: (i: number) => string; legend: string }> = {
  own:    { dashed: false, mark: i => String(i + 1), color: i => `var(--c-arrow-own-${Math.min(i, 2) + 1})`, legend: 'board.arrows.own' },
  engine: { dashed: false, mark: i => String(i + 1), color: i => `var(--c-arrow-own-${Math.min(i, 2) + 1})`, legend: 'board.arrows.engine' },
  threat: { dashed: true,  mark: () => '!', color: i => `var(--c-arrow-threat-${Math.min(i, 2) + 1})`, legend: 'board.arrows.threat' },
  hint:   { dashed: false, mark: () => '?', color: () => 'var(--c-arrow-hint)', legend: 'board.arrows.hint' },
  best:   { dashed: false, mark: () => '★', color: () => 'var(--c-arrow-best)', legend: 'board.arrows.best' },
  line:   { dashed: false, mark: () => '●', color: () => 'var(--c-arrow-line)', legend: 'board.arrows.line' },
};

const FILES = 'abcdefgh';
/** Centro de una casilla en unidades de casilla (0..8), según la orientación. */
function center(sq: Square, white: boolean): [number, number] {
  const f = FILES.indexOf(sq[0]);
  const r = Number(sq[1]) - 1;
  return white ? [f + 0.5, 7 - r + 0.5] : [7 - f + 0.5, r + 0.5];
}

interface Drawn { from: Square; to: Square; color: string; kind: ArrowKind | null; mark: string | null; dashed: boolean; width: number }

/** Asigna trazo, marca y color a cada flecha (el orden dentro de cada tipo es el ranking). */
function layoutArrows(arrows: readonly BoardArrow[]): Drawn[] {
  const seen: Partial<Record<ArrowKind, number>> = {};
  return arrows.map(([from, to, color, kind]) => {
    if (!kind) return { from, to, color: color ?? 'var(--c-arrow-line)', kind: null, mark: null, dashed: false, width: 0.15 };
    const i = seen[kind] ?? 0;
    seen[kind] = i + 1;
    const st = KIND_STYLE[kind];
    return { from, to, color: color ?? st.color(i), kind, mark: st.mark(i), dashed: st.dashed, width: [0.17, 0.14, 0.12][Math.min(i, 2)] };
  });
}

const HEAD = 0.42;

const ArrowShape: React.FC<{ a: Drawn; white: boolean }> = ({ a, white }) => {
  const [x1, y1] = center(a.from, white);
  const [x2, y2] = center(a.to, white);
  const len = Math.hypot(x2 - x1, y2 - y1);
  const ux = (x2 - x1) / len, uy = (y2 - y1) / len;
  // La punta llega cerca del centro del destino; el trazo termina donde empieza la punta
  const tipX = x2 - ux * 0.12, tipY = y2 - uy * 0.12;
  const baseX = tipX - ux * HEAD, baseY = tipY - uy * HEAD;
  const hw = a.width * 1.9;
  const head = `${tipX},${tipY} ${baseX - uy * hw},${baseY + ux * hw} ${baseX + uy * hw},${baseY - ux * hw}`;
  return (
    <g className="board-arrows__arrow" style={{ color: a.color }}>
      <line x1={x1 + ux * 0.18} y1={y1 + uy * 0.18} x2={baseX + ux * 0.02} y2={baseY + uy * 0.02}
        stroke="currentColor" strokeWidth={a.width} strokeLinecap={a.dashed ? 'butt' : 'round'}
        strokeDasharray={a.dashed ? '0.26 0.16' : undefined} />
      <polygon points={head} fill="currentColor" />
    </g>
  );
};

/** Marca chica en una esquina de la casilla: número, "!", "★"… o "+" del jaque. */
const Mark: React.FC<{ sq: Square; white: boolean; text: string; ring: string; slot: number; corner?: 'tl' | 'tr' }> = ({ sq, white, text, ring, slot, corner = 'tl' }) => {
  const [cx, cy] = center(sq, white);
  const x = corner === 'tl' ? cx - 0.3 + slot * 0.3 : cx + 0.3 - slot * 0.3;
  const y = cy - 0.3;
  return (
    <g className="board-arrows__mark">
      <circle cx={x} cy={y} r={0.17} fill="var(--arrow-marker-ink)" stroke={ring} strokeWidth={0.05} />
      <text x={x} y={y} dy="0.07" textAnchor="middle" fontSize={0.21} fontWeight={800} fill="#ffffff">{text}</text>
    </g>
  );
};

export const ArrowLayer: React.FC<{ arrows: readonly BoardArrow[]; orientation: 'w' | 'b'; checkSquare: Square | null; checkColor: string }> =
  ({ arrows, orientation, checkSquare, checkColor }) => {
    const white = orientation === 'w';
    const drawn = layoutArrows(arrows);
    const slots = new Map<string, number>();
    if (!drawn.length && !checkSquare) return null;
    return (
      <svg className="board-arrows" viewBox="0 0 8 8" aria-hidden="true" focusable="false">
        {drawn.map(a => <ArrowShape key={`${a.from}${a.to}`} a={a} white={white} />)}
        {drawn.map(a => {
          if (!a.mark) return null;
          const slot = slots.get(a.to) ?? 0;
          slots.set(a.to, slot + 1);
          return <Mark key={`m${a.from}${a.to}`} sq={a.to} white={white} text={a.mark} ring={a.color} slot={slot} />;
        })}
        {checkSquare && <Mark sq={checkSquare} white={white} text="+" ring={checkColor} slot={0} corner="tr" />}
      </svg>
    );
  };

/** Leyenda de las flechas que hay en el tablero (una línea por tipo). */
export const ArrowLegend: React.FC<{ arrows: readonly BoardArrow[] }> = ({ arrows }) => {
  const { t } = useT();
  const kinds = [...new Set(arrows.map(a => a[3]).filter((k): k is ArrowKind => !!k))];
  if (!kinds.length) return null;
  return (
    <ul className="arrow-legend" aria-label={t('board.arrows.legend')}>
      {kinds.map(k => {
        const st = KIND_STYLE[k];
        return (
          <li key={k} className="arrow-legend__item">
            <svg viewBox="0 0 28 12" width="28" height="12" aria-hidden="true" focusable="false" style={{ color: st.color(0) }}>
              <line x1="1" y1="6" x2="20" y2="6" stroke="currentColor" strokeWidth="3"
                strokeDasharray={st.dashed ? '4 3' : undefined} />
              <polygon points="27,6 19,1 19,11" fill="currentColor" />
            </svg>
            <span>{t(st.legend)}</span>
          </li>
        );
      })}
    </ul>
  );
};
