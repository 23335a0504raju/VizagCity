import { Cartesian3, CustomShader, CustomShaderTranslucencyMode, LightingModel, UniformType } from 'cesium';
import type { TimeOfDay } from '../types';

/**
 * Animated surf, drawn on the strips built by ./surfGeometry.ts. Texture coordinates are in metres:
 * x along the shore, y out from the coastline (negative on the sand). `texCoord_1.x` fades the strip's ends.
 * The motion is decoration: it is not tied to real tide, swell or wind.
 */

const VERTEX = /* glsl */ `
void vertexMain(VertexInput vsInput, inout czm_modelVertexOutput vsOutput) {
  // The strip lies on the terrain, whose mesh is only approximately where we computed it. Pull each vertex a few
  // metres towards the eye: it stays at the same place on screen but wins the depth test against the ground,
  // while anything well in front of it (buildings, hills) still hides it.
  vec3 eye = (czm_inverseModelView * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
  vec3 toEye = eye - vsOutput.positionMC;
  float dist = length(toEye);
  vsOutput.positionMC += toEye / dist * min(dist * 0.5, 4.0 + dist * 0.006);
}
`;

const FRAGMENT = /* glsl */ `
float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x), mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x), f.y);
}
// 1 inside lo…hi, with edges at least a pixel wide.
float span(float v, float lo, float hi, float aa) {
  return smoothstep(lo - aa, lo + aa, v) * (1.0 - smoothstep(hi - aa, hi + aa, v));
}

void fragmentMain(FragmentInput fsInput, inout czm_modelMaterial material) {
  float x = fsInput.attributes.texCoord_0.x;
  float d = fsInput.attributes.texCoord_0.y;
  float aa = max(fwidth(d), 0.15);
  float t = u_time;
  // Lumpy lines, and holes in the foam.
  float wobble = (vnoise(vec2(x * 0.045, t * 0.11)) - 0.5) * 5.0 + (vnoise(vec2(x * 0.19, t * 0.23)) - 0.5) * 1.6;
  float lace = vnoise(vec2(x * 0.9, d * 1.3 - t * 0.35)) * 0.65 + vnoise(vec2(x * 2.6, d * 2.9 + t * 0.2)) * 0.35;
  lace = mix(0.5, lace, clamp(2.0 - aa, 0.0, 1.0));

  float foam = 0.0;
  float shade = 0.0;
  // Three breakers on their way in, a third of a period apart.
  for (int i = 0; i < 3; i++) {
    float phase = t / 9.0 + float(i) / 3.0;
    float p = fract(phase);
    // Each wave breaks more strongly on some stretches than on others.
    float strength = smoothstep(0.2, 0.62, vnoise(vec2(x * 0.016 + floor(phase) * 7.3, float(i) * 3.1)));
    float front = 30.0 * (1.0 - p) * (1.0 - 0.3 * p) + wobble;
    float wash = d - front;
    float life = smoothstep(0.0, 0.22, p) * (1.0 - smoothstep(0.9, 1.0, p));
    // The crest, a trail of foam behind it, and darker water just ahead of it.
    float crest = span(wash, 0.0, 0.5 + 1.3 * p, aa);
    float trail = span(wash, 0.5 + 1.3 * p, 6.5, aa) * smoothstep(0.4, 0.75, lace) * (1.0 - clamp((wash - 0.5) / 6.0, 0.0, 1.0));
    foam = max(foam, (crest * (0.7 + 0.3 * lace) + trail * 0.75 * p) * life * mix(0.25, 1.0, strength));
    shade = max(shade, span(wash, -3.2, -0.2, 1.2) * life * strength);
  }

  // The swash: a sheet of water that runs up the wet sand and slides back.
  float swash = 0.5 - 0.5 * cos(t * 2.094 + vnoise(vec2(x * 0.022, 0.0)) * 5.0);
  float edge = 0.8 - 4.2 * swash + wobble * 0.45;
  float sheet = span(d, edge, 2.5, aa) * (1.0 - smoothstep(-0.5, 2.5, d));
  float rim = span(d, edge, edge + 0.7, aa) * (0.65 + 0.35 * lace);
  foam = max(foam, rim);

  vec3 colour = vec3(0.985, 0.995, 0.98);
  float alpha = foam * 0.95;
  // Water under the foam: the thin film on the sand, and the shadow ahead of each crest (only off the sand).
  float film = sheet * 0.34;
  float dark = shade * 0.3 * smoothstep(0.0, 3.0, d);
  float under = max(film, dark);
  vec3 underColour = film > dark ? vec3(0.66, 0.84, 0.82) : vec3(0.30, 0.60, 0.62);
  float total = alpha + under * (1.0 - alpha);
  colour = (colour * alpha + underColour * under * (1.0 - alpha)) / max(total, 0.001);

  material.diffuse = czm_srgbToLinear(colour) * u_tint;
  material.alpha = total * fsInput.attributes.texCoord_1.x * (1.0 - smoothstep(30.0, 36.0, d));
}
`;

/** Foam colour per lighting preset: unlit geometry has to follow the light on the ground itself. */
export const SURF_TINT: Record<TimeOfDay, Cartesian3> = {
  morning: new Cartesian3(1, 1, 1),
  sunset: new Cartesian3(1, 0.66, 0.38),
  night: new Cartesian3(0.07, 0.1, 0.17),
};

export function createSurfShader(time: TimeOfDay): CustomShader {
  return new CustomShader({
    lightingModel: LightingModel.UNLIT,
    translucencyMode: CustomShaderTranslucencyMode.TRANSLUCENT,
    uniforms: {
      u_time: { type: UniformType.FLOAT, value: 0 },
      u_tint: { type: UniformType.VEC3, value: SURF_TINT[time] },
    },
    vertexShaderText: VERTEX,
    fragmentShaderText: FRAGMENT,
  });
}
