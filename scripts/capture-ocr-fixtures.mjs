// Draait de ÉCHTE OCR-pipeline (voorbewerking + tesseract, zoals in de app) op
// de twee testbonnen en schrijft de herkende tekst naar
// src/services/__fixtures__/*.ocr.txt — dat zijn de fixtures waar de
// parser-tests tegen draaien. Opnieuw genereren:
//   npm run dev &  (of laat het script zelf een server starten: node scripts/capture-ocr-fixtures.mjs)
import { chromium } from '@playwright/test';
import { spawn } from 'node:child_process';
import { copyFileSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 5197;

// Fixtures tijdelijk via public/ serveren zodat de pagina ze kan fetchen.
const tmpDir = join(root, 'public', '__ocr_fixtures__');
mkdirSync(tmpDir, { recursive: true });
copyFileSync(join(root, 'e2e/fixtures/avia.jpg'), join(tmpDir, 'avia.jpg'));
copyFileSync(join(root, 'e2e/fixtures/shell.jpg'), join(tmpDir, 'shell.jpg'));

const server = spawn('npx', ['vite', '--port', String(PORT), '--strictPort'], {
  cwd: root,
  stdio: 'pipe',
});
const waitForServer = async () => {
  for (let i = 0; i < 60; i++) {
    try {
      const res = await fetch(`http://localhost:${PORT}/`);
      if (res.ok) return;
    } catch {
      /* nog niet klaar */
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error('Vite-server kwam niet op');
};

try {
  await waitForServer();
  const browser = await chromium.launch();
  const page = await browser.newPage();
  page.on('console', (m) => console.log('[page]', m.text()));
  await page.goto(`http://localhost:${PORT}/`);

  const outDir = join(root, 'src/services/__fixtures__');
  mkdirSync(outDir, { recursive: true });

  for (const name of ['avia', 'shell']) {
    console.log(`OCR op ${name}.jpg …`);
    const started = Date.now();
    const result = await page.evaluate(
      async (fixture) => {
        const { analyzeReceipt } = await import('/src/services/ocr.ts');
        const blob = await (await fetch(`/__ocr_fixtures__/${fixture}.jpg`)).blob();
        const { parsed, rotationApplied, confidence } = await analyzeReceipt(blob, {
          autoOrient: true,
        });
        return { rawText: parsed.rawText, parsed: { ...parsed, rawText: undefined }, rotationApplied, confidence };
      },
      name
    );
    console.log(
      `  klaar in ${((Date.now() - started) / 1000).toFixed(1)}s — confidence ${result.confidence.toFixed(1)}, rotatie ${result.rotationApplied}°`
    );
    console.log('  parsed:', JSON.stringify(result.parsed, null, 2));
    writeFileSync(join(outDir, `${name}.ocr.txt`), result.rawText, 'utf8');
  }

  await browser.close();
} finally {
  server.kill();
  rmSync(tmpDir, { recursive: true, force: true });
}
console.log('Fixtures geschreven naar src/services/__fixtures__/');
