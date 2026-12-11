import { cloneElement, useEffect, useId, useLayoutEffect, useRef, useState, type ReactElement } from 'react';
import { createPortal } from 'react-dom';
import { Kbd } from './Button';

interface TooltipProps {
  label: string;
  kbd?: string;
  side?: 'top' | 'bottom' | 'left' | 'right';
  children: ReactElement<Record<string, unknown>>;
}

const GAP = 8;

export function Tooltip({ label, kbd, side = 'bottom', children }: TooltipProps) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const anchor = useRef<HTMLElement | null>(null);
  const tip = useRef<HTMLDivElement>(null);
  const timer = useRef<number | undefined>(undefined);
  const id = useId();

  const show = (delay: number) => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setOpen(true), delay);
  };
  const hide = () => {
    window.clearTimeout(timer.current);
    setOpen(false);
  };

  useEffect(() => () => window.clearTimeout(timer.current), []);

  useLayoutEffect(() => {
    if (!open || !anchor.current || !tip.current) {
      setPos(null);
      return;
    }
    const a = anchor.current.getBoundingClientRect();
    const t = tip.current.getBoundingClientRect();
    let x = a.left + a.width / 2 - t.width / 2;
    let y = a.bottom + GAP;
    if (side === 'top') y = a.top - t.height - GAP;
    if (side === 'right') {
      x = a.right + GAP;
      y = a.top + a.height / 2 - t.height / 2;
    }
    if (side === 'left') {
      x = a.left - t.width - GAP;
      y = a.top + a.height / 2 - t.height / 2;
    }
    x = Math.min(Math.max(6, x), window.innerWidth - t.width - 6);
    y = Math.min(Math.max(6, y), window.innerHeight - t.height - 6);
    setPos({ x, y });
  }, [open, side, label]);

  const child = cloneElement(children, {
    ref: (el: HTMLElement | null) => {
      anchor.current = el;
    },
    'aria-describedby': open ? id : undefined,
    onPointerEnter: (e: PointerEvent) => {
      (children.props.onPointerEnter as ((e: PointerEvent) => void) | undefined)?.(e);
      show(420);
    },
    onPointerLeave: (e: PointerEvent) => {
      (children.props.onPointerLeave as ((e: PointerEvent) => void) | undefined)?.(e);
      hide();
    },
    onFocus: (e: FocusEvent) => {
      (children.props.onFocus as ((e: FocusEvent) => void) | undefined)?.(e);
      if ((e.target as HTMLElement).matches(':focus-visible')) show(0);
    },
    onBlur: (e: FocusEvent) => {
      (children.props.onBlur as ((e: FocusEvent) => void) | undefined)?.(e);
      hide();
    },
    onPointerDown: (e: PointerEvent) => {
      (children.props.onPointerDown as ((e: PointerEvent) => void) | undefined)?.(e);
      hide();
    },
  });

  return (
    <>
      {child}
      {open &&
        createPortal(
          <div
            ref={tip}
            id={id}
            role="tooltip"
            className="tooltip"
            style={{ left: pos?.x ?? -9999, top: pos?.y ?? -9999, opacity: pos ? 1 : 0 }}
          >
            {label}
            {kbd && <Kbd>{kbd}</Kbd>}
          </div>,
          document.body,
        )}
    </>
  );
}
