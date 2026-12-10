import * as THREE from 'three';

/**
 * Rescales façade UVs per instance so window grids keep a constant real-world
 * size no matter how each building instance is scaled, and offsets them by a
 * per-instance amount so neighbouring blocks show different lit patterns.
 */
export function applyFacadeUv(material: THREE.MeshStandardMaterial, tileWidth: number, tileHeight: number): void {
  const tw = tileWidth.toFixed(3);
  const th = tileHeight.toFixed(3);
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace(
      '#include <uv_vertex>',
      `#include <uv_vertex>
#ifdef USE_INSTANCING
  vec3 fScale = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
  float fH = abs(normal.x) > 0.5 ? fScale.z : fScale.x;
  vec2 fRep = vec2(fH / ${tw}, fScale.y / ${th});
  vec2 fOff = floor(fract(instanceMatrix[3].xz * vec2(0.1371, 0.0919)) * 8.0) / 8.0;
  #ifdef USE_MAP
    vMapUv = vMapUv * fRep + fOff;
  #endif
  #ifdef USE_EMISSIVEMAP
    vEmissiveMapUv = vEmissiveMapUv * fRep + fOff;
  #endif
#endif`,
    );
  };
  material.customProgramCacheKey = () => `facade-${tw}-${th}`;
}
