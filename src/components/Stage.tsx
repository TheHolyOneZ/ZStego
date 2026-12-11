import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { gsap, motionReduced } from '../motion/gsap';
import { useDropTarget } from '../lib/files';
import { basename } from '../lib/format';
import type { Pixels, Waveform } from '../lib/tauri';
import { resolvedTheme, useSettings } from '../store/settings';
import { Button } from '../ui/Button';
import { Empty } from '../ui/Empty';
import type { IconName } from '../ui/Icon';

export interface AudioMarks {
  buckets: number[];
  max: number;
}

interface StageProps {
  loading: string | null;
  error: string | null;
  hasCarrier: boolean;
  layer: HTMLCanvasElement | null;
  smooth: boolean;
  pixels: Pixels | null;
  wave: Waveform | null;
  marks?: AudioMarks | null;
  busy: string | null;
  lowBits: number;
  loupe: boolean;
  empty: { icon: IconName; title: string; body: ReactNode };
  onOpen: () => void;
  onDropPath: (path: string) => void;
  bar?: ReactNode;
  overlay?: ReactNode;
}

const LOUPE = 156;
const ZOOM = 8;

function fit(box: DOMRect, w: number, h: number, pad: number) {
  const bw = Math.max(1, box.width - pad * 2);
  const bh = Math.max(1, box.height - pad * 2);
  const s = Math.min(bw / w, bh / h, w < 64 && h < 64 ? 8 : 4);
  const cw = Math.max(1, Math.floor(w * s));
  const ch = Math.max(1, Math.floor(h * s));
  return { w: cw, h: ch, x: Math.floor((box.width - cw) / 2), y: Math.floor((box.height - ch) / 2), scale: s };
}

function useThemeKey() {
  return useSettings((s) => resolvedTheme(s.theme));
}

function css(name: string) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

export function Stage(props: StageProps) {
  const { loading, error, hasCarrier, layer, smooth, pixels, wave, marks, busy, lowBits, loupe, empty, onOpen, onDropPath, bar, overlay } = props;
  const well = useRef<HTMLDivElement>(null);
  const over = useDropTarget(well, (paths) => paths[0] && onDropPath(paths[0]));

  return (
    <section className="stage" aria-label="Carrier">
      <div ref={well} className={`stage-well ${over ? 'is-over' : ''}`}>
        {loading ? (
          <div className="stage-loading">
            <span className="stage-loading-frame">
              <span className="scanline is-running" />
            </span>
            <p className="stage-loading-text">
              Reading <span className="mono">{basename(loading)}</span>
            </p>
          </div>
        ) : error ? (
          <Empty icon="alert" tone="danger" title="This file cannot be a carrier" action={<Button icon="open" onClick={onOpen}>Choose another file</Button>}>
            <p className="selectable">{error}</p>
          </Empty>
        ) : !hasCarrier ? (
          <Empty icon={empty.icon} title={empty.title} action={<Button variant="secondary" icon="open" kbd="Ctrl O" onClick={onOpen}>Choose a carrier</Button>}>
            {empty.body}
          </Empty>
        ) : layer ? (
          <ImageView layer={layer} smooth={smooth} pixels={pixels} busy={busy} loupe={loupe} lowBits={lowBits} />
        ) : wave ? (
          <WaveView wave={wave} marks={marks ?? null} busy={busy} />
        ) : null}
        {overlay}
        {over && (
          <div className="stage-drop" aria-hidden="true">
            <span>Drop to use this file</span>
          </div>
        )}
      </div>
      {bar && <div className="stage-bar">{bar}</div>}
    </section>
  );
}

function Scan({ running, box }: { running: boolean; box: { x: number; y: number; w: number; h: number } | null }) {
  const line = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!running || !line.current || !box) return;
    if (motionReduced()) {
      gsap.set(line.current, { y: box.h / 2, opacity: 1 });
      return;
    }
    const tween = gsap.fromTo(line.current, { y: 0, opacity: 1 }, { y: box.h, duration: 1.4, ease: 'none', repeat: -1 });
    return () => {
      tween.kill();
    };
  }, [running, box?.h]);
  if (!running || !box) return null;
  return (
    <span className="scan-track" style={{ left: box.x, top: box.y, width: box.w, height: box.h }} aria-hidden="true">
      <span ref={line} className="scanline" />
    </span>
  );
}

