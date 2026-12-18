# Vizag 3D: an interactive 3D map of Visakhapatnam

A browser-based 3D model of a real city, built from open data: its buildings, terrain, roads, coastline, landmarks and city buses.

**Source:** [github.com/23335a0504raju/VizagCity](https://github.com/23335a0504raju/VizagCity)

**Stack:** React 19 · TypeScript · CesiumJS · three.js · Zustand · Tailwind CSS v4 · Vite · Python (data pipeline) · Vercel

---

## Summary

Vizag 3D lets you fly over Visakhapatnam, open its landmarks, look up buildings, plan walking, cycling and driving routes, and see city buses on the map, live where GPS is available and from their timetables otherwise. Positions, outlines and roads come from real data. The visual style is that of a miniature model. It runs with no API keys, using open data shipped with the site.

## By the numbers

| | |
|---|---:|
| Buildings in 3D | 242,709 |
| Road network | about 6,480 km |
| Low-poly trees | 876,011 |
| Named places searchable offline | 2,262 |
| Scheduled bus routes | 221 |
| Landmarks with history, facts and sources | 13 |

## Features

### The city
- Every building stands on the terrain at its best known height, with windows, floors and roofs drawn by a custom shader.
- Click a building to see its height and where that figure came from.
- Terrain from the 30 m Copernicus elevation model.
- Roads painted with lanes, kerbs, zebra crossings and flyovers.
- Sea, beaches with animated surf, forests and ground cover.
- 3D models of places including Simhachalam temple, Kailasagiri, the cricket stadium, the INS Kursura submarine museum, the TU-142 aircraft museum, the port, the refinery and steel plant's tanks, chimneys and conveyors, a stylised blast furnace and gas holders placed from satellite-derived heights, the Thotlakonda Buddhist ruins (layout invented) and Visakhapatnam Junction railway station (platforms and rails from OpenStreetMap, canopies invented).

### Exploring
- Fly to any landmark and read its story, with sources.
- Search that answers as you type, including initials of college names.
- Walking, cycling and driving routes with distance, time and climb.
- Morning, Sunset and Night lighting from real sun positions.
- A tilt-shift lens for the miniature look.
- Layouts for desktop and phone, and shareable deep links.

### Phase 1: cinematic, street level and the Control Room
- A cinematic tour that flies to each landmark along an arc and circles it; clicking the map stops it.
- Street level: walk the city at eye height with W A S D (an on-screen stick on touch screens), starting on the nearest mapped road. Walls stop you and you slide along them; trees don't.
- Discover: places around where the camera looks, filtered by kind, or Surprise me, from the bundled OpenStreetMap place index.
- Night lighting: main and secondary roads glow with street lighting, lit shopfronts, and headlight and tail-light beams on every bus.
- Control Room: the real city near the camera turns into a glowing hologram further away, coloured by population density, with live bus figures, people per km² at the view centre and people within 1 km.

### City buses
- Every bus due on the road at the current time in India, moving along real roads in the left-hand lane.
- Route panel with the published timetable, stops, departures and a follow camera.
- Stop panel with the next buses and every route calling there.
- Trip planner: direct journeys, or journeys with one change.
- Time playback at 1×, 10× and 60×.
- Shareable route and stop links, and "stops near me".

### Live buses
- Real GPS positions of APSRTC buses (about 250 inside the map at a time), refreshed every 20 seconds, drawn as green-ringed 3D buses.
- Each bus carries its route number (for example 6A, 28K, 12D) where a public number is known for 62 routes, otherwise APSRTC's route code, with the route name, next stop and age of the last report on its card.
- A Live tab lists and searches them; a bus's card can draw its route.
- Between reports a moving bus is carried along its route at its reported speed. That movement is an estimate, and the card says so.
- The feed is unofficial (collected by reclaim.city from the APSRTC Live Track app, ODbL), covers the whole state, and reports are typically 1 to 7 minutes old. Where a live bus matches a timetable bus, only the live one is drawn.

## How it works

**Offline data pipeline (Python).** Scripts fetch, merge and compress the source data into static files. The app does not call the data providers' servers for this data while running.

- Merges building footprints from OpenStreetMap, Microsoft and Google Open Buildings, removing overlaps.
- Assigns heights from OpenStreetMap tags, then Google's 2.5D height data, then a default.
- Produces Draco-compressed 3D Tiles with two levels of detail.
- Snaps bus paths to the road network, respecting one-way streets.
- Builds the live-bus route table (498 routes, paths and stops) from the same timetable feed.

**Front end.** A Cesium engine is driven by a Zustand store. Routing, search and elevation sit behind provider interfaces, so a service can be swapped without touching the UI. CesiumJS loads as a separate chunk, keeping the main bundle at about 95 kB gzipped.

**Security and cost control.** The routing API key stays on the server behind a proxy that allows only the two calls the app makes, only for the Vizag area, with daily caps. Routes and searches are cached in the browser.

## Engineering problems solved

| Problem | What I did | Result |
|---|---|---|
| Building tiles too heavy to download | Draco geometry compression | 107 MB to 19.7 MB (window detail added later brought it to about 25 MB) |
| Slow start-up and freezes on zoom-out | Limited map lookups to the data's extent | Production cold start 54 s to 17 s |
| Low frame rate from 26,000 road lines | Painted roads into the map tiles | Overview 16 to 54 fps |
| Roofs buried in hillsides | New ground estimate and levelled terrain under buildings | Badly buried roofs from 13,360 to 265 |
| Bus paths cutting across blocks | Snapped paths to OpenStreetMap roads | Path length off-road from 14.4% to 1.3% |
| Large areas with no buildings mapped | Added filtered Google Open Buildings footprints | 73,966 buildings added |
| Live buses jumping or standing still between GPS reports | Matched each trip to its route path and carried it along at its reported speed (flagged as an estimate); buses off their path stay flat dots | Most live buses move smoothly instead of freezing |

Frame rates and load times were measured on a development machine, not across a range of devices.

## Accuracy and limitations

- Most building heights are estimates from satellite data, good to about a storey.
- Roofs are flat. Landmark models are stylised, and many of their dimensions are invented.
- Most trees show that an area is wooded, not where each tree stands.
- Buses without a live GPS report are placed from timetables. The live feed is unofficial, delayed by minutes, and not permitted or endorsed by APSRTC that we know of; public route numbers come from findmybus.live's published route table and the OpenStreetMap wiki, and some routes have none.
- Population density is Meta's High Resolution Population Density estimate (about 30 m cells, 1,933,287 people in the 3D area), modelled from satellite-detected buildings and census totals and smoothed to about 100 m. It describes streets and wards, not individual buildings.
- Night street lamps and lit shopfronts are decoration: lamp positions are an assumed spacing, and which buildings have a lit shop is random.
- The data is a snapshot from the time it was downloaded.

## Data credits

OpenStreetMap contributors (ODbL) · Microsoft Global ML Building Footprints · Google Open Buildings · Copernicus DEM · ESA WorldCover 2021 · APSRTC timetable and live feed by reclaim.city (ODbL) · route numbers from findmybus.live (ODbL) and the OpenStreetMap wiki · openrouteservice by HeiGIT · Meta High Resolution Population Density Maps (CC BY 4.0) · Cesium ion (optional imagery) · Wikimedia Commons photos

---

## Short versions

**Portfolio card**
> **Vizag 3D**: an interactive 3D map of Visakhapatnam with 242,709 buildings, real terrain and roads, route planning and scheduled and live city buses. *React, TypeScript, CesiumJS, three.js, Python.*

**Résumé bullets**
- Built an interactive 3D map of Visakhapatnam (242,709 buildings) with React, TypeScript and CesiumJS, backed by a Python geospatial data pipeline.
- Cut building tile size from 107 MB to 19.7 MB with Draco compression, and production cold start from 54 s to 17 s.
- Developed a city bus layer covering 221 scheduled routes, with road-snapped paths, a stop-level timetable and a one-change journey planner.
- Added live bus tracking from an unofficial GPS feed through a serverless proxy: about 250 buses, public route numbers, estimated movement between reports, clearly labelled as unofficial.
