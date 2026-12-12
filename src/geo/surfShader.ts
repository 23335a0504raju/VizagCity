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
float fbm(vec2 p) {
  return vnoise(p) * 0.5 + vnoise(p * 2.03 + 7.1) * 0.3 + vnoise(p * 4.1 + 3.7) * 0.2;
}
// Puts a colour of opacity sa over the premultiplied colour c / opacity a.
void over(inout vec3 c, inout float a, vec3 src, float sa) {
  c = src * sa + c * (1.0 - sa);
  a = sa + a * (1.0 - sa);
}

// Wave cycle: three waves, each in turn approaches (0 to 0.82 of its cycle), breaks, runs up the sand and drains.
const float PERIOD = 21.0;
const float ARRIVE = 0.82;
const float OBLIQUE = 0.0016;

// How far up the sand (m) the wave of cycle id reaches at x.
float runup(float id, float i, float x) {
  return 1.4 + 3.4 * vnoise(vec2(x * 0.025 + id * 5.3, i * 1.7 + 0.5));
}

void fragmentMain(FragmentInput fsInput, inout czm_modelMaterial material) {
  float x = fsInput.attributes.texCoord_0.x;
  float d = fsInput.attributes.texCoord_0.y;
  float t = u_time;
  float pix = length(vec2(fwidth(x), fwidth(d)));
  // 1 while a metre-scale detail is several pixels wide, 0 once it would shimmer.
  float detail = 1.0 - smoothstep(0.3, 1.1, pix);
  float lum = smoothstep(0.15, 0.7, dot(u_tint, vec3(0.3333)));

  vec3 c = vec3(0.0);
  float a = 0.0;

  // Wet sand: darker where a wave has reached, drying slowly until the next one.
  float wet = 0.55 * smoothstep(-2.2, -0.3, d);
  for (int i = 0; i < 3; i++) {
    float ph = t / PERIOD + float(i) / 3.0 + x * OBLIQUE - ARRIVE;
    float id = floor(ph);
    float since = ph - id;
    float reach = runup(id, float(i), x) + (fbm(vec2(x * 0.35, id * 3.0)) - 0.5) * 1.6;
    float dry = 1.0 - smoothstep(0.1, 0.55, since);
    reach *= smoothstep(0.0, 0.07, since);
    wet = max(wet, smoothstep(-reach - 0.4, -reach + 0.4, d) * dry);
  }
  wet *= 1.0 - smoothstep(0.2, 1.5, d);
  over(c, a, vec3(0.36, 0.27, 0.16), 0.36 * wet);

  float foam = 0.0;
  float film = 0.0;
  float swell = 0.0;
  float trough = 0.0;
  for (int i = 0; i < 3; i++) {
    float ph = t / PERIOD + float(i) / 3.0 + x * OBLIQUE;
    float id = floor(ph);
    float p = fract(ph);
    // Bigger and smaller waves in turn, and each stretch of shore catches a different one.
    float size = 0.45 + 0.55 * vnoise(vec2(x * 0.012 + id * 3.1, float(i) * 5.7));
    float front;
    float life;
    if (p < ARRIVE) {
      float u = p / ARRIVE;
      front = 62.0 * pow(1.0 - u, 1.35);
      life = smoothstep(0.0, 0.12, u);
    } else {
      float q = (p - ARRIVE) / (1.0 - ARRIVE);
      front = -runup(id, float(i), x) * sin(3.14159 * pow(q, 0.6));
      life = 1.0 - smoothstep(0.5, 1.0, q);
    }
    // 0 while a swell, 1 once it is breaking.
    float brk = smoothstep(32.0, 15.0, front) * size;
    float wob = (fbm(vec2(x * 0.3, t * 0.2 + id)) - 0.5) * 2.2 + (vnoise(vec2(x * 0.06, id * 2.0)) - 0.5) * 4.0;
    float wash = d - front - wob;
    float width = mix(1.5, 9.0, brk);
    float w = wash / width;

    // Foam travels with the wave: its pattern is anchored to (x, wash).
    vec2 np = vec2(x * 0.75, wash * 0.9 + id * 11.0);
    float n = fbm(np + vec2(0.0, t * 0.05));
    float thr = mix(0.2, 0.72, clamp(w, 0.0, 1.0));
    float lacy = smoothstep(thr, thr + 0.14, n);
    lacy = mix(0.55 * (1.0 - w), lacy, detail);
    float inside = smoothstep(0.0, 0.3, wash) * (1.0 - smoothstep(0.75, 1.0, w));
    float edge = (1.0 - smoothstep(0.0, 1.1 + 0.8 * brk, wash)) * smoothstep(-0.25, 0.1, wash);
    float f = inside * (edge * 0.95 + lacy * pow(max(1.0 - w, 0.0), 0.7) * 0.9);
    foam = max(foam, f * brk * life);

    // Before it breaks the wave shows only as a soft ridge with a hollow in front of it.
    float calm = (1.0 - brk) * life * size;
    swell = max(swell, exp(-pow((wash - 1.5) / 3.2, 2.0)) * calm);
    trough = max(trough, exp(-pow((wash + 4.5) / 3.8, 2.0)) * calm);

    // Water sheeting up the sand.
    float sheet = smoothstep(-0.2, 0.3, d - front) * (1.0 - smoothstep(0.6, 1.8, d)) * smoothstep(0.6, -0.4, front);
    film = max(film, sheet * life);
  }
  over(c, a, vec3(0.75, 0.88, 0.84), 0.45 * film);
  over(c, a, vec3(0.2, 0.52, 0.55), 0.16 * trough * smoothstep(0.0, 4.0, d));
  over(c, a, vec3(0.93, 0.99, 0.98), 0.3 * swell * smoothstep(0.0, 3.0, d));

  // Light playing on the shallows, and glints on the open water.
  float shallow = smoothstep(0.5, 2.0, d) * (1.0 - smoothstep(6.0, 34.0, d));
  vec2 cp = vec2(x, d) * 0.9;
  float ridge = 1.0 - abs(vnoise(cp + vec2(t * 0.12, t * 0.07)) * 2.0 - 1.0);
  float ridge2 = 1.0 - abs(vnoise(cp * 1.7 + vec2(-t * 0.09, t * 0.11) + 4.0) * 2.0 - 1.0);
  float caustic = smoothstep(0.86, 1.0, ridge * 0.5 + ridge2 * 0.5 + 0.04) * shallow * detail;
  over(c, a, vec3(1.0), 0.2 * caustic * lum);
  float sparkle = smoothstep(0.97, 1.07, vnoise(vec2(x, d) * 1.4 + vec2(t * 0.45, -t * 0.3)) * 0.7 + vnoise(vec2(x, d) * 3.1 - vec2(t * 0.3, t * 0.6)) * 0.3 + 0.12);
  over(c, a, vec3(1.0), 0.4 * sparkle * smoothstep(2.0, 8.0, d) * (1.0 - 0.5 * smoothstep(30.0, 60.0, d)) * detail * lum);

  over(c, a, mix(vec3(0.9, 0.97, 0.96), vec3(1.0), foam), clamp(foam, 0.0, 1.0));

  vec3 colour = c / max(a, 0.001);
  material.diffuse = czm_srgbToLinear(colour) * u_tint;
  material.alpha = a * fsInput.attributes.texCoord_1.x * (1.0 - smoothstep(52.0, 68.0, d));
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
