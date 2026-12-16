/**
 * Geographic engine configuration. Keys come from the environment (see
 * .env.example); none is committed. This module imports no CesiumJS, so UI code
 * can use it without pulling Cesium into the main bundle.
 */

/** Your Cesium ion access token, from https://ion.cesium.com/tokens */
export const ION_TOKEN: string = (import.meta.env.VITE_CESIUM_ION_TOKEN ?? '').trim();

/**
 * Development only: CesiumJS ships with a rotating evaluation token that its
 * authors provide for trying the library out. It must not be used in
 * production, so it is only honoured by the dev server and only on request.
 */
export const ALLOW_EVAL_TOKEN = import.meta.env.DEV && import.meta.env.VITE_CESIUM_ALLOW_EVAL_TOKEN === 'true';

/** ArcGIS Location Platform API key (optional): World Imagery basemap, 2M free tiles a month. */
export const ARCGIS_KEY: string = (import.meta.env.VITE_ARCGIS_API_KEY ?? '').trim();

/**
 * Cesium ion access:
 * - `ion`     your own token
 * - `eval`    Cesium's bundled evaluation token, dev server only
 * - `offline` no token: ion layers are unavailable; open layers still work
 */
export type GeoMode = 'ion' | 'eval' | 'offline';
export const GEO_MODE: GeoMode = ION_TOKEN ? 'ion' : ALLOW_EVAL_TOKEN ? 'eval' : 'offline';
export const ION_AVAILABLE = GEO_MODE !== 'offline';

/** Cesium ion asset ids (Cesium's default "global" assets, available to every ion account). */
export const ION_ASSETS = {
  /** Earth at Night (NASA Black Marble 2016). Real satellite-observed night lights, used for the Night preset. */
  earthAtNight: 3812,
};

// ---------------------------------------------------------------------------
// Data sources. The engine renders whatever source is selected; adding a new
// provider means adding an id here and a loader in src/geo/sources/.

export type TerrainSourceId = 'copernicus' | 'cesium-world' | 'ellipsoid';
export type BuildingSourceId = 'vizag-open' | 'cesium-osm' | 'none';
export type ImagerySourceId = 'bing-aerial' | 'bing-road' | 'arcgis-imagery' | 'open-relief' | 'natural-earth';

export interface SourceInfo<T extends string> {
  id: T;
  label: string;
  detail: string;
  /** Why it cannot be used right now, if it cannot. */
  unavailable?: string;
}

const NEEDS_ION = 'Needs a Cesium ion token (VITE_CESIUM_ION_TOKEN).';

export const TERRAIN_SOURCES: SourceInfo<TerrainSourceId>[] = [
  { id: 'copernicus', label: 'Copernicus GLO-30', detail: '30 m open elevation, served with the site. Matches the open buildings and trees; water flattened to sea level from the OSM coastline.' },
  { id: 'cesium-world', label: 'Cesium World Terrain', detail: 'Streamed from Cesium ion, with relief shading and an ocean mask.', unavailable: ION_AVAILABLE ? undefined : NEEDS_ION },
  { id: 'ellipsoid', label: 'Flat', detail: 'No elevation.' },
];

export const BUILDING_SOURCES: SourceInfo<BuildingSourceId>[] = [
  { id: 'vizag-open', label: 'Open buildings (OSM + Microsoft + Google)', detail: '242,709 footprints; heights from OSM and Google Open Buildings 2.5D (2023).' },
  { id: 'cesium-osm', label: 'Cesium OSM Buildings', detail: 'OpenStreetMap footprints only, mostly default 3 m heights here.', unavailable: ION_AVAILABLE ? undefined : NEEDS_ION },
  { id: 'none', label: 'Hide buildings', detail: '' },
];

export const IMAGERY_SOURCES: SourceInfo<ImagerySourceId>[] = [
  { id: 'bing-aerial', label: 'Bing aerial', detail: 'Via Cesium ion.', unavailable: ION_AVAILABLE ? undefined : NEEDS_ION },
  { id: 'arcgis-imagery', label: 'Esri World Imagery', detail: 'ArcGIS Location Platform, 2M free tiles a month.', unavailable: ARCGIS_KEY ? undefined : 'Needs an ArcGIS API key (VITE_ARCGIS_API_KEY).' },
  { id: 'bing-road', label: 'Bing road map', detail: 'Via Cesium ion.', unavailable: ION_AVAILABLE ? undefined : NEEDS_ION },
  { id: 'open-relief', label: 'Model map (drawn)', detail: 'The miniature-model look: OSM coastline and land use over Copernicus hill shading (ESA WorldCover cover where OSM maps none), drawn in your browser. Sharp at every zoom. No key.' },
  { id: 'natural-earth', label: 'Natural Earth II', detail: 'Low-resolution relief map bundled with CesiumJS. No key.' },
];

export const isAvailable = <T extends string>(list: SourceInfo<T>[], id: T) => list.some((s) => s.id === id && !s.unavailable);

const envChoice = <T extends string>(list: SourceInfo<T>[], value: string | undefined): T | undefined =>
  value && isAvailable(list, value as T) ? (value as T) : undefined;

/** Defaults: the best source available with the keys present; env vars can override. */
export const DEFAULT_SOURCES = {
  // Copernicus in every mode (since 2026-12-10): the buildings and trees were placed on it, and its water is
  // flattened to sea level from the OSM coastline, which the model look needs. Cesium World Terrain (with an
  // animated ocean mask) agrees with it to ~3 m here and stays selectable in the Map data panel.
  terrain: envChoice(TERRAIN_SOURCES, import.meta.env.VITE_TERRAIN_SOURCE) ?? ('copernicus' as TerrainSourceId),
  buildings: envChoice(BUILDING_SOURCES, import.meta.env.VITE_BUILDING_SOURCE) ?? ('vizag-open' as BuildingSourceId),
  imagery:
    // The drawn model map is the default look (decided 2026-12-10); aerial imagery stays one click away.
    envChoice(IMAGERY_SOURCES, import.meta.env.VITE_IMAGERY_SOURCE) ?? ('open-relief' as ImagerySourceId),
} satisfies { terrain: TerrainSourceId; buildings: BuildingSourceId; imagery: ImagerySourceId };

/** Colours of the "Building height data" view (kept here so UI code can use them without loading CesiumJS). */
export const HEIGHT_DATA_COLORS = {
  height: '#b4472b',
  levels: '#d49a2a',
  google: '#13706e',
  estimated: '#d8d2c7',
};

/** `?fx=0` disables post-processing (debugging, weak GPUs). */
export const FX_ENABLED = typeof window === 'undefined' || new URLSearchParams(window.location.search).get('fx') !== '0';
