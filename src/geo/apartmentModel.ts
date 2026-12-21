import type { Part } from './landmarkModels';

/**
 * High-rise apartment complexes (scripts/data/build_apartments.py): Oxygen Towers, Vaisakhi Sky Park (Yendada),
 * CMR Karlan Square, Lansum and Meghana Royal Towers.
 *
 * Real (OpenStreetMap): each tower's footprint and its building:levels. Invented: the 3.2 m storey, colours, the
 * lobby base, the window bays (one pane every 3.4 m of wall), balconies, stepped crown, lift core and water tank. The flat boxes the tiles draw for these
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
  // Window panes, collected as two triangle meshes: glass by day, and the lit ones drawn only at Night.
  const glass: number[] = [];
  const lit: number[] = [];
  for (const [k, t] of doc.towers.entries()) {
    const H = t.levels * STOREY;
    const quad = t.outline.length <= 6;
    const [cx, cy] = centre(t.outline);
    // The shaft, sunk 6 m so it stands on sloping ground.
    slab.push({ outline: t.outline, height: H, depth: 6, color: c.body });
    // Lobby and parking base, wider than the shaft, with a canopy line on top.
    slab.push({ outline: offset(t.outline, 0.9), height: BASE_STOREYS * STOREY, from: 0, color: c.base });
    slab.push({ outline: offset(t.outline, 1.4), from: BASE_STOREYS * STOREY, height: BASE_STOREYS * STOREY + 0.5, color: c.crown });
    // Per floor: separate window panes in bays along each wall, and a balcony slab projecting under them (the
    // shadow line that makes a tower read as floors). The wall shows between the panes, as on Vizag's painted towers;
    // a continuous glass band read as an office block.
    const balcony = offset(t.outline, 0.85);
    for (let i = BASE_STOREYS; i < t.levels; i++) {
      const z = i * STOREY;
      for (const [x0, y0, x1, y1, nx, ny] of panes(t.outline)) {
        pane(glass, x0 + nx * 0.15, y0 + ny * 0.15, x1 + nx * 0.15, y1 + ny * 0.15, z + 0.85, z + 2.35);
        // Lit at Night: a deterministic scatter of windows, not real occupancy.
        const h = Math.sin(i * 12.9898 + x0 * 78.233 + y0 * 37.719 + k * 3.1 + doc.lon * 1e3) * 43758.5453;
        if (h - Math.floor(h) < 0.38) pane(lit, x0 + nx * 0.22, y0 + ny * 0.22, x1 + nx * 0.22, y1 + ny * 0.22, z + 0.95, z + 2.25);
      }
      slab.push({ outline: balcony, from: z, height: z + 0.28, color: c.crown });
    }
    // Corner columns in the accent colour, full height.
    if (quad) {
      for (const [x, y] of offset(t.outline, 0.4)) slab.push({ outline: square(x, y, 0.85), from: 0, height: H + 1.2, color: c.base });
    }
    // Roof: parapet, then on a rectangular tower an open pavilion crown (four posts and a thin roof).
    slab.push({ outline: offset(t.outline, 0.4), from: H, height: H + 0.35, color: c.crown });
    slab.push({ outline: offset(t.outline, 0.15), from: H + 0.35, height: H + 0.5, color: ROOF });
    const garden = quad && doc.id === 'vaisakhi-sky-park';
    if (garden) {
      // Roof garden in place of the crown (the renders show planted terraces on the tower tops): a lawn, a paved path
      // round it, an inner lawn with a pool on every third tower, and a few trees. Layout and planting are invented.
      slab.push({ outline: offset(t.outline, -1.2), from: H + 0.5, height: H + 0.75, color: '#557f40' });
      slab.push({ outline: offset(t.outline, -3.2), from: H + 0.75, height: H + 0.85, color: '#d8cfbd' });
      slab.push({ outline: offset(t.outline, -5.6), from: H + 0.85, height: H + 1.0, color: '#628c47' });
      if (k % 3 === 0) {
        const [px, py] = [cx - 3, cy + 8];
        slab.push({ outline: [[px - 3, py - 5], [px + 3, py - 5], [px + 3, py + 5], [px - 3, py + 5]], from: H + 1.0, height: H + 1.12, color: '#62b6d8' });
      }
      const xs = t.outline.map((p) => p[0]);
      const ys = t.outline.map((p) => p[1]);
      const hx = (Math.max(...xs) - Math.min(...xs)) / 2 - 3.2;
      const hy = (Math.max(...ys) - Math.min(...ys)) / 2 - 3.2;
      for (let i = 0; i < 6; i++) {
        const fx = (i % 2 ? 1 : -1) * 0.75;
        const fy = (i - 2.5) / 2.6;
        const tx = cx + fx * hx;
        const ty = cy + fy * hy;
        const r = 1.5 + (i % 3) * 0.35;
        parts.push({ shape: { cyl: { length: 2.2, top: 0.15, bottom: 0.2, slices: 8 } }, at: [tx, ty, H + 1.0 + 1.1], color: '#7a5e44' });
        parts.push({ shape: { ell: [r, r, r * 0.85] }, at: [tx, ty, H + 1.0 + 2.6 + r * 0.3], color: ['#4f8a47', '#5c9a4d', '#437d3f'][i % 3] });
      }
    }
    if (quad && !garden) {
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
    parts.push({ shape: { box: [3.6, 3.6, 3.4] }, at: [cx, cy, H + (garden ? 1.0 : quad ? 5.4 : 0) + 1.7], color: c.body });
    parts.push({ shape: { cyl: { length: 2.4, top: 1.6, bottom: 1.6, slices: 14 } }, at: [cx + 4.2, cy - 3, H + (garden ? 1.0 : quad ? 5.4 : 0) + 1.2], color: '#d9dde0' });
  }
  if (doc.id === 'vaisakhi-sky-park') parts.push(...skyBridges(doc.towers));
  parts.push({ shape: { tri: glass }, at: [0, 0, 0], color: c.glass });
  if (lit.length) parts.push({ shape: { tri: lit }, at: [0, 0, 0], color: '#ffd9a0', night: true });
  return { parts, slab };
}

/** Window bay width along a wall (m) and the pane's share of it. */
const BAY = 3.4;
const PANE = 0.5;

