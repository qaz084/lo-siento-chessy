import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// Backend al que Vite reenvía /api en desarrollo
const BACKEND_URL = process.env.BACKEND_URL ?? 'http://localhost:3000'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    strictPort: true, // el túnel apunta a este puerto: si está ocupado, mejor fallar
    // Permite abrir la app desde un túnel de Cloudflare (npm run share)
    allowedHosts: ['.trycloudflare.com'],
    proxy: {
      // El front llama a /api/... y Vite lo reenvía al backend. Así hay un solo
      // origen (y un solo link) aunque la app se abra desde otra compu.
      '/api': {
        target: BACKEND_URL,
        changeOrigin: true,
        ws: true,      // también las partidas online (WebSocket /api/ws)
        xfwd: true,    // pasa la IP real del visitante (para el rate limit)
        rewrite: (path) => path.replace(/^\/api/, ''),
        configure: (proxy) => {
          // Para el backend son pedidos del mismo origen: sacamos el Origin
          // (si no, CORS rechazaría el dominio del túnel).
          proxy.on('proxyReq', (req) => req.removeHeader('origin'))
          proxy.on('proxyReqWs', (req) => req.removeHeader('origin'))
        },
      },
    },
  },
})
