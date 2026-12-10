// ─── Repertorio de aperturas para la sección "Aperturas" ─────────────────────
//
// Cada apertura es una línea principal desde la posición inicial, con una
// explicación por jugada. `side` es el color con el que la estudiás: las
// explicaciones de tus jugadas te hablan a vos, las del rival explican qué
// busca. Para sumar una apertura, agregá un objeto a OPENINGS: las jugadas
// están en SAN y se validan con chess.js (si una es ilegal, la sección lo
// muestra en vez de romperse).

import type { Color } from './api';

export interface OpeningMove {
  san: string;
  explanation: string;
}

export interface Opening {
  id: string;
  name: string;
  eco: string;
  side: Color;
  /** Contra qué primera jugada se usa (solo aperturas de negras). */
  against?: string;
  summary: string;
  ideas: string[];
  moves: OpeningMove[];
}

export const OPENINGS: Opening[] = [
  // ════════════════════════════════ BLANCAS ════════════════════════════════
  {
    id: 'italiana',
    name: 'Apertura Italiana',
    eco: 'C50–C54',
    side: 'w',
    summary:
      'Una de las aperturas más antiguas y naturales: desarrollo rápido, alfil apuntando a f7 y lucha por el centro. ' +
      'La versión moderna (Giuoco Pianissimo, con d3) lleva a un medio juego de maniobras que usan los mejores del mundo.',
    ideas: [
      'Desarrollá rápido y enrocá: caballos y alfiles antes que la dama.',
      'El alfil de c4 presiona f7, el punto más débil de negras al comienzo (solo lo defiende el rey).',
      'c3 prepara d4 para un centro grande de peones; con d3 elegís un juego más lento y seguro.',
      'Maniobra típica: el caballo de b1 viaja d2–f1–g3 para sumarse al flanco de rey.',
      'En el flanco de dama, a4 y b4 ganan espacio y molestan al alfil negro.',
    ],
    moves: [
      { san: 'e4', explanation: 'Ocupás el centro con un peón y abrís diagonales para la dama y el alfil de f1.' },
      { san: 'e5', explanation: 'El rival responde simétrico: disputa el centro y libera sus propias piezas.' },
      { san: 'Nf3', explanation: 'Desarrollás con tempo: el caballo ataca e5 y controla las casillas centrales d4 y e5.' },
      { san: 'Nc6', explanation: 'Negras defienden e5 desarrollando una pieza: defender con desarrollo es un principio clave.' },
      { san: 'Bc4', explanation: 'La jugada que define la Italiana: el alfil apunta a f7, el punto débil de negras.' },
      { san: 'Bc5', explanation: 'Giuoco Piano: negras copian la idea y su alfil apunta a f2.' },
      { san: 'c3', explanation: 'Preparás d4 para formar un centro de peones y le quitás la casilla d4 al caballo de c6.' },
      { san: 'Nf6', explanation: 'Negras desarrollan atacando e4: presionan el centro antes de que puedas jugar d4.' },
      { san: 'd3', explanation: 'Versión moderna (Giuoco Pianissimo): en vez de abrir con d4, sostenés e4 y apostás a un juego de maniobras sin riesgos.' },
      { san: 'd6', explanation: 'Negras refuerzan e5 y abren la diagonal del alfil de c8.' },
      { san: 'O-O', explanation: 'Enrocás: el rey queda a salvo y la torre se acerca al centro.' },
      { san: 'O-O', explanation: 'Negras también ponen el rey a salvo.' },
      { san: 'Re1', explanation: 'La torre refuerza e4 y libera f1 para la maniobra del caballo d2–f1–g3.' },
      { san: 'a6', explanation: 'Negras preparan un refugio para el alfil en a7 (por si jugás d4 o b4) y controlan b5.' },
      { san: 'Bb3', explanation: 'Retirás el alfil antes de que ...b5 o ...Na5 lo molesten, sin dejar de apuntar a f7.' },
      { san: 'Ba7', explanation: 'Misma idea del lado negro: el alfil se aleja de un futuro d4 y sigue mirando f2 desde lejos.' },
      { san: 'Nbd2', explanation: 'El caballo empieza su viaje d2–f1–g3 (o e3). Es el plan típico de esta estructura: lento, pero las piezas terminan muy bien ubicadas.' },
    ],
  },
  {
    id: 'espanola',
    name: 'Apertura Española (Ruy López)',
    eco: 'C84–C99',
    side: 'w',
    summary:
      'La apertura más estudiada de la historia. En vez de atacar f7, presionás al caballo que defiende e5. ' +
      'La variante Cerrada lleva a un juego estratégico en el que la ventaja se acumula de a poco.',
    ideas: [
      'Presión indirecta: atacás al defensor de e5 (el caballo de c6), no al peón.',
      'La lucha gira en torno a d4: c3 + d4 para un centro fuerte y estable.',
      'h3 evita ...Bg4, que clavaría el caballo de f3 y presionaría d4.',
      'Maniobra típica: Nbd2–f1–g3, igual que en la Italiana.',
      'En el flanco de dama, a4 ataca la cadena ...b5 de negras.',
    ],
    moves: [
      { san: 'e4', explanation: 'Ocupás el centro y abrís diagonales para tus piezas.' },
      { san: 'e5', explanation: 'El rival disputa el centro de igual a igual.' },
      { san: 'Nf3', explanation: 'Desarrollo con tempo: atacás e5.' },
      { san: 'Nc6', explanation: 'Negras defienden e5 con el caballo.' },
      { san: 'Bb5', explanation: 'La Española: atacás al caballo que defiende e5. Todavía no hay amenaza inmediata (Bxc6 y Nxe5 se responde con ...Qd4), pero la presión dura toda la partida.' },
      { san: 'a6', explanation: 'Variante Morphy: negras le preguntan al alfil qué piensa hacer.' },
      { san: 'Ba4', explanation: 'Mantenés la presión sobre c6. Cambiar con Bxc6 es otra línea (la variante del Cambio).' },
      { san: 'Nf6', explanation: 'Negras desarrollan y atacan e4.' },
      { san: 'O-O', explanation: 'Enrocás sin defender e4: si negras lo toman (Española Abierta), lo recuperás con Re1 o d4.' },
      { san: 'Be7', explanation: 'Variante Cerrada: negras eligen solidez y preparan el enroque.' },
      { san: 'Re1', explanation: 'Ahora sí defendés e4, y con eso Bxc6 seguido de Nxe5 pasa a ser una amenaza real.' },
      { san: 'b5', explanation: 'Negras alejan el alfil para quitarle presión al caballo y ganan espacio en el flanco de dama.' },
      { san: 'Bb3', explanation: 'El alfil se reubica en la diagonal a2–g8, apuntando otra vez a f7.' },
      { san: 'd6', explanation: 'Negras sostienen e5 y abren el alfil de c8.' },
      { san: 'c3', explanation: 'Preparás d4 y le dejás al alfil la retirada a c2 si lo atacan con ...Na5.' },
      { san: 'O-O', explanation: 'Negras enrocan.' },
      { san: 'h3', explanation: 'Evitás ...Bg4 (que clavaría el caballo y presionaría d4) y preparás d4 con calma. Es la posición base de la Española Cerrada: desde acá salen decenas de variantes.' },
    ],
  },
  {
    id: 'gambito-dama',
    name: 'Gambito de Dama',
    eco: 'D60–D69',
    side: 'w',
    summary:
      'La apertura clásica de 1.d4. Ofrecés el peón de c4 para desviar el peón de d5 del centro. ' +
      'En la variante Ortodoxa, negras se defienden con solidez y vos presionás con espacio y la columna c.',
    ideas: [
      'Presión sobre d5 con piezas: Nc3, Bg5 (clavando el caballo de f6), Nf3 y Rc1.',
      'Sacá el alfil de c1 ANTES de jugar e3, para no encerrarlo.',
      'La columna c se abre: la torre en c1 presiona c7 y c6.',
      'Tenés más espacio; a negras les cuesta desarrollar el alfil de c8.',
    ],
    moves: [
      { san: 'd4', explanation: 'Ocupás el centro con un peón que ya está defendido por la dama: un comienzo más posicional que 1.e4.' },
      { san: 'd5', explanation: 'El rival frena e4 ocupando el centro.' },
      { san: 'c4', explanation: 'El gambito: ofrecés el peón de c para desviar el de d5. No es un gambito real: si negras lo toman, casi siempre lo recuperás.' },
      { san: 'e6', explanation: 'Gambito de Dama Rehusado: negras sostienen d5 con solidez. El precio es que su alfil de c8 queda encerrado.' },
      { san: 'Nc3', explanation: 'Desarrollo que suma presión sobre d5.' },
      { san: 'Nf6', explanation: 'Negras defienden d5 otra vez.' },
      { san: 'Bg5', explanation: 'Clavás el caballo de f6 contra la dama: es presión indirecta sobre d5.' },
      { san: 'Be7', explanation: 'Negras rompen la clavada y preparan el enroque.' },
      { san: 'e3', explanation: 'Abrís el alfil de f1 y sostenés d4. Como el alfil de c1 ya salió, e3 no lo encierra.' },
      { san: 'O-O', explanation: 'Negras ponen el rey a salvo.' },
      { san: 'Nf3', explanation: 'Desarrollo natural: controla e5.' },
      { san: 'Nbd7', explanation: 'Variante Ortodoxa: negras preparan una ruptura liberadora con ...c5 o ...e5.' },
      { san: 'Rc1', explanation: 'La torre va a la columna c, que se va a abrir, y presiona c7.' },
      { san: 'c6', explanation: 'Negras refuerzan d5 y preparan su maniobra liberadora.' },
      { san: 'Bd3', explanation: 'Desarrollás el alfil. Negras esperaban esto para tomar en c4 y hacerte perder un tiempo.' },
      { san: 'dxc4', explanation: 'Ahora sí negras toman: tu alfil va a tener que mover dos veces seguidas.' },
      { san: 'Bxc4', explanation: 'Recuperás el peón; tu alfil queda activo en c4.' },
      { san: 'Nd5', explanation: 'Maniobra de Capablanca: negras buscan cambios para aliviar su falta de espacio.' },
      { san: 'Bxe7', explanation: 'Cambiás alfiles.' },
      { san: 'Qxe7', explanation: 'Negras recapturan. Su plan ahora es ...e5 para liberar el alfil de c8; el tuyo, aprovechar tu ventaja de espacio y la columna c.' },
    ],
  },
  {
    id: 'londres',
    name: 'Sistema Londres',
    eco: 'D02',
    side: 'w',
    summary:
      'Un esquema más que una apertura: armás casi la misma estructura contra cualquier defensa. ' +
      'Es sólido, fácil de aprender y tiene planes claros de ataque en el flanco de rey.',
    ideas: [
      'Esquema fijo: d4, Bf4, e3, Nf3, c3, Nbd2 y Bd3.',
      'El alfil sale a f4 antes de e3: así no queda encerrado detrás de los peones.',
      'La pirámide de peones c3–d4–e3 es muy difícil de atacar.',
      'e5 es una casilla clave para tu caballo, apoyada por d4 y el alfil de f4.',
      'El alfil de d3 apunta a h7: base de muchos ataques contra el enroque negro.',
      'Cuidado con ...Qb6 atacando b2: es la respuesta más incómoda.',
    ],
    moves: [
      { san: 'd4', explanation: 'Ocupás el centro con un peón defendido por la dama.' },
      { san: 'd5', explanation: 'El rival ocupa el centro de forma simétrica.' },
      { san: 'Bf4', explanation: 'La idea central del Londres: sacás el alfil de casillas oscuras ANTES de jugar e3.' },
      { san: 'Nf6', explanation: 'Negras desarrollan y controlan e4.' },
      { san: 'e3', explanation: 'Sostenés d4 y abrís el alfil de f1. Tu alfil de f4 ya está afuera de la cadena de peones.' },
      { san: 'e6', explanation: 'Negras abren su alfil de f8.' },
      { san: 'Nf3', explanation: 'Desarrollo natural que controla e5.' },
      { san: 'c5', explanation: 'Negras atacan d4 desde el costado: es lo más incisivo contra el Londres.' },
      { san: 'c3', explanation: 'Sostenés d4 y completás la pirámide c3–d4–e3. Si negras cambian en d4, retomás con un peón y mantenés el centro.' },
      { san: 'Nc6', explanation: 'Negras suman presión sobre d4.' },
      { san: 'Nbd2', explanation: 'El caballo va a d2 (en c3 chocaría con el peón) y apoya e4 o un futuro Ne5.' },
      { san: 'Bd6', explanation: 'Negras ofrecen cambiar tu alfil del Londres, una de tus mejores piezas.' },
      { san: 'Bg3', explanation: 'Mantenés el alfil. Si negras cambian en g3, retomás con el peón h y se te abre la columna h para la torre.' },
      { san: 'O-O', explanation: 'Negras enrocan corto.' },
      { san: 'Bd3', explanation: 'El alfil apunta a h7, el corazón del enroque negro. Próximos pasos típicos: Ne5, Qe2 o Qf3, y e4 o un ataque con h4.' },
    ],
  },

  // ════════════════════════════════ NEGRAS ═════════════════════════════════
  {
    id: 'najdorf',
    name: 'Siciliana Najdorf',
    eco: 'B90',
    side: 'b',
    against: '1.e4',
    summary:
      'La defensa más combativa contra 1.e4, favorita de Fischer y Kasparov. Desequilibrás la posición desde la primera jugada ' +
      'y jugás para ganar, no para igualar. Contra el Ataque Inglés se da una carrera de ataques con enroques opuestos.',
    ideas: [
      'Desequilibrio: cambiás un peón de flanco (c) por uno central (d) y quedás con más peones en el centro.',
      '...a6 es flexible: controla b5 y prepara ...b5 y ...e5.',
      'Tras ...e5, la casilla d5 es tu punto débil: controlala con ...Be6 y tus piezas.',
      'Si blancas enrocan largo, tu ataque va por el flanco de dama: ...b5–b4 y la columna c.',
      'Con enroques opuestos gana el más rápido: cada tiempo cuenta.',
    ],
    moves: [
      { san: 'e4', explanation: 'El rival ocupa el centro.' },
      { san: 'c5', explanation: 'La Siciliana: en vez de copiar con ...e5, controlás d4 desde el costado. La posición queda desequilibrada desde el comienzo.' },
      { san: 'Nf3', explanation: 'Blancas desarrollan y preparan d4.' },
      { san: 'd6', explanation: 'Controlás e5 y abrís el alfil de c8. Además preparás ...Nf6 sin que e5 lo moleste.' },
      { san: 'd4', explanation: 'Blancas abren el centro.' },
      { san: 'cxd4', explanation: 'Cambiás tu peón de c por el peón central de blancas: a la larga tenés más peones en el centro. Es la idea estructural de toda la Siciliana.' },
      { san: 'Nxd4', explanation: 'Blancas recuperan con el caballo, que queda centralizado.' },
      { san: 'Nf6', explanation: 'Desarrollás atacando e4, y obligás a blancas a defenderlo con Nc3.' },
      { san: 'Nc3', explanation: 'Blancas defienden e4.' },
      { san: 'a6', explanation: 'La jugada de la Najdorf: controla b5 (evita Nb5 y Bb5) y prepara ...e5 y ...b5. Es flexible: todavía no te comprometés.' },
      { san: 'Be3', explanation: 'Ataque Inglés, el más popular: blancas planean f3, Qd2, enroque largo y avanzar g4–g5.' },
      { san: 'e5', explanation: 'Echás al caballo del centro y ganás espacio. Te queda un hueco en d5 que vas a tener que vigilar.' },
      { san: 'Nb3', explanation: 'El caballo se retira.' },
      { san: 'Be6', explanation: 'Controlás d5, la casilla clave de toda esta estructura.' },
      { san: 'f3', explanation: 'Blancas sostienen e4 y preparan g4.' },
      { san: 'Be7', explanation: 'Desarrollás el alfil para poder enrocar.' },
      { san: 'Qd2', explanation: 'Blancas conectan dama y alfil y preparan el enroque largo.' },
      { san: 'O-O', explanation: 'Enrocás corto. Los reyes van a quedar en lados opuestos: empieza la carrera de ataques.' },
      { san: 'O-O-O', explanation: 'Blancas enrocan largo: su plan es g4–g5 contra tu rey.' },
      { san: 'Nbd7', explanation: 'El caballo apoya ...b5 y puede ir a b6. Tu plan es ...b5–b4 y la columna c contra el rey blanco, más rápido que su g4–g5.' },
    ],
  },
  {
    id: 'caro-kann',
    name: 'Defensa Caro-Kann',
    eco: 'B18–B19',
    side: 'b',
    against: '1.e4',
    summary:
      'Una defensa sólida y confiable contra 1.e4. Atacás el centro con ...d5 apoyado por ...c6 y, a diferencia de la Francesa, ' +
      'tu alfil de c8 sale afuera antes de cerrar con ...e6. Ideal si te gustan las posiciones sanas y los buenos finales.',
    ideas: [
      'Estructura de peones sana, sin debilidades: difícil de atacar.',
      'Sacá el alfil de c8 ANTES de jugar ...e6.',
      'Cambiar piezas alivia tu posición, que al principio tiene menos espacio.',
      'La ruptura liberadora más común es ...c5.',
      'Los finales suelen favorecerte gracias a tu mejor estructura.',
    ],
    moves: [
      { san: 'e4', explanation: 'El rival ocupa el centro.' },
      { san: 'c6', explanation: 'Preparás ...d5 con el peón apoyado. A diferencia de ...e6 (Francesa), no encerrás al alfil de c8.' },
      { san: 'd4', explanation: 'Blancas arman el centro ideal con dos peones.' },
      { san: 'd5', explanation: 'Atacás e4 de inmediato.' },
      { san: 'Nc3', explanation: 'Blancas defienden e4 desarrollando.' },
      { san: 'dxe4', explanation: 'Cambiás el peón central y se aclara el centro.' },
      { san: 'Nxe4', explanation: 'Blancas recuperan con el caballo.' },
      { san: 'Bf5', explanation: 'Variante Clásica: sacás el alfil fuera de la cadena de peones con tempo sobre el caballo. Es la gran ventaja de la Caro-Kann.' },
      { san: 'Ng3', explanation: 'El caballo ataca a tu alfil.' },
      { san: 'Bg6', explanation: 'El alfil se queda en la misma diagonal.' },
      { san: 'h4', explanation: 'Blancas amenazan h5 para atrapar a tu alfil.' },
      { san: 'h6', explanation: 'Le das al alfil una casilla de escape en h7.' },
      { san: 'Nf3', explanation: 'Blancas desarrollan.' },
      { san: 'Nd7', explanation: 'Controlás e5 (evitás un molesto Ne5) y preparás ...Ngf6.' },
      { san: 'h5', explanation: 'Blancas ganan espacio en el flanco de rey y fijan a tu alfil en h7.' },
      { san: 'Bh7', explanation: 'El alfil se esconde, pero sigue controlando la diagonal b1–h7.' },
      { san: 'Bd3', explanation: 'Blancas ofrecen cambiar alfiles.' },
      { san: 'Bxd3', explanation: 'Aceptás el cambio: tu alfil ya cumplió su función, y cambiar piezas alivia tu posición.' },
      { san: 'Qxd3', explanation: 'Blancas recapturan con la dama.' },
      { san: 'e6', explanation: 'Recién ahora jugás ...e6: estructura sólida y ninguna pieza mala. Próximos pasos: ...Ngf6, ...Qc7, enroque (a menudo largo) y ...c5.' },
    ],
  },
  {
    id: 'india-rey',
    name: 'Defensa India de Rey',
    eco: 'E97–E99',
    side: 'b',
    against: '1.d4',
    summary:
      'Una defensa hipermoderna y agresiva contra 1.d4: dejás que blancas armen un centro grande y después lo atacás. ' +
      'En la variante Mar del Plata el centro se cierra y empieza una carrera: vos atacás al rey y blancas avanzan en el flanco de dama.',
    ideas: [
      'Hipermodernismo: no ocupás el centro de entrada, lo atacás después con ...e5 o ...c5.',
      'El alfil de g7 es tu pieza clave: no lo cambies a la ligera.',
      'Con el centro cerrado (d5), atacás hacia donde apuntan tus peones: el flanco de rey.',
      'Ruptura típica: ...f5, seguida de ...f4, ...g5–g4.',
      'Blancas atacan en el flanco de dama con c5: gana el más rápido.',
    ],
    moves: [
      { san: 'd4', explanation: 'El rival ocupa el centro.' },
      { san: 'Nf6', explanation: 'Desarrollo flexible: controlás e4 sin comprometer peones.' },
      { san: 'c4', explanation: 'Blancas ganan espacio y controlan d5.' },
      { san: 'g6', explanation: 'Preparás el fianchetto: el alfil en g7 va a ser tu pieza más fuerte.' },
      { san: 'Nc3', explanation: 'Blancas preparan e4.' },
      { san: 'Bg7', explanation: 'El alfil ocupa la gran diagonal y apunta al centro.' },
      { san: 'e4', explanation: 'Blancas arman un centro enorme con c4, d4 y e4. Lo dejás a propósito: lo vas a atacar más adelante.' },
      { san: 'd6', explanation: 'Controlás e5 y preparás ...e5.' },
      { san: 'Nf3', explanation: 'Blancas desarrollan.' },
      { san: 'O-O', explanation: 'Ponés el rey a salvo antes de abrir el juego.' },
      { san: 'Be2', explanation: 'Variante Clásica: blancas desarrollan con solidez.' },
      { san: 'e5', explanation: 'Golpeás el centro: es el momento de atacar ese centro grande.' },
      { san: 'O-O', explanation: 'Blancas enrocan.' },
      { san: 'Nc6', explanation: 'Sumás presión sobre d4.' },
      { san: 'd5', explanation: 'Blancas cierran el centro y ganan espacio en el flanco de dama: variante Mar del Plata.' },
      { san: 'Ne7', explanation: 'El caballo deja libre el camino del peón f y se prepara para ir hacia el flanco de rey.' },
      { san: 'Ne1', explanation: 'El caballo de blancas va hacia d3 para apoyar c5, su ataque en el flanco de dama.' },
      { san: 'Nd7', explanation: 'Despejás el camino para ...f5.' },
      { san: 'Nd3', explanation: 'El caballo llega a d3: apoya c5 y controla f4.' },
      { san: 'f5', explanation: 'El plan central de la India de Rey: rompés con ...f5 y después seguís con ...f4 y ...g5–g4 contra el rey blanco.' },
    ],
  },
  {
    id: 'nimzo-india',
    name: 'Defensa Nimzo-India',
    eco: 'E46–E59',
    side: 'b',
    against: '1.d4',
    summary:
      'Una de las defensas más respetadas contra 1.d4, creada por Aron Nimzowitsch. Clavás el caballo que controla e4 ' +
      'y estás dispuesto a dar la pareja de alfiles a cambio de dejarle a blancas peones doblados.',
    ideas: [
      'Controlá e4 con piezas: ...Bb4 clava al caballo de c3 y ...Nf6 apoya.',
      'Cambiar alfil por caballo en c3 deja a blancas con peones doblados: una debilidad que dura toda la partida.',
      'Blancas reciben la pareja de alfiles: mantené la posición cerrada para que no brillen.',
      'Después, presioná los peones débiles de c3 y c4.',
    ],
    moves: [
      { san: 'd4', explanation: 'El rival ocupa el centro.' },
      { san: 'Nf6', explanation: 'Desarrollo flexible que controla e4.' },
      { san: 'c4', explanation: 'Blancas ganan espacio.' },
      { san: 'e6', explanation: 'Abrís el alfil de f8 y dejás abiertas las opciones de ...d5, ...b6 o ...Bb4.' },
      { san: 'Nc3', explanation: 'Blancas quieren jugar e4.' },
      { san: 'Bb4', explanation: 'La Nimzo-India: clavás el caballo que controla e4, y estás dispuesto a cambiarlo para doblarle los peones a blancas.' },
      { san: 'e3', explanation: 'Variante Rubinstein: blancas desarrollan con solidez, sin asustarse por la clavada.' },
      { san: 'O-O', explanation: 'Enrocás primero y todavía no revelás tu estructura de peones.' },
      { san: 'Bd3', explanation: 'Blancas desarrollan el alfil.' },
      { san: 'd5', explanation: 'Ahora sí disputás el centro con un peón.' },
      { san: 'Nf3', explanation: 'Blancas desarrollan.' },
      { san: 'c5', explanation: 'Atacás d4: es la presión clásica sobre el centro.' },
      { san: 'O-O', explanation: 'Blancas enrocan.' },
      { san: 'Nc6', explanation: 'Sumás presión sobre d4.' },
      { san: 'a3', explanation: 'Blancas le preguntan a tu alfil.' },
      { san: 'Bxc3', explanation: 'Cumplís la idea de la apertura: cambiás y les dejás peones doblados en la columna c.' },
      { san: 'bxc3', explanation: 'Blancas tienen la pareja de alfiles y un centro fuerte, pero peones doblados en c: una debilidad a largo plazo.' },
      { san: 'dxc4', explanation: 'Tomás en c4 para que el alfil blanco tenga que mover otra vez, y preparás ...Qc7 y ...e5.' },
      { san: 'Bxc4', explanation: 'Blancas recuperan el peón.' },
      { san: 'Qc7', explanation: 'La dama controla e5 y prepara ...e5 para frenar el avance e4. Después vas a presionar los peones débiles de la columna c.' },
    ],
  },
];
