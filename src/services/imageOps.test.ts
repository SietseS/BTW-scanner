import { describe, expect, it } from 'vitest';
import {
  GrayImage,
  binarizeAdaptive,
  binarizeGlobal,
  contrastStretch,
  detectPaperRect,
  downscaleGray,
  estimateSkewAngle,
  inkRatio,
  otsuThreshold,
  removeLargeBlobs,
  toGrayscale,
} from './imageOps';

function grayImage(width: number, height: number, fill = 255): GrayImage {
  return { data: new Uint8Array(width * height).fill(fill), width, height };
}

describe('toGrayscale', () => {
  it('gebruikt luminantie-gewichten (groen weegt zwaarst)', () => {
    const rgba = new Uint8ClampedArray([
      255, 0, 0, 255, // rood
      0, 255, 0, 255, // groen
      0, 0, 255, 255, // blauw
      255, 255, 255, 255, // wit
    ]);
    const g = toGrayscale(rgba, 4, 1);
    expect(g.data[0]).toBe(76); // 0.299·255
    expect(g.data[1]).toBe(150); // 0.587·255
    expect(g.data[2]).toBe(29); // 0.114·255
    expect(g.data[3]).toBe(255);
  });
});

describe('otsuThreshold', () => {
  it('vindt de drempel tussen twee duidelijke klassen', () => {
    // 50% pixels rond 40 (inkt), 50% rond 210 (papier)
    const data = new Uint8Array(1000);
    for (let i = 0; i < 500; i++) data[i] = 35 + (i % 10);
    for (let i = 500; i < 1000; i++) data[i] = 205 + (i % 10);
    const t = otsuThreshold(data);
    // Elke drempel tussen de klassen is correct; Otsu kiest de eerste (44).
    expect(t).toBeGreaterThanOrEqual(44);
    expect(t).toBeLessThan(205);
  });
});

describe('contrastStretch', () => {
  it('rekt een flets beeld op naar het volledige bereik', () => {
    const img = grayImage(100, 100);
    img.data.fill(120);
    for (let i = 0; i < 5000; i++) img.data[i] = 100 + (i % 40); // 100..139
    const out = contrastStretch(img);
    expect(Math.min(...out.data)).toBeLessThan(20);
    expect(Math.max(...out.data)).toBeGreaterThan(235);
  });

  it('laat een (vrijwel) egaal beeld met rust', () => {
    const img = grayImage(10, 10, 128);
    expect(contrastStretch(img)).toBe(img);
  });
});

describe('binarizeAdaptive + inkRatio', () => {
  it('haalt donkere tekst uit een ongelijk belichte achtergrond', () => {
    // Achtergrond met gradiënt 140→220, "tekstregel" van 60 in het midden.
    const w = 200;
    const h = 100;
    const img = grayImage(w, h);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        img.data[y * w + x] = 140 + Math.round((80 * x) / w);
      }
    }
    for (let x = 10; x < w - 10; x++) img.data[50 * w + x] = 60;

    const bin = binarizeAdaptive(img);
    // De tekstpixels zijn zwart…
    expect(bin.data[50 * w + 20]).toBe(0);
    expect(bin.data[50 * w + (w - 20)]).toBe(0); // ook aan de donkere gradiëntkant
    // …en de achtergrond is overwegend wit.
    const ink = inkRatio(bin);
    expect(ink).toBeGreaterThan(0.001);
    expect(ink).toBeLessThan(0.1);
  });

  it('binarizeGlobal splitst op de gegeven drempel', () => {
    const img = grayImage(4, 1);
    img.data.set([10, 100, 200, 250]);
    const out = binarizeGlobal(img, 120);
    expect([...out.data]).toEqual([0, 0, 255, 255]);
  });
});

describe('downscaleGray', () => {
  it('schaalt naar de doelbreedte met behoud van verhouding', () => {
    const img = grayImage(800, 400, 99);
    const out = downscaleGray(img, 200);
    expect(out.width).toBe(200);
    expect(out.height).toBe(100);
    expect(out.data[0]).toBe(99);
  });
});

