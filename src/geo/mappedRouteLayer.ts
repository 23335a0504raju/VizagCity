import type { CesiumWidget } from 'cesium';
import { loadMappedBuses } from '../services/osmBuses';
import type { LonLat } from '../types';
import { MAPPED_ROUTE_COLOR } from './busColors';
import { BusRouteLine } from './busRouteLine';

/**
 * A route or stop known only from OpenStreetMap (services/osmBuses.ts), drawn like a timetabled route but in slate,
 * with its numbered stops. A stop on its own gets a single marker. Nothing moves on it: there is no timetable.
 */
export class MappedRouteLayer {
  private line: BusRouteLine | undefined;
  private drawn = '';
  private token = 0;

  constructor(
    private readonly widget: CesiumWidget,
    private readonly heightAt: (lon: number, lat: number) => number,
  ) {}

  /** Draws the route (with `stop` among its stops), or the stop alone; returns the points to frame, if new. */
  async show(route: number | null, stop: number | null): Promise<LonLat[] | undefined> {
    const key = `${route}|${stop}`;
    if (key === this.drawn) return undefined;
    const token = ++this.token;
    if (route === null && stop === null) {
      this.clear();
      return undefined;
    }
    const mapped = await loadMappedBuses();
    if (token !== this.token || this.widget.isDestroyed()) return undefined;
    const routeChanged = !this.drawn.startsWith(`${route}|`);
    this.clear();
    this.drawn = key;
    if (route !== null) {
      const r = mapped.routes[route];
      this.line = new BusRouteLine(
        this.widget,
        {
          color: MAPPED_ROUTE_COLOR,
          paths: r.paths,
          stops: r.stops.map((s, i) => ({ ...mapped.stops[s], number: i + 1 })),
        },
        this.heightAt,
      );
      return routeChanged ? r.paths.flatMap((p) => Array.from(p.lon, (lon, i) => ({ lon, lat: p.lat[i] }))) : undefined;
    }
    const s = mapped.stops[stop!];
    this.line = new BusRouteLine(this.widget, { color: MAPPED_ROUTE_COLOR, paths: [], stops: [{ ...s, number: 0 }] }, this.heightAt);
    return undefined;
  }

  private clear() {
    this.drawn = '';
    this.line?.destroy();
    this.line = undefined;
  }

  destroy() {
    this.token++;
    this.clear();
  }
}
