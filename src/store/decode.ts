import { create } from 'zustand';
import { api, type DecodeResult, type Stage } from '../lib/tauri';
import { errorText } from '../lib/format';
import { loadCarrier, type LoadedCarrier } from './carrier';

interface DecodeState {
  carrier: LoadedCarrier | null;
  loading: string | null;
  loadError: string | null;
  password: string;
  seed: string;
  status: 'idle' | 'running' | 'done' | 'error';
  stage: Stage | null;
  error: string | null;
  result: DecodeResult | null;
  savedTo: string | null;
  openCarrier: (path: string) => Promise<void>;
  clearCarrier: () => void;
  patch: (p: Partial<DecodeState>) => void;
  run: () => Promise<void>;
  forget: () => Promise<void>;
}

const resetJob = { status: 'idle' as const, stage: null, error: null, result: null, savedTo: null };

export const useDecode = create<DecodeState>()((set, get) => ({
  carrier: null,
  loading: null,
  loadError: null,
  password: '',
  seed: '',
  ...resetJob,

  openCarrier: async (path) => {
    void api.forgetRevealed().catch(() => undefined);
    set({ loading: path, loadError: null, carrier: null, ...resetJob });
    try {
      const carrier = await loadCarrier(path);
      if (get().loading !== path) return;
      set({ carrier, loading: null });
    } catch (e) {
      if (get().loading !== path) return;
      set({ loading: null, loadError: errorText(e) });
    }
  },

  clearCarrier: () => {
    void api.forgetRevealed().catch(() => undefined);
    set({ carrier: null, loadError: null, ...resetJob });
  },

  patch: (p) => set(p),

  run: async () => {
    const s = get();
    if (!s.carrier || s.status === 'running') return;
    set({ status: 'running', stage: 'read', error: null, result: null, savedTo: null });
    try {
      const result = await api.decode(
        { carrier_path: s.carrier.path, password: s.password, seed: s.seed.trim() ? s.seed : null },
        (stage) => set({ stage }),
      );
      set({ status: 'done', stage: null, result });
    } catch (e) {
      set({ status: 'error', stage: null, error: errorText(e) });
    }
  },

  forget: async () => {
    await api.forgetRevealed().catch(() => undefined);
    set({ ...resetJob });
  },
}));
