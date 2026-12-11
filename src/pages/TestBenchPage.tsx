import { useRef } from 'react';
import { create } from 'zustand';
import { pickCarrier, useDropTarget } from '../lib/files';
import { basename, errorText, formatBytes } from '../lib/format';
import { useKeys } from '../lib/keys';
import { api, cipherLabel, type CarrierInfo, type CipherId, type Depth } from '../lib/tauri';
import { Button } from '../ui/Button';
import { Empty } from '../ui/Empty';
import { Icon } from '../ui/Icon';
import { toast } from '../ui/Toast';

const PAYLOAD = 'Z-Stego round trip, 0123456789, ünïcödé, a line\nand a tab\tat the end.';

interface Check {
  id: string;
  group: string;
  label: string;
  cipher: CipherId;
  bits: Depth;
  seed: string | null;
  expect: 'roundtrip' | 'wrong-password' | 'missing-seed';
}

const CHECKS: Check[] = [
  ...([1, 2, 3, 4] as Depth[]).map((bits) => ({
    id: `aes-${bits}`,
    group: 'AES-256-GCM',
    label: `${bits} bit${bits === 1 ? '' : 's'} per value`,
    cipher: 'aes-gcm' as CipherId,
    bits,
    seed: null,
    expect: 'roundtrip' as const,
  })),
  ...([1, 2, 3, 4] as Depth[]).map((bits) => ({
    id: `chacha-${bits}`,
    group: 'ChaCha20-Poly1305',
    label: `${bits} bit${bits === 1 ? '' : 's'} per value`,
    cipher: 'chacha20' as CipherId,
    bits,
    seed: null,
    expect: 'roundtrip' as const,
  })),
  { id: 'seed-word', group: 'With a shuffle seed', label: 'Seed "harbour-42", AES, 1 bit', cipher: 'aes-gcm', bits: 1, seed: 'harbour-42', expect: 'roundtrip' },
  { id: 'seed-number', group: 'With a shuffle seed', label: 'Seed "7", ChaCha20, 2 bits', cipher: 'chacha20', bits: 2, seed: '7', expect: 'roundtrip' },
  { id: 'seed-unicode', group: 'With a shuffle seed', label: 'Seed with accents, AES, 4 bits', cipher: 'aes-gcm', bits: 4, seed: 'süßes geheimnis', expect: 'roundtrip' },
  {
    id: 'seed-long',
    group: 'With a shuffle seed',
    label: 'Seed of 22 digits, ChaCha20, 3 bits',
    cipher: 'chacha20',
    bits: 3,
    seed: '1234567890123456789012',
    expect: 'roundtrip',
  },
  { id: 'wrong-password', group: 'Refusals', label: 'A wrong password opens nothing', cipher: 'aes-gcm', bits: 1, seed: null, expect: 'wrong-password' },
  { id: 'missing-seed', group: 'Refusals', label: 'A missing seed opens nothing', cipher: 'chacha20', bits: 1, seed: 'harbour-42', expect: 'missing-seed' },
];

const GROUPS = [...new Set(CHECKS.map((c) => c.group))];

type Status = 'waiting' | 'running' | 'pass' | 'fail';

interface Outcome {
  status: Status;
  encodeMs?: number;
  decodeMs?: number;
  note?: string;
}

interface BenchState {
  path: string | null;
  info: CarrierInfo | null;
  error: string | null;
  running: boolean;
  stop: boolean;
  results: Record<string, Outcome>;
  patch: (p: Partial<BenchState>) => void;
  choose: (path: string) => Promise<void>;
  run: () => Promise<void>;
}

function password(): string {
  const a = new Uint8Array(12);
  crypto.getRandomValues(a);
  return Array.from(a, (b) => b.toString(36).padStart(2, '0')).join('');
}

