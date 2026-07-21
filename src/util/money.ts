/**
 * Al het geldrekenwerk van de app loopt door deze twee functies, zodat afronding
 * overal identiek is (bedragen zijn euro's met maximaal 2 decimalen).
 */

/** Rond af op hele centen (2 decimalen). */
export function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

/**
 * Het BTW-aandeel in een totaalbedrag inclusief BTW: rate/(100+rate) van het
 * totaal, afgerond op centen. 21% → 21/121, 9% → 9/109.
 */
export function btwShare(totalInclBtw: number, rate: 21 | 9): number {
  if (!Number.isFinite(totalInclBtw) || totalInclBtw <= 0) return 0;
  return round2((totalInclBtw * rate) / (100 + rate));
}

/** Parse gebruikersinvoer ("12,34" of "12.34") naar een getal; ongeldig → 0. */
export function parseAmountInput(s: string): number {
  const n = parseFloat(s.replace(',', '.'));
  return Number.isFinite(n) ? n : 0;
}
