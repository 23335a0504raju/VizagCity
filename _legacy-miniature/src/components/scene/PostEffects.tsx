import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { envState } from '../../store/envState';
import { useCityStore } from '../../store/useCityStore';

/** Separable blur whose radius grows away from a horizontal focus band — the "miniature" look. */
const TiltShiftShader = {
  uniforms: {
    tDiffuse: { value: null },
    res: { value: new THREE.Vector2(1, 1) },
    dir: { value: new THREE.Vector2(1, 0) },
    amount: { value: 0 },
    focus: { value: 0.5 },
    band: { value: 0.32 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform vec2 res;
    uniform vec2 dir;
    uniform float amount;
    uniform float focus;
    uniform float band;
    varying vec2 vUv;
    void main() {
      float d = abs(vUv.y - focus);
      float b = smoothstep(band * 0.5, band * 0.5 + 0.38, d) * amount;
      vec4 sum = vec4(0.0);
      float total = 0.0;
      for (int i = -6; i <= 6; i++) {
        float fi = float(i);
        float w = exp(-fi * fi / 18.0);
        sum += texture2D(tDiffuse, vUv + dir * fi * b / res) * w;
        total += w;
      }
      gl_FragColor = sum / total;
    }
  `,
};

/**
 * Takes over rendering (useFrame priority 1): scene → bloom → tilt-shift → output
 * (tone mapping + sRGB), so colours match the plain renderer.
 */
export function PostEffects() {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);
  const size = useThree((s) => s.size);
  const dpr = useThree((s) => s.viewport.dpr);
  const tiltShift = useCityStore((s) => s.tiltShift);
  const amount = useRef(0);

  const passes = useMemo(() => {
    const composer = new EffectComposer(gl);
    composer.addPass(new RenderPass(scene, camera));
    const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.15, 0.55, 0.9);
    composer.addPass(bloom);
    const tiltH = new ShaderPass(TiltShiftShader);
    const tiltV = new ShaderPass(TiltShiftShader);
    (tiltV.uniforms.dir.value as THREE.Vector2).set(0, 1);
    composer.addPass(tiltH);
    composer.addPass(tiltV);
    composer.addPass(new OutputPass());
    return { composer, bloom, tiltH, tiltV };
  }, [gl, scene, camera]);

  useEffect(() => {
    const { composer, tiltH, tiltV } = passes;
    composer.setPixelRatio(dpr);
    composer.setSize(size.width, size.height);
    (tiltH.uniforms.res.value as THREE.Vector2).set(size.width * dpr, size.height * dpr);
    (tiltV.uniforms.res.value as THREE.Vector2).set(size.width * dpr, size.height * dpr);
  }, [passes, size, dpr]);

  useEffect(() => () => passes.composer.dispose(), [passes]);

  useFrame((state, delta) => {
    const { composer, bloom, tiltH, tiltV } = passes;
    const controls = state.controls as unknown as { target: THREE.Vector3 } | null;
    const distance = controls ? state.camera.position.distanceTo(controls.target) : 150;
    const target = tiltShift ? THREE.MathUtils.clamp(distance / 85, 0.5, 2.8) * dpr : 0;
    amount.current += (target - amount.current) * (1 - Math.exp(-Math.min(delta, 0.1) * 4));
    const on = amount.current > 0.02;
    tiltH.enabled = tiltV.enabled = on;
    tiltH.uniforms.amount.value = tiltV.uniforms.amount.value = amount.current;

    const n = envState.night;
    bloom.strength = 0.12 + n * 0.75;
    bloom.threshold = 0.9 - n * 0.25;
    composer.render(delta);
  }, 1);

  return null;
}
