import { useLayoutEffect, useRef, type KeyboardEvent, type ReactNode } from 'react';
import { animate, gsap } from '../motion/gsap';

export interface SegmentOption<T extends string | number> {
  value: T;
  label: ReactNode;
  hint?: ReactNode;
  disabled?: boolean;
  title?: string;
}

interface SegmentedProps<T extends string | number> {
  value: T;
  options: SegmentOption<T>[];
  onChange: (v: T) => void;
  label: string;
  size?: 'sm' | 'md';
  stretch?: boolean;
  className?: string;
}

export function Segmented<T extends string | number>({ value, options, onChange, label, size = 'md', stretch, className = '' }: SegmentedProps<T>) {
  const root = useRef<HTMLDivElement>(null);
  const thumb = useRef<HTMLSpanElement>(null);
  const first = useRef(true);

  useLayoutEffect(() => {
    const el = root.current?.querySelector<HTMLButtonElement>('[aria-checked="true"]');
    if (!el || !thumb.current) return;
    const place = (jump: boolean) => {
      const vars = { x: el.offsetLeft, width: el.offsetWidth, opacity: 1 };
      if (jump) gsap.set(thumb.current, vars);
      else animate(thumb.current, { ...vars, duration: 0.26, ease: 'lock', overwrite: true });
    };
    place(first.current);
    first.current = false;
    const ro = new ResizeObserver(() => place(true));
    ro.observe(root.current!);
    let alive = true;
    document.fonts?.ready.then(() => alive && place(true));
    return () => {
      alive = false;
      ro.disconnect();
    };
  }, [value, options.length]);

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
    e.preventDefault();
    const enabled = options.filter((o) => !o.disabled);
    const i = enabled.findIndex((o) => o.value === value);
    const next =
      e.key === 'Home' ? 0 : e.key === 'End' ? enabled.length - 1 : (i + (e.key === 'ArrowRight' ? 1 : -1) + enabled.length) % enabled.length;
    onChange(enabled[next].value);
    requestAnimationFrame(() => root.current?.querySelector<HTMLButtonElement>('[aria-checked="true"]')?.focus());
  };

  return (
    <div
      ref={root}
      role="radiogroup"
      aria-label={label}
      className={`seg seg-${size} ${stretch ? 'seg-stretch' : ''} ${className}`}
      onKeyDown={onKey}
    >
      <span ref={thumb} className="seg-thumb" aria-hidden="true" />
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button
            key={String(o.value)}
            type="button"
            role="radio"
            aria-checked={on}
            tabIndex={on ? 0 : -1}
            disabled={o.disabled}
            title={o.title}
            className={`seg-option ${on ? 'is-on' : ''}`}
            onClick={() => onChange(o.value)}
          >
            <span className="seg-label">{o.label}</span>
            {o.hint != null && <span className="seg-hint num">{o.hint}</span>}
          </button>
        );
      })}
    </div>
  );
}
