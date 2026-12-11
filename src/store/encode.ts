import { create } from 'zustand';
import { api, type AudioDiff, type CipherId, type Depth, type EncodeResult, type Pixels, type Stage } from '../lib/tauri';
import { errorText } from '../lib/format';
import { loadCarrier, type LoadedCarrier } from './carrier';
import { useSettings } from './settings';

export type PayloadMode = 'file' | 'text';
export type EncodeView = 'image' | 'low' | 'changes';

interface EncodeState {
  carrier: LoadedCarrier | null;
  loading: string | null;
  loadError: string | null;
  mode: PayloadMode;
  payloadPath: string | null;
  payloadSize: number;
  text: string;
  password: string;
  bits: Depth;
  cipher: CipherId;
  seed: string;
  view: EncodeView;
  status: 'idle' | 'running' | 'done' | 'error';
  stage: Stage | null;
  error: string | null;
  result: EncodeResult | null;
  after: Pixels | null;
  audioDiff: AudioDiff | null;
  openCarrier: (path: string) => Promise<void>;
  clearCarrier: () => LoadedCarrier | null;
  restoreCarrier: (c: LoadedCarrier) => void;
  setPayloadFile: (path: string) => Promise<void>;
  clearPayload: () => void;
  patch: (p: Partial<EncodeState>) => void;
  run: (outputPath: string) => Promise<void>;
  dismissResult: () => void;
}

const resetJob = { status: 'idle' as const, stage: null, error: null, result: null, after: null, audioDiff: null };

export const useEncode = create<EncodeState>()((set, get) => ({
  carrier: null,
  loading: null,
  loadError: null,
  mode: 'text',
  payloadPath: null,
  payloadSize: 0,
  text: '',
  password: '',
  bits: 1,
  cipher: useSettings.getState().cipher,
  seed: '',
  view: 'image',
  ...resetJob,

  openCarrier: async (path) => {
    set({ loading: path, loadError: null, carrier: null, view: 'image', ...resetJob });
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
    const previous = get().carrier;
    set({ carrier: null, loadError: null, view: 'image', ...resetJob });
    return previous;
  },

  restoreCarrier: (c) => set({ carrier: c, view: 'image', ...resetJob }),

  setPayloadFile: async (path) => {
    let size = 0;
    try {
      size = await api.fileSize(path);
    } catch {
      size = 0;
    }
    set({ payloadPath: path, payloadSize: size, mode: 'file', ...resetJob });
  },

  clearPayload: () => set({ payloadPath: null, payloadSize: 0, ...resetJob }),

  patch: (p) => set(p),

  run: async (outputPath) => {
    const s = get();
    if (!s.carrier || s.status === 'running') return;
    const payload =
      s.mode === 'file' && s.payloadPath ? { kind: 'file' as const, path: s.payloadPath } : { kind: 'text' as const, text: s.text };
    set({ status: 'running', stage: 'read', error: null, result: null, after: null, audioDiff: null });
    try {
      const result = await api.encode(
        {
          carrier_path: s.carrier.path,
          output_path: outputPath,
          payload,
          cipher: s.cipher,
          password: s.password,
          bits: s.bits,
          seed: s.seed.trim() ? s.seed : null,
        },
        (stage) => set({ stage }),
      );
      set({ status: 'done', stage: null, result, view: 'changes' });
      const carrier = get().carrier;
      if (!carrier) return;
      if (carrier.info.kind === 'image') {
        const after = await api.pixels(result.output_path).catch(() => null);
        set({ after });
      } else {
        const audioDiff = await api.compareAudio(carrier.path, result.output_path, 1200).catch(() => null);
        set({ audioDiff });
      }
    } catch (e) {
      set({ status: 'error', stage: null, error: errorText(e) });
    }
  },

  dismissResult: () => set({ ...resetJob, view: 'image' }),
}));
