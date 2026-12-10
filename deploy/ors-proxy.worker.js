/**
 * Production proxy for openrouteservice, as a Cloudflare Worker (free plan:
 * 100,000 requests/day). It keeps the ORS key off the browser, forwards only
 * the two calls Vizag 3D makes, only for the Visakhapatnam area, only from your
 * site's origin, and stops at a global daily cap below the free ORS quota.
 *
 * Setup (wrangler):
 *   npx wrangler secret put ORS_API_KEY        # your key from account.heigit.org
 *   # wrangler.toml:
 *   #   [vars]
 *   #   ALLOWED_ORIGIN = "https://your-site.example"
 *   #   DAILY_LIMIT_DIRECTIONS = "1500"
 *   #   DAILY_LIMIT_GEOCODE = "500"
 *   #   [[kv_namespaces]]
 *   #   binding = "USAGE"            # optional but recommended: a shared daily counter
 *   #   id = "<kv namespace id>"
 *   npx wrangler deploy
 * Then build the site with VITE_ORS_BASE_URL=https://<worker>.workers.dev
 *
 * Without the USAGE KV binding the cap is counted per Worker instance, which
 * is only approximate. KV writes are eventually consistent, so the cap can be
 * overshot by a few requests; keep it comfortably below the ORS quota.
 */
const UPSTREAM = 'https://api.heigit.org';
const AREA = { minLon: 82.9, minLat: 17.3, maxLon: 83.9, maxLat: 18.2 };
const ROUTE = /^\/openrouteservice\/v2\/directions\/(foot-walking|cycling-regular|driving-car)\/geojson$/;
const SEARCH = /^\/pelias\/v1\/search$/;
const local = { day: '', directions: 0, geocode: 0 };

export default {
  async fetch(request, env) {
    const origin = env.ALLOWED_ORIGIN || '*';
    const cors = {
      'Access-Control-Allow-Origin': origin,
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Accept',
      Vary: 'Origin',
    };
    const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

    if (request.method === 'OPTIONS') return new Response(null, { headers: cors });
    if (origin !== '*' && request.headers.get('Origin') !== origin) return json(403, { error: 'Origin not allowed.' });

    const url = new URL(request.url);
    const isRoute = request.method === 'POST' && ROUTE.test(url.pathname);
    const isSearch = request.method === 'GET' && SEARCH.test(url.pathname);
    if (!isRoute && !isSearch) return json(404, { error: 'Not an allowed openrouteservice call.' });
    const kind = isRoute ? 'directions' : 'geocode';
    const limit = Number(kind === 'directions' ? env.DAILY_LIMIT_DIRECTIONS : env.DAILY_LIMIT_GEOCODE) || (kind === 'directions' ? 1500 : 500);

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

    const day = new Date().toISOString().slice(0, 10);
    let used;
    if (env.USAGE) {
      const key = `${day}:${kind}`;
      used = Number(await env.USAGE.get(key)) || 0;
      if (used >= limit) return json(429, { error: `Daily ${kind} cap (${limit}) reached.` });
      await env.USAGE.put(key, String(used + 1), { expirationTtl: 3 * 86400 });
    } else {
      if (local.day !== day) Object.assign(local, { day, directions: 0, geocode: 0 });
      if (local[kind] >= limit) return json(429, { error: `Daily ${kind} cap (${limit}) reached.` });
      local[kind] += 1;
    }

    const upstream = await fetch(`${UPSTREAM}${url.pathname}${url.search}`, {
      method: request.method,
      headers: {
        Authorization: env.ORS_API_KEY,
        Accept: request.headers.get('Accept') || 'application/json',
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body,
    });
    return new Response(upstream.body, {
      status: upstream.status,
      headers: { ...cors, 'Content-Type': upstream.headers.get('Content-Type') || 'application/json' },
    });
  },
};
