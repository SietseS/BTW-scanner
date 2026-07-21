import type Tesseract from 'tesseract.js';
import { ParsedReceipt } from '../types';
import { preprocessForOcr, rotateBlob } from './image';
import { parseReceiptText } from './parseReceipt';

export type OcrProgress = (status: string, progress: number) => void;

/**
 * Tesseract.js v6, volledig offline: worker, WASM-core en Nederlandse
 * traineddata worden uit public/tesseract/ geserveerd (gekopieerd door
 * scripts/copy-tesseract-assets.mjs bij `npm install`) — geen CDN, geen cloud.
 *
 * v6-migratie t.o.v. v5: één herbruikbare worker via createWorker() (het oude
 * Tesseract.recognize() zette per aanroep een nieuwe worker op), logger hoort
 * bij createWorker, en alleen `text` is nog standaard-output — meer hebben we
 * niet nodig; `data.confidence` bestaat nog steeds.
 */

const NL_STATUS: Record<string, string> = {
  'loading tesseract core': 'OCR-engine laden',
  'initializing tesseract': 'OCR-engine starten',
  'loading language traineddata': 'Taalmodel laden',
  'loading language traineddata (from cache)': 'Taalmodel laden',
  'initializing api': 'OCR voorbereiden',
  'recognizing text': 'Tekst herkennen',
};

let workerPromise: Promise<Tesseract.Worker> | null = null;
let activeProgress: OcrProgress | null = null;

async function getWorker(): Promise<Tesseract.Worker> {
  if (!workerPromise) {
    workerPromise = (async () => {
      const { createWorker, OEM, PSM } = await import('tesseract.js');
      const base = `${import.meta.env.BASE_URL}tesseract`;
      const worker = await createWorker('nld', OEM.LSTM_ONLY, {
        workerPath: `${base}/worker.min.js`,
        corePath: base, // map met de lstm-cores; kiest zelf de SIMD-variant
        langPath: base, // bevat nld.traineddata.gz
        gzip: true,
        logger: (m) => {
          if (activeProgress && typeof m.progress === 'number') {
            activeProgress(NL_STATUS[m.status] ?? m.status, m.progress);
          }
        },
      });
      // Een bon is één kolom tekst in wisselende groottes.
      await worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_COLUMN });
      return worker;
    })();
    // Bij een mislukte start (bv. assets ontbreken) niet blijven hangen op een
    // kapotte promise, zodat een volgende poging opnieuw kan opstarten.
    workerPromise.catch(() => {
      workerPromise = null;
    });
  }
  return workerPromise;
}

/** Worker afbouwen (bv. bij het sluiten van de capture-flow). Optioneel. */
export async function terminateOcr(): Promise<void> {
  const p = workerPromise;
  workerPromise = null;
  if (p) {
    try {
      await (await p).terminate();
    } catch {
      // al beëindigd
    }
  }
}

async function recognizeText(blob: Blob): Promise<{ text: string; confidence: number }> {
  const worker = await getWorker();
  const { data } = await worker.recognize(blob);
  return { text: data.text ?? '', confidence: data.confidence ?? 0 };
}

// Boven deze confidence is een lezing goed genoeg om andere oriëntaties over
// te slaan (echte bonfoto's staan geregeld een kwartslag gedraaid).
const GOOD_ENOUGH = 65;

/**
 * Vergelijkingsscore voor een lezing. Een (bijna) lege tekst krijgt van
 * Tesseract juist een HOGE confidence (er is niets om onzeker over te zijn) —
 * die mag dus nooit winnen van een echte lezing.
 */
function scoreOf(text: string, confidence: number): number {
  return text.replace(/\s/g, '').length >= 20 ? confidence : -1;
}

/**
 * Herken de bon. Voorbewerking (image.ts) levert per foto twee kandidaten
 * (schoon binair + grijs); we lezen beide rechtop en houden de beste score.
 * Is die te laag én staat `autoOrient` aan, dan proberen we de beste kandidaat
 * ook op 90/180/270° (echte bonfoto's staan geregeld een kwartslag gedraaid).
 */
export async function analyzeReceipt(
  blob: Blob,
  opts: { autoOrient?: boolean; onProgress?: OcrProgress } = {}
): Promise<{ parsed: ParsedReceipt; rotationApplied: number; confidence: number }> {
  activeProgress = opts.onProgress ?? null;
  try {
    opts.onProgress?.('Foto voorbewerken', 0);
    const { candidates } = await preprocessForOcr(blob);

    let best = { text: '', confidence: 0, rotation: 0, score: -Infinity, blob: candidates[0] };
    for (const candidate of candidates) {
      const { text, confidence } = await recognizeText(candidate);
      const score = scoreOf(text, confidence);
      if (score > best.score) best = { text, confidence, rotation: 0, score, blob: candidate };
      if (best.score >= GOOD_ENOUGH) break;
    }

    if (best.score < GOOD_ENOUGH && opts.autoOrient) {
      for (const rot of [90, 180, 270]) {
        opts.onProgress?.(`Gedraaid opnieuw proberen (${rot}°)`, 0);
        const rotated = await rotateBlob(best.blob, rot, 'image/png');
        const { text, confidence } = await recognizeText(rotated);
        const score = scoreOf(text, confidence);
        if (score > best.score) best = { ...best, text, confidence, rotation: rot, score };
        if (best.score >= GOOD_ENOUGH) break;
      }
    }

    return {
      parsed: parseReceiptText(best.text),
      rotationApplied: best.rotation,
      confidence: best.confidence,
    };
  } finally {
    activeProgress = null;
  }
}
