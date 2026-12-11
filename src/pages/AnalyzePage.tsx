import { useMemo } from 'react';
import { create } from 'zustand';
import { BitTable, Histogram } from '../components/Analysis';
import { CarrierName, carrierFacts } from '../components/CarrierBar';
import { Stage } from '../components/Stage';
import { pickCarrier } from '../lib/files';
import { basename, errorText, formatBytes, plural } from '../lib/format';
import { useKeys } from '../lib/keys';
import { bitPlaneCanvas, histograms, imageCanvas, lowBitsCanvas, makeCanvas } from '../lib/pixels';
import { api, cipherLabel, type AudioDiff, type Depth, type Pixels } from '../lib/tauri';
import { loadCarrier, type LoadedCarrier } from '../store/carrier';
import { useSettings } from '../store/settings';
import { Button, IconButton } from '../ui/Button';
import { Empty } from '../ui/Empty';
import { Icon } from '../ui/Icon';
import { Segmented } from '../ui/Segmented';
import { Checkbox, Switch } from '../ui/Toggles';

type View = 'image' | 'low' | 'plane' | 'compare';
type Tool = 'facts' | 'histogram' | 'bits';

interface Compare {
  path: string;
  pixels: Pixels | null;
  audio: AudioDiff | null;
  error: string | null;
  loading: boolean;
}

interface AnalyzeState {
  carrier: LoadedCarrier | null;
  loading: string | null;
  error: string | null;
  view: View;
  tool: Tool;
  depth: Depth;
  channel: 0 | 1 | 2 | 3;
  bit: number;
  log: boolean;
  show: [boolean, boolean, boolean];
  amp: number;
  compare: Compare | null;
  patch: (p: Partial<AnalyzeState>) => void;
  open: (path: string) => Promise<void>;
  openCompare: (path: string) => Promise<void>;
}

const useAnalyze = create<AnalyzeState>()((set, get) => ({
  carrier: null,
  loading: null,
  error: null,
  view: 'image',
  tool: 'facts',
  depth: 1,
  channel: 0,
  bit: 0,
  log: true,
  show: [true, true, true],
  amp: 255,
  compare: null,
  patch: (p) => set(p),
  open: async (path) => {
    set({ loading: path, error: null, carrier: null, compare: null, view: 'image' });
    try {
      const carrier = await loadCarrier(path);
      if (get().loading === path) set({ carrier, loading: null });
    } catch (e) {
      if (get().loading === path) set({ loading: null, error: errorText(e) });
    }
  },
  openCompare: async (path) => {
    const base = get().carrier;
    if (!base) return;
    set({ compare: { path, pixels: null, audio: null, error: null, loading: true }, view: 'compare' });
    try {
      if (base.info.kind === 'image') {
        const pixels = await api.pixels(path);
        if (pixels.width !== base.pixels?.width || pixels.height !== base.pixels?.height) {
          throw new Error(`The two images differ in size (${pixels.width} × ${pixels.height} against ${base.pixels?.width} × ${base.pixels?.height}), so they are not the same picture.`);
        }
        set({ compare: { path, pixels, audio: null, error: null, loading: false } });
      } else {
        const audio = await api.compareAudio(base.path, path, 1200);
        set({ compare: { path, pixels: null, audio, error: null, loading: false } });
      }
    } catch (e) {
      set({ compare: { path, pixels: null, audio: null, error: errorText(e), loading: false } });
    }
  },
}));

