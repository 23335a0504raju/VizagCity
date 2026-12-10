import { heightAt, shoreX } from '../utils/geo';

export interface Site {
  x: number;
  y: number;
  z: number;
  rotY: number;
}

const site = (x: number, z: number, rotY = 0): Site => ({ x, y: heightAt(x, z), z, rotY });

/** Ground anchors for every hand-modelled landmark, shared by models, pins and camera framing. */
export const SITES = {
  kursura: site(shoreX(8) - 3.8, 8, Math.PI / 2),
  tu142: site(7, 21, -Math.PI / 2),
  victoryAtSea: site(shoreX(-15) - 4.8, -15),
  kailasagiri: site(-12, -62),
  ropewayBase: site(6, -40),
  lighthouse: site(36, 88),
  port: site(-14, 123),
  simhachalam: site(-112, 15),
  rushikonda: site(-20, -92),
} as const;
