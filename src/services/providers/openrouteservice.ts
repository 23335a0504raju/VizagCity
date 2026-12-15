import type { LonLat } from '../../types';
import { cacheGet, cacheSet } from '../cache';
import { QuotaGuard } from '../quota';
import {
  ServiceError,
  type GeocodingProvider,
  type Place,
  type ProviderInfo,
  type Route,
  type RouteRequest,
  type RoutingProvider,
  type TravelMode,
} from '../types';

/**
 * OpenRouteService (HeiGIT), hosted API, Standard plan.
 *
 * Checked 2026-12-10:
 * - Free, API key from https://account.heigit.org, no credit card.
 * - Standard plan: directions 2,000/day and 40/minute. Geocoding quotas are
 *   shown on the key's dashboard (reports range from 1,000 to 3,000/day).
 * - The hosted API moved to api.heigit.org in April 2026:
 *   /openrouteservice/v2/directions/{profile} and /pelias/v1/search.
 * - Results are OpenStreetMap-based and may be shown on any map with the
 *   attribution below. Commercial use needs approval from HeiGIT.
 *
 * The key should stay on a server: in development the Vite dev server proxies
 * /api/ors with ORS_API_KEY; in production point VITE_ORS_BASE_URL at a proxy
 * such as deploy/ors-proxy.worker.js. VITE_ORS_API_KEY (key in the browser)
 * works but lets anyone copy the key and spend its quota.
 */

export const ORS_INFO: ProviderInfo = {
  id: 'openrouteservice',
  name: 'openrouteservice',
  attribution: '© openrouteservice.org by HeiGIT | Map data © OpenStreetMap contributors',
  termsUrl: 'https://account.heigit.org/info/tos',
};

const PROFILE: Record<TravelMode, string> = { walk: 'foot-walking', cycle: 'cycling-regular', drive: 'driving-car' };

/** Search is limited to greater Visakhapatnam. */
const AREA = { minLon: 83.0, minLat: 17.5, maxLon: 83.6, maxLat: 18.0 };

const clientDaily = Number(import.meta.env.VITE_ORS_CLIENT_DAILY_LIMIT) || 200;
const routeQuota = new QuotaGuard('ors-directions', 'Routing (openrouteservice)', clientDaily, 20);
const searchQuota = new QuotaGuard('ors-geocode', 'Place search (openrouteservice)', clientDaily, 20);
export const ORS_QUOTAS = [routeQuota, searchQuota];

interface Endpoint {
  base: string;
  key?: string;
  via: 'proxy' | 'dev-proxy' | 'browser-key';
}

function endpoint(): Endpoint | undefined {
  const proxy = (import.meta.env.VITE_ORS_BASE_URL ?? '').trim();
  if (proxy) return { base: proxy.replace(/\/$/, ''), via: 'proxy' };
  if (typeof __ORS_DEV_PROXY__ === 'string' && __ORS_DEV_PROXY__) return { base: __ORS_DEV_PROXY__, via: 'dev-proxy' };
  const key = (import.meta.env.VITE_ORS_API_KEY ?? '').trim();
  if (key) return { base: 'https://api.heigit.org', key, via: 'browser-key' };
  return undefined;
}

export const ORS_ENDPOINT = endpoint();

async function call<T>(path: string, init: RequestInit, signal?: AbortSignal): Promise<T> {
  const ep = ORS_ENDPOINT;
  if (!ep) throw new ServiceError('Routing and place search need an openrouteservice key (see README).', 'disabled');
  const headers = new Headers(init.headers);
  if (ep.key) headers.set('Authorization', ep.key);
  const timeout = AbortSignal.timeout(15_000);
  let res: Response;
  try {
    res = await fetch(`${ep.base}${path}`, { ...init, headers, signal: signal ? AbortSignal.any([signal, timeout]) : timeout });
  } catch (e) {
    if (signal?.aborted) throw e;
    throw new ServiceError('Could not reach openrouteservice. Check the connection.', 'network');
  }
  if (res.ok) return (await res.json()) as T;
  let detail = '';
  try {
    const body = (await res.json()) as { error?: { message?: string } | string; message?: string };
    detail = typeof body.error === 'string' ? body.error : (body.error?.message ?? body.message ?? '');
  } catch {
    /* not JSON */
  }
  if (res.status === 429) throw new ServiceError(detail || 'openrouteservice rate or daily limit reached. Try again later.', 'rate');
  if (res.status === 401) throw new ServiceError('openrouteservice rejected the API key.', 'auth');
  if (res.status === 403) throw new ServiceError(detail || 'openrouteservice refused the request (quota used up or key not allowed).', 'quota');
  if (res.status === 404) throw new ServiceError(detail || 'No route found between these points.', 'not-found');
  throw new ServiceError(detail || `openrouteservice error ${res.status}.`, 'provider');
}

