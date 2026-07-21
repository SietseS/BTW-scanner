import {
  Rect,
  binarizeAdaptive,
  contrastStretch,
  detectPaperRect,
  estimateSkewAngle,
  inkRatio,
  removeLargeBlobs,
  toGrayscale,
} from './imageOps';

/**
 * Turn any uploaded file into a browser-displayable JPEG blob.
 * iPhone photos arrive as HEIC, which Chrome/Firefox cannot decode, so we
 * convert those first. jpg/png/webp pass straight through.
 * NB: gebruik `heic-to`; het oudere `heic2any` faalt op echte iPhone-HEICs
 * met ERR_LIBHEIF.
 */
export async function toDisplayableBlob(file: File | Blob): Promise<Blob> {
  const name = ((file as File).name || '').toLowerCase();
  const byName = name.endsWith('.heic') || name.endsWith('.heif');
  const asFile =
    file instanceof File ? file : new File([file], 'upload', { type: (file as Blob).type });

  const { heicTo, isHeic } = await import('heic-to');
  let heic = byName;
  if (!heic) {
    try {
      heic = await isHeic(asFile);
    } catch {
      heic = false;
    }
  }
  if (!heic) return file;

  return heicTo({ blob: asFile, type: 'image/jpeg', quality: 0.9 });
}

async function blobToImage(blob: Blob): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('Kon afbeelding niet laden'));
      img.src = url;
    });
    return img;
  } finally {
    // Revoke after decode; the decoded pixels stay valid on the element.
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }
}

function toBlob(canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Canvas export mislukt'))),
      type,
      quality
    );
  });
}

const canvasToJpeg = (c: HTMLCanvasElement) => toBlob(c, 'image/jpeg', 0.9);

/** Rotate a blob clockwise by a multiple of 90 degrees. */
export async function rotateBlob(
  blob: Blob,
  degrees: number,
  mime: 'image/jpeg' | 'image/png' = 'image/jpeg'
): Promise<Blob> {
  const norm = ((degrees % 360) + 360) % 360;
  if (norm === 0) return blob;
  const img = await blobToImage(blob);
  const canvas = document.createElement('canvas');
  const swap = norm === 90 || norm === 270;
  canvas.width = swap ? img.height : img.width;
  canvas.height = swap ? img.width : img.height;
  const ctx = canvas.getContext('2d')!;
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.rotate((norm * Math.PI) / 180);
  ctx.drawImage(img, -img.width / 2, -img.height / 2);
  return mime === 'image/png' ? toBlob(canvas, 'image/png') : canvasToJpeg(canvas);
}

/** Downscale so the longest edge is <= maxEdge; returns a JPEG blob. */
export async function downscaleBlob(blob: Blob, maxEdge = 1600): Promise<Blob> {
  const img = await blobToImage(blob);
  const longest = Math.max(img.width, img.height);
  if (longest <= maxEdge) return blob;
  const scale = maxEdge / longest;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(img.width * scale);
  canvas.height = Math.round(img.height * scale);
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvasToJpeg(canvas);
}

// ---- OCR-voorbewerking -------------------------------------------------------
// Orkestratie van de pure stappen uit imageOps.ts:
//   bon zoeken & bijsnijden → schalen → grijswaarden → contrast-stretch →
//   adaptieve binarisatie (met vangnet) → rechtzetten (deskew).
// De pixel-wiskunde zelf staat — los testbaar — in imageOps.ts.

const OCR_MAX_EDGE = 2200; // groot genoeg voor bonletters, klein genoeg voor snelheid
const OCR_MIN_EDGE = 1100; // kleine crops opschalen zodat tekens genoeg pixels hebben

function grayOf(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext('2d')!;
  const rgba = ctx.getImageData(0, 0, canvas.width, canvas.height);
  return { rgba, gray: toGrayscale(rgba.data, canvas.width, canvas.height) };
}

