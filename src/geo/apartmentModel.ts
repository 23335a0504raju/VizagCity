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
  // Vaisakhi Sky Park: the rooftop skywalk, built first so the roof gardens and lift cores keep clear of it.
  const walk = doc.id === 'vaisakhi-sky-park' ? skyWalk(doc.towers) : null;
  if (walk) {
    parts.push(...walk.parts);
    slab.push(...walk.slab);
  }
  const clear = (x: number, y: number, r: number) => !walk || walk.clear(x, y, r);
  if (walk) skyPods(doc.towers, walk, c, parts, slab, glass, lit);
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
      const xs = t.outline.map((p) => p[0]);
      const ys = t.outline.map((p) => p[1]);
      const hx = (Math.max(...xs) - Math.min(...xs)) / 2 - 3.2;
      const hy = (Math.max(...ys) - Math.min(...ys)) / 2 - 3.2;
      if (k % 3 === 0) {
        // A pool where the skywalk leaves room.
        const spot = ([[-0.4, 0.5], [0.4, -0.5], [-0.4, -0.5], [0.4, 0.5]] as const).map(([fx, fy]) => [cx + fx * hx, cy + fy * hy] as const).find(([x, y]) => clear(x, y, 6));
        if (spot) {
          const [px, py] = spot;
          slab.push({ outline: [[px - 3, py - 5], [px + 3, py - 5], [px + 3, py + 5], [px - 3, py + 5]], from: H + 1.0, height: H + 1.12, color: '#62b6d8' });
        }
      }
      for (let i = 0; i < 6; i++) {
        const fx = (i % 2 ? 1 : -1) * 0.75;
        const fy = (i - 2.5) / 2.6;
        const tx = cx + fx * hx;
        const ty = cy + fy * hy;
        const r = 1.5 + (i % 3) * 0.35;
        if (!clear(tx, ty, r)) continue;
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
    // Lift core and a water tank (on the Sky Park roofs, moved to the spot furthest from the skywalk).
    let [ox, oy] = [cx, cy];
    if (garden && walk) {
      const xs = t.outline.map((p) => p[0]);
      const ys = t.outline.map((p) => p[1]);
      const hx = (Math.max(...xs) - Math.min(...xs)) / 2 - 5;
      const hy = (Math.max(...ys) - Math.min(...ys)) / 2 - 5;
      let best = -1;
      for (const fx of [-1, 0, 1]) for (const fy of [-1, -0.5, 0, 0.5, 1]) {
        const d = walk.distance(cx + fx * hx, cy + fy * hy);
        if (d > best) [best, ox, oy] = [d, cx + fx * hx, cy + fy * hy];
      }
    }
    const lift = H + (garden ? 1.0 : quad ? 5.4 : 0);
    parts.push({ shape: { box: [3.6, 3.6, 3.4] }, at: [ox, oy, lift + 1.7], color: c.body });
    parts.push({ shape: { cyl: { length: 2.4, top: 1.6, bottom: 1.6, slices: 14 } }, at: [ox + (ox > cx ? -4.2 : 4.2), oy - 3, lift + 1.2], color: '#d9dde0' });
  }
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


// ------------------------------------------------------------------ Vaisakhi Sky Park skywalk

/**
 * Vaisakhi Sky Park's skywalk, from the developer's renders (an aerial view by day and a top view at night): a
 * garden walkway on the roofs that loops round the courtyard over six towers, crossing the gaps between them as
 * bridges, with a spur to each end tower: a round garden pod on the west one, a stepped amphitheatre on the east one,
 * and round garden plazas where the spurs leave the loop. At night the path itself glows amber.
 *
 * Real (OpenStreetMap): the eight towers' footprints and 21 levels, so where the towers stand and how far apart.
 * Read from the renders, not measured: which towers the walk joins, that it runs at roof level, its curving route.
 * Invented: the exact route (a smooth curve through the middle of each gap and, on each roof, the point halfway between its two gaps),
 * the 6 m width, the arch over each gap, planters, shrubs, balustrades, plazas, amphitheatre and lighting.
 */