function ImageView({
  layer,
  smooth,
  pixels,
  busy,
  loupe,
  lowBits,
}: {
  layer: HTMLCanvasElement;
  smooth: boolean;
  pixels: Pixels | null;
  busy: string | null;
  loupe: boolean;
  lowBits: number;
}) {
  const host = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [box, setBox] = useState<{ x: number; y: number; w: number; h: number; scale: number } | null>(null);
  const lens = useRef<HTMLDivElement>(null);
  const lensCanvas = useRef<HTMLCanvasElement>(null);
  const [probe, setProbe] = useState<{ x: number; y: number } | null>(null);
  const movers = useRef<{ x: gsap.QuickToFunc; y: gsap.QuickToFunc } | null>(null);
  const theme = useThemeKey();

  const draw = useCallback(() => {
    const el = host.current;
    const c = canvas.current;
    if (!el || !c) return;
    const f = fit(el.getBoundingClientRect(), layer.width, layer.height, 24);
    const dpr = window.devicePixelRatio || 1;
    c.width = Math.round(f.w * dpr);
    c.height = Math.round(f.h * dpr);
    c.style.width = `${f.w}px`;
    c.style.height = `${f.h}px`;
    c.style.left = `${f.x}px`;
    c.style.top = `${f.y}px`;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    ctx.imageSmoothingEnabled = smooth && f.scale < 1;
    ctx.imageSmoothingQuality = 'high';
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.drawImage(layer, 0, 0, layer.width, layer.height, 0, 0, c.width, c.height);
    setBox((b) => (b && b.x === f.x && b.y === f.y && b.w === f.w && b.h === f.h ? b : f));
  }, [layer, smooth]);

  useLayoutEffect(() => {
    draw();
    const ro = new ResizeObserver(draw);
    if (host.current) ro.observe(host.current);
    return () => ro.disconnect();
  }, [draw]);

  useLayoutEffect(() => {
    if (!lens.current) return;
    const reduced = motionReduced();
    movers.current = {
      x: gsap.quickTo(lens.current, 'x', { duration: reduced ? 0 : 0.09, ease: 'power3.out' }),
      y: gsap.quickTo(lens.current, 'y', { duration: reduced ? 0 : 0.09, ease: 'power3.out' }),
    };
  }, [loupe]);

  const paintLens = useCallback(
    (sx: number, sy: number) => {
      const lc = lensCanvas.current;
      if (!lc) return;
      const dpr = window.devicePixelRatio || 1;
      const size = Math.round(LOUPE * dpr);
      if (lc.width !== size) {
        lc.width = size;
        lc.height = size;
      }
      const ctx = lc.getContext('2d');
      if (!ctx) return;
      const span = Math.ceil(LOUPE / ZOOM);
      const half = Math.floor(span / 2);
      const cell = (LOUPE / span) * dpr;
      ctx.imageSmoothingEnabled = false;
      ctx.fillStyle = css('--sunken');
      ctx.fillRect(0, 0, size, size);
      for (let gy = 0; gy < span; gy++) {
        const yy = sy - half + gy;
        if (yy < 0 || yy >= layer.height) continue;
        const x0 = Math.max(0, sx - half);
        const x1 = Math.min(layer.width, sx - half + span);
        if (x1 <= x0) continue;
        ctx.drawImage(layer, x0, yy, x1 - x0, 1, (x0 - (sx - half)) * cell, gy * cell, (x1 - x0) * cell, cell);
      }
      ctx.strokeStyle = theme === 'dark' ? 'rgba(0,0,0,0.28)' : 'rgba(255,255,255,0.35)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let i = 1; i < span; i++) {
        const p = Math.round(i * cell) + 0.5;
        ctx.moveTo(p, 0);
        ctx.lineTo(p, size);
        ctx.moveTo(0, p);
        ctx.lineTo(size, p);
      }
      ctx.stroke();
      ctx.strokeStyle = css('--spot');
      ctx.lineWidth = Math.max(1.5, dpr * 1.5);
      ctx.strokeRect(half * cell + 1, half * cell + 1, cell - 2, cell - 2);
    },
    [layer, theme],
  );

  const onMove = (e: React.PointerEvent) => {
    if (!loupe || !box || !host.current) return;
    const r = host.current.getBoundingClientRect();
    const px = e.clientX - r.left;
    const py = e.clientY - r.top;
    const inside = px >= box.x && px < box.x + box.w && py >= box.y && py < box.y + box.h;
    if (!inside) {
      setProbe(null);
      return;
    }
    const sx = Math.min(layer.width - 1, Math.floor(((px - box.x) / box.w) * layer.width));
    const sy = Math.min(layer.height - 1, Math.floor(((py - box.y) / box.h) * layer.height));
    paintLens(sx, sy);
    movers.current?.x(px - LOUPE / 2);
    movers.current?.y(py - LOUPE / 2);
    setProbe((p) => (p && p.x === sx && p.y === sy ? p : { x: sx, y: sy }));
  };

  const readout = probe && pixels && probe.x < pixels.width && probe.y < pixels.height ? pixelAt(pixels, probe.x, probe.y) : null;
  const mask = (1 << lowBits) - 1;

  return (
    <div
      ref={host}
      className={`stage-image ${loupe ? 'has-loupe' : ''}`}
      onPointerMove={onMove}
      onPointerLeave={() => setProbe(null)}
    >
      <canvas ref={canvas} className={`stage-canvas ${smooth ? '' : 'is-pixelated'}`} />
      <Scan running={!!busy} box={box} />
      {loupe && (
        <div ref={lens} className={`loupe ${probe ? 'is-on' : ''}`} aria-hidden="true">
          <canvas ref={lensCanvas} className="loupe-glass" style={{ width: LOUPE, height: LOUPE }} />
          {probe && (
            <div className="loupe-readout mono num">
              <span>
                {probe.x}, {probe.y}
              </span>
              {readout && (
                <span>
                  {readout.map((v, i) => (
                    <span key={i} className={`chan chan-${'rgb'[i]}`}>
                      {v.toString(2).padStart(8, '0').slice(0, 8 - lowBits)}
                      <b>{(v & mask).toString(2).padStart(lowBits, '0')}</b>
                    </span>
                  ))}
                </span>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function pixelAt(px: Pixels, x: number, y: number): [number, number, number] {
  const i = (y * px.width + x) * 4;
  return [px.data[i], px.data[i + 1], px.data[i + 2]];
}

function WaveView({ wave, marks, busy }: { wave: Waveform; marks: AudioMarks | null; busy: string | null }) {
  const host = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [box, setBox] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const theme = useThemeKey();

  const draw = useCallback(() => {
    const el = host.current;
    const c = canvas.current;
    if (!el || !c) return;
    const r = el.getBoundingClientRect();
    const w = Math.max(1, Math.floor(r.width - 48));
    const h = Math.max(1, Math.floor(Math.min(r.height - 48, 280)));
    const x = Math.floor((r.width - w) / 2);
    const y = Math.floor((r.height - h) / 2);
    const dpr = window.devicePixelRatio || 1;
    c.width = Math.round(w * dpr);
    c.height = Math.round(h * dpr);
    Object.assign(c.style, { width: `${w}px`, height: `${h}px`, left: `${x}px`, top: `${y}px` });
    const ctx = c.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, c.width, c.height);
    const mid = c.height / 2;
    ctx.fillStyle = css('--line-2');
    ctx.fillRect(0, Math.round(mid), c.width, Math.max(1, dpr));
    const n = wave.peaks.length;
    const bw = c.width / n;
    ctx.fillStyle = marks ? css('--text-4') : css('--text-3');
    for (let i = 0; i < n; i++) {
      const [lo, hi] = wave.peaks[i];
      const top = mid - hi * mid * 0.92;
      const bottom = mid - lo * mid * 0.92;
      ctx.fillRect(i * bw, top, Math.max(1, bw - (bw > 3 ? 1 : 0)), Math.max(1, bottom - top));
    }
    if (marks && marks.max > 0) {
      ctx.fillStyle = css('--spot');
      const m = marks.buckets.length;
      const mw = c.width / m;
      for (let i = 0; i < m; i++) {
        const v = marks.buckets[i];
        if (!v) continue;
        const hh = Math.max(2 * dpr, (v / marks.max) * c.height * 0.08);
        ctx.fillRect(i * mw, c.height - hh, Math.max(1, mw - (mw > 3 ? 1 : 0)), hh);
      }
    }
    setBox((b) => (b && b.x === x && b.y === y && b.w === w && b.h === h ? b : { x, y, w, h }));
  }, [wave, marks, theme]);

  useLayoutEffect(() => {
    draw();
    const ro = new ResizeObserver(draw);
    if (host.current) ro.observe(host.current);
    return () => ro.disconnect();
  }, [draw]);

  return (
    <div ref={host} className="stage-image">
      <canvas ref={canvas} className="stage-canvas stage-wave" />
      <Scan running={!!busy} box={box} />
    </div>
  );
}
