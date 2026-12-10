import { Credit, Event, GeographicTilingScheme, ImageryLayer, Rectangle, type ImageryProvider } from 'cesium';
import type { LocalDem } from '../../services/elevation/localDem';

/**
 * "Drawn map": the miniature-model ground. Each imagery tile is painted in the
 * browser at its own resolution, so coastlines and land-use edges stay crisp
 * at any zoom:
 * 1. relief: land tinted by height and hill-shaded from the Copernicus grid
 *    (sampled per tile, so shading is smooth rather than 30 m blocks);
 * 2. sea from the OpenStreetMap coastline (inside the study area) or from the
 *    DEM's 0 m line (outside it);
 * 3. land-use fills from OpenStreetMap (public/data/landuse, built by
 *    scripts/data/build_landuse.py), with soft edges at close range.
 * Nothing is fetched at runtime beyond the site's own files.
 */

const URL = `${import.meta.env.BASE_URL}data/landuse/vizag-landuse.json`;
const TILE = 256;

type RGB = [number, number, number];
const SEA: RGB = [150, 199, 204];
const SEA_EDGE = 'rgba(255,255,255,0.75)';
const SHORE_DARK = 'rgba(70,120,130,0.35)';

/** Fill colour and opacity of each land-use class (over the shaded relief). */
const FILL: Record<string, [string, number]> = {
  residential: ['#efe4d2', 0.75],
  commercial: ['#f0d8c6', 0.8],
  industrial: ['#ddd6cf', 0.8],
  institutional: ['#ecdcc0', 0.8],
  farmland: ['#e2e5b6', 0.7],
  aerodrome: ['#e4e2dc', 0.8],
  forest: ['#93b882', 0.85],
  scrub: ['#b7c993', 0.75],
  grass: ['#c6dc9e', 0.75],
  park: ['#a3cf8a', 0.9],
  cemetery: ['#bcd0a5', 0.85],
  pitch: ['#98cf84', 0.95],
  beach: ['#f2e0ae', 0.95],
  wetland: ['#b2d0c0', 0.85],
  water: ['#9cc9d3', 1],
  parking: ['#dedad4', 0.85],
  pier: ['#d3ccbf', 1],
};

const TINTS: [number, RGB][] = [
  [0, [239, 232, 216]],
  [40, [234, 227, 206]],
  [120, [222, 221, 192]],
  [300, [204, 210, 174]],
  [700, [186, 196, 156]],
  [1400, [214, 205, 180]],
];

function tint(h: number): RGB {
  for (let k = 1; k < TINTS.length; k++) {
    if (h <= TINTS[k][0]) {
      const [h0, c0] = TINTS[k - 1];
      const [h1, c1] = TINTS[k];
      const t = Math.max(0, (h - h0) / (h1 - h0));
      return [c0[0] + (c1[0] - c0[0]) * t, c0[1] + (c1[1] - c0[1]) * t, c0[2] + (c1[2] - c0[2]) * t];
    }
  }
  return TINTS[TINTS.length - 1][1];
}

interface Poly {
  cls: string;
  rings: Float64Array[]; // [lon, lat, lon, lat, ...]
  west: number;
  south: number;
  east: number;
  north: number;
}

interface LanduseData {
  classes: string[];
  polys: (number | number[])[][];
  osmTimestamp?: string;
}

const CELL = 0.01;

class LanduseIndex {
  readonly polys: Poly[] = [];
  private readonly grid = new Map<number, number[]>();
  /** Area where the sea comes from the OSM coastline (elsewhere: DEM 0 m line). */
  seaWest = Infinity;
  seaSouth = Infinity;
  seaEast = -Infinity;
  seaNorth = -Infinity;

  constructor(data: LanduseData) {
    for (const entry of data.polys) {
      const cls = data.classes[entry[0] as number];
      const rings = (entry.slice(1) as number[][]).map((r) => {
        const out = new Float64Array(r.length);
        let x = 0;
        let y = 0;
        for (let k = 0; k < r.length; k += 2) {
          x += r[k];
          y += r[k + 1];
          out[k] = x / 1e5;
          out[k + 1] = y / 1e5;
        }
        return out;
      });
      const o = rings[0];
      let west = Infinity, south = Infinity, east = -Infinity, north = -Infinity;
      for (let k = 0; k < o.length; k += 2) {
        west = Math.min(west, o[k]);
        east = Math.max(east, o[k]);
        south = Math.min(south, o[k + 1]);
        north = Math.max(north, o[k + 1]);
      }
      const idx = this.polys.push({ cls, rings, west, south, east, north }) - 1;
      if (cls === 'sea') {
        this.seaWest = Math.min(this.seaWest, west);
        this.seaEast = Math.max(this.seaEast, east);
        this.seaSouth = Math.min(this.seaSouth, south);
        this.seaNorth = Math.max(this.seaNorth, north);
      }
      for (let i = Math.floor(west / CELL); i <= Math.floor(east / CELL); i++) {
        for (let j = Math.floor(south / CELL); j <= Math.floor(north / CELL); j++) {
          const key = i * 100000 + j;
          const list = this.grid.get(key);
          if (list) list.push(idx);
          else this.grid.set(key, [idx]);
        }
      }
    }
  }

