import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Any request to /api is forwarded to the backend on port 5000,
// so the frontend does not need to know the backend address while developing.
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/api': 'http://localhost:5000',
    },
  },
});
