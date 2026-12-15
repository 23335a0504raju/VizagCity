import { useEffect, useMemo, useState } from 'react';
import { BUS_TYPE_COLORS } from '../../geo/busColors';
import { busClock, formatClock, loadBuses, type BusSchedule } from '../../services/buses';
import { useCityStore } from '../../store/useCityStore';
import { CloseIcon } from './icons';
import { PlanTab } from './PlanTab';

/**
 * Scheduled city buses: the time shown and a searchable route list. Picking a route opens RouteSheet.tsx. Everything
 * here comes from the timetable, which the panel says plainly: these are not live positions.
 */
export function BusPanel() {
  const on = useCityStore((s) => s.busesOn);
  const isExploring = useCityStore((s) => s.isExploring);
  const isDrawerOpen = useCityStore((s) => s.isDrawerOpen);
  const offset = useCityStore((s) => s.busOffset);
  const speed = useCityStore((s) => s.busSpeed);
  const route = useCityStore((s) => s.busRoute);
  const stop = useCityStore((s) => s.busStop);
  const { toggleBuses, setBusOffset, setBusSpeed, busNow, selectBusRoute } = useCityStore.getState();

  const [schedule, setSchedule] = useState<BusSchedule>();
  const [failed, setFailed] = useState(false);
  const [query, setQuery] = useState('');
  const [tab, setTab] = useState<'routes' | 'plan'>('routes');
  // Whole minutes only: the panel shows no seconds, so it re-renders once a minute of bus time, not on a timer.
  const [minute, setMinute] = useState(() => Math.floor(busClock(useCityStore.getState().busOffset)));

  useEffect(() => {
    if (!on) return;
    setFailed(false);
    loadBuses().then(setSchedule, () => setFailed(true));
    const tick = () => setMinute(Math.floor(busClock(offset)));
    tick();
    const timer = window.setInterval(tick, speed === 1 ? 2000 : 250);
    return () => window.clearInterval(timer);
  }, [on, speed, offset]);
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
    // A search keeps its ranking; otherwise the busiest routes come first.
    const ids = query.trim()
      ? schedule.search(query)
      : schedule.routes.map((_, id) => id).sort((a, b) => (counts.get(b) ?? 0) - (counts.get(a) ?? 0) || schedule.routes[a].name.localeCompare(schedule.routes[b].name));
    return ids.map((id) => ({ ...schedule.routes[id], id }));
  }, [schedule, query, counts]);

  if (!on || !isExploring) return null;

  return (
    <div
      role="region"
      aria-label="City buses (scheduled)"
      className={`glass absolute right-[64px] bottom-[150px] left-2.5 z-[8] flex max-h-[44%] flex-col rounded-[22px] p-3.5 md:top-[96px] md:right-auto md:bottom-auto md:left-6 md:max-h-[calc(100%-230px)] md:w-[316px] ${
        isDrawerOpen ? 'max-md:hidden' : route !== null || stop !== null ? 'max-lg:hidden' : ''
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
          {formatClock(minute)} <span className="text-[11px] font-normal text-ink/55">IST{offset === 0 && speed === 1 ? ', now' : speed === 0 ? ', paused' : speed > 1 ? `, ${speed}×` : ''}</span>
        </span>
        <span className="text-[12px] text-ink/65 tabular-nums">{schedule ? `${total} on the road` : failed ? '' : 'Loading…'}</span>
      </div>
      <div className="mt-1 flex items-center gap-1" role="group" aria-label="Playback speed">
        {[
          [0, 'Pause'],
          [1, '1×'],
          [10, '10×'],
          [60, '60×'],
        ].map(([v, name]) => (
          <button
            key={v}
            type="button"
            onClick={() => setBusSpeed(Number(v))}
            aria-pressed={speed === v}
            title={v === 0 ? 'Stop the clock' : `Run time ${v} times as fast`}
            className={`rounded-full px-2.5 py-0.5 text-[11.5px] font-semibold tabular-nums ${speed === v ? 'bg-ink text-card' : 'bg-ink/[0.06] text-ink/70 hover:bg-ink/[0.12]'}`}
          >
            {name}
          </button>
        ))}
      </div>
      <div className="flex items-center gap-2">
        <input
          type="range"
          min={0}
          max={1435}
          step={5}
          value={Math.min(1435, Math.floor(minute / 5) * 5)}
          onChange={(e) => {
            setBusOffset(Number(e.target.value) - busClock(0));
          }}
          aria-label="Time of day for the buses"
          className="min-w-0 flex-1 accent-[#b4472b]"
        />
        <button type="button" onClick={busNow} disabled={offset === 0 && speed === 1} className="rounded-full px-2.5 py-1 text-[11.5px] font-semibold text-laterite hover:bg-laterite/10 disabled:cursor-default disabled:opacity-40">
          Now
        </button>
      </div>

      {failed && <p className="mt-2 text-[12.5px] text-laterite">The bus timetable could not be loaded.</p>}

      <div className="mt-2 flex gap-1.5" role="tablist" aria-label="Buses">
        {(['routes', 'plan'] as const).map((t) => (
          <button
            key={t}
            type="button"
            role="tab"
            aria-selected={tab === t}
            onClick={() => setTab(t)}
            className={`rounded-full px-3 py-1 text-[12px] font-semibold ${tab === t ? 'bg-ink text-card' : 'bg-ink/[0.06] text-ink/70 hover:bg-ink/[0.12]'}`}
          >
            {t === 'routes' ? 'Routes' : 'Plan a trip'}
          </button>
        ))}
      </div>
      {tab === 'plan' && schedule && <PlanTab schedule={schedule} minute={minute} />}
      {tab === 'routes' && (<>
      <input
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => e.key === 'Enter' && list[0] && selectBusRoute(list[0].id)}
        placeholder="Route number or stop name"
        aria-label="Find a bus route"
        className="mt-2 w-full rounded-xl border border-ink/15 bg-card px-3 py-1.5 text-[13px]"
      />
      <ul className="thin-scrollbar mt-1.5 min-h-[72px] flex-1 overflow-y-auto">
        {list.map((r) => (
          <li key={r.id}>
            <button
              type="button"
              onClick={() => selectBusRoute(r.id)}
              aria-current={r.id === route}
              className={`flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[12.5px] ${r.id === route ? 'bg-ink/[0.1]' : 'hover:bg-ink/[0.06]'}`}
            >
              <Dot type={r.type} />
              <b className="w-[38px] flex-none font-mono text-[11px] font-semibold">{r.osmRef || r.code}</b>
              <span className="min-w-0 flex-1 truncate">{r.name}</span>
              <span className="font-mono text-[11px] text-ink/50 tabular-nums" title="On the map now">{counts.get(r.id) ?? 0}</span>
            </button>
          </li>
        ))}
        {schedule && !list.length && <li className="px-2 py-1.5 text-[12.5px] text-ink/55">No route matches.</li>}
      </ul>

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
      </>)}
    </div>
  );
}

function Dot({ type }: { type: number }) {
  return <span className="mt-[3px] inline-block h-2.5 w-2.5 flex-none self-start rounded-full" style={{ background: BUS_TYPE_COLORS[type] }} />;
}
