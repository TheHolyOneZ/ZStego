import type { ReactNode } from 'react';

const paths = {
  lock: (
    <>
      <rect x="3" y="7" width="10" height="7" rx="1.5" />
      <path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" />
    </>
  ),
  unlock: (
    <>
      <rect x="3" y="7" width="10" height="7" rx="1.5" />
      <path d="M5.5 7V5a2.5 2.5 0 0 1 4.85-.85" />
    </>
  ),
  loupe: (
    <>
      <circle cx="7" cy="7" r="4.25" />
      <path d="M10.2 10.2 13.5 13.5" />
      <path d="M5.5 7h3M7 5.5v3" />
    </>
  ),
  flask: (
    <>
      <path d="M6 2.25h4" />
      <path d="M6.75 2.25v4.1L3.35 12.4a1.15 1.15 0 0 0 1 1.6h7.3a1.15 1.15 0 0 0 1-1.6L9.25 6.35v-4.1" />
      <path d="M4.9 10.25h6.2" />
    </>
  ),
  sliders: (
    <>
      <path d="M2.5 4.5H9M12 4.5h1.5M2.5 11.5H4M7 11.5h6.5" />
      <circle cx="10.5" cy="4.5" r="1.5" />
      <circle cx="5.5" cy="11.5" r="1.5" />
    </>
  ),
  sun: (
    <>
      <circle cx="8" cy="8" r="2.75" />
      <path d="M8 1.75v1.5M8 12.75v1.5M1.75 8h1.5M12.75 8h1.5M3.6 3.6l1.05 1.05M11.35 11.35l1.05 1.05M3.6 12.4l1.05-1.05M11.35 4.65l1.05-1.05" />
    </>
  ),
  moon: <path d="M13.25 9.6A5.5 5.5 0 0 1 6.4 2.75a5.5 5.5 0 1 0 6.85 6.85Z" />,
  eye: (
    <>
      <path d="M1.75 8S4 3.75 8 3.75 14.25 8 14.25 8 12 12.25 8 12.25 1.75 8 1.75 8Z" />
      <circle cx="8" cy="8" r="2" />
    </>
  ),
  eyeOff: (
    <>
      <path d="M6.3 4a6.4 6.4 0 0 1 1.7-.25C12 3.75 14.25 8 14.25 8a10.4 10.4 0 0 1-1.6 2.2M10.3 11.85a6 6 0 0 1-2.3.4C4 12.25 1.75 8 1.75 8a10.6 10.6 0 0 1 2.4-2.9" />
      <path d="M2.5 2.5l11 11" />
    </>
  ),
  check: <path d="M3.5 8.5l3 3 6-6.75" />,
  x: <path d="M4 4l8 8M12 4l-8 8" />,
  alert: (
    <>
      <circle cx="8" cy="8" r="6.25" />
      <path d="M8 4.75v3.75" />
      <circle cx="8" cy="11" r="0.6" fill="currentColor" />
    </>
  ),
  info: (
    <>
      <circle cx="8" cy="8" r="6.25" />
      <path d="M8 7.25v4" />
      <circle cx="8" cy="5" r="0.6" fill="currentColor" />
    </>
  ),
  folder: <path d="M2 4.5a1 1 0 0 1 1-1h3l1.5 1.5H13a1 1 0 0 1 1 1V12a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1Z" />,
  copy: (
    <>
      <rect x="5.5" y="5.5" width="8" height="8" rx="1.5" />
      <path d="M10.5 3.5V3a1 1 0 0 0-1-1H3a1 1 0 0 0-1 1v6.5a1 1 0 0 0 1 1h.5" />
    </>
  ),
  file: (
    <>
      <path d="M4 1.75h5l3.5 3.5v8a1 1 0 0 1-1 1h-7.5a1 1 0 0 1-1-1v-10.5a1 1 0 0 1 1-1Z" />
      <path d="M9 1.75v3.5h3.5" />
    </>
  ),
  image: (
    <>
      <rect x="2" y="2.5" width="12" height="11" rx="1.5" />
      <circle cx="5.75" cy="6" r="1.25" />
      <path d="M2 11.5l3.5-3.5 3 3 2-2 3.5 3.5" />
    </>
  ),
  wave: <path d="M1.75 8h1M4.5 5.25v5.5M7 2.75v10.5M9.5 5v6M12 6.75v2.5M14.25 8h0" />,
  text: <path d="M3.5 4h9M8 4v8.5M6.25 12.5h3.5" />,
  play: <path d="M5 3.25v9.5L12.75 8Z" />,
  stop: <rect x="4" y="4" width="8" height="8" rx="1" />,
  open: (
    <>
      <path d="M8 2.25v7.5M5 7l3 3 3-3" />
      <path d="M2.5 10.5v2a1 1 0 0 0 1 1h9a1 1 0 0 0 1-1v-2" />
    </>
  ),
  split: (
    <>
      <rect x="2" y="3" width="12" height="10" rx="1.5" />
      <path d="M8 3v10" />
    </>
  ),
  clear: (
    <>
      <circle cx="8" cy="8" r="6.25" />
      <path d="M6 6l4 4M10 6l-4 4" />
    </>
  ),
  undo: <path d="M5 4 2.5 6.5 5 9M2.5 6.5h7a3.25 3.25 0 0 1 0 6.5H7" />,
  external: <path d="M9.5 2.5h4v4M13.5 2.5 8 8M12 9.5v3a1 1 0 0 1-1 1H3.5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h3" />,
  chevron: <path d="M4 6l4 4 4-4" />,
  layers: <path d="M8 2.5l6 3-6 3-6-3ZM2 8.5l6 3 6-3M2 11.5l6 3 6-3" />,
  histogram: <path d="M2.5 13.5h11M4 13.5V9M6.5 13.5V5M9 13.5V7.5M11.5 13.5V3.5" />,
  bytes: <path d="M5 3.5 2.5 8 5 12.5M11 3.5 13.5 8 11 12.5M9 3 7 13" />,
  spinner: <path d="M8 2a6 6 0 1 1-6 6" />,
  key: (
    <>
      <circle cx="5.25" cy="10.75" r="2.75" />
      <path d="M7.25 8.75 13 3M11 5l1.5 1.5M9.5 6.5l1.25 1.25" />
    </>
  ),
} satisfies Record<string, ReactNode>;

export type IconName = keyof typeof paths;

export function Icon({ name, size = 16, className }: { name: IconName; size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className ? `icon ${className}` : 'icon'}
    >
      {paths[name]}
    </svg>
  );
}

export function Mark({ size = 20 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" className="mark">
      <path fill="currentColor" d="M4 4h16v3.5H4zM4 16.5h16V20H4zM13.25 7.5h3.5V11h-3.5zM10.25 10.5h3.5V14h-3.5zM7.25 13.5h3.5V17h-3.5z" />
    </svg>
  );
}

export function WindowGlyph({ kind }: { kind: 'min' | 'max' | 'restore' | 'close' }) {
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth={1} aria-hidden="true">
      {kind === 'min' && <path d="M1.5 6.5h9" />}
      {kind === 'max' && <rect x="1.5" y="1.5" width="9" height="9" rx="0.5" />}
      {kind === 'restore' && (
        <>
          <rect x="1.5" y="3.5" width="7" height="7" rx="0.5" />
          <path d="M3.5 3.5v-2h7v7h-2" />
        </>
      )}
      {kind === 'close' && <path d="M1.75 1.75l8.5 8.5M10.25 1.75l-8.5 8.5" />}
    </svg>
  );
}
