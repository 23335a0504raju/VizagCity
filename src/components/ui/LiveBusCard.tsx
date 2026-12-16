import { useCallback, useEffect, useState } from 'react';
import { loadBuses, type BusSchedule } from '../../services/buses';
import { ageSeconds, ageText, liveRoute, liveRouteName } from '../../services/liveBuses';
import { loadTimetable, type Timetable } from '../../services/timetable';
import { liveCardAnchor } from '../../store/labelAnchor';
import { useCityStore } from '../../store/useCityStore';

/** Card over a live bus, under the mouse or tapped (geo/liveBusLayer.ts places it). */
export function LiveBusCard() {
  const id = useCityStore((s) => s.liveCard);
  const bus = useCityStore((s) => s.liveBuses.find((b) => b.id === s.liveCard));
  const [data, setData] = useState<{ schedule: BusSchedule; timetable: Timetable }>();
  useEffect(() => {
    if (!id || data) return;
    void Promise.all([loadBuses(), loadTimetable()]).then(
      ([schedule, timetable]) => setData({ schedule, timetable }),
      () => undefined,
    );
  }, [id, data]);

  const ref = useCallback((el: HTMLDivElement | null) => {
    liveCardAnchor.el = el;
  }, []);

  const route = bus && data ? liveRoute(bus, data.schedule, data.timetable) : undefined;

  return (
    <div ref={ref} className="pointer-events-none invisible absolute top-0 left-0 z-[9] opacity-0 will-change-transform">
      {bus && (
        <div className="glass-dark pointer-events-auto w-max max-w-[260px] -translate-x-1/2 -translate-y-full rounded-[14px] px-3.5 py-2.5 text-[12.5px] text-ink/70" role="status">
          <div className="flex items-center gap-2">
            <span className="rounded-md bg-[#15803d] px-1.5 py-0.5 text-[10.5px] font-bold tracking-[0.05em] text-white uppercase">Live GPS</span>
            <b className="font-mono text-[13px] text-ink">{bus.code}</b>
          </div>
          <b className="mt-1 block text-[13.5px] leading-snug font-semibold text-ink">{liveRouteName(bus) || 'Route not named'}</b>
          <span className="block">Position from {ageText(ageSeconds(bus))}</span>
          {route !== undefined && (
            <button type="button" onClick={() => useCityStore.getState().selectBusRoute(route)} className="mt-1 block font-semibold text-teal hover:underline">
              Route timetable →
            </button>
          )}
          <span className="mt-1 block text-[11px] text-ink/55">Unofficial feed (reclaim.city)</span>
        </div>
      )}
    </div>
  );
}
