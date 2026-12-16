"""The ACA-VDCA cricket stadium at Madhurawada, for the 3D model (src/geo/stadiumModel.ts).

Input:  buildings.json from `fetch_osm.py buildings` (the three `building=stadium` stands), the merged
        buildings (.npz), roads.json, the terrain directory, and replaced-buildings.npy
Output: public/data/landmarks/vizag-stadium.json, and the three stands (and footprints whose middle
        lies under a stand) flagged in replaced-buildings.npy (rerun build_tiles.py and build_pads.py afterwards)

From OpenStreetMap: the three stand outlines and the gaps between them. Everything about heights, tiers,
seats, roof and floodlights is drawn by the app and is not in this file, except the floodlight positions:
OSM maps none, so four masts are put near the diagonals, about 7 m outside the stands, clear of
buildings and roads (invented; photos show masts around the ground but not where exactly).

The ground is one level for the whole site: the median of the DEM in a ring 15-40 m outside the stands.
The DEM is a 30 m surface model that reads the stands themselves as raised ground, so it can't be used
inside them.

Usage: python build_stadium.py <buildings.json> <buildings.npz> <roads.json> <terrain_dir> <replaced.npy> <out.json>
"""
import json
import math
import sys

import numpy as np
from shapely.geometry import LineString, Point, Polygon

from build_buildings import MXD, MYD, Terrain

CENTRE = (83.35222, 17.79744)  # OSM relation 6719981, the stadium
STANDS = (1289075333, 1289075334, 1289075335)
STEP = 3.0  # degrees between cross-sections of a stand


def crossings(ring, angle):
    """Distances from the centre at which a ray at `angle` (radians from east) crosses the ring."""
    dx, dy = math.cos(angle), math.sin(angle)
    out = []
    for (x1, y1), (x2, y2) in zip(ring, ring[1:] + ring[:1]):
        ex, ey = x2 - x1, y2 - y1
        den = dx * ey - dy * ex
        if abs(den) < 1e-9:
            continue
        r = (x1 * ey - y1 * ex) / den
        t = (x1 * dy - y1 * dx) / den
        if r > 0 and 0 <= t < 1:
            out.append(r)
    return out


def sections(ring):
    """[angle, inner radius, outer radius] across the stand, following its outline."""
    angles = [math.atan2(y, x) for x, y in ring]
    mid = math.atan2(sum(y for _, y in ring), sum(x for x, _ in ring))
    rel = [(a - mid + math.pi) % (2 * math.pi) - math.pi for a in angles]
    lo, hi = math.degrees(min(rel)) + 0.3, math.degrees(max(rel)) - 0.3
    n = max(1, math.ceil((hi - lo) / STEP))
    out = []
    for i in range(n + 1):
        a = mid + math.radians(lo + (hi - lo) * i / n)
        rs = crossings(ring, a)
        if len(rs) >= 2 and max(rs) - min(rs) > 8:
            out.append([round(math.degrees(a), 2), round(min(rs), 1), round(max(rs), 1)])
    return out


def footprints_near(b, lon0, lat0, within):
    """(index, polygon in metres from the centre) for footprints starting within `within` metres."""
    rs = np.concatenate([[0], np.cumsum(b['ring_counts'])])
    ps = np.concatenate([[0], np.cumsum(b['ring_lengths'])])
    co = b['coords']
    first = co[ps[rs[:-1]]]
    near = np.where(np.hypot((first[:, 0] - lon0) * MXD, (first[:, 1] - lat0) * MYD) < within)[0]
    xy = lambda i: (co[ps[rs[i]]:ps[rs[i] + 1]] - (lon0, lat0)) * (MXD, MYD)  # noqa: E731
    return [(int(i), Polygon(xy(i)).buffer(0)) for i in near]


def road_lines(path, lon0, lat0):
    out = []
    for e in json.load(open(path, encoding='utf-8'))['elements']:
        pts = [((p['lon'] - lon0) * MXD, (p['lat'] - lat0) * MYD) for p in e.get('geometry') or []]
        if len(pts) > 1:
            out.append(LineString(pts))
    return out


