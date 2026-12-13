// ─── Variantes del rival para cada apertura ──────────────────────────────────
//
// Cada variante comparte las primeras `from` jugadas de la línea principal y
// en la jugada `from` (siempre del rival) se desvía. En Practicar, con "Al
// azar", el rival elige una de estas (o la principal) y tenés que saber
// responder. Las jugadas están en SAN y se validan con chess.js.

import { Chess, type Square } from 'chess.js';
import type { Color } from './api';
import { OPENINGS, type Opening, type OpeningMove } from './openings';

export interface RivalLine {
  id: string;
  name: string;
  /** Jugadas de la línea principal que comparte antes de desviarse. */
  from: number;
  moves: OpeningMove[];
  plans: string[];
}

const m = (san: string, explanation: string): OpeningMove => ({ san, explanation });

export const RIVAL_LINES: Record<string, RivalLine[]> = {
  italiana: [{
    id: 'dos-caballos', name: 'Dos Caballos (3...Nf6)', from: 5,
    moves: [
      m('Nf6', 'En vez de ...Bc5, negras atacan e4 enseguida: es la Defensa de los Dos Caballos.'),
      m('d3', 'Defendés e4 con calma. Ng5 es más agudo, pero d3 te deja en el mismo esquema tranquilo de la línea principal.'),
      m('Be7', 'Negras eligen un desarrollo sólido: el alfil está más pasivo que en c5, pero no lo podés atacar ganando tiempo.'),
      m('O-O', 'Enrocás: igual que en la Italiana, primero el rey a salvo.'),
      m('O-O', 'Negras también enrocan.'),
      m('Re1', 'La torre sostiene e4 y libera f1 para la maniobra del caballo d2–f1–g3.'),
      m('d6', 'Negras refuerzan e5 y abren paso al alfil de c8.'),
      m('c3', 'Preparás d4 y le das a tu alfil la retirada a c2: ya estás en la estructura que conocés.'),
    ],
    plans: [
      'Mismo plan que en la Italiana: Nbd2–f1–g3 y h3 antes de pensar en d4.',
      'Con el alfil negro en e7 (y no en c5), f2 está más tranquilo: podés preparar d4 sin miedo a golpes sobre f2.',
      'Si negras juegan ...Na5 para cambiar tu alfil, retiralo a c2 y conservalo.',
    ],
  }],

  espanola: [{
    id: 'berlinesa', name: 'Berlinesa (3...Nf6)', from: 5,
    moves: [
      m('Nf6', 'En vez de ...a6, negras atacan e4 enseguida: es la Defensa Berlinesa, famosa por lo sólida.'),
      m('O-O', 'Enrocás sin defender e4: si negras lo toman, lo recuperás abriendo el centro.'),
      m('Nxe4', 'Negras aceptan el peón: es la línea principal de la Berlinesa.'),
      m('d4', 'Abrís el centro: amenazás avanzar a d5 y tu torre va a llegar a la columna e.'),
      m('Nd6', 'El caballo se retira atacando tu alfil de b5.'),
      m('Bxc6', 'Cambiás el alfil antes de que lo echen y le dejás a negras peones doblados.'),
      m('dxc6', 'Negras capturan hacia el centro para abrir líneas a sus alfiles.'),
      m('dxe5', 'Ganás espacio y echás al caballo de d6.'),
      m('Nf5', 'El caballo se va a f5, donde mira d4 y está seguro. Ahora se cambian las damas.'),
      m('Qxd8+', 'Cambiás damas: es el famoso final de la Berlinesa. Tu ventaja es la mayoría de peones sana en el flanco de rey.'),
      m('Kxd8', 'Negras pierden el enroque, pero sin damas el rey en el centro no corre peligro, y tienen la pareja de alfiles.'),
    ],
    plans: [
      'Avanzá tu mayoría del flanco de rey (h3, Nc3, más adelante f4–f5) para crear un peón pasado.',
      'Llevá un caballo a e4 o g5 y apuntá a las casillas débiles de negras (f7, e6).',
      'Negras tienen la pareja de alfiles: no abras el juego sin motivo y buscá cambiar uno de ellos.',
    ],
  }],

  'gambito-dama': [
    {
      id: 'eslava', name: 'Eslava (2...c6)', from: 3,
      moves: [
        m('c6', 'En vez de ...e6, negras defienden d5 con el peón c: es la Defensa Eslava. Así el alfil de c8 no queda encerrado.'),
        m('Nf3', 'Desarrollás y controlás e5, sin comprometerte todavía.'),
        m('Nf6', 'Negras desarrollan y controlan e4.'),
        m('Nc3', 'Otra pieza al centro: presionás d5.'),
        m('dxc4', 'Negras toman el peón de c4 con la idea de sostenerlo con ...b5.'),
        m('a4', 'Frenás ...b5: así el peón de c4 queda sin apoyo y lo vas a recuperar.'),
        m('Bf5', 'Negras sacan el alfil antes de jugar ...e6: es la gran ventaja de la Eslava.'),
        m('e3', 'Abrís la diagonal de tu alfil de f1 para recuperar c4.'),
        m('e6', 'Negras completan una estructura muy sólida.'),
        m('Bxc4', 'Recuperás el peón y desarrollás a la vez.'),
        m('Bb4', 'El alfil clava tu caballo de c3 y vigila e4.'),
        m('O-O', 'Enrocás: tenés más centro y buen desarrollo.'),
      ],
      plans: [
        'Prepará e4 (con Qe2, Nh4 o Rd1): es la ruptura que le da sentido a tu centro.',
        'Nh4 caza al alfil de f5: la pareja de alfiles es una ventaja que dura.',
        'La casilla b5 quedó para vos (por a4): un caballo ahí molesta mucho.',
      ],
    },
    {
      id: 'aceptado', name: 'Gambito aceptado (2...dxc4)', from: 3,
      moves: [
        m('dxc4', 'Negras toman el peón. No pretenden conservarlo: buscan liberar su juego y presionar tu centro.'),
        m('Nf3', 'Desarrollás antes de recuperar el peón y le quitás e5 a negras.'),
        m('Nf6', 'Negras desarrollan e impiden un e4 rápido.'),
        m('e3', 'Abrís la diagonal del alfil para recuperar c4.'),
        m('e6', 'Negras abren su alfil de f8.'),
        m('Bxc4', 'Recuperás el peón con el alfil ya desarrollado.'),
        m('c5', 'Negras atacan tu centro: es la reacción típica en el Gambito aceptado.'),
        m('O-O', 'Enrocás primero: antes de decidir qué hacer con d4, tu rey queda seguro.'),
        m('a6', 'Negras preparan ...b5 para echar a tu alfil y desarrollar el suyo en b7.'),
      ],
      plans: [
        'Qe2 y Rd1 preparan d5 o e4: si el centro se abre, tus piezas están mejor ubicadas.',
        'Si negras cambian en d4 y te queda un peón aislado, jugá activo: Bd3, Qe2, Rd1 y el avance d4–d5 en el momento justo.',
        'a4 frena ...b5 si querés conservar el alfil en c4.',
      ],
    },
  ],

  londres: [{
    id: 'india', name: 'Esquema indio (1...Nf6 y ...g6)', from: 1,
    moves: [
      m('Nf6', 'Negras empiezan con el caballo y no se comprometen con ...d5.'),
      m('Bf4', 'El Londres es un sistema: sacás el alfil antes de jugar e3, contra casi cualquier cosa.'),
      m('g6', 'Negras eligen un esquema de India de rey: el alfil va a g7.'),
      m('e3', 'Armás tu estructura de siempre: peones en c3, d4 y e3.'),
      m('Bg7', 'El alfil negro presiona tu centro desde lejos.'),
      m('Nf3', 'Desarrollás y controlás e5.'),
      m('O-O', 'Negras enrocan.'),
      m('Be2', 'Desarrollo modesto: en e2 el alfil está seguro y no queda expuesto cuando negras jueguen ...e5.'),
      m('d6', 'Negras preparan ...e5 o ...c5.'),
      m('h3', 'Le das a tu alfil de f4 la retirada a h2 por si negras juegan ...Nh5 para cambiarlo.'),
    ],
    plans: [
      'O-O, c3 y Nbd2: completá el desarrollo antes de buscar acción.',
      'Si negras rompen con ...e5, dxe5 te deja la columna d y la casilla d5.',
      'Si juegan ...c5, c3 sostiene d4 y Qb3 presiona b7.',
    ],
  }],

  najdorf: [
    {
      id: 'alapin', name: 'Alapin (2.c3)', from: 2,
      moves: [
        m('c3', 'Blancas preparan d4 para retomar con peón y evitar la Siciliana abierta.'),
        m('Nf6', 'Atacás e4 enseguida: blancas tienen que decidir qué hacer con él antes de jugar d4.'),
        m('e5', 'Blancas avanzan y echan a tu caballo, ganando espacio.'),
        m('Nd5', 'El caballo se centraliza. En d5 está firme: blancas no lo pueden echar con c4 porque su peón está en c3.'),
        m('d4', 'Blancas arman el centro.'),
        m('cxd4', 'Cambiás antes de que c3 y d4 formen una cadena.'),
        m('Nf3', 'Blancas desarrollan antes de recapturar.'),
        m('Nc6', 'Desarrollás y presionás d4 y e5.'),
        m('cxd4', 'Blancas recapturan: centro amplio.'),
        m('d6', 'Atacás e5: el centro de blancas es grande pero frágil.'),
      ],
      plans: [
        'Presioná e5 y d4: ...dxe5, ...Bg4 y ...e6 son las ideas típicas.',
        'Tu caballo de d5 es una gran pieza: no lo cambies sin necesidad.',
        'Si blancas juegan Bc4, ...Nb6 echa al alfil ganando tiempo.',
      ],
    },
    {
      id: 'moscu', name: 'Moscú (3.Bb5+)', from: 4,
      moves: [
        m('Bb5+', 'Blancas evitan la Siciliana abierta: dan jaque para cambiar alfiles y jugar sin riesgos.'),
        m('Bd7', 'Tapás con el alfil: después del cambio tus piezas quedan armónicas.'),
        m('Bxd7+', 'Blancas cambian alfiles.'),
        m('Qxd7', 'Recapturás con la dama: el caballo de b8 queda libre para ir a c6.'),
        m('O-O', 'Blancas enrocan.'),
        m('Nc6', 'Desarrollás y controlás d4.'),
        m('c3', 'Blancas preparan d4.'),
        m('Nf6', 'Atacás e4.'),
        m('Re1', 'Blancas defienden e4 con la torre.'),
        m('e6', 'Preparás ...d5 y abrís el alfil de f8.'),
        m('d4', 'Blancas rompen en el centro.'),
        m('cxd4', 'Cambiás para no dejarles un centro grande.'),
        m('cxd4', 'Blancas recapturan con el peón: centro amplio, pero se puede atacar.'),
        m('d5', 'Golpeás el centro: si e5, tu caballo salta a e4; si exd5, el juego queda igualado.'),
      ],
      plans: [
        'Si blancas juegan e5, ...Ne4 te da un caballo fuerte: sostenelo y completá con ...Be7 y ...O-O.',
        'La columna c es tuya: llevá las torres a c8.',
        'Tus piezas están más coordinadas que en muchas líneas de la Siciliana: igualdad cómoda.',
      ],
    },
    {
      id: 'bg5', name: 'Clásica (6.Bg5)', from: 10,
      moves: [
        m('Bg5', 'En vez de Be3, blancas clavan tu caballo: es la línea más agresiva contra la Najdorf.'),
        m('e6', 'Sostenés el caballo y preparás ...Be7. Con el alfil en g5, ...e5 dejaría d5 sin control.'),
        m('f4', 'Blancas amenazan e5 para desarmar tu flanco de rey.'),
        m('Be7', 'Desclavás el caballo.'),
        m('Qf3', 'Blancas preparan el enroque largo y apoyan e5 y g4.'),
        m('Qc7', 'Tu dama vigila e5 y la columna c.'),
        m('O-O-O', 'Blancas enrocan largo: van a atacar con peones en el flanco de rey.'),
        m('Nbd7', 'Completás el desarrollo: el caballo controla e5 y puede ir a c5 o b6.'),
      ],
      plans: [
        'Contraatacá rápido en el flanco de dama: ...b5–b4 y ...Bb7 contra el rey enrocado largo.',
        'Mantené el control de e5: si blancas lo rompen, tu caballo de f6 sufre.',
        'No te apures a enrocar corto: los peones de blancas van justo hacia g8.',
      ],
    },
  ],

  'caro-kann': [
    {
      id: 'avance', name: 'Avance (3.e5)', from: 4,
      moves: [
        m('e5', 'Blancas ganan espacio y cierran el centro.'),
        m('Bf5', 'Sacás el alfil antes de jugar ...e6: es la ventaja de la Caro-Kann sobre la Francesa.'),
        m('Nf3', 'Blancas desarrollan con calma.'),
        m('e6', 'Cerrás tu estructura: d5 queda bien sostenido.'),
        m('Be2', 'Blancas preparan el enroque.'),
        m('c5', 'La ruptura típica: atacás la base de la cadena de blancas (d4).'),
        m('Be3', 'Blancas defienden d4.'),
        m('cxd4', 'Cambiás en el centro.'),
        m('Nxd4', 'Blancas recapturan con el caballo, que ataca tu alfil de f5.'),
        m('Ne7', 'El caballo va a e7 para pasar a c6 o g6 y sostener d5 y f5.'),
      ],
      plans: [
        '...Nbc6 y ...Ng6: presioná e5 con piezas.',
        'Tu alfil de f5 es tu mejor pieza: llevalo a g6 antes de que lo cambien.',
        'Más adelante, ...f6 ataca el otro extremo de la cadena (e5).',
      ],
    },
    {
      id: 'cambio', name: 'Cambio (3.exd5)', from: 4,
      moves: [
        m('exd5', 'Blancas cambian en el centro: estructura simétrica y juego tranquilo.'),
        m('cxd5', 'Recapturás con el peón c y mantenés un peón en el centro.'),
        m('Bd3', 'Blancas apuntan al flanco de rey y controlan f5.'),
        m('Nc6', 'Desarrollás presionando d4.'),
        m('c3', 'Blancas sostienen d4.'),
        m('Nf6', 'Desarrollás.'),
        m('Bf4', 'Blancas sacan el alfil antes de jugar e3.'),
        m('Bg4', 'Activás tu alfil antes de encerrarlo con ...e6.'),
        m('Qb3', 'Blancas atacan b7 y d5.'),
        m('Qd7', 'Defendés d5. Si la dama blanca toma en b7, pierde tiempo y te abre la columna b para la torre.'),
      ],
      plans: [
        '...e6, ...Bd6 y enroque: desarrollo sólido sin debilidades.',
        'El ataque de minorías (...b5–b4) debilita los peones de blancas en el flanco de dama.',
        'Cambiá el alfil de f4 con ...Bd6: es la mejor pieza de blancas.',
      ],
    },
  ],

  'india-rey': [
    {
      id: 'fianchetto', name: 'Fianchetto (2.Nf3 y g3)', from: 2,
      moves: [
        m('Nf3', 'Blancas posponen c4: van a armar un esquema con fianchetto.'),
        m('g6', 'Seguís con tu esquema: el alfil va a g7.'),
        m('g3', 'Blancas preparan su propio fianchetto.'),
        m('Bg7', 'Tu alfil apunta a la gran diagonal.'),
        m('Bg2', 'Blancas hacen lo mismo.'),
        m('O-O', 'Enrocás.'),
        m('O-O', 'Blancas enrocan.'),
        m('d6', 'Preparás ...e5.'),
        m('c4', 'Ahora sí blancas juegan c4 y ganan espacio.'),
        m('Nbd7', 'El caballo sostiene e5 (en c6 lo echaría un avance d4–d5).'),
        m('Nc3', 'Blancas desarrollan.'),
        m('e5', 'Tu ruptura: luchás por el centro.'),
        m('e4', 'Blancas arman el centro clásico.'),
      ],
      plans: [
        '...c6 y ...Re8 (o ...Qa5): presión en el centro antes de decidir.',
        'Si blancas cambian en e5, tu caballo salta a c5 o e5 con buen juego.',
        '...exd4 seguido de ...Re8 presiona e4.',
      ],
    },
    {
      id: 'samisch', name: 'Sämisch (5.f3)', from: 8,
      moves: [
        m('f3', 'Blancas sostienen e4 con un peón y preparan Be3, Qd2 y enroque largo.'),
        m('O-O', 'Enrocás: con el rey a salvo, vas a romper en el centro.'),
        m('Be3', 'Blancas desarrollan y cubren d4.'),
        m('e5', 'Tu ruptura típica: desafiás d4 igual que en la línea principal.'),
        m('d5', 'Blancas cierran el centro.'),
        m('Nh5', 'El caballo prepara ...f5 y mira f4.'),
        m('Qd2', 'Blancas siguen con su plan: enroque largo.'),
        m('f5', 'La ruptura clave: atacás e4 y abrís la columna f.'),
        m('O-O-O', 'Blancas enrocan largo: los dos van a atacar en flancos opuestos.'),
        m('Nd7', 'Desarrollás y controlás e5 y c5; el caballo de h5 puede volver a f6.'),
      ],
      plans: [
        'Seguí con ...f4 o ...fxe4 según convenga: tu juego está en el flanco de rey.',
        'Con el rey blanco en c1, ...a6 y ...b5 también golpean.',
        'Atento a g4 de blancas, que echa a tu caballo de h5: tené pensada la retirada a f6.',
      ],
    },
  ],

  'nimzo-india': [{
    id: 'clasica', name: 'Clásica (4.Qc2)', from: 6,
    moves: [
      m('Qc2', 'Blancas evitan los peones doblados: si cambiás en c3, recapturan con la dama.'),
      m('O-O', 'Enrocás primero: no hay apuro en decidir.'),
      m('a3', 'Blancas te piden una decisión sobre el alfil.'),
      m('Bxc3+', 'Cambiás: tu plan es dominar las casillas blancas.'),
      m('Qxc3', 'Blancas se quedan con la pareja de alfiles.'),
      m('b6', 'Preparás ...Bb7 para controlar e4.'),
      m('Bg5', 'Blancas clavan tu caballo.'),
      m('Bb7', 'Tu alfil controla e4 y la gran diagonal.'),
      m('f3', 'Blancas preparan e4.'),
      m('h6', 'Le preguntás al alfil: ¿lo cambia o se retira?'),
      m('Bh4', 'Blancas mantienen la clavada.'),
      m('d5', 'Golpeás el centro antes de que llegue e4.'),
    ],
    plans: [
      'Contra la pareja de alfiles, mantené el juego cerrado y buscá casillas fuertes para tus caballos.',
      '...Nbd7 y ...c5 presionan d4.',
      'Si cxd5, elegí con qué recapturar según quieras un juego abierto o cerrado.',
    ],
  }],
};

