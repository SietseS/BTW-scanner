import { beforeEach, describe, expect, it } from 'vitest';
import { clear, get } from 'idb-keyval';
import {
  addCost,
  deleteCost,
  deleteImageBlob,
  getCost,
  getImage,
  getPdf,
  isCashbackEligible,
  putPdf,
  patchRecord,
  storageBreakdown,
  updateCost,
  withDerived,
} from './store';
import { makeDraft } from '../test/factories';
import { excludedCards } from '../constants/cards';

// De uitgesloten privékaarten komen uit de (test-)env, niet uit hardcoded nummers.
const [privateA, privateB] = excludedCards();

beforeEach(async () => {
  await clear();
  localStorage.clear();
});

describe('withDerived — alle afgeleide velden op één plek', () => {
  it('leidt jaar, kwartaal, btw_totaal en netto af', () => {
    const rec = withDerived(
      makeDraft({ date: '2026-07-06', totalInclBtw: 124.0, btw21: 21.52, btw9: 0 }),
      'id1',
      '2026-07-11T10:00:00.000Z'
    );
    expect(rec.year).toBe(2026);
    expect(rec.quarter).toBe(3);
    expect(rec.totalBtw).toBe(21.52);
    expect(rec.netto).toBe(102.48);
    expect(rec.cashbackEligible).toBe(true);
  });

  it.each([
    ['2026-01-15', 1],
    ['2026-03-31', 1],
    ['2026-04-01', 2],
    ['2026-06-30', 2],
    ['2026-09-01', 3],
    ['2026-12-31', 4],
  ] as const)('kwartaal van %s is Q%i', (date, quarter) => {
    expect(withDerived(makeDraft({ date }), 'x', 'c').quarter).toBe(quarter);
  });

  it('rondt netto en btw_totaal op centen af (geen float-restjes)', () => {
    const rec = withDerived(
      makeDraft({ totalInclBtw: 0.3, btw21: 0.1, btw9: 0.2 }),
      'x',
      'c'
    );
    expect(rec.totalBtw).toBe(0.3);
    expect(rec.netto).toBe(0);
  });
});

describe('isCashbackEligible — de teruggave-regels', () => {
  const base = { btw21: 21.52, btw9: 0, btwExempt: false, btwReversed: false };

  it('BTW aanwezig + geen privékaart → terugvorderbaar', () => {
    expect(isCashbackEligible({ ...base, cardId: 'other' })).toBe(true);
    expect(isCashbackEligible({ ...base, cardId: undefined })).toBe(true);
  });

  it('de twee privékaarten zijn nooit terugvorderbaar', () => {
    expect(isCashbackEligible({ ...base, cardId: privateA.id })).toBe(false);
    expect(isCashbackEligible({ ...base, cardId: privateB.id })).toBe(false);
  });

  it('zonder BTW, of vrijgesteld/verlegd → geen teruggave', () => {
    expect(isCashbackEligible({ ...base, btw21: 0, cardId: 'other' })).toBe(false);
    expect(isCashbackEligible({ ...base, btwExempt: true, cardId: 'other' })).toBe(false);
    expect(isCashbackEligible({ ...base, btwReversed: true, cardId: 'other' })).toBe(false);
  });

  it('een bestaand record op een privékaart krijgt btw_terugvorderbaar = nee', () => {
    const rec = withDerived(makeDraft({ cardId: privateB.id }), 'x', 'c');
    expect(rec.cashbackEligible).toBe(false);
  });
});

describe('CRUD met blobs', () => {
  it('addCost bewaart record + foto; deleteCost ruimt record, foto én PDF op', async () => {
    const img = new Blob(['foto'], { type: 'image/jpeg' });
    const rec = await addCost(makeDraft(), img);
    expect(await getCost(rec.id)).toBeTruthy();
    expect(await getImage(rec.id)).toBeTruthy();

    await putPdf(rec.id, new Blob(['pdf'], { type: 'application/pdf' }));
    expect(await getPdf(rec.id)).toBeTruthy();

    await deleteCost(rec.id);
    expect(await getCost(rec.id)).toBeUndefined();
    expect(await getImage(rec.id)).toBeUndefined();
    expect(await getPdf(rec.id)).toBeUndefined();
  });

  it('updateCost herberekent afgeleide velden en behoudt foto-vlaggen', async () => {
    const rec = await addCost(makeDraft(), new Blob(['foto']));
    const updated = await updateCost(rec.id, { totalInclBtw: 242, btw21: 42, date: '2026-01-02' });
    expect(updated?.netto).toBe(200);
    expect(updated?.quarter).toBe(1);
    expect(updated?.imageName).toBe(rec.imageName);
  });
});

describe('INVARIANT: foto verwijderen kan pas ná PDF en nooit automatisch', () => {
  it('weigert de foto te verwijderen zolang er geen PDF is', async () => {
    const rec = await addCost(makeDraft(), new Blob(['foto']));
    await expect(deleteImageBlob(rec.id)).rejects.toThrow(/pas verwijderd worden nadat er een PDF/);
    expect(await getImage(rec.id)).toBeTruthy(); // foto onaangetast
    expect((await getCost(rec.id))?.imageDeleted).toBe(false);
  });

  it('verwijdert de foto wél na PDF-generatie, en geeft de opslag echt terug', async () => {
    const rec = await addCost(makeDraft(), new Blob(['foto']));
    await putPdf(rec.id, new Blob(['pdf']));
    await patchRecord(rec.id, { pdfGenerated: true });

    await deleteImageBlob(rec.id);
    expect(await getImage(rec.id)).toBeUndefined(); // blob echt weg uit IndexedDB
    const after = await getCost(rec.id);
    expect(after?.imageDeleted).toBe(true);
    expect(after?.imageName).toBeUndefined();
    expect(await getPdf(rec.id)).toBeTruthy(); // PDF blijft
  });

  it('bestaat niet → duidelijke fout', async () => {
    await expect(deleteImageBlob('bestaat-niet')).rejects.toThrow(/niet gevonden/);
  });
});

describe('storageBreakdown', () => {
  it('telt foto- en PDF-bytes per record en totaal', async () => {
    const rec = await addCost(makeDraft(), new Blob(['x'.repeat(1000)]));
    await putPdf(rec.id, new Blob(['y'.repeat(500)]));
    const s = await storageBreakdown();
    expect(s.imgBytes).toBe(1000);
    expect(s.pdfBytes).toBe(500);
    expect(s.perRecord[rec.id]).toEqual({ imgBytes: 1000, pdfBytes: 500 });
  });
});

describe('kosten-array in IndexedDB', () => {
  it('is de bron van waarheid (idb-key "costs")', async () => {
    const rec = await addCost(makeDraft());
    const raw = await get<unknown[]>('costs');
    expect(raw).toHaveLength(1);
    expect((raw?.[0] as { id: string }).id).toBe(rec.id);
  });
});
