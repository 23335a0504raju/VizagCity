import { Suspense, useRef, useState } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { PerformanceMonitor } from '@react-three/drei';
import { useCityStore } from '../../store/useCityStore';
import { DolphinsNose } from '../landmarks/DolphinsNose';
import { Kailasagiri } from '../landmarks/Kailasagiri';
import { KursuraSubmarine } from '../landmarks/KursuraSubmarine';
import { LandmarkPins } from '../landmarks/LandmarkPins';
import { Simhachalam } from '../landmarks/Simhachalam';
import { Tu142Aircraft } from '../landmarks/Tu142Aircraft';
import { VictoryAtSea } from '../landmarks/VictoryAtSea';
import { VizagPort } from '../landmarks/VizagPort';
import { BayOfBengal } from './BayOfBengal';
import { CameraRig } from './CameraRig';
import { CityBlocks } from './CityBlocks';
import { EnvironmentRig } from './EnvironmentRig';
import { Foliage } from './Foliage';
import { PostEffects } from './PostEffects';
import { SnapshotBaker } from './SnapshotBaker';
import { Terrain } from './Terrain';

/** `?fx=0` disables post-processing (debugging, very weak GPUs). */
const FX_ENABLED = new URLSearchParams(window.location.search).get('fx') !== '0';

/** Reports load progress as the first frames draw, then releases the preloader. */
function FirstFrames() {
  const frames = useRef(0);
  useFrame(() => {
    if (frames.current < 0) return;
    frames.current += 1;
    if (frames.current === 2) useCityStore.getState().setLoadProgress(0.6, 'Lighting the bay');
    if (frames.current === 5) useCityStore.getState().setLoadProgress(0.9, 'Launching the ships');
    if (frames.current > 8) {
      frames.current = -1;
      useCityStore.getState().setSceneReady();
    }
  });
  return null;
}

const MAX_DPR = 1.75;

export function VizagCanvas() {
  const [dpr, setDpr] = useState(() => Math.min(window.devicePixelRatio || 1, MAX_DPR));
  const isWorldVisible = useCityStore((s) => s.isWorldVisible);

  return (
    <Canvas
      className="!absolute inset-0"
      frameloop={isWorldVisible ? 'always' : 'never'}
      shadows="percentage"
      dpr={dpr}
      camera={{ position: [280, 180, 230], fov: 45, near: 0.5, far: 3200 }}
      gl={{ antialias: true, powerPreference: 'high-performance' }}
      onPointerMissed={() => {
        useCityStore.getState().setHoveredLandmark(null);
        document.body.style.cursor = '';
      }}
    >
      <PerformanceMonitor
        flipflops={3}
        onIncline={() => setDpr(Math.min(window.devicePixelRatio || 1, MAX_DPR))}
        onDecline={() => setDpr(1)}
        onFallback={() => setDpr(1)}
      />
      <Suspense fallback={null}>
        <EnvironmentRig />
        <Terrain />
        <BayOfBengal />
        <CityBlocks />
        <Foliage />
        <KursuraSubmarine />
        <Tu142Aircraft />
        <VictoryAtSea />
        <Kailasagiri />
        <DolphinsNose />
        <VizagPort />
        <Simhachalam />
        <LandmarkPins />
        <FirstFrames />
        <SnapshotBaker />
        {FX_ENABLED && <PostEffects />}
      </Suspense>
      <CameraRig />
    </Canvas>
  );
}
