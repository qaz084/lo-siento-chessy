// ─── Conexión con el backend (compartido por "Jugar" y "Aperturas") ──────────

// Por defecto el front habla con /api y Vite lo reenvía al backend (ver
// vite.config.ts). En producción, VITE_API_URL apunta al backend publicado.
import { lang, t } from './i18n';

const RAW_API_URL = import.meta.env.VITE_API_URL || '/api';
const DEFAULT_API_URL = '/api';

function sanitizeApiUrl(url: string): string {
  // Ruta relativa al mismo origen (ej. /api)
  if (/^\/[\w\-/]*$/.test(url)) return url.replace(/\/$/, '') || DEFAULT_API_URL;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return DEFAULT_API_URL;
    return parsed.origin + parsed.pathname.replace(/\/$/, '');
  } catch { return DEFAULT_API_URL; }
}

export const API_URL = sanitizeApiUrl(RAW_API_URL);

/** URL del WebSocket de partidas online (ws:// o wss:// según la página). */
export function onlineSocketUrl(): string {
  const base = new URL(API_URL, window.location.href);
  base.protocol = base.protocol === 'https:' ? 'wss:' : 'ws:';
  base.pathname = base.pathname.replace(/\/$/, '') + '/ws';
  return base.toString();
}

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
      body: JSON.stringify({ ...body, lang: lang.get() }),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      console.error('[chat] HTTP', res.status, data?.error);
      return (res.status === 503 || res.status === 429) && typeof data?.error === 'string'
        ? data.error
        : t('chat.error.generic');
    }
    return typeof data?.answer === 'string' && data.answer.length > 0
      ? data.answer : t('chat.error.noAnswer');
  } catch (err) {
    console.error('[chat]', err);
    return t('chat.error.offline');
  }
}
