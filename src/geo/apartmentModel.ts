import type { Part } from './landmarkModels';

/**
 * High-rise apartment complexes (scripts/data/build_apartments.py): Oxygen Towers, Vaisakhi Sky Park (Yendada),
 * CMR Karlan Square, Lansum and Meghana Royal Towers.
 *
 * Real (OpenStreetMap): each tower's footprint and its building:levels. Invented: the 3.2 m storey, colours, the
 * lobby base, window bands, stepped crown, lift core and water tank. The flat boxes the tiles draw for these
 * footprints are hidden by osmId (APARTMENT_HIDDEN).
 */
export interface ApartmentsDoc {
  complexes: {
    id: string;
    name: string;
    area: string;
    lon: number;
    lat: number;
    towers: { osm: string; levels: number; outline: [number, number][] }[];
  }[];
  hide: string[];
}

/** OSM ids of the tile footprints these models replace. Same list as `hide` in vizag-apartments.json. */
export const APARTMENT_HIDDEN = [
  'w134033945', 'w1328991949', 'w1346852827', 'w1346852828', 'w1346852829', 'w1346852830', 'w1346852831',
  'w1346852832', 'w1346852833', 'w1346852834', 'w1424756831', 'w1270688857', 'w1126525690', 'w263981404', 'w1060190428', 'w1412117911',
];

interface Palette {
  body: string;
  base: string;
  glass: string;
  crown: string;
}
const PALETTES: Record<string, Palette> = {
  'oxygen-towers': { body: '#ebe7df', base: '#8f9aa3', glass: '#5f7f9b', crown: '#c9c2b4' },
  'vaisakhi-sky-park': { body: '#efe3cf', base: '#a8896a', glass: '#6a8499', crown: '#cdb391' },
  'cmr-karlan-square': { body: '#e4e8ea', base: '#7e8a92', glass: '#587a96', crown: '#b9c3c9' },
  lansum: { body: '#f0e6d8', base: '#9a8672', glass: '#647f96', crown: '#d2bfa3' },
  'novotel-varun-beach': { body: '#f1ece3', base: '#7d6f60', glass: '#5b7f9c', crown: '#d6cbb8' },
  'eden-garden': { body: '#efe6d8', base: '#8d7b6a', glass: '#6a8499', crown: '#cdbfa8' },
  'meghana-royal-towers': { body: '#e9e2d6', base: '#86807a', glass: '#5d7d97', crown: '#c4b8a4' },
};
const FALLBACK: Palette = PALETTES['oxygen-towers'];

const ROOF = '#a9a69f';
const STOREY = 3.2;
const BASE_STOREYS = 2;

type Ring = [number, number][];

/** The ring moved out (d > 0) or in (d < 0) by d metres along each corner's bisector, so any outline keeps its shape. */
function offset(ring: Ring, d: number): Ring {
  const n = ring.length;
  let area = 0;
  for (let i = 0; i < n; i++) area += ring[i][0] * ring[(i + 1) % n][1] - ring[(i + 1) % n][0] * ring[i][1];
  const sign = area > 0 ? 1 : -1; // outward normal of a counter-clockwise ring is to the right of an edge
  const unit = (a: [number, number], b: [number, number]): [number, number] => {
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return [(b[1] - a[1]) / l * sign, -(b[0] - a[0]) / l * sign];
  };
  return ring.map((p, i) => {
    const n0 = unit(ring[(i + n - 1) % n], p);
    const n1 = unit(p, ring[(i + 1) % n]);
    let mx = n0[0] + n1[0];
    let my = n0[1] + n1[1];
    const ml = Math.hypot(mx, my) || 1;
    mx /= ml;
    my /= ml;
    // Miter length, capped so a sharp corner cannot spike.
    const k = Math.min(3, 1 / Math.max(0.3, mx * n0[0] + my * n0[1]));
    return [p[0] + mx * d * k, p[1] + my * d * k];
  });
}

