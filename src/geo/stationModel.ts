import type { Part } from './landmarkModels';

/**
 * Visakhapatnam Junction railway station (scripts/data/build_station.py).
 *
 * Real (OpenStreetMap): the outlines of the platform areas (1, 2&3, 4&5, 6&7, 8) and the track centre lines
 * between them, and the broad gauge of 1,676 mm. Invented: the platform height, the canopies (OSM maps none;
 * they cover the middle of each platform and stop short of its ends), the posts every 12 m, the ballast and
 * rail sizes and colours.
 */
export interface StationDoc {
  lon: number;
  lat: number;
  /** Ellipsoidal height the terrain is padded to under the whole station. */
  ground: number;
  platforms: { ref: string; outline: [number, number][]; roof: [number, number][]; posts: [number, number][] }[];
  tracks: [number, number][][];
}

const PLATFORM = '#d3cbb9';
const ROOF = '#a7afb4';
const POST = '#6d7276';
const BALLAST = '#8c857a';
const RAIL = '#4b4f55';
const HEIGHT = 0.9;
const ROOF_FROM = 5.2;
const ROOF_TO = 5.6;
const GAUGE = 1.676;

/** A flat strip along a polyline, `width` wide at height z, as triangles (drawn two-sided). */
function ribbon(line: [number, number][], offset: number, width: number, z: number): number[] {
  const tri: number[] = [];
  for (let i = 0; i + 1 < line.length; i++) {
    const [x0, y0] = line[i];
    const [x1, y1] = line[i + 1];
    const len = Math.hypot(x1 - x0, y1 - y0);
    if (len < 0.05) continue;
    const nx = -(y1 - y0) / len;
    const ny = (x1 - x0) / len;
    const a = offset - width / 2;
    const b = offset + width / 2;
    const p = [x0 + nx * a, y0 + ny * a, z, x0 + nx * b, y0 + ny * b, z, x1 + nx * b, y1 + ny * b, z, x1 + nx * a, y1 + ny * a, z];
    tri.push(...p.slice(0, 3), ...p.slice(3, 6), ...p.slice(6, 9), ...p.slice(0, 3), ...p.slice(6, 9), ...p.slice(9, 12));
  }
  return tri;
}

export function stationParts(doc: StationDoc): { parts: Part[]; slab: { outline: [number, number][]; height: number; color: string; from?: number; depth?: number }[] } {
  const parts: Part[] = [];
  const ballast: number[] = [];
  const rails: number[] = [];
  for (const line of doc.tracks) {
    ballast.push(...ribbon(line, 0, 3.6, 0.1));
    rails.push(...ribbon(line, -GAUGE / 2, 0.14, 0.2), ...ribbon(line, GAUGE / 2, 0.14, 0.2));
  }
  if (ballast.length) parts.push({ shape: { tri: ballast }, at: [0, 0, 0], color: BALLAST }, { shape: { tri: rails }, at: [0, 0, 0], color: RAIL });
  for (const p of doc.platforms) {
    for (const [x, y] of p.posts) parts.push({ shape: { cyl: { length: ROOF_FROM - HEIGHT, top: 0.17, bottom: 0.2, slices: 8 } }, at: [x, y, (ROOF_FROM + HEIGHT) / 2], color: POST });
  }
  const slab = doc.platforms.flatMap((p) => [
    { outline: p.outline, height: HEIGHT, color: PLATFORM, depth: 1 },
    ...(p.roof.length >= 3 ? [{ outline: p.roof, height: ROOF_TO, from: ROOF_FROM, color: ROOF }] : []),
  ]);
  return { parts, slab };
}
