import { getLandmark } from '../data/landmarks';
import { useCityStore, type RouteEnd } from '../store/useCityStore';
import type { LonLat } from '../types';
import { routing } from './registry';
import { ServiceError } from './types';

/** Resolves the start or end of a route to coordinates. */
export function endLocation(end: RouteEnd | null): LonLat | undefined {
  if (!end) return undefined;
  if (end.kind === 'place') return end.place.location;
  return getLandmark(end.id)?.location;
}

export function endLabel(end: RouteEnd | null): string {
  if (!end) return '';
  return end.kind === 'place' ? end.place.name : (getLandmark(end.id)?.shortName ?? end.id);
}

let inflight: AbortController | undefined;

/** Asks the configured RoutingProvider for the route in the store, then frames it. */
export async function runRoute(): Promise<void> {
  const store = useCityStore.getState();
  const { from, to, mode } = store.routing;
  const a = endLocation(from);
  const b = endLocation(to);
  if (!routing) {
    store.setRouteResult({ status: 'error', error: 'Routing is not configured. Add an openrouteservice key (see README).' });
    return;
  }
  if (!a || !b) return;
  inflight?.abort();
  const ctl = new AbortController();
  inflight = ctl;
  store.setRouteResult({ status: 'loading', route: undefined, error: undefined });
  try {
    const route = await routing.route({ from: a, to: b, mode }, ctl.signal);
    if (ctl.signal.aborted) return;
    useCityStore.getState().setRouteResult({ status: 'ready', route });
    useCityStore.getState().focusRoute();
  } catch (e) {
    if (ctl.signal.aborted) return;
    const message = e instanceof ServiceError ? e.message : 'The route could not be calculated.';
    useCityStore.getState().setRouteResult({ status: 'error', error: message });
  }
}

export function cancelRoute() {
  inflight?.abort();
  useCityStore.getState().clearRoute();
}
