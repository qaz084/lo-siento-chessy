# Lo siento, Chessy ♟️

Tablero de ajedrez con un coach que tiene la personalidad de Magnus Carlsen, Hikaru Nakamura o Bobby Fischer.
**Stockfish** calcula las mejores jugadas y la evaluación. Un LLM vía **Groq** explica las ideas con el estilo del coach y responde preguntas en el chat.
También podés jugar contra la computadora con blancas o negras, en 8 niveles.
En la sección **Aperturas** seguís líneas principales paso a paso, con la explicación de cada jugada, y le podés preguntar al coach el porqué de cada movimiento. En el modo **Practicar** jugás vos tus jugadas de memoria, el rival responde solo, y tenés pistas si te trabás.
En la sección **En línea** jugás contra un amigo: creás una partida y le pasás el link.

```
frontend/  React + Vite + react-chessboard   →  http://localhost:5173
backend/   Express + TypeScript              →  http://localhost:3000
           ├─ Stockfish (proceso local, protocolo UCI)
           └─ Groq (LLM del coach)
```

## Requisitos

- **Node.js 20+**
- **Stockfish**: el ejecutable del motor, que se baja aparte.
- **API key de Groq**: es gratis y se crea en <https://console.groq.com/keys>.

## Puesta en marcha (local)

### 1. Stockfish

1. Bajalo de <https://stockfishchess.org/download/>.
   Si no sabés qué versión elegir, o tu CPU es vieja, usá la **universal** (x86-64). Las versiones `avx2`/`bmi2` se cierran al arrancar en CPUs que no las soportan.
2. Descomprimilo donde quieras, por ejemplo en `C:\chess\`.
3. Anotá la ruta **completa** al `.exe`. La vas a necesitar en el paso siguiente.

### 2. Backend

```bash
cd backend
npm install
cp .env.example .env   # en PowerShell: Copy-Item .env.example .env
```

Editá `backend/.env` y completá como mínimo:

```env
GROQ_API_KEY=gsk_...
STOCKFISH_PATH=C:\chess\stockfish\stockfish-windows-x86-64.exe
```

Las demás variables son opcionales y están explicadas en [`backend/.env.example`](backend/.env.example).

```bash
npm run dev      # recarga automática con tsx
```

Si todo está bien, vas a ver `[Stockfish] usando binario: ...` y `🚀 Backend corriendo en puerto 3000`.

### 3. Frontend

En otra terminal:

```bash
cd frontend
npm install
npm run dev
```

Abrí <http://localhost:5173>.
El front le habla a `/api` y Vite lo reenvía al backend en `localhost:3000` (ver [`vite.config.ts`](frontend/vite.config.ts)). Si tu backend corre en otro lado, levantá Vite con `BACKEND_URL=http://host:puerto`.

### Todo junto con un solo comando

Desde la raíz del proyecto:

```bash
npm run setup   # solo la primera vez: instala las dependencias de la raíz, el backend y el frontend
npm run dev     # levanta el backend y el frontend juntos (Ctrl+C corta los dos)
```

Los dos se recargan solos cuando guardás un archivo, así que no hace falta reiniciarlos.

### Compartir la app con alguien de otra compu

```bash
npm run share
```

Levanta el backend y el frontend, y abre un túnel de Cloudflare (gratis, sin cuenta). En la consola aparece un link `https://….trycloudflare.com`: pasáselo a quien quieras y lo abre en el navegador, sin instalar nada.

- Funciona **solo mientras esa consola esté abierta** y tu compu prendida. Ctrl+C corta todo.
- **El link cambia cada vez** que corrés `npm run share`.
- Stockfish y el coach corren en tu compu: las consultas de tus amigos usan tu clave de Groq.
- La primera vez descarga `cloudflared` dentro de `node_modules`.

## API del backend

