import { BufferGeometry, Float32BufferAttribute, Mesh, MeshStandardMaterial } from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';

/**
 * Builds a rock groyne with three.js and exports it as a binary glTF for Cesium to draw. The OSM outline
 * (man_made=breakwater, area=yes) is the only mapped fact: where it stands and how far it reaches. Its height,
 * the slope of its sides and the rock, the sand on top and the foam at its foot are decoration.
 *
 * The outline is taken as the toe of the mound. Height is a function of the distance inside it, so the sides
 * slope up and the top is flat; the part below the waterline is hidden by the terrain, which is flat sea
 * level there.
 */

export interface GroyneInput {
  id: number;
  /** [lon, lat] of the outline, not repeated at the end. */
  ring: [number, number][];
}

export interface GroyneModel {
  id: number;
  glb: ArrayBuffer;
  /** Origin of the model's east-north-up frame (the outline's centre). */
  lon: number;
  lat: number;
}

const MX = 111_320 * Math.cos((17.78 * Math.PI) / 180);
const MY = 110_650;

/** Crest height above sea level (m), and how fast the sides climb (m of height per m inland of the toe). */
const CREST = 2.3;
const CLIMB = 0.55;
/** Height of the toe, relative to sea level: below the water, so the waterline sits inside the outline. */
const TOE = -0.6;
/** Grid spacing (m) and the apron around the outline that is built (m). */
const CELL = 1.1;
const APRON = 3;
const FLOOR = -2;

type RGB = [number, number, number];
const ROCK: RGB = [166, 150, 132];
const ROCK_DARK: RGB = [118, 106, 94];
const WET: RGB = [96, 86, 76];
const SAND: RGB = [214, 196, 152];
const FOAM: RGB = [243, 247, 245];

