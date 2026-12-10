import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import * as THREE from 'three';
import { useCityStore } from '../../store/useCityStore';
import { heightAt } from '../../utils/geo';

const BOUNDS = { minX: -170, maxX: 150, minZ: -180, maxZ: 190, maxY: 60 };
const MIN_DISTANCE = 6;
const MAX_DISTANCE = 420;
/** Width of the info panel plus its margin, used to keep the subject clear of it. */
const PANEL_CLEARANCE = 450;

export function CameraRig() {
  const controls = useRef<OrbitControlsImpl>(null);
  const cameraTarget = useCityStore((s) => s.cameraTarget);
  const zoomRequest = useCityStore((s) => s.zoomRequest);
  const isExploring = useCityStore((s) => s.isExploring);
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera;
  const getState = useThree((s) => s.get);

  const flying = useRef(true);
  const inspecting = useRef(false);
  const viewOffset = useRef({ x: 0, y: 0 });
  const destPos = useMemo(() => new THREE.Vector3(), []);
  const destLook = useMemo(() => new THREE.Vector3(), []);

  useEffect(() => {
    const { size } = getState();
    const aspect = size.width / Math.max(size.height, 1);
    // Portrait / narrow screens need a wider pull-back to frame the same subject.
    const scale = aspect < 0.8 ? 1.75 : aspect < 1.2 ? 1.35 : size.width < 900 ? 1.15 : 1;
    destLook.set(...cameraTarget.lookAt);
    destPos.set(...cameraTarget.offset).multiplyScalar(scale).add(destLook);
    flying.current = true;
    inspecting.current = false;
  }, [cameraTarget, destLook, destPos, getState]);

  useEffect(() => {
    const c = controls.current;
    if (!c || zoomRequest.key === 0) return;
    const offset = camera.position.clone().sub(c.target);
    const length = THREE.MathUtils.clamp(offset.length() * zoomRequest.factor, MIN_DISTANCE, MAX_DISTANCE);
    destLook.copy(c.target);
    destPos.copy(c.target).add(offset.setLength(length));
    flying.current = true;
    inspecting.current = false;
  }, [zoomRequest, camera, destLook, destPos]);

  useEffect(() => {
    const c = controls.current;
    if (!c) return;
    const stop = () => {
      flying.current = false;
      inspecting.current = false;
    };
    c.addEventListener('start', stop);
    return () => c.removeEventListener('start', stop);
  }, []);

  useEffect(() => () => camera.clearViewOffset(), [camera]);

  useFrame((_, delta) => {
    const c = controls.current;
    if (!c) return;
    const dt = Math.min(delta, 0.1);
    const st = useCityStore.getState();
    const { size } = getState();
    const desktop = size.width >= 768;

    if (flying.current) {
      const k = 1 - Math.exp(-dt * 2.1);
      camera.position.lerp(destPos, k);
      c.target.lerp(destLook, k);
      if (camera.position.distanceToSquared(destPos) < 0.04 && c.target.distanceToSquared(destLook) < 0.01) {
        flying.current = false;
        // After arriving at a landmark, drift slowly around it while its story is open.
        inspecting.current = st.isDrawerOpen;
      }
    }
    if (!st.isDrawerOpen) inspecting.current = false;

    c.autoRotate = !flying.current && (st.autoRotate || !st.isExploring || inspecting.current);
    c.autoRotateSpeed = !st.isExploring ? 0.35 : inspecting.current ? -0.28 : 0.5;

    // Shift the projection (not the orbit pivot) so the subject sits clear of overlaid UI.
    let tx = 0;
    let ty = 0;
    if (!st.isExploring) {
      if (desktop) tx = -size.width * 0.17;
      else ty = size.height * 0.12;
    } else if (st.isDrawerOpen) {
      if (desktop) tx = Math.min(240, PANEL_CLEARANCE / 2);
      else ty = size.height * 0.28;
    }
    const kv = 1 - Math.exp(-dt * 2.4);
    const vo = viewOffset.current;
    vo.x += (tx - vo.x) * kv;
    vo.y += (ty - vo.y) * kv;
    camera.setViewOffset(size.width, size.height, vo.x, vo.y, size.width, size.height);

    c.target.x = THREE.MathUtils.clamp(c.target.x, BOUNDS.minX, BOUNDS.maxX);
    c.target.z = THREE.MathUtils.clamp(c.target.z, BOUNDS.minZ, BOUNDS.maxZ);
    c.target.y = THREE.MathUtils.clamp(c.target.y, 0, BOUNDS.maxY);

    // Never let the camera dip into terrain or below the waves.
    const ground = Math.max(heightAt(camera.position.x, camera.position.z), 0) + 2.5;
    if (camera.position.y < ground) camera.position.y = ground;
  });

  return (
    <OrbitControls
      ref={controls}
      makeDefault
      enableDamping
      dampingFactor={0.08}
      enableRotate={isExploring}
      enableZoom={isExploring}
      enablePan={isExploring}
      rotateSpeed={0.55}
      zoomSpeed={0.8}
      panSpeed={0.9}
      minDistance={MIN_DISTANCE}
      maxDistance={MAX_DISTANCE}
      minPolarAngle={0.12}
      maxPolarAngle={Math.PI / 2 - 0.1}
      screenSpacePanning={false}
    />
  );
}
