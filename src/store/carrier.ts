import { api, type CarrierInfo, type Pixels, type Waveform } from '../lib/tauri';

export interface LoadedCarrier {
  path: string;
  info: CarrierInfo;
  pixels: Pixels | null;
  wave: Waveform | null;
}

export async function loadCarrier(path: string): Promise<LoadedCarrier> {
  const info = await api.analyze(path);
  if (info.kind === 'image') {
    return { path, info, pixels: await api.pixels(path), wave: null };
  }
  return { path, info, pixels: null, wave: await api.waveform(path, 1200) };
}
