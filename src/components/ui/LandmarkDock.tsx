import { useEffect, useRef } from 'react';
import { CATEGORIES, CATEGORY_ORDER } from '../../data/categories';
import { LANDMARKS } from '../../data/landmarks';
import { useCityStore, type CategoryFilter } from '../../store/useCityStore';

const count = (filter: CategoryFilter) =>
  filter === 'all' ? LANDMARKS.length : LANDMARKS.filter((l) => l.category === filter).length;

/** Bottom dock: category filter chips above a quick-jump row of the matching landmarks. */
export function LandmarkDock() {
  const isExploring = useCityStore((s) => s.isExploring);
  const isDrawerOpen = useCityStore((s) => s.isDrawerOpen);
  const selectedId = useCityStore((s) => s.selectedLandmarkId);
  const hoveredId = useCityStore((s) => s.hoveredLandmarkId);
  const filter = useCityStore((s) => s.categoryFilter);
  const setFilter = useCityStore((s) => s.setCategoryFilter);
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

  const filters: CategoryFilter[] = ['all', ...CATEGORY_ORDER];

  return (
    <nav
      aria-label="Landmarks"
      inert={!isExploring}
      className={`pointer-events-none absolute inset-x-0 bottom-6 z-[6] flex justify-center px-3 transition-all duration-700 ease-[var(--ease-out-soft)] sm:bottom-7 sm:px-4 ${
        isDrawerOpen ? 'max-md:translate-y-6 max-md:opacity-0 md:pr-[464px]' : ''
      } ${isExploring ? 'opacity-100' : 'translate-y-5 opacity-0'}`}
    >
      <div className={`glass max-w-full rounded-[18px] p-[5px] ${isExploring ? 'pointer-events-auto' : ''}`}>
        <div className="no-scrollbar flex gap-0.5 overflow-x-auto" role="tablist" aria-label="Filter by category">
          {filters.map((f) => {
            const on = f === filter;
            const color = f === 'all' ? 'var(--color-ink)' : CATEGORIES[f].color;
            return (
              <button
                key={f}
                type="button"
                role="tab"
                aria-selected={on}
                onClick={() => setFilter(f)}
                className={`flex h-[34px] flex-none items-center gap-2 rounded-[12px] px-3.5 text-[13px] font-semibold whitespace-nowrap transition-all duration-200 ${
                  on
                    ? 'bg-ink/[0.08] text-ink shadow-[inset_0_0_0_1px_rgba(30,26,21,0.12)]'
                    : 'text-ink/65 hover:text-ink'
                }`}
              >
                <i className="h-2 w-2 rounded-full" style={{ background: color }} />
                {f === 'all' ? 'All' : CATEGORIES[f].label}
                <span className="text-[11.5px] text-ink/50 tabular-nums">{count(f)}</span>
              </button>
            );
          })}
        </div>
        <div className="mx-1.5 my-1 h-px bg-ink/[0.06]" />
        <div ref={rowRef} className="no-scrollbar flex snap-x gap-0.5 overflow-x-auto">
          {visible.map((l) => {
            const index = LANDMARKS.indexOf(l);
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
                className={`flex h-[38px] flex-none snap-start items-center gap-2 rounded-[12px] px-3 text-[13.5px] font-semibold whitespace-nowrap transition-colors duration-200 ${
                  active ? 'bg-ink text-paper' : hovered ? 'bg-ink/[0.06] text-ink' : 'text-ink/85 hover:bg-ink/[0.06] hover:text-ink'
                }`}
              >
                <span className={`font-mono text-[10.5px] tabular-nums ${active ? 'text-paper/55' : 'text-ink/45'}`}>
                  {String(index + 1).padStart(2, '0')}
                </span>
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
