import { useEffect, useState } from 'react';
import { useCityStore } from '../../store/useCityStore';
import { ageSeconds } from '../../services/liveBuses';

/** Fixed facts about the dataset (see PORTFOLIO.md); the live figures below come from the bus feed. */
const CITY = [
  ['Buildings', '242,709'],
  ['Road network', '≈ 6,480 km'],
  ['Scheduled routes', '221'],
  ['Named places', '2,262'],
] as const;

/**
 * The Control Room panel (shown while the mode is on) and the captions for the cinematic tour and street level.
 * Every number here is real: counts from the bundled data, and what the live bus feed reports right now.
 */
export function ControlRoom() {
  const control = useCityStore((s) => s.control);
  const tour = useCityStore((s) => s.tour);
  const tourStop = useCityStore((s) => s.tourStop);
  const street = useCityStore((s) => s.street);
  const live = useCityStore((s) => s.liveBuses);
  const liveError = useCityStore((s) => s.liveError);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!control) return;
    const t = window.setInterval(() => setNow(Date.now()), 5000);
    return () => window.clearInterval(t);
  }, [control]);

  const moving = live.filter((b) => (b.speed ?? 0) > 0.8);
  const avgKmh = moving.length ? (moving.reduce((a, b) => a + (b.speed ?? 0), 0) / moving.length) * 3.6 : 0;
  const median = live.length ? [...live].map((b) => ageSeconds(b, now)).sort((a, b) => a - b)[live.length >> 1] : 0;
  const stat = 'flex items-baseline justify-between gap-6 border-b border-cyan-300/10 py-1.5 last:border-0';

  return (
    <>
      {control && (
        <aside className="pointer-events-auto absolute top-[84px] left-4 lg:left-[372px] z-[6] w-[270px] rounded-2xl border border-cyan-300/25 bg-[#04162b]/80 p-4 text-cyan-50 shadow-[0_0_40px_rgba(30,160,255,0.25)] backdrop-blur-md max-md:top-[72px] max-md:left-2.5 max-md:w-[210px] max-md:p-3">
          <p className="text-[11px] font-semibold tracking-[0.18em] text-cyan-300 uppercase">Vizag City Control Room</p>
          <p className="mt-2 text-[11px] tracking-wider text-cyan-200/60 uppercase">Buses now (live GPS)</p>
          <div className="mt-1 font-mono text-4xl font-light text-white tabular-nums">{liveError && !live.length ? '—' : live.length}</div>
          <div className="mt-1 text-xs text-cyan-100/70">
            {live.length ? `${moving.length} moving · avg ${avgKmh.toFixed(0)} km/h · median report ${Math.round(median / 60)} min old` : liveError ? 'Live feed unavailable' : 'Waiting for the feed…'}
          </div>
          <div className="mt-3 text-[11px] tracking-wider text-cyan-200/60 uppercase">City data</div>
          <dl className="mt-1 text-[13px]">
            {CITY.map(([k, v]) => (
              <div key={k} className={stat}>
                <dt className="text-cyan-100/70">{k}</dt>
                <dd className="font-mono text-white tabular-nums">{v}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-3 text-[10.5px] leading-snug text-cyan-100/50">
            Bus feed is unofficial and minutes old; bus movement between reports is an estimate. Building glow is decoration, not data.
          </p>
        </aside>
      )}
      {tour && (
        <div className="pointer-events-none absolute inset-x-0 bottom-[110px] z-[6] grid place-items-center px-4 text-center md:bottom-14">
          <div className="rounded-2xl bg-black/55 px-6 py-3 text-white backdrop-blur-sm">
            <p className="text-[11px] tracking-[0.2em] text-white/60 uppercase">
              Cinematic tour{tourStop ? ` · ${tourStop.index + 1} of ${tourStop.total}` : ''} · click the map to stop
            </p>
            {tourStop && <p className="mt-1 text-xl font-semibold">{tourStop.name}</p>}
            {tourStop && <p className="mt-0.5 max-w-[520px] text-sm text-white/75">{tourStop.tagline}</p>}
          </div>
        </div>
      )}
      {street && (
        <div className="pointer-events-none absolute inset-x-0 bottom-[110px] z-[6] grid place-items-center px-4 md:bottom-8">
          <p className="rounded-full bg-black/55 px-4 py-2 text-[13px] text-white backdrop-blur-sm">
            Street level · W A S D or arrows to walk · Shift to run · drag to look · Esc to leave · you can walk through buildings
          </p>
        </div>
      )}
    </>
  );
}
