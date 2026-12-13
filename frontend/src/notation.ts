// ─── Jugadas escritas a mano ─────────────────────────────────────────────────
//
// El campo de jugada acepta lo que escribiría cualquier jugador:
//  - SAN en inglés (Nf3, exd5, e8=Q, O-O), en español (Cf3, e8=D: R rey,
//    D dama, T torre, A alfil, C caballo) y en portugués (Cf3, e8=D: R rei,
//    D dama, T torre, B bispo, C cavalo).
//  - UCI o notación larga: g1f3, g1-f3, e7e8q.
//  - Enroques con letra O o con cero: O-O, 0-0, o-o-o.
//
// La "R" es torre en inglés y rey en español y portugués: se prueba primero
// con el idioma de la interfaz y, si no hay jugada legal, con los otros.
//
// Sin dependencias del navegador ni de chess.js: recibe la lista de jugadas
// posibles ya calculada (las legales o, en un premove, las geométricas), así
// el mismo código sirve para las dos y se puede testear en Node.

export type PieceType = 'p' | 'n' | 'b' | 'r' | 'q' | 'k';
export type PromotionType = 'q' | 'r' | 'b' | 'n';
export type NotationLang = 'es' | 'en' | 'pt';

/** Una jugada que el tablero permitiría ahora. */
export interface MoveCandidate {
  from: string;
  to: string;
  piece: PieceType;
  promotion?: PromotionType;
  /** Cómo la escribe chess.js (para sugerirla si hay ambigüedad). */
  san?: string;
  /** Flags de chess.js: 'k' y 'q' son los enroques. */
  flags?: string;
}

export type NotationResult =
  | { ok: true; from: string; to: string; promotion?: PromotionType; needsPromotion?: boolean }
  | { ok: false; code: 'empty' | 'syntax' }
  | { ok: false; code: 'ambiguous'; piece: PieceType; to: string; options: string[] }
  | { ok: false; code: 'no-move'; piece: PieceType | null; to: string | null };

// Letra → pieza, por idioma (la notación portuguesa usa B para el alfil)
const PIECE_LETTERS: Record<NotationLang, Record<string, PieceType>> = {
  en: { K: 'k', Q: 'q', R: 'r', B: 'b', N: 'n' },
  es: { R: 'k', D: 'q', T: 'r', A: 'b', C: 'n' },
  pt: { R: 'k', D: 'q', T: 'r', B: 'b', C: 'n' },
};

/** Letras de coronación: la dama, torre, alfil o caballo en cualquier idioma. */
const PROMO_LETTERS: Record<string, PromotionType> = {
  Q: 'q', D: 'q', R: 'r', T: 'r', B: 'b', A: 'b', N: 'n', C: 'n',
};

const LANG_ORDER: Record<NotationLang, NotationLang[]> = {
  es: ['es', 'pt', 'en'],
  pt: ['pt', 'es', 'en'],
  en: ['en', 'es', 'pt'],
};

/** Piezas que puede significar una letra, empezando por el idioma activo. */
export function pieceMeanings(letter: string, lang: NotationLang): PieceType[] {
  const out: PieceType[] = [];
  for (const l of LANG_ORDER[lang]) {
    const p = PIECE_LETTERS[l][letter.toUpperCase()];
    if (p && !out.includes(p)) out.push(p);
  }
  return out;
}

