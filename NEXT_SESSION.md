# Handoff: next session

Updated 2026-12-12, seventh session (beaches). Read this first, then `README.md` (architecture, data, services, Vercel) and `scripts/data/README.md` (data pipeline).

## Prompt for the next chat (paste this)

```
Continue the Vizag 3D project (c:\projects\VizagCity). Read NEXT_SESSION.md, then README.md and
scripts/data/README.md, before changing anything. Follow the "Rules to keep" in NEXT_SESSION.md.

Goal this session: proper detailing of specific places. I will name the places and say what is wrong or
missing at each one; do not start on a place until I have named it. For each place:
- First look at it in the running app (puppeteer, screenshots; recipes in NEXT_SESSION.md, "How to test")
  and say what you see and what data exists (OSM, DEM, our own files) before changing anything.
- Keep positions real: "geographic accuracy matters more than decoration". Use only mapped facts for
  objects (OSM or another licensed source, checked); style and decoration may be invented but say which is
  which, in the app's credits/README and in your reply.
- Measure frame rate before and after (same machine, alternate old and new runs: it is noisy). Show me
  screenshots. Commit after each place; push only when I say.

Where things stand (all pushed except the last two commits, see "Done" below): beaches have painted wet
sand, dunes and ripples; animated surf (three.js builds the strips, Cesium draws them); 8 statues at RK
Beach. three.js is now in the project and is used only to BUILD geometry that Cesium renders (decided with
me: an overlay canvas can't be hidden behind buildings and hills).

Parked for later (don't do unless I ask): buildings don't blend with the ground (hard edge where walls
meet the ground, no contact shadow or ambient occlusion; roofs/walls read flat against the pale ground).
```

## Direction (decided by the user)

**Hybrid:** a miniature 3D-model look on accurate data. Real positions, heights, roads, routes and search stay; only the look is stylised. Geographic accuracy matters more than decoration.

## Done

- **Base and data:** drawn model map by default (`src/geo/sources/drawnMap.ts`, OSM land use and coastline over Copernicus shading); buildings coloured by use; Copernicus terrain by default in every mode (Cesium World Terrain selectable); roads thinned by zoom.
- **Miniature detail (step 1), all done this session:**
  - 3D trees: `scripts/data/build_trees.py` → `public/data/trees/` (466,219 instanced low-poly trees, 5.4 MB; 918 OSM-mapped trees at their positions, the rest a scatter in mapped woods, parks, scrub and the Kambalakonda sanctuary). `src/geo/treesLayer.ts`; toggle in Map data.
  - Stylised water: sea and harbour flattened to sea level from the OSM coastline (`terrain.ts`), shallows bands, surf line, lake rims (`drawnMap.ts`).
  - Landmark models: `scripts/data/build_landmarks.py` → `public/data/landmarks/vizag-landmark-objects.json`; `src/geo/landmarkModels.ts` builds the submarine, TU-142, memorial, wreck, lighthouse, temple, statue, 128 tanks and 12 cranes from simple solids. 56 footprints under them are hidden (`replaced` property in 14 building tiles). Clicking a model opens its landmark.
  - Tilt-shift lens (`src/geo/tiltShift.ts`): two-pass screen blur, fades in below 3.5 km (full at 1.2 km), on by default except low-power devices; it replaced the old depth-of-field stage. 60 fps measured with it on.
  - Warm walls at Sunset: warm ambient (image-based lighting) on buildings and trees (`lighting.ts`, `ambient`).
- **Visual pass (step 2), done at 1920×1080, 1440×900 and 390×844:**
  - "About Vizag ↓" moved above the landmark strip (no longer covers "01 RK Beach").
  - Search: Enter goes straight to the first place result and keeps the list open (Enter on a landmark already worked).
  - Landmark framing clears the panel on first load and deep links too; on phones the target is framed above the bottom sheet.
  - Distant hills were black in daylight low views (night-fade distances of 1–2 m); now only at Night.
  - Map data panel ends above the landmark strip; About category cards align.
  - Earlier fixes this session: wheel zoom near the coast (black ground came from the ground-atmosphere shader below the ellipsoid), blinking "Streaming map tiles" pill, closer opening view.
