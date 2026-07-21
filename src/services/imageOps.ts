/**
 * Pure pixel-operaties voor de OCR-voorbewerking. Geen canvas, geen DOM —
 * alles werkt op kale arrays zodat elke stap los unit-testbaar is (Vitest,
 * Node). De browser-orkestratie (blob ↔ canvas) zit in image.ts.
 */

export interface GrayImage {
  data: Uint8Array; // 1 byte per pixel, 0 = zwart, 255 = wit
  width: number;
  height: number;
}

/** RGBA-pixels (canvas ImageData-layout) → grijswaarden via luminantie. */
export function toGrayscale(rgba: Uint8ClampedArray, width: number, height: number): GrayImage {
  const out = new Uint8Array(width * height);
  for (let i = 0, p = 0; i < out.length; i++, p += 4) {
    out[i] = (rgba[p] * 299 + rgba[p + 1] * 587 + rgba[p + 2] * 114 + 500) / 1000;
  }
  return { data: out, width, height };
}

function histogram(data: Uint8Array): Uint32Array {
  const hist = new Uint32Array(256);
  for (let i = 0; i < data.length; i++) hist[data[i]]++;
  return hist;
}

/**
 * Contrast-stretch: rek het histogram op zodat het 1e/99e percentiel op 0/255
 * komt. Maakt flets bonpapier en lichte thermoprint donkerder t.o.v. de
 * achtergrond voordat er gebinariseerd wordt.
 */
export function contrastStretch(img: GrayImage, lowPct = 0.01, highPct = 0.99): GrayImage {
  const hist = histogram(img.data);
  const total = img.data.length;
  let lo = 0;
  let hi = 255;
  let acc = 0;
  for (let v = 0; v < 256; v++) {
    acc += hist[v];
    if (acc >= total * lowPct) {
      lo = v;
      break;
    }
  }
  acc = 0;
  for (let v = 255; v >= 0; v--) {
    acc += hist[v];
    if (acc >= total * (1 - highPct)) {
      hi = v;
      break;
    }
  }
  if (hi - lo < 10) return img; // (vrijwel) egaal beeld: niets te rekken
  const scale = 255 / (hi - lo);
  const out = new Uint8Array(img.data.length);
  for (let i = 0; i < out.length; i++) {
    const v = (img.data[i] - lo) * scale;
    out[i] = v < 0 ? 0 : v > 255 ? 255 : v;
  }
  return { data: out, width: img.width, height: img.height };
}

/** Klassieke Otsu-drempel (maximale tussen-klasse-variantie) op een grijsbeeld. */
export function otsuThreshold(data: Uint8Array): number {
  const hist = histogram(data);
  const total = data.length;
  let sum = 0;
  for (let v = 0; v < 256; v++) sum += v * hist[v];

  let sumBack = 0;
  let weightBack = 0;
  let best = 0;
  let bestThreshold = 127;
  for (let t = 0; t < 256; t++) {
    weightBack += hist[t];
    if (weightBack === 0) continue;
    const weightFore = total - weightBack;
    if (weightFore === 0) break;
    sumBack += t * hist[t];
    const meanBack = sumBack / weightBack;
    const meanFore = (sum - sumBack) / weightFore;
    const between = weightBack * weightFore * (meanBack - meanFore) ** 2;
    if (between > best) {
      best = between;
      bestThreshold = t;
    }
  }
  return bestThreshold;
}

/** Globale binarisatie met een (Otsu-)drempel: donkerder dan t → 0, anders 255. */
export function binarizeGlobal(img: GrayImage, threshold: number): GrayImage {
  const out = new Uint8Array(img.data.length);
  for (let i = 0; i < out.length; i++) out[i] = img.data[i] <= threshold ? 0 : 255;
  return { data: out, width: img.width, height: img.height };
}

/**
 * Adaptieve binarisatie (lokaal gemiddelde − C, via integraalbeeld). Robuuster
 * dan één globale drempel wanneer de bon op een donkere tafel ligt of ongelijk
 * belicht is — precies de foto's waar de OCR eerder rommel van maakte.
 */