def place_mast(diagonal, stands, outer, buildings, roads):
    """The clear spot (3 m from buildings, 5 m from road centre lines) nearest the diagonal, 7 m outside the stands."""
    spots = []
    for turn in range(-30, 31, 2):
        a = diagonal + turn
        near = [o for s in stands for d, _, o in s['sections'] if abs((d - a + 180) % 360 - 180) < 8]
        for out in range(5, 19):
            r = (max(near) if near else outer) + out
            x, y = r * math.cos(math.radians(a)), r * math.sin(math.radians(a))
            spots.append((abs(turn) + abs(out - 7), x, y))
    for _, x, y in sorted(spots):
        p = Point(x, y)
        if all(q.distance(p) >= 3 for q in buildings) and all(r.distance(p) >= 5 for r in roads):
            return [round(x, 1), round(y, 1)]
    raise SystemExit(f'no clear spot for the mast on {diagonal} degrees')


def main(buildings_json, buildings_npz, roads_json, terrain_dir, replaced_path, out_path):
    doc = json.load(open(buildings_json, encoding='utf-8'))
    ways = {e['id']: e for e in doc['elements'] if e['id'] in STANDS and e.get('geometry')}
    lon0, lat0 = CENTRE
    stands = []
    for wid in STANDS:
        ring = [((p['lon'] - lon0) * MXD, (p['lat'] - lat0) * MYD) for p in ways[wid]['geometry'][:-1]]
        stands.append({'osm': f'w{wid}', 'sections': sections(ring)})

    outer = max(r for s in stands for _, _, r in s['sections'])
    angle = np.radians(np.arange(0, 360, 4))
    radius = np.linspace(outer + 15, outer + 40, 6)
    x, y = np.outer(radius, np.cos(angle)), np.outer(radius, np.sin(angle))
    ground = float(np.median(Terrain(terrain_dir).sample(lon0 + x / MXD, lat0 + y / MYD)))

    b = np.load(buildings_npz)
    ids = b['ids']
    near = footprints_near(b, lon0, lat0, 200)
    # Hidden: the three stands, and other footprints whose middle lies under a stand (machine-detected extras).
    hidden = np.isin(ids, [f'w{w}' for w in STANDS])
    assert hidden.sum() == len(STANDS)
    for i, p in near:
        c = p.representative_point()
        a = math.degrees(math.atan2(c.y, c.x))
        for s in stands:
            if any(abs((a - d + 180) % 360 - 180) <= STEP and r0 <= math.hypot(c.x, c.y) <= r1 for d, r0, r1 in s['sections']):
                hidden[i] = True

    roads = road_lines(roads_json, lon0, lat0)
    others = [p for i, p in near if not hidden[i]]
    masts = [place_mast(a, stands, outer, others, roads) for a in (45, 135, 225, 315)]

    replaced = np.load(replaced_path)
    assert len(replaced) == len(ids)
    np.save(replaced_path, replaced | hidden)

    result = {
        'attribution': '© OpenStreetMap contributors (ODbL)',
        'osmTimestamp': doc.get('timestamp_osm_base') or doc.get('osm3s', {}).get('timestamp_osm_base'),
        'osm': 'r6719981', 'name': 'ACA-VDCA Cricket Stadium', 'lon': lon0, 'lat': lat0,
        'ground': round(ground, 1), 'stands': stands, 'masts': masts,
        'hidden': np.where(hidden)[0].tolist(),
    }
    with open(out_path, 'w', encoding='utf-8') as f:
        json.dump(result, f, separators=(',', ':'), ensure_ascii=False)
    for s in stands:
        sec = s['sections']
        print(s['osm'], len(sec), 'sections', sec[0][0], '->', sec[-1][0], 'inner', min(q[1] for q in sec), 'outer', max(q[2] for q in sec))
    print('ground', result['ground'], 'masts', masts, 'hidden', int(hidden.sum()), 'replaced now', int((replaced | hidden).sum()))


if __name__ == '__main__':
    main(*sys.argv[1:7])
