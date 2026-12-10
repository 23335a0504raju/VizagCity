import { SITES } from '../../data/sites';

const STONE = '#d8c4a0';
const STONE_DARK = '#b89f78';

/** Simplified Kalinga-style hill temple: a curvilinear rekha tower over a pillared hall. */
export function Simhachalam() {
  const { x, y, z } = SITES.simhachalam;
  const tiers = [0, 1, 2, 3, 4, 5, 6];
  return (
    <group position={[x, y - 0.3, z]} rotation={[0, Math.PI / 2, 0]}>
      <mesh position={[0, 0.5, 0]} receiveShadow castShadow>
        <boxGeometry args={[11, 1, 9]} />
        <meshStandardMaterial color="#cdbb9a" roughness={0.9} />
      </mesh>
      {/* Main tower (vimana) */}
      <group position={[0, 1, -1.4]}>
        {tiers.map((t) => {
          const w = 3.6 - t * 0.38;
          return (
            <mesh key={t} position={[0, 0.5 + t * 0.85, 0]} castShadow>
              <boxGeometry args={[w, 0.85, w]} />
              <meshStandardMaterial color={t % 2 === 0 ? STONE : STONE_DARK} roughness={0.85} />
            </mesh>
          );
        })}
        <mesh position={[0, 6.6, 0]} castShadow>
          <cylinderGeometry args={[0.9, 1.0, 0.35, 16]} />
          <meshStandardMaterial color={STONE_DARK} roughness={0.85} />
        </mesh>
        <mesh position={[0, 7.15, 0]} castShadow>
          <sphereGeometry args={[0.38, 14, 10]} />
          <meshStandardMaterial color="#d9a441" metalness={0.75} roughness={0.3} />
        </mesh>
        <mesh position={[0, 7.75, 0]}>
          <coneGeometry args={[0.12, 0.7, 8]} />
          <meshStandardMaterial color="#d9a441" metalness={0.75} roughness={0.3} />
        </mesh>
      </group>
      {/* Mandapa */}
      <group position={[0, 1, 2.4]}>
        <mesh position={[0, 0.15, 0]} receiveShadow>
          <boxGeometry args={[5.2, 0.3, 3.6]} />
          <meshStandardMaterial color={STONE} roughness={0.9} />
        </mesh>
        {[-2.1, -0.7, 0.7, 2.1].flatMap((px) =>
          [-1.4, 1.4].map((pz) => (
            <mesh key={`${px}${pz}`} position={[px, 1.15, pz]} castShadow>
              <boxGeometry args={[0.32, 1.7, 0.32]} />
              <meshStandardMaterial color={STONE_DARK} roughness={0.85} />
            </mesh>
          )),
        )}
        <mesh position={[0, 2.2, 0]} castShadow>
          <boxGeometry args={[5.6, 0.4, 4.0]} />
          <meshStandardMaterial color={STONE} roughness={0.85} />
        </mesh>
        <mesh position={[0, 2.75, 0]} castShadow>
          <boxGeometry args={[4.4, 0.7, 2.8]} />
          <meshStandardMaterial color={STONE_DARK} roughness={0.85} />
        </mesh>
      </group>
      {/* Pilgrim steps descending east */}
      {[0, 1, 2, 3].map((s) => (
        <mesh key={s} position={[0, 0.85 - s * 0.32, 5 + s * 0.8]} receiveShadow castShadow>
          <boxGeometry args={[3, 0.3, 0.8]} />
          <meshStandardMaterial color="#c3b08e" roughness={0.9} />
        </mesh>
      ))}
    </group>
  );
}
