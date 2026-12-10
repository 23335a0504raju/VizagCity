import { useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { SITES } from '../../data/sites';
import { envState } from '../../store/envState';
import { heightAt, isHeadland, shoreX, slopeAt, zoneOf } from '../../utils/geo';
import { mulberry32, pick } from '../../utils/random';
import { ROAD_Z_END, ROAD_Z_START, roadSlope, roadX } from '../../utils/road';
import { radialTexture } from '../../utils/textures';

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _e = new THREE.Euler();
const _c = new THREE.Color();
const UP = new THREE.Vector3(0, 1, 0);

function finalize(mesh: THREE.InstancedMesh) {
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.computeBoundingSphere();
}

const distToSegment2D = (px: number, pz: number, ax: number, az: number, bx: number, bz: number) => {
  const vx = bx - ax;
  const vz = bz - az;
  const t = Math.max(0, Math.min(1, ((px - ax) * vx + (pz - az) * vz) / (vx * vx + vz * vz)));
  return Math.hypot(px - (ax + vx * t), pz - (az + vz * t));
};

/* ---------------------------------- Palms --------------------------------- */

function Palms() {
  const trunks = useRef<THREE.InstancedMesh>(null);
  const crowns = useRef<THREE.InstancedMesh>(null);

  const palms = useMemo(() => {
    const rng = mulberry32(11);
    const list: { x: number; z: number; h: number; lean: number; yaw: number; s: number }[] = [];
    for (let z = -118; z <= 70; z += 3.3) {
      const sides = [4.6, -2.7];
      for (const off of sides) {
        if (off > 0 && z > 0 && z < 16) continue; // INS Kursura display area
        if (off > 0 && z > -20 && z < -10) continue; // Victory at Sea memorial
        if (off > 0 && z > -48 && z < -34) continue; // ropeway base
        const x = roadX(z) + off + (rng() - 0.5) * 0.6;
        const zz = z + (rng() - 0.5) * 1.2;
        list.push({ x, z: zz, h: 2.6 + rng() * 1.2, lean: (rng() - 0.5) * 0.3, yaw: rng() * Math.PI * 2, s: 0.85 + rng() * 0.35 });
      }
    }
    // Clusters at Rushikonda beach and in the Yarada cove
    const clusters: [number, number, number][] = [
      [-112, 20, 26],
      [156, 20, 18],
    ];
    for (const [z0, span, count] of clusters) {
      for (let i = 0; i < count; i++) {
        const z = z0 + rng() * span;
        const x = shoreX(z) - 5 - rng() * 4;
        list.push({ x, z, h: 2.4 + rng() * 1.4, lean: (rng() - 0.5) * 0.4, yaw: rng() * 6.28, s: 0.8 + rng() * 0.4 });
      }
    }
    return list;
  }, []);

  const geos = useMemo(() => {
    const trunk = new THREE.CylinderGeometry(0.09, 0.16, 1, 6);
    trunk.translate(0, 0.5, 0);
    const parts: THREE.BufferGeometry[] = [];
    const fronds = 8;
    for (let i = 0; i < fronds; i++) {
      const f = new THREE.BoxGeometry(0.34, 0.04, 1.7);
      f.translate(0, 0, 0.85);
      f.rotateX(0.45 + (i % 2) * 0.2);
      f.rotateY((i / fronds) * Math.PI * 2);
      parts.push(f);
    }
    const nuts = new THREE.SphereGeometry(0.2, 6, 5);
    nuts.translate(0, -0.12, 0);
    parts.push(nuts);
    const crown = mergeGeometries(parts) ?? new THREE.BoxGeometry(1, 0.1, 1);
    return { trunk, crown };
  }, []);

  useLayoutEffect(() => {
    const t = trunks.current;
    const c = crowns.current;
    if (!t || !c) return;
    const top = new THREE.Vector3();
    palms.forEach((p, i) => {
      const y = heightAt(p.x, p.z);
      _q.setFromEuler(_e.set(p.lean, p.yaw, p.lean * 0.6));
      _m.compose(_p.set(p.x, y, p.z), _q, _s.set(1, p.h, 1));
      t.setMatrixAt(i, _m);
      top.set(0, p.h, 0).applyQuaternion(_q).add(_p);
      _q2.setFromAxisAngle(UP, p.yaw * 1.7);
      _m.compose(top, _q2, _s.setScalar(p.s));
      c.setMatrixAt(i, _m);
      c.setColorAt(i, _c.set(pick(mulberry32(i + 3), ['#4f7d34', '#5d8a3a', '#46702f', '#6a9440'])));
    });
    finalize(t);
    finalize(c);
  }, [palms]);

  return (
    <group>
      <instancedMesh ref={trunks} args={[geos.trunk, undefined, palms.length]} castShadow>
        <meshStandardMaterial color="#8a6e4f" roughness={0.95} />
      </instancedMesh>
      <instancedMesh ref={crowns} args={[geos.crown, undefined, palms.length]} castShadow>
        <meshStandardMaterial roughness={0.85} flatShading />
      </instancedMesh>
    </group>
  );
}

/* -------------------------------- Hill trees ------------------------------ */

function HillTrees() {
  const ref = useRef<THREE.InstancedMesh>(null);

  const trees = useMemo(() => {
    const rng = mulberry32(23);
    const list: { x: number; y: number; z: number; s: number; color: string }[] = [];
    const greens = ['#3f6a33', '#4d7a3a', '#365c2c', '#5b8740', '#2f5428', '#6b8f45'];
    const kg = SITES.kailasagiri;
    const rb = SITES.ropewayBase;
    for (let i = 0; i < 40000 && list.length < 6500; i++) {
      const x = -240 + rng() * 300;
      const z = -250 + rng() * 500;
      const h = heightAt(x, z);
      if (h < 1.3) continue;
      if (shoreX(z) - x < 10 && h < 3.5) continue;
      const headland = isHeadland(x, z);
      if (headland && h < 5.5) continue;
      if (slopeAt(x, z) > (headland ? 2.3 : 1.6)) continue;
      const zone = zoneOf(x, z);
      if (zone === 'port' || zone === 'sez') continue;
      if (zone === 'city' && h < 4.6) continue;
      if (Math.hypot(x - kg.x, z - kg.z) < 8) continue;
      if (Math.hypot(x - SITES.lighthouse.x, z - SITES.lighthouse.z) < 6) continue;
      if (Math.hypot(x - SITES.simhachalam.x, z - SITES.simhachalam.z) < 8) continue;
      if (distToSegment2D(x, z, rb.x, rb.z, kg.x + 4.5, kg.z + 3.5) < 3.2) continue;
      if (Math.abs(x - roadX(z)) < 3.5 && z > ROAD_Z_START && z < ROAD_Z_END) continue;
      const accept = h > 6 ? 0.9 : zone === 'none' ? 0.35 : 0.7;
      if (rng() > accept) continue;
      const s = 0.8 + rng() * 1.0;
      list.push({ x, y: h + 0.55 * s, z, s, color: pick(rng, greens) });
    }
    return list;
  }, []);

  const geometry = useMemo(() => new THREE.IcosahedronGeometry(1, 0), []);

  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    const rng = mulberry32(5);
    trees.forEach((t, i) => {
      _q.setFromAxisAngle(UP, rng() * Math.PI * 2);
      _m.compose(_p.set(t.x, t.y, t.z), _q, _s.set(t.s, t.s * 1.3, t.s));
      mesh.setMatrixAt(i, _m);
      mesh.setColorAt(i, _c.set(t.color));
    });
    finalize(mesh);
  }, [trees]);

  return (
    <instancedMesh ref={ref} args={[geometry, undefined, trees.length]} castShadow receiveShadow>
      <meshStandardMaterial roughness={0.9} flatShading />
    </instancedMesh>
  );
}

