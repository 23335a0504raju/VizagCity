import { CustomShader, CustomShaderMode, UniformType } from 'cesium';

/**
 * The buses' headlight and tail-light beams are see-through wedges on the ground, built into every bus model
 * (busGeometry.ts) with a vertex alpha under 0.7; every real part of the bus is opaque. This shader fades those
 * wedges in with `u_night` (0 by day, 1 at Night, set by lighting.ts) and leaves everything else alone.
 */
export const BUS_SHADER = new CustomShader({
  mode: CustomShaderMode.MODIFY_MATERIAL,
  uniforms: { u_night: { type: UniformType.FLOAT, value: 0 } },
  fragmentShaderText: /* glsl */ `
    void fragmentMain(FragmentInput fsInput, inout czm_modelMaterial material) {
      if (material.alpha < 0.7) material.alpha *= u_night;
    }
  `,
});
