"""Build the compact land-use and sea file the app paints into its drawn base map.

Usage: python -I build_landuse.py <landuse.json> <coast.json> <out.json>

Inputs are the Overpass extracts from fetch_osm.py (`landuse` and `coast`).
- Sea: the bounding box of the coastline extract is split along the OSM
  coastline; OSM draws coastline ways with land on the left, so each piece is
  classified by testing points just to the right (sea) and left (land) of the
  coastline.
- Land use: closed ways and multipolygon relations, mapped to a small set of
  drawing classes (see CLASSES), clipped to the study area.

Output: {"classes": [...], "polys": [[class, ring, ring, ...], ...]}, where
each ring is [lon0, lat0, dlon, dlat, ...] in 1e-5 degree integers (first
point absolute, then deltas), outer ring first. Polygons are in drawing order.
Licence of the output: (c) OpenStreetMap contributors, ODbL 1.0.
"""
import json
import sys

from shapely import make_valid
from shapely.geometry import LineString, MultiPolygon, Point, Polygon, box
from shapely.ops import linemerge, polygonize, split, unary_union

STUDY = box(83.15, 17.60, 83.45, 17.86)
COAST_BOX = box(82.95, 17.40, 83.65, 18.00)
Q = 1e5
SIMPLIFY = 0.000008  # ~0.9 m

# Drawing order: earlier classes are painted first (underneath).
CLASSES = [
    'sea', 'residential', 'commercial', 'industrial', 'institutional', 'farmland', 'aerodrome', 'forest', 'scrub',
    'grass', 'park', 'cemetery', 'pitch', 'beach', 'bunker', 'wetland', 'water', 'parking', 'pier', 'groyne',
]


def classify(t):
    lu, nat, lei, am = t.get('landuse'), t.get('natural'), t.get('leisure'), t.get('amenity')
    if t.get('waterway') == 'riverbank' or nat == 'water' or lu in ('reservoir', 'basin', 'salt_pond', 'aquaculture'):
        return 'water'
    if nat in ('wetland', 'mud'):
        return 'wetland'
    if t.get('golf') == 'bunker':
        return 'bunker'  # sand traps on the golf course: sand, but not a beach
    if nat in ('beach', 'sand'):
        return 'beach'
    if t.get('man_made') in ('pier', 'breakwater', 'groyne'):
        return 'pier'
    if am == 'parking' or lu == 'garages':
        return 'parking'
    if lei in ('pitch', 'stadium', 'track', 'golf_course'):
        return 'pitch'
    if am == 'grave_yard' or lu == 'cemetery':
        return 'cemetery'
    if lei in ('park', 'garden', 'recreation_ground', 'playground') or lu in ('recreation_ground', 'village_green'):
        return 'park'
    if lu == 'forest' or nat == 'wood':
        return 'forest'
    if nat in ('scrub', 'heath', 'bare_rock', 'scree'):
        return 'scrub'
    if nat == 'grassland' or lu in ('grass', 'meadow', 'greenfield'):
        return 'grass'
    if lu in ('farmland', 'orchard', 'plantation', 'farmyard', 'vineyard', 'allotments', 'animal_keeping'):
        return 'farmland'
    if t.get('aeroway') in ('aerodrome', 'apron'):
        return 'aerodrome'
    if am in ('school', 'college', 'university', 'hospital') or lu in ('education', 'military', 'religious', 'institutional'):
        return 'institutional'
    if lu in ('industrial', 'port', 'railway', 'quarry', 'landfill', 'construction', 'brownfield', 'depot'):
        return 'industrial'
    if lu in ('commercial', 'retail'):
        return 'commercial'
    if lu == 'residential':
        return 'residential'
    return None  # leisure=nature_reserve and others: drawn as outlines elsewhere, or not at all


def coords(geom):
    return [(p['lon'], p['lat']) for p in geom]


def element_polygon(el):
    if el['type'] == 'way':
        pts = coords(el.get('geometry', []))
        if len(pts) < 4 or pts[0] != pts[-1]:
            return None
        return make_valid(Polygon(pts))
    outer = [LineString(coords(m['geometry'])) for m in el.get('members', []) if m.get('role') != 'inner' and m.get('geometry')]
    inner = [LineString(coords(m['geometry'])) for m in el.get('members', []) if m.get('role') == 'inner' and m.get('geometry')]
    outer = [l for l in outer if len(l.coords) >= 2]
    if not outer:
        return None
    shell = unary_union(list(polygonize(linemerge(outer))))
    if inner:
        shell = shell.difference(unary_union(list(polygonize(linemerge([l for l in inner if len(l.coords) >= 2])))))
    return make_valid(shell)