function hash(x: number, y: number): number {
  let h = Math.imul(x, 0x27d4eb2d) ^ Math.imul(y, 0x165667b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
}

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

const smooth = (a: number, b: number, v: number) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Signed distance (m) from (x, y) to the polygon: positive inside, negative outside. */
function signedDistance(ring: [number, number][], x: number, y: number): number {
  let inside = false;
  let best = Infinity;
  for (let k = 0, j = ring.length - 1; k < ring.length; j = k, k++) {
    const [x1, y1] = ring[j];
    const [x2, y2] = ring[k];
    if (y1 > y !== y2 > y && x < ((x2 - x1) * (y - y1)) / (y2 - y1) + x1) inside = !inside;
    const ex = x2 - x1;
    const ey = y2 - y1;
    const t = Math.min(1, Math.max(0, ((x - x1) * ex + (y - y1) * ey) / (ex * ex + ey * ey || 1)));
    best = Math.min(best, Math.hypot(x - x1 - ex * t, y - y1 - ey * t));
  }
  return inside ? best : -best;
}

export async function buildGroyne(g: GroyneInput): Promise<GroyneModel> {
  const lon0 = g.ring.reduce((s, p) => s + p[0], 0) / g.ring.length;
  const lat0 = g.ring.reduce((s, p) => s + p[1], 0) / g.ring.length;
  const ring = g.ring.map(([lon, lat]) => [(lon - lon0) * MX, (lat - lat0) * MY] as [number, number]);
  const xs = ring.map((p) => p[0]);
  const ys = ring.map((p) => p[1]);
  const x0 = Math.floor((Math.min(...xs) - APRON) / CELL);
  const x1 = Math.ceil((Math.max(...xs) + APRON) / CELL);
  const y0 = Math.floor((Math.min(...ys) - APRON) / CELL);
  const y1 = Math.ceil((Math.max(...ys) + APRON) / CELL);
  const nx = x1 - x0 + 1;
  const ny = y1 - y0 + 1;

  // One vertex per grid point, nudged sideways a little so the rocks do not sit on a grid.
  const vx = new Float32Array(nx * ny);
  const vy = new Float32Array(nx * ny);
  const vz = new Float32Array(nx * ny);
  const col = new Float32Array(nx * ny * 3);
  const dist = new Float32Array(nx * ny);
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const k = j * nx + i;
      const gx = x0 + i;
      const gy = y0 + j;
      const x = gx * CELL + (hash(gx, gy) - 0.5) * 0.7 * CELL;
      const y = gy * CELL + (hash(gx + 31, gy - 17) - 0.5) * 0.7 * CELL;
      const d = signedDistance(ring, x, y);
      dist[k] = d;
      // Rocks: big lumps and small ones, strongest on the slope and the crest, none under water.
      const lump = noise(x, y, 5) * 0.4 + noise(x + 40, y, 2.2) * 0.38 + (hash(gx + 7, gy + 3) - 0.5) * 0.4;
      let z = Math.min(CREST, TOE + Math.max(d, -APRON) * CLIMB);
      const flat = smooth(CREST - 0.35, CREST, z);
      z += lump * (0.55 + 0.45 * flat) * smooth(-0.9, 0.2, z);
      z = Math.max(FLOOR, z);
      vx[k] = x;
      vy[k] = y;
      vz[k] = z;

      // Colour: dark wet rock at the waterline, foam on it in patches, grey rock above, sand on the crest.
      let c: RGB = [...ROCK];
      const mix = (t: RGB, a: number) => {
        c[0] += (t[0] - c[0]) * a;
        c[1] += (t[1] - c[1]) * a;
        c[2] += (t[2] - c[2]) * a;
      };
      mix(ROCK_DARK, 0.5 * smooth(0, 0.8, noise(x + 9, y + 5, 2.3) + 0.3));
      mix(WET, 0.9 * (1 - smooth(0.6, 1.3, z)));
      mix(SAND, 0.75 * smooth(CREST - 0.5, CREST + 0.1, z) * smooth(-0.2, 0.5, noise(x, y, 7)));
      // The terrain around the groyne stands about 0.3 m above sea level, so the foam sits a little above 0.
      const foam = (1 - smooth(0.5, 1.1, Math.abs(z - 0.45))) * smooth(-1.2, -0.1, noise(x + 3, y + 8, 2.4));
      mix(FOAM, foam);
      const shade = 1 + (hash(gx + 5, gy + 9) - 0.5) * 0.3 + noise(x, y, 1.6) * 0.08;
      col[k * 3] = Math.min(1, (c[0] * shade) / 255);
      col[k * 3 + 1] = Math.min(1, (c[1] * shade) / 255);
      col[k * 3 + 2] = Math.min(1, (c[2] * shade) / 255);
    }
  }

  // Two triangles per cell, for cells that touch the mound or its apron; flat-shaded.
  const pos: number[] = [];
  const colors: number[] = [];
  const push = (k: number) => {
    pos.push(vx[k], vy[k], vz[k]);
    colors.push(col[k * 3], col[k * 3 + 1], col[k * 3 + 2]);
  };
  for (let j = 0; j < ny - 1; j++) {
    for (let i = 0; i < nx - 1; i++) {
      const a = j * nx + i;
      const b = a + 1;
      const c = a + nx;
      const d = c + 1;
      if (Math.max(dist[a], dist[b], dist[c], dist[d]) < -APRON + 0.01 || Math.max(vz[a], vz[b], vz[c], vz[d]) <= FLOOR) continue;
      // Split the cell along the shorter diagonal in height, so ridges stay ridges.
      if (Math.abs(vz[a] - vz[d]) < Math.abs(vz[b] - vz[c])) {
        [a, b, c, b, d, c].forEach(push);
      } else {
        [a, b, d, a, d, c].forEach(push);
      }
    }
  }

  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(pos, 3));
  geometry.setAttribute('color', new Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  const mesh = new Mesh(geometry, new MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0 }));
  const glb = await new GLTFExporter().parseAsync(mesh, { binary: true });
  geometry.dispose();
  return { id: g.id, glb: glb as ArrayBuffer, lon: lon0, lat: lat0 };
}
