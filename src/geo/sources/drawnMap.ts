import { Credit, Event, GeographicTilingScheme, ImageryLayer, Rectangle, type ImageryProvider } from 'cesium';
import type { LocalDem } from '../../services/elevation/localDem';
import { coastLattice, paintBeaches, paintBunker, paintSea } from './beachPaint';
import { loadLanduse, type LanduseIndex, type Poly } from './landuse';
import { COVER_CREDIT, loadCover, type CoverIndex } from './cover';
import { loadRoads, type RoadsIndex } from './roadsData';

/**
 * "Drawn map": the miniature-model ground. Each imagery tile is painted in the
 * browser at its own resolution, so coastlines and land-use edges stay crisp
 * at any zoom:
 * 1. relief: land tinted by height and hill-shaded from the Copernicus grid
 *    (sampled per tile, so shading is smooth rather than 30 m blocks);
 * 2. sea from the OpenStreetMap coastline (inside the study area) or from the
 *    DEM's 0 m line (outside it);
 * 3. land cover (./cover.ts, ESA WorldCover) where OpenStreetMap maps no land use, then the land-use fills from
 *    OpenStreetMap (./landuse.ts), with soft edges at close range;
 * 4. the shore (./beachPaint.ts): stylised shallows that lighten towards the coast, beaches with wet sand,
 *    grain and ripples, and a lighter rim inside lakes;
 * 5. the OpenStreetMap roads (optional). Painting them into the tiles costs nothing per frame; draping
 *    26,000 roads as ground polylines cut the frame rate from about 53 to 16 fps.
 * Nothing is fetched at runtime beyond the site's own files.
 */

const TILE = 256;

/**
 * Road style per class (major, secondary, local, service, path): colour, a nominal width in metres (drawn at
 * least `minPx` wide), and the coarsest tile (metres per pixel) at which the class is drawn, so minor roads
 * appear only as the camera comes closer. Warm gold arterials and white streets, like painted roads on a model.
 */
const ROAD_STYLE: { colour: string; metres: number; minPx: number; maxMpp: number }[] = [
  { colour: 'rgba(232,178,79,0.92)', metres: 14, minPx: 1.6, maxMpp: Infinity },
  { colour: 'rgba(255,250,240,0.95)', metres: 10, minPx: 1.3, maxMpp: Infinity },
  { colour: 'rgba(255,255,255,0.85)', metres: 6, minPx: 0.9, maxMpp: 7 },
  { colour: 'rgba(255,255,255,0.4)', metres: 4, minPx: 0.8, maxMpp: 3.5 },
  { colour: 'rgba(122,154,106,0.75)', metres: 2, minPx: 0.8, maxMpp: 3 },
];
/** A soft darker edge under major and secondary roads at close range, so they read against pale ground. */
const ROAD_CASING = 'rgba(120,96,60,0.22)';

type RGB = [number, number, number];
const SEA: RGB = [150, 199, 204];
const SEA_EDGE = 'rgba(255,255,255,0.4)';
/** Lakes and reservoirs: a lighter rim inside the shore. */
const LAKE_RIM: [number, string][] = [
  [14, '#acd3d8'],
  [5, '#c2e0df'],
];

/** Fill colour and opacity of each land-use class (over the shaded relief). Sea and beaches: ./beachPaint.ts. */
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
  wetland: ['#b2d0c0', 0.85],
  water: ['#9cc9d3', 1],
  parking: ['#dedad4', 0.85],
  pier: ['#d3ccbf', 1],
};

/** Classes drawn over the beaches (they follow 'beach' in the land-use file's drawing order). */
const OVER_BEACH = new Set(['wetland', 'water', 'parking', 'pier']);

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

/** `tint` tabulated every 0.5 m from 0 to 1,400 m (below 0 it is the 0 m colour, above 1,400 m the top one). */
const TINT_STEP = 0.5;
const TINT_LUT = (() => {
  const n = Math.round(1400 / TINT_STEP) + 1;
  const lut = new Float32Array(n * 3);
  for (let k = 0; k < n; k++) {
    const [r, g, b] = tint(k * TINT_STEP);
    lut[k * 3] = r;
    lut[k * 3 + 1] = g;
    lut[k * 3 + 2] = b;
  }
  return lut;
})();
const TINT_MAX = TINT_LUT.length / 3 - 1;

