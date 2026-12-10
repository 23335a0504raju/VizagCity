# Handoff: next session

Written 2026-12-10 at the end of a long session, then updated later the same day (see "New requests" and "Done in the second session"). Read this first, then `README.md` (architecture, data, services) and `scripts/data/README.md` (data pipeline).

## New requests from the user (2026-12-10): do these first

The user reviewed the running app (ion mode, Bing aerial) and asked for the following, in this order.

### A. Blurry places: make close-up views sharp

Screenshots from the user: the RK Beach and Vizag Port close-ups look soft and smeared, at both the hero view and normal zoom. Test **in ion mode** (the token is already in `.env.local`, so a test server picks it up; don't read the file). Find the cause by comparing screenshots before and after each change, at the user's screen size (1920 × 1080 and a 1.25 or 1.5 device-pixel ratio).

Suspects, most likely first:
1. **`useBrowserRecommendedResolution: true`** (`src/geo/engine.ts:93`). This renders at CSS pixels, not device pixels, so on a scaled Windows display (125 % or 150 %) the whole map is upscaled and soft. Try `false`, or set `resolutionScale` to `min(devicePixelRatio, 2)` on capable devices and keep 1 in low-power mode. Measure the frame-rate cost.
2. **`scene.globe.maximumScreenSpaceError = 2`** (line 98). Imagery and terrain tiles stop refining early. Try 1.5 or 1.33 and compare.
3. **Bing aerial resolution over Vizag.** Bing may have only zoom level 17–18 here. Compare it with Esri World Imagery (needs `VITE_ARCGIS_API_KEY`; check pricing first, see §6 of the README) at the same views, and check which source is sharper for Vizag.
4. **Terrain smearing on steep slopes.** In the Vizag Port shot, the hillside imagery stretches because the terrain is 30 m Copernicus or Cesium World Terrain. That is a data limit; note it and don't hide it.
5. **The hero view.** The left side has a soft white gradient behind the text, which is intended. Confirm that the map itself isn't also blurred there (the depth-of-field lens is off by default).

Geographic accuracy matters more than decoration, so don't sharpen with filters that invent detail.

**Progress (third session, 2026-12-10):**
- **Black ground when zoomed in: fixed** (`src/geo/camera.ts`). Cause: once the camera drops below the WGS84 ellipsoid, CesiumJS treats it as underground and stops drawing the globe. In Vizag the ellipsoid is about 72 m above sea level. Shown in tests: at the same RK Beach view, the ground renders at +15 m and +40 m ellipsoidal height and is black at −5 m. `keepAboveGround()` runs every frame and holds the camera at least 5 m above the ellipsoid and 20 m above the terrain. The zoom buttons (`moveForward`, which skips the controller's collision check) also stop 60 m from the focus point. Verified: twelve presses of + at RK Beach and at the port now end over visible ground.
- **Render resolution: fixed** (`engine.ts`). It was drawing 1920 × 1080 on a 2400 × 1350 display (125 % scaling) and stretching it. Now `useBrowserRecommendedResolution` is `false` except in low-power mode, capped at 2× device pixels. Frame rate is 56–57 fps at 2400 × 1350 on a Radeon 780M. Edges, labels and buildings are visibly crisper.
- **Imagery detail:** `globe.maximumScreenSpaceError` is now 1.5 on desktop (was 2; 3 in low-power mode). A sharpness measure was inconclusive, because tile loading varies between runs; keep it unless it costs frames on weaker machines.
- **What remains soft is the data:** Bing's finest imagery over Vizag is roughly 0.5–1 m a pixel, so street-level views look soft at any setting. Only a sharper source (Esri; check pricing first) or a stylised look (see E) changes that.

### E. Discussion with the user: real map or stylised miniature world?

The user asked whether a hand-built stylised 3D world would be better, pointing to https://noviraj.com/playground/ai/play/chennai-explorer.html. That page is a stylised "miniature island". Its own note says "positions are approximate and compressed to fit the island". This project started the same way (`_legacy-miniature/`, React Three Fiber) and moved to real data because the user ranked geographic accuracy above decoration. Three options were put to the user:
1. **Real map, polished** (current path): accurate, with working routes and search; close-ups limited by imagery.
2. **Stylised miniature** like the reference: crisp and attractive at any zoom, but not accurate (compressed positions), and routes and search no longer fit. A rebuild of about 3–5 sessions.
3. **Hybrid:** keep real terrain, buildings, roads, routes and search, but give it a clean stylised look: no photo at close range (or a styled base map), buildings coloured by type, better lighting, low-poly models of the 13 landmarks at their true positions, and zoom limits where it looks good. About 2 sessions.
**Decision (user, 2026-12-10): the hybrid (option 3).** Plan, in order:
1. Drawn base map by default: open relief map, roads on; aerial imagery stays available in the Map data panel.
2. OSM land-use fills (parks, forest, beach, water, industrial, residential), a one-off extract with a compact JSON, drawn on the ground.
3. Buildings coloured by type (OSM `building`, `amenity`, `shop` tags), plus a subtle height tone. Needs a pipeline rebuild of the tiles.
4. Lighting: ambient occlusion or shading for the miniature feel; measure the frame cost.
5. Low-poly models of the 13 landmarks at their true positions, built in code (no unlicensed models).
Then B (the visual pass) against the new look.

**User clarification (2026-12-10):** "other than a regular map, it should be more like a Vizag 3D model like the reference, with proper detailing". So the target is a **miniature 3D model (diorama) look on accurate data**, not a flat map:
- drawn ground with land-use colours (step 2), crisp at any zoom;
- **3D trees** (instanced low-poly) scattered in OSM wood, park and scrub areas, plus OSM `natural=tree` points;
- buildings in a soft pastel palette by type, a lighter roof tone, and ambient occlusion so they read as a model;
- stylised water (calm colour with light shading, a shoreline band);
- detailed landmark models (lighthouse, submarine, TU-142 aircraft, statues, temple), built in code at true positions;
- the tilt-shift (depth-of-field) lens on by default for close views, if the frame cost allows.
Positions, heights and roads stay real; only the look is stylised.

**Progress on the hybrid (2026-12-10, end of the third session):**
- Done, step 1: the drawn model map is the default in every mode (`config.ts`), labelled "Model map (drawn)"; aerial imagery is still in the panel.
- Done, step 2: `src/geo/sources/drawnMap.ts`, a custom imagery provider that paints each 256 px tile in the browser. It draws relief sampled from the DEM per tile, the sea from the OSM coastline (DEM 0 m line outside the study area), land-use fills, and a shoreline band at close range. Data: `public/data/landuse/vizag-landuse.json`, built by `scripts/data/build_landuse.py`, with `fetch_osm.py landuse|coast`. The old single-image relief (`createReliefLayers`) was removed after the new map was verified. The beach overlay fill was dropped (outline kept), because teal over the sand read as green.
- Done, step 3: `scripts/data/classify_buildings.py` and `build_tiles.py [uses.npy]` give each building a `use`. Tiles rebuilt in place (`tileset.json` unchanged, 382 L2 tiles). The previous tiles are backed up in `.data-work/buildings-tiles-old/`. The style in `buildings.ts` colours by use with a height lift. Building light now follows the preset (`PRESETS[*].buildingLight`, `LightingController.setBuildings`), so buildings are bright pastel by day and dim at night.
- Tried and rejected: Cesium's built-in ambient occlusion. It left banding stripes over the ground and buildings and cost about 4 fps.
- Known: at Sunset, camera-facing walls are backlit and stay cool grey. Consider a small warm ambient term in the B pass.
- **Next:** step 4 (lighting polish, perhaps a custom shader with face-based shading instead of AO), 3D trees (fetch `natural=tree` points; instanced low-poly trees in forest and park polygons), stylised water, landmark models, the tilt-shift default. Then the B visual pass, D (builder section, needs the user's text), and the release check.
- The data venv is `.venv-data` (Python 3.14; requirements install cleanly). Test servers were stopped at the end of the session.

### B. Correct and polished visuals on every screen

The user wants every screen to look right. Go through each screen at 1920 × 1080, 1440 × 900 and 390 × 844, and fix what looks wrong:
- the hero;
- the explore view;
- the landmark drawer;
- the map data panel;
- the building card;
- the search results and place card;
- routes;
- Morning, Sunset and Night;
- the About and Attractions sections.

Known so far:
- ~~the night-lights notice covers the top of the map~~ **fixed**: notices are now a compact one-line pill (`GeoNotices.tsx`), info notices fade after 8 s, and the night-lights text is short ("Night city lights aren't in this Cesium ion account yet…"); other failures still show the real reason;
- the "About Vizag ↓" scroll hint at the bottom left overlaps the first landmark ("01 RK Beach") in the dock at desktop sizes;
- buildings are flat grey boxes over aerial imagery (see "Building colour" below).

### C. API keys: the user must create them; Claude can guide

The user asked whether Claude can sign up for the keys itself in a browser. It shouldn't: creating accounts and accepting terms in the user's name, and handling their credentials, is for the user to do. Give them short step-by-step instructions instead, and they paste each key into `.env.local` themselves.
- ~~**openrouteservice**~~ **done 2026-12-10** (key added by the user): sign up at https://account.heigit.org, choose the free Standard plan, copy the key, and add `ORS_API_KEY=...` (no `VITE_` prefix). Then finish task 2 below.
- ~~**Earth at Night**~~ **added by the user 2026-12-10**: on https://ion.cesium.com, go to Asset Depot, find "Earth at Night" (asset 3812) and choose "Add to my assets". No key change is needed. Until then, consider making that notice less intrusive (shown once, or only when Night is selected), because it currently appears on every load.
- **ArcGIS** (optional, possibly sharper imagery; see A.3): only after checking pricing and card requirements with the user.

To check whether the ORS key has been added without reading `.env.local`, start a test server and request `GET /api/ors/_usage`. It returns JSON only when the dev proxy has a key; otherwise it returns the HTML page.

### D. "About the builder" section

Add a section about the person who built the app. **Ask the user first** for the text: the name to show, a short bio, links (GitHub, LinkedIn, website) and whether to include a photo. Don't use their account email or invent details. A good place is the end of the About section (`src/components/sections/AboutSection.tsx`) or a small footer block, styled like the existing sections.

## Done in the second session (2026-12-10)

- **`npm run build`** passes again, with the full roads file in `dist/`. Main chunk 303 kB; Cesium chunk 4.0 MB (1.06 MB gzipped).
- **`npm run preview`** (ion mode): the only console error is the expected 404 for asset 3812 (Earth at Night). It falls back cleanly.
- **Roads over Bing aerial:** checked in an overview and a close-up at RK Beach. Beach Road lines up with the road in the imagery, and the casing is readable without hiding the photo.
- **Frame rate with roads on:** on a 390 × 844 viewport with the CPU throttled 4×, it holds 59–60 fps with roads on and off (p50 16.6 ms; p95 18–23 ms). Measured on an AMD Radeon 780M, not a phone GPU, so a real low-end phone check is still worth doing. No need to split roads into cells yet.
- **Night over the relief map:** fine.
- **Sunset over the relief map:** it was washed out, with land and sea the same yellow and the coastline hard to see. Fixed with a `map` tone override in `src/geo/lighting.ts`: drawn base maps get brightness 1.0 and saturation 0.85 at Sunset, and aerial photos keep the 1.35 lift. The engine passes `photo` to `refreshImagery()` from `setImagery()`. Verified on screen; type-check passes.
- **Building colour in open mode:** mid-grey over the paper relief map. It reads clearly and contrasts well, so it was left as is.
- **Live openrouteservice: done.** The user gave the key and it was appended to `.env.local`. Walk, cycle, drive and search all work live; README §8 and §10 are updated. The user must restart their own `npm run dev` on port 5173 to pick up the key.
- **Earth at Night asset added by the user:** the 404 is gone. But in the Night view at city scale the light glow wasn't visible in the test screenshot. Check that the layer is shown (`LightingController.setNightLights`, `nightAlpha`/`dayAlpha`, layer order) and that it reads at city zoom.
- **Search box:** pressing Enter after typing didn't pick the first result; the list stayed open. Check the keyboard behaviour in `SearchBox.tsx`.
- **Not done yet:** the mobile pass (390 × 844), including routing in the drawer.

Test helper (temporary scratchpad, may be gone): `shot.mjs`, a puppeteer script that takes `url outPrefix stepsJson WxH`. Its steps are click by title or aria-label, click by text, type, key, wait, shot, eval, fps, cpu throttle, and ORS fixtures. It masks tokens in logged URLs. Recreate it if it's missing. For fixture routing, run a test server with `VITE_CESIUM_ION_TOKEN=" " VITE_ORS_BASE_URL=/api/ors npx vite --port 5176 --strictPort --bypass-lock` and intercept `/api/ors/*` in puppeteer. `VITE_CESIUM_ION_TOKEN=" "` forces open-data mode without touching `.env.local`.

Note: an old `vite preview` (PID 8564, port 5196) and something on port 5179 were still running from an earlier session and hold Vite's lock. They aren't the user's server on port 5173, but ask before stopping them.

## Where things stand

The app is a CesiumJS 3D map of Visakhapatnam. These parts work and have been tested in headless Chrome:

- **Open-data mode (no keys):**
  - Copernicus GLO-30 terrain;
  - 155,615 open 3D buildings (OSM + Microsoft footprints, heights from OSM and Google Open Buildings 2.5D);
  - a relief map drawn from the terrain.
- **Ion mode:** the user's Cesium ion token is now in `.env.local` (verified: Bing aerial, Cesium World Terrain and the buildings load). The user must restart their own `npm run dev` on port 5173 to pick it up.
- **Map data panel:** live switching of terrain, buildings and imagery; overlay toggles; service status; attribution.
- **Building click card** and the height-source colour view.
- **Routing (openrouteservice) and place search (Pelias):** UI, dev proxy and Worker are done, but they are **tested only against fixture responses**. There is no ORS key yet.
- **`npm run build`:** passes type-checks. Cesium is in its own lazy chunk (main chunk ≈303 kB).
- **Docs:** `README.md` was rewritten; `scripts/data/README.md` and `requirements.txt` were added.

## Remaining work, in order

### 1. Road network: done

`public/data/roads/vizag-roads.json` is complete: 26,058 ways, about 5,230 km, OSM extract from 2026-12-10T10:54Z, 1.2 MB (0.38 MB gzipped). The raw extract and cache are in `.data-work/osm/`. It was verified on the open relief map in a city-wide overview and a Siripuram close-up. The README has the final numbers.

Still worth a look:
- **Frame rate on a low-end phone with roads on.** If it is slow, split the per-class `GroundPolylinePrimitive`s into spatial cells in `src/geo/roadsLayer.ts`.
- **Roads over Bing aerial imagery.** Roads are off by default in ion mode; switch them on in the Map data panel to check them.

To refresh the data later:

```bash
python -m venv .venv-data && .venv-data/Scripts/activate
pip install -r scripts/data/requirements.txt
python -I scripts/data/fetch_osm.py roads .data-work/osm/roads.json .data-work/osm/cache-new   # new cache folder = fresh data
python -I scripts/data/build_roads.py .data-work/osm/roads.json public/data/roads/vizag-roads.json
```

### 2. Live openrouteservice test (needs the user's key)

1. Ask the user to create a free key at https://account.heigit.org and add `ORS_API_KEY=...` to `.env.local` **themselves** (no `VITE_` prefix).
2. Restart the dev server.
3. Test, from the landmark drawer and from a searched place:
   - Walk, Cycle and Drive routes;
   - place search, for example "Siripuram" or "Jagadamba".
4. Confirm the response shapes match what `src/services/providers/openrouteservice.ts` expects:
   - directions: GeoJSON `features[0].geometry.coordinates` as `[lon, lat, ele]`, plus `properties.summary` and `ascent`/`descent`;
   - Pelias: `features[].geometry` and `properties.label`.
5. Watch the dev proxy log: `[ors] kind status (used/limit today)`.
6. Afterwards, remove "tested only against fixtures" from README §8 and §10.

### 3. Smaller items

- **Night preset:** once the user adds "Earth at Night" (asset 3812) from the Cesium ion Asset Depot to their account, the night-lights notice should disappear. Without it the app falls back cleanly.
- **Night and Sunset over the relief map (open mode):** check they look reasonable. `src/geo/lighting.ts` dims imagery layers; the relief layers are included.
- **Building colour in open mode:** buildings render mid-grey over the paper-coloured relief map, but bright over aerial imagery. Decide whether that is fine or whether the relief-mode style needs a lighter tone (`src/geo/sources/buildings.ts`).
- **Mobile:** run a quick pass once roads are complete (390 × 844), including routing in the drawer.
- **Release check:** run `npm run build` again, because `dist/` predates the full roads file. Then `npm run preview` and check for console errors.
- **Optional data improvement:** 29 % of buildings still use the 3 m default. Possible gap-fillers, each needing its licence checked first:
  - 3D-GloBFP, which was never checked;
  - a newer Google Open Buildings temporal epoch.
  - GlobalBuildingAtlas is CC BY-NC, so don't use it.

## Rules to keep (from the user)

- **Never read the user's `.env` / `.env.local` files**; an attempt was blocked. Write only by appending when asked, and never print or commit tokens.
- Check pricing, limits, terms and Vizag coverage before adding any service. Set caps or quotas where possible. A free allowance does not by itself prevent charges.
- **Google Maps Platform is rejected:**
  - its terms forbid using its data on a non-Google map;
  - it has no 3D coverage for India.
  - The Google Open Buildings *dataset* is fine (CC BY 4.0).
- Don't scrape. Don't use public OSM/Overpass servers at runtime, only for one-off extracts. Use licensed data only, and keep attribution visible.
- Test any replacement before removing working functionality.
- Geographic accuracy matters more than decoration.
- Don't stop the user's own dev server on port 5173. Start test servers on other ports with `npx vite --port 51xx --strictPort --bypass-lock`, because the user's server holds Vite's lock.

## Where things are

| What | Path |
|---|---|
| Pipeline inputs and intermediates (git-ignored, ≈186 MB) | `.data-work/`: `dem/` (Copernicus tiles), `ms/` (Microsoft quadkey 123310330), `osm/` (buildings.json and the roads cache), `google_heights_2023.npz`, `buildings.npz`, `buildings-report.json` |
| Built data served by the app | `public/data/terrain/`, `public/data/buildings/` (≈105 MB), `public/data/roads/` (complete) |
| Service layer (no Cesium) | `src/services/` |
| 3D engine | `src/geo/engine.ts`, `src/geo/sources/*` |
| ORS production proxy | `deploy/ors-proxy.worker.js` |

The headless-browser screenshot helper used for testing (puppeteer, `shot.mjs`) lived in the session's temporary scratchpad and may be gone. Recreate a small puppeteer script if needed. It needs to:
- load a URL;
- wait until `#root` has rendered and the loader has closed;
- run actions: click a button by its title, type into an input, press keys;
- intercept `/api/ors/*` with fixture files to test routing without a key;
- save screenshots.

## GitHub and Vercel (2026-12-10)

- Git repository created; first commit `629900a` on `main` (521 files, staged files scanned for keys: none). Remote `origin` = https://github.com/23335a0504raju/VizagCity.git.
- **The push failed (403):** this machine's Git credentials are for the GitHub account `rajuspotmies`, and the repo belongs to `23335a0504raju`. The user must push with the right account, or add `rajuspotmies` as a collaborator. Then run `git push -u origin main`.
- Vercel is ready: `vercel.json` (Vite build, cache headers, `/api/ors/*` rewrite) and `api/ors.js` (the routing proxy as a Vercel Function, tested locally against the live API: route 200, outside area 400, wrong origin 403, other path 404, no key 503). Environment variables are listed in README "Deploying on Vercel".
- After the first deploy, check: the routing and search on the live URL, that `.b3dm` tiles are served compressed (Vercel may not gzip `application/octet-stream`), and restricting the Cesium ion token to the Vercel URL.
