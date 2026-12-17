"""Visakhapatnam Junction railway station, for the 3D model (src/geo/stationModel.ts).

Input:  station.json from `fetch_osm.py station` (platforms, tracks), the merged buildings (.npz), the terrain
        directory, and replaced-buildings.npy
Output: public/data/landmarks/vizag-station.json, and the footprints standing inside the station site flagged in
        replaced-buildings.npy (then rerun build_tiles.py and build_pads.py with this file as its fifth argument)

From OpenStreetMap: the outlines of the five platform areas (platform 1, 2&3, 4&5, 6&7, 8) and the track
centre lines between them (gauge 1,676 mm, from the OSM tag). Everything else is drawn by the app and is
invented: platform height, the canopies (OSM does not map them; the long thin building OSM calls
`building=transportation` was the platform 1 shelter), the posts, rail and ballast widths.

The site is one level: the median of the DEM in a ring 20-60 m outside it (the DEM is a surface model and
reads the station's own roofs as raised ground). The terrain is levelled to that under the site (pads).

Usage: python build_station.py <station.json> <buildings.npz> <terrain_dir> <replaced.npy> <out.json>
"""
import json
import math
import sys

import numpy as np
from shapely.geometry import LineString, MultiLineString, Point, Polygon
from shapely.ops import unary_union

from build_buildings import MXD, MYD, Terrain

CANOPY_INSET = 18.0  # m kept uncovered at each end of a platform (invented)
POST_EVERY = 12.0
SITE_PAD = 14.0  # m beyond the platforms that the terrain is levelled


def local(g, lon0, lat0):
    return [((p['lon'] - lon0) * MXD, (p['lat'] - lat0) * MYD) for p in g]


def axis_of(poly):
    """Unit vector along the long side of the polygon's minimum rotated rectangle."""
    pts = list(poly.minimum_rotated_rectangle.exterior.coords)[:4]
    a = (pts[1][0] - pts[0][0], pts[1][1] - pts[0][1])
    b = (pts[2][0] - pts[1][0], pts[2][1] - pts[1][1])
    v = a if math.hypot(*a) >= math.hypot(*b) else b
    n = math.hypot(*v)
    return v[0] / n, v[1] / n


