/**
 * Live bus positions (GPS), from /api/live (api/live.js). No Cesium, so the panel and the 3D layer can both use
 * it. A position is the last one the bus reported, often a minute or more old: nothing is predicted from it.
 */
import { metresBetween, type BusSchedule } from './buses';
import type { Timetable } from './timetable';

export interface LiveBus {
  /** The feed's trip id. */
  id: string;
  /** APSRTC route code and service number ("F017/9"), as the timetable writes them. */
  code: string;
  service: string;
  routeId: string;
  lon: number;
  lat: number;
  /** When the bus reported this position (Unix seconds). */
  seen: number;
}

/** Positions older than this are not shown (s). */
export const STALE_S = 300;
/** How often the page asks for new positions (ms). */
export const POLL_MS = 20_000;
/** A timetable bus of the same route code this close to a live one is taken to be the same bus (m). */
const SAME_BUS_M = 5000;

export const ageSeconds = (b: LiveBus, now = Date.now()) => Math.max(0, now / 1000 - b.seen);

export const ageText = (seconds: number) => (seconds < 90 ? `${Math.round(seconds / 10) * 10 || 10} s ago` : `${Math.round(seconds / 60)} min ago`);

/** "f017-gulivindada-r-k-beach" -> "Gulivindada R K Beach": the feed names a route's two ends only in its id. */
export const liveRouteName = (b: LiveBus) =>
  b.routeId
    .split('-')
    .slice(1)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');

export async function fetchLive(signal?: AbortSignal): Promise<LiveBus[]> {
  const res = await fetch(`${import.meta.env.BASE_URL}api/live`, { signal });
  if (!res.ok) throw new Error(`live buses: HTTP ${res.status}`);
  return ((await res.json()) as { buses: LiveBus[] }).buses;
}

/** The city route of the timetable a live bus belongs to: by its service number if possible, else its code. */
export function liveRoute(b: LiveBus, schedule: BusSchedule, timetable?: Timetable): number | undefined {
  const codes = schedule.routes.map((r, i) => (r.code === b.code ? i : -1)).filter((i) => i >= 0);
  return codes.find((i) => timetable?.directions(i).some((d) => d.trips.some((t) => t.service === b.service))) ?? codes[0];
}

/**
 * The timetable trips (legs on the map) that live buses stand in for, so one bus isn't drawn twice: the same
 * service number, else the nearest running bus of the same route code. A guess where the two copies of the
 * timetable differ.
 */
export function replacedTrips(live: LiveBus[], running: number[], minute: number, schedule: BusSchedule, timetable?: Timetable): Set<number> {
  const out = new Set<number>();
  for (const bus of live) {
    let best: number | undefined;
    let bestM = SAME_BUS_M;
    for (const i of running) {
      if (out.has(i)) continue;
      const trip = schedule.trips[i];
      const route = schedule.patterns[trip.pattern].route;
      if (schedule.routes[route].code !== bus.code) continue;
      if (timetable?.directions(route).some((d) => d.trips.some((t) => t.id === trip.timetable && t.service === bus.service))) {
        best = i;
        break;
      }
      const at = schedule.position(i, minute);
      const m = at ? metresBetween(at, bus) : Infinity;
      if (m < bestM) {
        best = i;
        bestM = m;
      }
    }
    if (best !== undefined) out.add(best);
  }
  return out;
}
