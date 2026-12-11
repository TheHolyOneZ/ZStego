import { open } from '@tauri-apps/plugin-dialog';
import type { ReactNode } from 'react';
import { version as VERSION } from '../../package.json';
import { api, CIPHERS } from '../lib/tauri';
import { errorText } from '../lib/format';
import { useSettings, type TextSize } from '../store/settings';
import { Button } from '../ui/Button';
import { Icon, Mark } from '../ui/Icon';
import { Segmented } from '../ui/Segmented';
import { Select } from '../ui/Select';
import { toast } from '../ui/Toast';
import { Switch } from '../ui/Toggles';

function Row({ title, text, children }: { title: string; text: ReactNode; children: ReactNode }) {
  return (
    <div className="setting-line">
      <div>
        <p className="setting-name">{title}</p>
        <p className="setting-text">{text}</p>
      </div>
      <div className="setting-control">{children}</div>
    </div>
  );
}

const LINKS = [
  { label: 'Source code', detail: 'github.com/TheHolyOneZ/ZStego', url: 'https://github.com/TheHolyOneZ/ZStego' },
  { label: 'Website and downloads', detail: 'zsync.eu/zstego', url: 'https://zsync.eu/zstego/' },
  { label: 'License text', detail: 'GNU GPL version 3 or later', url: 'https://www.gnu.org/licenses/gpl-3.0.html' },
];

export function SettingsPage() {
  const s = useSettings();

  const chooseFolder = async () => {
    const dir = await open({ directory: true, multiple: false, defaultPath: s.outputDir ?? undefined });
    if (typeof dir === 'string') s.set({ outputDir: dir });
  };

  return (
    <div className="page-scroll">
      <div className="settings">
        <div className="page-head">
          <h1 className="page-title">Settings</h1>
          <p className="page-lede">Changes apply at once and stay on this computer.</p>
        </div>

        <section className="settings-group" aria-labelledby="set-look">
          <h2 id="set-look" className="settings-title">
            Appearance
          </h2>
          <Row title="Theme" text="Both are neutral gray, so the carrier's colors read true.">
            <Segmented
              size="sm"
              label="Theme"
              value={s.theme}
              options={[
                { value: 'dark', label: 'Dark' },
                { value: 'light', label: 'Light' },
                { value: 'system', label: 'Match the system' },
              ]}
              onChange={(theme) => s.set({ theme })}
            />
          </Row>
          <Row title="Text size" text="Scales every label and value in the window.">
            <Select<TextSize>
              label="Text size"
              value={s.textSize}
              options={[
                { value: 13, label: 'Compact', hint: '13 px' },
                { value: 14, label: 'Default', hint: '14 px' },
                { value: 15, label: 'Large', hint: '15 px' },
                { value: 16, label: 'Larger', hint: '16 px' },
              ]}
              onChange={(textSize) => s.set({ textSize })}
            />
          </Row>
          <Row title="Motion" text="Reduced keeps every state change but drops the sliding and the scan line sweep.">
            <Segmented
              size="sm"
              label="Motion"
              value={s.motion}
              options={[
                { value: 'full', label: 'Full' },
                { value: 'reduced', label: 'Reduced' },
              ]}
              onChange={(motion) => s.set({ motion })}
            />
          </Row>
          <Row title="Loupe" text="A magnifier over images that shows each pixel's bits. Press L to toggle it on any page.">
            <Switch checked={s.loupe} onChange={(loupe) => s.set({ loupe })} label="Loupe" />
          </Row>
        </section>

        <section className="settings-group" aria-labelledby="set-encode">
          <h2 id="set-encode" className="settings-title">
            Encoding
          </h2>
          <Row title="Cipher for new files" text="Both are authenticated. ChaCha20 is often faster on machines without AES hardware.">
            <Segmented size="sm" label="Default cipher" value={s.cipher} options={CIPHERS.map((c) => ({ value: c.id, label: c.label }))} onChange={(cipher) => s.set({ cipher })} />
          </Row>
          <Row
            title="Save folder"
            text={
              s.outputDir ? (
                <span className="mono path-text" title={s.outputDir}>
                  {s.outputDir}
                </span>
              ) : (
                'Not set. The save dialog opens next to the carrier.'
              )
            }
          >
            <div className="setting-buttons">
              <Button size="sm" icon="folder" onClick={() => void chooseFolder()}>
                Choose
              </Button>
              {s.outputDir && (
                <Button size="sm" variant="quiet" onClick={() => s.set({ outputDir: null })}>
                  Clear
                </Button>
              )}
            </div>
          </Row>
        </section>

        <section className="settings-group" aria-labelledby="set-about">
          <h2 id="set-about" className="settings-title">
            About
          </h2>
          <div className="about">
            <Mark size={28} />
            <div>
              <p className="about-name">
                Z-Stego <span className="mono num">{VERSION}</span>
              </p>
              <p className="setting-text">
                Hides an encrypted file or message in the lowest bits of a PNG, BMP or JPEG image or an 8 to 32-bit PCM WAV or FLAC recording. The key
                comes from Argon2id with 64 MiB and 3 passes, the payload is sealed with AES-256-GCM or ChaCha20-Poly1305, and the password also decides
                where the bits go. It works offline and makes no network requests. Files from 0.1.0 still open.
              </p>
            </div>
          </div>
          <div className="link-rows">
            {LINKS.map((l) => (
              <button key={l.url} type="button" className="link-row" onClick={() => api.openUrl(l.url).catch((e) => toast.error('Could not open the link', errorText(e)))}>
                <span className="link-row-label">{l.label}</span>
                <span className="link-row-detail">{l.detail}</span>
                <Icon name="external" />
              </button>
            ))}
          </div>
          <p className="setting-text">Copyright 2026 TheHolyOneZ. Free software under the GNU General Public License, version 3 or later.</p>
        </section>
      </div>
    </div>
  );
}
