/**
 * OpenStreetMap land use for Vizag (public/data/landuse, built by scripts/data/build_landuse.py): the sea
 * from the OSM coastline and 17 land-use classes, in drawing order. Used by the drawn map (fills) and the
 * Copernicus terrain (flat water). Loaded once.
 */

const URL = `${import.meta.env.BASE_URL}data/landuse/vizag-landuse.json`;

export interface Poly {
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

export class LanduseIndex {
  readonly polys: Poly[] = [];
  private readonly grid = new Map<number, number[]>();
  /** Area where the sea comes from the OSM coastline (elsewhere: DEM 0 m line). */
  seaWest = Infinity;
  seaSouth = Infinity;
  seaEast = -Infinity;
  seaNorth = -Infinity;

  readonly osmTimestamp: string | undefined;

  constructor(data: LanduseData) {
    this.osmTimestamp = data.osmTimestamp;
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

  /** The class drawn on top at a point (the last polygon containing it), or undefined. */
  classAt(lon: number, lat: number): string | undefined {
    let top: string | undefined;
    for (const p of this.query(lon, lat, lon, lat)) {
      if (lon < p.west || lon > p.east || lat < p.south || lat > p.north) continue;
      let inside = false;
      for (const ring of p.rings) {
        for (let k = 0, j = ring.length - 2; k < ring.length; j = k, k += 2) {
          const yi = ring[k + 1];
          const yj = ring[j + 1];
          if (yi > lat !== yj > lat && lon < ((ring[j] - ring[k]) * (lat - yi)) / (yj - yi) + ring[k]) inside = !inside;
        }
      }
      if (inside) top = p.cls;
    }
    return top;
  }

  seaFromData(lon: number, lat: number) {
    return lon >= this.seaWest && lon <= this.seaEast && lat >= this.seaSouth && lat <= this.seaNorth;
  }
}

let loading: Promise<LanduseIndex | undefined> | undefined;

/** The land-use index, or undefined if the file can't be loaded (callers fall back gracefully). */
export function loadLanduse(): Promise<LanduseIndex | undefined> {
  loading ??= (async () => {
    try {
      const res = await fetch(URL);
      if (!res.ok) return undefined;
      return new LanduseIndex((await res.json()) as LanduseData);
    } catch (e) {
      console.warn('[vizag] land use unavailable', e);
      return undefined;
    }
  })();
  return loading;
}
