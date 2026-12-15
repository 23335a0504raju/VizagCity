import type { LanduseIndex, Poly } from './landuse';

/**
 * The shore on the drawn map: sea colour and beaches, both shaded by distance from the OSM coastline.
 * The sea lightens smoothly towards the shore (decoration, not depth data). Beaches get a darker wet-sand
 * band along the water, grain, faint ripples and a broken tide line. All noise is anchored to the ground, so
 * it runs unbroken across tiles and zoom levels.
 */

const TILE = 256;
/** Points per side of the coast-distance lattice (every 4 px). */
const N = 65;
/** Distance from the coast (m) beyond which the sea is one colour. */
export const COAST_MAX = 420;
/**
 * OSM beach polygons often stop a little short of the coastline. Land this close (m) to both the coast and a
 * beach is painted as sand too, so no strip of bare ground is left between the two.
 */
const BEACH_REACH = 45;

type RGB = [number, number, number];
const SEA_STOPS: [number, RGB][] = [
  [0, [207, 229, 215]],
  [10, [199, 229, 220]],
  [36, [190, 224, 218]],
  [80, [177, 217, 215]],
  [150, [165, 209, 211]],
  [260, [156, 203, 208]],
  [COAST_MAX, [150, 199, 204]],
];
/** Sand, from the water up the beach: soaked, damp, dry (bleached by the sun), and the warmer backshore. */
const WET: RGB = [172, 144, 100];
const DAMP: RGB = [212, 189, 140];
const DRY: RGB = [239, 223, 177];
const BACK: RGB = [224, 199, 147];
const WINDBLOWN: RGB = [246, 235, 198];
/** The film of water right at the edge. */
const SHEEN: RGB = [214, 205, 170];
const TIDE_LINE = 15;

const MX = 111_320 * Math.cos((17.73 * Math.PI) / 180);
const MY = 110_650;

export interface Tile {
  west: number;
  south: number;
  east: number;
  north: number;
}

/** Metres to the coastline on an N×N lattice over the tile (north to south, west to east), up to COAST_MAX. */
export function coastLattice(lu: LanduseIndex, t: Tile): Float32Array {
  return lu.coastDistance(t.west, t.south, t.east, t.north, N, N, COAST_MAX);
}

function scratch(width: number, height: number) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return { canvas, ctx: canvas.getContext('2d', { willReadFrequently: true })! };
}

/** Fills the current clip (the sea polygon) with the sea colour, lightening towards the shore. */
export function paintSea(ctx: CanvasRenderingContext2D, dist: Float32Array, tone: (c: RGB) => RGB = (c) => c) {
  const stops = SEA_STOPS.map(([d, c]) => [d, tone(c)] as [number, RGB]);
  const { canvas, ctx: c } = scratch(N, N);
  const img = c.createImageData(N, N);
  for (let k = 0; k < dist.length; k++) {
    const d = dist[k];
    let s = 1;
    while (s < stops.length - 1 && d > stops[s][0]) s++;
    const [d0, a] = stops[s - 1];
    const [d1, b] = stops[s];
    const f = Math.min(1, Math.max(0, (d - d0) / (d1 - d0)));
    img.data[k * 4] = a[0] + (b[0] - a[0]) * f;
    img.data[k * 4 + 1] = a[1] + (b[1] - a[1]) * f;
    img.data[k * 4 + 2] = a[2] + (b[2] - a[2]) * f;
    img.data[k * 4 + 3] = 255;
  }
  c.putImageData(img, 0, 0);
  // Lattice points sit on the tile's edges, so the image overhangs by half a cell on each side.
  const cell = TILE / (N - 1);
  ctx.drawImage(canvas, -cell / 2, -cell / 2, TILE + cell, TILE + cell);
}

