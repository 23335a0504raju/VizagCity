"""Writes the building pads: footprints the app levels the terrain under.

  python -I scripts/data/build_pads.py $W/buildings.npz public/data/buildings-pads.json [min_range_m] [stadium.json] [station.json]

With vizag-stadium.json (build_stadium.py), the three stands get no pads of their own and the whole stadium
gets one, at its ground height, out to 4 m beyond the stands.

The terrain (Copernicus GLO-30, a 30 m surface model) is bumpy and sloping under many buildings, so a flat roof
sits half buried on one side and stands on tall walls on the other. Real buildings stand on a level platform.
For each building whose terrain range inside the footprint (highest minus lowest) is at least `min_range_m`
(default 1.0), this keeps its outline and its ground height (the same `ground` build_tiles.py draws the
building at), and the app (src/geo/sources/pads.ts, called from terrain.ts) flattens the terrain to that
height under the footprint and blends it back into the natural terrain over a few metres. Outlines are
simplified to 0.7 m and quantised to 1e-5 degrees (about 1 m), heights to 0.1 m.

File: [[height_dm, x0, y0, dx, dy, dx, dy, ...], ...] with absolute lon/lat at 1e-5 degrees for the first
point, deltas after it, ring open.
"""
import json
import math
import sys

import numpy as np
from shapely.geometry import Polygon

Q = 1e5
MXD = 111_320 * math.cos(math.radians(17.73))
MYD = 110_650


def main(buildings_path, out_path, min_range=1.0, stadium_path=None, station_path=None):
    min_range = float(min_range)
    b = np.load(buildings_path)
    rc, rl, co = b['ring_counts'], b['ring_lengths'], b['coords']
    rs = np.concatenate([[0], np.cumsum(rc)])
    ps = np.concatenate([[0], np.cumsum(rl)])
    ground, lo, hi = b['ground'], b['ground_lo'], b['ground_hi']
    pads, pts_total, skip = [], 0, set()
    if stadium_path:
        st = json.load(open(stadium_path, encoding='utf-8'))
        skip = set(st['hidden'])
        radius = max(o for s in st['stands'] for _, _, o in s['sections']) + 4
        ring = [(round((st['lon'] + radius * math.cos(a) / MXD) * Q), round((st['lat'] + radius * math.sin(a) / MYD) * Q))
                for a in np.linspace(0, 2 * math.pi, 48, endpoint=False)]
        out = [int(round(st['ground'] * 10)), *ring[0]]
        for (x0, y0), (x1, y1) in zip(ring, ring[1:]):
            out += [x1 - x0, y1 - y0]
        pads.append(out)
        pts_total += len(ring)
    if station_path:
        # The railway station (build_station.py): one level for the whole site, its footprints get no pads of their own.
        sn = json.load(open(station_path, encoding='utf-8'))
        skip |= set(sn['hidden'])
        ring = [(round(x * Q), round(y * Q)) for x, y in sn['pad']]
        out = [int(round(sn['ground'] * 10)), *ring[0]]
        for (x0, y0), (x1, y1) in zip(ring, ring[1:]):
            out += [x1 - x0, y1 - y0]
        pads.append(out)
        pts_total += len(ring)
    for i in np.where(hi - lo >= min_range)[0]:
        if int(i) in skip:
            continue
        P = Polygon(co[ps[rs[i]]:ps[rs[i] + 1]])  # exterior only; courtyards are not levelled separately
        if not P.is_valid:
            P = P.buffer(0)
        P = P.simplify(0.7 / 110_650, preserve_topology=True)
        if P.is_empty or P.geom_type != 'Polygon':
            continue
        ring = [(round(x * Q), round(y * Q)) for x, y in list(P.exterior.coords)[:-1]]
        if len(ring) < 3:
            continue
        out = [int(round(float(ground[i]) * 10)), ring[0][0], ring[0][1]]
        for (x0, y0), (x1, y1) in zip(ring, ring[1:]):
            out += [x1 - x0, y1 - y0]
        pads.append(out)
        pts_total += len(ring)
    with open(out_path, 'w', encoding='utf-8') as f:
        json.dump({'pads': pads}, f, separators=(',', ':'))
    print('pads', len(pads), 'of', len(ground), 'points', pts_total, 'min range', min_range)


if __name__ == '__main__':
    main(*sys.argv[1:6])
