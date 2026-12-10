import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { SITES } from '../../data/sites';

function planform(points: [number, number][], thickness: number): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape(points.map(([a, b]) => new THREE.Vector2(a, b)));
  const g = new THREE.ExtrudeGeometry(shape, { depth: thickness, bevelEnabled: false });
  return g;
}

const WING: [number, number][] = [
  [0.9, 0.5],
  [-2.2, 6.2],
  [-3.0, 6.2],
  [-1.4, 0.5],
  [-1.4, -0.5],
  [-3.0, -6.2],
  [-2.2, -6.2],
  [0.9, -0.5],
];
const TAILPLANE: [number, number][] = [
  [-3.7, 0.3],
  [-5.0, 2.6],
  [-5.5, 2.6],
  [-4.7, 0.3],
  [-4.7, -0.3],
  [-5.5, -2.6],
  [-5.0, -2.6],
  [-3.7, -0.3],
];
const FIN: [number, number][] = [
  [-3.2, 0.3],
  [-4.9, 2.7],
  [-5.5, 2.7],
  [-5.2, 0.3],
];

const ENGINE_Z = [-4.4, -2.2, 2.2, 4.4];
const leadingEdgeX = (z: number) => 0.9 - (Math.abs(z) - 0.5) * (3.1 / 5.7);

