import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { TIME_PRESETS, type TimePreset } from '../../data/timePresets';
import { envState } from '../../store/envState';
import { useCityStore } from '../../store/useCityStore';
import { mulberry32 } from '../../utils/random';

const SKY_RADIUS = 1500;

const skyVertex = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const skyFragment = /* glsl */ `
uniform vec3 uTop;
uniform vec3 uHorizon;
uniform vec3 uBottom;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform float uGlow;
uniform float uDisc;
varying vec3 vDir;
void main() {
  vec3 d = normalize(vDir);
  float h = d.y;
  vec3 col = mix(uHorizon, uTop, pow(smoothstep(0.0, 0.65, h), 0.75));
  col = mix(col, uBottom, smoothstep(0.0, -0.25, h));
  float s = max(dot(d, normalize(uSunDir)), 0.0);
  col += uSunColor * (pow(s, 6.0) * 0.28 + pow(s, 48.0) * 0.45) * uGlow;
  col += uSunColor * smoothstep(0.9988, 0.9994, s) * 2.2 * uDisc;
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

function clonePreset(p: TimePreset): TimePreset {
  return {
    ...p,
    skyTop: p.skyTop.clone(),
    skyHorizon: p.skyHorizon.clone(),
    skyBottom: p.skyBottom.clone(),
    fogColor: p.fogColor.clone(),
    sunDir: p.sunDir.clone(),
    sunColor: p.sunColor.clone(),
    hemiSky: p.hemiSky.clone(),
    hemiGround: p.hemiGround.clone(),
    oceanDeep: p.oceanDeep.clone(),
    oceanShallow: p.oceanShallow.clone(),
    foam: p.foam.clone(),
  };
}

function lerpPreset(cur: TimePreset, target: TimePreset, k: number) {
  const n = (a: number, b: number) => a + (b - a) * k;
  cur.skyTop.lerp(target.skyTop, k);
  cur.skyHorizon.lerp(target.skyHorizon, k);
  cur.skyBottom.lerp(target.skyBottom, k);
  cur.fogColor.lerp(target.fogColor, k);
  cur.sunDir.lerp(target.sunDir, k).normalize();
  cur.sunColor.lerp(target.sunColor, k);
  cur.hemiSky.lerp(target.hemiSky, k);
  cur.hemiGround.lerp(target.hemiGround, k);
  cur.oceanDeep.lerp(target.oceanDeep, k);
  cur.oceanShallow.lerp(target.oceanShallow, k);
  cur.foam.lerp(target.foam, k);
  cur.fogDensity = n(cur.fogDensity, target.fogDensity);
  cur.sunIntensity = n(cur.sunIntensity, target.sunIntensity);
  cur.sunGlow = n(cur.sunGlow, target.sunGlow);
  cur.sunDisc = n(cur.sunDisc, target.sunDisc);
  cur.hemiIntensity = n(cur.hemiIntensity, target.hemiIntensity);
  cur.ambient = n(cur.ambient, target.ambient);
  cur.envIntensity = n(cur.envIntensity, target.envIntensity);
  cur.exposure = n(cur.exposure, target.exposure);
  cur.night = n(cur.night, target.night);
}

export function EnvironmentRig() {
  const timeOfDay = useCityStore((s) => s.timeOfDay);
  const scene = useThree((s) => s.scene);
  const gl = useThree((s) => s.gl);

  const sun = useRef<THREE.DirectionalLight>(null);
  const hemi = useRef<THREE.HemisphereLight>(null);
  const ambient = useRef<THREE.AmbientLight>(null);
  const dome = useRef<THREE.Group>(null);

  const current = useMemo(() => clonePreset(TIME_PRESETS[useCityStore.getState().timeOfDay]), []);
  const fog = useMemo(() => new THREE.FogExp2(current.fogColor.getHex(), current.fogDensity), [current]);

  const skyMaterial = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: skyVertex,
        fragmentShader: skyFragment,
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
        uniforms: {
          uTop: { value: current.skyTop.clone() },
          uHorizon: { value: current.skyHorizon.clone() },
          uBottom: { value: current.skyBottom.clone() },
          uSunDir: { value: current.sunDir.clone() },
          uSunColor: { value: current.sunColor.clone() },
          uGlow: { value: current.sunGlow },
          uDisc: { value: current.sunDisc },
        },
      }),
    [current],
  );

  const stars = useMemo(() => {
    const rng = mulberry32(3);
    const count = 1600;
    const pos = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const theta = rng() * Math.PI * 2;
      const y = 0.04 + rng() * 0.96;
      const r = Math.sqrt(1 - y * y);
      const radius = SKY_RADIUS * 0.92;
      pos[i * 3] = Math.cos(theta) * r * radius;
      pos[i * 3 + 1] = y * radius;
      pos[i * 3 + 2] = Math.sin(theta) * r * radius;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const mat = new THREE.PointsMaterial({
      color: '#e8efff',
      size: 1.6,
      sizeAttenuation: false,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      fog: false,
    });
    return new THREE.Points(geo, mat);
  }, []);

  useEffect(() => {
    scene.fog = fog;
    return () => {
      scene.fog = null;
    };
  }, [scene, fog]);

  useEffect(() => {
    const pmrem = new THREE.PMREMGenerator(gl);
    const room = new RoomEnvironment();
    const target = pmrem.fromScene(room, 0.04);
    scene.environment = target.texture;
    return () => {
      scene.environment = null;
      target.dispose();
      pmrem.dispose();
    };
  }, [gl, scene]);

  useFrame(({ camera }, delta) => {
    const k = 1 - Math.exp(-Math.min(delta, 0.1) * 1.6);
    lerpPreset(current, TIME_PRESETS[timeOfDay], k);

    fog.color.copy(current.fogColor);
    fog.density = current.fogDensity;
    scene.environmentIntensity = current.envIntensity;
    gl.toneMappingExposure = current.exposure;

    const u = skyMaterial.uniforms;
    (u.uTop.value as THREE.Color).copy(current.skyTop);
    (u.uHorizon.value as THREE.Color).copy(current.skyHorizon);
    (u.uBottom.value as THREE.Color).copy(current.skyBottom);
    (u.uSunDir.value as THREE.Vector3).copy(current.sunDir);
    (u.uSunColor.value as THREE.Color).copy(current.sunColor);
    u.uGlow.value = current.sunGlow;
    u.uDisc.value = current.sunDisc;

    if (dome.current) dome.current.position.copy(camera.position);
    (stars.material as THREE.PointsMaterial).opacity = THREE.MathUtils.smoothstep(current.night, 0.4, 1) * 0.95;
    stars.rotation.y += delta * 0.004;

    if (sun.current) {
      sun.current.position.copy(current.sunDir).multiplyScalar(220);
      sun.current.color.copy(current.sunColor);
      sun.current.intensity = current.sunIntensity;
    }
    if (hemi.current) {
      hemi.current.color.copy(current.hemiSky);
      hemi.current.groundColor.copy(current.hemiGround);
      hemi.current.intensity = current.hemiIntensity;
    }
    if (ambient.current) ambient.current.intensity = current.ambient;

    envState.night = current.night;
    envState.sunDir.copy(current.sunDir);
    envState.sunColor.copy(current.sunColor).multiplyScalar(Math.min(current.sunIntensity / 2.4, 1.15));
    envState.skyHorizon.copy(current.skyHorizon);
    envState.oceanDeep.copy(current.oceanDeep);
    envState.oceanShallow.copy(current.oceanShallow);
    envState.foam.copy(current.foam);
  });

  return (
    <>
      <group ref={dome}>
        <mesh material={skyMaterial} renderOrder={-10} frustumCulled={false}>
          <sphereGeometry args={[SKY_RADIUS, 48, 24]} />
        </mesh>
        <primitive object={stars} />
      </group>
      <directionalLight
        ref={sun}
        castShadow
        position={[160, 100, 80]}
        shadow-mapSize={[2048, 2048]}
        shadow-bias={-0.0004}
        shadow-normalBias={0.6}
        shadow-camera-left={-170}
        shadow-camera-right={170}
        shadow-camera-top={170}
        shadow-camera-bottom={-170}
        shadow-camera-near={10}
        shadow-camera-far={520}
      />
      <hemisphereLight ref={hemi} />
      <ambientLight ref={ambient} />
    </>
  );
}
