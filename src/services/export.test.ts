import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import { CSV_COLUMNS, NUMERIC_COLUMNS, buildCsv, buildXlsx, escapeCsvInjection, parseCsv } from './export';
import { makeRecord } from '../test/factories';
import { excludedCards } from '../constants/cards';

const tricky = [
  makeRecord({
    description: 'Kabels, stekkers en "adapters"',
    storeName: 'Van den Berg & Zn., Lochem',
  }),
  makeRecord({ description: 'Meerregelige\nomschrijving', storeName: undefined }),
  makeRecord({ description: 'Tanken', cardId: excludedCards()[0].id }),
];

describe('CSV', () => {
  it('round-trip: schrijven → parsen → opnieuw schrijven is identiek', () => {
    const csv = buildCsv(tricky);
    const grid = parseCsv(csv);
    // Terug-serialiseren met dezelfde quoting-regels levert byte-voor-byte hetzelfde op.
    const reserialized =
      grid
        .map((row) =>
          row
            .map((cell) => (/[",\n\r]/.test(cell) ? `"${cell.replace(/"/g, '""')}"` : cell))
            .join(',')
        )
        .join('\r\n') + '\r\n';
    expect(reserialized).toBe(csv);
  });

  it('komma’s, aanhalingstekens en regeleindes in omschrijvingen overleven de round-trip', () => {
    const grid = parseCsv(buildCsv(tricky));
    const header = grid[0];
    const descIdx = header.indexOf('omschrijving');
    const storeIdx = header.indexOf('winkel');
    expect(grid[1][descIdx]).toBe('Kabels, stekkers en "adapters"');
    expect(grid[1][storeIdx]).toBe('Van den Berg & Zn., Lochem');
    expect(grid[2][descIdx]).toBe('Meerregelige\nomschrijving');
  });

  it('heeft exact de kolommen uit CSV_COLUMNS, in volgorde', () => {
    const grid = parseCsv(buildCsv(tricky));
    expect(grid[0]).toEqual(CSV_COLUMNS.map(([name]) => name));
    for (const row of grid.slice(1)) expect(row).toHaveLength(CSV_COLUMNS.length);
  });

  it('privékaart-records exporteren met btw_terugvorderbaar = nee', () => {
    const grid = parseCsv(buildCsv(tricky));
    const idx = grid[0].indexOf('btw_terugvorderbaar');
    expect(grid[3][idx]).toBe('nee');
    expect(grid[1][idx]).toBe('ja');
  });

  it('beschermt tegen CSV-injectie (celwaarden die met =, +, @ beginnen)', () => {
    expect(escapeCsvInjection('=SUM(A1:A9)')).toBe("'=SUM(A1:A9)");
    expect(escapeCsvInjection('+31612345678')).toBe("'+31612345678");
    expect(escapeCsvInjection('@cmd')).toBe("'@cmd");
    expect(escapeCsvInjection('-gevaar')).toBe("'-gevaar");
    expect(escapeCsvInjection('-12.50')).toBe('-12.50'); // negatieve getallen blijven getallen
    expect(escapeCsvInjection('gewoon')).toBe('gewoon');

    const evil = makeRecord({ description: '=HYPERLINK("http://x")' });
    const grid = parseCsv(buildCsv([evil]));
    const idx = grid[0].indexOf('omschrijving');
    expect(grid[1][idx].startsWith("'=")).toBe(true);
  });
});

describe('XLSX', () => {
  it('bedragkolommen blijven numeriek in de werkmap', async () => {
    const blob = await buildXlsx(tricky);
    const wb = XLSX.read(await blob.arrayBuffer(), { type: 'array' });
    const ws = wb.Sheets['Kosten'];
    expect(ws).toBeTruthy();

    const header = CSV_COLUMNS.map(([name]) => name);
    for (const col of NUMERIC_COLUMNS) {
      const colIdx = header.indexOf(col);
      const addr = XLSX.utils.encode_cell({ r: 1, c: colIdx });
      expect(ws[addr]?.t, `kolom ${col} hoort numeriek te zijn`).toBe('n');
    }
    // en een tekstkolom is tekst
    const descAddr = XLSX.utils.encode_cell({ r: 1, c: header.indexOf('omschrijving') });
    expect(ws[descAddr]?.t).toBe('s');
  });

  it('bevat dezelfde bedragen als het record', async () => {
    const rec = makeRecord({ totalInclBtw: 124, btw21: 21.52 });
    const blob = await buildXlsx([rec]);
    const wb = XLSX.read(await blob.arrayBuffer(), { type: 'array' });
    const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets['Kosten']);
    expect(rows[0].totaal_incl_btw).toBe(124);
    expect(rows[0].btw_21).toBe(21.52);
    expect(rows[0].netto).toBe(102.48);
  });
});
