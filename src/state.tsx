import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  ReactNode,
} from 'react';
import { CostRecord, ParsedReceipt } from './types';
import { loadCosts } from './services/store';

/** Transient data handed from CaptureView → DetermineCostView (blobs can't ride in URLs). */
export interface PendingCapture {
  imageBlob?: Blob;
  parsed?: ParsedReceipt;
  editId?: string; // set when editing an existing cost
}

interface AppState {
  costs: CostRecord[];
  loading: boolean;
  reloadCosts: () => Promise<void>;
  pending: PendingCapture | null;
  setPending: (p: PendingCapture | null) => void;
}

const Ctx = createContext<AppState | null>(null);

export function AppProvider({ children }: { children: ReactNode }) {
  const [costs, setCosts] = useState<CostRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [pending, setPending] = useState<PendingCapture | null>(null);

  const reloadCosts = useCallback(async () => {
    setCosts(await loadCosts());
    setLoading(false);
  }, []);

  useEffect(() => {
    void reloadCosts();
  }, [reloadCosts]);

  const value = useMemo<AppState>(
    () => ({ costs, loading, reloadCosts, pending, setPending }),
    [costs, loading, reloadCosts, pending]
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useApp(): AppState {
  const v = useContext(Ctx);
  if (!v) throw new Error('useApp must be used within AppProvider');
  return v;
}
