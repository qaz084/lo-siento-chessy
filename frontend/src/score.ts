// ─── Puntajes del motor ──────────────────────────────────────────────────────

/** Puntaje (perspectiva blancas: "1.3", "#-2", "1-0") → peones, con tope ±20. */
export function scoreToPawns(score: string): number {
  if (score === '1-0') return 20;
  if (score === '0-1') return -20;
  if (score.startsWith('#')) {
    const m = parseInt(score.slice(1), 10);
    return m > 0 ? 20 : m < 0 ? -20 : 0;
  }
  const n = parseFloat(score);
  return Number.isFinite(n) ? n : 0;
}

/** Puntaje para mostrar: "+0.4", "-1.2", "M3", "-M2", "1-0", "½-½". */
export function formatScore(score: string): string {
  if (score === '1-0' || score === '0-1' || score === '½-½') return score;
  if (score.startsWith('#')) {
    const m = parseInt(score.slice(1), 10);
    return m < 0 ? `-M${-m}` : `M${m}`;
  }
  const n = parseFloat(score);
  if (!Number.isFinite(n)) return score;
  return n > 0 ? `+${n.toFixed(1)}` : n.toFixed(1);
}