/**
 * Tiles are painted on the main thread (a few ms to a few tens of ms each). Cesium asks for many at once when
 * the view changes, and painting them all inside one frame stalled zooming. Instead each request joins a queue
 * that is worked through between frames, PAINT_BUDGET_MS at a time, newest first (the tiles for where the
 * camera is now, rather than where it was a moment ago).
 */
const PAINT_BUDGET_MS = 8;
const paintJobs: (() => void)[] = [];
let paintPending = false;
const paintChannel = new MessageChannel();
paintChannel.port1.onmessage = () => {
  paintPending = false;
  const start = performance.now();
  while (paintJobs.length && performance.now() - start < PAINT_BUDGET_MS) paintJobs.pop()!();
  if (paintJobs.length) schedulePaint();
};
function schedulePaint() {
  if (paintPending) return;
  paintPending = true;
  paintChannel.port2.postMessage(0);
}
function queuePaint<T>(job: () => T): Promise<T> {
  return new Promise((resolve, reject) => {
    paintJobs.push(() => {
      try {
        resolve(job());
      } catch (e) {
        reject(e);
      }
    });
    schedulePaint();
  });
}

/** One small canvas reused for every tile's cover lattice (painting is one tile at a time). */
let coverScratch: HTMLCanvasElement | undefined;
function coverCanvas(size: number): HTMLCanvasElement {
  coverScratch ??= document.createElement('canvas');
  coverScratch.width = size;
  coverScratch.height = size;
  return coverScratch;
}

