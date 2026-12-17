"""High-rise apartment complexes for the 3D model (src/geo/apartmentModel.ts).

Input:  none (queries Overpass once for the listed OSM ways; run by hand, the app never calls OSM)
Output: public/data/landmarks/vizag-apartments.json

From OpenStreetMap: each tower's footprint outline and its building:levels (21 at Vaisakhi Sky Park, 36 at
Oxygen Towers...), and the complex's name. Invented: the 3.2 m storey, the colours, window bands, podium,
crown, lift core and water tank. The footprints' flat boxes in the tiles are hidden by osmId (see HIDDEN in
src/geo/sources/buildings.ts, kept in step with `hide` in the output).

Usage: python build_apartments.py <out.json>
"""
import json
import math
import sys
import urllib.parse
import urllib.request

COMPLEXES = [
    # id, name, area, ways
    ('oxygen-towers', 'Oxygen Towers', 'Siripuram, Visakhapatnam', [134033945, 1328991949]),
    ('vaisakhi-sky-park', 'Vaisakhi Sky Park', 'Yendada, Visakhapatnam', [1346852827, 1346852828, 1346852829, 1346852830, 1346852831, 1346852832, 1346852833, 1346852834]),
    ('cmr-karlan-square', 'CMR Karlan Square', 'Visakhapatnam', [1424756831]),
    ('lansum', 'Lansum', 'Visakhapatnam', [1270688857]),
    ('novotel-varun-beach', 'Novotel Visakhapatnam Varun Beach', 'Beach Road, Visakhapatnam', [263981404]),
    ('eden-garden', 'Eden Garden (Kailasagiri side)', 'Kailasapuram, near Kailasagiri', [1060190428, 1412117911]),
    ('meghana-royal-towers', 'Meghana Royal Towers', 'Visakhapatnam', [1126525690]),
]
MYD = 110_574.0


def main(out):
    ids = ','.join(str(w) for c in COMPLEXES for w in c[3])
    q = f'[out:json][timeout:60];way(id:{ids});out tags geom;'
    req = urllib.request.Request('https://overpass-api.de/api/interpreter', urllib.parse.urlencode({'data': q}).encode(), {'User-Agent': 'vizag-city-build/1.0'})
    els = {e['id']: e for e in json.load(urllib.request.urlopen(req, timeout=90))['elements']}
    res, hide = [], []
    for cid, name, area, ways in COMPLEXES:
        pts = [(p['lon'], p['lat']) for w in ways for p in els[w]['geometry']]
        lon0 = sum(p[0] for p in pts) / len(pts)
        lat0 = sum(p[1] for p in pts) / len(pts)
        mxd = 111_320.0 * math.cos(math.radians(lat0))
        towers = []
        for w in ways:
            e = els[w]
            ring = [[round((p['lon'] - lon0) * mxd, 1), round((p['lat'] - lat0) * MYD, 1)] for p in e['geometry']][:-1]
            towers.append({'osm': f'w{w}', 'levels': int(e['tags']['building:levels']), 'outline': ring})
            hide.append(f'w{w}')
        res.append({'id': cid, 'name': name, 'area': area, 'lon': round(lon0, 6), 'lat': round(lat0, 6), 'towers': towers})
    json.dump({'complexes': res, 'hide': hide}, open(out, 'w', encoding='utf-8'), separators=(',', ':'))
    print(len(res), 'complexes', len(hide), 'towers')


if __name__ == '__main__':
    main(sys.argv[1])