/** Quita espacios, signos de jaque, mate y comentarios (+ # ! ?). */
export function cleanInput(raw: string): string {
  return raw.trim().replace(/\s+/g, '').replace(/[+#!?‼⁇]+$/u, '').replace(/[–—]/g, '-');
}

const CASTLE_RE = /^([0oO])-?([0oO])(-?([0oO]))?$/;
const UCI_RE = /^([a-h][1-8])[-x:]?([a-h][1-8])=?([qrbnQRBNdtacDTAC])?$/;
// Pieza (mayúscula, o minúscula si no es una columna), origen opcional,
// captura opcional, destino y coronación opcional
const SAN_RE = /^([KQRBNDTACkqrnt])?([a-h])?([1-8])?[x:]?([a-h][1-8])(?:=?([QRBNDTACqrbndtac]))?$/;

interface Parsed {
  pieces: PieceType[];
  fromFile?: string;
  fromRank?: string;
  to: string;
  promotion?: PromotionType;
  castle?: 'k' | 'q';
  uciFrom?: string;
}

function parseText(text: string, lang: NotationLang): Parsed | null {
  const castle = text.match(CASTLE_RE);
  if (castle) return { pieces: ['k'], to: '', castle: castle[3] ? 'q' : 'k' };

  const uci = text.match(UCI_RE);
  if (uci) {
    return {
      pieces: ['p', 'n', 'b', 'r', 'q', 'k'], uciFrom: uci[1], to: uci[2],
      promotion: uci[3] ? PROMO_LETTERS[uci[3].toUpperCase()] : undefined,
    };
  }

  const san = text.match(SAN_RE);
  if (!san) return null;
  const [, letter, fromFile, fromRank, to, promo] = san;
  const pieces = letter ? pieceMeanings(letter, lang) : ['p' as PieceType];
  if (pieces.length === 0) return null;
  return {
    pieces, fromFile, fromRank, to,
    promotion: promo ? PROMO_LETTERS[promo.toUpperCase()] : undefined,
  };
}

/** Una jugada por origen y destino (las cuatro coronaciones cuentan como una). */
function uniqueByFromTo(list: MoveCandidate[]): MoveCandidate[] {
  const seen = new Set<string>();
  return list.filter(m => {
    const k = m.from + m.to;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/**
 * Busca la jugada escrita entre las posibles. Si hay una sola, la devuelve
 * (con `needsPromotion` si es una coronación sin pieza elegida). Si no, dice
 * por qué: no se entiende, no hay ninguna o hay varias (con cuáles escribir).
 */
export function parseMoveInput(raw: string, candidates: MoveCandidate[], lang: NotationLang = 'es'): NotationResult {
  const text = cleanInput(raw);
  if (!text) return { ok: false, code: 'empty' };
  const p = parseText(text, lang);
  if (!p) return { ok: false, code: 'syntax' };

  // Enroque: la jugada del rey con ese flag, o (en un premove, sin flags) el
  // rey que se mueve dos columnas hacia ese lado
  if (p.castle) {
    const side = p.castle;
    const m = candidates.find(c => c.piece === 'k' && (c.flags
      ? c.flags.includes(side)
      : c.to[0] === (side === 'k' ? 'g' : 'c') && c.from[0] === 'e'));
    return m ? { ok: true, from: m.from, to: m.to } : { ok: false, code: 'no-move', piece: 'k', to: null };
  }

  let ambiguous: { piece: PieceType; options: MoveCandidate[] } | null = null;
  for (const piece of p.pieces) {
    let found = candidates.filter(c => c.to === p.to
      && (p.uciFrom ? c.from === p.uciFrom : c.piece === piece)
      && (!p.fromFile || c.from[0] === p.fromFile)
      && (!p.fromRank || c.from[1] === p.fromRank));
    if (p.promotion) found = found.filter(c => !c.promotion || c.promotion === p.promotion);
    const unique = uniqueByFromTo(found);
    if (unique.length === 1) {
      const m = unique[0];
      const isPromotion = found.some(c => c.promotion) || (m.piece === 'p' && (m.to[1] === '8' || m.to[1] === '1'));
      if (!isPromotion) return { ok: true, from: m.from, to: m.to };
      return p.promotion
        ? { ok: true, from: m.from, to: m.to, promotion: p.promotion }
        : { ok: true, from: m.from, to: m.to, needsPromotion: true };
    }
    if (unique.length > 1 && !ambiguous) ambiguous = { piece, options: unique };
    if (p.uciFrom) break; // en UCI la pieza no importa: una sola pasada
  }

  if (ambiguous) {
    return {
      ok: false, code: 'ambiguous', piece: ambiguous.piece, to: p.to,
      options: ambiguous.options.map(c => (c.san ?? `${c.from}${c.to}`).replace(/=[QRBN]/, '').replace(/[+#]$/, '')).sort(),
    };
  }
  return { ok: false, code: 'no-move', piece: p.uciFrom ? null : p.pieces[0], to: p.to };
}
