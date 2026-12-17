/**
 * Live APSRTC bus positions inside the map, as a Vercel Function (the Vite dev server runs this same file).
 * Source: reclaim.city's GTFS-Realtime feed (ODbL), collected from APSRTC's public Live Track app. It is
 * unofficial and may stop or change. The feed covers the whole state, so this keeps only buses that are on a
 * trip inside the study area, and drops number plates.
 */
const FEED = 'https://maps.reclaim.city/apsrtc/rt/vehicle_positions.json';
/** The study area (scripts/data/build_buses.py). */
const AREA = { minLon: 83.15, maxLon: 83.45, minLat: 17.6, maxLat: 17.93 };
/** The feed is asked at most this often by one instance. */
const FRESH_MS = 15_000;
/** Positions older than this are left out (s). */
const MAX_AGE_S = 600;

let cache = { at: 0, body: '' };
let pending;

async function read() {
  const res = await fetch(FEED, { signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error(`live feed: HTTP ${res.status}`);
  const doc = await res.json();
  const time = Number(doc.header?.timestamp) || Math.floor(Date.now() / 1000);
  const buses = [];
  for (const { vehicle: v } of doc.entity ?? []) {
    const p = v?.position;
    const id = v?.trip?.tripId;
    if (!p || !id) continue;
    if (!(p.longitude >= AREA.minLon && p.longitude <= AREA.maxLon && p.latitude >= AREA.minLat && p.latitude <= AREA.maxLat)) continue;
    const seen = Number(v.timestamp);
    if (!(time - seen <= MAX_AGE_S)) continue;
    // A trip id reads <route code>_<service number>_<depot>.
    const [code, number] = String(id).split('_');
    buses.push({ id: String(id), code, service: `${code}/${number}`, routeId: String(v.trip.routeId ?? ''), lon: p.longitude, lat: p.latitude, bearing: p.bearing, speed: p.speed, seen });
  }
  return JSON.stringify({ time, buses });
}

export async function GET() {
  if (Date.now() - cache.at > FRESH_MS) {
    pending ??= read()
      .then((body) => (cache = { at: Date.now(), body }))
      .finally(() => (pending = undefined));
    try {
      await pending;
    } catch (e) {
      // An older answer still carries each position's own time, so the page can judge it.
      if (!cache.body) {
        return new Response(JSON.stringify({ error: e instanceof Error ? e.message : String(e) }), { status: 502, headers: { 'Content-Type': 'application/json' } });
      }
    }
  }
  return new Response(cache.body, {
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=0, s-maxage=15, stale-while-revalidate=30' },
  });
}
