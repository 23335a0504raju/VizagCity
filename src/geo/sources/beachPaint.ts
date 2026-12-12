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
const DRY: RGB = [242, 224, 174];
const WET: RGB = [208, 186, 138];
/** The film of water right at the edge. */
const SHEEN: RGB = [214, 205, 170];
/** Sand is fully wet up to the first distance (m) from the coast, and dry beyond the second. */
const WET_TO = 7;
const DRY_FROM = 14;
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
export function paintSea(ctx: CanvasRenderingContext2D, dist: Float32Array) {
  const { canvas, ctx: c } = scratch(N, N);
  const img = c.createImageData(N, N);
  for (let k = 0; k < dist.length; k++) {
    const d = dist[k];
    let s = 1;
    while (s < SEA_STOPS.length - 1 && d > SEA_STOPS[s][0]) s++;
    const [d0, a] = SEA_STOPS[s - 1];
    const [d1, b] = SEA_STOPS[s];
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
  const grain = visible(0.7, mpp);
  const clumps = visible(3, mpp);
  const mottle = visible(18, mpp);
  const ripple = visible(1, mpp);
  const line = visible(2.5, mpp);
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
      const dry = smooth(WET_TO, DRY_FROM, reach);
      const sheen = 1 - smooth(0.5, 3, reach);
      let r = WET[0] + (DRY[0] - WET[0]) * dry;
      let g = WET[1] + (DRY[1] - WET[1]) * dry;
      let b = WET[2] + (DRY[2] - WET[2]) * dry;
      r += (SHEEN[0] - r) * sheen;
      g += (SHEEN[1] - g) * sheen;
      b += (SHEEN[2] - b) * sheen;

      let light = 0;
      if (grain) light += noise(x, y, 0.7) * 7 * grain;
      if (clumps) light += noise(x, y, 3) * 4 * clumps;
      if (mottle) light += noise(x, y, 18) * 4 * mottle;
      // Ripples run along the shore on the dry sand.
      if (ripple && dry > 0.5) light += Math.sin((d / 3.2) * 2 * Math.PI + noise(x, y, 9) * 3) * 3 * ripple * (dry * 2 - 1);
      // The tide line: a thin broken band of darker debris above the wet sand.
      if (line) {
        const off = Math.abs(reach - TIDE_LINE);
        if (off < 1.2) light -= (1 - off / 1.2) * 22 * line * smooth(-0.2, 0.5, noise(x, y, 4));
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
