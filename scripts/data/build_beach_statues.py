"""Pick the statues mapped on or beside the beaches and write them for the app.

Usage: python -I build_beach_statues.py <statues.json> <vizag-landuse.json> <out.json>

Input: OSM `tourism=artwork` + `artwork_type=statue` nodes (fetch_osm.py statues) and the app's land-use file.
Keeps statues within NEAR metres of a mapped beach polygon. The heading is a guess: each faces the nearest sea
(OSM does not map which way a statue faces). Output: [{osm, name, lon, lat, heading}].
Licence of the output: (c) OpenStreetMap contributors, ODbL 1.0.
"""
import json
import math
import sys

from shapely.geometry import Point, Polygon
from shapely.ops import nearest_points, unary_union

NEAR = 150  # metres from a beach polygon
Q = 1e5
MX = 111_320 * math.cos(math.radians(17.73))
MY = 110_650


def polygons(doc, cls):
    idx = doc['classes'].index(cls)
    out = []
    for entry in doc['polys']:
        if entry[0] != idx:
            continue
        rings = []
        for r in entry[1:]:
            x = y = 0
            pts = []
            for k in range(0, len(r), 2):
                x += r[k]
                y += r[k + 1]
                pts.append((x / Q * MX, y / Q * MY))
            rings.append(pts)
        out.append(Polygon(rings[0], rings[1:]).buffer(0))
    return out


def main(statues_path, landuse_path, out_path):
    doc = json.load(open(landuse_path, encoding='utf-8'))
    beach = unary_union(polygons(doc, 'beach'))
    sea = unary_union(polygons(doc, 'sea'))
    out = []
    for e in json.load(open(statues_path, encoding='utf-8'))['elements']:
        if e['type'] != 'node':
            continue
        p = Point(e['lon'] * MX, e['lat'] * MY)
        if p.distance(beach) > NEAR:
            continue
        s = nearest_points(sea, p)[0]
        heading = round(math.degrees(math.atan2(s.x - p.x, s.y - p.y)) % 360)
        name = e.get('tags', {}).get('name')
        out.append({'osm': f"https://www.openstreetmap.org/node/{e['id']}", 'name': name, 'lon': e['lon'], 'lat': e['lat'], 'heading': heading})
        print(e['id'], name, f'{p.distance(beach):.0f} m from a beach, faces {heading} deg')
    json.dump({'attribution': '© OpenStreetMap contributors (ODbL)', 'statues': out}, open(out_path, 'w', encoding='utf-8'), separators=(',', ':'), ensure_ascii=False)
    print(len(out), 'statues')


if __name__ == '__main__':
    main(*sys.argv[1:4])
