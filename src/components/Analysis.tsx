import { useMemo, useState } from 'react';
import { formatCount } from '../lib/format';
import type { Pixels } from '../lib/tauri';
import { IconButton } from '../ui/Button';
import { TextField } from '../ui/Field';

const W = 256;
const H = 120;

type Hist = [Uint32Array, Uint32Array, Uint32Array, Uint32Array];

export function Histogram({ hist, show, log }: { hist: Hist; show: [boolean, boolean, boolean]; log: boolean }) {
  const [hover, setHover] = useState<number | null>(null);
  const max = useMemo(() => {
    let m = 1;
    for (let c = 0; c < 3; c++) if (show[c]) for (let i = 0; i < 256; i++) m = Math.max(m, hist[c][i]);
    return m;
  }, [hist, show]);
  const y = (v: number) => H - (log ? Math.log1p(v) / Math.log1p(max) : v / max) * (H - 4);

  const paths = [0, 1, 2].map((c) => {
    if (!show[c]) return null;
    let d = `M0 ${H}`;
    for (let i = 0; i < 256; i++) d += `L${i} ${y(hist[c][i]).toFixed(2)}L${i + 1} ${y(hist[c][i]).toFixed(2)}`;
    return `${d}L${W} ${H}Z`;
  });

  return (
    <div className="hist">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        preserveAspectRatio="none"
        className="hist-svg"
        role="img"
        aria-label="Histogram of red, green and blue values"
        onPointerMove={(e) => {
          const r = (e.currentTarget as SVGSVGElement).getBoundingClientRect();
          setHover(Math.max(0, Math.min(255, Math.floor(((e.clientX - r.left) / r.width) * 256))));
        }}
        onPointerLeave={() => setHover(null)}
      >
        {[0.25, 0.5, 0.75].map((f) => (
          <line key={f} x1="0" x2={W} y1={H * f} y2={H * f} className="hist-grid" />
        ))}
        {paths.map((d, c) => d && <path key={c} d={d} className={`hist-area hist-${'rgb'[c]}`} />)}
        {hover != null && <line x1={hover + 0.5} x2={hover + 0.5} y1="0" y2={H} className="hist-cursor" />}
      </svg>
      <div className="hist-axis num">
        <span>0</span>
        <span>64</span>
        <span>128</span>
        <span>192</span>
        <span>255</span>
      </div>
      <p className="hist-readout num">
        {hover == null ? (
          <>Peak {formatCount(max)} pixels{log ? ', log scale' : ''}. Point at the chart to read a value.</>
        ) : (
          <>
            Value {hover}:{' '}
            {[0, 1, 2]
              .filter((c) => show[c])
              .map((c) => (
                <span key={c} className={`chan-${'rgb'[c]}`}>
                  <b>{'RGB'[c]}</b> {formatCount(hist[c][hover])}{' '}
                </span>
              ))}
          </>
        )}
      </p>
    </div>
  );
}

const ROWS = 12;

export function BitTable({ pixels, depth }: { pixels: Pixels; depth: number }) {
  const total = pixels.width * pixels.height;
  const [text, setText] = useState('0');
  const parsed = /^\d+$/.test(text.trim()) ? Number(text.trim()) : NaN;
  const error = Number.isNaN(parsed) ? 'Use a whole number.' : parsed >= total ? `The last pixel is ${formatCount(total - 1)}.` : null;
  const start = error ? 0 : parsed;
  const mask = (1 << depth) - 1;
  const rows = [];
  for (let k = start; k < Math.min(total, start + ROWS); k++) {
    const i = k * 4;
    rows.push(
      <div key={k} className="bits-row">
        <span className="bits-idx">{k}</span>
        <span className="bits-xy">
          {k % pixels.width},{Math.floor(k / pixels.width)}
        </span>
        {[0, 1, 2].map((c) => {
          const v = pixels.data[i + c];
          return (
            <span key={c} className={`bits-val chan-${'rgb'[c]}`} title={`${'RGB'[c]} ${v}`}>
              {v.toString(2).padStart(8, '0').slice(0, 8 - depth)}
              <b>{(v & mask).toString(2).padStart(depth, '0')}</b>
            </span>
          );
        })}
      </div>,
    );
  }
  const step = (d: number) => setText(String(Math.max(0, Math.min(total - 1, start + d))));
  return (
    <div className="bits">
      <div className="bits-nav">
        <TextField label="Start at pixel" value={text} onChange={setText} mono inputMode="numeric" error={error} />
        <div className="bits-buttons">
          <IconButton icon="chevron" className="rot-up" label="Previous pixels" size="sm" onClick={() => step(-ROWS)} disabled={start === 0} />
          <IconButton icon="chevron" label="Next pixels" size="sm" onClick={() => step(ROWS)} disabled={start + ROWS >= total} />
        </div>
      </div>
      <div className="bits-head">
        <span>Pixel</span>
        <span>x, y</span>
        <span className="chan-r">Red</span>
        <span className="chan-g">Green</span>
        <span className="chan-b">Blue</span>
      </div>
      <div className="bits-body mono num selectable">{rows}</div>
      <p className="field-note">
        The low {depth === 1 ? 'bit' : `${depth} bits`} of each value, the part Encode rewrites at this depth, {depth === 1 ? 'is' : 'are'} in bold.
      </p>
    </div>
  );
}
