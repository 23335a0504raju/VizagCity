import * as THREE from 'three';

/**
 * Mutable, per-frame environment values written by EnvironmentRig and read in
 * other components' useFrame loops. Kept outside React so transitions are
 * smooth without triggering re-renders.
 */
export const envState = {
  /** 0 = full daylight, 1 = full night. */
  night: 0,
  sunDir: new THREE.Vector3(0.75, 0.48, 0.35).normalize(),
  sunColor: new THREE.Color('#fff1d8'),
  skyHorizon: new THREE.Color('#d6e6ee'),
  oceanDeep: new THREE.Color('#0d4a6c'),
  oceanShallow: new THREE.Color('#2aa3b2'),
  foam: new THREE.Color('#f6f3ec'),
};
