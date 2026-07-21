import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import { groupByQuarter, sumCosts } from './totals';
import { buildCsv, buildXlsx, parseCsv } from './export';
import { round2 } from '../util/money';
import { makeRecord } from '../test/factories';
import { excludedCards } from '../constants/cards';

// Een gemengde dataset over meerdere kwartalen/jaren, met vrijstelling,
// privékaart en 9%-BTW — precies waar totalen uit elkaar zouden kunnen lopen.
const costs = [
  makeRecord({ date: '2026-07-06', totalInclBtw: 124.0, btw21: 21.52 }),
  makeRecord({ date: '2026-07-10', totalInclBtw: 128.11, btw21: 22.23, cardId: excludedCards()[0].id }),
  makeRecord({ date: '2026-03-19', totalInclBtw: 21.49, btw21: 4.51, btw9: 0, categoryId: 'parking' }),
  makeRecord({ date: '2026-01-05', totalInclBtw: 10.9, btw21: 0, btw9: 0.9, categoryId: 'groceries' }),
  makeRecord({ date: '2025-11-30', totalInclBtw: 50.0, btw21: 0, btw9: 0, btwExempt: true }),
  makeRecord({ date: '2025-04-01', totalInclBtw: 0.3, btw21: 0.1, btw9: 0.2 }),
];

describe('sumCosts is DE bron voor elk totaal', () => {
  it('telt totaal, btw, netto en terugvorderbaar', () => {
    const t = sumCosts(costs);
    expect(t.count).toBe(6);
    expect(t.total).toBe(round2(124.0 + 128.11 + 21.49 + 10.9 + 50 + 0.3));
    expect(t.btw).toBe(round2(21.52 + 22.23 + 4.51 + 0.9 + 0 + 0.3));
    expect(t.netto).toBe(round2(t.total - t.btw));
    // terugvorderbaar: alles behalve de privékaart-post en de vrijgestelde/0-BTW-post
    expect(t.reclaimable).toBe(round2(21.52 + 4.51 + 0.9 + 0.3));
  });
});

describe('overzicht = grootboek = CSV = XLSX (harde eis)', () => {
  it('kwartaalgroepen tellen exact op tot het grootboektotaal', () => {
    const groups = groupByQuarter(costs);
    const ledger = sumCosts(costs);
    expect(round2(groups.reduce((s, g) => s + g.totals.total, 0))).toBe(ledger.total);
    expect(round2(groups.reduce((s, g) => s + g.totals.btw, 0))).toBe(ledger.btw);
    expect(round2(groups.reduce((s, g) => s + g.totals.netto, 0))).toBe(ledger.netto);
    expect(groups.reduce((s, g) => s + g.totals.count, 0)).toBe(ledger.count);
  });

  it('de CSV telt op tot exact dezelfde totalen', () => {
    const grid = parseCsv(buildCsv(costs));
    const header = grid[0];
    const col = (name: string) => header.indexOf(name);
    const sum = (name: string) =>
      round2(grid.slice(1).reduce((s, row) => s + parseFloat(row[col(name)]), 0));

    const ledger = sumCosts(costs);
    expect(sum('totaal_incl_btw')).toBe(ledger.total);
    expect(sum('btw_totaal')).toBe(ledger.btw);
    expect(sum('netto')).toBe(ledger.netto);
  });

  it('de XLSX telt op tot exact dezelfde totalen', async () => {
    const blob = await buildXlsx(costs);
    const wb = XLSX.read(await blob.arrayBuffer(), { type: 'array' });
    const rows = XLSX.utils.sheet_to_json<Record<string, number>>(wb.Sheets['Kosten']);
    const ledger = sumCosts(costs);
    expect(round2(rows.reduce((s, r) => s + r.totaal_incl_btw, 0))).toBe(ledger.total);
    expect(round2(rows.reduce((s, r) => s + r.btw_totaal, 0))).toBe(ledger.btw);
    expect(round2(rows.reduce((s, r) => s + r.netto, 0))).toBe(ledger.netto);
  });

  it('groepering verliest of dupliceert geen records', () => {
    const groups = groupByQuarter(costs);
    const ids = groups.flatMap((g) => g.costs.map((c) => c.id)).sort();
    expect(ids).toEqual(costs.map((c) => c.id).sort());
    // nieuwste kwartaal eerst
    expect(groups[0].key).toBe('2026-Q3');
    expect(groups.at(-1)?.key).toBe('2025-Q2');
  });
});