class DrawnMapProvider {
  readonly tilingScheme = new GeographicTilingScheme();
  readonly tileWidth = TILE;
  readonly tileHeight = TILE;
  readonly minimumLevel = 0;
  readonly maximumLevel = 20;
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
    private readonly roads: RoadsIndex | undefined,
    private readonly cover: CoverIndex | undefined,
  ) {
    const b = dem.bounds;
    this.rectangle = Rectangle.fromDegrees(b.west, b.south, b.east, b.north);
    this.credit = new Credit(
      `Drawn map: relief from Copernicus DEM GLO-30${landuse ? `; coastline and land use © OpenStreetMap contributors${osmTimestamp ? ` (${osmTimestamp.slice(0, 10)})` : ''}` : ''}${cover ? `; ground cover ${COVER_CREDIT}` : ''}`,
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
    return queuePaint(() => this.paint(r.west * deg, r.south * deg, r.east * deg, r.north * deg));
  }

  private paint(west: number, south: number, east: number, north: number): HTMLCanvasElement {
    const canvas = document.createElement('canvas');
    canvas.width = TILE;
    canvas.height = TILE;
    const ctx = canvas.getContext('2d')!;
    this.paintRelief(ctx, west, south, east, north);
    if (this.cover?.touches(west, south, east, north)) this.paintCover(ctx, west, south, east, north);
    if (this.landuse) this.paintLanduse(ctx, west, south, east, north);
    if (this.roads) this.paintRoads(ctx, west, south, east, north);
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
    // Hot loop (65,536 pixels a tile): no closures or arrays per pixel.
    const seaKnown = lu !== undefined;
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
        const w00 = (1 - tx) * (1 - ty), w01 = tx * (1 - ty), w10 = (1 - tx) * ty, w11 = tx * ty;
        const h = heights[k] * w00 + heights[k + 1] * w01 + heights[k + G] * w10 + heights[k + G + 1] * w11;
        const o = (py * TILE + px) * 4;
        if (h < 0.8 && !(seaKnown && lu.seaFromData(west + ((east - west) * (px + 0.5)) / TILE, lat))) {
          data[o] = SEA[0];
          data[o + 1] = SEA[1];
          data[o + 2] = SEA[2];
        } else {
          const sh = shades[k] * w00 + shades[k + 1] * w01 + shades[k + G] * w10 + shades[k + G + 1] * w11;
          const t = h <= 0 ? 0 : Math.min(TINT_MAX, Math.round(h / TINT_STEP)) * 3;
          data[o] = Math.min(255, TINT_LUT[t] * sh);
          data[o + 1] = Math.min(255, TINT_LUT[t + 1] * sh);
          data[o + 2] = Math.min(255, TINT_LUT[t + 2] * sh);
        }
        data[o + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
  }

  /**
   * Land cover under the OpenStreetMap fills: sampled on a lattice every 4 px (blending the 18 m cells) and
   * stretched over the tile, so edges are soft and the cost is small at any zoom. The sea and OSM's own land use
   * are painted over it afterwards; the data has those areas cleared already.
   */
  private paintCover(ctx: CanvasRenderingContext2D, west: number, south: number, east: number, north: number) {
    const G = 65;
    const step = TILE / (G - 1);
    const rgba = new Float32Array(4);
    const img = new ImageData(G, G);
    for (let j = 0; j < G; j++) {
      const lat = north - ((north - south) * j) / (G - 1);
      for (let i = 0; i < G; i++) {
        this.cover!.sample(west + ((east - west) * i) / (G - 1), lat, rgba, 0);
        const o = (j * G + i) * 4;
        img.data[o] = rgba[0];
        img.data[o + 1] = rgba[1];
        img.data[o + 2] = rgba[2];
        img.data[o + 3] = rgba[3] * 255;
      }
    }
    const small = coverCanvas(G);
    small.getContext('2d')!.putImageData(img, 0, 0);
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(small, -step / 2, -step / 2, TILE + step, TILE + step);
    ctx.restore();
  }

  private paintRoads(ctx: CanvasRenderingContext2D, west: number, south: number, east: number, north: number) {
    const sx = TILE / (east - west);
    const sy = TILE / (north - south);
    const metresPerPx = ((east - west) * 111_320 * Math.cos((((south + north) / 2) * Math.PI) / 180)) / TILE;
    const widthPx = (c: number) => Math.max(ROAD_STYLE[c].minPx, ROAD_STYLE[c].metres / metresPerPx);
    // Look a little beyond the tile so a road just outside it still paints its edge.
    const pad = (Math.max(widthPx(0), widthPx(1)) + 2) / sx;
    const found = this.roads!.query(west - pad, south - pad, east + pad, north + pad);
    if (!found.length) return;
    const byClass: (typeof found)[] = ROAD_STYLE.map(() => []);
    for (const r of found) if (metresPerPx < ROAD_STYLE[r.cls].maxMpp) byClass[r.cls].push(r);
    const trace = (list: typeof found) => {
      ctx.beginPath();
      for (const r of list) {
        const c = r.coords;
        let px = (c[0] - west) * sx;
        let py = (north - c[1]) * sy;
        ctx.moveTo(px, py);
        for (let k = 2; k < c.length; k += 2) {
          const x = (c[k] - west) * sx;
          const y = (north - c[k + 1]) * sy;
          // Skip vertices under half a pixel apart (keep the last one so the line ends where it should).
          if (Math.abs(x - px) + Math.abs(y - py) < 0.5 && k < c.length - 2) continue;
          ctx.lineTo(x, y);
          px = x;
          py = y;
        }
      }
    };
    ctx.save();
    ctx.globalAlpha = 1;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    // Minor classes first so major roads sit on top.
    for (let c = ROAD_STYLE.length - 1; c >= 0; c--) {
      const list = byClass[c];
      if (!list.length) continue;
      const w = widthPx(c);
      if (c <= 1 && metresPerPx < 6) {
        trace(list);
        ctx.strokeStyle = ROAD_CASING;
        ctx.lineWidth = w + 1.6;
        ctx.stroke();
      }
      trace(list);
      ctx.strokeStyle = ROAD_STYLE[c].colour;
      ctx.lineWidth = w;
      ctx.stroke();
    }
    ctx.restore();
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
    // Like trace(), but leaves out sea edges that run along the cut of the study area (not a real shore).
    const lu = this.landuse!;
    const onCut = (x: number, y: number) =>
      Math.abs(x - lu.seaWest) < 1e-6 || Math.abs(x - lu.seaEast) < 1e-6 || Math.abs(y - lu.seaSouth) < 1e-6 || Math.abs(y - lu.seaNorth) < 1e-6;
    const traceShore = (p: Poly) => {
      ctx.beginPath();
      for (const ring of p.rings) {
        ctx.moveTo((ring[0] - west) * sx, (north - ring[1]) * sy);
        for (let k = 2; k < ring.length; k += 2) {
          const x = (ring[k] - west) * sx;
          const y = (north - ring[k + 1]) * sy;
          const cut = p.cls === 'sea' && onCut(ring[k - 2], ring[k - 1]) && onCut(ring[k], ring[k + 1]);
          if (cut) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
      }
    };
    /** Bands inside a water polygon, `d` metres from its shore, widest first. */
    const bands = (p: Poly, list: [number, string][]) => {
      ctx.save();
      trace(p);
      ctx.clip('evenodd');
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.globalAlpha = 1;
      for (const [d, colour] of list) {
        const w = (2 * d) / metresPerPx;
        if (w < 1.5) continue;
        traceShore(p);
        ctx.strokeStyle = colour;
        ctx.lineWidth = w;
        ctx.stroke();
      }
      ctx.restore();
    };
    const polys = lu.query(west, south, east, north);
    const tile = { west, south, east, north };
    let lattice: Float32Array | undefined;
    const coast = () => (lattice ??= coastLattice(lu, tile));
    // Beaches are painted together, including any just outside the tile whose sand reaches into it.
    let beachesDone = false;
    const beaches = () => {
      if (beachesDone) return;
      beachesDone = true;
      const pad = 40 / 110_650;
      const near = lu.query(west - pad, south - pad, east + pad, north + pad);
      const sand = near.filter((p) => p.cls === 'beach' && (p.east - p.west) * (p.north - p.south) >= minArea);
      if (sand.length) paintBeaches(ctx, tile, sand, near.filter((p) => p.cls === 'sea'), coast());
    };
    // Shaded land shows through the fills a little, so hills keep their relief.
    for (const p of polys) {
      if (OVER_BEACH.has(p.cls)) beaches();
      if (p.cls === 'beach' || (p.east - p.west) * (p.north - p.south) < minArea) continue;
      // Groynes are modelled in 3D (groyneLayer.ts); the sea shows around them.
      if (p.cls === 'groyne') continue;
      if (p.cls === 'bunker') {
        paintBunker(ctx, tile, p);
        continue;
      }
      if (p.cls === 'sea') {
        trace(p);
        ctx.globalAlpha = 1;
        ctx.fillStyle = `rgb(${SEA.join(',')})`;
        ctx.fill('evenodd');
        if (metresPerPx < 60) {
          ctx.save();
          ctx.clip('evenodd');
          paintSea(ctx, coast());
          ctx.restore();
        }
        if (metresPerPx < 20) {
          // Surf: a bright line along the shore.
          ctx.save();
          trace(p);
          ctx.clip('evenodd');
          traceShore(p);
          ctx.lineJoin = 'round';
          ctx.strokeStyle = SEA_EDGE;
          ctx.lineWidth = Math.max(1.2, 2.5 / metresPerPx);
          ctx.stroke();
          ctx.restore();
        }
        continue;
      }
      const [colour, alpha] = FILL[p.cls] ?? ['#e8e0d0', 0.6];
      trace(p);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = colour;
      ctx.fill('evenodd');
      if (p.cls === 'water' && metresPerPx < 6) bands(p, LAKE_RIM);
      if (close && p.cls !== 'residential' && p.cls !== 'water') {
        ctx.globalAlpha = 0.35;
        ctx.strokeStyle = '#7d7466';
        ctx.lineWidth = 1;
        ctx.stroke();
      }
    }
    beaches();
    ctx.globalAlpha = 1;
  }
}

/**
 * Loads the land-use file (optional: without it the map is relief and DEM coastline only) and, with
 * `roads`, the road network to paint into the tiles (if it fails to load, the map is drawn without it).
 */
export async function createDrawnMap(dem: LocalDem, opts: { roads: boolean }): Promise<ImageryLayer> {
  const [landuse, roads, cover] = await Promise.all([
    loadLanduse(),
    opts.roads
      ? loadRoads().catch((e) => {
          console.warn('[vizag] roads unavailable', e);
          return undefined;
        })
      : undefined,
    loadCover().catch((e) => {
      console.warn('[vizag] land cover unavailable', e);
      return undefined;
    }),
  ]);
  const provider = new DrawnMapProvider(dem, landuse, landuse?.osmTimestamp, roads, cover) as unknown as ImageryProvider;
  return new ImageryLayer(provider);
}
