// ─── Piezas capturadas ───────────────────────────────────────────────────────
//
// Se calculan desde el FEN (no desde el historial): así funcionan igual al
// navegar jugadas, en una partida en línea o en una apertura.
// Lo que comieron las blancas (piezas negras) va del lado de las blancas, y
// lo que comieron las negras, del lado de las negras.
import React, { memo, useMemo } from 'react';
import type { Color } from './api';
import { useT } from './i18n';

type Kind = 'p' | 'n' | 'b' | 'r' | 'q';

const START: Record<Kind, number> = { p: 8, n: 2, b: 2, r: 2, q: 1 };
const VALUE: Record<Kind, number> = { p: 1, n: 3, b: 3, r: 5, q: 9 };
// Orden de menor a mayor valor, como en la mayoría de las apps de ajedrez
const ORDER: Kind[] = ['p', 'n', 'b', 'r', 'q'];
const GLYPH: Record<Kind, string> = { p: '♟︎', n: '♞︎', b: '♝︎', r: '♜︎', q: '♛︎' };

interface Captures {
  /** Piezas que le faltan a cada color = las que le comió el rival. */
  lost: Record<Color, Record<Kind, number>>;
  /** Material en tablero (peón = 1). */
  material: Record<Color, number>;
}

/** Piezas comidas a partir de la posición. Contempla coronaciones. */
function capturesFromFen(fen: string): Captures {
  const count: Record<Color, Record<Kind, number>> = {
    w: { p: 0, n: 0, b: 0, r: 0, q: 0 },
    b: { p: 0, n: 0, b: 0, r: 0, q: 0 },
  };
  for (const ch of fen.split(' ')[0]) {
    const k = ch.toLowerCase() as Kind;
    if (k in START) count[ch === k ? 'b' : 'w'][k] += 1;
  }

  const lost = { w: {}, b: {} } as Captures['lost'];
  const material = { w: 0, b: 0 };
  for (const c of ['w', 'b'] as const) {
    // Una pieza de más (dos damas, tres caballos) salió de un peón coronado:
    // ese peón no fue comido.
    let promoted = 0;
    for (const k of ORDER) {
      if (k !== 'p') promoted += Math.max(0, count[c][k] - START[k]);
      material[c] += count[c][k] * VALUE[k];
    }
    for (const k of ORDER) {
      const missing = START[k] - count[c][k] - (k === 'p' ? promoted : 0);
      lost[c][k] = Math.max(0, missing);
    }
  }
  return { lost, material };
}

/**
 * Fila con las piezas que capturó `by`. Las piezas se dibujan con el color
 * del rival (las blancas comen piezas negras).
 */
const CapturedRow: React.FC<{ fen: string; by: Color }> = ({ fen, by }) => {
  const { t } = useT();
  const { lost, material } = useMemo(() => capturesFromFen(fen), [fen]);
  const victim: Color = by === 'w' ? 'b' : 'w';
  const pieces = lost[victim];
  const advantage = material[by] - material[victim];

  const described = ORDER
    .filter(k => pieces[k] > 0)
    .map(k => `${pieces[k]} ${t(`speak.${pieces[k] === 1 ? 'piece' : 'pieces'}.${k}`)}`)
    .join(', ');
  const side = t(`speak.side.${by}`);
  const label = described
    ? t('board.captured.by', { side, list: described }) + (advantage > 0 ? t('board.captured.advantage', { count: advantage }) : '')
    : t('board.captured.none', { side });

  return (
    <div className={`captured captured--by-${by}`} aria-label={label} role="img">
      {ORDER.map(k => pieces[k] > 0 && (
        <span key={k} className="captured__group" aria-hidden="true">
          {Array.from({ length: pieces[k] }, (_, i) => (
            <span key={i} className={`captured__piece captured__piece--${victim}`}>{GLYPH[k]}</span>
          ))}
        </span>
      ))}
      {advantage > 0 && <span className="captured__advantage" aria-hidden="true">+{advantage}</span>}
    </div>
  );
};

export default memo(CapturedRow);
