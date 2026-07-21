import { CostDraft, CostRecord } from '../types';
import { withDerived } from '../services/store';

let seq = 0;

export function makeDraft(overrides: Partial<CostDraft> = {}): CostDraft {
  return {
    date: '2026-07-06',
    description: 'Tanken',
    storeName: 'Shell',
    totalInclBtw: 124.0,
    btw21: 21.52,
    btw9: 0,
    btwExempt: false,
    btwReversed: false,
    paymentMethod: 'bank',
    cardId: 'other',
    categoryId: 'fuel',
    isDeductible: true,
    pdfGenerated: false,
    imageDeleted: false,
    ...overrides,
  };
}

export function makeRecord(overrides: Partial<CostDraft> = {}): CostRecord {
  seq += 1;
  return withDerived(makeDraft(overrides), `test-${seq}`, `2026-07-11T10:00:${String(seq % 60).padStart(2, '0')}.000Z`);
}