const useBench = create<BenchState>()((set, get) => ({
  path: null,
  info: null,
  error: null,
  running: false,
  stop: false,
  results: {},
  patch: (p) => set(p),
  choose: async (path) => {
    set({ path, info: null, error: null, results: {} });
    try {
      set({ info: await api.analyze(path) });
    } catch (e) {
      set({ error: errorText(e) });
    }
  },
  run: async () => {
    const { path, info, running } = get();
    if (!path || !info || running) return;
    set({ running: true, stop: false, results: Object.fromEntries(CHECKS.map((c) => [c.id, { status: 'waiting' as Status }])) });
    const put = (id: string, o: Outcome) => set((s) => ({ results: { ...s.results, [id]: o } }));
    for (const c of CHECKS) {
      if (get().stop) break;
      put(c.id, { status: 'running' });
      const out = await api.tempPath(info.kind === 'image' ? 'png' : 'wav');
      const pw = password();
      let encodeMs: number | undefined;
      try {
        const t0 = performance.now();
        await api.encode(
          { carrier_path: path, output_path: out, payload: { kind: 'text', text: PAYLOAD }, cipher: c.cipher, password: pw, bits: c.bits, seed: c.seed },
          () => undefined,
        );
        encodeMs = Math.round(performance.now() - t0);
        const t1 = performance.now();
        if (c.expect === 'roundtrip') {
          const r = await api.decode({ carrier_path: out, password: pw, seed: c.seed }, () => undefined);
          const decodeMs = Math.round(performance.now() - t1);
          const ok = r.preview.kind === 'text' && r.preview.text === PAYLOAD && r.cipher === c.cipher && r.bits === c.bits;
          put(c.id, { status: ok ? 'pass' : 'fail', encodeMs, decodeMs, note: ok ? undefined : 'The decoded text did not match' });
        } else {
          const wrong = c.expect === 'wrong-password' ? { password: `${pw}x`, seed: c.seed } : { password: pw, seed: null };
          try {
            await api.decode({ carrier_path: out, ...wrong }, () => undefined);
            put(c.id, { status: 'fail', encodeMs, note: 'It opened anyway' });
          } catch (e) {
            const decodeMs = Math.round(performance.now() - t1);
            const msg = errorText(e);
            const ok = msg.startsWith('Nothing opened');
            put(c.id, { status: ok ? 'pass' : 'fail', encodeMs, decodeMs, note: ok ? undefined : msg });
          }
        }
      } catch (e) {
        put(c.id, { status: 'fail', encodeMs, note: errorText(e) });
      } finally {
        await api.forgetRevealed().catch(() => undefined);
        await api.removeTemp(out).catch(() => undefined);
      }
    }
    set({ running: false });
  },
}));

function ms(v: number | undefined): string {
  if (v == null) return '';
  return v >= 1000 ? `${(v / 1000).toFixed(2)} s` : `${v} ms`;
}

