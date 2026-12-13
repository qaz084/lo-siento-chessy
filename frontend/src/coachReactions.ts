// ─── Reacciones instantáneas del coach ───────────────────────────────────────
//
// Frases cortas (≤ 140 caracteres) para el globo de CoachPresence. Salen al
// instante, sin LLM: dependen solo de la clase de la jugada (moveClassify.ts).
// El texto largo del coach (LLM) llega después y queda en el panel lateral.
import type { PieceSymbol } from 'chess.js';
import type { CoachId } from './coaches';
import type { LiveMoveResult } from './moveClassify';

export type LiveClass = LiveMoveResult['cls'];
export type CoachMood = 'neutral' | 'contento' | 'sorprendido' | 'preocupado' | 'horrorizado';

export const MOOD_OF: Record<LiveClass, CoachMood> = {
  brilliant: 'sorprendido', great: 'sorprendido',
  best: 'contento', excellent: 'contento',
  good: 'neutral',
  inaccuracy: 'preocupado', mistake: 'preocupado',
  blunder: 'horrorizado',
};

interface CoachLines {
  /** Antes de la primera jugada. */
  idle: string[];
  byClass: Record<LiveClass, string[]>;
  /** Error que deja una pieza colgada: {pieza} = "la dama", "una torre"… */
  loses: string[];
  win: string[];
  loss: string[];
  draw: string[];
}