- **Performance (user reported lag, slow start, touchpad pinch):**
  - Land-use and road lookups were clamped to the data's extent: a low-zoom tile's box spanned millions of empty grid cells, which froze start-up and zoom-out for seconds. Production start-up (cold cache, headless) 54 s → 17 s; dev 43 s → 16.5 s.
  - Roads are painted into the drawn-map tiles (`sources/roadsData.ts`, `paintRoads` in `drawnMap.ts`); the 26,000 draped ground polylines (`roadsLayer.ts`) are used only over aerial imagery (`engine.syncRoads`). Overview 16 → 54 fps; 20-notch wheel zoom 17 → 54 fps (vsync-capped at 60; 2400×1250 canvas, Radeon 780M).
  - `scene.useDepthPicking = false`: zoom no longer reads back the depth buffer each frame.
  - Landmark hover and click use a screen-space test over the 13 pins instead of `scene.pick`.
  - Touchpad pinch (Ctrl+wheel) zooms the map; wheel zoom factor 9.
  - Remaining: one-off shader compiles (up to ~0.5 s per new object type, cached by Chrome after the first visit).
- **Building tiles Draco-compressed** (2026-12-11): 107 → 19.7 MB (33 → 10.5 MB gzipped). The 64 tiles fetched at start: 15.2 → 4.8 MB gzipped, 8.4 MB with no gzip. Same 2,595,807 triangles, positions exact, normals within 0.5°. Production, 1920×1080, cold cache: load at 5 Mbps 31.5 → 20 s; on localhost unchanged (median 9.0 vs 9.4 s of 5 runs); frame rate unchanged. Pre-Draco tiles are in `.data-work/buildings-uncompressed/`.
- **Scheduled city buses** (2026-12-11; user chose the reclaim.city data, scheduled only): `scripts/data/build_buses.py` → `public/data/buses/` (ODbL), `src/services/buses.ts`, `src/geo/busLayer.ts`, `src/components/ui/BusPanel.tsx`; off by default, `?buses`. Frame rate with buses on matches off (1440×900, ~80–85 fps uncapped). Live positions (the feed’s GTFS-Realtime) were deliberately left out.
- **Shoreline sawtooth fixed** (2026-12-11): the sheer step from shore to sea level followed the mesh grid. `terrain.ts` now ramps the first 25 m of water down to sea level (`LanduseIndex.coastDistance`); land heights are unchanged, so nothing placed on the DEM floats. About +0.05 ms per terrain tile.
- **Facade detail on the buildings** (2026-12-12; the user said the buildings were still plain boxes): `build_tiles.py` adds a per-vertex `_FACADE` grid (whole window bays per wall, whole storeys per building) and parapets on buildings ≥ 15 m; `FACADE_SHADER` in `sources/buildings.ts` draws windows, floor lines, a darker wall foot and varied concrete roofs, fades the windows to their average tone at a distance, and lights about a third of them at Night. A warm fill (`fill` per preset in `lighting.ts`) replaced the near-black shaded walls. Tiles 20 → 25 MB (10.5 → 15.4 MB gzipped); pre-facade tiles are in `.data-work/buildings-tiles-draco/`.
- **Smoother wheel zoom** (same day; the user asked for smoother scrolling): the wheel and touchpad pinch now glide towards the point under the cursor (`camera.ts`, `WHEEL_*`) instead of Cesium's one jump per notch, and drawn-map tiles are painted from a queue between frames (`queuePaint` in `drawnMap.ts`, 8 ms slices, newest first) instead of all inside the frame that asks for them. Measured side by side with the previous commit, frame times are similar (the machine was noisy, 2–3× between identical runs); what changes is the motion itself. Page scrolling measured smooth before and after (median frame ~1 ms). The remaining one-off stall (0.3–0.5 s, first visit only) is the 12 tree shader variants compiling when trees first come into range.
- **Beaches (2026-12-12, seventh session; user chose "three.js builds geometry, Cesium draws it")**:
  - Sand and sea painted in the map tiles (`src/geo/sources/beachPaint.ts`, called from `drawnMap.ts`): sea colour is a gradient by distance from the OSM coastline (replaced the stepped shallows); sand goes wet, damp, dry, then a warmer patchy backshore by distance from the coast, with soft dunes (shading), patchy wind ripples, grain, a tide line and sparse specks. Anchored to ground metres, so it is continuous across tiles. Beach polygons that stop short of the coast are extended up to 45 m to the coastline (decoration beyond the mapped outline). The dashed beach outlines are no longer drawn (`overlays.ts`). Cost: painting a tile at Yarada at the closest zoom is about 30 ms (was 14 ms, one tile, only at the widest beach).
  - Animated surf (`surfLayer.ts`, `surfGeometry.ts`, `surfShader.ts`): three.js (lazy chunk, 50 kB gzipped) builds 27 strips along the OSM coastline beside beach polygons and exports glTF in the browser (about 200 ms, once, when a beach first comes within 2.5 km); Cesium draws them with a `CustomShader`, so buildings and hills hide them. The shader draws three waves in turn (21 s cycle): a swell, breaking lacy foam, a sheet of water up the sand, wet sand that dries, light patterns in the shallows and a few glints. Redraws at 30 fps (20 on low power) only while a beach is on screen, otherwise none; `prefers-reduced-motion` keeps it still. The first version looked like contour lines to the user ("not like a beach"); the rewrite is the one in the code. Motion is decoration, not tide or swell data.
  - 8 statues beside RK Beach from OSM (`artwork_type=statue` within 150 m of a beach; `scripts/data/build_beach_statues.py` -> `public/data/beach/vizag-beach-statues.json`; drawn by `landmarkModels.ts` as generic figures on plinths facing the nearest sea). Size, pose and facing are not mapped. OSM maps **no** boats, umbrellas, sunbeds, lifeguard posts or catamarans at any Vizag beach (checked 2026-12-12), so none were drawn. Other mapped artwork near RK Beach (installations "Dinosaur", "Mermaids", sculptures) was left out: the user said statues only.
  - Gotchas: Cesium's shader preprocessor crashes on a one-line `/** */` comment inside GLSL (use `//`); a vertex pulled a few metres towards the eye stops the strips z-fighting with the terrain; Vite hot reload mid-run detaches puppeteer's page (edit, wait, then run).