type P = [number, number];
/** The loop, in order round the courtyard (counter-clockwise from the west), and the two spurs (loop tower, end tower). */
const SKY_LOOP = ['w1346852830', 'w1346852834', 'w1346852828', 'w1346852832', 'w1346852833', 'w1346852831'];
const SKY_POD = ['w1346852830', 'w1346852829'];
const SKY_AMPHI = ['w1346852828', 'w1346852827'];
const WALK_W = 6;
const PAVING = '#e4dccc';
const FASCIA = '#f2eee6';
const AMBER = '#ffb042';
const HEDGE = ['#4f8a47', '#5c9a4d', '#437d3f'];

function inside(ring: Ring, x: number, y: number): boolean {
  let c = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}

/** Catmull-Rom curve through the points; a closed curve ends on its first point. */
function catmull(pts: P[], closed: boolean, per = 14): P[] {
  const n = pts.length;
  const get = (i: number) => (closed ? pts[(i + n) % n] : pts[Math.max(0, Math.min(n - 1, i))]);
  const out: P[] = [];
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const [p0, p1, p2, p3] = [get(i - 1), get(i), get(i + 1), get(i + 2)];
    for (let k = 0; k < per; k++) {
      const t = k / per;
      const t2 = t * t;
      const t3 = t2 * t;
      const f = (a: number, b: number, c: number, d: number) => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      out.push([f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1])]);
    }
  }
  out.push(closed ? out[0] : pts[n - 1]);
  return out;
}

/** Points every `step` metres along a polyline (keeps both ends). */
function resample(pts: P[], step: number): P[] {
  const out: P[] = [pts[0]];
  let carry = 0;
  for (let i = 1; i < pts.length; i++) {
    const [ax, ay] = pts[i - 1];
    const [bx, by] = pts[i];
    const L = Math.hypot(bx - ax, by - ay);
    let d = step - carry;
    while (d <= L) {
      out.push([ax + ((bx - ax) * d) / L, ay + ((by - ay) * d) / L]);
      d += step;
    }
    carry = L - (d - step);
  }
  const last = pts[pts.length - 1];
  const tail = out[out.length - 1];
  if (Math.hypot(last[0] - tail[0], last[1] - tail[1]) > step * 0.3) out.push(last);
  else out[out.length - 1] = last;
  return out;
}

/** A path sampled along its length, with each sample's sideways unit vector (to the left of travel). */
interface Path {
  pts: P[];
  side: P[];
  closed: boolean;
}

function makePath(way: P[], closed: boolean): Path {
  const pts = resample(catmull(way, closed), 1.0);
  const n = pts.length;
  const side = pts.map((_, i): P => {
    const prev = closed ? pts[i === 0 ? n - 2 : i - 1] : pts[Math.max(0, i - 1)];
    const next = closed ? pts[i === n - 1 ? 1 : i + 1] : pts[Math.min(n - 1, i + 1)];
    const dx = next[0] - prev[0];
    const dy = next[1] - prev[1];
    const l = Math.hypot(dx, dy) || 1;
    return [-dy / l, dx / l];
  });
  return { pts, side, closed };
}

/**
 * A band along the path from s0 to s1 metres sideways, between heights top(i) and bot(i), as triangles: its top, its
 * two long sides and its underside, as asked.
 */
function band(tri: number[], p: Path, s0: number, s1: number, top: (i: number) => number, bot: (i: number) => number, faces: { top?: boolean; sides?: boolean; under?: boolean }) {
  const at = (i: number, s: number, z: number) => [p.pts[i][0] + p.side[i][0] * s, p.pts[i][1] + p.side[i][1] * s, z];
  const quad = (a: number[], b: number[], c: number[], d: number[]) => tri.push(...a, ...b, ...c, ...a, ...c, ...d);
  for (let i = 0; i < p.pts.length - 1; i++) {
    const j = i + 1;
    if (faces.top) quad(at(i, s0, top(i)), at(i, s1, top(i)), at(j, s1, top(j)), at(j, s0, top(j)));
    if (faces.under) quad(at(i, s0, bot(i)), at(j, s0, bot(j)), at(j, s1, bot(j)), at(i, s1, bot(i)));
    if (faces.sides) {
      for (const s of [s0, s1]) quad(at(i, s, top(i)), at(j, s, top(j)), at(j, s, bot(j)), at(i, s, bot(i)));
    }
  }
}

