"""Compact the OpenStreetMap road network of Vizag for the 3D map.

Input:  Overpass JSON of highway ways (`out tags geom`), see fetch_osm.py
Output: public/data/roads/vizag-roads.json
  {
    "attribution": "...", "osmTimestamp": "...",
    "classes": ["major", "secondary", "local", "service", "path"],
    "roads": [[classIndex, name, [lon0*1e5, lat0*1e5, dlon, dlat, ...], flags], ...]
  }
flags (the app paints carriageway widths and road markings from them):
  bits 0-3  OSM `lanes` (0 = not mapped, capped at 15)
  bit 4     one-way (one carriageway of a divided road, or a one-way street)
  bit 5     bridge (flyovers, bridges)
  bit 6     marked pedestrian crossing (a footway tagged `footway=crossing` that is not `crossing=unmarked`)
Coordinates are integers in 1e-5 degrees (~1 m), delta-encoded after the first
point, and simplified with a 1.5 m tolerance.

Usage: python build_roads.py <roads.json> <out.json>
"""
import json
import sys

from shapely.geometry import LineString

CLASS_OF = {
    'motorway': 0, 'trunk': 0, 'primary': 0, 'motorway_link': 0, 'trunk_link': 0, 'primary_link': 0,
    'secondary': 1, 'secondary_link': 1, 'tertiary': 1, 'tertiary_link': 1,
    'unclassified': 2, 'residential': 2, 'living_street': 2, 'pedestrian': 2,
    'service': 3, 'track': 3,
    'footway': 4, 'path': 4, 'cycleway': 4, 'steps': 4,
}
CLASSES = ['major', 'secondary', 'local', 'service', 'path']


def flags_of(tags):
    try:
        lanes = min(15, max(0, int(str(tags.get('lanes', '0')).split(';')[0])))
    except ValueError:
        lanes = 0
    f = lanes
    if tags.get('oneway') in ('yes', '-1', '1') or tags.get('junction') == 'roundabout':
        f |= 16
    if tags.get('bridge') not in (None, 'no'):
        f |= 32
    if tags.get('footway') == 'crossing' and tags.get('crossing') not in ('unmarked', 'no'):
        f |= 64
    return f


def main(src, out):
    data = json.load(open(src, encoding='utf-8'))
    roads, counts, km = [], [0] * 5, [0.0] * 5
    for el in data['elements']:
        tags = el.get('tags', {})
        c = CLASS_OF.get(tags.get('highway'))
        if c is None or tags.get('area') == 'yes' or len(el.get('geometry', [])) < 2:
            continue
        line = LineString([(p['lon'], p['lat']) for p in el['geometry']]).simplify(0.0000135)
        pts = [(round(x * 1e5), round(y * 1e5)) for x, y in line.coords]
        flat = [pts[0][0], pts[0][1]]
        for (x0, y0), (x1, y1) in zip(pts, pts[1:]):
            if (x1, y1) != (x0, y0):
                flat += [x1 - x0, y1 - y0]
        if len(flat) < 4:
            continue
        roads.append([c, tags.get('name:en') or tags.get('name') or '', flat, flags_of(tags)])
        counts[c] += 1
        km[c] += line.length * 111.0
    roads.sort(key=lambda r: r[0])
    doc = {
        'attribution': '© OpenStreetMap contributors (ODbL)',
        'osmTimestamp': data.get('timestamp_osm_base'),
        'classes': CLASSES,
        'roads': roads,
    }
    with open(out, 'w', encoding='utf-8') as f:
        json.dump(doc, f, separators=(',', ':'), ensure_ascii=False)
    print('ways', len(roads), dict(zip(CLASSES, counts)), 'approx km', dict(zip(CLASSES, [round(k) for k in km])))


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
