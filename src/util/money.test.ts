import { describe, expect, it } from 'vitest';
import { btwShare, parseAmountInput, round2 } from './money';

describe('round2', () => {
  it('rondt af op hele centen', () => {
    expect(round2(1.005)).toBe(1.01);
    expect(round2(21.514999)).toBe(21.51);
    expect(round2(0.1 + 0.2)).toBe(0.3);
    expect(round2(-1.005)).toBe(-1);
  });
});

describe('btwShare — de 🧮-calculator', () => {
  it('berekent 21% BTW als 21/121 van het totaal', () => {
    expect(btwShare(121, 21)).toBe(21);
    expect(btwShare(124.0, 21)).toBe(21.52); // Shell-bon
    expect(btwShare(128.11, 21)).toBe(22.23); // AVIA-bon
    expect(btwShare(1, 21)).toBe(0.17); // 0.17355 → afgerond op centen
  });

  it('berekent 9% BTW als 9/109 van het totaal', () => {
    expect(btwShare(109, 9)).toBe(9);
    expect(btwShare(21.49, 9)).toBe(1.77); // 1.7745…
    expect(btwShare(1, 9)).toBe(0.08); // 0.08256 → 0.08
  });

  it('is 0 voor lege of ongeldige totalen', () => {
    expect(btwShare(0, 21)).toBe(0);
    expect(btwShare(-5, 21)).toBe(0);
    expect(btwShare(NaN, 9)).toBe(0);
  });
});

describe('parseAmountInput', () => {
  it('accepteert komma en punt als decimaalteken', () => {
    expect(parseAmountInput('12,34')).toBe(12.34);
    expect(parseAmountInput('12.34')).toBe(12.34);
    expect(parseAmountInput('')).toBe(0);
    expect(parseAmountInput('abc')).toBe(0);
  });
});
