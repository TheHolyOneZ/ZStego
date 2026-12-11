import { useLayoutEffect, useMemo, useRef } from 'react';
import { CarrierName, Facts } from '../components/CarrierBar';
import { Stage } from '../components/Stage';
import { pickAnyFile, pickCarrier, pickOutput, useDropTarget } from '../lib/files';
import { basename, formatBytes, plural } from '../lib/format';
import { useKeys } from '../lib/keys';
import { changesCanvas, cssColor, imageCanvas, lowBitsCanvas } from '../lib/pixels';
import { api, CIPHERS, STAGE_TEXT, type Depth } from '../lib/tauri';
import { enter } from '../motion/gsap';
import { useEncode, type EncodeView } from '../store/encode';
import { resolvedTheme, useSettings } from '../store/settings';
import { Button, IconButton } from '../ui/Button';
import { PasswordField, TextArea, TextField } from '../ui/Field';
import { Icon } from '../ui/Icon';
import { Segmented } from '../ui/Segmented';
import { toast } from '../ui/Toast';

const MIN_PASSWORD = 8;
const DEPTHS: Depth[] = [1, 2, 3, 4];

export function seedError(seed: string): string | null {
  if ([...seed].length > 128) return 'Keep the seed under 128 characters.';
  if (/\p{Cc}/u.test(seed)) return 'The seed cannot contain control characters.';
  return null;
}

function strength(pw: string): { ticks: number; text: string } {
  const n = [...pw].length;
  if (n === 0) return { ticks: 0, text: '' };
  if (n < MIN_PASSWORD) return { ticks: 1, text: `${MIN_PASSWORD - n} more character${MIN_PASSWORD - n === 1 ? '' : 's'} needed` };
  const classes = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((r) => r.test(pw)).length;
  const score = (n >= 12 ? 1 : 0) + (n >= 16 ? 1 : 0) + (classes >= 3 ? 1 : 0);
  if (score >= 2) return { ticks: 4, text: 'Strong' };
  if (score === 1) return { ticks: 3, text: 'Good' };
  return { ticks: 2, text: 'Fair. A longer passphrase is harder to guess.' };
}

