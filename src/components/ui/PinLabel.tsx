import { useCallback } from 'react';
import { CATEGORIES, categoryText } from '../../data/categories';
import { getLandmark } from '../../data/landmarks';
import { labelAnchor } from '../../store/labelAnchor';
import { useCityStore } from '../../store/useCityStore';

/** Tooltip that follows the hovered pin (positioned each frame by LandmarkPins). */
export function PinLabel() {
  const hoveredId = useCityStore((s) => s.hoveredLandmarkId);
  const landmark = getLandmark(hoveredId);

  const ref = useCallback((el: HTMLDivElement | null) => {
    labelAnchor.el = el;
  }, []);

  return (
    <div ref={ref} aria-hidden className="pointer-events-none absolute top-0 left-0 z-[7] opacity-0 transition-opacity duration-200 will-change-transform">
      {landmark && (
        <div className="glass-dark -translate-x-1/2 -translate-y-full rounded-[14px] px-3.5 py-2.5 text-[12.5px] whitespace-nowrap text-ink/70">
          <small className="block text-[11px] font-semibold" style={{ color: categoryText(CATEGORIES[landmark.category].color) }}>
            {CATEGORIES[landmark.category].one}
          </small>
          <b className="block text-[14.5px] font-semibold tracking-[-0.01em] text-ink">{landmark.name}</b>
          Click to explore
        </div>
      )}
    </div>
  );
}
