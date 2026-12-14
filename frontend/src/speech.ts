// ─── Voz del coach (texto a voz) ─────────────────────────────────────────────
//
// La app habla a través de un SpeechProvider: hoy, la Web Speech API del
// navegador (sin dependencias ni servidor). Si mañana se usa otra voz (una
// API en la nube, por ejemplo), alcanza con otra implementación.
//
// Apagada por defecto. Lee en voz alta solo lo que se pide con el botón ▶,
// salvo las reacciones cortas del coach, que se leen solas si así se eligió.
// Se corta al mover, al cambiar de sección o de idioma, y con Escape.
import { createPref, createStore } from './store.ts';
import { LOCALE, lang, type Lang } from './i18n';
import { sanInTextToWords } from './speakMove';
import { coachInfo } from './coaches';

export interface VoiceParams {
  /** Tono: 0 a 2 (1 = normal). */
  pitch: number;
  /** Velocidad: 0.1 a 10 (1 = normal). */
  rate: number;
}

export interface SpeechProvider {
  /** ¿Se puede hablar en este navegador? Si no, la opción ni se muestra. */
  readonly supported: boolean;
  /** Habla `text` (cortando lo anterior). `onEnd` se llama al terminar o al cortarse. */
  speak(text: string, opts: VoiceParams & { lang: Lang }, onEnd?: () => void): void;
  cancel(): void;
}

/** Una voz con nombre e idioma (lo que importa de SpeechSynthesisVoice). */
export interface VoiceLike { lang: string; localService?: boolean; default?: boolean; }

/**
 * La mejor voz para el idioma: primero la del país exacto (es-AR, pt-BR),
 * después cualquiera del idioma (es-ES, es-MX…). Entre iguales, una local
 * (funciona sin conexión) antes que una de la nube. null = la del sistema.
 */
export function pickVoice<V extends VoiceLike>(voices: readonly V[], l: Lang): V | null {
  const locale = LOCALE[l].toLowerCase();
  const norm = (v: V) => v.lang.replace('_', '-').toLowerCase();
  const rank = (v: V) => {
    const vl = norm(v);
    if (vl === locale) return 0;
    if (vl === l || vl.startsWith(`${l}-`)) return 1;
    return -1;
  };
  let best: V | null = null;
  let bestScore = Infinity;
  for (const v of voices) {
    const r = rank(v);
    if (r < 0) continue;
    const score = r * 4 + (v.localService ? 0 : 2) + (v.default ? 0 : 1);
    if (score < bestScore) { best = v; bestScore = score; }
  }
  return best;
}

class WebSpeechProvider implements SpeechProvider {
  readonly supported: boolean;
  private voices: SpeechSynthesisVoice[] = [];

  constructor() {
    this.supported = typeof window !== 'undefined'
      && 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined';
    if (!this.supported) return;
    // Las voces llegan tarde (Chrome las carga después): se vuelven a leer con voiceschanged
    const load = () => { this.voices = window.speechSynthesis.getVoices(); };
    load();
    window.speechSynthesis.addEventListener?.('voiceschanged', load);
  }

  speak(text: string, opts: VoiceParams & { lang: Lang }, onEnd?: () => void) {
    if (!this.supported) return;
    const synth = window.speechSynthesis;
    synth.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = LOCALE[opts.lang];
    const voice = pickVoice(this.voices, opts.lang);
    if (voice) u.voice = voice;
    u.pitch = opts.pitch;
    u.rate = opts.rate;
    if (onEnd) { u.onend = onEnd; u.onerror = onEnd; }
    synth.speak(u);
  }

  cancel() {
    if (this.supported) window.speechSynthesis.cancel();
  }
}

export const speech: SpeechProvider = new WebSpeechProvider();

// ─── Preferencias ─────────────────────────────────────────────────────────────
export type OnOff = 'on' | 'off';
export const coachVoice = createPref<OnOff>('chessy.a11y.coachVoice', 'off', ['on', 'off']);
export const useCoachVoice = () => coachVoice.use();
/** Leer solas las reacciones cortas (con la voz prendida). */
export const autoRead = createPref<OnOff>('chessy.a11y.coachAutoRead', 'on', ['on', 'off']);
export const useAutoRead = () => autoRead.use();

/** ¿Mostrar los botones de voz? (soportada y prendida) */
export const useVoiceOn = () => coachVoice.use()[0] === 'on' && speech.supported;

// ─── Qué se está leyendo ─────────────────────────────────────────────────────
/** Clave de lo que suena ahora (para que su botón muestre "Detener"). */
export const speakingKey = createStore<string | null>(null);
export const useSpeakingKey = () => speakingKey.use()[0];
let turn = 0;

/**
 * Lee un texto del coach con su voz, en el idioma elegido. Las jugadas en
 * notación (Nf3, exd5, O-O) se leen en palabras.
 */
export function speakCoach(text: string, coachId: string, key: string): void {
  if (!speech.supported || coachVoice.get() !== 'on' || !text.trim()) return;
  const mine = ++turn;
  speakingKey.set(key);
  speech.speak(sanInTextToWords(text), { lang: lang.get(), ...coachInfo(coachId).voice }, () => {
    if (turn === mine) speakingKey.set(null);
  });
}

/** Corta lo que se esté leyendo. */
export function stopSpeech(): void {
  if (!speech.supported) return;
  turn++;
  speech.cancel();
  speakingKey.set(null);
}

/** Botón ▶/■: lee el texto o, si ya suena, lo corta. */
export function toggleSpeech(text: string, coachId: string, key: string): void {
  if (speakingKey.get() === key) stopSpeech();
  else speakCoach(text, coachId, key);
}

if (speech.supported) {
  // Apagar la voz o cambiar de idioma corta lo que suena
  coachVoice.subscribe(() => { if (coachVoice.get() === 'off') stopSpeech(); });
  lang.subscribe(stopSpeech);
  // Escape la corta en cualquier pantalla (sin frenar lo demás que haga Escape)
  window.addEventListener('keydown', e => { if (e.key === 'Escape' && speakingKey.get()) stopSpeech(); });
}
