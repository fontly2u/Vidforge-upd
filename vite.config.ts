import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { youtubeApiDevPlugin } from './server/viteDevPlugin.ts';

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss(), youtubeApiDevPlugin()],
  resolve: {
    dedupe: ['react', 'react-dom', 'react-router-dom'],
  },
  optimizeDeps: {
    include: ['react', 'react-dom', 'react-router-dom'],
  },
  server: {
    host: '0.0.0.0',
    port: 3000,
    allowedHosts: true,
  },
});
