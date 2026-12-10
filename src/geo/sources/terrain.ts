import {
  createWorldTerrainAsync,
  Credit,
  CustomHeightmapTerrainProvider,
  EllipsoidTerrainProvider,
  GeographicTilingScheme,
  Rectangle,
  type TerrainProvider,
} from 'cesium';
import type { TerrainSourceId } from '../config';
import { loadLocalDem, type LocalDem } from '../../services/elevation/localDem';

/**
 * Terrain sources. The rendering engine only sees a Cesium TerrainProvider, so
 * sources can be swapped without touching the engine.
 *
 * - copernicus:   Copernicus GLO-30 (30 m) served with the site. No key, no quota.
 *                 The open 3D buildings were placed on this surface, so it is the
 *                 best match for them.
 * - cesium-world: Cesium World Terrain via Cesium ion (needs a token). Has vertex
 *                 normals (relief shading) and an ocean mask.
 * - ellipsoid:    flat globe, last resort.
 */

const SAMPLES = 33;

export async function createCopernicusTerrain(): Promise<{ provider: TerrainProvider; dem: LocalDem }> {
  const dem = await loadLocalDem();
  const tilingScheme = new GeographicTilingScheme();
  const seaLevel = dem.undulation(83.3, 17.72);
  const scratch = new Rectangle();
  const provider = new CustomHeightmapTerrainProvider({
    width: SAMPLES,
    height: SAMPLES,
    tilingScheme,
    credit: new Credit('Terrain: Copernicus DEM GLO-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018, provided under COPERNICUS by the EU and ESA'),
    callback: (x, y, level) => {
      const r = tilingScheme.tileXYToRectangle(x, y, level, scratch);
      const west = (r.west * 180) / Math.PI;
      const east = (r.east * 180) / Math.PI;
      const south = (r.south * 180) / Math.PI;
      const north = (r.north * 180) / Math.PI;
      const out = new Float32Array(SAMPLES * SAMPLES);
      for (let j = 0; j < SAMPLES; j++) {
        const lat = north - ((north - south) * j) / (SAMPLES - 1);
        for (let i = 0; i < SAMPLES; i++) {
          const lon = west + ((east - west) * i) / (SAMPLES - 1);
          // Outside the grids the surface is taken as mean sea level (the camera stays over Vizag).
          out[j * SAMPLES + i] = dem.ellipsoidal(lon, lat) ?? seaLevel;
        }
      }
      return out;
    },
  });
  return { provider, dem };
}

export async function createCesiumWorldTerrain(): Promise<TerrainProvider> {
  return createWorldTerrainAsync({ requestWaterMask: true, requestVertexNormals: true });
}

export const createFlatTerrain = (): TerrainProvider => new EllipsoidTerrainProvider();

export async function createTerrain(id: TerrainSourceId): Promise<{ provider: TerrainProvider; dem?: LocalDem }> {
  if (id === 'copernicus') return createCopernicusTerrain();
  if (id === 'cesium-world') return { provider: await createCesiumWorldTerrain() };
  return { provider: createFlatTerrain() };
}