/** Tupolev Tu-142M on its raised museum plinth. Local +X is the nose. */
export function Tu142Aircraft() {
  const { x, y, z, rotY } = SITES.tu142;
  const frontProps = useRef<(THREE.Group | null)[]>([]);
  const rearProps = useRef<(THREE.Group | null)[]>([]);

  const geos = useMemo(() => {
    const wing = planform(WING, 0.14);
    wing.rotateX(Math.PI / 2);
    const tail = planform(TAILPLANE, 0.1);
    tail.rotateX(Math.PI / 2);
    const fin = planform(FIN, 0.12);
    fin.translate(0, 0, -0.06);
    return { wing, tail, fin };
  }, []);

  useFrame((_, delta) => {
    const step = Math.min(delta, 0.1) * 1.4;
    frontProps.current.forEach((p) => p && (p.rotation.x += step));
    rearProps.current.forEach((p) => p && (p.rotation.x -= step));
  });

  const skin = <meshStandardMaterial color="#d7dbde" roughness={0.45} metalness={0.35} />;
  const grey = <meshStandardMaterial color="#9aa3aa" roughness={0.5} metalness={0.4} />;
  const prop = <meshStandardMaterial color="#2a2f34" roughness={0.6} metalness={0.3} />;

  return (
    <group position={[x, y, z]} rotation={[0, rotY, 0]}>
      {/* Plinth and landscaped forecourt */}
      <mesh position={[0, 0.1, 0]} receiveShadow>
        <cylinderGeometry args={[7.6, 7.8, 0.6, 48]} />
        <meshStandardMaterial color="#d9cfbd" roughness={0.92} />
      </mesh>
      <mesh position={[0, 0.42, 0]} receiveShadow>
        <cylinderGeometry args={[6.6, 6.6, 0.06, 48]} />
        <meshStandardMaterial color="#7f9c58" roughness={0.95} />
      </mesh>
      {[
        [1.6, 0],
        [-2.2, 1.8],
        [-2.2, -1.8],
        [-4.2, 0],
      ].map(([px, pz]) => (
        <mesh key={`${px}${pz}`} position={[px, 1.2, pz]} castShadow>
          <cylinderGeometry args={[0.16, 0.22, 1.7, 10]} />
          <meshStandardMaterial color="#8d8a84" roughness={0.8} />
        </mesh>
      ))}

      <group position={[0, 2.6, 0]}>
        {/* Fuselage */}
        <mesh rotation={[0, 0, Math.PI / 2]} castShadow receiveShadow>
          <cylinderGeometry args={[0.52, 0.5, 9, 20]} />
          {skin}
        </mesh>
        <mesh position={[5.3, 0, 0]} rotation={[0, 0, -Math.PI / 2]} castShadow>
          <coneGeometry args={[0.52, 1.6, 20]} />
          {skin}
        </mesh>
        <mesh position={[5.1, 0.28, 0]} castShadow>
          <sphereGeometry args={[0.3, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2]} />
          <meshStandardMaterial color="#2c3d4c" roughness={0.15} metalness={0.6} />
        </mesh>
        <mesh position={[6.5, 0.12, 0]} rotation={[0, 0, Math.PI / 2]}>
          <cylinderGeometry args={[0.03, 0.04, 1.2, 6]} />
          {grey}
        </mesh>
        <mesh position={[-5.4, 0.1, 0]} rotation={[0, 0, Math.PI / 2]} castShadow>
          <coneGeometry args={[0.5, 1.8, 20]} />
          {skin}
        </mesh>
        {/* Cheatline */}
        <mesh rotation={[0, 0, Math.PI / 2]} position={[0.3, 0, 0]}>
          <cylinderGeometry args={[0.525, 0.525, 7.6, 20, 1, true, Math.PI * 0.42, Math.PI * 0.16]} />
          <meshStandardMaterial color="#2f4f6f" roughness={0.5} side={THREE.DoubleSide} />
        </mesh>
        <mesh rotation={[0, 0, Math.PI / 2]} position={[0.3, 0, 0]}>
          <cylinderGeometry args={[0.525, 0.525, 7.6, 20, 1, true, Math.PI * 1.42, Math.PI * 0.16]} />
          <meshStandardMaterial color="#2f4f6f" roughness={0.5} side={THREE.DoubleSide} />
        </mesh>
        {/* Indian roundels */}
        {[-1, 1].map((side) => (
          <group key={side} position={[-2.6, 0.05, side * 0.53]} rotation={[0, side > 0 ? 0 : Math.PI, 0]}>
            <mesh>
              <circleGeometry args={[0.24, 20]} />
              <meshStandardMaterial color="#ff9933" />
            </mesh>
            <mesh position={[0, 0, 0.002]}>
              <circleGeometry args={[0.16, 20]} />
              <meshStandardMaterial color="#ffffff" />
            </mesh>
            <mesh position={[0, 0, 0.004]}>
              <circleGeometry args={[0.08, 20]} />
              <meshStandardMaterial color="#138808" />
            </mesh>
          </group>
        ))}

        {/* Wings, tailplane, fin */}
        <mesh geometry={geos.wing} position={[0, -0.1, 0]} castShadow receiveShadow>
          {skin}
        </mesh>
        <mesh geometry={geos.tail} position={[0, 0.25, 0]} castShadow>
          {skin}
        </mesh>
        <mesh geometry={geos.fin} position={[0, 0.3, 0]} castShadow>
          {skin}
        </mesh>
        <mesh position={[-5.25, 3.05, 0]} rotation={[0, 0, Math.PI / 2]} castShadow>
          <capsuleGeometry args={[0.12, 0.7, 4, 8]} />
          {grey}
        </mesh>

        {/* Four NK-12 turboprops, each with a contra-rotating propeller pair */}
        {ENGINE_Z.map((ez, i) => {
          const lx = leadingEdgeX(ez);
          return (
            <group key={ez} position={[lx - 0.5, -0.2, ez]}>
              <mesh rotation={[0, 0, Math.PI / 2]} castShadow>
                <cylinderGeometry args={[0.26, 0.2, 2.1, 14]} />
                {grey}
              </mesh>
              <mesh position={[1.32, 0, 0]} rotation={[0, 0, -Math.PI / 2]} castShadow>
                <coneGeometry args={[0.16, 0.5, 14]} />
                {skin}
              </mesh>
              {[
                { ref: frontProps, x: 1.18, offset: 0 },
                { ref: rearProps, x: 1.02, offset: Math.PI / 4 },
              ].map((p, j) => (
                <group
                  key={j}
                  position={[p.x, 0, 0]}
                  rotation={[p.offset, 0, 0]}
                  ref={(el) => {
                    p.ref.current[i] = el;
                  }}
                >
                  {[0, 1, 2, 3].map((b) => (
                    <mesh key={b} rotation={[(b * Math.PI) / 2, 0, 0]} position={[0, 0, 0]}>
                      <boxGeometry args={[0.04, 1.5, 0.12]} />
                      {prop}
                    </mesh>
                  ))}
                </group>
              ))}
            </group>
          );
        })}

        {/* Landing gear */}
        {[
          [3.6, 0],
          [-1.1, 2.2],
          [-1.1, -2.2],
        ].map(([gx, gz]) => (
          <group key={`${gx}${gz}`} position={[gx, -0.75, gz]}>
            <mesh castShadow>
              <cylinderGeometry args={[0.05, 0.05, 0.9, 6]} />
              {grey}
            </mesh>
            <mesh position={[0, -0.5, 0]} rotation={[Math.PI / 2, 0, 0]} castShadow>
              <cylinderGeometry args={[0.2, 0.2, 0.3, 12]} />
              {prop}
            </mesh>
          </group>
        ))}
      </group>
    </group>
  );
}
