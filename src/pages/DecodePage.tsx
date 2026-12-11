import { useLayoutEffect, useMemo, useRef } from 'react';
import { CarrierName, Facts } from '../components/CarrierBar';
import { Stage } from '../components/Stage';
import { pickCarrier, pickRevealTarget } from '../lib/files';
import { basename, errorText, formatBytes } from '../lib/format';
import { useKeys } from '../lib/keys';
import { imageCanvas } from '../lib/pixels';
import { api, cipherLabel, STAGE_TEXT, type Preview } from '../lib/tauri';
import { enter } from '../motion/gsap';
import { useDecode } from '../store/decode';
import { useSettings } from '../store/settings';
import { Button, IconButton } from '../ui/Button';
import { PasswordField, TextField } from '../ui/Field';
import { Icon } from '../ui/Icon';
import { toast } from '../ui/Toast';
import { seedError } from './EncodePage';

export function DecodePage() {
  const s = useDecode();
  const loupe = useSettings((st) => st.loupe);
  const setSettings = useSettings((st) => st.set);
  const info = s.carrier?.info ?? null;
  const pixels = s.carrier?.pixels ?? null;
  const layer = useMemo(() => (pixels ? imageCanvas(pixels) : null), [pixels]);
  const running = s.status === 'running';
  const seedProblem = seedError(s.seed);
  const blocker = !s.carrier ? 'Add the carrier you want to open.' : !s.password ? 'Enter the password.' : seedProblem;

  const openCarrier = async () => {
    const path = await pickCarrier();
    if (path) void s.openCarrier(path);
  };

  const decode = () => {
    if (blocker || running) return;
    void useDecode.getState().run();
  };

  useKeys({
    'mod+o': () => void openCarrier(),
    'mod+Enter': decode,
    l: () => setSettings({ loupe: !loupe }),
  });

  return (
    <div className="work">
      <div className="work-main">
        <div className="page-head">
          <h1 className="page-title">Decode</h1>
          <p className="page-lede">Open what a carrier holds with its password, and the seed if one was used.</p>
        </div>
        <Stage
          loading={s.loading}
          error={s.loadError}
          hasCarrier={!!s.carrier}
          layer={layer}
          smooth
          pixels={pixels}
          wave={s.carrier?.wave ?? null}
          busy={running ? STAGE_TEXT[s.stage ?? 'read'] : null}
          lowBits={1}
          loupe={loupe && info?.kind === 'image'}
          empty={{
            icon: 'unlock',
            title: 'Drop the file that holds the data',
            body: <p>The PNG, BMP or WAV that Z-Stego saved. A lossless copy of it works too, such as a WAV turned into FLAC.</p>,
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
              {info?.legacy && !running && (
                <span className="stage-note">
                  <Icon name="alert" />
                  <span>
                    Made with Z-Stego 0.1.0. Anyone can read its header and see it holds {formatBytes(info.legacy.payload_bytes)}. Decode it, then encode it
                    again to hide that.
                  </span>
                </span>
              )}
            </>
          }
          bar={
            s.carrier && info ? (
              <>
                <CarrierName path={s.carrier.path} info={info} onClear={running ? undefined : s.clearCarrier} />
                {info.kind === 'image' && (
                  <IconButton icon="loupe" label={loupe ? 'Hide the loupe' : 'Show the loupe'} kbd="L" size="sm" side="top" active={loupe} onClick={() => setSettings({ loupe: !loupe })} />
                )}
                <Facts info={info} />
              </>
            ) : null
          }
        />
      </div>

      <aside className="work-side" aria-label="Decode options">
        <div className="side-scroll">
          <section className="side-section">
            <PasswordField
              label="Password"
              value={s.password}
              onChange={(password) => s.patch({ password })}
              placeholder="The password used to encode"
              onKeyDown={(e) => e.key === 'Enter' && decode()}
            />
            <TextField
              label="Shuffle seed"
              aside={<span className="field-aside">if one was used</span>}
              mono
              value={s.seed}
              onChange={(seed) => s.patch({ seed })}
              placeholder="Leave empty if none"
              error={seedProblem}
              onKeyDown={(e) => e.key === 'Enter' && decode()}
            />
            <p className="side-text">
              Files from Z-Stego 0.1.1 and later show nothing until the password and seed are right. A wrong guess and an empty file look the same on
              purpose.
            </p>
          </section>
          {s.status === 'done' && s.result && <Revealed />}
        </div>

        {!(s.status === 'done' && s.result) && (
          <div className="side-foot">
            {s.status === 'error' && s.error && (
              <p className="side-error selectable" role="alert">
                <Icon name="alert" />
                <span>{s.error}</span>
              </p>
            )}
            <Button variant="primary" size="lg" icon="unlock" kbd="Ctrl Enter" busy={running} disabled={!!blocker} onClick={decode} className="side-action">
              {running ? STAGE_TEXT[s.stage ?? 'read'] : 'Decode'}
            </Button>
            {blocker && !running && <p className="side-blocker">{blocker}</p>}
          </div>
        )}
      </aside>
    </div>
  );
}

function Revealed() {
  const s = useDecode();
  const outputDir = useSettings((st) => st.outputDir);
  const el = useRef<HTMLElement>(null);
  const r = s.result!;
  useLayoutEffect(() => {
    if (el.current) enter(el.current, { opacity: 0, y: 8 });
  }, []);

  const save = async () => {
    const target = await pickRevealTarget(r.name ?? (r.kind === 'text' ? 'message.txt' : null), outputDir);
    if (!target) return;
    try {
      await api.saveRevealed(target);
      s.patch({ savedTo: target });
    } catch (e) {
      toast.error('Could not save', errorText(e));
    }
  };

  const copy = () => {
    if (r.preview.kind !== 'text') return;
    navigator.clipboard
      .writeText(r.preview.text)
      .then(() => toast.ok(r.preview.kind === 'text' && r.preview.truncated ? 'Copied the first 64 KB' : 'Message copied'))
      .catch(() => toast.error('Could not copy'));
  };

  return (
    <section ref={el} className="side-section revealed" aria-label="Revealed payload">
      <div className="result-head">
        <span className="result-icon">
          <Icon name="check" />
        </span>
        <div className="result-title">
          <p>{r.kind === 'text' ? 'Message found' : 'File found'}</p>
          <p className="result-sub">
            {r.name ? <span className="mono">{r.name}</span> : null}
            {r.name ? ', ' : ''}
            <span className="num">{formatBytes(r.size)}</span>, {cipherLabel(r.cipher)}, {r.bits} bit{r.bits === 1 ? '' : 's'}
            {r.format_version === 1 ? ', made with 0.1.0' : ''}
          </p>
        </div>
        <Button size="sm" variant="quiet" className="result-done" onClick={() => void s.forget()}>
          Forget
        </Button>
      </div>
      <PreviewBox preview={r.preview} />
      {s.savedTo && (
        <p className="saved-line">
          <Icon name="check" />
          <span className="mono" title={s.savedTo}>
            {basename(s.savedTo)}
          </span>
          <button type="button" className="link" onClick={() => api.reveal(s.savedTo!).catch((e) => toast.error('Could not open the folder', errorText(e)))}>
            Show in folder
          </button>
        </p>
      )}
      <div className="result-actions">
        {r.kind === 'text' && (
          <Button size="sm" icon="copy" onClick={copy}>
            Copy message
          </Button>
        )}
        <Button size="sm" variant={r.kind === 'text' ? 'quiet' : 'secondary'} icon="open" onClick={() => void save()}>
          {r.kind === 'text' ? 'Save as file' : 'Save file'}
        </Button>
      </div>
      <p className="side-text">The revealed data stays in memory only until you forget it, open another carrier or close the app.</p>
    </section>
  );
}

function PreviewBox({ preview }: { preview: Preview }) {
  if (preview.kind === 'image') {
    return (
      <div className="preview preview-image">
        <img src={`data:${preview.mime};base64,${preview.data}`} alt="The revealed image" />
      </div>
    );
  }
  if (preview.kind === 'text') {
    return (
      <div className="preview">
        <pre className="preview-text selectable">{preview.text}</pre>
        {preview.truncated && <p className="preview-more">Showing the first 64 KB. Save the file to see the rest.</p>}
      </div>
    );
  }
  const bytes = preview.hex.split(' ').filter(Boolean);
  const rows: string[][] = [];
  for (let i = 0; i < bytes.length; i += 8) rows.push(bytes.slice(i, i + 8));
  return (
    <div className="preview">
      <div className="hexdump mono num selectable">
        {rows.map((row, i) => (
          <div key={i} className="hex-row">
            <span className="hex-addr">{(i * 8).toString(16).padStart(4, '0')}</span>
            <span className="hex-bytes">{row.join(' ')}</span>
            <span className="hex-ascii">
              {row
                .map((b) => {
                  const n = parseInt(b, 16);
                  return n >= 32 && n < 127 ? String.fromCharCode(n) : '.';
                })
                .join('')}
            </span>
          </div>
        ))}
      </div>
      {preview.truncated && <p className="preview-more">Showing the first 256 bytes. Save the file to open it.</p>}
    </div>
  );
}
