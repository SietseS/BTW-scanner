import { CostRecord } from '../types';
import { findCategory } from '../constants/categories';
import { paymentMethodLabel } from '../constants/paymentMethods';
import { cardLabel } from '../constants/cards';

/**
 * kosten.csv en kosten.xlsx worden uit ÉÉN kolomdefinitie opgebouwd, zodat de
 * twee exports nooit uit elkaar kunnen lopen. Alle afgeleide velden (jaar,
 * kwartaal, netto, btw_totaal, btw_terugvorderbaar, …) komen rechtstreeks uit
 * het CostRecord — berekend in withDerived(), nergens anders.
 */
export const CSV_COLUMNS: Array<[string, (c: CostRecord) => string | number | boolean]> = [
  ['id', (c) => c.id],
  ['datum', (c) => c.date],
  ['jaar', (c) => c.year],
  ['kwartaal', (c) => `Q${c.quarter}`],
  ['omschrijving', (c) => c.description],
  ['winkel', (c) => c.storeName ?? ''],
  ['totaal_incl_btw', (c) => c.totalInclBtw.toFixed(2)],
  ['btw_21', (c) => c.btw21.toFixed(2)],
  ['btw_9', (c) => c.btw9.toFixed(2)],
  ['btw_totaal', (c) => c.totalBtw.toFixed(2)],
  ['netto', (c) => c.netto.toFixed(2)],
  ['btw_vrijgesteld', (c) => (c.btwExempt ? 'ja' : 'nee')],
  ['btw_verlegd', (c) => (c.btwReversed ? 'ja' : 'nee')],
  ['betaalmethode', (c) => paymentMethodLabel(c.paymentMethod)],
  ['betaalkaart', (c) => cardLabel(c.cardId)],
  ['btw_terugvorderbaar', (c) => (c.cashbackEligible ? 'ja' : 'nee')],
  ['categorie', (c) => findCategory(c.categoryId)?.label ?? c.categoryId],
  ['aftrekbaar', (c) => (c.isDeductible ? 'ja' : 'nee')],
  ['pdf_gemaakt', (c) => (c.pdfGenerated ? 'ja' : 'nee')],
  ['foto_verwijderd', (c) => (c.imageDeleted ? 'ja' : 'nee')],
  ['aangemaakt_op', (c) => c.createdAt],
];

/**
 * CSV-injectie afweren: een cel die met =, +, @ of een tab begint (of met een
 * minteken zonder dat het een getal is) kan in Excel als formule uitgevoerd
 * worden. Zo'n cel krijgt een apostrof-prefix — Excel toont hem dan als tekst.
 */
export function escapeCsvInjection(s: string): string {
  if (/^[=+@\t\r]/.test(s)) return `'${s}`;
  if (/^-/.test(s) && !/^-\d+([.,]\d+)?$/.test(s)) return `'${s}`;
  return s;
}

function csvCell(value: string | number | boolean): string {
  const s = escapeCsvInjection(String(value));
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** RFC-4180 CSV (CRLF, aanhalingstekens waar nodig). Volgorde = aangeleverde volgorde. */
export function buildCsv(costs: CostRecord[]): string {
  const header = CSV_COLUMNS.map(([name]) => name).join(',');
  const rows = costs.map((c) => CSV_COLUMNS.map(([, fn]) => csvCell(fn(c))).join(','));
  return [header, ...rows].join('\r\n') + '\r\n';
}

/**
 * Minimale RFC-4180-parser (aanhalingstekens, dubbele quotes, komma's en
 * regeleindes ín cellen). Gebruikt door de round-trip-tests.
 */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;
  let i = 0;
  const pushCell = () => {
    row.push(cell);
    cell = '';
  };
  const pushRow = () => {
    pushCell();
    rows.push(row);
    row = [];
  };
  while (i < text.length) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i += 2;
          continue;
        }
        inQuotes = false;
        i++;
        continue;
      }
      cell += ch;
      i++;
      continue;
    }
    if (ch === '"') {
      inQuotes = true;
      i++;
      continue;
    }
    if (ch === ',') {
      pushCell();
      i++;
      continue;
    }
    if (ch === '\r' && text[i + 1] === '\n') {
      pushRow();
      i += 2;
      continue;
    }
    if (ch === '\n') {
      pushRow();
      i++;
      continue;
    }
    cell += ch;
    i++;
  }
  if (cell !== '' || row.length) pushRow();
  return rows;
}

// Bedragkolommen blijven in Excel numeriek (geen tekst).
export const NUMERIC_COLUMNS = new Set([
  'jaar',
  'totaal_incl_btw',
  'btw_21',
  'btw_9',
  'btw_totaal',
  'netto',
]);

function xlsxRow(c: CostRecord): Record<string, string | number> {
  const row: Record<string, string | number> = {};
  for (const [name, fn] of CSV_COLUMNS) {
    const raw = fn(c);
    row[name] = NUMERIC_COLUMNS.has(name)
      ? Number(raw)
      : escapeCsvInjection(String(raw));
  }
  return row;
}

/** Echte .xlsx-werkmap (één blad "Kosten") als Blob. Volgorde = aangeleverde volgorde. */
export async function buildXlsx(costs: CostRecord[]): Promise<Blob> {
  const XLSX = await import('xlsx');
  const header = CSV_COLUMNS.map(([name]) => name);
  const ws = XLSX.utils.json_to_sheet(costs.map(xlsxRow), { header });
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Kosten');
  const out = XLSX.write(wb, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer;
  return new Blob([out], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
}

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Download-fallback (alle browsers): CSV naar de Downloads-map. */
export function downloadCsv(costs: CostRecord[], filename = 'kosten.csv'): void {
  triggerDownload(new Blob([buildCsv(costs)], { type: 'text/csv;charset=utf-8' }), filename);
}

/** Download-fallback (alle browsers): Excel naar de Downloads-map. */
export async function downloadXlsx(costs: CostRecord[], filename = 'kosten.xlsx'): Promise<void> {
  triggerDownload(await buildXlsx(costs), filename);
}
