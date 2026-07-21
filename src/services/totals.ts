import { CostRecord } from '../types';
import { round2 } from '../util/money';

/**
 * DE ene bron voor elk getoond totaal. Overzicht (kwartaalkoppen), grootboek
 * (voettotalen) en de exports tellen allemaal via sumCosts() — zo kán er geen
 * verschil ontstaan tussen wat schermen en bestanden laten zien. De tests in
 * totals.test.ts bewaken dat overzicht = grootboek = CSV = XLSX.
 */
export interface CostTotals {
  count: number;
  total: number; // som totaal incl. BTW
  btw: number; // som btw_totaal
  netto: number; // som netto
  reclaimable: number; // som btw_totaal van terugvorderbare posten
}

export function sumCosts(costs: CostRecord[]): CostTotals {
  let total = 0;
  let btw = 0;
  let netto = 0;
  let reclaimable = 0;
  for (const c of costs) {
    total += c.totalInclBtw;
    btw += c.totalBtw;
    netto += c.netto;
    if (c.cashbackEligible) reclaimable += c.totalBtw;
  }
  return {
    count: costs.length,
    total: round2(total),
    btw: round2(btw),
    netto: round2(netto),
    reclaimable: round2(reclaimable),
  };
}

export interface QuarterGroup {
  key: string;
  year: number;
  quarter: number;
  costs: CostRecord[];
  totals: CostTotals;
}

/** Groepeer per kwartaal (nieuwste eerst), met sumCosts()-totalen per groep. */
export function groupByQuarter(costs: CostRecord[]): QuarterGroup[] {
  const map = new Map<string, CostRecord[]>();
  for (const c of costs) {
    const key = `${c.year}-Q${c.quarter}`;
    const list = map.get(key);
    if (list) list.push(c);
    else map.set(key, [c]);
  }
  return [...map.entries()]
    .map(([key, list]) => ({
      key,
      year: list[0].year,
      quarter: list[0].quarter,
      costs: list,
      totals: sumCosts(list),
    }))
    .sort((a, b) => b.year - a.year || b.quarter - a.quarter);
}