export function TestBenchPage() {
  const s = useBench();
  const well = useRef<HTMLDivElement>(null);
  const over = useDropTarget(well, (paths) => paths[0] && !s.running && void s.choose(paths[0]));
  const list = CHECKS.map((c) => s.results[c.id]);
  const passed = list.filter((r) => r?.status === 'pass').length;
  const failed = list.filter((r) => r?.status === 'fail').length;
  const started = list.some(Boolean);
  const done = passed + failed;

  const choose = async () => {
    const p = await pickCarrier();
    if (p) await s.choose(p);
  };

  const copy = () => {
    const lines = [`Z-Stego test bench, ${new Date().toISOString()}`, `Carrier: ${s.path}`, `${passed} passed, ${failed} failed, ${CHECKS.length} checks`, ''];
    for (const g of GROUPS) {
      lines.push(g);
      for (const c of CHECKS.filter((x) => x.group === g)) {
        const r = s.results[c.id];
        if (!r || r.status === 'waiting') continue;
        lines.push(`  ${r.status === 'pass' ? 'pass' : r.status === 'fail' ? 'FAIL' : r.status}  ${c.label}  ${ms(r.encodeMs)} ${ms(r.decodeMs)}${r.note ? `  ${r.note}` : ''}`);
      }
      lines.push('');
    }
    navigator.clipboard
      .writeText(lines.join('\n'))
      .then(() => toast.ok('Results copied'))
      .catch(() => toast.error('Could not copy the results'));
  };

  useKeys({
    'mod+o': () => !s.running && void choose(),
    'mod+Enter': () => void s.run(),
  });

  return (
    <div className="page-scroll">
      <div className="bench">
        <div className="page-head">
          <h1 className="page-title">Test bench</h1>
          <p className="page-lede">
            Runs {CHECKS.length} real encode and decode checks on a carrier you choose. Each one writes a throwaway file to the temp folder and deletes it.
          </p>
        </div>

        <div className="bench-top">
          <div ref={well} className={`file-well ${over ? 'is-over' : ''}`}>
            <Icon name={s.info?.kind === 'audio' ? 'wave' : 'image'} />
            <div className="file-well-text">
              <span className={`file-well-name ${s.path ? '' : 'is-muted'}`} title={s.path ?? undefined}>
                {s.path ? basename(s.path) : 'Drop a carrier, or choose one'}
              </span>
              <span className="file-well-size num">
                {s.error
                  ? s.error
                  : s.info
                    ? `${s.info.format.toUpperCase()}, ${formatBytes(s.info.capacity[0])} of room at 1 bit`
                    : 'Any image or recording that Encode accepts'}
              </span>
            </div>
            <Button size="sm" onClick={() => void choose()} disabled={s.running}>
              Choose
            </Button>
          </div>
          <div className="bench-actions">
            {s.running ? (
              <Button variant="secondary" size="lg" icon="stop" onClick={() => s.patch({ stop: true })} disabled={s.stop}>
                {s.stop ? 'Stopping after this check' : 'Stop'}
              </Button>
            ) : (
              <Button variant="primary" size="lg" icon="play" kbd="Ctrl Enter" disabled={!s.info} onClick={() => void s.run()}>
                Run {CHECKS.length} checks
              </Button>
            )}
            {started && !s.running && (
              <Button variant="quiet" icon="copy" onClick={copy}>
                Copy results
              </Button>
            )}
          </div>
        </div>

        {started ? (
          <>
            <div className="bench-summary" aria-live="polite">
              <div className="ticks" aria-hidden="true">
                {CHECKS.map((c) => (
                  <i key={c.id} className={`tick tick-${s.results[c.id]?.status ?? 'waiting'}`} />
                ))}
              </div>
              <p className="num">
                {s.running ? `Running check ${Math.min(done + 1, CHECKS.length)} of ${CHECKS.length}` : `${done} of ${CHECKS.length} checks ran`}.{' '}
                <span className="ok-text">{passed} passed</span>
                {failed > 0 && (
                  <>
                    , <span className="danger-text">{failed} failed</span>
                  </>
                )}
                .
              </p>
            </div>
            <div className="bench-groups">
              {GROUPS.map((g) => {
                const cases = CHECKS.filter((c) => c.group === g);
                const ok = cases.filter((c) => s.results[c.id]?.status === 'pass').length;
                return (
                  <section key={g} className="bench-group">
                    <h2 className="bench-group-title">
                      {g}
                      <span className="num">
                        {ok} of {cases.length}
                      </span>
                    </h2>
                    {cases.map((c) => {
                      const r = s.results[c.id] ?? { status: 'waiting' };
                      return (
                        <div key={c.id} className={`bench-row is-${r.status}`}>
                          <span className="bench-state">
                            {r.status === 'pass' && <Icon name="check" />}
                            {r.status === 'fail' && <Icon name="x" />}
                            {r.status === 'running' && <Icon name="spinner" className="spin" />}
                            {r.status === 'waiting' && <i className="bench-dot" />}
                          </span>
                          <span className="bench-label">{c.label}</span>
                          {r.note && (
                            <span className="bench-note selectable" title={r.note}>
                              {r.note}
                            </span>
                          )}
                          <span className="bench-time mono num">
                            {r.encodeMs != null && `${ms(r.encodeMs)} + ${ms(r.decodeMs)}`}
                          </span>
                          <span className="bench-cipher">{cipherLabel(c.cipher)}</span>
                        </div>
                      );
                    })}
                  </section>
                );
              })}
            </div>
          </>
        ) : (
          <div className="bench-empty">
            <Empty icon="flask" title={s.info ? 'Ready to run' : 'Pick a carrier to test with'}>
              <p>
                {s.info
                  ? `Each check hides a short message, reads the saved file back with the right password and compares the text. The last two make sure a wrong password or a missing seed opens nothing.`
                  : 'A small PNG or a few seconds of WAV is enough. Larger files make every check slower.'}
              </p>
            </Empty>
          </div>
        )}
      </div>
    </div>
  );
}
