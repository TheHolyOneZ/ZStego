import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { Icon, type IconName } from './Icon';
import { Tooltip } from './Tooltip';

type Variant = 'primary' | 'secondary' | 'quiet' | 'ghost' | 'danger';
type Size = 'sm' | 'md' | 'lg';

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  icon?: IconName;
  kbd?: string;
  busy?: boolean;
  children?: ReactNode;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'secondary', size = 'md', icon, kbd, busy, children, className = '', disabled, type = 'button', ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      className={`btn btn-${variant} btn-${size} ${className}`}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      {...rest}
    >
      {busy ? <Icon name="spinner" className="spin" /> : icon ? <Icon name={icon} /> : null}
      {children != null && <span className="btn-label">{children}</span>}
      {kbd && <Kbd>{kbd}</Kbd>}
    </button>
  );
});

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="kbd">{children}</kbd>;
}

interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  icon: IconName;
  label: string;
  kbd?: string;
  size?: 'sm' | 'md';
  active?: boolean;
  side?: 'top' | 'bottom' | 'left' | 'right';
}

export function IconButton({ icon, label, kbd, size = 'md', active, side = 'bottom', className = '', type = 'button', ...rest }: IconButtonProps) {
  return (
    <Tooltip label={label} kbd={kbd} side={side}>
      <button
        type={type}
        aria-label={label}
        aria-pressed={active}
        className={`icon-btn icon-btn-${size} ${active ? 'is-active' : ''} ${className}`}
        {...rest}
      >
        <Icon name={icon} />
      </button>
    </Tooltip>
  );
}
