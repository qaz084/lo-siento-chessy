// ─── Conexión con el backend (compartido por "Jugar" y "Aperturas") ──────────

const RAW_API_URL = import.meta.env.VITE_API_URL ?? 'http://localhost:3000';

function sanitizeApiUrl(url: string): string {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return 'http://localhost:3000';
    return parsed.origin + parsed.pathname.replace(/\/$/, '');
  } catch { return 'http://localhost:3000'; }
}

export const API_URL = sanitizeApiUrl(RAW_API_URL);

export type Color = 'w' | 'b';

export interface ChatMessage { role: 'user' | 'coach'; text: string; }

/** Limpia la pregunta del usuario: largo máximo y sin caracteres de control. */
export function sanitizeQuestion(q: string): string {
  // eslint-disable-next-line no-control-regex
  return q.trim().slice(0, 500).replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '');
}

/**
 * Pregunta al coach por /chat. Siempre devuelve un texto para mostrar en el
 * chat: la respuesta, o un mensaje de error entendible (nunca "HTTP 500").
 */
export async function askCoach(body: Record<string, unknown>): Promise<string> {
  try {
    const res = await fetch(`${API_URL}/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      console.error('[chat] HTTP', res.status, data?.error);
      return (res.status === 503 || res.status === 429) && typeof data?.error === 'string'
        ? data.error
        : 'No pude responder ahora mismo. Probá de nuevo en unos segundos.';
    }
    return typeof data?.answer === 'string' && data.answer.length > 0
      ? data.answer : 'El entrenador no respondió.';
  } catch (err) {
    console.error('[chat]', err);
    return 'No hay conexión con el servidor. Revisá que el backend esté corriendo.';
  }
}
