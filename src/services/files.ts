import { get, set, del } from 'idb-keyval';
import { CostRecord } from '../types';
import { buildCsv, buildXlsx } from './export';

/**
 * Live bestandskoppeling (File System Access API, Chrome/Edge): kosten.csv en
 * kosten.xlsx worden bij elke mutatie herschreven. De file handles staan in
 * IndexedDB en overleven een pagina-refresh; de browser zet de permissie dan
 * wel terug op "prompt". Omdat requestPermission() een gebruikersgebaar
 * vereist, schrijft de achtergrond-sync alleen bij "granted" en toont de UI
 * een "koppeling hervatten"-knop (→ resumeBindings) zolang dat niet zo is.
 */

const CSV_HANDLE_KEY = 'csvFileHandle';
const XLSX_HANDLE_KEY = 'xlsxFileHandle';
const LAST_SYNC_KEY = 'filesLastSyncedAt';

// De File System Access API zit nog niet in lib.dom van TypeScript.
type AnyHandle = any;

export interface BindingStatus {
  supported: boolean;
  csvName: string | null;
  xlsxName: string | null;
  /** true zolang er een gekoppeld bestand is waar we (nog) niet in mogen schrijven */
  needsResume: boolean;
  lastSyncedAt: string | null; // ISO, laatste geslaagde schrijfactie
}

// ---- status + listeners (voor live UI-updates) -------------------------------

const listeners = new Set<() => void>();

export function subscribeBindings(cb: () => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

function notify(): void {
  for (const cb of listeners) cb();
}

export function supportsFileBinding(): boolean {
  return typeof window !== 'undefined' && typeof (window as AnyHandle).showSaveFilePicker === 'function';
}

async function queryGranted(handle: AnyHandle): Promise<boolean> {
  try {
    return (await handle.queryPermission?.({ mode: 'readwrite' })) === 'granted';
  } catch {
    return false;
  }
}

export async function getBindingStatus(): Promise<BindingStatus> {
  const supported = supportsFileBinding();
  const csv = supported ? await get<AnyHandle>(CSV_HANDLE_KEY) : undefined;
  const xlsx = supported ? await get<AnyHandle>(XLSX_HANDLE_KEY) : undefined;
  let needsResume = false;
  if (csv && !(await queryGranted(csv))) needsResume = true;
  if (xlsx && !(await queryGranted(xlsx))) needsResume = true;
  return {
    supported,
    csvName: csv?.name ?? null,
    xlsxName: xlsx?.name ?? null,
    needsResume,
    lastSyncedAt: localStorage.getItem(LAST_SYNC_KEY),
  };
}

// ---- koppelen / ontkoppelen ---------------------------------------------------

async function bindFile(
  handleKey: string,
  suggestedName: string,
  description: string,
  accept: Record<string, string[]>
): Promise<boolean> {
  if (!supportsFileBinding()) return false;
  try {
    const handle: AnyHandle = await (window as AnyHandle).showSaveFilePicker({
      suggestedName,
      types: [{ description, accept }],
    });
    await set(handleKey, handle);
    notify();
    return true;
  } catch {
    return false; // gebruiker annuleerde de kiezer
  }
}

export function bindCsvFile(): Promise<boolean> {
  return bindFile(CSV_HANDLE_KEY, 'kosten.csv', 'CSV', { 'text/csv': ['.csv'] });
}

export function bindXlsxFile(): Promise<boolean> {
  return bindFile(XLSX_HANDLE_KEY, 'kosten.xlsx', 'Excel-werkmap', {
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['.xlsx'],
  });
}

export async function unbindCsvFile(): Promise<void> {
  await del(CSV_HANDLE_KEY);
  notify();
}

export async function unbindXlsxFile(): Promise<void> {
  await del(XLSX_HANDLE_KEY);
  notify();
}

/**
 * Permissie opnieuw vragen voor de bewaarde handles. MOET vanuit een klik
 * (gebruikersgebaar) worden aangeroepen — bv. de "koppeling hervatten"-knop.
 * Geeft terug of er daarna ten minste één bestand schrijfbaar is.
 */
export async function resumeBindings(): Promise<boolean> {
  let anyGranted = false;
  for (const key of [CSV_HANDLE_KEY, XLSX_HANDLE_KEY]) {
    const handle = await get<AnyHandle>(key);
    if (!handle) continue;
    try {
      const state = await handle.requestPermission?.({ mode: 'readwrite' });
      if (state === 'granted') anyGranted = true;
    } catch {
      // geweigerd of geen gebaar; status blijft needsResume
    }
  }
  notify();
  return anyGranted;
}

// ---- schrijven ----------------------------------------------------------------

async function writeHandle(handleKey: string, data: string | Blob): Promise<boolean> {
  const handle = await get<AnyHandle>(handleKey);
  if (!handle) return false;
  try {
    // Alleen queryPermission: requestPermission() zou hier — buiten een
    // gebruikersgebaar — falen. Zonder toestemming slaan we stil over en laat
    // de UI de hervat-knop zien.
    if (!(await queryGranted(handle))) return false;
    const writable = await handle.createWritable();
    await writable.write(data);
    await writable.close();
    return true;
  } catch {
    return false; // bestand verdwenen of toestemming ingetrokken
  }
}

/** Herschrijf de gekoppelde bestanden met de actuele data (na elke mutatie). */
export async function syncBoundFiles(costs: CostRecord[]): Promise<void> {
  const wroteCsv = await writeHandle(CSV_HANDLE_KEY, buildCsv(costs));
  const wroteXlsx = await writeHandle(XLSX_HANDLE_KEY, await buildXlsx(costs));
  if (wroteCsv || wroteXlsx) {
    localStorage.setItem(LAST_SYNC_KEY, new Date().toISOString());
  }
  notify();
}