function centre(ring: Ring): [number, number] {
  return [ring.reduce((s, p) => s + p[0], 0) / ring.length, ring.reduce((s, p) => s + p[1], 0) / ring.length];
}

type Slab = { outline: Ring; height: number; color: string; from?: number; depth?: number; night?: boolean };

export function apartmentParts(doc: ApartmentsDoc['complexes'][number]): { parts: Part[]; slab: Slab[] } {
  const c = PALETTES[doc.id] ?? FALLBACK;
  const parts: Part[] = [];
  const slab: Slab[] = [];
  for (const [k, t] of doc.towers.entries()) {
    const H = t.levels * STOREY;
    const quad = t.outline.length <= 6;
    const [cx, cy] = centre(t.outline);
    // The shaft, sunk 6 m so it stands on sloping ground.
    slab.push({ outline: t.outline, height: H, depth: 6, color: c.body });
    // Lobby and parking base, wider than the shaft, with a canopy line on top.
    slab.push({ outline: offset(t.outline, 0.9), height: BASE_STOREYS * STOREY, from: 0, color: c.base });
    slab.push({ outline: offset(t.outline, 1.4), from: BASE_STOREYS * STOREY, height: BASE_STOREYS * STOREY + 0.5, color: c.crown });
    // Per floor: recessed glazing, and a balcony slab projecting under it (the shadow line that makes a tower read as floors).
    const glazed = offset(t.outline, 0.12);
    const balcony = offset(t.outline, 0.85);
    for (let i = BASE_STOREYS; i < t.levels; i++) {
      slab.push({ outline: glazed, from: i * STOREY + 0.65, height: i * STOREY + 2.45, color: c.glass });
      // Lit at Night: a deterministic scatter of floors, not real occupancy.
      const h = Math.sin(i * 12.9898 + k * 78.233 + doc.lon * 1e3) * 43758.5453;
      if (h - Math.floor(h) < 0.42) slab.push({ outline: offset(t.outline, 0.2), from: i * STOREY + 0.8, height: i * STOREY + 2.3, color: '#ffd9a0', night: true });
      slab.push({ outline: balcony, from: i * STOREY, height: i * STOREY + 0.28, color: c.crown });
    }
    // Corner columns in the accent colour, full height.
    if (quad) {
      for (const [x, y] of offset(t.outline, 0.4)) slab.push({ outline: square(x, y, 0.85), from: 0, height: H + 1.2, color: c.base });
    }
    // Roof: parapet, then on a rectangular tower an open pavilion crown (four posts and a thin roof).
    slab.push({ outline: offset(t.outline, 0.4), from: H, height: H + 0.35, color: c.crown });
    slab.push({ outline: offset(t.outline, 0.15), from: H + 0.35, height: H + 0.5, color: ROOF });
    if (quad) {
      // Corner posts, and a stepped crown block set back from the edge, with a cap.
      const xs = t.outline.map((p) => p[0]);
      const ys = t.outline.map((p) => p[1]);
      const short = Math.min(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
      const back = Math.min(5, short * 0.18);
      for (const [x, y] of offset(t.outline, -1.0)) slab.push({ outline: square(x, y, 0.5), from: H, height: H + 2.6, color: c.crown });
      slab.push({ outline: offset(t.outline, -back), from: H, height: H + 4.8, color: c.body });
      slab.push({ outline: offset(t.outline, -back + 0.3), from: H + 4.8, height: H + 5.4, color: ROOF });
    }
    // Lift core and a water tank.
    parts.push({ shape: { box: [3.6, 3.6, 3.4] }, at: [cx, cy, H + (quad ? 5.4 : 0) + 1.7], color: c.body });
    parts.push({ shape: { cyl: { length: 2.4, top: 1.6, bottom: 1.6, slices: 14 } }, at: [cx + 4.2, cy - 3, H + (quad ? 5.4 : 0) + 1.2], color: '#d9dde0' });
  }
  return { parts, slab };
}

function square(x: number, y: number, h: number): Ring {
  return [[x - h, y - h], [x + h, y - h], [x + h, y + h], [x - h, y + h]];
}