| Endpoint             | Usa       | Qué hace                                                       |
|----------------------|-----------|----------------------------------------------------------------|
| `POST /analyze`      | Stockfish | Mejores 3 jugadas + amenazas del rival. Responde rápido.       |
| `POST /explain`      | Groq      | Texto del coach sobre la posición (cacheado por FEN + coach).  |
| `POST /move-comment` | Groq      | Comentario del coach tras una jugada de la computadora.        |
| `POST /chat`         | Groq      | Pregunta libre al coach.                                       |
| `POST /move`         | Stockfish | Jugada de la computadora según el nivel (1–8).                 |
| `POST /rooms`        | —         | Crea una partida en línea (`color`: `w`, `b` o `random`).      |
| `WS /ws`             | —         | Partidas en línea: unirse, mover, tablas, revancha y chat.      |
| `GET /health`        | —         | Estado del servidor: motores, carga, salas y memoria.          |

- Los puntajes siempre vienen **desde la perspectiva de las blancas**: `1.3`, `-0.8`, `#3` (blancas dan mate), `#-2` (negras dan mate).
- El historial se manda como lista de jugadas SAN (`moves: ["e4", "e5", ...]`) desde la posición inicial. El backend las valida reproduciéndolas una vez y verifica que terminen en el `fen`. `playerColor` (`"w"`/`"b"`) indica con qué color jugás contra la PC; en análisis libre no se manda.
- **Niveles de la PC** (definidos en `LEVELS`, en [StockfishService.ts](backend/src/services/StockfishService.ts)):
  - **1–4:** el motor calcula sus 9–12 mejores jugadas y se elige una al azar, con más peso cuanto mejor es. Juega jugadas plausibles, pero a veces se equivoca, como un principiante. Cada nivel busca más profundo y se arriesga menos.
  - **5–7:** `Skill Level` de Stockfish (10, 13 y 16).
  - **8:** fuerza completa.
- Los endpoints que usan Groq tienen rate limit: 20 por minuto por IP, configurable.
- Todos validan el FEN con chess.js.
- Si los motores están saturados, los endpoints de Stockfish responden **503** con `Retry-After` en vez de dejar el pedido esperando.

## Rendimiento y escalabilidad

- **Pool de motores**: el backend levanta varios procesos de Stockfish (`STOCKFISH_POOL_SIZE`, por defecto 2) y reparte cada pedido al que tiene menos carga. Las dos búsquedas de `/analyze` (tus jugadas y las del rival) corren en paralelo.
- **Cola con límite**: cada motor acepta hasta `STOCKFISH_MAX_QUEUE` pedidos en espera. Un pedido que necesita varias búsquedas entra completo o no entra.
- **Watchdog**: si una búsqueda se cuelga, el motor se reinicia y la request responde igual.
- **Cachés LRU** de análisis y de textos del coach. Dos pedidos simultáneos de la misma posición comparten el trabajo.
- **Partidas en línea**: el estado se serializa una vez por color y no una vez por cliente. Hay topes de sockets en total y por IP.
- **Frontend**: las secciones Aperturas y En línea se cargan recién cuando las abrís.

Todas las variables están en [`backend/.env.example`](backend/.env.example).

## Tests y pruebas de carga

```bash
cd backend
npm test          # validación, cachés y partidas en línea de punta a punta (WebSocket real)
npm run typecheck
```

La prueba de carga necesita el backend corriendo. El rate limit por IP la cortaría enseguida (todo sale de tu compu), así que levantalo con límites altos:

```bash
# terminal 1
RATE_LIMIT_PER_MIN=1000000 ROOMS_RATE_LIMIT_PER_MIN=1000000 WS_MAX_CLIENTS_PER_IP=100000 npm run dev
# terminal 2
npm run loadtest -- --scenario mix --concurrency 50 --duration 30 --unique
```

Escenarios: `health`, `analyze`, `move`, `ws` (partidas en línea entre bots) y `mix`. Muestra pedidos por segundo, latencias p50/p95/p99 y códigos de respuesta. No llama al coach, así no gasta tu cuota de Groq.

## Sección Aperturas

Tiene dos modos:
- **Estudiar**: recorrés la línea con ←/→ y ves la explicación de cada jugada.
- **Practicar**: movés las piezas de tu color. Si la jugada no es la de la línea, la pieza vuelve y se cuenta un error. Hay dos pistas: primero se marca la pieza a mover y después se muestra la jugada. Al terminar ves cuántos errores cometiste y cuántas pistas usaste.

