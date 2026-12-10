import { useMemo, useRef } from 'react';
import { useFrame, type ThreeEvent } from '@react-three/fiber';
import { Billboard } from '@react-three/drei';
import * as THREE from 'three';
import { CATEGORIES } from '../../data/categories';
import { LANDMARKS } from '../../data/landmarks';
import { labelAnchor } from '../../store/labelAnchor';
import { useCityStore } from '../../store/useCityStore';
import type { Landmark } from '../../types';
import { heightAt } from '../../utils/geo';
import { PINS_GROUP_NAME } from '../scene/SnapshotBaker';

const ACTIVE = new THREE.Color('#ffffff');

/** World-space pin size grows with distance so pins stay legible from the overview. */
const pinSize = (distance: number, active: boolean) =>
  THREE.MathUtils.clamp(distance / 85, 0.45, 2.2) * (active ? 1.3 : 1);

function Pin({ landmark, index }: { landmark: Landmark; index: number }) {
  const scaled = useRef<THREE.Group>(null);
  const bob = useRef<THREE.Group>(null);
  const isHovered = useCityStore((s) => s.hoveredLandmarkId === landmark.id);
  const isSelected = useCityStore((s) => s.selectedLandmarkId === landmark.id);
  const isExploring = useCityStore((s) => s.isExploring);
  const filteredOut = useCityStore((s) => s.categoryFilter !== 'all' && s.categoryFilter !== landmark.category);
  const setHovered = useCityStore((s) => s.setHoveredLandmark);
  const select = useCityStore((s) => s.selectLandmark);

  const [px, py, pz] = landmark.position;
  const ground = useMemo(() => Math.max(heightAt(px, pz), 0), [px, pz]);
  const stemHeight = py - ground;
  const worldPos = useMemo(() => new THREE.Vector3(px, py, pz), [px, py, pz]);
  const base = useMemo(() => new THREE.Color(CATEGORIES[landmark.category].color), [landmark.category]);
  const materials = useMemo(
    () => ({
      body: new THREE.MeshStandardMaterial({ color: base, emissive: base, emissiveIntensity: 0.45, roughness: 0.35, transparent: true }),
      face: new THREE.MeshBasicMaterial({ color: '#0b1628', toneMapped: false, transparent: true }),
      stem: new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.45, depthWrite: false }),
    }),
    [base],
  );
  const target = useMemo(() => new THREE.Color(), []);
  const active = isHovered || isSelected;
  const interactive = isExploring && !filteredOut;

  useFrame(({ camera, clock }, delta) => {
    const g = scaled.current;
    if (!g) return;
    const k = 1 - Math.exp(-Math.min(delta, 0.1) * 10);
    const size = isExploring ? pinSize(camera.position.distanceTo(worldPos), active) : 0.001;
    g.scale.setScalar(THREE.MathUtils.lerp(g.scale.x, size, k));
    if (bob.current) bob.current.position.y = Math.sin(clock.elapsedTime * 1.6 + index * 0.9) * 0.25;
    target.copy(active ? ACTIVE : base);
    materials.body.color.lerp(target, k);
    materials.body.emissive.lerp(target, k);
    const opacity = !isExploring ? 0 : filteredOut ? 0.18 : 1;
    materials.body.opacity = THREE.MathUtils.lerp(materials.body.opacity, opacity, k);
    materials.face.opacity = materials.body.opacity;
    materials.stem.opacity = materials.body.opacity * (active ? 0.9 : 0.45);
  });

  const handlers = {
    onPointerOver: (e: ThreeEvent<PointerEvent>) => {
      if (!interactive) return;
      e.stopPropagation();
      setHovered(landmark.id);
      document.body.style.cursor = 'pointer';
    },
    onPointerOut: () => {
      if (useCityStore.getState().hoveredLandmarkId === landmark.id) setHovered(null);
      document.body.style.cursor = '';
    },
    onClick: (e: ThreeEvent<MouseEvent>) => {
      if (!interactive) return;
      e.stopPropagation();
      select(landmark.id);
    },
  };

  return (
    <group position={[px, py, pz]}>
      <mesh position={[0, -stemHeight / 2, 0]} material={materials.stem}>
        <cylinderGeometry args={[0.05, 0.05, stemHeight, 6]} />
      </mesh>
      <group ref={scaled}>
        <group ref={bob}>
          <mesh position={[0, 1, 0]} material={materials.body} {...handlers}>
            <sphereGeometry args={[1.1, 24, 16]} />
          </mesh>
          <mesh position={[0, -0.35, 0]} rotation={[Math.PI, 0, 0]} material={materials.body} {...handlers}>
            <coneGeometry args={[0.78, 1.9, 24]} />
          </mesh>
          <Billboard position={[0, 1, 0]}>
            <mesh position={[0, 0, 1.12]} material={materials.face}>
              <circleGeometry args={[0.42, 24]} />
            </mesh>
          </Billboard>
        </group>
      </group>
    </group>
  );
}

/** Moves the DOM tooltip (see PinLabel) to sit just above the hovered pin. */
function LabelProjector() {
  const point = useMemo(() => new THREE.Vector3(), []);
  const size = useMemo(() => new THREE.Vector2(), []);

  useFrame(({ camera, gl }) => {
    const el = labelAnchor.el;
    if (!el) return;
    const { hoveredLandmarkId, isExploring } = useCityStore.getState();
    const landmark = LANDMARKS.find((l) => l.id === hoveredLandmarkId);
    if (!landmark || !isExploring) {
      el.style.opacity = '0';
      return;
    }
    point.set(...landmark.position);
    const s = pinSize(camera.position.distanceTo(point), true);
    point.y += 2.6 * s;
    point.project(camera);
    const visible = point.z < 1 && Math.abs(point.x) < 1.1 && Math.abs(point.y) < 1.1;
    gl.getSize(size);
    el.style.transform = `translate3d(${((point.x + 1) / 2) * size.x}px, ${((1 - point.y) / 2) * size.y}px, 0)`;
    el.style.opacity = visible ? '1' : '0';
  });

  return null;
}

export function LandmarkPins() {
  return (
    <group name={PINS_GROUP_NAME}>
      {LANDMARKS.map((l, i) => (
        <Pin key={l.id} landmark={l} index={i} />
      ))}
      <LabelProjector />
    </group>
  );
}
