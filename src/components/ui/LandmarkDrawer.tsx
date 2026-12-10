import { useEffect, useRef, type ReactNode } from 'react';
import { CATEGORIES } from '../../data/categories';
import { getLandmark, LANDMARKS } from '../../data/landmarks';
import { compassPoint, bearingDegrees, distanceMetres, formatDistance, formatLonLat } from '../../geo/distance';
import { useCityStore } from '../../store/useCityStore';
import type { Landmark } from '../../types';
import { Directions, useElevation } from './Directions';
import { ArrowIcon, CloseIcon, PinIcon } from './icons';

/** Story panel: licensed photo, verified location, history, culture, facts, nearby places and sources. */
export function LandmarkDrawer() {
  const selectedId = useCityStore((s) => s.selectedLandmarkId);
  const open = useCityStore((s) => s.isDrawerOpen);
  const closeDrawer = useCityStore((s) => s.closeDrawer);
  const select = useCityStore((s) => s.selectLandmark);
  const stepLandmark = useCityStore((s) => s.stepLandmark);

  // Keep the last landmark rendered while the panel animates closed.
  const lastLandmark = useRef<Landmark | undefined>(undefined);
  const current = getLandmark(selectedId);
  if (current) lastLandmark.current = current;
  const landmark = current ?? lastLandmark.current;

  const scrollRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    scrollRef.current?.scrollTo({ top: 0 });
  }, [selectedId]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!useCityStore.getState().isDrawerOpen) return;
      if ((e.target as HTMLElement | null)?.tagName === 'INPUT') return;
      if (e.key === 'Escape') closeDrawer();
      if (e.key === 'ArrowRight') stepLandmark(1);
      if (e.key === 'ArrowLeft') stepLandmark(-1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [closeDrawer, stepLandmark]);

  const category = landmark ? CATEGORIES[landmark.category] : undefined;
  const index = landmark ? LANDMARKS.indexOf(landmark) : -1;
  const photo = landmark?.image;
  const elevationM = useElevation(landmark?.location);

  return (
    <aside
      aria-label="Landmark details"
      aria-hidden={!open}
      inert={!open}
      className={`glass-dark absolute inset-x-2 bottom-2 z-20 flex h-[66svh] flex-col overflow-hidden rounded-[28px] transition-all duration-700 ease-[var(--ease-out-soft)] md:inset-x-auto md:top-[90px] md:right-5 md:bottom-5 md:h-auto md:w-[420px] md:rounded-[32px] ${
        open ? 'translate-x-0 translate-y-0 opacity-100' : 'pointer-events-none translate-y-20 opacity-0 md:translate-x-16 md:translate-y-0'
      }`}
    >
      {landmark && category && (
        <>
          <div className="relative mx-2 mt-2 h-[170px] flex-none overflow-hidden rounded-[24px] bg-paper-2 shadow-[inset_0_0_0_1px_rgba(30,26,21,0.09)] md:h-[236px]">
            {photo ? (
              <img
                key={photo.src}
                src={photo.src}
                alt={photo.caption}
                referrerPolicy="no-referrer"
                className="h-full w-full scale-105 animate-[photo-in_6s_ease-out_forwards] object-cover"
              />
            ) : (
              <div
                className="grid h-full w-full place-items-center px-8 text-center text-[13px] font-medium text-ink/55"
                style={{ background: `radial-gradient(80% 80% at 30% 20%, ${category.color}33, transparent), var(--color-paper-2)` }}
              >
                No freely licensed photograph of this place was found.
              </div>
            )}
            <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-transparent from-55% to-black/35" />
            <span className="glass-edge absolute top-3 left-3 inline-flex h-7 items-center gap-2 rounded-full bg-card/90 text-ink px-3 text-[11.5px] font-bold backdrop-blur-xl">
              <i className="h-[7px] w-[7px] rounded-full" style={{ background: category.color }} />
              {category.one}
            </span>
            {photo && (
              <a
                href={photo.page}
                target="_blank"
                rel="noopener noreferrer"
                className="absolute right-3 bottom-2.5 left-3.5 truncate text-[10.5px] font-medium text-white/90 [text-shadow:0_1px_3px_rgba(0,0,0,0.6)] hover:underline"
              >
                Photo: {photo.author} · {photo.license} · Wikimedia Commons
              </a>
            )}
            <button
              type="button"
              onClick={closeDrawer}
              aria-label="Close and return to the city"
              className="glass-edge absolute top-3 right-3 grid h-8 w-8 place-items-center rounded-full bg-card/90 text-ink backdrop-blur-xl transition-all duration-300 hover:scale-110 hover:bg-card"
            >
              <CloseIcon className="h-4 w-4" />
            </button>
          </div>

          <div ref={scrollRef} className="thin-scrollbar min-h-0 flex-1 overflow-y-auto px-6 pt-5 pb-6">
            <div key={landmark.id} className="stagger">
              <div className="font-mono text-xs font-medium text-ink/55 tabular-nums" style={{ animationDelay: '0ms' }}>
                {String(index + 1).padStart(2, '0')} / {String(LANDMARKS.length).padStart(2, '0')}
              </div>
              <h2 className="mt-1 mb-2 font-display text-[28px] leading-[1.1] font-medium tracking-[-0.02em] text-balance" style={{ animationDelay: '35ms' }}>
                {landmark.name}
              </h2>
              <div className="flex items-center gap-1.5 text-[13.5px] text-ink/70" style={{ animationDelay: '70ms' }}>
                <PinIcon className="h-3.5 w-3.5 flex-none text-teal" />
                {landmark.area}
              </div>
              <a
                href={landmark.locationSource.url}
                target="_blank"
                rel="noopener noreferrer"
                title={`Coordinates from ${landmark.locationSource.label}`}
                className="mt-1 inline-block font-mono text-[11.5px] text-ink/50 tabular-nums hover:text-teal hover:underline"
                style={{ animationDelay: '80ms' }}
              >
                {formatLonLat(landmark.location)}
              </a>
              {elevationM !== undefined && (
                <span className="ml-2 font-mono text-[11.5px] text-ink/50 tabular-nums" title="Copernicus GLO-30 surface model (includes buildings and trees)" style={{ animationDelay: '82ms' }}>
                  · ≈{Math.round(elevationM)} m above sea level
                </span>
              )}
              {landmark.locationNote && (
                <p className="mt-1 text-[12px] leading-snug text-ink/50" style={{ animationDelay: '85ms' }}>
                  {landmark.locationNote}
                </p>
              )}
              <p className="mt-4 mb-1 font-display text-[17px] leading-snug text-ink italic" style={{ animationDelay: '105ms' }}>
                {landmark.tagline}
              </p>

              <div className="mt-[18px] grid grid-cols-2 gap-2" style={{ animationDelay: '140ms' }}>
                {[
                  { label: 'Best time to visit', value: landmark.best },
                  { label: 'Experience', value: landmark.experience },
                  ...landmark.glance,
                ].map((m) => (
                  <div key={m.label} className="tile rounded-2xl px-3.5 py-3">
                    <small className="block text-[11.5px] font-semibold text-ink/55">{m.label}</small>
                    {m.value === null ? (
                      <b className="mt-0.5 block text-[13.5px] leading-snug font-medium text-ink/45 italic">Not verified</b>
                    ) : (
                      <b className="mt-0.5 block text-[13.5px] leading-snug font-semibold">{m.value}</b>
                    )}
                  </div>
                ))}
              </div>

              <Section title="Getting here" delay={160}>
                <Directions target={{ kind: 'landmark', id: landmark.id }} />
              </Section>
              <Section title="Historical background" delay={175}>
                <p className="text-[14.5px] leading-relaxed text-ink/75">{landmark.history}</p>
              </Section>
              <Section title="Cultural significance" delay={210}>
                <p className="text-[14.5px] leading-relaxed text-ink/75">{landmark.culture}</p>
              </Section>
              <Section title="Interesting facts" delay={245}>
                <ul className="tile overflow-hidden rounded-2xl">
                  {landmark.facts.map((f) => (
                    <li
                      key={f}
                      className="relative py-3 pr-3.5 pl-[38px] text-sm leading-normal text-ink/85 before:absolute before:top-[18px] before:left-[15px] before:h-2 before:w-2 before:rounded-full before:bg-laterite [&+&]:border-t [&+&]:border-ink/10"
                    >
                      {f}
                    </li>
                  ))}
                </ul>
              </Section>
              <Section title="Nearby attractions" delay={280}>
                {landmark.near.length === 0 && (
                  <p className="text-[13.5px] text-ink/55">No other featured landmark lies within 6 km.</p>
                )}
                <div className="flex flex-wrap gap-2">
                  {landmark.near.map((id) => {
                    const n = getLandmark(id);
                    if (!n) return null;
                    const d = distanceMetres(landmark.location, n.location);
                    const dir = compassPoint(bearingDegrees(landmark.location, n.location));
                    return (
                      <button
                        key={id}
                        type="button"
                        onClick={() => select(id)}
                        className="tile inline-flex h-[34px] items-center gap-2 rounded-full px-3.5 text-[13px] font-semibold transition-colors hover:bg-ink/[0.08]"
                      >
                        <i className="h-[7px] w-[7px] rounded-full" style={{ background: CATEGORIES[n.category].color }} />
                        {n.shortName}
                        <span className="font-mono text-[11px] font-medium text-ink/50 tabular-nums">
                          {formatDistance(d)} {dir}
                        </span>
                      </button>
                    );
                  })}
                </div>
                <p className="mt-2 text-[11.5px] text-ink/45">Straight-line distances between the mapped coordinates.</p>
              </Section>
              <Section title="Sources" delay={315}>
                <ul className="space-y-1.5 text-[12.5px] leading-snug">
                  {[landmark.locationSource, ...landmark.sources].map((source) => (
                    <li key={source.url}>
                      <a href={source.url} target="_blank" rel="noopener noreferrer" className="text-teal hover:underline">
                        {source.label}
                      </a>
                      <span className="text-ink/45"> · checked {source.accessed}</span>
                    </li>
                  ))}
                  {photo && (
                    <li>
                      <a href={photo.page} target="_blank" rel="noopener noreferrer" className="text-teal hover:underline">
                        Photo: “{photo.caption}”
                      </a>
                      <span className="text-ink/45">
                        {' '}
                        by {photo.author},{' '}
                        <a href={photo.licenseUrl} target="_blank" rel="noopener noreferrer" className="hover:underline">
                          {photo.license}
                        </a>
                      </span>
                    </li>
                  )}
                </ul>
              </Section>
            </div>
          </div>

          <div className="mx-2 mb-2 flex flex-none items-center justify-between gap-2 rounded-[20px] bg-ink/[0.05] p-2.5 shadow-[inset_0_0_0_1px_rgba(30,26,21,0.09)]">
            <button
              type="button"
              onClick={() => stepLandmark(-1)}
              className="flex h-[38px] items-center gap-1.5 rounded-[13px] bg-ink/[0.05] px-4 text-[13.5px] font-semibold transition-colors hover:bg-ink/[0.08]"
            >
              <ArrowIcon direction="left" className="h-4 w-4" /> Previous
            </button>
            <span className="font-mono text-xs text-ink/55 tabular-nums">
              {index + 1} of {LANDMARKS.length}
            </span>
            <button
              type="button"
              onClick={() => stepLandmark(1)}
              className="flex h-[38px] items-center gap-1.5 rounded-[13px] bg-ink/[0.05] px-4 text-[13.5px] font-semibold transition-colors hover:bg-ink/[0.08]"
            >
              Next <ArrowIcon className="h-4 w-4" />
            </button>
          </div>
        </>
      )}
    </aside>
  );
}

function Section({ title, delay, children }: { title: string; delay: number; children: ReactNode }) {
  return (
    <section style={{ animationDelay: `${delay}ms` }}>
      <h4 className="mt-6 mb-2 text-xs font-bold tracking-[0.04em] text-ink/55 uppercase">{title}</h4>
      {children}
    </section>
  );
}
