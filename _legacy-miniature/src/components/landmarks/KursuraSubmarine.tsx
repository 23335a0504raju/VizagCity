import { useMemo } from 'react';
import { RoundedBox } from '@react-three/drei';
import * as THREE from 'three';
import { SITES } from '../../data/sites';

const HULL_PROFILE: [number, number][] = [
  [0, -5],
  [0.32, -4.75],
  [0.58, -4.25],
  [0.8, -3.3],
  [0.86, -1.5],
  [0.86, 2.6],
  [0.8, 3.6],
  [0.6, 4.4],
  [0.3, 4.88],
  [0, 5],
];

/** INS Kursura (S20) resting on its display cradle on RK Beach. Local +X is the bow. */
export function KursuraSubmarine() {
  const { x, y, z, rotY } = SITES.kursura;

  const hull = useMemo(() => {
    const pts = HULL_PROFILE.map(([r, h]) => new THREE.Vector2(r, h));
    const g = new THREE.LatheGeometry(pts, 32);
    g.rotateZ(-Math.PI / 2);
    return g;
  }, []);

  const band = useMemo(() => {
    const pts = HULL_PROFILE.slice(2, 8).map(([r, h]) => new THREE.Vector2(r + 0.012, h));
    const g = new THREE.LatheGeometry(pts, 32, Math.PI * 0.62, Math.PI * 0.76);
    g.rotateZ(-Math.PI / 2);
    return g;
  }, []);

  const hullY = 1.95;
  const dark = <meshStandardMaterial color="#1b2126" roughness={0.55} metalness={0.35} />;

  return (
    <group position={[x, y, z]} rotation={[0, rotY, 0]}>
      {/* Display plinth */}
      <mesh position={[0, 0.05, 0]} receiveShadow castShadow>
        <boxGeometry args={[12.2, 0.7, 3.2]} />
        <meshStandardMaterial color="#d6ccbb" roughness={0.9} />
      </mesh>
      <mesh position={[0, 0.42, 0]} receiveShadow>
        <boxGeometry args={[11.6, 0.06, 2.7]} />
        <meshStandardMaterial color="#b9ad98" roughness={0.95} />
      </mesh>
      {[-3.4, -1.2, 1.2, 3.4].map((cx) => (
        <mesh key={cx} position={[cx, 0.8, 0]} castShadow>
          <boxGeometry args={[0.5, 0.75, 1.9]} />
          <meshStandardMaterial color="#7f7a70" roughness={0.8} />
        </mesh>
      ))}
      {/* Visitor stair and gangway */}
      <mesh position={[0.6, 1.1, 1.45]} rotation={[0.55, 0, 0]} castShadow>
        <boxGeometry args={[0.9, 0.08, 1.7]} />
        <meshStandardMaterial color="#8a8f94" roughness={0.6} metalness={0.4} />
      </mesh>

      <group position={[0, hullY, 0]}>
        <mesh geometry={hull} castShadow receiveShadow>
          {dark}
        </mesh>
        <mesh geometry={band} castShadow>
          <meshStandardMaterial color="#7b2a22" roughness={0.6} />
        </mesh>
        {/* Deck casing */}
        <mesh position={[0.2, 0.82, 0]} castShadow>
          <boxGeometry args={[8.2, 0.18, 0.62]} />
          <meshStandardMaterial color="#353d44" roughness={0.7} />
        </mesh>
        {/* Sail / conning tower */}
        <RoundedBox args={[2.1, 1.25, 0.56]} radius={0.22} smoothness={3} position={[0.9, 1.45, 0]} castShadow>
          <meshStandardMaterial color="#20272d" roughness={0.5} metalness={0.3} />
        </RoundedBox>
        <mesh position={[1.65, 2.1, 0]} castShadow>
          <boxGeometry args={[0.5, 0.1, 0.5]} />
          <meshStandardMaterial color="#2b333a" roughness={0.6} />
        </mesh>
        {[0.6, 1.0, 1.3].map((mx, i) => (
          <mesh key={mx} position={[mx, 2.3 + i * 0.08, 0]} castShadow>
            <cylinderGeometry args={[0.04, 0.05, 0.9 + i * 0.25, 8]} />
            <meshStandardMaterial color="#545d65" metalness={0.6} roughness={0.4} />
          </mesh>
        ))}
        {/* Bow planes */}
        {[-1, 1].map((s) => (
          <mesh key={`bow${s}`} position={[3.7, 0.35, s * 0.95]} castShadow>
            <boxGeometry args={[0.6, 0.05, 0.4]} />
            {dark}
          </mesh>
        ))}
        {/* Stern cruciform fins */}
        <mesh position={[-4.35, 0, 0]} castShadow>
          <boxGeometry args={[0.7, 1.9, 0.06]} />
          {dark}
        </mesh>
        <mesh position={[-4.35, 0, 0]} castShadow>
          <boxGeometry args={[0.7, 0.06, 1.9]} />
          {dark}
        </mesh>
        {/* Three propellers, as on the Foxtrot class */}
        {[-0.55, 0, 0.55].map((pz) => (
          <group key={pz} position={[pz === 0 ? -5.05 : -4.6, pz === 0 ? 0 : -0.25, pz]} rotation={[0.4, 0, 0]}>
            <mesh rotation={[0, 0, Math.PI / 2]}>
              <cylinderGeometry args={[0.05, 0.08, 0.25, 8]} />
              <meshStandardMaterial color="#b08d57" metalness={0.8} roughness={0.3} />
            </mesh>
            {[0, 1, 2, 3].map((b) => (
              <mesh key={b} rotation={[(b * Math.PI) / 2, 0, 0]} position={[0, 0, 0]}>
                <boxGeometry args={[0.04, 0.5, 0.12]} />
                <meshStandardMaterial color="#b08d57" metalness={0.8} roughness={0.3} />
              </mesh>
            ))}
          </group>
        ))}
      </group>
    </group>
  );
}
