import { useEffect, useRef } from 'react';
import { CATEGORIES } from '../../data/categories';
import { LANDMARKS } from '../../data/landmarks';
import { useCityStore } from '../../store/useCityStore';

/** Bottom dock: category filter chips above a quick-jump row of the matching landmarks. */
export function LandmarkDock() {
  const isExploring = useCityStore((s) => s.isExploring);
  const isDrawerOpen = useCityStore((s) => s.isDrawerOpen);
  const selectedId = useCityStore((s) => s.selectedLandmarkId);
  const hoveredId = useCityStore((s) => s.hoveredLandmarkId);
  const filter = useCityStore((s) => s.categoryFilter);
  const select = useCityStore((s) => s.selectLandmark);
  const setHovered = useCityStore((s) => s.setHoveredLandmark);
  const rowRef = useRef<HTMLDivElement>(null);

  const visible = LANDMARKS.filter((l) => filter === 'all' || l.category === filter);


  useEffect(() => {
    if (!selectedId || !rowRef.current) return;
    rowRef.current
      .querySelector<HTMLElement>(`[data-id="${selectedId}"]`)
      ?.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
  }, [selectedId]);

  return (
    <nav
      aria-label="Landmarks"
      inert={!isExploring}
      className={`pointer-events-none absolute inset-x-0 bottom-6 z-[6] flex justify-center px-3 transition-all duration-700 ease-[var(--ease-out-soft)] sm:bottom-7 sm:px-4 ${
        isDrawerOpen ? 'max-md:translate-y-6 max-md:opacity-0 md:pr-[464px]' : ''
      } ${isExploring ? 'opacity-100' : 'translate-y-5 opacity-0'}`}
    >
      <div className={`glass-nav max-w-full rounded-[16px] p-1 ${isExploring ? 'pointer-events-auto' : ''}`}>
        <div ref={rowRef} className="no-scrollbar flex snap-x gap-0.5 overflow-x-auto">
          {visible.map((l) => {
            const active = l.id === selectedId;
            const hovered = l.id === hoveredId && !active;
            return (
              <button
                key={l.id}
                type="button"
                data-id={l.id}
                onClick={() => select(l.id)}
                onMouseEnter={() => setHovered(l.id)}
                onMouseLeave={() => setHovered(null)}
                aria-current={active ? 'true' : undefined}
                className={`flex h-[34px] flex-none snap-start items-center gap-2 rounded-[12px] px-3 text-[13px] font-semibold whitespace-nowrap transition-colors duration-200 ${
                  active ? 'bg-white/90 text-ink shadow-[0_1px_3px_rgba(30,26,21,0.18)]' : hovered ? 'bg-white/60 text-ink' : 'text-ink/80 hover:bg-white/60 hover:text-ink'
                }`}
              >
                <i className="h-2 w-2 rounded-full" style={{ background: CATEGORIES[l.category].color }} />
                {l.shortName}
              </button>
            );
          })}
        </div>
      </div>
    </nav>
  );
}
