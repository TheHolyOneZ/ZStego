import { Channel, invoke } from '@tauri-apps/api/core';
import { openUrl, revealItemInDir } from '@tauri-apps/plugin-opener';

export type Stage = 'read' | 'key' | 'seal' | 'embed' | 'write' | 'verify' | 'extract' | 'open';
export type CipherId = 'aes-gcm' | 'chacha20';
export type Depth = 1 | 2 | 3 | 4;

export const STAGE_TEXT: Record<Stage, string> = {
  read: 'Reading the carrier',
  key: 'Deriving the key',
  seal: 'Compressing and encrypting',
  embed: 'Writing the low bits',
  write: 'Saving the file',
  verify: 'Reading the saved file back',
  extract: 'Collecting the low bits',
  open: 'Decrypting',
};

export const CIPHERS: { id: CipherId; label: string }[] = [
  { id: 'aes-gcm', label: 'AES-256-GCM' },
  { id: 'chacha20', label: 'ChaCha20-Poly1305' },
];

export function cipherLabel(id: string): string {
  return CIPHERS.find((c) => c.id === id)?.label ?? id;
}

export interface LegacyPeek {
  cipher: CipherId;
  bits: number;
  payload_bytes: number;
}

export interface CarrierInfo {
  kind: 'image' | 'audio';
  format: 'png' | 'bmp' | 'jpeg' | 'wav' | 'flac';
  file_bytes: number;
  width: number | null;
  height: number | null;
  layout: 'gray' | 'gray-alpha' | 'rgb' | 'rgba' | null;
  sample_rate: number | null;
  channels: number | null;
  bits_per_sample: number | null;
  frames: number | null;
  slots: number;
  capacity: [number, number, number, number];
  legacy: LegacyPeek | null;
}

export type PayloadSource = { kind: 'file'; path: string } | { kind: 'text'; text: string };

export interface EncodeRequest {
  carrier_path: string;
  output_path: string;
  payload: PayloadSource;
  cipher: CipherId;
  password: string;
  bits: Depth;
  seed: string | null;
}

export interface EncodeResult {
  output_path: string;
  payload_bytes: number;
  stored_bytes: number;
  capacity_bytes: number;
  used_pct: number;
  output_bytes: number;
  changed_slots: number;
  total_slots: number;
  cipher: CipherId;
  bits: Depth;
}

export interface DecodeRequest {
  carrier_path: string;
  password: string;
  seed: string | null;
}

export type Preview =
  | { kind: 'text'; text: string; truncated: boolean }
  | { kind: 'image'; mime: string; data: string }
  | { kind: 'hex'; hex: string; truncated: boolean };

export interface DecodeResult {
  format_version: number;
  cipher: CipherId;
  bits: Depth;
  kind: 'text' | 'file';
  name: string | null;
  size: number;
  preview: Preview;
}

export interface Waveform {
  frames: number;
  sample_rate: number;
  channels: number;
  peaks: [number, number][];
}

export interface AudioDiff {
  frames: number;
  samples: number;
  changed: number;
  max_change: number;
  buckets: number[];
}

export interface Pixels {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

function decodePixels(buf: ArrayBuffer): Pixels {
  const view = new DataView(buf);
  const width = view.getUint32(0, true);
  const height = view.getUint32(4, true);
  const px = { width, height } as Pixels;
  Object.defineProperty(px, 'data', { value: new Uint8ClampedArray(buf, 8, width * height * 4), enumerable: false });
  return px;
}

function withProgress<T>(command: string, request: unknown, onStage: (s: Stage) => void): Promise<T> {
  const channel = new Channel<Stage>();
  channel.onmessage = onStage;
  return invoke<T>(command, { request, onProgress: channel });
}

export const api = {
  analyze: (path: string) => invoke<CarrierInfo>('analyze_carrier', { path }),
  pixels: async (path: string) => decodePixels(await invoke<ArrayBuffer>('read_pixels', { path })),
  waveform: (path: string, buckets: number) => invoke<Waveform>('read_waveform', { path, buckets }),
  compareAudio: (original: string, other: string, buckets: number) =>
    invoke<AudioDiff>('compare_audio', { original, other, buckets }),
  encode: (request: EncodeRequest, onStage: (s: Stage) => void) =>
    withProgress<EncodeResult>('encode_file', request, onStage),
  decode: (request: DecodeRequest, onStage: (s: Stage) => void) =>
    withProgress<DecodeResult>('decode_file', request, onStage),
  saveRevealed: (path: string) => invoke<number>('save_revealed', { path }),
  forgetRevealed: () => invoke<void>('forget_revealed'),
  fileSize: (path: string) => invoke<number>('get_file_size', { path }),
  tempPath: (ext: 'png' | 'bmp' | 'wav') => invoke<string>('create_temp_path', { ext }),
  removeTemp: (path: string) => invoke<void>('remove_temp_file', { path }),
  reveal: (path: string) => revealItemInDir(path),
  openUrl: (url: string) => openUrl(url),
};
