import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// The web app calls /api/*; in development and preview that goes to the BridgeKey API.
const proxy = {
  '/api': {
    target: process.env.BRIDGEKEY_API_URL ?? 'http://localhost:8787',
    rewrite: (path: string) => path.replace(/^\/api/, ''),
  },
};

export default defineConfig({
  plugins: [react()],
  server: { port: 5173, proxy },
  preview: { port: 4173, proxy },
});
