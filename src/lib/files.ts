import { getCurrentWebview } from '@tauri-apps/api/webview';
import { open, save } from '@tauri-apps/plugin-dialog';
import { useEffect, useRef, useState, type RefObject } from 'react';
import type { CarrierInfo } from './tauri';
import { dirname, extname, joinPath, stem } from './format';

export const IMAGE_EXTS = ['png', 'bmp', 'jpg', 'jpeg'];
export const AUDIO_EXTS = ['wav', 'flac'];
export const CARRIER_EXTS = [...IMAGE_EXTS, ...AUDIO_EXTS];
export const CARRIER_HINT = 'PNG, BMP or JPEG images, WAV or FLAC audio';

export async function pickCarrier(): Promise<string | null> {
  const result = await open({
    multiple: false,
    filters: [
      { name: 'Images and audio', extensions: CARRIER_EXTS },
      { name: 'Images', extensions: IMAGE_EXTS },
      { name: 'Audio', extensions: AUDIO_EXTS },
    ],
  });
  return typeof result === 'string' ? result : null;
}

export async function pickAnyFile(): Promise<string | null> {
  const result = await open({ multiple: false });
  return typeof result === 'string' ? result : null;
}

export function outputExtensions(info: CarrierInfo): string[] {
  return info.kind === 'image' ? ['png', 'bmp'] : ['wav'];
}

export async function pickOutput(carrierPath: string, info: CarrierInfo, folder: string | null): Promise<string | null> {
  const exts = outputExtensions(info);
  const preferred = info.kind === 'image' && info.format === 'bmp' ? 'bmp' : exts[0];
  const name = `${stem(carrierPath)}-1.${preferred}`;
  const result = await save({
    defaultPath: joinPath(folder || dirname(carrierPath), name),
    filters:
      info.kind === 'image'
        ? [
            { name: 'PNG image', extensions: ['png'] },
            { name: 'BMP image', extensions: ['bmp'] },
          ]
        : [{ name: 'WAV audio', extensions: ['wav'] }],
  });
  if (!result) return null;
  return exts.includes(extname(result)) ? result : `${result}.${preferred}`;
}

export async function pickRevealTarget(name: string | null, folder: string | null): Promise<string | null> {
  const fallback = name || 'revealed.bin';
  const result = await save({ defaultPath: folder ? joinPath(folder, fallback) : fallback });
  return result || null;
}

type Target = {
  ref: RefObject<HTMLElement | null>;
  onPaths: (paths: string[]) => void;
  setOver: (v: boolean) => void;
};

const targets = new Set<Target>();
let listening = false;

function hit(target: Target, x: number, y: number): boolean {
  const el = target.ref.current;
  if (!el || !el.isConnected) return false;
  const r = el.getBoundingClientRect();
  return r.width > 0 && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
}

function topmost(x: number, y: number): Target | null {
  let found: Target | null = null;
  for (const t of targets) {
    if (!hit(t, x, y)) continue;
    if (!found || found.ref.current?.contains(t.ref.current ?? null)) found = t;
  }
  return found;
}

function startListening() {
  if (listening) return;
  listening = true;
  getCurrentWebview()
    .onDragDropEvent((event) => {
      const p = event.payload;
      if (p.type === 'leave') {
        targets.forEach((t) => t.setOver(false));
        return;
      }
      const ratio = window.devicePixelRatio || 1;
      const { x, y } = p.position.toLogical(ratio);
      const over = topmost(x, y);
      targets.forEach((t) => t.setOver(t === over && p.type !== 'drop'));
      if (p.type === 'drop' && over) over.onPaths(p.paths);
    })
    .catch(() => {
      listening = false;
    });
}

export function useDropTarget(ref: RefObject<HTMLElement | null>, onPaths: (paths: string[]) => void, enabled = true) {
  const [over, setOver] = useState(false);
  const handler = useRef(onPaths);
  handler.current = onPaths;

  useEffect(() => {
    if (!enabled) return;
    const target: Target = { ref, onPaths: (paths) => handler.current(paths), setOver };
    targets.add(target);
    startListening();
    return () => {
      targets.delete(target);
      setOver(false);
    };
  }, [ref, enabled]);

  return over;
}