function drawRegion(img: HTMLImageElement, src: Rect): HTMLCanvasElement {
  const longest = Math.max(src.width, src.height);
  let scale = 1;
  if (longest > OCR_MAX_EDGE) scale = OCR_MAX_EDGE / longest;
  else if (longest < OCR_MIN_EDGE) scale = Math.min(2.5, OCR_MIN_EDGE / longest);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(src.width * scale));
  canvas.height = Math.max(1, Math.round(src.height * scale));
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, src.x, src.y, src.width, src.height, 0, 0, canvas.width, canvas.height);
  return canvas;
}

function rotateCanvas(canvas: HTMLCanvasElement, degrees: number): HTMLCanvasElement {
  const rad = (degrees * Math.PI) / 180;
  const out = document.createElement('canvas');
  out.width = canvas.width;
  out.height = canvas.height;
  const ctx = out.getContext('2d')!;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, out.width, out.height);
  ctx.translate(out.width / 2, out.height / 2);
  ctx.rotate(rad);
  ctx.drawImage(canvas, -canvas.width / 2, -canvas.height / 2);
  return out;
}

function grayToCanvas(chosen: { data: Uint8Array }, rgba: ImageData, canvas: HTMLCanvasElement): HTMLCanvasElement {
  const out = document.createElement('canvas');
  out.width = canvas.width;
  out.height = canvas.height;
  const px = new ImageData(new Uint8ClampedArray(rgba.data), rgba.width, rgba.height);
  for (let i = 0, p = 0; i < chosen.data.length; i++, p += 4) {
    px.data[p] = px.data[p + 1] = px.data[p + 2] = chosen.data[i];
    px.data[p + 3] = 255;
  }
  out.getContext('2d')!.putImageData(px, 0, 0);
  return out;
}

/**
 * Bereid een bonfoto voor op OCR: bon zoeken & bijsnijden, twee kandidaten
 * bouwen (schoongemaakt binair beeld + contrast-gestretcht grijsbeeld — de
 * één wint op strakke bonnen, de ander op gekreukte), beide rechtgezet.
 * PNG's (verliesvrij): JPEG-artefacten op een binair beeld schaden de OCR.
 */
export async function preprocessForOcr(blob: Blob): Promise<{ candidates: Blob[] }> {
  const img = await blobToImage(blob);
  const full: Rect = { x: 0, y: 0, width: img.width, height: img.height };

  // Stap 1: de bon zoeken op een analysekopie en strak bijsnijden —
  // tafel/achtergrond eromheen levert alleen maar ruis-tokens op.
  const analysis = drawRegion(img, full);
  const { gray: analysisGray } = grayOf(analysis);
  const rectOnAnalysis = detectPaperRect(analysisGray);
  const scaleBack = img.width / analysis.width;
  const crop: Rect = rectOnAnalysis
    ? {
        x: Math.round(rectOnAnalysis.x * scaleBack),
        y: Math.round(rectOnAnalysis.y * scaleBack),
        width: Math.round(rectOnAnalysis.width * scaleBack),
        height: Math.round(rectOnAnalysis.height * scaleBack),
      }
    : full;

  // Stap 2: de crop op OCR-resolutie tekenen (vanaf de bronfoto: maximale scherpte).
  const canvas = drawRegion(img, crop);
  const { rgba, gray } = grayOf(canvas);

  const stretched = contrastStretch(gray);
  // Kreukels/schaduwen worden massieve zwarte blobs — weghalen, anders
  // ontspoort Tesseracts layout-analyse eromheen.
  const binary = removeLargeBlobs(binarizeAdaptive(stretched));

  // Rechtzetten: kleine scheefstand (± enkele graden) vlakt de regels uit.
  const skew = estimateSkewAngle(binary);
  const finish = (c: HTMLCanvasElement) => (skew !== 0 ? rotateCanvas(c, -skew) : c);

  // Vangnet: een bruikbaar binair bonbeeld heeft een bescheiden inktaandeel;
  // anders alleen het grijsbeeld aanbieden en Tesseract zelf laten drempelen.
  const ink = inkRatio(binary);
  const usable = ink >= 0.005 && ink <= 0.35;

  const candidates: Blob[] = [];
  if (usable) candidates.push(await toBlob(finish(grayToCanvas(binary, rgba, canvas)), 'image/png'));
  candidates.push(await toBlob(finish(grayToCanvas(stretched, rgba, canvas)), 'image/png'));
  return { candidates };
}
