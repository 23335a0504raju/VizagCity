import * as THREE from 'three';
import { heightAt, shoreX } from './geo';

/** Beach Road runs parallel to the coast from Rushikonda in the north to the port road in the south. */
export const ROAD_Z_START = -126;
export const ROAD_Z_END = 72;
export const ROAD_WIDTH = 3.4;

export function roadX(z: number): number {
  return shoreX(z) - 10.5;
}

export function roadSlope(z: number): number {
  return roadX(z + 0.5) - roadX(z - 0.5);
}

interface RibbonOptions {
  offset: number;
  width: number;
  lift: number;
  z0?: number;
  z1?: number;
  step?: number;
  dashed?: boolean;
}

/** Builds a terrain-hugging strip following the road centreline. */
export function buildRibbon({
  offset,
  width,
  lift,
  z0 = ROAD_Z_START,
  z1 = ROAD_Z_END,
  step = 1,
  dashed = false,
}: RibbonOptions): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const count = Math.floor((z1 - z0) / step) + 1;
  for (let i = 0; i < count; i++) {
    const z = z0 + i * step;
    const dx = roadSlope(z);
    const len = Math.hypot(dx, 1);
    const nx = 1 / len;
    const nz = -dx / len;
    const cx = roadX(z) + offset * nx;
    const cz = z + offset * nz;
    for (const side of [-1, 1]) {
      const px = cx + nx * side * width * 0.5;
      const pz = cz + nz * side * width * 0.5;
      positions.push(px, heightAt(px, pz) + lift, pz);
      uvs.push(side < 0 ? 0 : 1, i * step);
    }
    if (i < count - 1 && !(dashed && Math.floor(i / 2) % 2 === 1)) {
      const a = i * 2;
      indices.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}
