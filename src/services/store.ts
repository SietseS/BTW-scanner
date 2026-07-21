import { del, get, keys, set } from 'idb-keyval';
import { CostDraft, CostRecord } from '../types';
import { cardAllowsCashback } from '../constants/cards';
import { round2 } from '../util/money';
import { syncBoundFiles } from './files';

/**
 * IndexedDB is de bron van waarheid: het CostRecord[]-array, bon-foto's
 * (`img:<id>`) en PDF-archieven (`pdf:<id>`). kosten.csv / kosten.xlsx zijn
 * daarvan afgeleide exports en worden na elke mutatie herschreven (files.ts).
 */

/** BTW is terugvorderbaar als er BTW is en er niet met een privékaart is betaald. */
export function isCashbackEligible(draft: {
  totalBtw?: number;
  btw21: number;
  btw9: number;
  btwExempt: boolean;
  btwReversed: boolean;
  cardId?: string;
}): boolean {
  const btw = draft.totalBtw ?? (draft.btw21 || 0) + (draft.btw9 || 0);
  return btw > 0 && !draft.btwExempt && !draft.btwReversed && cardAllowsCashback(draft.cardId);
}

const COSTS_KEY = 'costs';
const imgKey = (id: string) => `img:${id}`;
const pdfKey = (id: string) => `pdf:${id}`;

// ---- afgeleide velden ---------------------------------------------------------

function quarterOf(dateStr: string): 1 | 2 | 3 | 4 {
  const month = Number(dateStr.slice(5, 7)) || 1;
  return (Math.floor((month - 1) / 3) + 1) as 1 | 2 | 3 | 4;
}

/**
 * DE enige plek waar afgeleide velden (jaar, kwartaal, btw_totaal, netto,
 * btw_terugvorderbaar) worden berekend — één keer, bij het wegschrijven.
 * UI, CSV, XLSX en PDF lezen ze allemaal uit het record.
 */
export function withDerived(draft: CostDraft, id: string, createdAt: string): CostRecord {
  const totalBtw = round2((draft.btw21 || 0) + (draft.btw9 || 0));
  return {
    ...draft,
    id,
    year: Number(draft.date.slice(0, 4)) || 0,
    quarter: quarterOf(draft.date),
    totalBtw,
    netto: round2(draft.totalInclBtw - totalBtw),
    cashbackEligible: isCashbackEligible({ ...draft, totalBtw }),
    createdAt,
  };
}

// ---- record-CRUD ----------------------------------------------------------------

export async function loadCosts(): Promise<CostRecord[]> {
  const costs = (await get<CostRecord[]>(COSTS_KEY)) ?? [];
  return sortByDate(costs, 'newest');
}

async function saveAll(costs: CostRecord[]): Promise<void> {
  await set(COSTS_KEY, costs);
  await syncBoundFiles(sortByDate(costs));
}

export async function addCost(draft: CostDraft, image?: Blob): Promise<CostRecord> {
  const id = crypto.randomUUID();
  const record = withDerived(draft, id, new Date().toISOString());
  if (image) {
    await set(imgKey(id), image);
    record.imageName = `${id}.jpg`;
  }
  const costs = (await get<CostRecord[]>(COSTS_KEY)) ?? [];
  await saveAll([record, ...costs]);
  return record;
}

export async function updateCost(id: string, patch: Partial<CostDraft>): Promise<CostRecord | undefined> {
  const costs = (await get<CostRecord[]>(COSTS_KEY)) ?? [];
  const idx = costs.findIndex((c) => c.id === id);
  if (idx === -1) return undefined;
  const merged = { ...costs[idx], ...patch };
  const updated = withDerived(merged, id, costs[idx].createdAt);
  updated.imageName = costs[idx].imageName;
  updated.pdfGenerated = merged.pdfGenerated ?? costs[idx].pdfGenerated;
  updated.imageDeleted = merged.imageDeleted ?? costs[idx].imageDeleted;
  costs[idx] = updated;
  await saveAll(costs);
  return updated;
}

