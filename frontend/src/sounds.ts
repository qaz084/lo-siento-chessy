// ─── Sonidos del tablero ────────────────────────────────────────────────────
//
// Se sintetizan con Web Audio (sin archivos): un "toc" de pieza de madera
// apoyada en el tablero, con variantes para captura, jaque, enroque y
// coronación. El AudioContext se crea recién en el primer sonido, que siempre
// llega después de una interacción del usuario (los navegadores lo exigen).
import { useSyncExternalStore } from 'react';
import { Chess } from 'chess.js';

export type MoveSound = 'move' | 'capture' | 'check' | 'castle' | 'promote';

const STORAGE_KEY = 'chess-sound';
let enabled = (() => {
  try { return localStorage.getItem(STORAGE_KEY) !== 'off'; } catch { return true; }
})();
const listeners = new Set<() => void>();

export function setSoundEnabled(on: boolean) {
  enabled = on;
  try { localStorage.setItem(STORAGE_KEY, on ? 'on' : 'off'); } catch { /* modo privado */ }
  listeners.forEach(l => l());
}

/** Estado del sonido (activado o no), compartido entre componentes. */
export function useSoundEnabled(): [boolean, (on: boolean) => void] {
  const on = useSyncExternalStore(
    cb => { listeners.add(cb); return () => listeners.delete(cb); },
    () => enabled,
  );
  return [on, setSoundEnabled];
}

let ctx: AudioContext | null = null;
let noise: AudioBuffer | null = null;

function audio(): AudioContext | null {
  if (!ctx) {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    // Ruido blanco corto, reutilizado para el golpe de cada pieza
    noise = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.1), ctx.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  }
  if (ctx.state === 'suspended') void ctx.resume();
  return ctx;
}

/** Un golpe de madera: chasquido filtrado + cuerpo grave que cae rápido. */
function knock(ac: AudioContext, t: number, { freq = 1700, body = 170, gain = 0.5 } = {}) {
  const out = ac.createGain();
  out.connect(ac.destination);

  // Chasquido: ruido por un pasabanda, decae en ~40 ms
  const src = ac.createBufferSource();
  src.buffer = noise;
  const bp = ac.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.value = freq;
  bp.Q.value = 1.2;
  const ng = ac.createGain();
  ng.gain.setValueAtTime(gain, t);
  ng.gain.exponentialRampToValueAtTime(0.001, t + 0.04);
  src.connect(bp).connect(ng).connect(out);
  src.start(t);
  src.stop(t + 0.06);

  // Cuerpo: senoidal grave que baja de tono (la "madera")
  const osc = ac.createOscillator();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(body, t);
  osc.frequency.exponentialRampToValueAtTime(body * 0.6, t + 0.08);
  const og = ac.createGain();
  og.gain.setValueAtTime(gain * 0.9, t);
  og.gain.exponentialRampToValueAtTime(0.001, t + 0.09);
  osc.connect(og).connect(out);
  osc.start(t);
  osc.stop(t + 0.1);
}

/** Tono corto (aviso de jaque o coronación). */
function tone(ac: AudioContext, t: number, from: number, to: number, dur: number, gain = 0.12) {
  const osc = ac.createOscillator();
  osc.type = 'triangle';
  osc.frequency.setValueAtTime(from, t);
  osc.frequency.linearRampToValueAtTime(to, t + dur);
  const g = ac.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  osc.connect(g).connect(ac.destination);
  osc.start(t);
  osc.stop(t + dur + 0.02);
}

export function playMoveSound(kind: MoveSound) {
  if (!enabled) return;
  const ac = audio();
  if (!ac) return;
  const t = ac.currentTime + 0.005;
  switch (kind) {
    case 'move':
      knock(ac, t);
      break;
    case 'capture':
      // Más seco y fuerte: dos golpes casi juntos (la pieza que sale y la que entra)
      knock(ac, t, { freq: 2600, body: 220, gain: 0.6 });
      knock(ac, t + 0.025, { freq: 1500, body: 150, gain: 0.45 });
      break;
    case 'castle':
      knock(ac, t);
      knock(ac, t + 0.11, { freq: 1500, body: 150 });
      break;
    case 'check':
      knock(ac, t);
      tone(ac, t + 0.02, 880, 880, 0.16);
      break;
    case 'promote':
      knock(ac, t);
      tone(ac, t + 0.03, 660, 990, 0.2);
      break;
  }
}

const placement = (fen: string) => fen.split(' ')[0];

/**
 * Qué sonido corresponde al pasar de `prevFen` a `fen`: busca la jugada legal
 * que lleva de una a otra (o la inversa, al retroceder en la lista de
 * jugadas). Si no hay una sola jugada entre las dos (saltos, reinicio), null.
 */
export function soundForTransition(prevFen: string, fen: string): MoveSound | null {
  if (placement(prevFen) === placement(fen)) return null;
  const find = (fromFen: string, toFen: string) => {
    try {
      const g = new Chess(fromFen);
      for (const m of g.moves({ verbose: true })) {
        g.move(m);
        const hit = placement(g.fen()) === placement(toFen);
        const check = g.inCheck();
        g.undo();
        if (hit) return { m, check };
      }
    } catch { /* FEN inválido */ }
    return null;
  };
  const found = find(prevFen, fen) ?? find(fen, prevFen);
  if (!found) return null;
  const { m, check } = found;
  if (check) return 'check';
  if (m.promotion) return 'promote';
  if (m.captured) return 'capture';
  if (m.flags.includes('k') || m.flags.includes('q')) return 'castle';
  return 'move';
}
