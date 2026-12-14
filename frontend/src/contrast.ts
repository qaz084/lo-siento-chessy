// ─── Contraste WCAG 2.x ──────────────────────────────────────────────────────
// Una sola implementación para la app (boardThemes.ts), los tests del backend
// (boardThemes.test.ts) y scripts/check-contrast.mjs. Sin dependencias, para
// que Node la pueda importar directo (.ts con type stripping).

const channel = (v: number) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);

/** "#abc", "#aabbcc" o "#aabbccdd" → [r, g, b] (0-255). La transparencia se ignora. */
export function parseHex(hex: string): [number, number, number] {
  let h = hex.trim().replace(/^#/, '');
  if (h.length === 3 || h.length === 4) h = [...h.slice(0, 3)].map(c => c + c).join('');
  if (!/^[0-9a-f]{6}([0-9a-f]{2})?$/i.test(h)) throw new Error(`Color no reconocido: ${hex}`);
  return [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16)) as [number, number, number];
}

/** Luminancia relativa (0 = negro, 1 = blanco). */
export function luminance(hex: string): number {
  const [r, g, b] = parseHex(hex).map(v => channel(v / 255));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Relación de contraste entre dos colores (1 a 21). */
export function contrastRatio(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}
