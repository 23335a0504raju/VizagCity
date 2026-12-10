import { forwardRef, useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { mulberry32, pick } from '../../utils/random';

export const CONTAINER_COLORS = ['#b8432f', '#2b6f9e', '#d08a1e', '#2f7a4a', '#6c4a8a', '#8a9397', '#a8661c', '#1d4867', '#c9b28a'];

interface CargoShipProps {
  length?: number;
  beam?: number;
  hullColor?: string;
  seed?: number;
  position?: [number, number, number];
  rotation?: [number, number, number];
}

function hullShape(length: number, beam: number): THREE.Shape {
  const s = new THREE.Shape();
  const half = length / 2;
  s.moveTo(-half, -beam / 2);
  s.lineTo(half * 0.62, -beam / 2);
  s.quadraticCurveTo(half, -beam / 2, half, 0);
  s.quadraticCurveTo(half, beam / 2, half * 0.62, beam / 2);
  s.lineTo(-half, beam / 2);
  s.quadraticCurveTo(-half - beam * 0.12, 0, -half, -beam / 2);
  return s;
}

function extrudedHull(length: number, beam: number, depth: number, y0: number): THREE.ExtrudeGeometry {
  const geo = new THREE.ExtrudeGeometry(hullShape(length, beam), { depth, bevelEnabled: false, curveSegments: 10 });
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, y0, 0);
  return geo;
}

/** Stylised container ship. Local +X is the bow. */
export const CargoShip = forwardRef<THREE.Group, CargoShipProps>(function CargoShip(
  { length = 14, beam = 2.8, hullColor = '#1f3346', seed = 1, position, rotation },
  ref,
) {
  const containers = useRef<THREE.InstancedMesh>(null);
  const lowerHull = useMemo(() => extrudedHull(length, beam, 0.9, -0.7), [length, beam]);
  const upperHull = useMemo(() => extrudedHull(length, beam, 0.9, 0.2), [length, beam]);

  const layout = useMemo(() => {
    const rng = mulberry32(seed * 977);
    const items: { x: number; y: number; z: number; color: string }[] = [];
    const cols = 3;
    const bayLen = 1.25;
    const start = -length / 2 + length * 0.22;
    const end = length / 2 - length * 0.2;
    for (let x = start; x < end; x += bayLen + 0.08) {
      for (let c = 0; c < cols; c++) {
        const stack = 1 + Math.floor(rng() * 3);
        for (let s = 0; s < stack; s++) {
          items.push({
            x: x + bayLen / 2,
            y: 1.1 + 0.27 + s * 0.56,
            z: (c - (cols - 1) / 2) * (beam / cols) * 0.95,
            color: pick(rng, CONTAINER_COLORS),
          });
        }
      }
    }
    return items;
  }, [seed, length, beam]);

  useLayoutEffect(() => {
    const mesh = containers.current;
    if (!mesh) return;
    const m = new THREE.Matrix4();
    const col = new THREE.Color();
    layout.forEach((it, i) => {
      m.makeTranslation(it.x, it.y, it.z);
      mesh.setMatrixAt(i, m);
      mesh.setColorAt(i, col.set(it.color));
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [layout]);

  const bridgeX = -length / 2 + 1.4;

  return (
    <group ref={ref} position={position} rotation={rotation}>
      <mesh geometry={lowerHull} castShadow>
        <meshStandardMaterial color="#8e2f25" roughness={0.7} />
      </mesh>
      <mesh geometry={upperHull} castShadow receiveShadow>
        <meshStandardMaterial color={hullColor} roughness={0.55} metalness={0.2} />
      </mesh>
      <mesh position={[0, 1.12, 0]} receiveShadow>
        <boxGeometry args={[length * 0.92, 0.04, beam * 0.9]} />
        <meshStandardMaterial color="#6f7479" roughness={0.9} />
      </mesh>
      <group position={[bridgeX, 1.1, 0]}>
        <mesh position={[0, 0.75, 0]} castShadow>
          <boxGeometry args={[1.6, 1.5, beam * 0.92]} />
          <meshStandardMaterial color="#f1efe9" roughness={0.6} />
        </mesh>
        <mesh position={[0.05, 1.7, 0]} castShadow>
          <boxGeometry args={[1.2, 0.45, beam * 1.05]} />
          <meshStandardMaterial color="#f7f5f0" roughness={0.55} />
        </mesh>
        <mesh position={[0.62, 1.72, 0]}>
          <boxGeometry args={[0.02, 0.18, beam * 0.95]} />
          <meshStandardMaterial color="#20303c" roughness={0.2} metalness={0.4} />
        </mesh>
        <mesh position={[-0.55, 2.1, 0]} castShadow>
          <cylinderGeometry args={[0.2, 0.26, 0.9, 10]} />
          <meshStandardMaterial color="#c8603a" roughness={0.6} />
        </mesh>
      </group>
      <instancedMesh ref={containers} args={[undefined, undefined, layout.length]} castShadow>
        <boxGeometry args={[1.22, 0.52, (beam / 3) * 0.88]} />
        <meshStandardMaterial roughness={0.75} />
      </instancedMesh>
    </group>
  );
});
