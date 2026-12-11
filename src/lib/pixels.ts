import type { Pixels } from './tauri';

export function makeCanvas(width: number, height: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = Math.max(1, width);
  c.height = Math.max(1, height);
  return c;
}

function paint(width: number, height: number, fill: (out: Uint8ClampedArray) => void): HTMLCanvasElement {
  const canvas = makeCanvas(width, height);
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;
  const image = ctx.createImageData(width, height);
  fill(image.data);
  ctx.putImageData(image, 0, 0);
  return canvas;
}

export function imageCanvas(px: Pixels): HTMLCanvasElement {
  return paint(px.width, px.height, (out) => out.set(px.data));
}

export function lowBitsCanvas(px: Pixels, bits: number): HTMLCanvasElement {
  const mask = (1 << bits) - 1;
  const scale = 255 / mask;
  const src = px.data;
  return paint(px.width, px.height, (out) => {
    for (let i = 0; i < src.length; i += 4) {
      out[i] = (src[i] & mask) * scale;
      out[i + 1] = (src[i + 1] & mask) * scale;
      out[i + 2] = (src[i + 2] & mask) * scale;
      out[i + 3] = 255;
    }
  });
}

export function bitPlaneCanvas(px: Pixels, channel: number, bit: number): HTMLCanvasElement {
  const src = px.data;
  return paint(px.width, px.height, (out) => {
    for (let i = 0; i < src.length; i += 4) {
      const v = (src[i + channel] >> bit) & 1 ? 255 : 0;
      out[i] = v;
      out[i + 1] = v;
      out[i + 2] = v;
      out[i + 3] = 255;
    }
  });
}

export interface Changes {
  canvas: HTMLCanvasElement;
  changedPixels: number;
  maxChange: number;
}

export function changesCanvas(before: Pixels, after: Pixels, spot: [number, number, number], light = false): Changes | null {
  if (before.width !== after.width || before.height !== after.height) return null;
  const a = before.data;
  const b = after.data;
  let changedPixels = 0;
  let maxChange = 0;
  const canvas = paint(before.width, before.height, (out) => {
    for (let i = 0; i < a.length; i += 4) {
      const d = Math.max(Math.abs(a[i] - b[i]), Math.abs(a[i + 1] - b[i + 1]), Math.abs(a[i + 2] - b[i + 2]), Math.abs(a[i + 3] - b[i + 3]));
      if (d > 0) {
        changedPixels++;
        if (d > maxChange) maxChange = d;
        out[i] = spot[0];
        out[i + 1] = spot[1];
        out[i + 2] = spot[2];
      } else {
        const y = a[i] * 0.2126 + a[i + 1] * 0.7152 + a[i + 2] * 0.0722;
        const g = light ? 196 + y * 0.18 : 18 + y * 0.22;
        out[i] = g;
        out[i + 1] = g;
        out[i + 2] = g;
      }
      out[i + 3] = 255;
    }
  });
  return { canvas, changedPixels, maxChange };
}

export function histograms(px: Pixels): [Uint32Array, Uint32Array, Uint32Array, Uint32Array] {
  const h: [Uint32Array, Uint32Array, Uint32Array, Uint32Array] = [
    new Uint32Array(256),
    new Uint32Array(256),
    new Uint32Array(256),
    new Uint32Array(256),
  ];
  const d = px.data;
  for (let i = 0; i < d.length; i += 4) {
    h[0][d[i]]++;
    h[1][d[i + 1]]++;
    h[2][d[i + 2]]++;
    h[3][d[i + 3]]++;
  }
  return h;
}

export function hasAlpha(px: Pixels): boolean {
  const d = px.data;
  for (let i = 3; i < d.length; i += 4) if (d[i] !== 255) return true;
  return false;
}

export function cssColor(name: string): [number, number, number] {
  const probe = document.createElement('span');
  probe.style.color = `var(${name})`;
  probe.style.display = 'none';
  document.body.appendChild(probe);
  const rgb = getComputedStyle(probe).color.match(/[\d.]+/g)?.map(Number) ?? [240, 68, 154];
  probe.remove();
  return [rgb[0], rgb[1], rgb[2]];
}
