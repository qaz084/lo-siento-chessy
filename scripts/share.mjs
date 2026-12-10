// npm run share: levanta backend + frontend y abre un túnel público de
// Cloudflare (sin cuenta) hacia el frontend. Muestra el link para pasarle a
// otra persona. Ctrl+C corta todo.
//
// El link cambia cada vez que lo corrés, y solo funciona mientras esta
// consola esté abierta y la compu prendida.
import { spawn, execSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { bin, install } from 'cloudflared';

const FRONT_PORT = 5173;
const URL_RE = /https:\/\/[a-z0-9-]+\.trycloudflare\.com/;

const children = [];

function killTree(child) {
  if (!child.pid || child.exitCode !== null) return;
  try {
    if (process.platform === 'win32') execSync(`taskkill /pid ${child.pid} /T /F`, { stdio: 'ignore' });
    else process.kill(-child.pid, 'SIGTERM');
  } catch { /* ya terminó */ }
}

let stopping = false;
function stopAll(code = 0) {
  if (stopping) return;
  stopping = true;
  children.forEach(killTree);
  process.exit(code);
}
process.on('SIGINT', () => stopAll(0));
process.on('SIGTERM', () => stopAll(0));

// 1. cloudflared: lo baja la primera vez (queda dentro de node_modules)
if (!existsSync(bin)) {
  console.log('Descargando cloudflared (solo la primera vez)…');
  await install(bin);
}

// 2. Backend + frontend. TRUST_PROXY=loopback: el backend recibe los pedidos a
//    través de Vite, así ve la IP real de cada visitante (para el rate limit).
const dev = spawn('npm run dev', {
  shell: true,
  stdio: 'inherit',
  env: { ...process.env, TRUST_PROXY: 'loopback' },
  detached: process.platform !== 'win32',
});
children.push(dev);
dev.on('exit', (code) => { if (!stopping) { console.error('El servidor de desarrollo se cerró.'); stopAll(code ?? 1); } });

// 3. Túnel hacia el frontend. Cloudflare a veces rechaza los túneles rápidos
//    (ej. 429 si se pidieron muchos seguidos): reintentamos con espera.
const MAX_ATTEMPTS = 6;
let attempt = 0;
let tunnel = null;

function startTunnel() {
  attempt++;
  let announced = false;
  let lastProblem = '';
  tunnel = spawn(bin, ['tunnel', '--no-autoupdate', '--url', `http://localhost:${FRONT_PORT}`], {
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: process.platform !== 'win32',
  });
  children.push(tunnel);

  const onOutput = (chunk) => {
    const text = chunk.toString();
    const match = !announced && text.match(URL_RE);
    if (match) {
      announced = true;
      attempt = 0; // anduvo: si después se cae, se reintenta desde cero
      const link = match[0];
      const line = '═'.repeat(link.length + 4);
      console.log(`\n\x1b[33m╔${line}╗\n║  ${link}  ║\n╚${line}╝\x1b[0m`);
      console.log('\x1b[33m↑ Pasale este link a tu amigo (puede tardar unos segundos en andar).\x1b[0m');
      console.log('\x1b[33m  Para jugar entre ustedes: pestaña "En línea" → Crear partida → Copiar el link de la sala.\x1b[0m\n');
    }
    // cloudflared es muy charlatán: solo mostramos los problemas
    for (const l of text.split('\n')) {
      if (/\bERR\b|failed|error/i.test(l)) { lastProblem = l.trim(); console.error(`[túnel] ${lastProblem}`); }
    }
  };
  tunnel.stdout.on('data', onOutput);
  tunnel.stderr.on('data', onOutput);
  tunnel.on('exit', (code) => {
    if (stopping) return;
    if (attempt >= MAX_ATTEMPTS) {
      console.error(`No se pudo abrir el túnel (${lastProblem || `código ${code}`}). Probá de nuevo en unos minutos.`);
      stopAll(1);
      return;
    }
    const wait = Math.min(60, 10 * attempt);
    const why = /429/.test(lastProblem) ? 'Cloudflare pidió esperar (demasiados túneles seguidos)' : 'El túnel se cerró';
    console.error(`[túnel] ${why}. Reintento en ${wait} s (intento ${attempt + 1} de ${MAX_ATTEMPTS})…`);
    setTimeout(() => { if (!stopping) startTunnel(); }, wait * 1000);
  });
}

startTunnel();
