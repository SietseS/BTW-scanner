import { describe, expect, it } from 'vitest';
import {
  guessCategoryId,
  normalizeAmount,
  parseCardLast4,
  parseReceiptText,
  readAmounts,
} from './parseReceipt';
// ÉCHTE OCR-uitvoer van de twee fixture-bonnen, gegenereerd met de volledige
// app-pipeline (voorbewerking + tesseract) via scripts/capture-ocr-fixtures.mjs.
import aviaOcr from './__fixtures__/avia.ocr.txt?raw';
import shellOcr from './__fixtures__/shell.ocr.txt?raw';

// De bonnen zijn van juli 2026; datumvalidatie krijgt een vaste "vandaag".
const NOW = new Date(2026, 6, 11);

describe('AVIA-bon — echte OCR-tekst (€ 128,11 / € 22,23 BTW)', () => {
  const parsed = parseReceiptText(aviaOcr, { now: NOW });

  it('leest het totaal van de TOTAAL-regel', () => {
    expect(parsed.total).toBe(128.11);
  });

  it('herstelt de 21%-BTW uit de netto/btw-tabel (het tarief zelf is verminkt)', () => {
    expect(parsed.btw21).toBe(22.23);
    expect(parsed.btw9).toBeUndefined();
  });

  it('leest de datum (10-07-2026)', () => {
    expect(parsed.date).toBe('2026-07-10');
  });

  it('herkent winkel, kaart en betaalmethode', () => {
    expect(parsed.storeName).toBe('AVIA');
    expect(parsed.cardLast4).toBe('1002'); // privé-Amex → UI waarschuwt, kiest nooit
    expect(parsed.paymentMethod).toBe('creditcard');
  });

  it('stelt Brandstof voor als kostensoort', () => {
    expect(parsed.categoryId).toBe('fuel');
  });

  it('bedragen zijn onderling consistent — geen waarschuwingen', () => {
    expect(parsed.warnings).toEqual([]);
    // netto + btw = totaal én btw ≈ 21/121 · totaal
    expect(105.88 + 22.23).toBeCloseTo(128.11, 2);
  });
});

describe('Shell-bon — echte OCR-tekst (€ 124,00 / € 21,52 BTW)', () => {
  const parsed = parseReceiptText(shellOcr, { now: NOW });

  it('herstelt het totaal uit netto + BTW (de TOTAAL-regel is verminkt) en markeert het ter controle', () => {
    expect(parsed.total).toBe(124.0);
    expect(parsed.checkFields).toContain('total');
    expect(parsed.warnings.join(' ')).toMatch(/netto \+ BTW/i);
  });

  it('leest de 21%-BTW van de tariefregel', () => {
    expect(parsed.btw21).toBe(21.52);
    expect(parsed.btw9).toBeUndefined();
  });

  it('leest de transactiedatum en negeert de Vervaldatum (31/12/29)', () => {
    expect(parsed.date).toBe('2026-07-06');
  });

  it('herkent winkel, kaart en betaalmethode', () => {
    expect(parsed.storeName).toBe('Shell');
    expect(parsed.cardLast4).toBe('3902'); // privé-ABN → UI waarschuwt, kiest nooit
    expect(parsed.paymentMethod).toBe('bank');
  });

  it('stelt Brandstof voor als kostensoort', () => {
    expect(parsed.categoryId).toBe('fuel');
  });
});

describe('gedocumenteerde OCR-ruis (uit CLAUDE.md, eerder echt waargenomen)', () => {
  it('tarief verminkt ("21.00" → "Ze") + weggevallen decimalen ("2152", "10248")', () => {
    const text = [
      'SHELL EXPRESS LOCHEM',
      'TOTAAL € 124.00',
      'BTW Ze % € 2152',
      'Netto € 10248',
    ].join('\n');
    const p = parseReceiptText(text, { now: NOW });
    expect(p.total).toBe(124.0);
    expect(p.btw21).toBe(21.52); // hersteld uit totaal − netto, tarief via verhouding
  });

  it('netto/btw-kopregel met de bedragen op de volgende regel', () => {
    const text = [
      'AVIA Lochem',
      'TOTAAL € 128.11',
      'BTW type % Netto BTW bedrag',
      '2 2000 € 105.88 € 22,23',
    ].join('\n');
    const p = parseReceiptText(text, { now: NOW });
    expect(p.total).toBe(128.11);
    expect(p.btw21).toBe(22.23);
  });
});

