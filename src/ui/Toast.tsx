import { useEffect, useLayoutEffect, useRef } from 'react';
import { create } from 'zustand';
import { animate, enter } from '../motion/gsap';
import { Icon, type IconName } from './Icon';

type Tone = 'info' | 'ok' | 'danger';

interface ToastItem {
  id: number;
  tone: Tone;
  title: string;
  detail?: string;
  action?: { label: string; run: () => void };
  ms: number;
}

interface ToastStore {
  items: ToastItem[];
  push: (t: Omit<ToastItem, 'id' | 'ms'> & { ms?: number }) => void;
  drop: (id: number) => void;
}

let seq = 0;

export const useToasts = create<ToastStore>()((set) => ({
  items: [],
  push: (t) => set((s) => ({ items: [...s.items.slice(-2), { ms: t.action ? 6000 : 3600, ...t, id: ++seq }] })),
  drop: (id) => set((s) => ({ items: s.items.filter((i) => i.id !== id) })),
}));

export const toast = {
  info: (title: string, detail?: string, action?: ToastItem['action']) => useToasts.getState().push({ tone: 'info', title, detail, action }),
  ok: (title: string, detail?: string, action?: ToastItem['action']) => useToasts.getState().push({ tone: 'ok', title, detail, action }),
  error: (title: string, detail?: string) => useToasts.getState().push({ tone: 'danger', title, detail, ms: 7000 }),
};

const ICON: Record<Tone, IconName> = { info: 'info', ok: 'check', danger: 'alert' };

function ToastView({ item }: { item: ToastItem }) {
  const el = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLSpanElement>(null);
  const drop = useToasts((s) => s.drop);
  const timer = useRef<number | undefined>(undefined);
  const left = useRef(item.ms);
  const started = useRef(0);

  const leave = () => {
    if (!el.current) return drop(item.id);
    animate(el.current, { opacity: 0, y: 8, duration: 0.16, ease: 'exit', onComplete: () => drop(item.id) });
  };

  const start = () => {
    started.current = performance.now();
    timer.current = window.setTimeout(leave, left.current);
    if (bar.current) animate(bar.current, { scaleX: 0, duration: left.current / 1000, ease: 'none' });
  };

  const pause = () => {
    window.clearTimeout(timer.current);
    left.current = Math.max(400, left.current - (performance.now() - started.current));
    if (bar.current) animate(bar.current, { scaleX: left.current / item.ms, duration: 0 });
  };

  useLayoutEffect(() => {
    if (el.current) enter(el.current, { opacity: 0, y: 14 });
  }, []);

  useEffect(() => {
    start();
    return () => window.clearTimeout(timer.current);
  }, []);

  return (
    <div
      ref={el}
      className={`toast toast-${item.tone}`}
      role={item.tone === 'danger' ? 'alert' : 'status'}
      onPointerEnter={pause}
      onPointerLeave={start}
    >
      <span className="toast-icon">
        <Icon name={ICON[item.tone]} />
      </span>
      <div className="toast-body">
        <p className="toast-title">{item.title}</p>
        {item.detail && <p className="toast-detail selectable">{item.detail}</p>}
      </div>
      {item.action && (
        <button
          type="button"
          className="btn btn-quiet btn-sm"
          onClick={() => {
            item.action?.run();
            leave();
          }}
        >
          <Icon name="undo" />
          <span className="btn-label">{item.action.label}</span>
        </button>
      )}
      <button type="button" className="icon-btn icon-btn-sm" aria-label="Dismiss" onClick={leave}>
        <Icon name="x" />
      </button>
      <span ref={bar} className="toast-clock" aria-hidden="true" />
    </div>
  );
}

export function Toasts() {
  const items = useToasts((s) => s.items);
  return (
    <div className="toasts" aria-live="polite">
      {items.map((t) => (
        <ToastView key={t.id} item={t} />
      ))}
    </div>
  );
}
