import { defineConfig } from 'vite';
import basicSsl from '@vitejs/plugin-basic-ssl';

// HTTPS нужен для WebXR при открытии с Quest по локальной сети.
// `npm run dev` — https://<IP-компьютера>:5173 ; `npm run dev:http` — без сертификата (только ПК).
export default defineConfig(({ mode }) => ({
  base: './',
  plugins: mode === 'http' ? [] : [basicSsl()],
  server: { host: true, port: 5173 },
  worker: { format: 'es' },
  build: { target: 'es2022', chunkSizeWarningLimit: 1500 },
}));
