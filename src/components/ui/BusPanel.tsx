import { useEffect, useMemo, useState } from 'react';
import { BUS_TYPE_COLORS } from '../../geo/busColors';
import { busClock, formatClock, loadBuses, type BusSchedule } from '../../services/buses';
import { useCityStore } from '../../store/useCityStore';
import { CloseIcon } from './icons';

/**
 * Scheduled city buses: the time shown, a route list, and details of the selected route or bus. Everything
 * here comes from the timetable, which the panel says plainly: these are not live positions.
 */
export function BusPanel() {
  const on = useCityStore((s) => s.busesOn);
  const isExploring = useCityStore((s) => s.isExploring);
  const isDrawerOpen = useCityStore((s) => s.isDrawerOpen);
  const offset = useCityStore((s) => s.busOffset);
  const route = useCityStore((s) => s.busRoute);
  const trip = useCityStore((s) => s.busTrip);
  const { toggleBuses, setBusOffset, selectBusRoute, selectBusTrip } = useCityStore.getState();

  const [schedule, setSchedule] = useState<BusSchedule>();
  const [failed, setFailed] = useState(false);
  const [query, setQuery] = useState('');
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!on) return;
    setFailed(false);
    loadBuses().then(setSchedule, () => setFailed(true));
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 2000);
    return () => window.clearInterval(timer);
  }, [on]);

  const minute = busClock(offset, now);
  /** Buses on the road per route at the shown time. */
  const counts = useMemo(() => {
    const out = new Map<number, number>();
    if (schedule) {
      for (const i of schedule.running(minute)) {
        const r = schedule.patterns[schedule.trips[i].pattern].route;
        out.set(r, (out.get(r) ?? 0) + 1);
      }
    }
    return out;
  }, [schedule, minute]);
  const total = [...counts.values()].reduce((a, b) => a + b, 0);

  const list = useMemo(() => {
    if (!schedule) return [];
    const q = query.trim().toLowerCase();
    return schedule.routes
      .map((r, id) => ({ ...r, id }))
      .filter((r) => !q || r.name.toLowerCase().includes(q) || r.osmRef.toLowerCase() === q)
      .sort((a, b) => (counts.get(b.id) ?? 0) - (counts.get(a.id) ?? 0) || a.name.localeCompare(b.name));
  }, [schedule, query, counts]);

  if (!on || !isExploring) return null;

  const selected = route !== null ? schedule?.routes[route] : undefined;
  const bus = trip !== null && schedule ? schedule.trips[trip] : undefined;
  const pattern = bus && schedule!.patterns[bus.pattern];
  const next = bus ? schedule!.nextStop(trip!, minute) : undefined;
  const onRoad = bus ? schedule!.position(trip!, minute) !== undefined : false;

  return (
    <div
      role="region"
      aria-label="City buses (scheduled)"
      className={`glass absolute right-[64px] bottom-[150px] left-2.5 z-[8] flex max-h-[44%] flex-col rounded-[22px] p-3.5 md:top-[96px] md:right-auto md:bottom-auto md:left-6 md:max-h-[calc(100%-230px)] md:w-[316px] ${
        isDrawerOpen ? 'max-md:hidden' : ''
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-display text-[18px] font-medium">
          City buses <span className="ml-1 rounded-full bg-turmeric/20 px-2 py-0.5 align-middle font-sans text-[10.5px] font-bold tracking-[0.05em] uppercase">Scheduled</span>
        </h3>
        <button type="button" onClick={toggleBuses} aria-label="Hide buses" className="grid h-7 w-7 flex-none place-items-center rounded-full text-ink/60 hover:bg-ink/[0.06] hover:text-ink">
          <CloseIcon className="h-3.5 w-3.5" />
        </button>
      </div>
      <p className="mt-0.5 text-[11.5px] leading-snug text-ink/60">Positions are worked out from the timetable. This is not live GPS.</p>

      <div className="mt-2 flex items-baseline justify-between gap-2">
        <span className="font-mono text-[20px] font-semibold tabular-nums">
          {formatClock(minute)} <span className="text-[11px] font-normal text-ink/55">IST{offset === 0 ? ', now' : ''}</span>
        </span>
        <span className="text-[12px] text-ink/65 tabular-nums">{schedule ? `${total} on the road` : failed ? '' : 'Loading…'}</span>
      </div>
      <div className="flex items-center gap-2">
        <input
          type="range"
          min={0}
          max={1435}
          step={5}
          value={Math.min(1435, Math.floor(minute / 5) * 5)}
          onChange={(e) => {
            setNow(Date.now());
            setBusOffset(Number(e.target.value) - busClock(0));
          }}
          aria-label="Time of day for the buses"
          className="min-w-0 flex-1 accent-[#b4472b]"
        />
        <button type="button" onClick={() => setBusOffset(0)} disabled={offset === 0} className="rounded-full px-2.5 py-1 text-[11.5px] font-semibold text-laterite hover:bg-laterite/10 disabled:cursor-default disabled:opacity-40">
          Now
        </button>
      </div>

      {failed && <p className="mt-2 text-[12.5px] text-laterite">The bus timetable could not be loaded.</p>}

      {bus && pattern && (
        <div className="tile mt-2 rounded-2xl px-3 py-2 text-[12.5px] leading-snug" role="status">
          <div className="flex items-start justify-between gap-2">
            <b className="font-semibold">Bus to {pattern.destination}</b>
            <button type="button" onClick={() => selectBusTrip(null)} aria-label="Close bus details" className="-mt-0.5 -mr-1 grid h-6 w-6 flex-none place-items-center rounded-full text-ink/55 hover:bg-ink/[0.06]">
              <CloseIcon className="h-3 w-3" />
            </button>
          </div>
          {!onRoad ? (
            <p className="text-ink/65">Not on the map at this time.</p>
          ) : next ? (
            <p className="text-ink/65">
              Next stop: <b className="font-semibold text-ink">{next.stop.name}</b>, due about {formatClock(next.due)}
            </p>
          ) : (
            <p className="text-ink/65">Heading {pattern.leaves ? 'off the map' : 'to the end of its run'}.</p>
          )}
          {pattern.leaves && <p className="text-ink/55">Continues beyond the map.</p>}
        </div>
      )}

      {selected ? (
        <div className="mt-2 text-[12.5px] leading-snug">
          <p className="flex items-start gap-2 text-[13.5px] font-semibold">
            <Dot type={selected.type} />
            {selected.name}
          </p>
          <p className="mt-0.5 text-ink/65">
            {schedule!.types[selected.type]} · {counts.get(route!) ?? 0} on the road
          </p>
          {selected.osmRef && <p className="text-ink/65">Route {selected.osmRef}, matched by its path with OpenStreetMap.</p>}
          <button type="button" onClick={() => selectBusRoute(null)} className="mt-1.5 -ml-2 rounded-full px-2 py-1 text-[12px] font-semibold text-laterite hover:bg-laterite/10">
            ← All routes
          </button>
        </div>
      ) : (
        <>
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Find a route by place or number"
            aria-label="Find a bus route"
            className="mt-2 w-full rounded-xl border border-ink/15 bg-card px-3 py-1.5 text-[13px]"
          />
          <ul className="thin-scrollbar mt-1.5 min-h-[72px] flex-1 overflow-y-auto">
            {list.map((r) => (
              <li key={r.id}>
                <button type="button" onClick={() => selectBusRoute(r.id)} className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[12.5px] hover:bg-ink/[0.06]">
                  <Dot type={r.type} />
                  <span className="min-w-0 flex-1 truncate">
                    {r.osmRef && <b className="mr-1 font-semibold">{r.osmRef}</b>}
                    {r.name}
                  </span>
                  <span className="font-mono text-[11px] text-ink/50 tabular-nums">{counts.get(r.id) ?? 0}</span>
                </button>
              </li>
            ))}
            {schedule && !list.length && <li className="px-2 py-1.5 text-[12.5px] text-ink/55">No route matches.</li>}
          </ul>
        </>
      )}

      <div className="mt-2 flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-ink/60">
        {schedule?.types.map((t, i) => (
          <span key={t} className="flex items-center gap-1">
            <Dot type={i} /> {t}
          </span>
        ))}
      </div>
      <p className="mt-1.5 text-[10.5px] leading-snug text-ink/50">
        Unofficial. Timetable:{' '}
        <a className="text-teal hover:underline" href="https://github.com/reclaimchennai/apsrtc" target="_blank" rel="noopener noreferrer">
          reclaim.city
        </a>{' '}
        (ODbL), from APSRTC’s Live Track app. Some services don’t run every day.
      </p>
    </div>
  );
}

function Dot({ type }: { type: number }) {
  return <span className="mt-[3px] inline-block h-2.5 w-2.5 flex-none self-start rounded-full" style={{ background: BUS_TYPE_COLORS[type] }} />;
}
