import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { SITES } from '../../data/sites';
import { envState } from '../../store/envState';
import { heightAt } from '../../utils/geo';

const MARBLE = '#f4f0e6';

/** Stylised seated Shiva–Parvati pair facing the sea (+X). */
function ShivaParvati() {
  const marble = <meshStandardMaterial color={MARBLE} roughness={0.55} />;
  return (
    <group>
      <mesh position={[0, 0.4, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[2.1, 2.3, 0.8, 32]} />
        <meshStandardMaterial color="#cfc6b4" roughness={0.85} />
      </mesh>
      <mesh position={[0, 1.0, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[1.6, 1.75, 0.5, 32]} />
        <meshStandardMaterial color="#e6dfd1" roughness={0.75} />
      </mesh>
      <mesh position={[0.1, 1.45, 0]} castShadow>
        <boxGeometry args={[1.5, 0.4, 2.5]} />
        {marble}
      </mesh>

      {/* Shiva */}
      <group position={[0, 1.65, -0.62]}>
        <mesh position={[0.2, 0.22, 0]} castShadow>
          <boxGeometry args={[1.05, 0.44, 1.0]} />
          {marble}
        </mesh>
        <mesh position={[-0.05, 1.0, 0]} castShadow>
          <capsuleGeometry args={[0.34, 0.75, 6, 14]} />
          {marble}
        </mesh>
        <mesh position={[-0.05, 1.8, 0]} castShadow>
          <sphereGeometry args={[0.27, 16, 12]} />
          {marble}
        </mesh>
        <mesh position={[-0.08, 2.18, 0]} castShadow>
          <coneGeometry args={[0.17, 0.5, 12]} />
          {marble}
        </mesh>
        <mesh position={[-0.02, 2.05, 0.12]} rotation={[0, 0, 0.5]}>
          <torusGeometry args={[0.08, 0.02, 6, 12, Math.PI]} />
          {marble}
        </mesh>
        <mesh position={[0.25, 1.0, -0.38]} rotation={[0.2, 0, -0.9]} castShadow>
          <capsuleGeometry args={[0.1, 0.55, 4, 8]} />
          {marble}
        </mesh>
        {/* Trishul */}
        <group position={[0.15, 0.2, -0.78]}>
          <mesh position={[0, 1.2, 0]} castShadow>
            <cylinderGeometry args={[0.035, 0.035, 2.6, 8]} />
            {marble}
          </mesh>
          {[-0.14, 0, 0.14].map((o) => (
            <mesh key={o} position={[0, 2.62 + (o === 0 ? 0.08 : 0), o]} castShadow>
              <coneGeometry args={[0.04, 0.32, 6]} />
              {marble}
            </mesh>
          ))}
          <mesh position={[0, 2.45, 0]}>
            <boxGeometry args={[0.04, 0.05, 0.34]} />
            {marble}
          </mesh>
        </group>
      </group>

      {/* Parvati */}
      <group position={[0, 1.65, 0.62]} scale={0.9}>
        <mesh position={[0.2, 0.22, 0]} castShadow>
          <boxGeometry args={[1.0, 0.44, 0.95]} />
          {marble}
        </mesh>
        <mesh position={[-0.05, 1.0, 0]} castShadow>
          <capsuleGeometry args={[0.3, 0.75, 6, 14]} />
          {marble}
        </mesh>
        <mesh position={[-0.05, 1.78, 0]} castShadow>
          <sphereGeometry args={[0.25, 16, 12]} />
          {marble}
        </mesh>
        <mesh position={[-0.05, 2.12, 0]} castShadow>
          <cylinderGeometry args={[0.08, 0.17, 0.36, 12]} />
          <meshStandardMaterial color="#e9d9a8" roughness={0.4} metalness={0.3} />
        </mesh>
        <mesh position={[0.25, 1.0, 0.36]} rotation={[-0.2, 0, -0.9]} castShadow>
          <capsuleGeometry args={[0.09, 0.5, 4, 8]} />
          {marble}
        </mesh>
      </group>
    </group>
  );
}

function ViewDeck() {
  return (
    <group>
      <mesh position={[0, 0.12, 0]} receiveShadow castShadow>
        <cylinderGeometry args={[2.4, 2.4, 0.24, 28]} />
        <meshStandardMaterial color="#c9b79a" roughness={0.9} />
      </mesh>
      <mesh position={[0, 0.85, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[2.35, 0.04, 6, 40]} />
        <meshStandardMaterial color="#5a4b3c" roughness={0.6} />
      </mesh>
      {Array.from({ length: 6 }, (_, i) => {
        const a = (i / 6) * Math.PI * 2;
        return (
          <mesh key={i} position={[Math.cos(a) * 1.3, 1.1, Math.sin(a) * 1.3]} castShadow>
            <cylinderGeometry args={[0.07, 0.07, 1.8, 8]} />
            <meshStandardMaterial color="#efe8da" roughness={0.7} />
          </mesh>
        );
      })}
      <mesh position={[0, 2.35, 0]} castShadow>
        <coneGeometry args={[1.9, 0.9, 6]} />
        <meshStandardMaterial color="#b4553a" roughness={0.7} flatShading />
      </mesh>
    </group>
  );
}

function Station({ color }: { color: string }) {
  return (
    <group>
      <mesh position={[0, 1.1, 0]} castShadow receiveShadow>
        <boxGeometry args={[2.6, 2.2, 2.6]} />
        <meshStandardMaterial color="#efe9de" roughness={0.8} />
      </mesh>
      <mesh position={[0, 2.4, 0]} castShadow>
        <boxGeometry args={[3.0, 0.3, 3.0]} />
        <meshStandardMaterial color={color} roughness={0.7} />
      </mesh>
    </group>
  );
}

const CAR_COLORS = ['#c8603a', '#e0b13a', '#2f6f73', '#c8603a', '#e0b13a', '#2f6f73'];
const CARS_PER_LINE = 3;

export function Kailasagiri() {
  const summit = SITES.kailasagiri;
  const base = SITES.ropewayBase;
  const topStation = useMemo(() => new THREE.Vector3(summit.x + 4.5, summit.y, summit.z + 3.5), [summit]);
  const cars = useRef<(THREE.Group | null)[]>([]);
  const lampMaterial = useMemo(
    () => new THREE.MeshStandardMaterial({ color: '#3b3f44', emissive: new THREE.Color('#ffd49a'), emissiveIntensity: 0.2 }),
    [],
  );

  const ropeway = useMemo(() => {
    const a = new THREE.Vector3(base.x, base.y + 2.6, base.z);
    const b = new THREE.Vector3(topStation.x, topStation.y + 2.6, topStation.z);
    const dir = new THREE.Vector3().subVectors(b, a);
    const side = new THREE.Vector3(-dir.z, 0, dir.x).normalize().multiplyScalar(0.75);
    const makeCurve = (offset: THREE.Vector3) => {
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i <= 24; i++) {
        const t = i / 24;
        const p = new THREE.Vector3().lerpVectors(a, b, t).add(offset);
        p.y -= Math.sin(t * Math.PI) * 0.9;
        pts.push(p);
      }
      return new THREE.CatmullRomCurve3(pts);
    };
    const up = makeCurve(side);
    const down = makeCurve(side.clone().negate());
    const mid = new THREE.Vector3().lerpVectors(a, b, 0.48);
    const midGround = heightAt(mid.x, mid.z);
    return {
      up,
      down,
      upTube: new THREE.TubeGeometry(up, 64, 0.035, 5, false),
      downTube: new THREE.TubeGeometry(down, 64, 0.035, 5, false),
      yaw: Math.atan2(dir.x, dir.z),
      pylon: { x: mid.x, z: mid.z, ground: midGround, height: mid.y - Math.sin(0.48 * Math.PI) * 0.9 - midGround + 0.4 },
    };
  }, [base, topStation]);

  useFrame(({ clock }) => {
    const t = clock.elapsedTime * 0.028;
    cars.current.forEach((g, i) => {
      if (!g) return;
      const line = i < CARS_PER_LINE ? 'up' : 'down';
      const phase = (t + (i % CARS_PER_LINE) / CARS_PER_LINE) % 1;
      const u = line === 'up' ? phase : 1 - phase;
      const curve = line === 'up' ? ropeway.up : ropeway.down;
      const p = curve.getPointAt(u);
      g.position.set(p.x, p.y, p.z);
      g.rotation.z = Math.sin(clock.elapsedTime * 1.3 + i) * 0.04;
    });
    lampMaterial.emissiveIntensity = 0.2 + envState.night * 3;
  });

  return (
    <group>
      {/* Summit plateau, monument and view deck */}
      <group position={[summit.x, summit.y, summit.z]}>
        <mesh position={[0, -2.3, 0]} receiveShadow castShadow>
          <cylinderGeometry args={[7, 8.8, 5, 40]} />
          <meshStandardMaterial color="#8fa564" roughness={0.95} flatShading />
        </mesh>
        <mesh position={[0, 0.22, 0]} receiveShadow>
          <cylinderGeometry args={[5.2, 5.2, 0.06, 40]} />
          <meshStandardMaterial color="#d8c8a8" roughness={0.95} />
        </mesh>
        <group position={[2.2, 0.2, -1.6]} scale={1.25}>
          <ShivaParvati />
        </group>
        <group position={[-2.6, 0.2, 2.2]}>
          <ViewDeck />
        </group>
        {Array.from({ length: 10 }, (_, i) => {
          const a = (i / 10) * Math.PI * 2;
          return (
            <mesh key={i} position={[Math.cos(a) * 4.8, 0.7, Math.sin(a) * 4.8]} material={lampMaterial}>
              <cylinderGeometry args={[0.05, 0.05, 1.0, 6]} />
            </mesh>
          );
        })}
      </group>

      {/* Ropeway */}
      <group position={[base.x, base.y, base.z]} rotation={[0, ropeway.yaw, 0]}>
        <Station color="#c8603a" />
      </group>
      <group position={[topStation.x, topStation.y, topStation.z]} rotation={[0, ropeway.yaw, 0]}>
        <Station color="#2f6f73" />
      </group>
      <mesh geometry={ropeway.upTube}>
        <meshStandardMaterial color="#2a2d31" roughness={0.5} metalness={0.6} />
      </mesh>
      <mesh geometry={ropeway.downTube}>
        <meshStandardMaterial color="#2a2d31" roughness={0.5} metalness={0.6} />
      </mesh>
      <group position={[ropeway.pylon.x, ropeway.pylon.ground, ropeway.pylon.z]} rotation={[0, ropeway.yaw, 0]}>
        <mesh position={[0, ropeway.pylon.height / 2, 0]} castShadow>
          <boxGeometry args={[0.3, ropeway.pylon.height, 0.3]} />
          <meshStandardMaterial color="#6d747b" metalness={0.5} roughness={0.5} />
        </mesh>
        <mesh position={[0, ropeway.pylon.height, 0]} castShadow>
          <boxGeometry args={[2.0, 0.18, 0.25]} />
          <meshStandardMaterial color="#6d747b" metalness={0.5} roughness={0.5} />
        </mesh>
      </group>
      {CAR_COLORS.map((color, i) => (
        <group
          key={i}
          ref={(el) => {
            cars.current[i] = el;
          }}
        >
          <group rotation={[0, ropeway.yaw, 0]}>
            <mesh position={[0, -0.35, 0]}>
              <cylinderGeometry args={[0.025, 0.025, 0.7, 4]} />
              <meshStandardMaterial color="#3a3d41" />
            </mesh>
            <mesh position={[0, -1.0, 0]} castShadow>
              <boxGeometry args={[0.75, 0.65, 0.75]} />
              <meshStandardMaterial color={color} roughness={0.5} />
            </mesh>
            <mesh position={[0, -0.95, 0]}>
              <boxGeometry args={[0.78, 0.25, 0.6]} />
              <meshStandardMaterial color="#1f2b35" roughness={0.15} metalness={0.5} />
            </mesh>
          </group>
        </group>
      ))}
    </group>
  );
}