function circle(cx: number, cy: number, r: number, n = 32): Ring {
  return Array.from({ length: n }, (_, i): P => [cx + r * Math.cos((2 * Math.PI * i) / n), cy + r * Math.sin((2 * Math.PI * i) / n)]);
}

/** A flat ring (or part of one, a0 to a1 radians) at height z, as triangles. */
function annulus(tri: number[], cx: number, cy: number, r0: number, r1: number, z: number, a0 = 0, a1 = 2 * Math.PI, n = 40) {
  for (let i = 0; i < n; i++) {
    const [u, v] = [a0 + ((a1 - a0) * i) / n, a0 + ((a1 - a0) * (i + 1)) / n];
    const p = (r: number, a: number) => [cx + r * Math.cos(a), cy + r * Math.sin(a), z];
    tri.push(...p(r0, u), ...p(r1, u), ...p(r1, v), ...p(r0, u), ...p(r1, v), ...p(r0, v));
  }
}

function skyWalk(towers: ApartmentsDoc['complexes'][number]['towers']) {
  const byId = new Map(towers.map((t) => [t.osm, t]));
  if (![...SKY_LOOP, ...SKY_POD, ...SKY_AMPHI].every((id) => byId.has(id))) return null;
  const H = Math.max(...towers.map((t) => t.levels)) * STOREY;
  const Z = H + 1.4; // deck top on the roofs, above the roof garden's lawns
  const box = (r: Ring) => {
    const xs = r.map((q) => q[0]);
    const ys = r.map((q) => q[1]);
    return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
  };
  const loopT = SKY_LOOP.map((id) => byId.get(id)!);
  const centres = loopT.map((t) => centre(t.outline));
  const court: P = [centres.reduce((a, q) => a + q[0], 0) / centres.length, centres.reduce((a, q) => a + q[1], 0) / centres.length];
  /** A point on the roof's courtyard side, at least 5 m in from the walls. */
  const roofPt = (r: Ring): P => {
    const [cx, cy] = centre(r);
    const b = box(r);
    const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
    return [clamp(cx + (court[0] - cx) * 0.45, b.x0 + 5, b.x1 - 5), clamp(cy + (court[1] - cy) * 0.45, b.y0 + 5, b.y1 - 5)];
  };
  /** The middle of the gap between two towers' facing walls. */
  const gap = (ra: Ring, rb: Ring): P | null => {
    const a = box(ra);
    const b = box(rb);
    const alongX = a.x1 < b.x0 || b.x1 < a.x0;
    const [lo, hi] = alongX ? (a.x1 < b.x0 ? [a.x1, b.x0] : [b.x1, a.x0]) : a.y1 < b.y0 ? [a.y1, b.y0] : [b.y1, a.y0];
    const p0 = alongX ? Math.max(a.y0, b.y0) : Math.max(a.x0, b.x0);
    const p1 = alongX ? Math.min(a.y1, b.y1) : Math.min(a.x1, b.x1);
    if (p1 - p0 < 8) return null;
    return alongX ? [(lo + hi) / 2, (p0 + p1) / 2] : [(p0 + p1) / 2, (lo + hi) / 2];
  };
  // The loop crosses each gap at its middle, and each roof halfway between the two gaps it joins (kept 5 m in from
  // the walls), so it runs as a smooth ring rather than zig-zagging in and out.
  const gaps = loopT.map((t, i) => gap(t.outline, loopT[(i + 1) % loopT.length].outline));
  const clampIn = (r: Ring, [x, y]: P): P => {
    const b = box(r);
    return [Math.max(b.x0 + 5, Math.min(b.x1 - 5, x)), Math.max(b.y0 + 5, Math.min(b.y1 - 5, y))];
  };
  const loopPt = loopT.map((t, i) => {
    const a = gaps[(i + loopT.length - 1) % loopT.length];
    const b = gaps[i];
    return a && b ? clampIn(t.outline, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]) : roofPt(t.outline);
  });
  const way: P[] = [];
  loopT.forEach((_, i) => {
    way.push(loopPt[i]);
    if (gaps[i]) way.push(gaps[i]!);
  });
  const onLoop = (id: string) => loopPt[SKY_LOOP.indexOf(id)];
  const spur = ([from, to]: string[], end: P): P[] => {
    const a = byId.get(from)!.outline;
    const b = byId.get(to)!.outline;
    const g = gap(a, b);
    return g ? [onLoop(from), g, end] : [onLoop(from), end];
  };
  const podAt = centre(byId.get(SKY_POD[1])!.outline);
  const amphiAt = centre(byId.get(SKY_AMPHI[1])!.outline);
  const paths = [makePath(way, true), makePath(spur(SKY_POD, podAt), false), makePath(spur(SKY_AMPHI, amphiAt), false)];

  const parts: Part[] = [];
  const slab: Slab[] = [];
  const deck: number[] = [];
  const fascia: number[] = [];
  const hedgeTop: number[] = [];
  const hedgeSide: number[] = [];
  const glow: number[] = [];
  for (const p of paths) {
    // Over a gap the deck arches up (up to 1.6 m) and its fascia deepens towards the towers, like a haunched beam.
    const n = p.pts.length;
    const on = p.pts.map(([x, y]) => towers.some((t) => inside(t.outline, x, y)));
    const lift = new Array<number>(n).fill(0);
    const depth = new Array<number>(n).fill(0);
    for (let i = 0; i < n; ) {
      if (on[i]) {
        i++;
        continue;
      }
      let j = i;
      while (j < n && !on[j]) j++;
      const len = j - i;
      for (let k = i; k < j; k++) {
        const f = Math.sin((Math.PI * (k - i + 0.5)) / len);
        lift[k] = Math.min(1.6, len * 0.06) * f;
        depth[k] = 1.1 + 1.3 * (1 - f);
      }
      i = j;
    }
    const top = (i: number) => Z + lift[i];
    const bot = (i: number) => (on[i] ? H + 0.5 : top(i) - depth[i]);
    const half = WALK_W / 2;
    band(deck, p, -half, half, top, bot, { top: true });
    band(fascia, p, -half, half, top, bot, { sides: true, under: true });
    // Planters along both edges, inside the balustrade.
    for (const sg of [-1, 1]) {
      const [s0, s1] = sg < 0 ? [-half + 0.25, -half + 1.1] : [half - 1.1, half - 0.25];
      band(hedgeTop, p, s0, s1, (i) => top(i) + 0.5, top, { top: true });
      band(hedgeSide, p, s0, s1, (i) => top(i) + 0.5, top, { sides: true });
    }
    // At Night the walking surface glows amber, and a light line runs along each fascia.
    band(glow, p, -half + 1.25, half - 1.25, (i) => top(i) + 0.03, top, { top: true });
    band(glow, p, -half - 0.03, half + 0.03, (i) => top(i) - 0.12, (i) => top(i) - 0.3, { sides: true });
    // Shrubs on the planters, alternating sides; glass balustrade and handrail in 3 m panels.
    for (let i = 2; i < n - 2; i += 3) {
      const sg = Math.floor(i / 3) % 2 ? 1 : -1;
      const [x, y] = p.pts[i];
      const [sx, sy] = p.side[i];
      const r = 0.55 + ((i * 7) % 5) * 0.08;
      parts.push({ shape: { ell: [r, r, r * 0.8] }, at: [x + sx * sg * (half - 0.68), y + sy * sg * (half - 0.68), top(i) + 0.5 + r * 0.55], color: HEDGE[i % 3] });
    }
    for (let i = 0; i + 3 < n; i += 3) {
      const [ax, ay] = p.pts[i];
      const [bx, by] = p.pts[i + 3];
      const len = Math.hypot(bx - ax, by - ay);
      const yaw = (Math.atan2(by - ay, bx - ax) * 180) / Math.PI;
      const [sx, sy] = p.side[i + 1];
      const z = (top(i) + top(i + 3)) / 2;
      for (const sg of [-1, 1]) {
        const [mx, my] = [(ax + bx) / 2 + sx * sg * (half - 0.08), (ay + by) / 2 + sy * sg * (half - 0.08)];
        parts.push({ shape: { box: [len, 0.05, 1.1] }, at: [mx, my, z + 0.6], yaw, color: 'rgba(190,228,238,0.35)' });
        parts.push({ shape: { box: [len, 0.09, 0.09] }, at: [mx, my, z + 1.18], yaw, color: '#9aa1a6' });
      }
    }
  }
  parts.push({ shape: { tri: deck }, at: [0, 0, 0], color: PAVING });
  parts.push({ shape: { tri: fascia }, at: [0, 0, 0], color: FASCIA });
  parts.push({ shape: { tri: hedgeTop }, at: [0, 0, 0], color: '#5d8a44' });
  parts.push({ shape: { tri: hedgeSide }, at: [0, 0, 0], color: '#a39886' });

  // Round garden plazas where the spurs leave the loop, and a garden pod at the west end: paving, a raised lawn
  // island with a tree, and a lit ring round the island at Night.
  const keep: [number, number, number][] = [];
  const plaza = ([cx, cy]: P, r: number) => {
    slab.push({ outline: circle(cx, cy, r), from: H + 0.5, height: Z + 0.08, color: PAVING });
    slab.push({ outline: circle(cx, cy, r * 0.5), from: Z, height: Z + 0.55, color: '#5d8a44' });
    parts.push({ shape: { cyl: { length: 2.6, top: 0.18, bottom: 0.25, slices: 8 } }, at: [cx, cy, Z + 0.55 + 1.3], color: '#7a5e44' });
    parts.push({ shape: { ell: [r * 0.36, r * 0.36, r * 0.3] }, at: [cx, cy, Z + 0.55 + 2.6 + r * 0.12], color: HEDGE[1] });
    annulus(glow, cx, cy, r * 0.5 + 0.1, r * 0.5 + 0.4, Z + 0.1);
    keep.push([cx, cy, r + 1]);
  };
  plaza(onLoop(SKY_POD[0]), 6.5);
  plaza(onLoop(SKY_AMPHI[0]), 6.5);
  plaza(podAt, 8);

  // Amphitheatre at the east end: a round stage where the path arrives and four tiers of seats in a half ring beyond it,
  // facing back along the path. Each tier's front edge is lit at Night (the arcs in the night render).
  {
    const amphi = paths[2];
    const k = amphi.pts.length;
    const [ex, ey] = amphi.pts[k - 1];
    const [px, py] = amphi.pts[Math.max(0, k - 6)];
    const a = Math.atan2(ey - py, ex - px); // direction of arrival: the seats lie ahead
    slab.push({ outline: circle(ex, ey, 4.3), from: H + 0.5, height: Z + 0.25, color: '#cbbfa9' });
    for (let t = 0; t < 4; t++) {
      const r0 = 4.6 + t * 2;
      const r1 = r0 + 2;
      const zt = Z + 0.45 * (t + 1);
      const arc = (r: number, rev: boolean) =>
        Array.from({ length: 21 }, (_, i): P => {
          const u = a - Math.PI / 2 + (Math.PI * (rev ? 20 - i : i)) / 20;
          return [ex + r * Math.cos(u), ey + r * Math.sin(u)];
        });
      slab.push({ outline: [...arc(r1, false), ...arc(r0, true)], from: H + 0.5, height: zt, color: t % 2 ? '#d9cfbd' : '#e6dccb' });
      annulus(glow, ex, ey, r0, r0 + 0.18, zt + 0.02, a - Math.PI / 2, a + Math.PI / 2, 24);
    }
    keep.push([ex, ey, 13.5]);
  }
  parts.push({ shape: { tri: glow }, at: [0, 0, 0], color: AMBER, night: true });

  const samples = paths.flatMap((p) => p.pts);
  /** Distance from (x, y) to the nearest part of the walk (path edge, plaza or amphitheatre). */
  const distance = (x: number, y: number) => {
    let d = Infinity;
    for (const [px, py] of samples) d = Math.min(d, Math.hypot(x - px, y - py) - WALK_W / 2);
    for (const [cx, cy, r] of keep) d = Math.min(d, Math.hypot(x - cx, y - cy) - r);
    return d;
  };
  // Samples of the walk that are off the roofs (the bridges), for the side terraces to keep clear of.
  const bridges = paths.flatMap((p) => p.pts.filter(([x, y]) => !towers.some((t) => inside(t.outline, x, y))));
  return { parts, slab, distance, clear: (x: number, y: number, r: number) => distance(x, y) > r + 1, court, bridges };
}