const LINES: Record<CoachId, CoachLines> = {
  estratega: {
    idle: ['Tranqui, hacé tu jugada. Yo miro la estructura.', 'Pensá en un plan, no solo en la próxima jugada.'],
    byClass: {
      brilliant: ['¡¿Entregaste material y funciona?! Eso es ver lejos.', 'Sacrificio con fundamento. Me sacaste una sonrisa.', '¡Brillante! Eso no se le ocurre a cualquiera.'],
      great: ['Era la única que sostenía todo. Muy bien visto.', 'Esa no era fácil de encontrar. Bien ahí.', '¡Justo la que pedía la posición!'],
      best: ['Exacto. Es la que yo hubiera jugado.', 'Limpia y precisa. Así se construye una ventaja.', 'La mejor. Seguí así.'],
      excellent: ['Muy buena, sólida y sin riesgos.', 'Bien jugado: casi tan buena como la mejor.', 'Prolija. Mantenés todo bajo control.'],
      good: ['Se puede jugar. Había algo un poco mejor.', 'Correcta, aunque la posición daba para más.', 'Está bien, pero pensá en tu plan.'],
      inaccuracy: ['Mmm, se escapó un poquito de ventaja.', 'No es grave, pero había algo más preciso.', 'Ojo, esa afloja un poco la posición.'],
      mistake: ['Ojo, eso complica la posición.', 'Esa cuesta. Revisá qué amenaza el rival.', 'Uy, ahí se perdió terreno.'],
      blunder: ['¡Uy! Eso es un error grave.', '¡No, no! Eso cambia la partida.', 'Error grave. Respirá y mirá qué dejaste colgado.'],
    },
    loses: ['¡Uy! Eso regala {pieza}.', '¡Cuidado! Ahí queda colgada {pieza}.'],
    win: ['¡Ganaste! Partida bien construida.', 'Victoria. Ahora revisemos qué funcionó.'],
    loss: ['Esta se perdió. Revisémosla juntos.', 'Perder también enseña. Vamos a la revisión.'],
    draw: ['Tablas. Partida equilibrada.', 'Nadie pudo romper. Tablas.'],
  },
  tactico: {
    idle: ['Buscá jaques, capturas y amenazas. Siempre.', 'Dale, que las tácticas no esperan.'],
    byClass: {
      brilliant: ['¡¡SACRIFICIO!! Así me gusta.', '¡Qué golpe! Lo calculaste todo.', '¡Fuegos artificiales! Brillante.'],
      great: ['¡Esa era la única! Bien calculado.', 'Encontraste la jugada forzada. ¡Bien!', '¡Precisión táctica pura!'],
      best: ['¡Esa! Directo al objetivo.', 'La mejor. Rápido y certero.', 'Bien calculado.'],
      excellent: ['Buena, mantenés la iniciativa.', 'Sólida. Seguí presionando.', 'Bien, el ataque sigue vivo.'],
      good: ['Ok, pero había algo más filoso.', 'Jugable. ¿Viste las capturas?', 'Está bien, aunque podías apretar más.'],
      inaccuracy: ['Mmm, perdiste un tiempo.', 'Esa no aprieta. Buscá jugadas forzadas.', 'Se te escapó un poco de iniciativa.'],
      mistake: ['¡Ojo! Le diste una táctica al rival.', 'Esa deja algo flojo. Revisá las capturas.', 'Uh, el rival tiene un golpe ahí.'],
      blunder: ['¡Uyyy! Eso es un error grave.', '¡No! Ahí hay una táctica en contra.', '¡Pará! Eso se pierde feo.'],
    },
    loses: ['¡Uy! Eso regala {pieza}.', '¡Se te cuelga {pieza}!'],
    win: ['¡Ganaste! ¡Qué ataque!', '¡Victoria! Lo cerraste bien.'],
    loss: ['Perdiste. Veamos qué táctica se escapó.', 'Esta no. Vamos a revisar los golpes.'],
    draw: ['Tablas. Faltó un golpe final.', 'Tablas. Ninguno encontró el remate.'],
  },
  clasico: {
    idle: ['Desarrollo, centro y enroque. Lo de siempre.', 'Jugá limpio y preciso. Te miro.'],
    byClass: {
      brilliant: ['¡Brillante! Y además correcta.', 'Un sacrificio de manual. ¡Bravo!', '¡Qué jugada! Precisión total.'],
      great: ['La única jugada buena. Muy bien.', 'Exactitud de maestro. Bien.', 'Esa era difícil. Bien encontrada.'],
      best: ['Precisa. Como en los libros.', 'La mejor. Nada que corregir.', 'Exacta. Así se juega.'],
      excellent: ['Muy buena. Prolija y correcta.', 'Sólida. Muy bien.', 'Buena elección.'],
      good: ['Correcta, pero había algo más preciso.', 'Se puede jugar. Buscá la exactitud.', 'Está bien. Hay mejores.'],
      inaccuracy: ['Una imprecisión. Nada grave.', 'Mmm, había algo más exacto.', 'Se fue un poquito de ventaja.'],
      mistake: ['Eso es un error. Revisá la posición.', 'Ojo, esa jugada debilita.', 'Así se complica la partida.'],
      blunder: ['¡Error grave! Mirá bien el tablero.', '¡Uy! Eso no se juega.', 'Error grave. Revisemos qué pasó.'],
    },
    loses: ['¡Uy! Eso regala {pieza}.', '¡Cuidado, {pieza} queda sin defensa!'],
    win: ['Ganaste. Partida prolija.', '¡Victoria! Bien jugado.'],
    loss: ['Se perdió. A revisar con calma.', 'Derrota. Veamos dónde se torció.'],
    draw: ['Tablas. Resultado justo.', 'Tablas. Bien defendido.'],
  },
  tormenta: {
    idle: ['¡Dale! Atacá, que el rey rival tiembla.', 'Iniciativa ante todo. ¡Mové!'],
    byClass: {
      brilliant: ['¡¡SÍ!! ¡Eso es ajedrez de verdad!', '¡Sacrificio y ataque! ¡Me encanta!', '¡Tormenta total! Brillante.'],
      great: ['¡La única! ¡Bien ahí!', '¡Esa sostiene todo! ¡Bravo!', '¡Encontraste el camino!'],
      best: ['¡Esa! Seguí atacando.', '¡La mejor! El rival está en problemas.', '¡Bien! Presión y más presión.'],
      excellent: ['Buena. Mantené la iniciativa.', 'Bien, seguí empujando.', 'Sólida. ¡Ahora a atacar!'],
      good: ['Ok, pero ¿y el ataque?', 'Jugable. Le faltó energía.', 'Bien, pero podías ser más agresivo.'],
      inaccuracy: ['Mmm, esa le da aire al rival.', 'Perdiste un poco de impulso.', 'No dejes que respire.'],
      mistake: ['¡Ojo! Le diste contrajuego.', '¡Eso frena el ataque!', 'Uy, ahora el rival te ataca a vos.'],
      blunder: ['¡NOOO! ¡Error grave!', '¡Uy, uy, uy! Eso no.', '¡Pará! Eso se pierde todo.'],
    },
    loses: ['¡Uy! Eso regala {pieza}.', '¡NO! ¡Se cuelga {pieza}!'],
    win: ['¡GANASTE! ¡Qué tormenta!', '¡Victoria! Atacaste sin miedo.'],
    loss: ['Perdiste. ¡La próxima atacamos mejor!', 'Derrota. Revisemos y volvemos.'],
    draw: ['Tablas. ¡Faltó remate!', 'Tablas. ¡Había que arriesgar!'],
  },
  boa: {
    idle: ['Paciencia. Primero, que el rival no tenga jugadas.', 'Pensá qué quiere el rival antes de mover.'],
    byClass: {
      brilliant: ['Brillante. Y con la posición bajo control.', 'Un sacrificio que asfixia. Muy bien.', 'Eso no lo esperaba nadie. Bien.'],
      great: ['La única jugada. La encontraste.', 'Precisa. Así se aprieta.', 'Bien visto: era la única.'],
      best: ['La mejor. Le quitás el aire.', 'Exacta. Paciencia y precisión.', 'Bien. El rival se queda sin jugadas.'],
      excellent: ['Buena. Todo bajo control.', 'Sólida. Sin dar contrajuego.', 'Bien, sin apuro.'],
      good: ['Se puede jugar. Había algo más restrictivo.', 'Correcta. Pensá qué quiere el rival.', 'Está bien. ¿Y la profilaxis?'],
      inaccuracy: ['Mmm, le diste un poco de aire.', 'Una imprecisión. Paciencia.', 'Esa le deja una casilla al rival.'],
      mistake: ['Ojo, eso le da contrajuego.', 'Error. ¿Qué amenaza el rival?', 'Ahí se aflojó la presión.'],
      blunder: ['Uy. Error grave.', '¡Cuidado! Eso se pierde.', 'Error grave. Antes de mover, mirá su respuesta.'],
    },
    loses: ['Uy. Eso regala {pieza}.', 'Ahí queda colgada {pieza}.'],
    win: ['Ganaste. Lo ahogaste de a poco.', 'Victoria. Paciencia premiada.'],
    loss: ['Perdiste. Revisemos sin apuro.', 'Derrota. Veamos qué se le escapó.'],
    draw: ['Tablas. Sin riesgos.', 'Tablas. Bien sostenido.'],
  },
  purista: {
    idle: ['Simple y natural. Jugá lo que pide la posición.', 'Sin trucos. Hacé tu jugada.'],
    byClass: {
      brilliant: ['Brillante, y además simple de explicar.', '¡Qué jugada! Natural y fuerte.', 'Brillante. Así de fácil parece.'],
      great: ['La única. Y la viste. Bien.', 'Exacta. Así de simple.', 'Bien encontrada.'],
      best: ['Natural y la mejor. Así se juega.', 'Simple y correcta.', 'La mejor. Sin complicaciones.'],
      excellent: ['Buena. Clara y sólida.', 'Muy bien. Simple.', 'Correcta y limpia.'],
      good: ['Se puede jugar. Había algo más natural.', 'Correcta, pero complicás de más.', 'Está bien. Simplificá.'],
      inaccuracy: ['Una imprecisión. Buscá lo simple.', 'Mmm, complicaste un poco.', 'Había algo más natural.'],
      mistake: ['Error. Volvé a lo simple.', 'Ojo, eso debilita.', 'Así se complica sin necesidad.'],
      blunder: ['Uy. Error grave.', 'Eso no. Mirá bien el tablero.', 'Error grave. Simple: revisá qué queda colgado.'],
    },
    loses: ['Uy. Eso regala {pieza}.', 'Ahí se pierde {pieza}.'],
    win: ['Ganaste. Simple y efectivo.', 'Victoria. Bien jugado.'],
    loss: ['Perdiste. Lo revisamos con calma.', 'Derrota. Veamos qué faltó.'],
    draw: ['Tablas. Partida limpia.', 'Tablas. Nada que reprochar.'],
  },
};

