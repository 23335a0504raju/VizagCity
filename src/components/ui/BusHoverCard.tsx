import { useCallback, useEffect, useState } from 'react';
import { BUS_TYPE_COLORS } from '../../geo/busColors';
import { busClock, busNumber, formatClock, loadBuses, type BusSchedule } from '../../services/buses';
import { busCardAnchor } from '../../store/labelAnchor';
import { useCityStore } from '../../store/useCityStore';

/**
 * Card over the bus under the mouse (BusLayer finds it and moves the card with it): route number, service, where
 * it is going and its next stop. Times come from the map's copy of the timetable, so they are "about": the
 * route panel has the published times.
 */
export function BusHoverCard() {
  const trip = useCityStore((s) => s.hoveredBus);
  const offset = useCityStore((s) => s.busOffset);
  const [schedule, setSchedule] = useState<BusSchedule>();
  // The next stop changes as the bus moves: look again every few seconds while a card is up.
  const [, setTick] = useState(0);

  useEffect(() => {
    if (trip === null) return;
    void loadBuses().then(setSchedule, () => undefined);
    const id = window.setInterval(() => setTick((t) => t + 1), 4000);
    return () => window.clearInterval(id);
  }, [trip]);

  const ref = useCallback((el: HTMLDivElement | null) => {
    busCardAnchor.el = el;
  }, []);

  const info = trip !== null && schedule ? describe(schedule, trip, busClock(offset)) : undefined;

  return (
    <div ref={ref} aria-hidden className="pointer-events-none absolute top-0 left-0 z-[7] opacity-0 transition-opacity duration-150 will-change-transform">
      {info && (
        <div className="glass-dark w-max max-w-[300px] -translate-x-1/2 -translate-y-full rounded-[14px] px-3.5 py-2.5 text-[12.5px] text-ink/70">
          <div className="flex items-center gap-2">
            <span className="rounded-md px-1.5 py-0.5 font-mono text-[12.5px] font-bold text-white" style={{ background: BUS_TYPE_COLORS[info.type] }}>
              {info.number}
            </span>
            <small className="text-[11px] font-semibold" style={{ color: BUS_TYPE_COLORS[info.type] }}>
              {info.service}
            </small>
          </div>
          <b className="mt-1 block text-[14px] leading-snug font-semibold tracking-[-0.01em] text-ink">{info.name}</b>
          <span className="block">To {info.destination}</span>
          <span className="block">{info.next}</span>
          {info.code && <span className="block text-[11.5px] text-ink/65">APSRTC code {info.code}</span>}
          <span className="mt-1 block text-[11px] text-ink/65">Timetable position, not live GPS · click for the route</span>
        </div>
      )}
    </div>
  );
}

function describe(schedule: BusSchedule, trip: number, minute: number) {
  const t = schedule.trips[trip];
  const at = schedule.progress(trip, minute);
  if (!t || !at) return undefined;
  const pattern = schedule.patterns[t.pattern];
  const route = schedule.routes[pattern.route];
  let next = 'Next: the end of its trip';
  for (let i = at.next; i < pattern.points.length; i++) {
    const stop = pattern.points[i][1];
    if (stop < 0) continue;
    next = `Next stop: ${schedule.stops[stop].name}, about ${formatClock(t.start + t.offsets[i])}`;
    break;
  }
  if (next.startsWith('Next: the end') && pattern.leaves) next = 'Next: leaves the map';
  const number = busNumber(route);
  return {
    number,
    type: route.type,
    service: schedule.types[route.type],
    name: route.name,
    destination: pattern.destination,
    next,
    // The APSRTC code too, when the label shows the public number instead.
    code: route.code && route.code !== number ? route.code : undefined,
  };
}