/**
 * Vaisakhi Sky Park's semicircular terraces: drums cantilevered off a tower wall over its top storeys, as in the
 * developer's daytime render. Each has a curved balcony on every floor, curved glazing, a stepped corbel under it and a
 * planted terrace with a glass rail on top. The loop towers carry theirs on the courtyard side, the two end towers on
 * their outer wall; a terrace that would touch another tower or a bridge slides along the wall, then tries the tower's
 * next-best wall, or is left out. Radius, storeys and details are invented; which walls is chosen by that rule, not read from a plan.
 */
const POD_R = 7;
const POD_STOREYS = 6;

function skyPods(
  towers: ApartmentsDoc['complexes'][number]['towers'],
  walk: { court: P; bridges: P[] },
  c: Palette,
  parts: Part[],
  slab: Slab[],
  glass: number[],
  lit: number[],
) {
  const loop = new Set(SKY_LOOP);
  for (const [k, t] of towers.entries()) {
    const ring = t.outline;
    const n = ring.length;
    let area = 0;
    for (let i = 0; i < n; i++) area += ring[i][0] * ring[(i + 1) % n][1] - ring[(i + 1) % n][0] * ring[i][1];
    const sign = area > 0 ? 1 : -1;
    const [cx, cy] = centre(ring);
    let dx = walk.court[0] - cx;
    let dy = walk.court[1] - cy;
    const dl = Math.hypot(dx, dy) || 1;
    [dx, dy] = loop.has(t.osm) ? [dx / dl, dy / dl] : [-dx / dl, -dy / dl];
    // Walls long enough, best facing first.
    const walls = ring
      .map((a, i) => {
        const b = ring[(i + 1) % n];
        const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
        const u: P = [(b[0] - a[0]) / L, (b[1] - a[1]) / L];
        const nn: P = [u[1] * sign, -u[0] * sign];
        return { m: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] as P, u, nn, L, score: nn[0] * dx + nn[1] * dy };
      })
      .filter((w) => w.L >= 2 * POD_R + 4)
      .sort((a, b) => b.score - a.score);
    const others = towers.filter((o) => o !== t).map((o) => offset(o.outline, 2));
    const pt = (w: (typeof walls)[number], r: number, th: number, out = 0): P => [
      w.m[0] + w.u[0] * r * Math.cos(th) + w.nn[0] * (r * Math.sin(th) + out),
      w.m[1] + w.u[1] * r * Math.cos(th) + w.nn[1] * (r * Math.sin(th) + out),
    ];
    const fits = (w: (typeof walls)[number]) => {
      for (let i = 0; i <= 12; i++) {
        for (const f of [0.5, 1]) {
          const [x, y] = pt(w, POD_R * f + 1, (Math.PI * i) / 12);
          if (others.some((o) => inside(o, x, y))) return false;
          if (walk.bridges.some(([bx, by]) => Math.hypot(bx - x, by - y) < WALK_W / 2 + 1.5)) return false;
        }
      }
      return true;
    };
    // Centred on the wall if it fits there, else slid along it (4 m steps) away from a bridge or neighbour.
    const slid = walls
      .slice(0, 2)
      .filter((q) => q.score > -0.2)
      .flatMap((q) => [0, 4, -4, 8, -8, 12, -12].filter((o) => Math.abs(o) <= q.L / 2 - POD_R - 1.5).map((o) => ({ ...q, m: [q.m[0] + q.u[0] * o, q.m[1] + q.u[1] * o] as P })));
    const w = slid.find(fits);
    if (!w) continue;
    const H = t.levels * STOREY;
    const z0 = (t.levels - POD_STOREYS) * STOREY;
    const half = (r: number, back = 0.4, steps = 24): Ring => [
      ...Array.from({ length: steps + 1 }, (_, i) => pt(w, r, (Math.PI * i) / steps)),
      pt(w, r, Math.PI, -back),
      pt(w, r, 0, -back),
    ];
    // The drum, its floor balconies and the corbel under it.
    slab.push({ outline: half(POD_R), from: z0, height: H, color: c.body });
    for (let i = 0; i <= POD_STOREYS; i++) {
      const z = z0 + i * STOREY;
      slab.push({ outline: half(POD_R + 0.9), from: z - 0.28, height: z, color: c.crown });
    }
    slab.push({ outline: half(POD_R * 0.7), from: z0 - 1.6, height: z0, color: c.crown });
    slab.push({ outline: half(POD_R * 0.4), from: z0 - 3.2, height: z0 - 1.6, color: c.base });
    // Curved glazing between the balconies, some of it lit at Night.
    const segs = 16;
    for (let i = 0; i < POD_STOREYS; i++) {
      const z = z0 + i * STOREY;
      for (let j = 0; j < segs; j++) {
        const [x0, y0] = pt(w, POD_R + 0.06, (Math.PI * j) / segs);
        const [x1, y1] = pt(w, POD_R + 0.06, (Math.PI * (j + 0.8)) / segs);
        pane(glass, x0, y0, x1, y1, z + 0.6, z + 2.6);
        const h = Math.sin(i * 12.9898 + j * 78.233 + k * 3.1) * 43758.5453;
        if (h - Math.floor(h) < 0.4) {
          const [lx0, ly0] = pt(w, POD_R + 0.12, (Math.PI * j) / segs);
          const [lx1, ly1] = pt(w, POD_R + 0.12, (Math.PI * (j + 0.8)) / segs);
          pane(lit, lx0, ly0, lx1, ly1, z + 0.7, z + 2.5);
        }
      }
    }
    // The terrace on top: a kerb, a lawn, shrubs along the edge, a tree, a glass rail and, at Night, a lit edge.
    slab.push({ outline: half(POD_R + 0.3), from: H, height: H + 0.3, color: c.crown });
    slab.push({ outline: half(POD_R - 0.6), from: H + 0.3, height: H + 0.5, color: '#5d8a44' });
    for (let j = 0; j < segs; j++) {
      const [ax, ay] = pt(w, POD_R + 0.15, (Math.PI * j) / segs);
      const [bx, by] = pt(w, POD_R + 0.15, (Math.PI * (j + 1)) / segs);
      const len = Math.hypot(bx - ax, by - ay);
      const yaw = (Math.atan2(by - ay, bx - ax) * 180) / Math.PI;
      parts.push({ shape: { box: [len, 0.05, 1.1] }, at: [(ax + bx) / 2, (ay + by) / 2, H + 0.85], yaw, color: 'rgba(190,228,238,0.35)' });
      parts.push({ shape: { box: [len, 0.09, 0.09] }, at: [(ax + bx) / 2, (ay + by) / 2, H + 1.42], yaw, color: '#9aa1a6' });
      if (j % 2 === 0) {
        const [sx, sy] = pt(w, POD_R - 1.2, (Math.PI * (j + 0.5)) / segs);
        parts.push({ shape: { ell: [0.7, 0.7, 0.55] }, at: [sx, sy, H + 0.85], color: HEDGE[j % 3] });
      }
    }
    const [tx, ty] = pt(w, POD_R * 0.45, Math.PI / 2);
    parts.push({ shape: { cyl: { length: 2.4, top: 0.15, bottom: 0.22, slices: 8 } }, at: [tx, ty, H + 0.5 + 1.2], color: '#7a5e44' });
    parts.push({ shape: { ell: [1.9, 1.9, 1.6] }, at: [tx, ty, H + 0.5 + 3.2], color: HEDGE[1] });
    const glow: number[] = [];
    for (let j = 0; j < segs; j++) {
      const a = pt(w, POD_R - 0.6, (Math.PI * j) / segs);
      const b = pt(w, POD_R - 0.6, (Math.PI * (j + 1)) / segs);
      const a2 = pt(w, POD_R - 0.3, (Math.PI * j) / segs);
      const b2 = pt(w, POD_R - 0.3, (Math.PI * (j + 1)) / segs);
      const z = H + 0.32;
      glow.push(a[0], a[1], z, a2[0], a2[1], z, b2[0], b2[1], z, a[0], a[1], z, b2[0], b2[1], z, b[0], b[1], z);
    }
    parts.push({ shape: { tri: glow }, at: [0, 0, 0], color: AMBER, night: true });
  }
}
