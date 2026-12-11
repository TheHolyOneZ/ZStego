import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { CipherId } from '../lib/tauri';

export type Theme = 'dark' | 'light' | 'system';
export type TextSize = 13 | 14 | 15 | 16;
export type Motion = 'full' | 'reduced';

interface SettingsState {
  theme: Theme;
  textSize: TextSize;
  motion: Motion;
  cipher: CipherId;
  outputDir: string | null;
  loupe: boolean;
  set: (patch: Partial<Omit<SettingsState, 'set'>>) => void;
}

function legacyDefaults(): Partial<SettingsState> {
  try {
    const raw = localStorage.getItem('zstego-app');
    if (!raw) return {};
    localStorage.removeItem('zstego-app');
    const old = JSON.parse(raw)?.state;
    return {
      theme: old?.theme === 'light' ? 'light' : 'dark',
      cipher: old?.settings?.default_encryption === 'chacha20' ? 'chacha20' : 'aes-gcm',
    };
  } catch {
    return {};
  }
}

export const useSettings = create<SettingsState>()(
  persist(
    (set) => ({
      theme: 'dark',
      textSize: 14,
      motion: 'full',
      cipher: 'aes-gcm',
      outputDir: null,
      loupe: true,
      ...legacyDefaults(),
      set: (patch) => set(patch),
    }),
    {
      name: 'zstego-settings',
      version: 1,
      partialize: ({ set: _set, ...rest }) => rest,
    },
  ),
);

const dark = typeof window !== 'undefined' ? window.matchMedia('(prefers-color-scheme: dark)') : null;

export function resolvedTheme(theme: Theme): 'dark' | 'light' {
  if (theme === 'system') return dark?.matches === false ? 'light' : 'dark';
  return theme;
}

function apply(s: SettingsState) {
  const root = document.documentElement;
  root.dataset.theme = resolvedTheme(s.theme);
  root.dataset.motion = s.motion;
  root.style.setProperty('--ui-size', `${s.textSize}px`);
}

export function startSettings() {
  apply(useSettings.getState());
  useSettings.subscribe(apply);
  dark?.addEventListener('change', () => apply(useSettings.getState()));
}
