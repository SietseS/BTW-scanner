import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: { port: 5173, open: true },
  build: {
    // heic-to (lazy geladen, alleen bij een HEIC-upload) bevat de libheif-
    // WASM-decoder van ~3 MB — dat is inherent aan HEIC-decodering in de
    // browser. Alle andere chunks blijven ruim onder de standaardgrens.
    chunkSizeWarningLimit: 3100,
  },
});