export function EncodePage() {
  const s = useEncode();
  const loupe = useSettings((st) => st.loupe);
  const outputDir = useSettings((st) => st.outputDir);
  const setSettings = useSettings((st) => st.set);
  const info = s.carrier?.info ?? null;
  const pixels = s.carrier?.pixels ?? null;
  const running = s.status === 'running';

  const base = useMemo(() => (pixels ? imageCanvas(pixels) : null), [pixels]);
  const low = useMemo(() => (pixels && s.view === 'low' ? lowBitsCanvas(pixels, s.bits) : null), [pixels, s.view, s.bits]);
  const theme = useSettings((st) => resolvedTheme(st.theme));
  const changes = useMemo(() => (pixels && s.after ? changesCanvas(pixels, s.after, cssColor('--spot'), theme === 'light') : null), [pixels, s.after, theme]);
  const layer = s.view === 'low' ? low : s.view === 'changes' && changes ? changes.canvas : base;

  const payloadBytes = s.mode === 'file' ? (s.payloadPath ? s.payloadSize + 3 + basename(s.payloadPath).length : 0) : new TextEncoder().encode(s.text).length + 3;
  const hasPayload = s.mode === 'file' ? !!s.payloadPath : s.text.length > 0;
  const room = info ? info.capacity[s.bits - 1] : 0;
  const fill = room > 0 ? payloadBytes / room : 0;
  const seedProblem = seedError(s.seed);
  const pwShort = [...s.password].length < MIN_PASSWORD;

  const blocker = !s.carrier
    ? 'Add a carrier first.'
    : !hasPayload
      ? s.mode === 'file'
        ? 'Choose the file to hide.'
        : 'Write the message to hide.'
      : pwShort
        ? `Use a password of at least ${MIN_PASSWORD} characters.`
        : seedProblem
          ? seedProblem
          : null;

  const openCarrier = async () => {
    const path = await pickCarrier();
    if (path) void s.openCarrier(path);
  };

  const clearCarrier = () => {
    const prev = s.clearCarrier();
    if (prev) toast.info(`Removed ${basename(prev.path)}`, undefined, { label: 'Undo', run: () => useEncode.getState().restoreCarrier(prev) });
  };

  const encode = async () => {
    const st = useEncode.getState();
    if (blocker || !st.carrier || st.status === 'running') return;
    const out = await pickOutput(st.carrier.path, st.carrier.info, outputDir);
    if (out) await st.run(out);
  };

  useKeys({
    'mod+o': () => void openCarrier(),
    'mod+Enter': () => void encode(),
    l: () => setSettings({ loupe: !loupe }),
  });

  const views: { value: EncodeView; label: string; disabled?: boolean }[] =
    info?.kind === 'audio'
      ? [
          { value: 'image', label: 'Waveform' },
          { value: 'changes', label: 'Changes', disabled: !s.audioDiff },
        ]
      : [
          { value: 'image', label: 'Image' },
          { value: 'low', label: `Low ${s.bits === 1 ? 'bit' : 'bits'}` },
          { value: 'changes', label: 'Changes', disabled: !changes },
        ];

  const marks = s.view === 'changes' && s.audioDiff ? { buckets: s.audioDiff.buckets, max: s.audioDiff.max_change } : null;

  return (
    <div className="work">
      <div className="work-main">
        <div className="page-head">
          <h1 className="page-title">Encode</h1>
          <p className="page-lede">Hide a message or a file in the low bits of an image or a sound.</p>
        </div>
        <Stage
          loading={s.loading}
          error={s.loadError}
          hasCarrier={!!s.carrier}
          layer={layer}
          smooth={s.view === 'image'}
          pixels={s.view === 'changes' && s.after ? s.after : pixels}
          wave={s.carrier?.wave ?? null}
          marks={marks}
          busy={running ? STAGE_TEXT[s.stage ?? 'read'] : null}
          lowBits={s.bits}
          loupe={loupe && info?.kind === 'image'}
          empty={{
            icon: 'image',
            title: 'Drop the carrier here',
            body: <p>A PNG, BMP or JPEG image, or a WAV or FLAC recording. The result is saved as PNG, BMP or WAV.</p>,
          }}
          onOpen={openCarrier}
          onDropPath={(p) => void s.openCarrier(p)}
          overlay={
            <>
              {running && (
                <span className="stage-status" role="status">
                  <Icon name="spinner" className="spin" />
                  {STAGE_TEXT[s.stage ?? 'read']}
                </span>
              )}
              {s.view === 'changes' && changes && (
                <span className="stage-note is-spot">
                  <Icon name="info" />
                  <span>
                    Marked pixels hold changed low bits. {plural(changes.changedPixels, 'pixel')} changed, by at most {changes.maxChange} step
                    {changes.maxChange === 1 ? '' : 's'} out of 255.
                  </span>
                </span>
              )}
              {s.view === 'changes' && s.audioDiff && (
                <span className="stage-note is-spot">
                  <Icon name="info" />
                  <span>
                    {plural(s.audioDiff.changed, 'sample')} changed, by at most {s.audioDiff.max_change} step{s.audioDiff.max_change === 1 ? '' : 's'}. Bars
                    show where.
                  </span>
                </span>
              )}
            </>
          }
          bar={
            s.carrier && info ? (
              <>
                <CarrierName path={s.carrier.path} info={info} onClear={running ? undefined : clearCarrier} />
                <Segmented size="sm" label="View" value={s.view} options={views} onChange={(v) => s.patch({ view: v })} />
                {info.kind === 'image' && (
                  <IconButton icon="loupe" label={loupe ? 'Hide the loupe' : 'Show the loupe'} kbd="L" size="sm" side="top" active={loupe} onClick={() => setSettings({ loupe: !loupe })} />
                )}
                <Facts info={info} />
              </>
            ) : null
          }
        />
      </div>

      <aside className="work-side" aria-label="Encode options">
        <div className="side-scroll">
          <section className="side-section">
            <div className="side-head">
              <h2 className="side-title">What to hide</h2>
              <Segmented
                size="sm"
                label="Payload type"
                value={s.mode}
                options={[
                  { value: 'text', label: 'Message' },
                  { value: 'file', label: 'File' },
                ]}
                onChange={(mode) => s.patch({ mode })}
              />
            </div>
            {s.mode === 'text' ? (
              <TextArea
                label="Message"
                value={s.text}
                onChange={(text) => s.patch({ text })}
                placeholder="Meet at the north gate at six."
                rows={4}
                aside={<span className="field-aside num">{formatBytes(new TextEncoder().encode(s.text).length)}</span>}
              />
            ) : (
              <PayloadFile />
            )}
          </section>

          <section className="side-section">
            <PasswordField
              label="Password"
              value={s.password}
              onChange={(password) => s.patch({ password })}
              placeholder="At least 8 characters"
              onKeyDown={(e) => e.key === 'Enter' && void encode()}
              hint={<Strength password={s.password} />}
            />
          </section>

          <section className="side-section">
            <div className="field">
              <div className="field-head">
                <span className="field-label" id="depth-label">
                  Depth
                </span>
                <span className="field-aside">bits per value</span>
              </div>
              <Segmented
                stretch
                label="Depth in bits per value"
                value={s.bits}
                options={DEPTHS.map((d) => ({ value: d, label: `${d}`, hint: info ? formatBytes(info.capacity[d - 1]) : '' }))}
                onChange={(bits) => s.patch({ bits })}
              />
              <p className="field-note">
                {s.bits === 1
                  ? 'Changes each value by at most 1. The safest choice.'
                  : `Changes each value by up to ${(1 << s.bits) - 1}. More room, easier to detect.`}
              </p>
            </div>
            <div className="field">
              <span className="field-label">Cipher</span>
              <Segmented stretch size="sm" label="Cipher" value={s.cipher} options={CIPHERS.map((c) => ({ value: c.id, label: c.label }))} onChange={(cipher) => s.patch({ cipher })} />
            </div>
            <TextField
              label="Shuffle seed"
              aside={<span className="field-aside">optional</span>}
              mono
              value={s.seed}
              onChange={(seed) => s.patch({ seed })}
              placeholder="harbour-42"
              error={seedProblem}
              hint="A second secret that changes where the bits go. You need it again to decode."
            />
          </section>
        </div>

        <div className="side-foot">
          {s.status === 'done' && s.result ? (
            <Result />
          ) : (
            <>
              <FitMeter fill={fill} payload={payloadBytes} room={room} bits={s.bits} show={!!info && hasPayload} />
              {s.status === 'error' && s.error && (
                <p className="side-error selectable" role="alert">
                  <Icon name="alert" />
                  <span>{s.error}</span>
                </p>
              )}
              <Button
                variant="primary"
                size="lg"
                icon="lock"
                kbd="Ctrl Enter"
                busy={running}
                disabled={!!blocker}
                onClick={() => void encode()}
                className="side-action"
              >
                {running ? STAGE_TEXT[s.stage ?? 'read'] : 'Encode and save'}
              </Button>
              {blocker && !running && <p className="side-blocker">{blocker}</p>}
            </>
          )}
        </div>
      </aside>
    </div>
  );
}