/* ------------------------------ Streetlights ------------------------------ */

function Streetlights() {
  const poles = useRef<THREE.InstancedMesh>(null);
  const heads = useRef<THREE.InstancedMesh>(null);
  const pools = useRef<THREE.InstancedMesh>(null);

  const lamps = useMemo(() => {
    const list: { x: number; z: number; yaw: number }[] = [];
    for (let z = ROAD_Z_START + 2; z <= ROAD_Z_END - 2; z += 5) {
      list.push({ x: roadX(z) + 2.05, z, yaw: Math.atan(roadSlope(z)) });
    }
    return list;
  }, []);

  const geos = useMemo(() => {
    const pole = new THREE.CylinderGeometry(0.045, 0.07, 2.9, 6);
    pole.translate(0, 1.45, 0);
    const arm = new THREE.BoxGeometry(1.0, 0.05, 0.05);
    arm.translate(-0.48, 2.86, 0);
    const poleGeo = mergeGeometries([pole, arm]) ?? pole;
    const head = new THREE.BoxGeometry(0.42, 0.09, 0.2);
    head.translate(-0.92, 2.8, 0);
    const pool = new THREE.PlaneGeometry(3.6, 3.6);
    pool.rotateX(-Math.PI / 2);
    return { pole: poleGeo, head, pool };
  }, []);

  const headMat = useMemo(
    () => new THREE.MeshStandardMaterial({ color: '#3d4247', emissive: new THREE.Color('#ffd49a'), emissiveIntensity: 0, roughness: 0.5 }),
    [],
  );
  const poolMat = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        map: radialTexture(),
        color: '#ffc77a',
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      }),
    [],
  );

  useLayoutEffect(() => {
    const p = poles.current;
    const h = heads.current;
    const l = pools.current;
    if (!p || !h || !l) return;
    lamps.forEach((lamp, i) => {
      const y = heightAt(lamp.x, lamp.z) + 0.05;
      _q.setFromAxisAngle(UP, lamp.yaw);
      _m.compose(_p.set(lamp.x, y, lamp.z), _q, _s.set(1, 1, 1));
      p.setMatrixAt(i, _m);
      h.setMatrixAt(i, _m);
      const px = lamp.x - 1.1;
      _m.compose(_p.set(px, heightAt(px, lamp.z) + 0.32, lamp.z), _q, _s.set(1, 1, 1));
      l.setMatrixAt(i, _m);
    });
    finalize(p);
    finalize(h);
    finalize(l);
  }, [lamps]);

  useFrame(() => {
    const n = envState.night;
    headMat.emissiveIntensity = n * 4;
    poolMat.opacity = n * 0.55;
    if (pools.current) pools.current.visible = n > 0.02;
  });

  return (
    <group>
      <instancedMesh ref={poles} args={[geos.pole, undefined, lamps.length]} castShadow>
        <meshStandardMaterial color="#59616a" roughness={0.6} metalness={0.4} />
      </instancedMesh>
      <instancedMesh ref={heads} args={[geos.head, headMat, lamps.length]} />
      <instancedMesh ref={pools} args={[geos.pool, poolMat, lamps.length]} renderOrder={2} />
    </group>
  );
}