  /** Polygons overlapping the rectangle, in drawing order. */
  query(west: number, south: number, east: number, north: number): Poly[] {
    const seen = new Set<number>();
    for (let i = Math.floor(west / CELL); i <= Math.floor(east / CELL); i++) {
      for (let j = Math.floor(south / CELL); j <= Math.floor(north / CELL); j++) {
        for (const idx of this.grid.get(i * 100000 + j) ?? []) {
          const p = this.polys[idx];
          if (p.east >= west && p.west <= east && p.north >= south && p.south <= north) seen.add(idx);
        }
      }
    }
    return [...seen].sort((a, b) => a - b).map((k) => this.polys[k]);
  }

  seaFromData(lon: number, lat: number) {
    return lon >= this.seaWest && lon <= this.seaEast && lat >= this.seaSouth && lat <= this.seaNorth;
  }
}

class DrawnMapProvider {
  readonly tilingScheme = new GeographicTilingScheme();
  readonly tileWidth = TILE;
  readonly tileHeight = TILE;
  readonly minimumLevel = 0;
  readonly maximumLevel = 19;
  readonly tileDiscardPolicy = undefined;
  readonly errorEvent = new Event();
  readonly hasAlphaChannel = false;
  readonly proxy = undefined;
  readonly credit: Credit;
  readonly rectangle: Rectangle;

  constructor(
    private readonly dem: LocalDem,
    private readonly landuse: LanduseIndex | undefined,
    osmTimestamp: string | undefined,
  ) {
    const b = dem.bounds;
    this.rectangle = Rectangle.fromDegrees(b.west, b.south, b.east, b.north);
    this.credit = new Credit(
      `Drawn map: relief from Copernicus DEM GLO-30${landuse ? `; coastline and land use © OpenStreetMap contributors${osmTimestamp ? ` (${osmTimestamp.slice(0, 10)})` : ''}` : ''}`,
    );
  }

  getTileCredits() {
    return [];
  }

  pickFeatures() {
    return undefined;
  }

  requestImage(x: number, y: number, level: number): Promise<HTMLCanvasElement> {
    const r = this.tilingScheme.tileXYToRectangle(x, y, level);
    const deg = 180 / Math.PI;
    return Promise.resolve(this.paint(r.west * deg, r.south * deg, r.east * deg, r.north * deg));
  }

  private paint(west: number, south: number, east: number, north: number): HTMLCanvasElement {
    const canvas = document.createElement('canvas');
    canvas.width = TILE;
    canvas.height = TILE;
    const ctx = canvas.getContext('2d')!;
    this.paintRelief(ctx, west, south, east, north);
    if (this.landuse) this.paintLanduse(ctx, west, south, east, north);
    return canvas;
  }