/** Una línea concreta de una apertura: la principal o una variante del rival. */
export interface LineInfo {
  id: string;          // 'main' o el id de la variante
  name: string;
  from: number;        // jugadas compartidas con la principal (la principal: su largo)
  moves: OpeningMove[];
  plans: string[];
}

export const MAIN_LINE = 'main';

export function linesOf(o: Opening): LineInfo[] {
  return [
    { id: MAIN_LINE, name: 'Línea principal', from: o.moves.length, moves: o.moves, plans: o.plans },
    ...(RIVAL_LINES[o.id] ?? []).map(l => ({
      id: l.id, name: l.name, from: l.from, moves: [...o.moves.slice(0, l.from), ...l.moves], plans: l.plans,
    })),
  ];
}

export function lineOf(o: Opening, lineId: string): LineInfo {
  const all = linesOf(o);
  return all.find(l => l.id === lineId) ?? all[0];
}

/**
 * Dónde se guarda el progreso de una jugada: las jugadas compartidas con la
 * principal cuentan para la principal (así no se repiten al sumar).
 */
export const masteryKey = (openingId: string, line: LineInfo, ply: number) =>
  line.id === MAIN_LINE || ply < line.from ? openingId : `${openingId}/${line.id}`;

/** Plies tuyas, por clave de progreso, de todas las líneas de una apertura. */
export function myPliesByKey(o: Opening): Record<string, number[]> {
  const out: Record<string, number[]> = {};
  for (const l of linesOf(o)) {
    l.moves.forEach((_, ply) => {
      if ((ply % 2 === 0) !== (o.side === 'w')) return;
      const k = masteryKey(o.id, l, ply);
      if (l.id !== MAIN_LINE && k === o.id) return;   // compartida: ya la cuenta la principal
      (out[k] ??= []).push(ply);
    });
  }
  return out;
}

