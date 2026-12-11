/**
 * Scheduled city buses (public/data/buses, built by scripts/data/build_buses.py from reclaim.city's APSRTC
 * feed, ODbL). Positions are worked out from the timetable: there is no GPS here. No Cesium, so the panel
 * and the 3D layer can both use it.
 */
const URL = `${import.meta.env.BASE_URL}data/buses/vizag-buses.json`;

interface BusDoc {
  types: string[];
  stops: [number, number, string][];
  routes: [string, number, string][];
  shapes: number[][];
  patterns: [number, number, string, number, [number, number][]][];
  trips: [number, number, number[]][];
}

export interface BusStop {
  lon: number;
  lat: number;
  name: string;
}
export interface BusRoute {
  name: string;
  /** Index into `types`: City Ordinary, Metro Express, Metro Luxury. */
  type: number;
  /** Public route number, only where an OpenStreetMap route runs along the same path. */
  osmRef: string;
}
interface Shape {
  lon: Float64Array;
  lat: Float64Array;
  /** Metres from the start to each point. */
  along: Float64Array;
}
/** The stretch of a trip inside the map: its path, destination and the points (stops, map edge) it passes. */
interface Pattern {
  route: number;
  shape: number;
  destination: string;
  /** The trip comes in from outside the map / carries on beyond it. */
  enters: boolean;
  leaves: boolean;
  points: [metres: number, stop: number][];
}
interface Trip {
  pattern: number;
  /** Minutes after midnight IST. */
  start: number;
  /** Minutes after `start` at each of the pattern's points. */
  offsets: number[];
}

export interface BusPosition {
  lon: number;
  lat: number;
  /** Radians clockwise from north. */
  heading: number;
  /** Index of the next point of the pattern. */
  next: number;
}

const M_LAT = 110_650;
const M_LON = 111_320 * Math.cos((17.73 * Math.PI) / 180);
/** India drives on the left: buses are drawn this far left of the road's centre line, so two directions don't overlap. */
const LANE_M = 2.5;

export class BusSchedule {
  readonly types: string[];
  readonly stops: BusStop[];
  readonly routes: BusRoute[];
  readonly shapes: Shape[];
  readonly patterns: Pattern[];
  readonly trips: Trip[];

  constructor(doc: BusDoc) {
    this.types = doc.types;
    this.stops = doc.stops.map(([x, y, name]) => ({ lon: x / 1e5, lat: y / 1e5, name }));
    this.routes = doc.routes.map(([name, type, osmRef]) => ({ name, type, osmRef }));
    this.shapes = doc.shapes.map((flat) => {
      const n = flat.length / 2;
      const s: Shape = { lon: new Float64Array(n), lat: new Float64Array(n), along: new Float64Array(n) };
      let x = 0;
      let y = 0;
      for (let i = 0; i < n; i++) {
        x += flat[2 * i];
        y += flat[2 * i + 1];
        s.lon[i] = x / 1e5;
        s.lat[i] = y / 1e5;
        if (i) s.along[i] = s.along[i - 1] + Math.hypot((s.lon[i] - s.lon[i - 1]) * M_LON, (s.lat[i] - s.lat[i - 1]) * M_LAT);
      }
      return s;
    });
    this.patterns = doc.patterns.map(([route, shape, destination, flags, points]) => ({
      route, shape, destination, enters: Boolean(flags & 1), leaves: Boolean(flags & 2), points,
    }));
    this.trips = doc.trips.map(([pattern, start, offsets]) => ({ pattern, start, offsets }));
  }

  /** Minutes since the trip's leg began, or undefined if it isn't on the road at `minute`. */
  private elapsed(trip: Trip, minute: number): number | undefined {
    const e = (((minute - trip.start) % 1440) + 1440) % 1440;
    return e <= trip.offsets[trip.offsets.length - 1] ? e : undefined;
  }

  /** Indices of the trips on the road at a time of day. */
  running(minute: number): number[] {
    const out: number[] = [];
    for (let i = 0; i < this.trips.length; i++) if (this.elapsed(this.trips[i], minute) !== undefined) out.push(i);
    return out;
  }

  position(index: number, minute: number): BusPosition | undefined {
    const trip = this.trips[index];
    const e = trip && this.elapsed(trip, minute);
    if (trip === undefined || e === undefined) return undefined;
    const { points, shape } = this.patterns[trip.pattern];
    let next = 1;
    while (next < points.length - 1 && trip.offsets[next] < e) next++;
    const t0 = trip.offsets[next - 1];
    const f = Math.min(1, Math.max(0, (e - t0) / Math.max(1e-6, trip.offsets[next] - t0)));
    const metres = points[next - 1][0] + (points[next][0] - points[next - 1][0]) * f;

    const s = this.shapes[shape];
    let lo = 0;
    let hi = s.along.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (s.along[mid] <= metres) lo = mid;
      else hi = mid;
    }
    const g = Math.min(1, Math.max(0, (metres - s.along[lo]) / Math.max(1e-6, s.along[hi] - s.along[lo])));
    const heading = Math.atan2((s.lon[hi] - s.lon[lo]) * M_LON, (s.lat[hi] - s.lat[lo]) * M_LAT);
    return {
      lon: s.lon[lo] + (s.lon[hi] - s.lon[lo]) * g - (Math.cos(heading) * LANE_M) / M_LON,
      lat: s.lat[lo] + (s.lat[hi] - s.lat[lo]) * g + (Math.sin(heading) * LANE_M) / M_LAT,
      heading,
      next,
    };
  }

  /** The next stop a running trip reaches, with the time it is due there. */
  nextStop(index: number, minute: number): { stop: BusStop; due: number } | undefined {
    const trip = this.trips[index];
    const at = this.position(index, minute);
    if (!trip || !at) return undefined;
    const { points } = this.patterns[trip.pattern];
    for (let i = at.next; i < points.length; i++) {
      if (points[i][1] >= 0) return { stop: this.stops[points[i][1]], due: trip.start + trip.offsets[i] };
    }
    return undefined;
  }

  /** The distinct paths and stops of a route, for drawing it. */
  routeGeometry(route: number): { paths: Shape[]; stops: BusStop[] } {
    const shapes = new Set<number>();
    const stops = new Set<number>();
    for (const p of this.patterns) {
      if (p.route !== route) continue;
      shapes.add(p.shape);
      for (const [, stop] of p.points) if (stop >= 0) stops.add(stop);
    }
    return { paths: [...shapes].map((i) => this.shapes[i]), stops: [...stops].map((i) => this.stops[i]) };
  }
}

let loading: Promise<BusSchedule> | undefined;

export function loadBuses(): Promise<BusSchedule> {
  loading ??= (async () => {
    const res = await fetch(URL);
    if (!res.ok) throw new Error(`buses: HTTP ${res.status}`);
    return new BusSchedule((await res.json()) as BusDoc);
  })();
  loading.catch(() => (loading = undefined));
  return loading;
}

/** The time of day in India (UTC+5:30, no daylight saving), in minutes, shifted by `offset`. */
export function busClock(offset: number, now = Date.now()): number {
  return (((now / 60_000 + 330 + offset) % 1440) + 1440) % 1440;
}

export function formatClock(minute: number): string {
  const m = ((Math.floor(minute) % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}