/**
 * Window panes along each wall of a footprint: [x0, y0, x1, y1, nx, ny] per pane, with the wall's outward normal.
 * A wall gets one pane per BAY metres, centred in its bay; a wall too short for a bay (curved outlines are many short
 * walls) gets one small pane if it has room.
 */
function panes(ring: Ring): [number, number, number, number, number, number][] {
  let area = 0;
  for (let i = 0; i < ring.length; i++) area += ring[i][0] * ring[(i + 1) % ring.length][1] - ring[(i + 1) % ring.length][0] * ring[i][1];
  const sign = area > 0 ? 1 : -1;
  const out: [number, number, number, number, number, number][] = [];
  for (let i = 0; i < ring.length; i++) {
    const [ax, ay] = ring[i];
    const [bx, by] = ring[(i + 1) % ring.length];
    const L = Math.hypot(bx - ax, by - ay);
    if (L < 1.6) continue;
    const [dx, dy] = [(bx - ax) / L, (by - ay) / L];
    const [nx, ny] = [dy * sign, -dx * sign];
    const n = Math.floor(L / BAY);
    const bays = n || 1;
    const w = n ? (L / bays) * PANE : Math.min(1.2, L - 0.4);
    for (let b = 0; b < bays; b++) {
      const mid = (L / bays) * (b + 0.5);
      const p0: [number, number] = [ax + dx * (mid - w / 2), ay + dy * (mid - w / 2)];
      const p1: [number, number] = [ax + dx * (mid + w / 2), ay + dy * (mid + w / 2)];
      // pane() faces right of its direction, which is outward on a counter-clockwise ring: reverse it on a clockwise one.
      const [q0, q1] = sign > 0 ? [p0, p1] : [p1, p0];
      out.push([q0[0], q0[1], q1[0], q1[1], nx, ny]);
    }
  }
  return out;
}

/** A vertical rectangle from (x0, y0) to (x1, y1), z0 to z1, as two triangles facing right of the x0→x1 direction. */
function pane(tri: number[], x0: number, y0: number, x1: number, y1: number, z0: number, z1: number) {
  tri.push(x0, y0, z0, x1, y1, z0, x1, y1, z1, x0, y0, z0, x1, y1, z1, x0, y0, z1);
}