def polygons_of(geom):
    if geom is None or geom.is_empty:
        return []
    if isinstance(geom, Polygon):
        return [geom]
    if isinstance(geom, MultiPolygon):
        return list(geom.geoms)
    return [g for part in getattr(geom, 'geoms', []) for g in polygons_of(part)]


def encode_ring(ring):
    pts = [(round(x * Q), round(y * Q)) for x, y in ring.coords]
    out = [pts[0][0], pts[0][1]]
    for (x0, y0), (x1, y1) in zip(pts, pts[1:]):
        if (x1, y1) != (x0, y0):
            out += [x1 - x0, y1 - y0]
    return out if len(out) >= 8 else None


def sea_polygons(coast_path):
    els = json.load(open(coast_path, encoding='utf-8'))['elements']
    ways = [LineString(coords(e['geometry'])) for e in els if e.get('geometry') and len(e['geometry']) >= 2]
    merged = linemerge(ways)
    pieces = list(split(COAST_BOX, merged).geoms)
    votes = [0] * len(pieces)
    eps = 0.00003  # ~3 m
    for w in ways:
        c = list(w.coords)
        for (x0, y0), (x1, y1) in list(zip(c, c[1:]))[::3]:
            dx, dy = x1 - x0, y1 - y0
            n = (dx * dx + dy * dy) ** 0.5
            if n == 0:
                continue
            mx, my = (x0 + x1) / 2, (y0 + y1) / 2
            right = Point(mx + dy / n * eps, my - dx / n * eps)
            left = Point(mx - dy / n * eps, my + dx / n * eps)
            for k, p in enumerate(pieces):
                if p.contains(right):
                    votes[k] += 1
                if p.contains(left):
                    votes[k] -= 1
    sea = [p for p, v in zip(pieces, votes) if v > 0]
    print('coast pieces', len(pieces), 'sea pieces', len(sea), 'votes', sorted(votes))
    return sea


def main(landuse_path, coast_path, out_path, groynes_path=None):
    doc = json.load(open(landuse_path, encoding='utf-8'))
    # Outlines the app models in 3D (build_breakwaters.py): kept as their own class so the map does not paint them flat.
    modelled = {g['id'] for g in json.load(open(groynes_path, encoding='utf-8'))['groynes']} if groynes_path else set()
    by_class = {c: [] for c in CLASSES}
    for p in sea_polygons(coast_path):
        by_class['sea'] += polygons_of(p.intersection(STUDY.buffer(0.02)))
    skipped = 0
    for el in doc['elements']:
        cls = 'groyne' if el['type'] == 'way' and el['id'] in modelled else classify(el.get('tags', {}))
        if not cls:
            continue
        try:
            geom = element_polygon(el)
        except Exception:
            skipped += 1
            continue
        if geom is None:
            continue
        by_class[cls] += polygons_of(geom.intersection(STUDY))
    polys, counts = [], {}
    for cls in CLASSES:
        idx = CLASSES.index(cls)
        # Largest first within a class, so small features stay visible on top.
        for p in sorted(by_class[cls], key=lambda g: -g.area):
            p = p.simplify(SIMPLIFY, preserve_topology=True)
            if p.is_empty or not isinstance(p, Polygon):
                continue
            rings = [encode_ring(p.exterior)] + [encode_ring(r) for r in p.interiors]
            if rings[0] is None:
                continue
            polys.append([idx] + [r for r in rings if r])
            counts[cls] = counts.get(cls, 0) + 1
    out = {
        'attribution': '© OpenStreetMap contributors (ODbL)',
        'osmTimestamp': doc.get('timestamp_osm_base'),
        'classes': CLASSES,
        'polys': polys,
    }
    with open(out_path, 'w', encoding='utf-8') as f:
        json.dump(out, f, separators=(',', ':'))
    print('polygons', len(polys), counts, 'skipped', skipped)


if __name__ == '__main__':
    main(*sys.argv[1:5])