export const openingById = (id: string) => OPENINGS.find(o => o.id === id);

// ─── Jugadas de una línea, ya validadas ──────────────────────────────────────
export interface Step {
  fen: string;          // posición DESPUÉS de la jugada
  san: string;
  from: Square;
  to: Square;
  color: Color;
  label: string;        // "3.Bc4" o "3...Bc5"
  explanation: string;
}

export const START_FEN = new Chess().fen();


/** Reproduce la línea con chess.js. Si una jugada es ilegal, corta ahí y avisa. */
export function buildSteps(moves: OpeningMove[]): { steps: Step[]; error: string | null } {
  const game = new Chess();
  const steps: Step[] = [];
  for (const [i, m] of moves.entries()) {
    try {
      const mv = game.move(m.san);
      const n = Math.floor(i / 2) + 1;
      steps.push({
        fen: game.fen(),
        san: mv.san,
        from: mv.from,
        to: mv.to,
        color: mv.color,
        label: mv.color === 'w' ? `${n}.${mv.san}` : `${n}...${mv.san}`,
        explanation: m.explanation,
      });
    } catch {
      return { steps, error: `La jugada ${i + 1} ("${m.san}") no es legal: la línea se muestra hasta ahí.` };
    }
  }
  return { steps, error: null };
}
