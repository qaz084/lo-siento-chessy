// Tests de punta a punta (teclado, anuncios y accesibilidad con axe).
// Levantan su propio backend (puerto 3100, sin clave de Groq: no gastan cuota
// del LLM) y su propio Vite (5180), así no chocan con `npm run dev`.
import { defineConfig, devices } from '@playwright/test';

const BACKEND_PORT = 3100;
const FRONT_PORT = 5180;

export default defineConfig({
  testDir: 'e2e',
  // e2e/_tmp: pruebas sueltas locales (capturas), fuera de git y de la corrida normal
  testIgnore: process.env.E2E_TMP ? [] : ['**/_tmp/**'],
  timeout: 120_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: `http://localhost:${FRONT_PORT}`,
    ...devices['Desktop Chrome'],
    viewport: { width: 1440, height: 900 },
    locale: 'es-AR',
  },
  webServer: [
    {
      command: 'npx tsx src/server.ts',
      cwd: '../backend',
      port: BACKEND_PORT,
      reuseExistingServer: true,
      timeout: 60_000,
      env: {
        PORT: String(BACKEND_PORT), GROQ_API_KEY: '',
        RATE_LIMIT_PER_MIN: '10000', COACH_RATE_LIMIT_PER_MIN: '1000',
        REVIEW_RATE_LIMIT_PER_MIN: '1000', ROOMS_RATE_LIMIT_PER_MIN: '1000',
      },
    },
    {
      command: `npx vite --port ${FRONT_PORT} --strictPort`,
      port: FRONT_PORT,
      reuseExistingServer: true,
      timeout: 60_000,
      env: { BACKEND_URL: `http://localhost:${BACKEND_PORT}` },
    },
  ],
});
