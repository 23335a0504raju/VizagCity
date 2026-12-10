import { useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { SITES } from '../../data/sites';
import { envState } from '../../store/envState';
import { applyFacadeUv } from '../../utils/facadeMaterial';
import { heightAt, shoreX, slopeAt, smoothstep, zoneOf } from '../../utils/geo';
import { mulberry32, pick } from '../../utils/random';
import { facadeTexture } from '../../utils/textures';

interface Block {
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
  d: number;
  rot: number;
  color: string;
}

const MIDRISE_COLORS = ['#f1ebe0', '#e6d4b8', '#d9c6a8', '#f4f1ea', '#c9b393', '#e8c9a0', '#c9d3cc', '#dfb49a', '#d7a77e', '#bfcbd0', '#efe2c8'];
const GLASS_COLORS = ['#cfe0ea', '#b9cfdc', '#dde7ee', '#a9c1d1'];

const near = (x: number, z: number, sx: number, sz: number, r: number) => (x - sx) ** 2 + (z - sz) ** 2 < r * r;

function generateCity(): { midrise: Block[]; towers: Block[] } {
  const rng = mulberry32(42);
  const midrise: Block[] = [];
  const step = 3.7;
  for (let ix = 0; -62 + ix * step <= 36; ix++) {
    for (let iz = 0; -42 + iz * step <= 98; iz++) {
      if (ix % 4 === 3 || iz % 5 === 4) continue; // avenues
      const x = -62 + ix * step + (rng() - 0.5) * 0.7;
      const z = -42 + iz * step + (rng() - 0.5) * 0.7;
      if (zoneOf(x, z) !== 'city') continue;
      const inland = shoreX(z) - x;
      if (inland < 13.5) continue;
      const ground = heightAt(x, z);
      if (ground > 4.2 || ground < 0.6 || slopeAt(x, z) > 0.45) continue;
      if (near(x, z, SITES.tu142.x, SITES.tu142.z, 10.5)) continue;
      if (near(x, z, SITES.ropewayBase.x, SITES.ropewayBase.z, 6)) continue;
      const coastal = 1 - smoothstep(14, 60, inland);
      if (rng() > 0.62 + coastal * 0.35) continue;
      let h = 1.6 + rng() * 3 + coastal * rng() * 6.5;
      if (rng() < 0.06) h += 4 + rng() * 4;
      midrise.push({
        x,
        y: ground - 0.4,
        z,
        w: 2 + rng() * 1.1,
        h,
        d: 2 + rng() * 1.1,
        rot: (rng() - 0.5) * 0.12,
        color: pick(rng, MIDRISE_COLORS),
      });
    }
  }

  const towers: Block[] = [];
  for (let x = -37; x <= -5; x += 5.6) {
    for (let z = -103; z <= -78; z += 5.6) {
      const px = x + (rng() - 0.5) * 1.5;
      const pz = z + (rng() - 0.5) * 1.5;
      if (slopeAt(px, pz) > 1.1 || rng() < 0.18) continue;
      const w = 2.6 + rng() * 1.2;
      towers.push({
        x: px,
        y: heightAt(px, pz) - 0.8,
        z: pz,
        w,
        h: 7 + rng() * 9,
        d: w * (0.8 + rng() * 0.4),
        rot: (rng() - 0.5) * 0.3 + 0.2,
        color: pick(rng, GLASS_COLORS),
      });
    }
  }
  return { midrise, towers };
}

function fill(mesh: THREE.InstancedMesh, blocks: Block[]) {
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const p = new THREE.Vector3();
  const s = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  const col = new THREE.Color();
  blocks.forEach((b, i) => {
    q.setFromAxisAngle(up, b.rot);
    m.compose(p.set(b.x, b.y, b.z), q, s.set(b.w, b.h, b.d));
    mesh.setMatrixAt(i, m);
    mesh.setColorAt(i, col.set(b.color));
  });
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.computeBoundingSphere();
}

export function CityBlocks() {
  const { midrise, towers } = useMemo(generateCity, []);
  const midRef = useRef<THREE.InstancedMesh>(null);
  const towerRef = useRef<THREE.InstancedMesh>(null);

  const geometry = useMemo(() => {
    const g = new THREE.BoxGeometry(1, 1, 1);
    g.translate(0, 0.5, 0);
    return g;
  }, []);

  const materials = useMemo(() => {
    const wall = new THREE.MeshStandardMaterial({
      map: facadeTexture('residential', 'day'),
      emissiveMap: facadeTexture('residential', 'night'),
      emissive: new THREE.Color('#ffffff'),
      emissiveIntensity: 0,
      roughness: 0.85,
    });
    applyFacadeUv(wall, 3.6, 4.4);
    const roof = new THREE.MeshStandardMaterial({ color: '#a9a197', roughness: 0.92 });
    const glass = new THREE.MeshStandardMaterial({
      map: facadeTexture('glass', 'day'),
      emissiveMap: facadeTexture('glass', 'night'),
      emissive: new THREE.Color('#ffffff'),
      emissiveIntensity: 0,
      roughness: 0.18,
      metalness: 0.55,
    });
    applyFacadeUv(glass, 4, 4.8);
    const glassRoof = new THREE.MeshStandardMaterial({ color: '#8d9aa3', roughness: 0.6, metalness: 0.3 });
    // BoxGeometry groups: +x, -x, +y, -y, +z, -z
    return {
      mid: [wall, wall, roof, roof, wall, wall],
      tower: [glass, glass, glassRoof, glassRoof, glass, glass],
      wall,
      glass,
    };
  }, []);

  useLayoutEffect(() => {
    if (midRef.current) fill(midRef.current, midrise);
    if (towerRef.current) fill(towerRef.current, towers);
  }, [midrise, towers]);

  useFrame(() => {
    const n = envState.night;
    materials.wall.emissiveIntensity = n * 1.15;
    materials.glass.emissiveIntensity = n * 1.9;
    materials.glass.metalness = 0.55 - n * 0.35;
  });

  return (
    <group>
      <instancedMesh ref={midRef} args={[geometry, materials.mid, midrise.length]} castShadow receiveShadow />
      <instancedMesh ref={towerRef} args={[geometry, materials.tower, towers.length]} castShadow receiveShadow />
    </group>
  );
}