Las aperturas están en [`frontend/src/openings.ts`](frontend/src/openings.ts). Cada una tiene:
- `side`: el color con el que se estudia.
- `summary`: un resumen.
- `ideas`: principios e ideas clave.
- `moves`: la línea principal, con una `explanation` por jugada.

**Para sumar una apertura**, agregá un objeto al array `OPENINGS`. No hace falta tocar nada más: aparece sola en el selector.
- Las jugadas van en SAN desde la posición inicial, como las escribe chess.js: `O-O`, `Nbd2`, `cxd4`, `a8=Q`.
- Si una jugada es ilegal, la sección muestra la línea hasta ahí y un aviso.

Cuando preguntás en el chat de esta sección, el backend recibe la apertura (`opening: { name, side, line }`) y la explicación que estás leyendo. Con eso el coach responde como profesor de aperturas.

## Tablero en el celular

El tablero (`frontend/src/Board.tsx`) es el mismo en las tres secciones:
- **Tocar para mover**: tocás una pieza, se marcan sus jugadas legales, y tocás el destino. Arrastrar también funciona.
- **Coronación**: el selector de pieza aparece centrado sobre el tablero, así entra en cualquier pantalla.
- Se resaltan la última jugada y el rey en jaque.
- El tamaño se adapta al ancho y al alto de la pantalla: en el celular acostado, el tablero y el panel quedan lado a lado.

## Partidas en línea

Quien crea la partida elige color y recibe un link con `?sala=<id>`. El primero que lo abre juega con el otro color; si entra alguien más, mira la partida.

- El servidor valida cada jugada con chess.js y le manda el estado completo a todos por WebSocket ([`online.ts`](backend/src/online.ts)).
- Cada navegador tiene un token guardado en `localStorage`: si recargás la página o se corta la conexión, volvés a tu lugar.
- Hay abandono, oferta de tablas, revancha (con los colores cambiados) y chat entre los jugadores.
- **Las partidas viven en memoria**: si reiniciás el backend se pierden. Las salas sin actividad se borran a las 6 horas.
- No hay reloj: cada uno piensa lo que quiera.

## Deploy

`backend/build.sh` descarga Stockfish para Linux en `backend/bin/stockfish`, instala dependencias y compila.
Se arranca con `npm start`.
En el hosting configurá `GROQ_API_KEY` y `ALLOWED_ORIGINS` con la URL del frontend. `STOCKFISH_PATH` no hace falta.
El frontend se compila con `npm run build`, pasando `VITE_API_URL` con la URL del backend. Las partidas en línea usan WebSocket en esa misma URL (`wss://…/ws`): el hosting del backend tiene que soportarlo (Render y Railway lo hacen).

## Problemas comunes

**`[Stockfish] ✖ MOTOR NO DISPONIBLE`**
- Si dice *"No se encontró el binario"*, revisá `STOCKFISH_PATH` en `backend/.env`. Tiene que ser la ruta completa al ejecutable, no a la carpeta.
- Si dice *"se cierra al iniciar"*, la versión no es compatible con tu CPU. Bajá la **universal**.

Después de corregirlo, reiniciá el backend.

**El coach dice "no está disponible" pero las flechas funcionan**
Groq falló: la key es inválida o vencida, se acabó la cuota, o Groq está caído. Revisá `GROQ_API_KEY` y el log del backend (`Groq no disponible: ...`). Stockfish sigue funcionando igual.

**"No se pudo analizar la posición. Revisá la conexión con el servidor."**
El backend no está corriendo, o `VITE_API_URL`/`ALLOWED_ORIGINS` no coinciden con las URLs reales.

**`npm run share` dice "Cloudflare pidió esperar"**
Cloudflare limita cuántos túneles rápidos se piden seguidos (error 429). El script reintenta solo; si no se resuelve, esperá unos minutos y volvé a correrlo.

**`Port 5173 is already in use`**
Ya hay otro Vite corriendo (quizás de un `npm run dev` anterior). Cerralo: el puerto es fijo porque el túnel apunta a él.

**Git dice `detected dubious ownership in repository`**
La carpeta figura con otro dueño de Windows, por ejemplo si viene de otro disco o usuario. Corré:

```bash
git config --global --add safe.directory D:/proyectos-ai/lo-siento-chessy
```