  /** Height tint and hill shading, computed on a coarse lattice and interpolated per pixel. */
  private paintRelief(ctx: CanvasRenderingContext2D, west: number, south: number, east: number, north: number) {
    const dem = this.dem;
    const G = 33; // lattice points per side (every 8 px)
    const step = TILE / (G - 1);
    const heights = new Float32Array(G * G);
    const shades = new Float32Array(G * G);
    const midLat = (south + north) / 2;
    const N = dem.undulation((west + east) / 2, midLat);
    const d = 0.00025; // ~27 m: gradient over about one DEM cell, so shading looks the same at every zoom
    const mx = d * 111_320 * Math.cos((midLat * Math.PI) / 180);
    const my = d * 110_574;
    const az = (315 * Math.PI) / 180;
    const alt = (45 * Math.PI) / 180;
    const lx = Math.sin(az) * Math.cos(alt);
    const ly = Math.cos(az) * Math.cos(alt);
    const lz = Math.sin(alt);
    const H = (lon: number, lat: number) => (dem.ellipsoidal(lon, lat) ?? N) - N;
    for (let j = 0; j < G; j++) {
      const lat = north - ((north - south) * j) / (G - 1);
      for (let i = 0; i < G; i++) {
        const lon = west + ((east - west) * i) / (G - 1);
        const h = H(lon, lat);
        const gx = (H(lon + d, lat) - H(lon - d, lat)) / (2 * mx);
        const gy = (H(lon, lat + d) - H(lon, lat - d)) / (2 * my);
        const shade = (-gx * lx - gy * ly + lz) / Math.hypot(gx, gy, 1);
        heights[j * G + i] = h;
        shades[j * G + i] = Math.max(0.6, Math.min(1.1, 0.64 + (shade / lz) * 0.38));
      }
    }
    const lu = this.landuse;
    const img = ctx.createImageData(TILE, TILE);
    const data = img.data;
    for (let py = 0; py < TILE; py++) {
      const fy = py / step;
      const j0 = Math.min(G - 2, Math.floor(fy));
      const ty = fy - j0;
      const lat = north - ((north - south) * (py + 0.5)) / TILE;
      for (let px = 0; px < TILE; px++) {
        const fx = px / step;
        const i0 = Math.min(G - 2, Math.floor(fx));
        const tx = fx - i0;
        const k = j0 * G + i0;
        const lerp = (a: Float32Array) =>
          (a[k] * (1 - tx) + a[k + 1] * tx) * (1 - ty) + (a[k + G] * (1 - tx) + a[k + G + 1] * tx) * ty;
        const h = lerp(heights);
        const o = (py * TILE + px) * 4;
        const lon = west + ((east - west) * (px + 0.5)) / TILE;
        if (h < 0.8 && !(lu && lu.seaFromData(lon, lat))) {
          data[o] = SEA[0];
          data[o + 1] = SEA[1];
          data[o + 2] = SEA[2];
        } else {
          const s = lerp(shades);
          const [r, g, b] = tint(h);
          data[o] = Math.min(255, r * s);
          data[o + 1] = Math.min(255, g * s);
          data[o + 2] = Math.min(255, b * s);
        }
        data[o + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
  }

  private paintLanduse(ctx: CanvasRenderingContext2D, west: number, south: number, east: number, north: number) {
    const sx = TILE / (east - west);
    const sy = TILE / (north - south);
    const minArea = 1.5 / (sx * sy); // skip polygons smaller than ~1.5 px
    const metresPerPx = ((east - west) * 111_320) / TILE;
    const close = metresPerPx < 4;
    const trace = (p: Poly) => {
      ctx.beginPath();
      for (const ring of p.rings) {
        ctx.moveTo((ring[0] - west) * sx, (north - ring[1]) * sy);
        for (let k = 2; k < ring.length; k += 2) ctx.lineTo((ring[k] - west) * sx, (north - ring[k + 1]) * sy);
        ctx.closePath();
      }
    };
    const polys = this.landuse!.query(west, south, east, north);
    // Shaded land shows through the fills a little, so hills keep their relief.
    for (const p of polys) {
      if ((p.east - p.west) * (p.north - p.south) < minArea) continue;
      if (p.cls === 'sea') {
        trace(p);
        ctx.globalAlpha = 1;
        ctx.fillStyle = `rgb(${SEA.join(',')})`;
        ctx.fill('evenodd');
        if (metresPerPx < 20) {
          // Shoreline: a bright surf line with a soft darker band offshore.
          ctx.lineJoin = 'round';
          ctx.strokeStyle = SHORE_DARK;
          ctx.lineWidth = Math.max(2, 10 / metresPerPx);
          ctx.stroke();
          ctx.strokeStyle = SEA_EDGE;
          ctx.lineWidth = Math.max(1, 2.5 / metresPerPx);
          ctx.stroke();
        }
        continue;
      }
      const [colour, alpha] = FILL[p.cls] ?? ['#e8e0d0', 0.6];
      trace(p);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = colour;
      ctx.fill('evenodd');
      if (close && p.cls !== 'residential') {
        ctx.globalAlpha = 0.35;
        ctx.strokeStyle = '#7d7466';
        ctx.lineWidth = 1;
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
  }
}

/** Loads the land-use file (optional: without it the map is relief and DEM coastline only). */
export async function createDrawnMap(dem: LocalDem): Promise<ImageryLayer> {
  let index: LanduseIndex | undefined;
  let timestamp: string | undefined;
  try {
    const res = await fetch(URL);
    if (res.ok) {
      const data = (await res.json()) as LanduseData;
      index = new LanduseIndex(data);
      timestamp = data.osmTimestamp;
    }
  } catch (e) {
    console.warn('[vizag] land use unavailable', e);
  }
  const provider = new DrawnMapProvider(dem, index, timestamp) as unknown as ImageryProvider;
  return new ImageryLayer(provider);
}
