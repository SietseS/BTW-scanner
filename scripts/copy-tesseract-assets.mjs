// Kopieert de Tesseract-assets (worker, WASM-core, Nederlandse traineddata) uit
// node_modules naar public/tesseract/, zodat OCR volledig offline draait — geen
// CDN, geen cloud. Draait automatisch via `npm install` (postinstall).
import { copyFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dest = join(root, 'public', 'tesseract');
mkdirSync(dest, { recursive: true });

const files = [
  // Web worker
  ['node_modules/tesseract.js/dist/worker.min.js', 'worker.min.js'],
  // WASM-core, LSTM-only (tesseract.js v6 default) — SIMD + fallback zonder SIMD
  ['node_modules/tesseract.js-core/tesseract-core-simd-lstm.wasm.js', 'tesseract-core-simd-lstm.wasm.js'],
  ['node_modules/tesseract.js-core/tesseract-core-simd-lstm.wasm', 'tesseract-core-simd-lstm.wasm'],
  ['node_modules/tesseract.js-core/tesseract-core-lstm.wasm.js', 'tesseract-core-lstm.wasm.js'],
  ['node_modules/tesseract.js-core/tesseract-core-lstm.wasm', 'tesseract-core-lstm.wasm'],
  // Nederlandse taaldata (best_int-variant, past bij lstm-only core)
  ['node_modules/@tesseract.js-data/nld/4.0.0_best_int/nld.traineddata.gz', 'nld.traineddata.gz'],
];

for (const [from, to] of files) {
  copyFileSync(join(root, from), join(dest, to));
}
console.log(`Tesseract-assets gekopieerd naar public/tesseract/ (${files.length} bestanden)`);
