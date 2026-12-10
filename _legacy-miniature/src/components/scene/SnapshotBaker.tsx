import { useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { LANDMARKS } from '../../data/landmarks';
import { snapshotKey, useCityStore } from '../../store/useCityStore';
import type { TimeOfDay } from '../../types';

const SNAP_W = 640;
const SNAP_H = 400;
const SNAP_ASPECT = SNAP_W / SNAP_H;
export const PINS_GROUP_NAME = 'landmark-pins';

/**
 * Renders a "postcard" of every landmark from a hand-picked angle, for the info
 * panel and the attraction cards. It runs inside the frame loop before the
 * composer, so the capture never reaches the screen. It works in the background
 * after loading, and re-shoots after each time-of-day change once the lighting
 * has settled.
 */
export function SnapshotBaker() {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const camera = useMemo(() => new THREE.PerspectiveCamera(36, 1, 0.5, 3000), []);
  const canvas = useMemo(() => {
    const c = document.createElement('canvas');
    c.width = SNAP_W;
    c.height = SNAP_H;
    return c;
  }, []);

  const queue = useRef<string[]>([]);
  const lastTime = useRef<TimeOfDay | null>(null);
  const readyAt = useRef(0);

  useFrame(({ clock }) => {
    const st = useCityStore.getState();
    if (st.timeOfDay !== lastTime.current) {
      const first = lastTime.current === null;
      lastTime.current = st.timeOfDay;
      queue.current = LANDMARKS.map((l) => l.id).filter((id) => !st.snapshots[snapshotKey(id, st.timeOfDay)]);
      readyAt.current = clock.elapsedTime + (first ? 1.2 : 3.2);
    }
    if (clock.elapsedTime < readyAt.current) return;
    const id = queue.current.shift();
    if (!id) return;
    const landmark = LANDMARKS.find((l) => l.id === id);
    if (!landmark) return;

    const ctx = canvas.getContext('2d');
    const src = gl.domElement;
    if (!ctx || src.width === 0 || src.height === 0) return;

    const look = new THREE.Vector3(...landmark.lookAt);
    const offset = new THREE.Vector3(...landmark.cameraOffset).multiplyScalar(0.72).applyAxisAngle(THREE.Object3D.DEFAULT_UP, -0.22);
    camera.position.copy(look).add(offset);
    camera.lookAt(look);
    camera.aspect = src.width / src.height;
    camera.updateProjectionMatrix();

    const pins = scene.getObjectByName(PINS_GROUP_NAME);
    if (pins) pins.visible = false;
    gl.setRenderTarget(null);
    gl.render(scene, camera);
    if (pins) pins.visible = true;

    // Centre-crop the canvas to the postcard aspect ratio.
    let sw = src.width;
    let sh = src.width / SNAP_ASPECT;
    if (sh > src.height) {
      sh = src.height;
      sw = src.height * SNAP_ASPECT;
    }
    ctx.drawImage(src, (src.width - sw) / 2, (src.height - sh) / 2, sw, sh, 0, 0, SNAP_W, SNAP_H);
    st.setSnapshot(snapshotKey(id, st.timeOfDay), canvas.toDataURL('image/jpeg', 0.86));
  });

  return null;
}
