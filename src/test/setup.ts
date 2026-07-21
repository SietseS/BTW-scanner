// IndexedDB bestaat niet in de testomgeving; fake-indexeddb geeft idb-keyval
// een volwaardige in-memory implementatie.
import 'fake-indexeddb/auto';
import { Blob as NodeBlob } from 'node:buffer';

// happy-dom's Blob overleeft de structured clone van fake-indexeddb niet
// (komt terug als kaal object); Node's Blob wél. In de browser speelt dit niet.
Object.defineProperty(globalThis, 'Blob', { value: NodeBlob, configurable: true });

// vitest + happy-dom leveren geen werkende localStorage (kaal object zonder
// getItem/setItem); een minimale in-memory Storage volstaat voor de tests.
if (typeof globalThis.localStorage?.getItem !== 'function') {
  const backing = new Map<string, string>();
  const storage: Storage = {
    get length() {
      return backing.size;
    },
    clear: () => backing.clear(),
    getItem: (k) => (backing.has(k) ? backing.get(k)! : null),
    key: (i) => [...backing.keys()][i] ?? null,
    removeItem: (k) => void backing.delete(k),
    setItem: (k, v) => void backing.set(k, String(v)),
  };
  Object.defineProperty(globalThis, 'localStorage', { value: storage, configurable: true });
}