const round = (p: LonLat) => `${p.lon.toFixed(5)},${p.lat.toFixed(5)}`;

interface OrsRouteResponse {
  features: {
    geometry: { coordinates: [number, number, number?][] };
    properties: { summary: { distance?: number; duration?: number }; ascent?: number; descent?: number };
  }[];
}

export class OrsRouting implements RoutingProvider {
  readonly info = ORS_INFO;

  async route(req: RouteRequest, signal?: AbortSignal): Promise<Route> {
    const key = `route:${req.mode}:${round(req.from)}:${round(req.to)}`;
    const cached = cacheGet<Omit<Route, 'provider' | 'fromCache'>>(key);
    if (cached) return { ...cached, provider: this.info, fromCache: true };
    routeQuota.take();
    const body = await call<OrsRouteResponse>(
      `/openrouteservice/v2/directions/${PROFILE[req.mode]}/geojson`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/geo+json, application/json' },
        body: JSON.stringify({
          coordinates: [
            [req.from.lon, req.from.lat],
            [req.to.lon, req.to.lat],
          ],
          elevation: true,
          instructions: false,
          units: 'm',
        }),
      },
      signal,
    );
    const f = body.features?.[0];
    if (!f) throw new ServiceError('No route found between these points.', 'not-found');
    const route = {
      mode: req.mode,
      coordinates: f.geometry.coordinates,
      distanceM: f.properties.summary.distance ?? 0,
      durationS: f.properties.summary.duration ?? 0,
      ascentM: f.properties.ascent,
      descentM: f.properties.descent,
    };
    cacheSet(key, route, 24 * 3600 * 1000);
    return { ...route, provider: this.info, fromCache: false };
  }
}

interface PeliasResponse {
  features: {
    geometry: { coordinates: [number, number] };
    properties: { gid?: string; id?: string; name?: string; label?: string; layer?: string };
  }[];
}

/**
 * OSM separates several values of one tag with ';' ("Jagadamba Cinemas;Jagamdaba multiplex"), and
 * Pelias passes the name through as it is: keep the first value, in the name and in the label.
 */
function firstName(place: Place): Place {
  const cut = place.name.indexOf(';');
  if (cut < 0) return place;
  const name = place.name.slice(0, cut).trim();
  return { ...place, name, label: place.label.replace(place.name, name) };
}

export class OrsGeocoding implements GeocodingProvider {
  readonly info = ORS_INFO;

  async search(text: string, signal?: AbortSignal): Promise<Place[]> {
    const q = text.trim();
    if (q.length < 3) return [];
    const key = `geo:${q.toLowerCase()}`;
    const cached = cacheGet<Place[]>(key);
    if (cached) return cached.map(firstName);
    searchQuota.take();
    const params = new URLSearchParams({
      text: q,
      size: '6',
      'boundary.rect.min_lon': String(AREA.minLon),
      'boundary.rect.min_lat': String(AREA.minLat),
      'boundary.rect.max_lon': String(AREA.maxLon),
      'boundary.rect.max_lat': String(AREA.maxLat),
      'boundary.country': 'IND',
    });
    const body = await call<PeliasResponse>(`/pelias/v1/search?${params}`, { headers: { Accept: 'application/json' } }, signal);
    const places = (body.features ?? []).map((f, i) => ({
      id: f.properties.gid ?? f.properties.id ?? `${q}-${i}`,
      name: f.properties.name ?? f.properties.label ?? q,
      label: f.properties.label ?? f.properties.name ?? q,
      location: { lon: f.geometry.coordinates[0], lat: f.geometry.coordinates[1] },
      kind: f.properties.layer,
    })).map(firstName);
    cacheSet(key, places, 7 * 24 * 3600 * 1000);
    return places;
  }
}