function diffCanvas(a: Pixels, b: Pixels, amp: number) {
  const c = makeCanvas(a.width, a.height);
  const ctx = c.getContext('2d');
  let changed = 0;
  let max = 0;
  if (!ctx) return { canvas: c, changed, max };
  const img = ctx.createImageData(a.width, a.height);
  const o = img.data;
  for (let i = 0; i < a.data.length; i += 4) {
    const dr = Math.abs(a.data[i] - b.data[i]);
    const dg = Math.abs(a.data[i + 1] - b.data[i + 1]);
    const db = Math.abs(a.data[i + 2] - b.data[i + 2]);
    const m = Math.max(dr, dg, db, Math.abs(a.data[i + 3] - b.data[i + 3]));
    if (m) changed++;
    if (m > max) max = m;
    o[i] = Math.min(255, dr * amp);
    o[i + 1] = Math.min(255, dg * amp);
    o[i + 2] = Math.min(255, db * amp);
    o[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return { canvas: c, changed, max };
}

export function AnalyzePage() {
  const s = useAnalyze();
  const loupe = useSettings((st) => st.loupe);
  const setSettings = useSettings((st) => st.set);
  const info = s.carrier?.info ?? null;
  const pixels = s.carrier?.pixels ?? null;
  const isImage = info?.kind === 'image';

  const base = useMemo(() => (pixels ? imageCanvas(pixels) : null), [pixels]);
  const low = useMemo(() => (pixels && s.view === 'low' ? lowBitsCanvas(pixels, s.depth) : null), [pixels, s.view, s.depth]);
  const plane = useMemo(() => (pixels && s.view === 'plane' ? bitPlaneCanvas(pixels, s.channel, s.bit) : null), [pixels, s.view, s.channel, s.bit]);
  const diff = useMemo(
    () => (pixels && s.compare?.pixels && s.view === 'compare' ? diffCanvas(pixels, s.compare.pixels, s.amp) : null),
    [pixels, s.compare?.pixels, s.view, s.amp],
  );
  const hist = useMemo(() => (pixels ? histograms(pixels) : null), [pixels]);

  const layer = s.view === 'low' ? low : s.view === 'plane' ? plane : s.view === 'compare' ? (diff?.canvas ?? null) : base;

  const open = async () => {
    const p = await pickCarrier();
    if (p) void s.open(p);
  };
  const openCompare = async () => {
    const p = await pickCarrier();
    if (p) void s.openCompare(p);
  };

  useKeys({
    'mod+o': () => void open(),
    l: () => setSettings({ loupe: !loupe }),
  });

  const needsCompare = s.view === 'compare' && !s.compare?.pixels && !s.compare?.audio;
  const views = isImage
    ? [
        { value: 'image' as View, label: 'Image' },
        { value: 'low' as View, label: 'Low bits' },
        { value: 'plane' as View, label: 'Bit plane' },
        { value: 'compare' as View, label: 'Compare' },
      ]
    : [
        { value: 'image' as View, label: 'Waveform' },
        { value: 'compare' as View, label: 'Compare' },
      ];

  return (
    <div className="work">
      <div className="work-main">
        <div className="page-head">
          <h1 className="page-title">Analyze</h1>
          <p className="page-lede">Look at a carrier bit by bit, or compare a saved file with its original.</p>
        </div>
        <Stage
          loading={s.loading}
          error={s.error}
          hasCarrier={!!s.carrier}
          layer={needsCompare ? null : layer}
          smooth={s.view === 'image'}
          pixels={s.view === 'compare' && s.compare?.pixels ? s.compare.pixels : pixels}
          wave={needsCompare ? null : (s.carrier?.wave ?? null)}
          marks={s.view === 'compare' && s.compare?.audio ? { buckets: s.compare.audio.buckets, max: s.compare.audio.max_change } : null}
          busy={null}
          lowBits={s.view === 'plane' ? 1 : s.depth}
          loupe={loupe && isImage && !needsCompare}
          empty={{
            icon: 'loupe',
            title: 'Drop a file to look inside',
            body: <p>Any carrier works, before or after encoding. Compare a saved file with its original to see exactly what changed.</p>,
          }}
          onOpen={open}
          onDropPath={(p) => (s.view === 'compare' && s.carrier ? void s.openCompare(p) : void s.open(p))}
          overlay={
            s.carrier && needsCompare ? (
              <div className="stage-cover">
                {s.compare?.loading ? (
                  <p className="stage-loading-text">Reading {basename(s.compare.path)}</p>
                ) : (
                  <Empty
                    icon="split"
                    tone={s.compare?.error ? 'danger' : 'plain'}
                    title={s.compare?.error ? 'These files cannot be compared' : 'Pick the other file'}
                    action={
                      <Button icon="open" onClick={() => void openCompare()}>
                        Choose a file to compare
                      </Button>
                    }
                  >
                    <p className="selectable">
                      {s.compare?.error ?? `Choose the encoded copy of ${basename(s.carrier.path)}, or drop it here. Both files must have the same size.`}
                    </p>
                  </Empty>
                )}
              </div>
            ) : s.view === 'compare' && (diff || s.compare?.audio) ? (
              <span className="stage-note is-spot">
                <Icon name="split" />
                <span>
                  {diff
                    ? diff.changed
                      ? `${plural(diff.changed, 'pixel')} differ, by at most ${diff.max} step${diff.max === 1 ? '' : 's'}. Shown ×${s.amp}.`
                      : 'The two images are identical.'
                    : s.compare?.audio?.changed
                      ? `${plural(s.compare.audio.changed, 'sample')} differ, by at most ${s.compare.audio.max_change} step${s.compare.audio.max_change === 1 ? '' : 's'}.`
                      : 'The two recordings are identical.'}
                </span>
                <button type="button" className="link" onClick={() => void openCompare()}>
                  Other file
                </button>
              </span>
            ) : null
          }
          bar={
            s.carrier && info ? (
              <>
                <CarrierName path={s.carrier.path} info={info} compact={s.view === 'compare' || s.view === 'plane'} />
                <Segmented size="sm" label="View" value={s.view} options={views} onChange={(view) => s.patch({ view })} />
                {s.view === 'plane' && (
                  <Segmented
                    size="sm"
                    label="Channel"
                    value={s.channel}
                    options={[
                      { value: 0 as const, label: 'R' },
                      { value: 1 as const, label: 'G' },
                      { value: 2 as const, label: 'B' },
                      { value: 3 as const, label: 'A' },
                    ]}
                    onChange={(channel) => s.patch({ channel })}
                  />
                )}
                {s.view === 'compare' && diff && (
                  <Segmented
                    size="sm"
                    label="Amplify"
                    value={s.amp}
                    options={[1, 16, 64, 255].map((a) => ({ value: a, label: `×${a}` }))}
                    onChange={(amp) => s.patch({ amp })}
                  />
                )}
                {isImage && (
                  <IconButton icon="loupe" label={loupe ? 'Hide the loupe' : 'Show the loupe'} kbd="L" size="sm" side="top" active={loupe} onClick={() => setSettings({ loupe: !loupe })} />
                )}
              </>
            ) : null
          }
        />
      </div>

      <aside className="work-side" aria-label="Analysis tools">
        {s.carrier && info ? (
          <div className="side-scroll">
            {isImage && (
              <section className="side-section side-tabs">
                <Segmented
                  stretch
                  size="sm"
                  label="Tool"
                  value={s.tool}
                  options={[
                    { value: 'facts' as Tool, label: 'Facts' },
                    { value: 'histogram' as Tool, label: 'Histogram' },
                    { value: 'bits' as Tool, label: 'Bits' },
                  ]}
                  onChange={(tool) => s.patch({ tool })}
                />
              </section>
            )}
            {(s.tool === 'facts' || !isImage) && (
              <>
                <section className="side-section">
                  <div className="field">
                    <div className="field-head">
                      <span className="field-label">Room at each depth</span>
                      <span className="field-aside">after the header</span>
                    </div>
                    <Segmented
                      stretch
                      label="Depth"
                      value={s.depth}
                      options={([1, 2, 3, 4] as Depth[]).map((d) => ({ value: d, label: `${d} bit${d === 1 ? '' : 's'}`, hint: formatBytes(info.capacity[d - 1]) }))}
                      onChange={(depth) => s.patch({ depth })}
                    />
                    <p className="field-note">
                      {formatBytes(info.capacity[s.depth - 1])} fits at {s.depth} bit{s.depth === 1 ? '' : 's'}, before compression helps. The Low bits view shows
                      what Encode would rewrite.
                    </p>
                  </div>
                </section>
                <section className="side-section">
                  <dl className="facts">
                    {carrierFacts(info).map((f) => (
                      <div key={f.label}>
                        <dt>{f.label}</dt>
                        <dd className="num">{f.value}</dd>
                      </div>
                    ))}
                    <div>
                      <dt>Values that can hold bits</dt>
                      <dd className="num">{info.slots.toLocaleString('en-US')}</dd>
                    </div>
                  </dl>
                </section>
                <section className="side-section">
                  {info.legacy ? (
                    <p className="side-warn">
                      <Icon name="alert" />
                      <span>
                        This file has a readable Z-Stego 0.1.0 header: {formatBytes(info.legacy.payload_bytes)} with {cipherLabel(info.legacy.cipher)} at{' '}
                        {info.legacy.bits} bit{info.legacy.bits === 1 ? '' : 's'}. Anyone can see that.
                      </span>
                    </p>
                  ) : (
                    <p className="side-text">
                      No readable header. Files made by Z-Stego 0.1.1 and later carry none, so this view cannot tell them apart from untouched files.
                    </p>
                  )}
                </section>
              </>
            )}
            {isImage && s.tool === 'histogram' && hist && (
              <section className="side-section">
                <Histogram hist={hist} show={s.show} log={s.log} />
                <div className="hist-controls">
                  {(['Red', 'Green', 'Blue'] as const).map((name, c) => (
                    <Checkbox
                      key={name}
                      checked={s.show[c]}
                      onChange={(v) => {
                        const show = [...s.show] as [boolean, boolean, boolean];
                        show[c] = v;
                        s.patch({ show });
                      }}
                    >
                      <span className={`swatch swatch-${'rgb'[c]}`} />
                      {name}
                    </Checkbox>
                  ))}
                </div>
                <div className="setting-line">
                  <div>
                    <p className="setting-name">Log scale</p>
                    <p className="setting-text">Keeps one tall bar from flattening the rest.</p>
                  </div>
                  <Switch checked={s.log} onChange={(log) => s.patch({ log })} label="Log scale" />
                </div>
              </section>
            )}
            {isImage && s.tool === 'bits' && pixels && (
              <section className="side-section">
                <BitTable pixels={pixels} depth={s.depth} />
              </section>
            )}
            {s.view === 'plane' && isImage && (
              <section className="side-section">
                <div className="field">
                  <div className="field-head">
                    <span className="field-label">Bit plane</span>
                    <span className="field-aside">0 is the lowest</span>
                  </div>
                  <Segmented
                    stretch
                    size="sm"
                    label="Bit"
                    value={s.bit}
                    options={[0, 1, 2, 3, 4, 5, 6, 7].map((b) => ({ value: b, label: String(b) }))}
                    onChange={(bit) => s.patch({ bit })}
                  />
                  <p className="field-note">White where the bit is 1. Low planes of a photo look like noise. Shapes in bit 0 mean something is off.</p>
                </div>
              </section>
            )}
          </div>
        ) : (
          <div className="side-empty">
            <p className="side-text">Open a file to see its room, histogram and raw bits here.</p>
          </div>
        )}
      </aside>
    </div>
  );
}
