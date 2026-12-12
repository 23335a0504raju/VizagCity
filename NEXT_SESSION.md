# Handoff: next session

Updated 2026-12-12, sixth session. Read this first, then `README.md` (architecture, data, services, Vercel) and `scripts/data/README.md` (data pipeline).

## Prompt for the next chat (paste this)

```
Continue the Vizag 3D project (c:\projects\VizagCity). Read NEXT_SESSION.md, then README.md and
scripts/data/README.md, before changing anything. Follow the "Rules to keep" in NEXT_SESSION.md.

Goal this session: make the beaches look good, using three.js.

Where things stand:
- The map is CesiumJS (src/geo/engine.ts). The ground is the "drawn map": imagery tiles painted in the
  browser (src/geo/sources/drawnMap.ts) from OSM land use and coastline over Copernicus hill shading.
  Beaches today are only a flat sand colour (LANDUSE_STYLE.beach, #f2e0ae) plus stepped "shallows"
  bands and a bright surf line painted into those tiles. The sea is flattened to sea level from the OSM
  coastline in src/geo/sources/terrain.ts, with a 25 m ramp at the shore. Palms and other trees are
  instanced 3D Tiles (src/geo/treesLayer.ts, scripts/data/build_trees.py).
- Beach polygons come from OSM (natural=beach) in public/data/landuse/vizag-landuse.json
  (src/geo/sources/landuse.ts reads it). Beach landmarks: RK Beach, Rushikonda, Yarada
  (src/data/landmarks.ts).
- three.js is NOT in the project yet. Decide first how it joins Cesium, and test before building on it:
  (a) a three.js canvas over Cesium's, with its camera synced each frame from Cesium's camera
  (the known Cesium + three.js pattern; depth doesn't mix, so 3D objects won't hide behind
  Cesium buildings or hills), or (b) using three.js only to build geometry and export glTF that
  Cesium renders as models or 3D Tiles (depth, lighting and picking stay correct). Recommend one,
  with the trade-offs, and ask me before committing to it.
- Ideas to explore for the beaches: animated waves and foam along the surf line, wet-sand band,
  sand texture or ripples, beach details (umbrellas, boats, fishing catamarans at the right
  places only if mapped in OSM), water that shimmers. Keep positions real: "geographic accuracy
  matters more than decoration".
- Keep frame rate: measure before and after (puppeteer scripts; Chrome is cached under
  ~/.cache/puppeteer/chrome/). Show me screenshots of visual changes. Commit after each piece;
  push only when I say.

Parked for later (don't do now): buildings don't blend with the ground: there is a hard edge
where walls meet the ground (no contact shadow or ambient occlusion), and roofs/walls read a bit
flat against the pale ground.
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
- `npm run build` passes (main chunk 314 kB; Cesium chunk 4.0 MB, 1.07 MB gzipped).

## Next, in order

0. **Beaches (in progress, 2026-12-12).** The user chose: three.js builds geometry, Cesium draws it (no overlay canvas: it can't be hidden by buildings).
   - Done: wet sand, grain, tide line and a smooth sea colour in the map tiles (`sources/beachPaint.ts`); beach outlines no longer drawn.
   - Done: animated surf at coastal beaches (`surfLayer.ts`, `surfGeometry.ts` with three.js, `surfShader.ts`), 30 fps redraw only while in view. Cesium crashes on a one-line `/** */` comment inside GLSL; use `//`.
   - Done: surf redone as breaking lacy foam, wash and wet sand (user said the first version didn't look real). Beach objects: OSM maps no boats, umbrellas or lifeguard posts, so only the 8 statues at RK Beach were added (`build_beach_statues.py`, `landmarkModels.ts`).
   - Next (optional): water shimmer.
   - **Parked:** buildings don't blend with the ground (hard wall-to-ground edge, no contact shadow).

1. **"About the builder" section (step 3): ask the user** for the name to show, a short bio, links (GitHub, LinkedIn, website) and whether to include a photo. Don't use their account email or invent anything. Place it at the end of the About section (`src/components/sections/AboutSection.tsx`) or as a footer block, in the existing style.
2. **Vercel (step 4): checked 2026-12-11** at https://vizagcity.vercel.app (commit `4fbf4ce`): routing and place search work through `api/ors.js` (another origin gets 403); data tiles, `.b3dm` and `.cmpt` included, arrive Brotli-compressed; no failed requests or console errors; buses work. The build uses the user's ion token: **they still need to restrict it** to the Vercel URL in the ion dashboard (not verifiable from here). A second Vercel project, `vizag`, also builds on every push; ask whether it is wanted.
3. **Smaller items still open:**
   - At Night, far hills beyond a sharp line are black (the night-lights setting needs those short fade distances). Acceptable in the dark scene; revisit if the user minds.
   - Phones render at CSS resolution (low-power mode), so the hero looks soft on a 2× screen; a deliberate frame-rate trade-off.
   - Labels drawn in the scene get slightly blurred near the top edge when the tilt-shift lens is strong.
   - 29 % of buildings still use the 3 m default height (see README §8 for possible licensed gap-fillers).

## GitHub

Origin (https://github.com/23335a0504raju/VizagCity.git) was pushed up to `4fbf4ce` on 2026-12-11. The active `gh` account (`rajuspotmies`) has no write access (403); with the user's OK, push by switching to the owner account `23335a0504raju` (`gh auth switch`), then switch back. Every push deploys to Vercel. Push only when the user says so.

## Waiting on the user

- **About the builder:** name, short bio, links, photo yes/no.

## Rules to keep (from the user)

- **Never read, print or commit `.env.local`** (Cesium token, ORS key). Only append to it when the user asks.
- Don't stop the user's dev server on port 5173. Test servers: `npx vite --port 51xx --strictPort --bypass-lock`; `VITE_CESIUM_ION_TOKEN=" "` forces open-data mode.
- Check pricing, free limits, terms and Vizag coverage before adding any third-party service. No Google Maps Platform. No scraping. Public Overpass only for one-off extracts. Licensed data only, with attribution visible.
- Test any replacement before removing working code.
- Pipeline data is in `.data-work/` (git-ignored). Use the `.venv-data` venv and run scripts with `python -I`.
- Browser checks: a small puppeteer script in the scratchpad (Chrome is cached under `~/.cache/puppeteer/chrome/`; in dev, `window.__vizag` is the widget and `window.__vizagEngine` the engine). Show the user screenshots of visual changes.
- Commit after each finished piece. Never commit secrets.
