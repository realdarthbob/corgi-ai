import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { loadEnv } from 'vite';
import { defineConfig } from 'vitest/config';

export default defineConfig(({ mode }) => {
  // '' prefix loads every var from .env, not just VITE_*. These are only read here, in Node,
  // and never exposed to the browser bundle (only VITE_* vars are).
  const env = loadEnv(mode, import.meta.dirname, '');
  const port = Number(env.WEB_PORT ?? 5173);

  return {
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) }
    },
    server: {
      port,
      strictPort: true,
      proxy: {
        '/api': env.API_URL ?? 'http://localhost:3000',
        // Agent Server routes live at the root (/threads, /runs, /ok), so strip the prefix
        '/agent': {
          target: env.AGENT_URL ?? 'http://localhost:2024',
          changeOrigin: true,
          rewrite: (path) => path.replace(/^\/agent/, '')
        }
      }
    },
    preview: {
      port,
      strictPort: true
    },
    test: {
      environment: 'jsdom',
      setupFiles: ['./src/test-setup.ts']
    }
  };
});
