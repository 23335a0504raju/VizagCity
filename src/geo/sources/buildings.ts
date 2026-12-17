import { Cartesian3, Cesium3DTileset, Cesium3DTileStyle, createOsmBuildingsAsync, Credit, CustomShader, CustomShaderMode, UniformType } from 'cesium';
import { HEIGHT_DATA_COLORS, type BuildingSourceId } from '../config';

/**
 * 3D building sources. Both are 3D Tiles, so the engine treats them the same.
 *
 * - vizag-open: built by scripts/data/ from OpenStreetMap footprints, plus
 *   Microsoft Global ML Building Footprints where OSM has none, and Google Open
 *   Buildings v3 where neither has (mostly north of 17.83 N), with heights
 *   from OSM tags or Google Open Buildings 2.5D Temporal (2023). Served with
 *   the site, no key. Each building carries height, heightSource, footprint,
 *   osmId and name.
 * - cesium-osm: Cesium OSM Buildings via Cesium ion (token required).
 */

const PAPER = "color('#efe6d6', 1.0)";

/** Low-rise and high-rise colour of each building use. */
const USE_COLORS = {
  residential: ['#f3e2c9', '#f8f2e8'],
  commercial: ['#efcdb8', '#f6ebe3'],
  industrial: ['#d6dbdf', '#e8ecef'],
  civic: ['#eedcae', '#f6eed7'],
  religious: ['#ecbc8f', '#f3d5b8'],
  generic: ['#eee5d6', '#f7f3ec'],
} as const;

const STYLES: Record<Exclude<BuildingSourceId, 'none'>, { plain: Cesium3DTileStyle; data: Cesium3DTileStyle; control?: Cesium3DTileStyle }> = {
  'vizag-open': {
    // Model view: soft colours by use (from scripts/data/classify_buildings.py), lightened with height
    // so tall blocks read clearly. Tiles built without `use` fall back to warm white.
    control: new Cesium3DTileStyle({
      show: '${replaced} !== 1',
      color: "mix(color('#0b3a6e'), color('#3fd2ff'), clamp(${height} / 60.0, 0.0, 1.0))",
    }),
    plain: new Cesium3DTileStyle({
      // Footprints a landmark model stands in for (build_landmarks.py) are hidden; older tiles have no flag.
      show: '${replaced} !== 1',
      color: {
        conditions: [
          ...(Object.entries(USE_COLORS) as [string, [string, string]][]).map(
            ([use, [low, high]]) => [`\${use} === '${use}'`, `mix(color('${low}'), color('${high}'), clamp(\${height} / 45.0, 0.0, 1.0))`] as [string, string],
          ),
          ['true', "color('#fbf6ee')"],
        ],
      },
    }),
    data: new Cesium3DTileStyle({
      show: '${replaced} !== 1',
      color: {
        conditions: [
          ["${heightSource} === 'osm-height'", `color('${HEIGHT_DATA_COLORS.height}')`],
          ["${heightSource} === 'osm-levels'", `color('${HEIGHT_DATA_COLORS.levels}')`],
          ["${heightSource} === 'google-2.5d'", `color('${HEIGHT_DATA_COLORS.google}')`],
          ['true', `color('${HEIGHT_DATA_COLORS.estimated}')`],
        ],
      },
    }),
  },
  'cesium-osm': {
    plain: new Cesium3DTileStyle({ color: PAPER }),
    data: new Cesium3DTileStyle({
      color: {
        conditions: [
          ["${feature['height']} !== undefined", `color('${HEIGHT_DATA_COLORS.height}')`],
          ["${feature['building:levels']} !== undefined", `color('${HEIGHT_DATA_COLORS.levels}')`],
          ['true', `color('${HEIGHT_DATA_COLORS.estimated}')`],
        ],
      },
    }),
  },
};

export function buildingStyle(id: BuildingSourceId, dataView: boolean, control = false): Cesium3DTileStyle | undefined {
  if (id === 'none') return undefined;
  if (control && id === 'vizag-open') return STYLES[id].control ?? STYLES[id].plain;
  return dataView ? STYLES[id].data : STYLES[id].plain;
}

/**
 * Facade detail for the open buildings, drawn in the fragment shader so it costs no geometry or download:
 * window bays and storeys from each vertex's _FACADE grid (build_tiles.py fits a whole number of bays to
 * each wall and of storeys to the building's height), a darker band at the foot of each wall, and a
 * concrete roof tone that varies a little between buildings. Windows fade to their average tone once they
 * are only a few pixels wide, so distant views don't shimmer. At Night some windows are lit.
 * The style's colour multiplies the result afterwards, so the use colours still apply.
 * Tiles built before the facade grid have no _FACADE attribute; Cesium then reads it as (0, 0): plain walls.
 */