/** Vlag-updates op het hele record (pdfGenerated / imageDeleted / imageName). */
export async function patchRecord(id: string, patch: Partial<CostRecord>): Promise<CostRecord | undefined> {
  const costs = (await get<CostRecord[]>(COSTS_KEY)) ?? [];
  const idx = costs.findIndex((c) => c.id === id);
  if (idx === -1) return undefined;
  costs[idx] = { ...costs[idx], ...patch };
  await saveAll(costs);
  return costs[idx];
}

/** Verwijder een kostenpost volledig: record + foto-blob + PDF-blob + sync. */
export async function deleteCost(id: string): Promise<void> {
  const costs = (await get<CostRecord[]>(COSTS_KEY)) ?? [];
  await del(imgKey(id));
  await del(pdfKey(id));
  await saveAll(costs.filter((c) => c.id !== id));
}

export async function getCost(id: string): Promise<CostRecord | undefined> {
  const costs = (await get<CostRecord[]>(COSTS_KEY)) ?? [];
  return costs.find((c) => c.id === id);
}

// ---- foto- en PDF-blobs ----------------------------------------------------------

export const getImage = (id: string) => get<Blob>(imgKey(id));
export const getPdf = (id: string) => get<Blob>(pdfKey(id));
export const putPdf = (id: string, blob: Blob) => set(pdfKey(id), blob);

/**
 * INVARIANT (hard vereist): de originele bonfoto mag pas weg nádat er een PDF-
 * archief is gemaakt, en alleen na expliciete bevestiging door de gebruiker.
 * Deze functie dwingt de PDF-voorwaarde ook op service-niveau af; de
 * bevestigingsdialoog zit in de UI (CostDetailView / StorageView) en foto's
 * worden nooit automatisch of als bijeffect verwijderd.
 */
export async function deleteImageBlob(id: string): Promise<void> {
  const rec = await getCost(id);
  if (!rec) throw new Error('Kostenpost niet gevonden.');
  if (!rec.pdfGenerated) {
    throw new Error('De foto kan pas verwijderd worden nadat er een PDF is gemaakt.');
  }
  await del(imgKey(id));
  await patchRecord(id, { imageDeleted: true, imageName: undefined });
}

// ---- sortering --------------------------------------------------------------------

export type SortDir = 'newest' | 'oldest';
const SORT_KEY = 'sortDir';

export function getSortDir(): SortDir {
  return localStorage.getItem(SORT_KEY) === 'oldest' ? 'oldest' : 'newest';
}

export function setSortDir(dir: SortDir): void {
  localStorage.setItem(SORT_KEY, dir);
}

/** Sorteer op datum (gelijk → aanmaaktijd) in de gekozen richting. */
export function sortByDate(costs: CostRecord[], dir: SortDir = getSortDir()): CostRecord[] {
  return costs.slice().sort((a, b) => {
    const cmp = a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt);
    return dir === 'newest' ? -cmp : cmp;
  });
}

/** Gekoppelde bestanden opnieuw schrijven met de actuele data (bv. na hervatten). */
export async function rewriteBoundFiles(): Promise<void> {
  await syncBoundFiles(sortByDate((await get<CostRecord[]>(COSTS_KEY)) ?? []));
}

// ---- opslagbeheer -------------------------------------------------------------------

export interface StorageBreakdown {
  imgBytes: number;
  pdfBytes: number;
  perRecord: Record<string, { imgBytes: number; pdfBytes: number }>;
}

/** Hoeveel ruimte foto's en PDF's innemen, totaal en per kostenpost. */
export async function storageBreakdown(): Promise<StorageBreakdown> {
  const allKeys = (await keys()) as IDBValidKey[];
  const out: StorageBreakdown = { imgBytes: 0, pdfBytes: 0, perRecord: {} };
  for (const k of allKeys) {
    if (typeof k !== 'string') continue;
    const isImg = k.startsWith('img:');
    const isPdf = k.startsWith('pdf:');
    if (!isImg && !isPdf) continue;
    const blob = await get<Blob>(k);
    const size = blob?.size ?? 0;
    const id = k.slice(4);
    const entry = (out.perRecord[id] ??= { imgBytes: 0, pdfBytes: 0 });
    if (isImg) {
      out.imgBytes += size;
      entry.imgBytes += size;
    } else {
      out.pdfBytes += size;
      entry.pdfBytes += size;
    }
  }
  return out;
}
