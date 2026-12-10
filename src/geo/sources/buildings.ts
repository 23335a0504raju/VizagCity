import { Cesium3DTileset, Cesium3DTileStyle, createOsmBuildingsAsync, Credit } from 'cesium';
import { HEIGHT_DATA_COLORS, type BuildingSourceId } from '../config';

/**
 * 3D building sources. Both are 3D Tiles, so the engine treats them the same.
 *
 * - vizag-open: built by scripts/data/ from OpenStreetMap footprints, plus
 *   Microsoft Global ML Building Footprints where OSM has none, with heights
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

const STYLES: Record<Exclude<BuildingSourceId, 'none'>, { plain: Cesium3DTileStyle; data: Cesium3DTileStyle }> = {
  'vizag-open': {
    // Model view: soft colours by use (from scripts/data/classify_buildings.py), lightened with height
    // so tall blocks read clearly. Tiles built without `use` fall back to warm white.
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

export function buildingStyle(id: BuildingSourceId, dataView: boolean): Cesium3DTileStyle | undefined {
  if (id === 'none') return undefined;
  return dataView ? STYLES[id].data : STYLES[id].plain;
}

export async function createBuildings(id: Exclude<BuildingSourceId, 'none'>, lowPower: boolean): Promise<Cesium3DTileset> {
  let tileset: Cesium3DTileset;
  if (id === 'cesium-osm') {
    tileset = await createOsmBuildingsAsync();
  } else {
    tileset = await Cesium3DTileset.fromUrl(`${import.meta.env.BASE_URL}data/buildings/tileset.json`);
  }
  tileset.maximumScreenSpaceError = lowPower ? 24 : 16;
  return tileset;
}

/** Shown in Cesium's credit area while the open buildings are on screen. */
export const OPEN_BUILDINGS_CREDIT = new Credit(
  'Buildings: © OpenStreetMap contributors (ODbL), Microsoft Global ML Building Footprints (CDLA-Permissive-2.0); heights: Google Open Buildings 2.5D Temporal (CC BY 4.0)',
);