export const FACADE_SHADER = new CustomShader({
  mode: CustomShaderMode.MODIFY_MATERIAL,
  uniforms: {
    u_night: { type: UniformType.FLOAT, value: 0 },
    /** Control Room: 1 draws the city as a cyan hologram, with glowing window grids and floor lines. */
    u_holo: { type: UniformType.FLOAT, value: 0 },
    /** Warm bounce light on every surface (share of its colour), so walls in shade read as warm stucco, not slate. */
    u_fill: { type: UniformType.VEC3, value: new Cartesian3(0.3, 0.27, 0.22) },
  },
  fragmentShaderText: /* glsl */ `
    float facadeHash(vec2 p) {
      return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
    }
    void fragmentMain(FragmentInput fsInput, inout czm_modelMaterial material) {
      vec2 f = fsInput.attributes.facade;
      float id = float(fsInput.featureIds.featureId_0);
      if (f.x > 65000.0) {
        // Roof and parapet insides: weathered concrete, a little different on each building.
        float tone = mix(0.80, 0.93, facadeHash(vec2(id, 7.0)));
        material.diffuse *= vec3(tone, tone * 0.985, tone * 0.96);
        material.emissive += material.diffuse * u_fill * 0.6;
        material.emissive += vec3(0.05, 0.42, 0.95) * 0.55 * u_holo;
        return;
      }
      if (f.y < 1.0) {
        material.emissive += material.diffuse * u_fill; // tiles without the facade grid
        material.emissive += vec3(0.05, 0.42, 0.95) * 0.4 * u_holo;
        return;
      }
      vec2 g = vec2(f.x / 64.0, f.y / 256.0 - 4.0); // (bays along the wall, storeys above ground)
      vec2 w = max(fwidth(g), vec2(1e-4));
      vec2 r = fract(g);
      float mu = smoothstep(0.24 - w.x, 0.24 + w.x, r.x) * (1.0 - smoothstep(0.76 - w.x, 0.76 + w.x, r.x));
      float mv = smoothstep(0.30 - w.y, 0.30 + w.y, r.y) * (1.0 - smoothstep(0.76 - w.y, 0.76 + w.y, r.y));
      float win = mu * mv * step(0.0, g.y) * step(0.5, f.x);
      // Average window cover (0.52 x 0.46) once a bay is under about 4 px.
      float detail = 1.0 - smoothstep(0.18, 0.35, max(w.x, w.y));
      float avgWin = 0.24 * step(0.0, g.y) * step(0.5, f.x);
      win = mix(avgWin, win, detail);
      // Thin slab line at each floor, and a darker foot where walls meet the ground.
      float slab = (1.0 - smoothstep(0.0, 0.06 + w.y, r.y)) * step(1.0, g.y) * detail;
      float foot = mix(0.72, 1.0, smoothstep(-0.15, 0.85, g.y));
      vec3 glass = vec3(0.36, 0.42, 0.48);
      material.diffuse = mix(material.diffuse, glass, win * 0.78) * foot * (1.0 - 0.10 * slab);
      material.roughness = mix(material.roughness, 0.35, win);
      material.emissive += material.diffuse * u_fill;
      if (u_holo > 0.0) {
        // Window grid and floor lines glow cyan; walls carry a dim blue base so the shapes still read.
        material.emissive += (vec3(0.05, 0.40, 0.90) * 0.35 + vec3(0.35, 0.85, 1.0) * (win * detail * 0.9 + slab * 0.7 + (1.0 - detail) * avgWin * 0.6)) * u_holo;
      }
      if (u_night > 0.0) {
        // About a third of the windows lit, warm, chosen per window.
        float lit = step(0.64, facadeHash(floor(g) + vec2(id * 3.1, id * 1.7)));
        material.emissive += vec3(1.0, 0.72, 0.38) * lit * win * detail * u_night
          + vec3(1.0, 0.72, 0.38) * 0.30 * (1.0 - detail) * avgWin * u_night;
      }
    }
  `,
});

export async function createBuildings(id: Exclude<BuildingSourceId, 'none'>, lowPower: boolean): Promise<Cesium3DTileset> {
  let tileset: Cesium3DTileset;
  if (id === 'cesium-osm') {
    tileset = await createOsmBuildingsAsync();
  } else {
    tileset = await Cesium3DTileset.fromUrl(`${import.meta.env.BASE_URL}data/buildings/tileset.json`);
    tileset.customShader = FACADE_SHADER;
  }
  tileset.maximumScreenSpaceError = lowPower ? 24 : 16;
  return tileset;
}

/** Shown in Cesium's credit area while the open buildings are on screen. */
export const OPEN_BUILDINGS_CREDIT = new Credit(
  'Buildings: © OpenStreetMap contributors (ODbL), Microsoft Global ML Building Footprints (CDLA-Permissive-2.0), Google Open Buildings v3 (CC BY 4.0); heights: Google Open Buildings 2.5D Temporal (CC BY 4.0)',
);

