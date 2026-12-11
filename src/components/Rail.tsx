import { useEffect, useLayoutEffect, useRef } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { animate, gsap } from '../motion/gsap';
import { Icon, type IconName } from '../ui/Icon';
import { Tooltip } from '../ui/Tooltip';

export const PAGES: { to: string; label: string; icon: IconName; key: string }[] = [
  { to: '/encode', label: 'Encode', icon: 'lock', key: '1' },
  { to: '/decode', label: 'Decode', icon: 'unlock', key: '2' },
  { to: '/analyze', label: 'Analyze', icon: 'loupe', key: '3' },
  { to: '/bench', label: 'Test bench', icon: 'flask', key: '4' },
  { to: '/settings', label: 'Settings', icon: 'sliders', key: '5' },
];

export function Rail() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const nav = useRef<HTMLElement>(null);
  const pip = useRef<HTMLSpanElement>(null);
  const placed = useRef(false);

  useLayoutEffect(() => {
    const active = nav.current?.querySelector<HTMLElement>('.rail-item.is-active');
    if (!active || !pip.current) return;
    const y = active.offsetTop + active.offsetHeight / 2 - 10;
    if (!placed.current) {
      gsap.set(pip.current, { y, opacity: 1 });
      placed.current = true;
    } else {
      animate(pip.current, { y, opacity: 1, duration: 0.32, ease: 'lock', overwrite: true });
    }
  }, [pathname]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return;
      const page = PAGES.find((p) => p.key === e.key);
      if (page) {
        e.preventDefault();
        navigate(page.to);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [navigate]);

  const item = (p: (typeof PAGES)[number]) => (
    <Tooltip key={p.to} label={p.label} kbd={`Ctrl ${p.key}`} side="right">
      <NavLink to={p.to} aria-label={p.label} className={({ isActive }) => `rail-item ${isActive ? 'is-active' : ''}`}>
        <Icon name={p.icon} size={18} />
      </NavLink>
    </Tooltip>
  );

  return (
    <nav ref={nav} className="rail" aria-label="Pages">
      <span ref={pip} className="rail-pip" aria-hidden="true" />
      <div className="rail-group">{PAGES.slice(0, 4).map(item)}</div>
      <div className="rail-group">{PAGES.slice(4).map(item)}</div>
    </nav>
  );
}
