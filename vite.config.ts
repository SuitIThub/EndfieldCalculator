import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  base: './',
  plugins: [react()],
  // 5173 liegt unter Windows oft in einem von Hyper-V/WSL reservierten Portbereich.
  server: { port: 3000 },
  preview: { port: 4173 },
  test: { globals: true, environment: 'node', testTimeout: 30000 },
});
