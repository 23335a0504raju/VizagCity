/**
 * Must be imported before any code that uses CesiumJS. CesiumJS loads its web
 * workers and static assets from CESIUM_BASE_URL, which vite.config.ts serves
 * (dev) and copies into dist/ (build) under `${BASE_URL}cesium/`.
 */
window.CESIUM_BASE_URL = `${import.meta.env.BASE_URL}cesium/`;

import 'cesium/Build/Cesium/Widgets/widgets.css';