/* --------------------------------- Traffic -------------------------------- */

const CAR_COLORS = ['#e9e6df', '#b13c2e', '#2c4a6b', '#e0b13a', '#34393f', '#f6f5f1', '#6f8494', '#3c6e4f'];
const CAR_COUNT = 34;

function Traffic() {
  const bodies = useRef<THREE.InstancedMesh>(null);
  const lights = useRef<THREE.InstancedMesh>(null);

  const cars = useMemo(() => {
    const rng = mulberry32(77);
    return Array.from({ length: CAR_COUNT }, (_, i) => {
      const dir = i % 2 === 0 ? 1 : -1;
      return {
        z: ROAD_Z_START + rng() * (ROAD_Z_END - ROAD_Z_START),
        dir,
        lane: dir > 0 ? 0.8 : -0.8,
        speed: 5 + rng() * 5,
        color: pick(rng, CAR_COLORS),
      };
    });
  }, []);

  const geos = useMemo(() => {
    const body = new THREE.BoxGeometry(0.8, 0.42, 1.7);
    body.translate(0, 0.33, 0);
    const cabin = new THREE.BoxGeometry(0.7, 0.34, 0.9);
    cabin.translate(0, 0.7, -0.1);
    const bodyGeo = mergeGeometries([body, cabin]) ?? body;

    const colored = (geo: THREE.BufferGeometry, hex: string) => {
      const c = new THREE.Color(hex);
      const n = geo.attributes.position.count;
      const arr = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) arr.set([c.r, c.g, c.b], i * 3);
      geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
      return geo;
    };
    const parts: THREE.BufferGeometry[] = [];
    for (const sx of [-0.26, 0.26]) {
      parts.push(colored(new THREE.BoxGeometry(0.16, 0.1, 0.05).translate(sx, 0.38, 0.86), '#fff4d6'));
      parts.push(colored(new THREE.BoxGeometry(0.16, 0.1, 0.05).translate(sx, 0.38, -0.86), '#ff3b2a'));
    }
    const lightGeo = mergeGeometries(parts) ?? parts[0];
    return { body: bodyGeo, light: lightGeo };
  }, []);

  const lightMat = useMemo(
    () => new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.2, toneMapped: false }),
    [],
  );

  useLayoutEffect(() => {
    const b = bodies.current;
    if (!b) return;
    cars.forEach((car, i) => b.setColorAt(i, _c.set(car.color)));
    if (b.instanceColor) b.instanceColor.needsUpdate = true;
  }, [cars]);

  useFrame((_, delta) => {
    const b = bodies.current;
    const l = lights.current;
    if (!b || !l) return;
    const dt = Math.min(delta, 0.1);
    const span = ROAD_Z_END - ROAD_Z_START - 2;
    cars.forEach((car, i) => {
      car.z += car.dir * car.speed * dt;
      if (car.z > ROAD_Z_END - 1) car.z -= span;
      if (car.z < ROAD_Z_START + 1) car.z += span;
      const slope = roadSlope(car.z);
      const x = roadX(car.z) + car.lane;
      const y = heightAt(x, car.z) + 0.2;
      _q.setFromAxisAngle(UP, Math.atan2(slope * car.dir, car.dir));
      _m.compose(_p.set(x, y, car.z), _q, _s.set(1, 1, 1));
      b.setMatrixAt(i, _m);
      l.setMatrixAt(i, _m);
    });
    b.instanceMatrix.needsUpdate = true;
    l.instanceMatrix.needsUpdate = true;
    lightMat.opacity = 0.15 + envState.night * 0.85;
  });

  return (
    <group>
      <instancedMesh ref={bodies} args={[geos.body, undefined, CAR_COUNT]} castShadow frustumCulled={false}>
        <meshStandardMaterial roughness={0.35} metalness={0.3} />
      </instancedMesh>
      <instancedMesh ref={lights} args={[geos.light, lightMat, CAR_COUNT]} frustumCulled={false} />
    </group>
  );
}

export function Foliage() {
  return (
    <group>
      <Palms />
      <HillTrees />
      <Streetlights />
      <Traffic />
    </group>
  );
}
