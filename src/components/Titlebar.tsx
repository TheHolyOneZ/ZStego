import { getCurrentWindow } from '@tauri-apps/api/window';
import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { IconButton } from '../ui/Button';
import { Mark, WindowGlyph } from '../ui/Icon';
import { resolvedTheme, useSettings } from '../store/settings';
import { PAGES } from './Rail';

export function Titlebar() {
  const theme = useSettings((s) => s.theme);
  const set = useSettings((s) => s.set);
  const [maximized, setMaximized] = useState(false);
  const { pathname } = useLocation();
  const page = PAGES.find((p) => pathname.startsWith(p.to));
  const dark = resolvedTheme(theme) === 'dark';

  useEffect(() => {
    let off: (() => void) | undefined;
    let alive = true;
    const win = getCurrentWindow();
    const sync = () => win.isMaximized().then((m) => alive && setMaximized(m)).catch(() => undefined);
    sync();
    win
      .onResized(sync)
      .then((u) => {
        if (alive) off = u;
        else u();
      })
      .catch(() => undefined);
    return () => {
      alive = false;
      off?.();
    };
  }, []);

  const win = () => getCurrentWindow();

  return (
    <header className="titlebar" data-tauri-drag-region>
      <div className="titlebar-brand" data-tauri-drag-region>
        <Mark size={18} />
        <span className="titlebar-name" data-tauri-drag-region>
          Z-Stego
        </span>
        {page && (
          <span className="titlebar-crumb" data-tauri-drag-region>
            {page.label}
          </span>
        )}
      </div>
      <div className="titlebar-tools">
        <IconButton
          icon={dark ? 'sun' : 'moon'}
          label={dark ? 'Switch to the light theme' : 'Switch to the dark theme'}
          size="sm"
          onClick={() => set({ theme: dark ? 'light' : 'dark' })}
        />
      </div>
      <div className="window-buttons">
        <button type="button" className="window-btn" aria-label="Minimize" onClick={() => win().minimize()}>
          <WindowGlyph kind="min" />
        </button>
        <button type="button" className="window-btn" aria-label={maximized ? 'Restore' : 'Maximize'} onClick={() => win().toggleMaximize()}>
          <WindowGlyph kind={maximized ? 'restore' : 'max'} />
        </button>
        <button type="button" className="window-btn window-close" aria-label="Close" onClick={() => win().close()}>
          <WindowGlyph kind="close" />
        </button>
      </div>
    </header>
  );
}
