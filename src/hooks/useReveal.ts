import { useEffect, type RefObject } from 'react';

/** Adds `.in` to every `.reveal` element inside `root` as it scrolls into view. */
export function useReveal(root: RefObject<HTMLElement | null>, deps: unknown[] = []): void {
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const targets = Array.from(el.querySelectorAll<HTMLElement>('.reveal:not(.in)'));
    const io = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return;
          entry.target.classList.add('in');
          io.unobserve(entry.target);
        });
      },
      { rootMargin: '0px 0px -12% 0px' },
    );
    targets.forEach((t, i) => {
      t.style.transitionDelay = `${(i % 4) * 60}ms`;
      io.observe(t);
    });
    return () => io.disconnect();
  }, deps);
}