describe('datumvalidatie — plausibel of leeg', () => {
  it('weigert een toekomstige datum', () => {
    const p = parseReceiptText('Bakkerij\nDatum 24-12-2027\nTOTAAL € 10,00', { now: NOW });
    expect(p.date).toBeUndefined();
    expect(p.warnings.join(' ')).toMatch(/datum/i);
  });

  it('weigert een datum ouder dan ~7 jaar', () => {
    const p = parseReceiptText('Datum 01-01-2015\nTOTAAL € 10,00', { now: NOW });
    expect(p.date).toBeUndefined();
  });

  it('weigert een niet-bestaande kalenderdatum (31-02)', () => {
    const p = parseReceiptText('Datum 31-02-2026\nTOTAAL € 10,00', { now: NOW });
    expect(p.date).toBeUndefined();
  });

  it('een "Datum"-regel wint van losse datums elders op de bon', () => {
    const p = parseReceiptText('geprint 01-07-2026\nDatum 06-07-2026\nTOTAAL € 10,00', {
      now: NOW,
    });
    expect(p.date).toBe('2026-07-06');
  });

  it('negeert Vervaldatum-regels', () => {
    const p = parseReceiptText('Vervaldatum 31/12/25\nTOTAAL € 10,00', { now: NOW });
    expect(p.date).toBeUndefined();
  });

  it('accepteert dag-maand-jaar met tweecijferig jaar', () => {
    const p = parseReceiptText('06-07-26 11:20\nTOTAAL € 10,00', { now: NOW });
    expect(p.date).toBe('2026-07-06');
  });
});

describe('bedragvalidatie — consistent of gemarkeerd', () => {
  it('markeert een 21%-BTW die niet bij het totaal past als "controleer dit"', () => {
    const p = parseReceiptText('TOTAAL € 100,00\nBTW 21% € 30,00', { now: NOW });
    expect(p.warnings.join(' ')).toMatch(/21\/121/);
    expect(p.checkFields).toContain('btw21');
    expect(p.checkFields).toContain('total');
  });

  it('accepteert een kloppende 21%-BTW zonder waarschuwing', () => {
    const p = parseReceiptText('TOTAAL € 121,00\nBTW 21% € 21,00', { now: NOW });
    expect(p.btw21).toBe(21);
    expect(p.warnings).toEqual([]);
  });

  it('negeert BTW-bedragen groter dan het totaal', () => {
    const p = parseReceiptText('TOTAAL € 10,00\nBTW 21% € 250,00', { now: NOW });
    expect(p.btw21).toBeUndefined();
    expect(p.warnings.join(' ')).toMatch(/genegeerd/);
  });

  it('gebruikt bij ontbrekende TOTAAL-regel het hoogste bedrag, met waarschuwing', () => {
    const p = parseReceiptText('Artikel € 4,50\nArtikel € 12,00', { now: NOW });
    expect(p.total).toBe(12.0);
    expect(p.checkFields).toContain('total');
  });

  it('literprijzen en volumes tellen niet als geldbedrag', () => {
    const p = parseReceiptText('Prijs € 2.679/l\nVolume 55.63\nTOTAAL € 124,00', { now: NOW });
    expect(p.total).toBe(124.0);
  });

  it('9%-BTW: herstelde bedragen krijgen het juiste tarief via de verhouding', () => {
    const p = parseReceiptText('TOTAAL € 109,00\nNetto € 100,00\nBTW € 9,00', { now: NOW });
    expect(p.btw9).toBe(9);
    expect(p.btw21).toBeUndefined();
  });
});

