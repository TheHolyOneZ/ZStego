import { gsap } from 'gsap';
import { CustomEase } from 'gsap/CustomEase';

gsap.registerPlugin(CustomEase);

CustomEase.create('settle', '0.22, 1, 0.36, 1');
CustomEase.create('exit', '0.55, 0, 1, 0.45');
CustomEase.create('lock', 'M0,0 C0.3,0 0.38,1.12 0.6,1.04 0.78,0.98 0.86,1 1,1');

export const DUR = {
  tap: 0.09,
  micro: 0.16,
  ui: 0.24,
  view: 0.42,
} as const;

gsap.defaults({ ease: 'settle', duration: DUR.ui });

const query = typeof window !== 'undefined' ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;

export function motionReduced(): boolean {
  return document.documentElement.dataset.motion === 'reduced' || !!query?.matches;
}

export function animate(target: gsap.TweenTarget, vars: gsap.TweenVars): gsap.core.Tween {
  if (motionReduced()) {
    return gsap.set(target, { ...vars, duration: 0, delay: 0 }) as gsap.core.Tween;
  }
  return gsap.to(target, vars);
}

export function enter(target: gsap.TweenTarget, from: gsap.TweenVars, to: gsap.TweenVars = {}): gsap.core.Tween | null {
  if (motionReduced()) {
    gsap.set(target, { opacity: 1, x: 0, y: 0, scale: 1, ...to });
    return null;
  }
  return gsap.fromTo(target, from, { opacity: 1, x: 0, y: 0, scale: 1, duration: DUR.ui, ease: 'settle', ...to });
}

export { gsap };
