/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_CESIUM_ION_TOKEN?: string;
  readonly VITE_CESIUM_ALLOW_EVAL_TOKEN?: string;
  readonly VITE_ARCGIS_API_KEY?: string;
  readonly VITE_TERRAIN_SOURCE?: string;
  readonly VITE_BUILDING_SOURCE?: string;
  readonly VITE_IMAGERY_SOURCE?: string;
  /** Base URL of an OpenRouteService proxy that adds the key server-side (recommended). */
  readonly VITE_ORS_BASE_URL?: string;
  /** OpenRouteService key used directly from the browser (exposes the key; see README). */
  readonly VITE_ORS_API_KEY?: string;
  /** Per-browser daily cap on OpenRouteService requests (default 200). */
  readonly VITE_ORS_CLIENT_DAILY_LIMIT?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

interface Window {
  /** Where CesiumJS loads its Workers, Assets and Widgets from. */
  CESIUM_BASE_URL?: string;
}

/** Set by vite.config.ts when the dev server proxies OpenRouteService with a server-side key. */
declare const __ORS_DEV_PROXY__: string;
