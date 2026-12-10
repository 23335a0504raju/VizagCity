import { useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { SITES } from '../../data/sites';
import { envState } from '../../store/envState';
import { heightAt, shoreX } from '../../utils/geo';
import { mulberry32 } from '../../utils/random';
import { radialTexture } from '../../utils/textures';

const BEAM_LENGTH = 80;

const beamVertex = /* glsl */ `
varying float vAlong;
varying vec3 vN;
varying vec3 vView;
void main() {
  vAlong = position.x / ${BEAM_LENGTH.toFixed(1)};
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vN = normalize(normalMatrix * normal);
  vView = normalize(-mv.xyz);
  gl_Position = projectionMatrix * mv;
}
`;

const beamFragment = /* glsl */ `
uniform float uOpacity;
uniform vec3 uColor;
varying float vAlong;
varying vec3 vN;
varying vec3 vView;
void main() {
  float along = clamp(vAlong, 0.0, 1.0);
  float fall = pow(1.0 - along, 1.7);
  float rim = pow(abs(dot(normalize(vN), normalize(vView))), 1.4);
  gl_FragColor = vec4(uColor * (1.2 - along * 0.4), fall * rim * uOpacity);
}
`;

function Rocks() {
  const ref = useRef<THREE.InstancedMesh>(null);
  const rocks = useMemo(() => {
    const rng = mulberry32(61);
    const list: { x: number; y: number; z: number; s: number; r: number }[] = [];
    for (let z = 64; z <= 112; z += 1.1) {
      const x = shoreX(z) + rng() * 6 - 1.5;
      const s = 0.5 + rng() * 1.3;
      list.push({ x, y: Math.max(heightAt(x, z), -0.8) + s * 0.2, z: z + (rng() - 0.5), s, r: rng() * Math.PI });
    }
    return list;
  }, []);
  const geometry = useMemo(() => new THREE.DodecahedronGeometry(1, 0), []);

  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    rocks.forEach((r, i) => {
      q.setFromEuler(e.set(r.r, r.r * 2, r.r * 0.5));
      m.compose(new THREE.Vector3(r.x, r.y, r.z), q, new THREE.Vector3(r.s, r.s * 0.7, r.s));
      mesh.setMatrixAt(i, m);
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [rocks]);

  return (
    <instancedMesh ref={ref} args={[geometry, undefined, rocks.length]} castShadow receiveShadow>
      <meshStandardMaterial color="#6f6356" roughness={0.95} flatShading />
    </instancedMesh>
  );
}

export function DolphinsNose() {
  const { x, y, z } = SITES.lighthouse;
  const beam = useRef<THREE.Group>(null);
  const halo = useRef<THREE.Sprite>(null);

  const beamGeometry = useMemo(() => {
    const g = new THREE.ConeGeometry(6, BEAM_LENGTH, 28, 1, true);
    g.translate(0, -BEAM_LENGTH / 2, 0);
    g.rotateZ(Math.PI / 2);
    return g;
  }, []);

  const beamMaterial = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: beamVertex,
        fragmentShader: beamFragment,
        uniforms: { uOpacity: { value: 0 }, uColor: { value: new THREE.Color('#fff0c4') } },
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
      }),
    [],
  );

  const lanternMaterial = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: '#e8f1f5',
        emissive: new THREE.Color('#ffe7a8'),
        emissiveIntensity: 0.3,
        roughness: 0.1,
        metalness: 0.2,
        transparent: true,
        opacity: 0.85,
      }),
    [],
  );

  const haloMaterial = useMemo(
    () =>
      new THREE.SpriteMaterial({
        map: radialTexture(),
        color: '#ffe3a0',
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    [],
  );

  useFrame((_, delta) => {
    const n = envState.night;
    if (beam.current) {
      beam.current.rotation.y += Math.min(delta, 0.1) * 0.55;
      beam.current.visible = n > 0.02;
    }
    beamMaterial.uniforms.uOpacity.value = n * 0.5;
    lanternMaterial.emissiveIntensity = 0.3 + n * 4;
    haloMaterial.opacity = n * 0.9;
    if (halo.current) halo.current.visible = n > 0.02;
  });

  const bands = [0, 1, 2, 3, 4, 5];
  const bandH = 1.05;

  return (
    <group>
      <Rocks />
      <group position={[x, y - 0.2, z]}>
        {/* Keeper's quarters */}
        <mesh position={[-2.6, 0.8, 1.2]} castShadow receiveShadow>
          <boxGeometry args={[3, 1.6, 2.2]} />
          <meshStandardMaterial color="#f1ede4" roughness={0.8} />
        </mesh>
        <mesh position={[-2.6, 1.75, 1.2]} castShadow>
          <boxGeometry args={[3.3, 0.25, 2.5]} />
          <meshStandardMaterial color="#b4553a" roughness={0.7} />
        </mesh>
        <mesh position={[0, 0.3, 0]} castShadow receiveShadow>
          <cylinderGeometry args={[1.6, 1.8, 0.6, 24]} />
          <meshStandardMaterial color="#d9d2c4" roughness={0.85} />
        </mesh>
        {/* Banded tower */}
        {bands.map((b) => {
          const r0 = 1.0 - b * 0.05;
          const r1 = 1.0 - (b + 1) * 0.05;
          return (
            <mesh key={b} position={[0, 0.6 + bandH * (b + 0.5), 0]} castShadow>
              <cylinderGeometry args={[r1, r0, bandH, 24]} />
              <meshStandardMaterial color={b % 2 === 0 ? '#f6f3ec' : '#c13d2e'} roughness={0.6} />
            </mesh>
          );
        })}
        <group position={[0, 0.6 + bandH * bands.length, 0]}>
          <mesh position={[0, 0.08, 0]} castShadow>
            <cylinderGeometry args={[1.05, 1.0, 0.16, 24]} />
            <meshStandardMaterial color="#2c3135" roughness={0.5} metalness={0.5} />
          </mesh>
          <mesh position={[0, 0.5, 0]} rotation={[Math.PI / 2, 0, 0]}>
            <torusGeometry args={[1.0, 0.025, 6, 32]} />
            <meshStandardMaterial color="#2c3135" metalness={0.5} />
          </mesh>
          <mesh position={[0, 0.6, 0]} material={lanternMaterial}>
            <cylinderGeometry args={[0.55, 0.55, 0.9, 16]} />
          </mesh>
          <mesh position={[0, 1.05, 0]} castShadow>
            <sphereGeometry args={[0.6, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2]} />
            <meshStandardMaterial color="#c13d2e" roughness={0.5} />
          </mesh>
          <mesh position={[0, 1.75, 0]}>
            <coneGeometry args={[0.06, 0.5, 6]} />
            <meshStandardMaterial color="#2c3135" />
          </mesh>
          <sprite ref={halo} material={haloMaterial} position={[0, 0.6, 0]} scale={[7, 7, 7]} />
          <group ref={beam} position={[0, 0.6, 0]}>
            <mesh geometry={beamGeometry} material={beamMaterial} renderOrder={5} />
            <mesh geometry={beamGeometry} material={beamMaterial} rotation={[0, Math.PI, 0]} renderOrder={5} />
          </group>
        </group>
      </group>
    </group>
  );
}