export function binarizeAdaptive(img: GrayImage, windowFrac = 0.125, C = 10): GrayImage {
  const { data, width, height } = img;
  const half = Math.max(4, Math.round((Math.min(width, height) * windowFrac) / 2));

  // Integraalbeeld met een extra 0-rij/kolom voor randloze sommen.
  const iw = width + 1;
  const integral = new Float64Array(iw * (height + 1));
  for (let y = 0; y < height; y++) {
    let rowSum = 0;
    for (let x = 0; x < width; x++) {
      rowSum += data[y * width + x];
      integral[(y + 1) * iw + (x + 1)] = integral[y * iw + (x + 1)] + rowSum;
    }
  }

  const out = new Uint8Array(data.length);
  for (let y = 0; y < height; y++) {
    const y0 = Math.max(0, y - half);
    const y1 = Math.min(height - 1, y + half);
    for (let x = 0; x < width; x++) {
      const x0 = Math.max(0, x - half);
      const x1 = Math.min(width - 1, x + half);
      const area = (x1 - x0 + 1) * (y1 - y0 + 1);
      const sum =
        integral[(y1 + 1) * iw + (x1 + 1)] -
        integral[y0 * iw + (x1 + 1)] -
        integral[(y1 + 1) * iw + x0] +
        integral[y0 * iw + x0];
      out[y * width + x] = data[y * width + x] * area <= sum - C * area ? 0 : 255;
    }
  }
  return { data: out, width, height };
}

/** Aandeel inkt (zwarte pixels) in een gebinariseerd beeld, 0..1. */
export function inkRatio(img: GrayImage): number {
  let ink = 0;
  for (let i = 0; i < img.data.length; i++) if (img.data[i] === 0) ink++;
  return ink / img.data.length;
}

/** Nearest-neighbour verkleinen (alleen voor analysestappen zoals deskew). */
export function downscaleGray(img: GrayImage, maxWidth: number): GrayImage {
  if (img.width <= maxWidth) return img;
  const scale = maxWidth / img.width;
  const w = Math.round(img.width * scale);
  const h = Math.max(1, Math.round(img.height * scale));
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const sy = Math.min(img.height - 1, Math.round(y / scale));
    for (let x = 0; x < w; x++) {
      const sx = Math.min(img.width - 1, Math.round(x / scale));
      out[y * w + x] = img.data[sy * img.width + sx];
    }
  }
  return { data: out, width: w, height: h };
}

/**
 * Verwijder grote MASSIEVE inktvlakken uit een gebinariseerd beeld:
 * kreukel-schaduwen en croprandjes worden dikke zwarte blobs die Tesseracts
 * layout-analyse laten ontsporen. Cruciaal: een tekstregel die via een dun
 * vouwlijntje aan elkaar hangt heeft een LAGE vuldichtheid in zijn bounding
 * box en blijft dus staan; alleen dichte vlakken (schaduw, band) gaan weg.
 * Iteratieve flood fill — geen recursie.
 */
export function removeLargeBlobs(img: GrayImage, maxAreaFrac = 0.0015): GrayImage {
  const { data, width, height } = img;
  const out = new Uint8Array(data); // kopie; 0 = inkt
  const visited = new Uint8Array(data.length);
  const maxArea = Math.max(400, Math.round(data.length * maxAreaFrac));
  const hugeArea = Math.round(data.length * 0.02);
  const stack: number[] = [];
  const component: number[] = [];

  for (let start = 0; start < data.length; start++) {
    if (out[start] !== 0 || visited[start]) continue;
    stack.length = 0;
    component.length = 0;
    stack.push(start);
    visited[start] = 1;
    let minX = width;
    let maxX = 0;
    let minY = height;
    let maxY = 0;
    while (stack.length) {
      const idx = stack.pop()!;
      component.push(idx);
      const x = idx % width;
      const y = (idx - x) / width;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      // 4-verbondenheid volstaat voor blobs.
      if (x > 0 && out[idx - 1] === 0 && !visited[idx - 1]) {
        visited[idx - 1] = 1;
        stack.push(idx - 1);
      }
      if (x < width - 1 && out[idx + 1] === 0 && !visited[idx + 1]) {
        visited[idx + 1] = 1;
        stack.push(idx + 1);
      }
      if (y > 0 && out[idx - width] === 0 && !visited[idx - width]) {
        visited[idx - width] = 1;
        stack.push(idx - width);
      }
      if (y < height - 1 && out[idx + width] === 0 && !visited[idx + width]) {
        visited[idx + width] = 1;
        stack.push(idx + width);
      }
    }
    const area = component.length;
    const bboxArea = (maxX - minX + 1) * (maxY - minY + 1);
    const density = area / bboxArea;
    // Solide groot vlak → weg. Gigantisch (croprand/schaduwband) → altijd weg.
    if ((area > maxArea && density > 0.45) || area > hugeArea) {
      for (const idx of component) out[idx] = 255;
    }
  }
  return { data: out, width, height };
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Zoek de bon in de foto: het grote heldere (papier)vlak tegen een donkerder
 * achtergrond (tafel). Werkt met helderheidsprofielen per kolom/rij op een
 * Otsu-gedrempeld beeld — bewust simpel en dus voorspelbaar. Geeft null als er
 * geen overtuigend papiervlak is (dan croppen we niet).
 */
export function detectPaperRect(img: GrayImage): Rect | null {
  const small = downscaleGray(img, 240);
  const { data, width, height } = small;
  const t = otsuThreshold(data);

  const colFrac = new Float64Array(width);
  const rowFrac = new Float64Array(height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (data[y * width + x] > t) {
        colFrac[x] += 1;
        rowFrac[y] += 1;
      }
    }
  }
  for (let x = 0; x < width; x++) colFrac[x] /= height;
  for (let y = 0; y < height; y++) rowFrac[y] /= width;

  // Langste aaneengesloten band met voldoende "papier-aandeel".
  const longestRun = (frac: Float64Array, min: number): [number, number] | null => {
    let best: [number, number] | null = null;
    let start = -1;
    for (let i = 0; i <= frac.length; i++) {
      const on = i < frac.length && frac[i] >= min;
      if (on && start === -1) start = i;
      if (!on && start !== -1) {
        if (!best || i - start > best[1] - best[0]) best = [start, i];
        start = -1;
      }
    }
    return best;
  };

  const cols = longestRun(colFrac, 0.25);
  if (!cols) return null;

  // Rij-aandeel opnieuw, maar alleen binnen de gevonden kolomband — zo telt
  // een lichte vloer naast de bon niet mee.
  const rowFracBand = new Float64Array(height);
  const bandWidth = cols[1] - cols[0];
  for (let y = 0; y < height; y++) {
    let bright = 0;
    for (let x = cols[0]; x < cols[1]; x++) {
      if (data[y * width + x] > t) bright += 1;
    }
    rowFracBand[y] = bright / bandWidth;
  }
  const rows = longestRun(rowFracBand, 0.4);
  if (!rows) return null;

  // Terug naar de coördinaten van het origineel, met een kleine marge.
  const scale = img.width / width;
  const margin = 0.02;
  const mx = (cols[1] - cols[0]) * margin;
  const my = (rows[1] - rows[0]) * margin;
  const x = Math.max(0, Math.floor((cols[0] - mx) * scale));
  const y = Math.max(0, Math.floor((rows[0] - my) * scale));
  const x2 = Math.min(img.width, Math.ceil((cols[1] + mx) * scale));
  const y2 = Math.min(img.height, Math.ceil((rows[1] + my) * scale));
  const rect: Rect = { x, y, width: x2 - x, height: y2 - y };

  // Alleen croppen als het een serieus, maar niet-alles-omvattend vlak is.
  const areaFrac = (rect.width * rect.height) / (img.width * img.height);
  if (areaFrac < 0.08 || areaFrac > 0.95) return null;
  return rect;
}

