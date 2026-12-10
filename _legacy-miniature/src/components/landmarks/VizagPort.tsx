import { useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { envState } from '../../store/envState';
import { mulberry32, pick } from '../../utils/random';
import { CargoShip, CONTAINER_COLORS } from '../scene/CargoShip';

const QUAY = { x0: -42, x1: 1.5, z0: 103, z1: 152, top: 1.5 };
const CRANE_Z = [109, 116, 123, 130, 137];
const MAST_POSITIONS: [number, number][] = [
  [-24, 105],
  [-24, 141],
  [-8, 105],
  [-8, 141],
];

function box(w: number, h: number, d: number, x: number, y: number, z: number, rotZ = 0) {
  const g = new THREE.BoxGeometry(w, h, d);
  if (rotZ) g.rotateZ(rotZ);
  g.translate(x, y, z);
  return g;
}

/** Ship-to-shore gantry crane, boom reaching out over the water (+X). */
function craneGeometry() {
  const parts = [
    box(0.3, 7, 0.3, -1.6, 3.5, -1.3),
    box(0.3, 7, 0.3, -1.6, 3.5, 1.3),
    box(0.3, 7, 0.3, 1.6, 3.5, -1.3),
    box(0.3, 7, 0.3, 1.6, 3.5, 1.3),
    box(3.5, 0.3, 0.3, 0, 1.2, -1.3),
    box(3.5, 0.3, 0.3, 0, 1.2, 1.3),
    box(3.6, 0.4, 3.0, 0, 7.0, 0),
    box(15, 0.35, 0.9, 3.0, 7.6, 0),
    box(0.25, 3.2, 0.25, -0.6, 9.2, -0.35),
    box(0.25, 3.2, 0.25, -0.6, 9.2, 0.35),
  ];
  const top = new THREE.Vector2(-0.6, 10.8);
  for (const tip of [new THREE.Vector2(10.2, 7.7), new THREE.Vector2(-4.2, 7.7)]) {
    const len = top.distanceTo(tip);
    const angle = Math.atan2(tip.y - top.y, tip.x - top.x);
    parts.push(box(len, 0.08, 0.08, (top.x + tip.x) / 2, (top.y + tip.y) / 2, 0, angle));
  }
  return mergeGeometries(parts) ?? parts[0];
}

export function VizagPort() {
  const containers = useRef<THREE.InstancedMesh>(null);
  const cranes = useRef<THREE.InstancedMesh>(null);
  const cabins = useRef<THREE.InstancedMesh>(null);

  const stacks = useMemo(() => {
    const rng = mulberry32(404);
    const list: { x: number; y: number; z: number; color: string }[] = [];
    const blocks = [-35, -23];
    for (const bx of blocks) {
      for (let row = 0; row < 30; row++) {
        if (row % 8 === 7) continue;
        const z = 107 + row * 1.12;
        for (let col = 0; col < 4; col++) {
          const height = 1 + Math.floor(rng() * 4);
          const color = pick(rng, CONTAINER_COLORS);
          for (let s = 0; s < height; s++) {
            list.push({ x: bx + col * 2.6, y: QUAY.top + 0.5 + s * 1.02, z, color: rng() < 0.7 ? color : pick(rng, CONTAINER_COLORS) });
          }
        }
      }
    }
    return list;
  }, []);

  const geos = useMemo(() => {
    const container = new THREE.BoxGeometry(2.45, 1.0, 1.0);
    const crane = craneGeometry();
    const cabin = new THREE.BoxGeometry(2.2, 1.3, 2.0);
    cabin.translate(-1.9, 8.4, 0);
    return { container, crane, cabin };
  }, []);

  const mastMaterial = useMemo(
    () => new THREE.MeshStandardMaterial({ color: '#40464c', emissive: new THREE.Color('#fff1d0'), emissiveIntensity: 0 }),
    [],
  );

  useLayoutEffect(() => {
    const c = containers.current;
    const cr = cranes.current;
    const cb = cabins.current;
    if (!c || !cr || !cb) return;
    const m = new THREE.Matrix4();
    const col = new THREE.Color();
    stacks.forEach((s, i) => {
      m.makeTranslation(s.x, s.y, s.z);
      c.setMatrixAt(i, m);
      c.setColorAt(i, col.set(s.color));
    });
    c.instanceMatrix.needsUpdate = true;
    if (c.instanceColor) c.instanceColor.needsUpdate = true;
    c.computeBoundingSphere();
    CRANE_Z.forEach((z, i) => {
      m.makeTranslation(-2.2, QUAY.top, z);
      cr.setMatrixAt(i, m);
      cb.setMatrixAt(i, m);
    });
    cr.instanceMatrix.needsUpdate = true;
    cb.instanceMatrix.needsUpdate = true;
    cr.computeBoundingSphere();
    cb.computeBoundingSphere();
  }, [stacks]);

  useFrame(() => {
    mastMaterial.emissiveIntensity = envState.night * 5;
  });

  const qw = QUAY.x1 - QUAY.x0;
  const qd = QUAY.z1 - QUAY.z0;

  return (
    <group>
      <mesh position={[QUAY.x0 + qw / 2, QUAY.top - 2, QUAY.z0 + qd / 2]} receiveShadow castShadow>
        <boxGeometry args={[qw, 4, qd]} />
        <meshStandardMaterial color="#a9a59c" roughness={0.92} />
      </mesh>
      <mesh position={[QUAY.x1 - 0.2, QUAY.top + 0.02, QUAY.z0 + qd / 2]}>
        <boxGeometry args={[0.35, 0.05, qd]} />
        <meshStandardMaterial color="#e0b13a" roughness={0.6} />
      </mesh>

      <instancedMesh ref={containers} args={[geos.container, undefined, stacks.length]} castShadow receiveShadow>
        <meshStandardMaterial roughness={0.7} metalness={0.15} />
      </instancedMesh>
      <instancedMesh ref={cranes} args={[geos.crane, undefined, CRANE_Z.length]} castShadow>
        <meshStandardMaterial color="#d2553a" roughness={0.55} metalness={0.3} />
      </instancedMesh>
      <instancedMesh ref={cabins} args={[geos.cabin, undefined, CRANE_Z.length]} castShadow>
        <meshStandardMaterial color="#f2efe8" roughness={0.6} />
      </instancedMesh>

      {/* Transit sheds */}
      {[110, 122, 134].map((z) => (
        <group key={z} position={[-39.5, QUAY.top, z]}>
          <mesh position={[0, 1.4, 0]} castShadow receiveShadow>
            <boxGeometry args={[4, 2.8, 9.5]} />
            <meshStandardMaterial color="#c9c3b6" roughness={0.8} />
          </mesh>
          <mesh position={[0, 3.0, 0]} rotation={[0, 0, Math.PI / 4]} castShadow>
            <boxGeometry args={[2.85, 2.85, 9.7]} />
            <meshStandardMaterial color="#6f8796" roughness={0.6} metalness={0.3} />
          </mesh>
        </group>
      ))}

      {/* Iron-ore stockpiles */}
      {[
        [-34, 147, 2.6],
        [-26, 148, 2.2],
        [-18, 147, 2.8],
      ].map(([px, pz, h]) => (
        <mesh key={px} position={[px, QUAY.top + h / 2, pz]} castShadow receiveShadow>
          <coneGeometry args={[3.4, h, 7]} />
          <meshStandardMaterial color="#6e3a2a" roughness={1} flatShading />
        </mesh>
      ))}

      {/* High-mast yard lighting */}
      {MAST_POSITIONS.map(([mx, mz]) => (
        <group key={`${mx}${mz}`} position={[mx, QUAY.top, mz]}>
          <mesh position={[0, 4.5, 0]} castShadow>
            <cylinderGeometry args={[0.1, 0.16, 9, 6]} />
            <meshStandardMaterial color="#5d646b" metalness={0.5} roughness={0.5} />
          </mesh>
          <mesh position={[0, 9.1, 0]} material={mastMaterial}>
            <boxGeometry args={[1.2, 0.3, 1.2]} />
          </mesh>
        </group>
      ))}

      <CargoShip position={[9.2, -0.1, 123]} rotation={[0, Math.PI / 2, 0]} length={17} beam={3.4} hullColor="#23364a" seed={12} />
    </group>
  );
}