const PIECE_NAME: Record<PieceSymbol, string> = {
  q: 'la dama', r: 'una torre', b: 'un alfil', n: 'un caballo', p: 'un peón', k: 'el rey',
};

const pick = (list: string[]) => list[Math.floor(Math.random() * list.length)];

/**
 * Frase para la jugada recién hecha. Si fue un error que deja una pieza
 * colgada (no un peón), la frase nombra la pieza: los errores van primero.
 */
export function reactionFor(coach: CoachId, cls: LiveClass, lost: PieceSymbol | null = null): string {
  const lines = LINES[coach];
  if ((cls === 'blunder' || cls === 'mistake') && lost && lost !== 'p' && lost !== 'k') {
    return pick(lines.loses).replace('{pieza}', PIECE_NAME[lost]);
  }
  return pick(lines.byClass[cls]);
}

/** Frases estables (misma partida → misma frase): se eligen por `seed`, no al azar. */
export const idleLine = (coach: CoachId, seed = 0) => LINES[coach].idle[seed % LINES[coach].idle.length];
export const resultLine = (coach: CoachId, r: 'win' | 'loss' | 'draw', seed = 0) => LINES[coach][r][seed % LINES[coach][r].length];

/** Todas las frases (para el test de largo). */
export const ALL_LINES = Object.values(LINES).flatMap(l => [
  ...l.idle, ...Object.values(l.byClass).flat(), ...l.loses, ...l.win, ...l.loss, ...l.draw,
]);