def canopy(poly):
    """The part of a platform under a roof (the middle, between the inset ends), and posts down its middle."""
    ux, uy = axis_of(poly)
    t = [x * ux + y * uy for x, y in poly.exterior.coords]
    lo, hi = min(t) + CANOPY_INSET, max(t) - CANOPY_INSET
    big = 2000
    cx, cy = poly.centroid.x, poly.centroid.y
    ct = cx * ux + cy * uy
    strip = Polygon([(cx + (lo - ct) * ux - big * -uy, cy + (lo - ct) * uy - big * ux), (cx + (hi - ct) * ux - big * -uy, cy + (hi - ct) * uy - big * ux),
                     (cx + (hi - ct) * ux + big * -uy, cy + (hi - ct) * uy + big * ux), (cx + (lo - ct) * ux + big * -uy, cy + (lo - ct) * uy + big * ux)])
    roof = poly.buffer(-0.6).intersection(strip)
    if roof.geom_type == 'MultiPolygon':
        roof = max(roof.geoms, key=lambda g: g.area)
    posts = []
    if not roof.is_empty and roof.geom_type == 'Polygon':
        n = int((hi - lo) // POST_EVERY)
        mid = poly.centroid
        for k in range(n + 1):
            s = lo + (hi - lo) * k / max(1, n)
            p = Point(mid.x + (s - ct) * ux, mid.y + (s - ct) * uy)
            # The point on the axis may fall off a bent platform; keep it inside the roof.
            if roof.contains(p):
                posts.append([round(p.x, 1), round(p.y, 1)])
    return roof, posts


def main(station_path, buildings_npz, terrain_dir, replaced_path, out_path):
    doc = json.load(open(station_path, encoding='utf-8'))
    els = doc['elements']
    plats = [e for e in els if e.get('tags', {}).get('railway') == 'platform' and e.get('geometry')]
    lon0 = float(np.mean([p['lon'] for e in plats for p in e['geometry']]))
    lat0 = float(np.mean([p['lat'] for e in plats for p in e['geometry']]))
    polys = []
    for e in sorted(plats, key=lambda e: e['tags'].get('ref', '')):
        P = Polygon(local(e['geometry'], lon0, lat0)).buffer(0)
        polys.append((e['tags'].get('ref', ''), f"w{e['id']}", P))
    site = unary_union([p for _, _, p in polys]).buffer(SITE_PAD).simplify(1.0)

    platforms = []
    for ref, osm, P in polys:
        roof, posts = canopy(P)
        platforms.append({
            'ref': ref, 'osm': osm,
            'outline': [[round(x, 1), round(y, 1)] for x, y in list(P.simplify(0.4).exterior.coords)[:-1]],
            'roof': [[round(x, 1), round(y, 1)] for x, y in list(roof.simplify(0.4).exterior.coords)[:-1]] if not roof.is_empty else [],
            'posts': posts,
        })

    # Track centre lines inside the site and off the platforms.
    platform_union = unary_union([p for _, _, p in polys])
    tracks = []
    for e in els:
        t = e.get('tags', {})
        if t.get('railway') != 'rail' or not e.get('geometry') or t.get('service') in ('yard', 'spur'):
            continue
        line = LineString(local(e['geometry'], lon0, lat0))
        cut = line.intersection(site).difference(platform_union)
        for part in (cut.geoms if hasattr(cut, 'geoms') else [cut]):
            if part.geom_type == 'LineString' and part.length > 6:
                tracks.append([[round(x, 1), round(y, 1)] for x, y in part.simplify(0.3).coords])
    gauge = next((t['tags'].get('gauge') for t in els if t.get('tags', {}).get('gauge')), None)

    ring_in = site.buffer(60).difference(site.buffer(20))
    xs, ys = ring_in.bounds[0::2], ring_in.bounds[1::2]
    gx, gy = np.meshgrid(np.linspace(xs[0], xs[1], 60), np.linspace(ys[0], ys[1], 60))
    keep = [(x, y) for x, y in zip(gx.ravel(), gy.ravel()) if ring_in.contains(Point(x, y))]
    kx = np.array([k[0] for k in keep])
    ky = np.array([k[1] for k in keep])
    ground = float(np.median(Terrain(terrain_dir).sample(lon0 + kx / MXD, lat0 + ky / MYD)))

    b = np.load(buildings_npz)
    ids = b['ids']
    rs = np.concatenate([[0], np.cumsum(b['ring_counts'])])
    ps = np.concatenate([[0], np.cumsum(b['ring_lengths'])])
    co = b['coords']
    hidden = np.zeros(len(ids), bool)
    first = co[ps[rs[:-1]]]
    near = np.where(np.hypot((first[:, 0] - lon0) * MXD, (first[:, 1] - lat0) * MYD) < 600)[0]
    for i in near:
        ring = (co[ps[rs[i]]:ps[rs[i] + 1]] - (lon0, lat0)) * (MXD, MYD)
        P = Polygon(ring).buffer(0)
        # Hidden: footprints mostly inside the site (platform shelters and the like), not neighbours it only touches.
        if not P.is_empty and P.intersection(site).area > 0.5 * P.area:
            hidden[i] = True
    assert 'w402908262' in set(ids[hidden]), 'the platform 1 shelter should be inside the site'

    replaced = np.load(replaced_path)
    assert len(replaced) == len(ids)
    np.save(replaced_path, replaced | hidden)

    pad = [[round(lon0 + x / MXD, 5), round(lat0 + y / MYD, 5)] for x, y in list(site.exterior.coords)[:-1]]
    result = {
        'attribution': '© OpenStreetMap contributors (ODbL)',
        'osmTimestamp': doc.get('timestamp_osm_base'),
        'osm': 'n600807132', 'name': 'Visakhapatnam Junction railway station', 'lon': lon0, 'lat': lat0,
        'gauge': gauge, 'ground': round(ground, 1), 'platforms': platforms, 'tracks': tracks, 'pad': pad,
        'hidden': np.where(hidden)[0].tolist(),
    }
    with open(out_path, 'w', encoding='utf-8') as f:
        json.dump(result, f, separators=(',', ':'), ensure_ascii=False)
    print('platforms', [(p['ref'], len(p['posts'])) for p in platforms], 'tracks', len(tracks), 'gauge', gauge)
    print('ground', result['ground'], 'site vertices', len(pad), 'hidden', int(hidden.sum()), 'replaced now', int((replaced | hidden).sum()))


if __name__ == '__main__':
    main(*sys.argv[1:6])