- **Sand, every place (2026-12-12, eighth session, commits `620a61a`, `8147eaf`; not pushed):**
  - 55 of the 62 OSM "beach/sand" polygons are golf bunkers (`natural=sand` + `golf=bunker`, near 83.30°E 17.767°N); only 7 are beaches (RK, Rushikonda, Yarada, Jodugulla Palem, 3 unnamed). `build_landuse.py` now gives bunkers their own `bunker` class (drawn after `beach`; land-use file rebuilt, 1,858 polygons as before), painted by `paintBunker` in `beachPaint.ts` (pale sand, darker lip, rake lines close up; outline mapped, look invented).
  - Drawn map `maximumLevel` 19 -> 20 (about 7 cm a pixel; the closest zoom is 35 m) and new close-up sand detail in `paintBeaches` (ripple marks on wet sand, tiny wind ripples, finer grain), fading in only below about 0.5 m a pixel. Steady-state frame rate identical in alternating runs (65 / 59 / 72 fps at 40 m, 45 m, 160 m); paint cost per close tile +2 to +7 ms (noisy).
  - The thin beaches (Jodugulla Palem, Sagar Nagar, the unnamed polygons) looked right at mid zoom; no change. The pale grey-cream strip between sand and road is unmapped ground (OSM does not map it as sand), left alone on purpose.
  - Tools: scratchpad `shot.mjs` (screenshots and frame rate for several camera spots in one browser) and `ab.sh` (alternates new and old code with `git stash`), `paintms.mjs` (paint time per tile). They are not in the repo.
