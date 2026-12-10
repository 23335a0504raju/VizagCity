/**
 * Analytic coastal geography of the stylised Vizag model.
 *
 * Orientation: +X east (Bay of Bengal), -X west (Eastern Ghats),
 * -Z north (Kailasagiri, Rushikonda), +Z south (Dolphin's Nose, Port).
 * Water level is y = 0. The ocean shader re-implements `shoreX` in GLSL,
 * so keep both in sync.
 */

export const WATER_LEVEL = 0;

export function smoothstep(e0: number, e1: number, x: number): number {
  const t = Math.min(Math.max((x - e0) / (e1 - e0), 0), 1);
  return t * t * (3 - 2 * t);
}

const gauss = (v: number) => Math.exp(-v * v);

/** Gaussian-like hill. `p` > 2 gives a flatter top and steeper flanks. */
export function hill(x: number, z: number, cx: number, cz: number, r: number, h: number, p = 2): number {
  const q = ((x - cx) ** 2 + (z - cz) ** 2) / (r * r);
  return h * Math.exp(-Math.pow(q, p / 2));
}

/** X coordinate of the waterline for a given Z (land lies at x < shoreX). */
export function shoreX(z: number): number {
  let x = 24 + 5 * Math.sin(z * 0.028 + 0.6);
  x += 30 * gauss((z - 88) / 13); // Dolphin's Nose headland
  x -= 10 * gauss((z + 100) / 22); // Rushikonda bay
  x += 8 * gauss((z + 72) / 12); // Tenneti Park point below Kailasagiri
  x -= 22 * smoothstep(100, 125, z); // inner harbour south of the headland
  return x;
}

export function heightAt(x: number, z: number): number {
  const d = shoreX(z) - x;
  let h = d < 0 ? Math.max(d * 0.35, -8) : Math.min(d * 0.16, 1.2);
  h += 0.35 * Math.sin(x * 0.07) * Math.cos(z * 0.05) * smoothstep(12, 40, d);

  h += hill(x, z, -12, -62, 22, 24); // Kailasagiri
  h += hill(x, z, -20, -114, 22, 14); // Rushikonda ridge
  h += hill(x, z, 4, -132, 14, 9);
  h += hill(x, z, -40, -80, 16, 8);
  h += hill(x, z, 36, 88, 15, 28, 2); // Dolphin's Nose
  h += hill(x, z, 50, 86, 9, 14, 2.2); // the "snout" ridge
  h += hill(x, z, 20, 100, 10, 8); // headland shoulder

  const ghats = smoothstep(-50, -115, x); // Eastern Ghats rolling backdrop
  h +=
    ghats *
    (18 + 8 * Math.sin(z * 0.045 + 1.2) + 5 * Math.sin(z * 0.11 + x * 0.05) + 4 * Math.sin(x * 0.09 - 0.5));
  h += hill(x, z, -112, 15, 24, 16); // Simhachalam
  h += hill(x, z, -28, 175, 14, 14); // hills ringing Yarada beach
  h += hill(x, z, 4, 192, 14, 12);
  return h;
}

export function slopeAt(x: number, z: number): number {
  const e = 1;
  const dx = heightAt(x + e, z) - heightAt(x - e, z);
  const dz = heightAt(x, z + e) - heightAt(x, z - e);
  return Math.hypot(dx, dz) / (2 * e);
}

/** True on the Dolphin's Nose headland, which gets a forested cap above rocky sea cliffs. */
export function isHeadland(x: number, z: number): boolean {
  return Math.hypot(x - 40, z - 88) < 24;
}

export type Zone = 'city' | 'port' | 'sez' | 'none';

export function zoneOf(x: number, z: number): Zone {
  if (x >= -40 && x <= -2 && z >= -106 && z <= -76) return 'sez';
  if (z >= 102 && z <= 145 && x >= -42 && x <= shoreX(z) + 1) return 'port';
  if (z >= -42 && z <= 98 && x >= -62 && x <= shoreX(z) - 12) return 'city';
  return 'none';
}
