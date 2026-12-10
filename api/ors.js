/**
 * Production proxy for openrouteservice as a Vercel Function. It keeps the ORS key off the
 * browser, forwards only the two calls Vizag 3D makes, only for the Visakhapatnam area, and only
 * from the site's own origin. Same rules as deploy/ors-proxy.worker.js (Cloudflare) and the Vite
 * dev proxy.
 *
 * vercel.json rewrites /api/ors/<path> to /api/ors?path=<path>.
 *
 * Vercel project settings, Environment Variables:
 *   ORS_API_KEY        your key from account.heigit.org (server-side only, no VITE_ prefix)
 *   VITE_ORS_BASE_URL  /api/ors   (read at build time: tells the app to use this proxy)
 *   ALLOWED_ORIGIN     optional, e.g. https://vizag-city.vercel.app (default: same host only)
 *   DAILY_LIMIT_DIRECTIONS / DAILY_LIMIT_GEOCODE  optional caps (default 1500 / 500)
 *
 * The daily cap is counted per function instance, so it is approximate. The openrouteservice free
 * plan stops at its own quota (2,000 routes a day) and never bills, so the cap is a courtesy, not
 * the only protection.
 */
const UPSTREAM = 'https://api.heigit.org';
const AREA = { minLon: 82.9, minLat: 17.3, maxLon: 83.9, maxLat: 18.2 };
const ROUTE = /^\/openrouteservice\/v2\/directions\/(foot-walking|cycling-regular|driving-car)\/geojson$/;
const SEARCH = /^\/pelias\/v1\/search$/;
const used = { day: '', directions: 0, geocode: 0 };

const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

function originAllowed(request) {
  const origin = request.headers.get('origin');
  if (!origin) return true; // same-origin GETs may omit it; the browser always sends it on POST
  const allowed = (process.env.ALLOWED_ORIGIN || '').trim();
  if (allowed) return origin === allowed;
  return new URL(origin).host === new URL(request.url).host;
}

async function handle(request) {
  const key = (process.env.ORS_API_KEY || '').trim();
  if (!key) return json(503, { error: 'Routing is not configured on this server (ORS_API_KEY is missing).' });
  if (!originAllowed(request)) return json(403, { error: 'Origin not allowed.' });

  const url = new URL(request.url);
  const path = '/' + (url.searchParams.get('path') || '').replace(/^\/+/, '');
  url.searchParams.delete('path');
  const isRoute = request.method === 'POST' && ROUTE.test(path);
  const isSearch = request.method === 'GET' && SEARCH.test(path);
  if (!isRoute && !isSearch) return json(404, { error: 'Not an allowed openrouteservice call.' });

  const kind = isRoute ? 'directions' : 'geocode';
  const limit = Number(kind === 'directions' ? process.env.DAILY_LIMIT_DIRECTIONS : process.env.DAILY_LIMIT_GEOCODE) || (kind === 'directions' ? 1500 : 500);
  const day = new Date().toISOString().slice(0, 10);
  if (used.day !== day) Object.assign(used, { day, directions: 0, geocode: 0 });
  if (used[kind] >= limit) return json(429, { error: `Daily ${kind} cap of this server (${limit}) reached.` });

  let body;
  if (isRoute) {
    body = await request.text();
    try {
      const coords = JSON.parse(body).coordinates || [];
      const ok = coords.length === 2 && coords.every(([lon, lat]) => lon >= AREA.minLon && lon <= AREA.maxLon && lat >= AREA.minLat && lat <= AREA.maxLat);
      if (!ok) return json(400, { error: 'Routes are limited to the Visakhapatnam area.' });
    } catch {
      return json(400, { error: 'Invalid route request.' });
    }
  }

  used[kind] += 1;
  const query = url.searchParams.toString();
  try {
    const upstream = await fetch(`${UPSTREAM}${path}${query ? `?${query}` : ''}`, {
      method: request.method,
      headers: {
        Authorization: key,
        Accept: request.headers.get('accept') || (isRoute ? 'application/geo+json, application/json' : 'application/json'),
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body,
    });
    return new Response(await upstream.text(), {
      status: upstream.status,
      headers: { 'Content-Type': upstream.headers.get('content-type') || 'application/json', 'Cache-Control': 'no-store' },
    });
  } catch (e) {
    return json(502, { error: `openrouteservice unreachable: ${e instanceof Error ? e.message : String(e)}` });
  }
}

export const GET = handle;
export const POST = handle;
