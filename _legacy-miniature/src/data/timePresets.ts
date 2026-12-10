import * as THREE from 'three';
import type { TimeOfDay } from '../types';

export interface TimePreset {
  skyTop: THREE.Color;
  skyHorizon: THREE.Color;
  skyBottom: THREE.Color;
  fogColor: THREE.Color;
  fogDensity: number;
  sunDir: THREE.Vector3;
  sunColor: THREE.Color;
  sunIntensity: number;
  sunGlow: number;
  sunDisc: number;
  hemiSky: THREE.Color;
  hemiGround: THREE.Color;
  hemiIntensity: number;
  ambient: number;
  envIntensity: number;
  exposure: number;
  night: number;
  oceanDeep: THREE.Color;
  oceanShallow: THREE.Color;
  foam: THREE.Color;
}

const c = (hex: string) => new THREE.Color(hex);
const dir = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z).normalize();

export const TIME_PRESETS: Record<TimeOfDay, TimePreset> = {
  morning: {
    skyTop: c('#4f93cf'),
    skyHorizon: c('#cfe2ec'),
    skyBottom: c('#c4d6dd'),
    fogColor: c('#c9dce6'),
    fogDensity: 0.0017,
    sunDir: dir(0.75, 0.48, 0.35),
    sunColor: c('#fff1d8'),
    sunIntensity: 2.7,
    sunGlow: 0.55,
    sunDisc: 1,
    hemiSky: c('#cfe6ff'),
    hemiGround: c('#b59d78'),
    hemiIntensity: 0.95,
    ambient: 0.15,
    envIntensity: 0.55,
    exposure: 1.0,
    night: 0,
    oceanDeep: c('#0d4a6c'),
    oceanShallow: c('#2aa3b2'),
    foam: c('#f6f3ec'),
  },
  sunset: {
    skyTop: c('#36477d'),
    skyHorizon: c('#f2a160'),
    skyBottom: c('#d9895a'),
    fogColor: c('#e3a273'),
    fogDensity: 0.0021,
    sunDir: dir(-0.88, 0.11, 0.26),
    sunColor: c('#ffad66'),
    sunIntensity: 2.3,
    sunGlow: 1.1,
    sunDisc: 1,
    hemiSky: c('#f4b98c'),
    hemiGround: c('#5a4858'),
    hemiIntensity: 0.75,
    ambient: 0.12,
    envIntensity: 0.4,
    exposure: 1.05,
    night: 0.35,
    oceanDeep: c('#1e3658'),
    oceanShallow: c('#5f7f93'),
    foam: c('#f7dcc4'),
  },
  night: {
    skyTop: c('#040917'),
    skyHorizon: c('#17243f'),
    skyBottom: c('#0d1526'),
    fogColor: c('#121c31'),
    fogDensity: 0.0024,
    sunDir: dir(0.45, 0.68, -0.32),
    sunColor: c('#a8bcff'),
    sunIntensity: 0.55,
    sunGlow: 0.25,
    sunDisc: 0.55,
    hemiSky: c('#3b5080'),
    hemiGround: c('#0d1018'),
    hemiIntensity: 0.38,
    ambient: 0.08,
    envIntensity: 0.12,
    exposure: 1.12,
    night: 1,
    oceanDeep: c('#030e1c'),
    oceanShallow: c('#0e2a3d'),
    foam: c('#5f7189'),
  },
};