function square(x: number, y: number, h: number): Ring {
  return [[x - h, y - h], [x + h, y - h], [x + h, y + h], [x - h, y + h]];
}

/**
 * Vaisakhi Sky Park's sky bridges. Which towers they join and at what floor is read from the developer's renders
 * (a rooftop garden walkway linking the towers round the courtyard, lit amber at night); no map or survey gives it.
 * The pairs are towers whose facing walls are 9-14 m apart in OSM; the deck level (floor 19 of 21), the 7.5 m width,
 * planters, shrubs, balustrade and light strip are invented. Decks run straight along x or y between the towers'
 * bounding boxes and end 2 m inside each wall (hidden in the tower).
 */
const SKY_LEVEL = 19;
const SKY_LINKS: [string, string][] = [
  ['w1346852829', 'w1346852830'], // west pair
  ['w1346852830', 'w1346852834'],
  ['w1346852834', 'w1346852828'],
  ['w1346852828', 'w1346852827'], // east pair
  ['w1346852828', 'w1346852832'],
  ['w1346852832', 'w1346852833'],
  ['w1346852833', 'w1346852831'],
  ['w1346852831', 'w1346852830'],
];

function skyBridges(towers: ApartmentsDoc['complexes'][number]['towers']): Part[] {
  const box = (osm: string) => {
    const t = towers.find((q) => q.osm === osm);
    if (!t) return null;
    const xs = t.outline.map((p) => p[0]);
    const ys = t.outline.map((p) => p[1]);
    return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
  };
  const z = SKY_LEVEL * STOREY;
  const parts: Part[] = [];
  const GREENS = ['#5f8f4a', '#4f7f43', '#76a257'];
  for (const [ia, ib] of SKY_LINKS) {
    const a = box(ia);
    const b = box(ib);
    if (!a || !b) continue;
    // Gap axis: the one where the boxes don't overlap.
    const alongX = a.x1 < b.x0 || b.x1 < a.x0;
    const [lo, hi] = alongX ? (a.x1 < b.x0 ? [a.x1, b.x0] : [b.x1, a.x0]) : (a.y1 < b.y0 ? [a.y1, b.y0] : [b.y1, a.y0]);
    const p0 = alongX ? Math.max(a.y0, b.y0) : Math.max(a.x0, b.x0);
    const p1 = alongX ? Math.min(a.y1, b.y1) : Math.min(a.x1, b.x1);
    if (p1 - p0 < 8) continue;
    const mid = (p0 + p1) / 2;
    const len = hi - lo + 4; // 2 m into each tower
    const along = (lo + hi) / 2;
    // Box in the model frame: x east, y north. `w` across, `l` along the bridge.
    const put = (l: number, w: number, h: number, across: number, zc: number, color: string, extra: Partial<Part> = {}): Part => ({
      shape: { box: alongX ? [l, w, h] : [w, l, h] },
      at: alongX ? [along, mid + across, zc] : [mid + across, along, zc],
      color,
      ...extra,
    });
    parts.push(put(len, 7.5, 0.55, 0, z, '#d2cbbd')); // deck
    parts.push(put(len, 2.2, 1.0, 0, z - 0.75, '#8d8a84')); // spine beam under it
    for (const s of [-1, 1]) {
      parts.push(put(len - 4, 1.8, 0.55, s * 2.5, z + 0.55, '#9a8f7d')); // planter bed
      parts.push(put(len, 0.06, 1.1, s * 3.65, z + 0.85, 'rgba(190,228,238,0.35)')); // glass balustrade
      parts.push(put(len, 0.1, 0.1, s * 3.65, z + 1.45, '#8b939a')); // handrail
      parts.push(put(len - 2, 0.45, 0.08, s * 1.15, z + 0.3, '#ffb347', { night: true }));
      parts.push(put(len - 2, 0.3, 0.3, s * 3.7, z - 0.1, '#ffb347', { night: true })); // path light strip
      for (let d = 1.6; d < len - 4; d += 3.3) {
        const sh: Part = {
          shape: { ell: [0.85, 0.85, 0.65] },
          at: alongX ? [lo + d, mid + s * 2.5, z + 1.15] : [mid + s * 2.5, lo + d, z + 1.15],
          color: GREENS[Math.floor(d / 3.3) % 3],
        };
        parts.push(sh);
      }
    }
  }
  return parts;
}
