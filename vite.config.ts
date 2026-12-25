/// <reference types="vitest/config" />
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    // getUserMedia requires a secure context: localhost counts, a LAN IP does
    // not. Bound to localhost on purpose so the camera prompt always appears.
    host: 'localhost',
    port: 5173,
  },
  build: {
    // The vendored MediaPipe wasm runtime lives in public/ and is copied as-is.
    chunkSizeWarningLimit: 1200,
  },
  test: {
    include: ['src/**/*.test.ts'],
    environment: 'node',
  },
})
