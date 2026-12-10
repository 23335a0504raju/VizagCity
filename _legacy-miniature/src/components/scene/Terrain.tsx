import { useMemo } from 'react';
import * as THREE from 'three';
import { heightAt, isHeadland, shoreX, slopeAt, smoothstep, zoneOf } from '../../utils/geo';
import { buildRibbon, ROAD_WIDTH } from '../../utils/road';

const PALETTE = {
  seabed: new THREE.Color('#9c8a62'),
  wetSand: new THREE.Color('#c7ad7c'),
  sand: new THREE.Color('#e6d1a0'),
  grass: new THREE.Color('#86a057'),
  forest: new THREE.Color('#3f6432'),
  ridge: new THREE.Color('#577a45'),
  rock: new THREE.Color('#8a7a68'),
  darkRock: new THREE.Color('#6b5f53'),
  urban: new THREE.Color('#c2b6a2'),
  urbanAlt: new THREE.Color('#ab9f8c'),
  concrete: new THREE.Color('#a6a29a'),
};

function terrainColor(x: number, z: number, out: THREE.Color): void {
  const h = heightAt(x, z);
  const d = shoreX(z) - x;
  const slope = slopeAt(x, z);
  const zone = zoneOf(x, z);
  const n = 0.5 + 0.5 * Math.sin(x * 0.37 + z * 0.21) * Math.cos(z * 0.29 - x * 0.13);

  if (h < -0.25) {
    out.copy(PALETTE.seabed).lerp(PALETTE.wetSand, smoothstep(-3, -0.25, h));
    return;
  }
  if (d < 9 && h < 2.3 && slope < 0.9) {
    out.copy(PALETTE.wetSand).lerp(PALETTE.sand, smoothstep(0.2, 2.2, d));
    return;
  }
  const headland = isHeadland(x, z);
  if (headland && h < 5) {
    out.copy(PALETTE.darkRock).lerp(PALETTE.rock, n);
    return;
  }
  if (slope > (headland ? 2.2 : 1.55)) {
    out.copy(PALETTE.rock).lerp(PALETTE.darkRock, n * 0.6);
    return;
  }
  if (zone === 'port' && h < 3) {
    out.copy(PALETTE.concrete).lerp(PALETTE.urbanAlt, n * 0.4);
    return;
  }
  if ((zone === 'city' || zone === 'sez') && h < 4.2) {
    out.copy(PALETTE.urban).lerp(PALETTE.urbanAlt, n * 0.7);
    if (n > 0.78) out.lerp(PALETTE.grass, 0.55);
    return;
  }
  out.copy(PALETTE.grass).lerp(PALETTE.forest, smoothstep(2, 16, h) * 0.8 + n * 0.2);
  if (h > 30) out.lerp(PALETTE.ridge, smoothstep(30, 45, h) * 0.6);
  if (slope > 0.95) out.lerp(PALETTE.rock, smoothstep(0.95, 1.55, slope) * 0.75);
}

export function Terrain() {
  const geometry = useMemo(() => {
    const width = 480;
    const depth = 620;
    const geo = new THREE.PlaneGeometry(width, depth, 280, 360);
    geo.rotateX(-Math.PI / 2);
    geo.translate(-60, 0, 0);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const colors = new Float32Array(pos.count * 3);
    const col = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      pos.setY(i, heightAt(x, z));
      terrainColor(x, z, col);
      colors[i * 3] = col.r;
      colors[i * 3 + 1] = col.g;
      colors[i * 3 + 2] = col.b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    return geo;
  }, []);

  const road = useMemo(() => buildRibbon({ offset: 0, width: ROAD_WIDTH, lift: 0.2 }), []);
  const centreLine = useMemo(() => buildRibbon({ offset: 0, width: 0.14, lift: 0.24, dashed: true }), []);
  const promenade = useMemo(() => buildRibbon({ offset: 3, width: 1.6, lift: 0.18, z0: -48, z1: 70 }), []);

  return (
    <group>
      <mesh geometry={geometry} receiveShadow castShadow>
        <meshStandardMaterial vertexColors flatShading roughness={0.96} metalness={0} />
      </mesh>
      <mesh geometry={road} receiveShadow>
        <meshStandardMaterial color="#454b52" roughness={0.88} polygonOffset polygonOffsetFactor={-2} />
      </mesh>
      <mesh geometry={centreLine}>
        <meshStandardMaterial color="#efe6cf" roughness={0.7} polygonOffset polygonOffsetFactor={-4} />
      </mesh>
      <mesh geometry={promenade} receiveShadow>
        <meshStandardMaterial color="#d8c6a2" roughness={0.9} polygonOffset polygonOffsetFactor={-2} />
      </mesh>
    </group>
  );
}