/**
 * Schat de scheefstand (in graden) van tekstregels via een projectieprofiel.
 * Conventie (beeldcoördinaten, y naar beneden): de inkt volgt
 * y ≈ c + (x − cx)·tan(hoek). De rij-inktverdeling heeft de hoogste variantie
 * onder de shear die dat compenseert (−hoek); we geven de hoek zelf terug,
 * zodat de aanroeper met −hoek terugdraait (canvas: clockwise positief).
 */
export function estimateSkewAngle(binary: GrayImage, maxDeg = 7, stepDeg = 0.5): number {
  const img = downscaleGray(binary, 480);
  const { data, width, height } = img;

  // Inktposities éénmalig verzamelen; per kandidaat-hoek alleen shear-projecteren.
  const xs: number[] = [];
  const ys: number[] = [];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (data[y * width + x] === 0) {
        xs.push(x);
        ys.push(y);
      }
    }
  }
  if (xs.length < 50) return 0; // te weinig inkt om iets te schatten

  const cx = width / 2;
  let bestAngle = 0;
  let bestScore = -1;
  for (let deg = -maxDeg; deg <= maxDeg + 1e-9; deg += stepDeg) {
    const tan = Math.tan((deg * Math.PI) / 180);
    const rows = new Float64Array(height + Math.ceil(width * Math.abs(tan)) * 2 + 2);
    const offset = Math.ceil(width * Math.abs(tan));
    for (let i = 0; i < xs.length; i++) {
      const row = Math.round(ys[i] + (xs[i] - cx) * tan) + offset;
      if (row >= 0 && row < rows.length) rows[row]++;
    }
    let mean = 0;
    for (let r = 0; r < rows.length; r++) mean += rows[r];
    mean /= rows.length;
    let variance = 0;
    for (let r = 0; r < rows.length; r++) variance += (rows[r] - mean) ** 2;
    if (variance > bestScore) {
      bestScore = variance;
      bestAngle = deg;
    }
  }
  // De shear die de variantie maximaliseert is de compensatie (−hoek); de
  // scheefstand van de tekst zelf is dus het omgekeerde teken.
  const skew = -bestAngle;
  // Onder een halve graad draaien we niet: de rotatie zelf kost ook kwaliteit.
  return Math.abs(skew) < 0.5 ? 0 : skew;
}