function Strength({ password }: { password: string }) {
  const { ticks, text } = strength(password);
  if (!password) return <>Use a phrase you can remember. Nobody can recover it for you.</>;
  return (
    <span className="strength">
      <span className={`strength-ticks t${ticks}`} aria-hidden="true">
        {[1, 2, 3, 4].map((i) => (
          <i key={i} className={i <= ticks ? 'on' : ''} />
        ))}
      </span>
      {text}
    </span>
  );
}

function PayloadFile() {
  const s = useEncode();
  const ref = useRef<HTMLDivElement>(null);
  const over = useDropTarget(ref, (paths) => paths[0] && void s.setPayloadFile(paths[0]));
  const choose = async () => {
    const p = await pickAnyFile();
    if (p) await s.setPayloadFile(p);
  };
  return (
    <div ref={ref} className={`file-well ${over ? 'is-over' : ''}`}>
      {s.payloadPath ? (
        <>
          <Icon name="file" />
          <div className="file-well-text">
            <span className="file-well-name" title={s.payloadPath}>
              {basename(s.payloadPath)}
            </span>
            <span className="file-well-size num">{formatBytes(s.payloadSize)}</span>
          </div>
          <IconButton icon="x" label="Remove the file" size="sm" onClick={s.clearPayload} />
        </>
      ) : (
        <>
          <Icon name="file" />
          <div className="file-well-text">
            <span className="file-well-name is-muted">{over ? 'Drop to hide this file' : 'Drop a file, or choose one'}</span>
            <span className="file-well-size">Any type. Its name is kept, encrypted.</span>
          </div>
          <Button size="sm" onClick={() => void choose()}>
            Choose
          </Button>
        </>
      )}
    </div>
  );
}

