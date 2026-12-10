import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { envState } from '../../store/envState';
import { CargoShip } from './CargoShip';

const oceanVertex = /* glsl */ `
uniform float uTime;
varying vec3 vWorld;
varying vec3 vNormalW;
varying float vDist;
#include <fog_pars_vertex>

float g(float v) { return exp(-v * v); }
float shoreX(float z) {
  float x = 24.0 + 5.0 * sin(z * 0.028 + 0.6);
  x += 30.0 * g((z - 88.0) / 13.0);
  x -= 10.0 * g((z + 100.0) / 22.0);
  x += 8.0 * g((z + 72.0) / 12.0);
  x -= 22.0 * smoothstep(100.0, 125.0, z);
  return x;
}

float waveH(vec2 p, float amp) {
  float h = 0.0;
  h += sin(p.x * 0.18 + uTime * 1.05 + p.y * 0.05) * 0.36;
  h += sin(p.y * 0.21 - uTime * 0.85 + p.x * 0.11) * 0.2;
  h += sin((p.x + p.y) * 0.42 + uTime * 1.7) * 0.09;
  h += sin((p.x * 0.7 - p.y) * 0.9 + uTime * 2.3) * 0.035;
  return h * amp;
}

void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  float dist = wp.x - shoreX(wp.z);
  float amp = mix(0.12, 1.0, smoothstep(0.0, 34.0, dist));
  float h = waveH(wp.xz, amp);
  float e = 0.6;
  float hx = waveH(wp.xz + vec2(e, 0.0), amp);
  float hz = waveH(wp.xz + vec2(0.0, e), amp);
  vNormalW = normalize(vec3(h - hx, e, h - hz));
  wp.y += h;
  vWorld = wp.xyz;
  vDist = dist;
  vec4 mvPosition = viewMatrix * wp;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}
`;

const oceanFragment = /* glsl */ `
uniform float uTime;
uniform float uNight;
uniform vec3 uDeep;
uniform vec3 uShallow;
uniform vec3 uSky;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uFoam;
varying vec3 vWorld;
varying vec3 vNormalW;
varying float vDist;
#include <fog_pars_fragment>

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}

void main() {
  vec3 n = normalize(vNormalW);
  float r1 = noise(vWorld.xz * 0.55 + vec2(uTime * 0.35, 0.0)) - 0.5;
  float r2 = noise(vWorld.xz * 1.25 - vec2(0.0, uTime * 0.5)) - 0.5;
  n = normalize(n + vec3(r1, 0.0, r2) * 0.28);

  vec3 V = normalize(cameraPosition - vWorld);
  float fres = pow(1.0 - max(dot(n, V), 0.0), 4.0);
  float shallow = 1.0 - smoothstep(0.0, 26.0, vDist);
  vec3 col = mix(uDeep, uShallow, shallow * 0.85);
  col = mix(col, uSky, clamp(fres * 0.9, 0.0, 0.8));

  vec3 L = normalize(uSunDir);
  vec3 H = normalize(L + V);
  float above = smoothstep(-0.02, 0.05, L.y);
  float spec = pow(max(dot(n, H), 0.0), mix(260.0, 520.0, uNight));
  col += uSunColor * spec * mix(1.8, 1.1, uNight) * above;
  col += uSunColor * pow(max(dot(reflect(-V, n), L), 0.0), 22.0) * 0.16 * above;

  float f = noise(vWorld.xz * vec2(0.9, 0.35) + vec2(uTime * 0.25, 0.0));
  float surf = 0.5 + 0.5 * sin(vDist * 1.7 - uTime * 2.1 + f * 3.0);
  float band = 1.0 - smoothstep(0.0, 3.4, vDist);
  float foam = band * smoothstep(0.4, 0.8, surf * 0.6 + f * 0.6);
  foam += 1.0 - smoothstep(-0.3, 0.9, vDist);
  col = mix(col, uFoam, clamp(foam, 0.0, 1.0) * 0.85);

  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}
`;

interface Voyage {
  x: number;
  z: number;
  speed: number;
  length: number;
  hull: string;
  seed: number;
}

const VOYAGES: Voyage[] = [
  { x: 108, z: -60, speed: 1.4, length: 15, hull: '#1f3346', seed: 2 },
  { x: 160, z: 90, speed: -1.0, length: 18, hull: '#2b2f36', seed: 5 },
  { x: 225, z: -170, speed: 0.75, length: 16, hull: '#33465a', seed: 9 },
];

const LANE_MIN = -260;
const LANE_MAX = 260;

export function BayOfBengal() {
  const ships = useRef<(THREE.Group | null)[]>([]);
  const progress = useRef(VOYAGES.map((v) => v.z));

  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: oceanVertex,
        fragmentShader: oceanFragment,
        fog: true,
        uniforms: THREE.UniformsUtils.merge([
          THREE.UniformsLib.fog,
          {
            uTime: { value: 0 },
            uNight: { value: 0 },
            uDeep: { value: new THREE.Color() },
            uShallow: { value: new THREE.Color() },
            uSky: { value: new THREE.Color() },
            uSunDir: { value: new THREE.Vector3(0, 1, 0) },
            uSunColor: { value: new THREE.Color() },
            uFoam: { value: new THREE.Color() },
          },
        ]),
      }),
    [],
  );

  const geometry = useMemo(() => {
    const geo = new THREE.PlaneGeometry(820, 720, 260, 230);
    geo.rotateX(-Math.PI / 2);
    geo.translate(170, 0, 0);
    return geo;
  }, []);

  // Coarse, slightly lowered outer sea so the horizon never shows an edge.
  const farGeometry = useMemo(() => {
    const geo = new THREE.PlaneGeometry(4200, 4200, 90, 90);
    geo.rotateX(-Math.PI / 2);
    geo.translate(170, -1.6, 0);
    return geo;
  }, []);

  useFrame(({ clock }, delta) => {
    const t = clock.elapsedTime;
    const u = material.uniforms;
    u.uTime.value = t;
    u.uNight.value = envState.night;
    (u.uDeep.value as THREE.Color).copy(envState.oceanDeep);
    (u.uShallow.value as THREE.Color).copy(envState.oceanShallow);
    (u.uSky.value as THREE.Color).copy(envState.skyHorizon);
    (u.uSunDir.value as THREE.Vector3).copy(envState.sunDir);
    (u.uSunColor.value as THREE.Color).copy(envState.sunColor);
    (u.uFoam.value as THREE.Color).copy(envState.foam);

    VOYAGES.forEach((v, i) => {
      const g = ships.current[i];
      if (!g) return;
      let z = progress.current[i] + v.speed * Math.min(delta, 0.1);
      if (z > LANE_MAX) z = LANE_MIN;
      if (z < LANE_MIN) z = LANE_MAX;
      progress.current[i] = z;
      g.position.set(v.x, Math.sin(t * 0.8 + i * 2.1) * 0.14 - 0.05, z);
      g.rotation.set(Math.sin(t * 0.6 + i) * 0.015, v.speed > 0 ? -Math.PI / 2 : Math.PI / 2, Math.sin(t * 0.7 + i * 1.3) * 0.02);
    });
  });

  return (
    <group>
      <mesh geometry={geometry} material={material} />
      <mesh geometry={farGeometry} material={material} />
      {VOYAGES.map((v, i) => (
        <CargoShip
          key={v.seed}
          ref={(el) => {
            ships.current[i] = el;
          }}
          length={v.length}
          beam={v.length * 0.19}
          hullColor={v.hull}
          seed={v.seed}
        />
      ))}
    </group>
  );
}
