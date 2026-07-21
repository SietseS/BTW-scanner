// Debug: schrijf de voorbewerkte OCR-beelden weg zodat je kunt zien wat de
// crop/binarisatie/deskew met een bonfoto doet.
import { chromium } from '@playwright/test';
import { spawn } from 'node:child_process';
import { copyFileSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = process.argv[2] ?? join(root, '.debug-preprocess');
const PORT = 5196;

const tmpDir = join(root, 'public', '__ocr_fixtures__');
mkdirSync(tmpDir, { recursive: true });
copyFileSync(join(root, 'e2e/fixtures/avia.jpg'), join(tmpDir, 'avia.jpg'));
copyFileSync(join(root, 'e2e/fixtures/shell.jpg'), join(tmpDir, 'shell.jpg'));

const server = spawn('npx', ['vite', '--port', String(PORT), '--strictPort'], { cwd: root, stdio: 'pipe' });
const waitForServer = async () => {
  for (let i = 0; i < 60; i++) {
    try {
      if ((await fetch(`http://localhost:${PORT}/`)).ok) return;
    } catch { /* wachten */ }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error('Vite-server kwam niet op');
};

try {
  await waitForServer();
  const browser = await chromium.launch();
  const page = await browser.newPage();
  await page.goto(`http://localhost:${PORT}/`);
  mkdirSync(outDir, { recursive: true });

  for (const name of ['avia', 'shell']) {
    const list = await page.evaluate(async (fixture) => {
      const { preprocessForOcr } = await import('/src/services/image.ts');
      const blob = await (await fetch(`/__ocr_fixtures__/${fixture}.jpg`)).blob();
      const { candidates } = await preprocessForOcr(blob);
      const encoded = [];
      for (const c of candidates) {
        const bytes = new Uint8Array(await c.arrayBuffer());
        let s = '';
        for (let i = 0; i < bytes.length; i += 0x8000) {
          s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
        }
        encoded.push(btoa(s));
      }
      return encoded;
    }, name);
    list.forEach((b64, i) => {
      writeFileSync(join(outDir, `${name}-pre-${i}.png`), Buffer.from(b64, 'base64'));
      console.log(`geschreven: ${join(outDir, `${name}-pre-${i}.png`)}`);
    });
  }
  await browser.close();
} finally {
  server.kill();
  rmSync(tmpDir, { recursive: true, force: true });
}