function hash(x: number, y: number): number {
  let h = Math.imul(x, 0x27d4eb2d) ^ Math.imul(y, 0x165667b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
}

/** Smooth value noise in -1…1 at ground position (x, y) metres, with features `size` metres across. */
function noise(x: number, y: number, size: number): number {
  const fx = x / size;
  const fy = y / size;
  const ix = Math.floor(fx);
  const iy = Math.floor(fy);
  let tx = fx - ix;
  let ty = fy - iy;
  tx *= tx * (3 - 2 * tx);
  ty *= ty * (3 - 2 * ty);
  const a = hash(ix, iy) + (hash(ix + 1, iy) - hash(ix, iy)) * tx;
  const b = hash(ix, iy + 1) + (hash(ix + 1, iy + 1) - hash(ix, iy + 1)) * tx;
  return (a + (b - a) * ty) * 2 - 1;
}

/** 1 while a detail of `size` metres is comfortably wider than a pixel, fading to 0 before it would alias. */
const visible = (size: number, metresPerPx: number) => Math.min(1, Math.max(0, size / metresPerPx - 1));

const smooth = (a: number, b: number, v: number) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/**
 * Paints the beaches near the tile. `sea` traces the sea polygons (to keep the sand off the water), and
 * `dist` is the tile's coast lattice.
 */
export function paintBeaches(
  ctx: CanvasRenderingContext2D,
  t: Tile,
  beaches: Poly[],
  sea: Poly[],
  dist: Float32Array,
) {
  const sx = TILE / (t.east - t.west);
  const sy = TILE / (t.north - t.south);
  const mpp = ((t.east - t.west) * MX) / TILE;

  // Mask: red inside a beach polygon; blue around one, on land (kept below only where near the coast).
  const mask = scratch(TILE, TILE).ctx;
  const trace = (polys: Poly[]) => {
    mask.beginPath();
    for (const p of polys) {
      for (const ring of p.rings) {
        mask.moveTo((ring[0] - t.west) * sx, (t.north - ring[1]) * sy);
        for (let k = 2; k < ring.length; k += 2) mask.lineTo((ring[k] - t.west) * sx, (t.north - ring[k + 1]) * sy);
        mask.closePath();
      }
    }
  };
  trace(beaches);
  mask.lineJoin = 'round';
  mask.strokeStyle = '#00f';
  mask.lineWidth = (2 * BEACH_REACH) / mpp;
  mask.stroke();
  if (sea.length) {
    mask.globalCompositeOperation = 'destination-out';
    trace(sea);
    mask.fill('evenodd');
    mask.globalCompositeOperation = 'source-over';
  }
  trace(beaches);
  mask.fillStyle = '#f00';
  mask.fill('evenodd');

  const m = mask.getImageData(0, 0, TILE, TILE).data;
  const out = scratch(TILE, TILE);
  const img = out.ctx.createImageData(TILE, TILE);
  const data = img.data;
  const fine = visible(0.3, mpp);
  const grain = visible(0.7, mpp);
  const flecks = visible(0.45, mpp);
  const clumps = visible(3, mpp);
  const dunes = visible(11, mpp);
  const ripple = visible(1, mpp);
  const line = visible(2.5, mpp);
  // Close-up only (the camera is within about 100 m): ripple marks and the texture of the grains themselves.
  const rills = visible(0.5, mpp);
  const micro = visible(0.16, mpp);
  const fineGrain = visible(0.09, mpp);
  const cell = TILE / (N - 1);
  let any = false;
  for (let py = 0; py < TILE; py++) {
    const y = (t.north - (py + 0.5) / sy) * MY;
    const fy = (py + 0.5) / cell;
    const j = Math.min(N - 2, Math.floor(fy));
    const ty = fy - j;
    for (let px = 0; px < TILE; px++) {
      const o = (py * TILE + px) * 4;
      const alpha = m[o + 3];
      if (!alpha) continue;
      const fx = (px + 0.5) / cell;
      const i = Math.min(N - 2, Math.floor(fx));
      const tx = fx - i;
      const k = j * N + i;
      const d =
        (dist[k] * (1 - tx) + dist[k + 1] * tx) * (1 - ty) + (dist[k + N] * (1 - tx) + dist[k + N + 1] * tx) * ty;
      // Outside the polygon itself, only the gap down to the coastline is filled.
      if (m[o] < 128 && d > BEACH_REACH) continue;
      any = true;
      const x = (t.west + (px + 0.5) / sx) * MX;

      // The wet edge wanders a little, as the last waves leave it.
      const reach = d + noise(x, y, 22) * 2.5 + noise(x, y, 6) * 1;
      // Backshore: patchier and warmer the further it is from the water.
      const back = smooth(50, 150, d);
      let r = WET[0], g = WET[1], b = WET[2];
      const mix = (c: RGB, k: number) => {
        r += (c[0] - r) * k;
        g += (c[1] - g) * k;
        b += (c[2] - b) * k;
      };
      mix(DAMP, smooth(2, 9, reach));
      mix(DRY, smooth(9, 26, reach));
      const dry = smooth(9, 18, reach);
      if (back > 0) {
        mix(BACK, back * smooth(-0.3, 0.45, noise(x, y, 55)));
        mix(WINDBLOWN, back * 0.55 * smooth(0.3, 0.8, noise(x + 500, y, 34)));
      }
      mix(SHEEN, 1 - smooth(0.5, 3, reach));

      // Soft dunes: shade the ground as if lit from the north-west.
      let light = 0;
      if (dunes) {
        const h0 = noise(x, y, 32) + 0.5 * noise(x, y, 11);
        const h1 = noise(x - 2.2, y + 2.2, 32) + 0.5 * noise(x - 2.2, y + 2.2, 11);
        light += (h1 - h0) * 9 * dunes;
      }
      if (clumps) light += noise(x, y, 3) * 3 * clumps;
      if (grain) light += noise(x, y, 0.7) * 5 * grain;
      if (fine) light += (hash(Math.floor(x / 0.3), Math.floor(y / 0.3)) - 0.5) * 9 * fine;
      // Wind ripples: crescent-shaped crests in patches on the dry sand, not an even stripe pattern.
      if (ripple && dry > 0.5) {
        const patch = smooth(-0.1, 0.5, noise(x, y, 40)) * smooth(12, 30, reach) * (1 - 0.4 * back);
        if (patch > 0) {
          const warp = noise(x, y, 14) * 4 + noise(x, y, 5) * 1.3;
          light += Math.sin(((d + warp) / 2.4) * 2 * Math.PI) * 3.4 * ripple * patch;
        }
      }
      // Ripple marks left by the water on soaked and damp sand: fine, close, running along the shore.
      if (rills && reach > 0.5 && reach < 16) {
        const patch = smooth(-0.4, 0.3, noise(x + 90, y, 9)) * (1 - smooth(8, 16, reach));
        if (patch > 0) {
          const warp = noise(x, y, 3.5) * 0.35 + noise(x, y, 1.2) * 0.08;
          light += Math.sin(((d + warp) / 0.42) * 2 * Math.PI) * 3.2 * rills * patch;
        }
      }
      // Tiny wind ripples across the dry sand, in patches.
      if (micro && dry > 0.5) {
        const patch = smooth(0, 0.6, noise(x + 33, y - 17, 5)) * (1 - 0.5 * back);
        if (patch > 0) {
          const warp = noise(x, y, 2.2) * 0.22;
          light += Math.sin(((d + warp) / 0.27) * 2 * Math.PI) * 1.9 * micro * patch;
        }
      }
      if (micro) light += noise(x, y, 0.2) * 2.6 * micro;
      if (fineGrain) light += (hash(Math.floor(x / 0.08), Math.floor(y / 0.08)) - 0.5) * 8 * fineGrain;
      // The tide line: a thin broken band of darker debris above the wet sand.
      if (line) {
        const off = Math.abs(reach - TIDE_LINE);
        if (off < 1.4) light -= (1 - off / 1.4) * 20 * line * smooth(-0.2, 0.5, noise(x, y, 4));
      }
      // Shells, pebbles and weed: sparse dark and pale flecks, most of them near the tide line.
      if (flecks) {
        // One possible speck per 1.2 m cell, at a random spot in it, about 0.3 m across.
        const cx = Math.floor(x / 1.2);
        const cy = Math.floor(y / 1.2);
        const h = hash(cx, cy);
        const near = 1 - smooth(0, 6, Math.abs(reach - TIDE_LINE));
        const dark = h > 0.9 - 0.08 * near;
        if (dark || h < 0.04) {
          const dx = x - (cx + hash(cx + 7, cy)) * 1.2;
          const dy = y - (cy + hash(cx, cy + 7)) * 1.2;
          if (dx * dx + dy * dy < 0.022) light += (dark ? -26 : 16) * flecks;
        }
      }
      data[o] = r + light;
      data[o + 1] = g + light;
      data[o + 2] = b + light;
      data[o + 3] = alpha;
    }
  }
  if (!any) return;
  out.ctx.putImageData(img, 0, 0);
  ctx.globalAlpha = 0.97;
  ctx.drawImage(out.canvas, 0, 0);
  ctx.globalAlpha = 1;
}

const BUNKER: RGB = [243, 233, 196];
const BUNKER_LIP = 'rgba(128, 100, 56, 0.42)';

/**
 * A golf bunker (OSM golf=bunker): pale raked sand in a shallow bowl, so a darker lip inside its edge, and
 * from close up the faint lines of the rake. Position and outline are mapped; the sand tone, lip and rake
 * lines are decoration.
 */
export function paintBunker(ctx: CanvasRenderingContext2D, t: Tile, p: Poly) {
  const sx = TILE / (t.east - t.west);
  const sy = TILE / (t.north - t.south);
  const mpp = ((t.east - t.west) * MX) / TILE;
  ctx.save();
  ctx.globalAlpha = 1;
  ctx.beginPath();
  for (const ring of p.rings) {
    ctx.moveTo((ring[0] - t.west) * sx, (t.north - ring[1]) * sy);
    for (let k = 2; k < ring.length; k += 2) ctx.lineTo((ring[k] - t.west) * sx, (t.north - ring[k + 1]) * sy);
    ctx.closePath();
  }
  ctx.fillStyle = `rgb(${BUNKER.join(',')})`;
  ctx.fill('evenodd');
  ctx.clip('evenodd');
  // The bowl: a lip that is dark just inside the edge and fades towards the middle.
  ctx.lineJoin = 'round';
  ctx.strokeStyle = BUNKER_LIP;
  ctx.lineWidth = Math.max(1.2, 1.6 / mpp);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(128, 100, 56, 0.16)';
  ctx.lineWidth = Math.max(2.4, 3.6 / mpp);
  ctx.stroke();
  // Rake lines, in a direction that is fixed per bunker (from its position), only when they are a few pixels apart.
  const gap = 0.55;
  if (gap / mpp >= 3.5) {
    const a = hash(Math.round(p.west * 1e5), Math.round(p.south * 1e5)) * Math.PI;
    const ux = Math.cos(a);
    const uy = Math.sin(a);
    const reach = Math.hypot((p.east - p.west) * sx, (p.north - p.south) * sy);
    const cx = ((p.west + p.east) / 2 - t.west) * sx;
    const cy = (t.north - (p.south + p.north) / 2) * sy;
    const step = gap / mpp;
    ctx.beginPath();
    for (let o = -reach; o <= reach; o += step) {
      const bx = cx - uy * o;
      const by = cy + ux * o;
      ctx.moveTo(bx - ux * reach, by - uy * reach);
      ctx.lineTo(bx + ux * reach, by + uy * reach);
    }
    ctx.strokeStyle = 'rgba(150, 120, 70, 0.12)';
    ctx.lineWidth = Math.max(0.6, 0.12 / mpp);
    ctx.stroke();
  }
  ctx.restore();
}
