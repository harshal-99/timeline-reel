import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

export default defineConfig({
  // the app may live under a path, as it does on GitHub Pages
  base: process.env.SITE_URL ? `${new URL(process.env.SITE_URL).pathname.replace(/\/+$/, '')}/` : '/',
  define: { __COUNTER__: JSON.stringify(process.env.COUNTER_URL ?? '') },
  plugins: [react(), tailwindcss()],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  server: { host: '127.0.0.1', port: 5199 },
});