function FitMeter({ fill, payload, room, bits, show }: { fill: number; payload: number; room: number; bits: number; show: boolean }) {
  const pct = Math.min(1, fill);
  const tone = fill > 1 ? 'is-over' : fill > 0.85 ? 'is-tight' : '';
  return (
    <div className={`fit ${tone}`} aria-live="polite">
      <div className="fit-row">
        <span>{show ? (fill > 1 ? 'Too large for this depth' : 'Room used') : 'Room'}</span>
        <span className="num">
          {show ? (
            <>
              {formatBytes(payload)} of {formatBytes(room)}
            </>
          ) : room > 0 ? (
            <>
              {formatBytes(room)} at {bits} bit{bits === 1 ? '' : 's'}
            </>
          ) : (
            'No carrier yet'
          )}
        </span>
      </div>
      <div className="fit-track" role="presentation">
        <span className="fit-bar" style={{ transform: `scaleX(${show ? pct : 0})` }} />
      </div>
      {show && <p className="fit-note">Measured before compression. Text often shrinks a lot.</p>}
    </div>
  );
}

function Result() {
  const s = useEncode();
  const el = useRef<HTMLDivElement>(null);
  const r = s.result!;
  useLayoutEffect(() => {
    if (el.current) enter(el.current, { opacity: 0, y: 8 });
  }, []);
  const share = (r.changed_slots / Math.max(1, r.total_slots)) * 100;
  return (
    <div ref={el} className="result" role="status">
      <div className="result-head">
        <span className="result-icon">
          <Icon name="check" />
        </span>
        <div className="result-title">
          <p>Saved and checked</p>
          <p className="result-path mono selectable" title={r.output_path}>
            {basename(r.output_path)}
          </p>
        </div>
        <Button size="sm" variant="quiet" className="result-done" onClick={s.dismissResult}>
          Done
        </Button>
      </div>
      <dl className="result-facts">
        <div>
          <dt>Output file</dt>
          <dd className="num">{formatBytes(r.output_bytes)}</dd>
        </div>
        <div>
          <dt>Stored</dt>
          <dd className="num">
            {formatBytes(r.stored_bytes)} of {formatBytes(r.capacity_bytes)}
          </dd>
        </div>
        <div>
          <dt>Values touched</dt>
          <dd className="num">{share < 0.1 ? '< 0.1' : share.toFixed(1)}%</dd>
        </div>
        <div>
          <dt>Cipher</dt>
          <dd>
            {CIPHERS.find((c) => c.id === r.cipher)?.label}, {r.bits} bit{r.bits === 1 ? '' : 's'}
          </dd>
        </div>
      </dl>
      <div className="result-actions">
        <Button size="sm" icon="folder" onClick={() => api.reveal(r.output_path).catch((e) => toast.error('Could not open the folder', String(e)))}>
          Show in folder
        </Button>
        <Button
          size="sm"
          variant="quiet"
          icon="copy"
          onClick={() =>
            navigator.clipboard
              .writeText(r.output_path)
              .then(() => toast.ok('Path copied'))
              .catch(() => toast.error('Could not copy the path'))
          }
        >
          Copy path
        </Button>
      </div>
    </div>
  );
}
