import { useEffect, useState } from 'react';
import { useCityStore } from '../../store/useCityStore';
import { scrollToSection } from '../../utils/scroll';
import { ArrowIcon } from './icons';

/** Orbit/zoom/click hint shown once explore mode starts; fades after first interaction. */
export function ExploreHint() {
  const isExploring = useCityStore((s) => s.isExploring);
  const isDrawerOpen = useCityStore((s) => s.isDrawerOpen);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    if (!isExploring || dismissed) return;
    const dismiss = () => setDismissed(true);
    const timer = window.setTimeout(dismiss, 9000);
    const canvas = document.querySelector('#world canvas');
    canvas?.addEventListener('pointerdown', dismiss, { once: true });
    return () => {
      window.clearTimeout(timer);
      canvas?.removeEventListener('pointerdown', dismiss);
    };
  }, [isExploring, dismissed]);

  const visible = isExploring && !dismissed && !isDrawerOpen;
  return (
    <div
      aria-hidden={!visible}
      className={`glass absolute top-[94px] left-7 z-[6] hidden h-9 items-center gap-4 rounded-full px-4 text-[12.5px] text-ink/75 transition-all duration-500 md:flex ${
        visible ? 'opacity-100' : 'pointer-events-none -translate-y-2 opacity-0'
      }`}
    >
      <span>
        <b className="font-semibold text-ink">Drag</b> to orbit
      </span>
      <span>
        <b className="font-semibold text-ink">Scroll</b> to zoom
      </span>
      <span>
        <b className="font-semibold text-ink">Click</b> a landmark
      </span>
    </div>
  );
}

export function ScrollCue() {
  const isExploring = useCityStore((s) => s.isExploring);
  const isDrawerOpen = useCityStore((s) => s.isDrawerOpen);
  const visible = isExploring && !isDrawerOpen;
  return (
    <button
      type="button"
      onClick={() => scrollToSection('about')}
      tabIndex={visible ? 0 : -1}
      className={`glass absolute bottom-6 left-7 z-[6] hidden h-12 items-center gap-2.5 rounded-2xl px-[18px] text-[13px] font-semibold text-ink/75 transition-all duration-500 hover:text-ink 2xl:flex ${
        visible ? 'opacity-100' : 'pointer-events-none opacity-0'
      }`}
    >
      About Vizag <ArrowIcon direction="down" className="h-4 w-4" />
    </button>
  );
}