- **Rushikonda, groyne (2026-12-12, commit after `0fad6be`; not pushed):** OSM way 630150420 (`man_made=breakwater`) was painted flat as a `pier` polygon. It is now its own `groyne` class (not painted; the sea shows around it) and a 3D rock mound: `scripts/data/build_breakwaters.py` -> `public/data/beach/vizag-groynes.json`, `src/geo/groyneGeometry.ts` (three.js grid mesh, vertex colours, exported to glTF), `src/geo/groyneLayer.ts` (builds it within 3 km, Cesium draws it; gated with the surf on drawn map + Copernicus terrain). Invented: 2.3 m crest, slopes, rock look, sand on top, foam. Foam is faint and does not move. The terrain under the groyne is 0.3-2 m above sea level (Copernicus, ramped near the coast), which is why the foam band sits around z=0.45. Other places seen at Rushikonda, not yet done: a big wedge-shaped dark grey building near 83.384 E 17.784 N (not checked whether its shape is data or a fault), shacks standing on the sand with hard bases, the flat hillside behind the beach. Frame rate equal to before in alternating runs at 45, 170 and 450 m.
- **Buildings on slopes (2026-12-12, after the groyne; not pushed):** the Rushikonda "wedge" (OSM way 1296352654, a 117 x 35 m block on a 21 m drop) turned out to be a ground-height fault affecting 13,360 buildings (8.6 %) whose roofs were more than 10 % under the terrain. Ground is now the median of the DEM inside the footprint (was the 25th percentile of a 15 m ring), and walls drop to the lowest terrain under the footprint (`ground_lo`, +1 m margin): `ground_levels` and `--reground` in `build_buildings.py`, `bottoms` in `build_tiles.py`, `tilesetVersion` `vizag-open-buildings-4`. Roofs buried more than 10 %: 13,360 -> 265. The 21 m block still has a partly buried uphill roof (a flat roof can't follow 21 m of slope). Tiles are still 25.0 MB; frame rate equal in alternating runs at four slope and city views. Pre-change tiles are in git (`public/data/buildings`) and `.data-work/buildings-before-reground.npz` holds the old ground values. The ground estimate now follows the DEM surface model, so in dense blocks (where the DEM reads rooftops) buildings sit on the drawn terrain, a few metres higher than before.
- **Terrain pads under buildings (2026-12-12, after the slope fix; not pushed; the user said "fix the buildings properly"):** the median ground still left wedge-shaped walls on slopes. `build_pads.py` writes `public/data/buildings-pads.json` (69,948 footprints where the DEM varies >= 1 m under them; 3.2 MB, 1.1 MB gzipped); `src/geo/sources/pads.ts` (`PadIndex`) levels the Copernicus terrain under each to the building's `ground` and blends back over 5 m, inside the heightmap callback in `terrain.ts`, only on tiles with sample spacing <= 6 m. Walls are now even and shacks sit flush. Frame rate equal in alternating runs at RK city, Kailasagiri, Dolphin's Nose, Simhachalam (e.g. 74.5/76.9 new vs 73.7/75.2 old); terrain tile cost 0.2-1.0 ms vs 0.1-0.5. Limits: trees (heights baked from the DEM) within the 5 m blend zone can float or sink slightly; a small pop when terrain LOD crosses 6 m spacing; roads and drawn-map shading are not pad-aware; pad heights come from the 30 m DEM, so they are guesses. Not done: dropping the shack footprints on Rushikonda sand (a beach-wide rule flagged 24, not 2; reverted).
- **Rushikonda shacks dropped (2026-12-12, user asked):** two Microsoft-ML footprints lying wholly on the Rushikonda beach polygon (building indices 86549 and 99368, about 108 and 111 m², 3 m high) are flagged `replaced` so the app hides them (tile `l2/28_22.b3dm` only). `replaced-buildings.npy` = the 56 landmark flags + these 2 (58), rebuilt with `build_tiles.py ... building-uses.npy replaced-buildings.npy`. OSM way 860995137 (44 % on the sand) was kept. Indices change if the building merge is rerun, so re-pick them then.
- `npm run build` passes (main chunk 314 kB; Cesium chunk 4.0 MB, 1.07 MB gzipped).

## City buses redone (2026-12-15; the user said the routes and the 3D model were "not at all proper")

- Paths are snapped to OSM roads at build time (`scripts/data/match_roads.py`, used by `build_buses.py`, which now also takes `roads.json`; about 6 minutes), one-ways respected, left-hand lane baked in. Path length over 8 m from a road: 14.4 % -> 1.3 %. The cause was sparse feed points joined by straight chords.
- New model (`src/geo/busGeometry.ts`, three.js -> glTF, drawn by Cesium), heading and tilt from the road 3.2 m ahead and behind, same light as the buildings; grows up to 2.2x with distance; dot shown beyond 320 m; queued when several stand at one spot (drawing choice, not data).
- Not done: buses don't pause at stops; one-way errors in OSM would send a path the long way round (not checked road by road); frame rate equal to before in alternating runs.
- The hillside land-cover question (ESA WorldCover / slope tint behind Rushikonda) was asked and not answered.

## Bus route panel (2026-12-15; the user asked for clear routes, exact data in a modal on search or click, proper animation)

- `RouteSheet.tsx` (side panel / phone bottom sheet, chosen over a centred modal so the route stays visible), data from `public/data/buses/vizag-timetable.json` (`services/timetable.ts`): published times exactly, including stops outside the map. The map animation still uses the smoothed times in `vizag-buses.json`, so the two can differ by a few minutes.
- Map: `busRouteLine.ts` (draws itself, then flowing chevrons; numbered stops), follow camera in `busLayer.ts`, search by route code/number/stop in `SearchBox.tsx` and the bus list.

## Next, in order

0. **Detailing of specific places (next, chosen by the user 2026-12-12):** the user will name the places; see the prompt above. Ideas not done for beaches: water shimmer beyond the current glints, beach objects (nothing mapped in OSM to place), sand at Rushikonda/Yarada at ground level. **Parked:** contact shadow at building bases (terrain pads now level the ground; built-in Cesium AO was tried and rejected, -30% fps).

1. **"About the builder" section (step 3): ask the user** for the name to show, a short bio, links (GitHub, LinkedIn, website) and whether to include a photo. Don't use their account email or invent anything. Place it at the end of the About section (`src/components/sections/AboutSection.tsx`) or as a footer block, in the existing style.
2. **Vercel (step 4): checked 2026-12-11** at https://vizagcity.vercel.app (commit `4fbf4ce`): routing and place search work through `api/ors.js` (another origin gets 403); data tiles, `.b3dm` and `.cmpt` included, arrive Brotli-compressed; no failed requests or console errors; buses work. The build uses the user's ion token: **they still need to restrict it** to the Vercel URL in the ion dashboard (not verifiable from here). A second Vercel project, `vizag`, also builds on every push; ask whether it is wanted.
3. **Smaller items still open:**
   - At Night, far hills beyond a sharp line are black (the night-lights setting needs those short fade distances). Acceptable in the dark scene; revisit if the user minds.
   - Phones render at CSS resolution (low-power mode), so the hero looks soft on a 2× screen; a deliberate frame-rate trade-off.
   - Labels drawn in the scene get slightly blurred near the top edge when the tilt-shift lens is strong.
   - 29 % of buildings still use the 3 m default height (see README §8 for possible licensed gap-fillers).

## GitHub

Origin (https://github.com/23335a0504raju/VizagCity.git) was pushed up to `7f4d3ea` on 2026-12-12 (the statues). The commits after it (sand, handoff, bunkers, close-up sand) are local only. The active `gh` account (`rajuspotmies`) has no write access (403); with the user's OK, push by switching to the owner account `23335a0504raju` (`gh auth switch`), then switch back. Every push deploys to Vercel. Push only when the user says so.

## Waiting on the user

- **About the builder:** name, short bio, links, photo yes/no.

## How to test (what worked this session)

- Test server: `VITE_CESIUM_ION_TOKEN=" " npx vite --port 5195 --strictPort --bypass-lock` (started in the background; stop it by its port's process id, not the user's 5173).
- Puppeteer: `puppeteer-core` with the cached Chrome (`~/.cache/puppeteer/chrome/win64-*/chrome-win64/chrome.exe`), launched with `--use-angle=d3d11 --enable-gpu --ignore-gpu-blocklist --disable-frame-rate-limit --disable-gpu-vsync`, 1600x900. Open `http://localhost:5195/?explore`, wait for `window.__vizagEngine.initialised`, then `window.__vizag` is the CesiumWidget. Place the camera with `camera.lookAt(Cartesian3.fromDegrees(lon, lat, __vizagEngine.heightAt(lon, lat)), new HeadingPitchRange(h, p, range))` then `lookAtTransform(IDENTITY)` (import Cesium from the page's `/deps/cesium.js` URL). Wait until `globe.tilesLoaded` and the buildings and trees tilesets have loaded before the screenshot.
- Frame rate: count `scene.postRender` over 3-4 s while calling `requestRender()`. The machine is noisy: alternate old and new code (`git stash`) two or three times. Painting a drawn-map tile can be timed with `imageryProvider.paint(w, s, e, n)`.
- Good view spots (lon, lat, heading, pitch, range m): RK close 83.3211 17.7122 320 -28 450; RK shore 83.3228 17.71345 320 -55 160; Rushikonda 83.3853 17.7808 290 -30 600; Yarada 83.2648 17.6534 300 -30 900.

## Rules to keep (from the user)

- **Never read, print or commit `.env.local`** (Cesium token, ORS key). Only append to it when the user asks.
- Don't stop the user's dev server on port 5173. Test servers: `npx vite --port 51xx --strictPort --bypass-lock`; `VITE_CESIUM_ION_TOKEN=" "` forces open-data mode.
- Check pricing, free limits, terms and Vizag coverage before adding any third-party service. No Google Maps Platform. No scraping. Public Overpass only for one-off extracts. Licensed data only, with attribution visible.
- Test any replacement before removing working code.
- Pipeline data is in `.data-work/` (git-ignored). Use the `.venv-data` venv and run scripts with `python -I`.
- Browser checks: a small puppeteer script in the scratchpad (Chrome is cached under `~/.cache/puppeteer/chrome/`; in dev, `window.__vizag` is the widget and `window.__vizagEngine` the engine). Show the user screenshots of visual changes.
- Commit after each finished piece. Never commit secrets.
