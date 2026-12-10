import { useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { SITES } from '../../data/sites';

/** Victory at Sea war memorial: a granite plaza, a tapering white column and an eternal flame. */
export function VictoryAtSea() {
  const { x, y, z } = SITES.victoryAtSea;
  const flame = useRef<THREE.Mesh>(null);

  useFrame(({ clock }) => {
    const f = flame.current;
    if (!f) return;
    const t = clock.elapsedTime;
    const s = 1 + Math.sin(t * 9) * 0.08 + Math.sin(t * 13.7) * 0.05;
    f.scale.set(1, s, 1);
  });

  return (
    <group position={[x, y - 0.1, z]}>
      <mesh position={[0, 0.12, 0]} receiveShadow castShadow>
        <cylinderGeometry args={[2.3, 2.5, 0.35, 36]} />
        <meshStandardMaterial color="#8d8a86" roughness={0.75} />
      </mesh>
      <mesh position={[0, 0.34, 0]} receiveShadow>
        <cylinderGeometry args={[1.7, 1.7, 0.12, 36]} />
        <meshStandardMaterial color="#d9d3c7" roughness={0.6} />
      </mesh>
      <mesh position={[0, 2.35, 0]} castShadow>
        <cylinderGeometry args={[0.22, 0.42, 3.9, 4]} />
        <meshStandardMaterial color="#f3f0ea" roughness={0.45} flatShading />
      </mesh>
      <mesh position={[0, 4.4, 0]} castShadow>
        <cylinderGeometry args={[0.45, 0.25, 0.22, 16]} />
        <meshStandardMaterial color="#9a7b3c" metalness={0.7} roughness={0.35} />
      </mesh>
      <mesh ref={flame} position={[0, 4.75, 0]}>
        <coneGeometry args={[0.2, 0.6, 10]} />
        <meshStandardMaterial color="#ffb347" emissive="#ff7a1a" emissiveIntensity={3} toneMapped={false} />
      </mesh>
      {[0, 1, 2, 3].map((i) => {
        const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
        return (
          <group key={i} position={[Math.cos(a) * 1.45, 0.4, Math.sin(a) * 1.45]}>
            <mesh position={[0, 0.45, 0]} castShadow>
              <boxGeometry args={[0.3, 0.9, 0.3]} />
              <meshStandardMaterial color="#e6e0d4" roughness={0.6} />
            </mesh>
            <mesh position={[0, 1.0, 0]}>
              <sphereGeometry args={[0.12, 10, 8]} />
              <meshStandardMaterial color="#9a7b3c" metalness={0.7} roughness={0.35} />
            </mesh>
          </group>
        );
      })}
    </group>
  );
}
