"""Give every building a broad use, for the colour-by-use style of the model view.

Usage: python -I classify_buildings.py <buildings.npz> <osm buildings.json> <osm landuse.json> <out uses.npy>

First match wins:
1. a specific OSM tag on the building itself (building=*, amenity=*, shop=*, office=*, tourism=*);
2. the OSM land use the building's centre falls in (residential, commercial, industrial, institutional);
3. 'generic'.
Most Vizag buildings are tagged only building=yes, and Microsoft footprints have no tags, so step 2
assigns most of them. The output is an array of class indices aligned with buildings.npz (see USES).
"""
import json
import sys

import numpy as np
from shapely import STRtree, make_valid, points
from shapely.geometry import LineString, Polygon
from shapely.ops import linemerge, polygonize, unary_union

USES = ['generic', 'residential', 'commercial', 'industrial', 'civic', 'religious']

BUILDING = {
    'residential': ('house', 'apartments', 'residential', 'detached', 'semidetached_house', 'terrace', 'bungalow', 'dormitory', 'hut', 'villa'),
    'commercial': ('commercial', 'retail', 'office', 'hotel', 'supermarket', 'kiosk', 'mall', 'shop'),
    'industrial': ('industrial', 'warehouse', 'factory', 'manufacture', 'storage_tank', 'hangar', 'shed', 'service', 'transformer_tower', 'silo'),
    'civic': ('school', 'hospital', 'university', 'college', 'public', 'government', 'civic', 'train_station', 'transportation', 'stadium', 'fire_station', 'police', 'museum', 'kindergarten'),
    'religious': ('temple', 'church', 'mosque', 'religious', 'chapel', 'cathedral', 'shrine', 'monastery'),
}
AMENITY = {
    'civic': ('school', 'college', 'university', 'hospital', 'clinic', 'townhall', 'police', 'fire_station', 'library', 'courthouse', 'post_office', 'bus_station', 'community_centre', 'kindergarten'),
    'religious': ('place_of_worship', 'monastery'),
    'commercial': ('bank', 'restaurant', 'cafe', 'fast_food', 'marketplace', 'cinema', 'fuel', 'pharmacy', 'hotel'),
}
LANDUSE = {
    'residential': ('residential',),
    'commercial': ('commercial', 'retail'),
    'industrial': ('industrial', 'port', 'railway', 'depot', 'quarry', 'construction', 'brownfield'),
    'civic': ('education', 'institutional', 'military'),
    'religious': ('religious', 'cemetery'),
}


def lookup(table, value):
    for use, values in table.items():
        if value in values:
            return use
    return None


def from_tags(t):
    use = lookup(BUILDING, t.get('building'))
    if use:
        return use
    if t.get('shop') or t.get('office') or t.get('tourism') in ('hotel', 'guest_house', 'hostel'):
        return 'commercial'
    return lookup(AMENITY, t.get('amenity'))


def landuse_of(t):
    if t.get('amenity') in ('school', 'college', 'university', 'hospital'):
        return 'civic'
    if t.get('amenity') == 'grave_yard':
        return 'religious'
    return lookup(LANDUSE, t.get('landuse'))


def area_polygon(el):
    coords = lambda g: [(p['lon'], p['lat']) for p in g]
    if el['type'] == 'way':
        pts = coords(el.get('geometry', []))
        return make_valid(Polygon(pts)) if len(pts) >= 4 and pts[0] == pts[-1] else None
    outer = [LineString(coords(m['geometry'])) for m in el.get('members', []) if m.get('role') != 'inner' and len(m.get('geometry', [])) >= 2]
    return make_valid(unary_union(list(polygonize(linemerge(outer))))) if outer else None


def main(npz_path, osm_path, landuse_path, out_path):
    d = np.load(npz_path)
    ring_start = np.concatenate([[0], np.cumsum(d['ring_counts'])])
    pt_start = np.concatenate([[0], np.cumsum(d['ring_lengths'])])
    coords, ids = d['coords'], d['ids']
    n = len(ids)
    centres = np.array([coords[pt_start[ring_start[i]]:pt_start[ring_start[i] + 1]][:-1].mean(axis=0) for i in range(n)])

    tags = {}
    for el in json.load(open(osm_path, encoding='utf-8'))['elements']:
        tags[f"{el['type'][0]}{el['id']}"] = el.get('tags', {})

    areas, area_use = [], []
    for el in json.load(open(landuse_path, encoding='utf-8'))['elements']:
        use = landuse_of(el.get('tags', {}))
        if not use:
            continue
        try:
            g = area_polygon(el)
        except Exception:
            continue
        if g is not None and not g.is_empty:
            areas.append(g)
            area_use.append(use)
    tree = STRtree(areas)
    pts = points(centres)
    hit_pt, hit_area = tree.query(pts, predicate='within')
    # Where land uses overlap, the smallest area wins (it is the more specific one).
    by_building = {}
    for p, a in zip(hit_pt, hit_area):
        if p not in by_building or areas[a].area < areas[by_building[p]].area:
            by_building[p] = a

    uses = np.zeros(n, dtype=np.uint8)
    counts = {u: 0 for u in USES}
    source = {'tag': 0, 'landuse': 0, 'none': 0}
    for i in range(n):
        use = from_tags(tags.get(str(ids[i]), {})) if ids[i] else None
        if use:
            source['tag'] += 1
        elif i in by_building:
            use = area_use[by_building[i]]
            source['landuse'] += 1
        else:
            use = 'generic'
            source['none'] += 1
        uses[i] = USES.index(use)
        counts[use] += 1
    np.save(out_path, uses)
    print('buildings', n, counts, source)


if __name__ == '__main__':
    main(*sys.argv[1:5])