describe('winkelnaam — herkenbaar of leeg', () => {
  it('haalt een bekende keten uit ruizige tekst', () => {
    expect(parseReceiptText('gE SHELL EXPRESS LOCHEM EE', { now: NOW }).storeName).toBe('Shell');
    expect(parseReceiptText('Q-Park Centrum\nTOTAAL € 4,50', { now: NOW }).storeName).toBe(
      'Q-Park'
    );
  });

  it('laat het veld leeg bij OCR-rommel — het gedocumenteerde "gE — Jodi á"-geval', () => {
    const p = parseReceiptText('gE — Jodi á\nParkeren\nTOTAAL € 21,49', { now: NOW });
    expect(p.storeName).toBeUndefined();
  });

  it('adres-, KVK- en telefoonregels zijn nooit een winkelnaam', () => {
    const p = parseReceiptText(
    'Zutphenseweg 2a\n7241 KR Lochem\nKvK 12345678\nTOTAAL € 5,00',
      { now: NOW }
    );
    expect(p.storeName).toBeUndefined();
  });

  it('een nette all-caps kopregel wordt titel-case', () => {
    const p = parseReceiptText('BAKKERIJ JANSEN\nTOTAAL € 5,00', { now: NOW });
    expect(p.storeName).toBe('Bakkerij Jansen');
  });
});

describe('kaart & betaalmethode', () => {
  it('leest de laatste 4 cijfers achter een maskeringsreeks', () => {
    expect(parseCardLast4('AMERICAN EXPRESS: kkkkkkkkkkk 1002 OT')).toBe('1002');
    expect(parseCardLast4('***********3902 OT')).toBe('3902');
  });

  it('vindt de 4 cijfers vlak na een kaartmerk-regel, maar nooit een jaartal', () => {
    expect(parseCardLast4('Mastercard\nvoids k3902f\nVolgnummer PAN 03')).toBe('3902');
    expect(parseCardLast4('Mastercard\nGeldig tot 2026')).toBeUndefined();
  });

  it('geen kaart → undefined', () => {
    expect(parseCardLast4('TOTAAL € 12,00\nContant betaald')).toBeUndefined();
  });
});

describe('kostensoort-suggesties', () => {
  it.each([
    ['Pomp 7 Euro 95 E10', 'fuel'],
    ['Q-Park uitrijkaart', 'parking'],
    ['PARKEREN ZONE 3', 'parking'],
    ['NS treinkaartje Amsterdam', 'public_transport'],
    ['Albert Heijn bonuskaart', 'groceries'],
    ['Hotel overnachting', 'accommodation'],
    ['PostNL pakketzegel', 'shipping'],
  ])('"%s" → %s', (text, expected) => {
    expect(guessCategoryId(text)).toBe(expected);
  });

  it('geen herkenbare hint → geen suggestie', () => {
    expect(guessCategoryId('Diversen kassabon')).toBeUndefined();
  });
});

describe('bedrag-parsing (normalizeAmount / readAmounts)', () => {
  it('begrijpt NL- en gemengde notaties', () => {
    expect(normalizeAmount('1.234,56')).toBe(1234.56);
    expect(normalizeAmount('124,00')).toBe(124);
    expect(normalizeAmount('128.11')).toBe(128.11);
    expect(normalizeAmount('102. 48')).toBe(102.48); // OCR-spatie na decimaalteken
  });

  it('valt terug op euro-bedrag-zonder-decimaalpunt als centen ("€ 2152" → 21,52)', () => {
    expect(readAmounts('BTW € 2152')).toEqual([21.52]);
    expect(readAmounts('Netto € 10248')).toEqual([102.48]);
  });

  it('halveert een gewoon bedrag met spatieruis niet ("€ 102. 48" is 102,48, geen 1,02)', () => {
    expect(readAmounts('Netto € 102. 48')).toEqual([102.48]);
  });

  it('leest "code 543814" niet als bedrag', () => {
    expect(readAmounts('Autor. code 543814')).toEqual([]);
  });
});