describe('removeLargeBlobs — kreukels wissen, letters bewaren', () => {
  it('verwijdert grote inktvlakken maar laat lettertjes staan', () => {
    const w = 500;
    const h = 400;
    const img = grayImage(w, h);
    // "letter": 12×12 blokje
    for (let y = 50; y < 62; y++) for (let x = 50; x < 62; x++) img.data[y * w + x] = 0;
    // "kreukel": 150×80 blob
    for (let y = 200; y < 280; y++) for (let x = 100; x < 250; x++) img.data[y * w + x] = 0;

    const out = removeLargeBlobs(img);
    expect(out.data[55 * w + 55]).toBe(0); // letter blijft
    expect(out.data[240 * w + 175]).toBe(255); // blob is weg
  });

  it('verwijdert ook dunne maar lange randen (croprand)', () => {
    const w = 500;
    const h = 400;
    const img = grayImage(w, h);
    for (let y = 0; y < h; y++) for (let x = 0; x < 6; x++) img.data[y * w + x] = 0;
    const out = removeLargeBlobs(img);
    expect(out.data[200 * w + 2]).toBe(255);
  });

  it('spaart een tekstregel die via een dun vouwlijntje aan elkaar hangt', () => {
    const w = 500;
    const h = 400;
    const img = grayImage(w, h);
    // Tien "letters" van 14×14 op een rij…
    for (let i = 0; i < 10; i++) {
      const x0 = 40 + i * 40;
      for (let y = 100; y < 114; y++) for (let x = x0; x < x0 + 14; x++) img.data[y * w + x] = 0;
    }
    // …verbonden door een 1px-vouwlijn: samen >2000px, maar lage dichtheid.
    for (let x = 40; x < 40 + 9 * 40 + 14; x++) img.data[107 * w + x] = 0;
    const out = removeLargeBlobs(img);
    expect(out.data[102 * w + 45]).toBe(0); // letters blijven staan
  });
});

describe('detectPaperRect — bon zoeken vóór de OCR', () => {
  it('vindt het heldere papiervlak op een donkere tafel', () => {
    // "Tafel" van 90, "bon" van 230 in het middenrechts.
    const w = 400;
    const h = 300;
    const img = grayImage(w, h, 90);
    for (let y = 30; y < 270; y++) {
      for (let x = 150; x < 310; x++) img.data[y * w + x] = 230;
    }
    const rect = detectPaperRect(img);
    expect(rect).toBeTruthy();
    // Binnen een ruime marge rond het echte vlak (150..310 × 30..270).
    expect(rect!.x).toBeGreaterThan(120);
    expect(rect!.x + rect!.width).toBeLessThan(340);
    expect(rect!.y).toBeLessThan(60);
    expect(rect!.y + rect!.height).toBeGreaterThan(240);
  });

  it('cropt niet als er geen apart papiervlak is (egaal beeld)', () => {
    expect(detectPaperRect(grayImage(200, 200, 200))).toBeNull();
  });
});

describe('estimateSkewAngle — rechtzetten', () => {
  /** Synthetisch "document": horizontale tekstregels onder een bekende hoek.
   * Beeldconventie: y omlaag; inkt volgt y = basis + (x − cx)·tan(hoek). */
  function skewedLines(angleDeg: number): GrayImage {
    const w = 400;
    const h = 300;
    const img = grayImage(w, h);
    const tan = Math.tan((angleDeg * Math.PI) / 180);
    for (let base = 40; base < h - 40; base += 24) {
      for (let x = 20; x < w - 20; x++) {
        const y = Math.round(base + (x - w / 2) * tan);
        if (y >= 1 && y < h - 1) {
          img.data[y * w + x] = 0;
          img.data[(y + 1) * w + x] = 0; // regels 2px dik
        }
      }
    }
    return img;
  }

  it.each([3, -4, 6])('schat een scheefstand van %i° (±1°)', (angle) => {
    expect(estimateSkewAngle(skewedLines(angle))).toBeCloseTo(angle, 0);
  });

  it('meldt 0 voor recht beeld en voor beelden zonder inkt', () => {
    expect(estimateSkewAngle(skewedLines(0))).toBe(0);
    expect(estimateSkewAngle(grayImage(100, 100))).toBe(0);
  });
});
