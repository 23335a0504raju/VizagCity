"""Extracts named OSM breakwater / groyne outlines for the app to model in 3D.

  python -I scripts/data/build_breakwaters.py $W/osm/landuse.json public/data/beach/vizag-groynes.json 630150420

The ids are OSM way ids picked by hand (the Rushikonda beach groyne on 2026-12-12). Only the outline is data:
OSM gives no height, material or slope for it, so the app invents those and says so.
"""
import json
import sys


def main(landuse_path, out_path, *ids):
    doc = json.load(open(landuse_path, encoding='utf-8'))
    wanted = {int(i) for i in ids}
    out = []
    for el in doc['elements']:
        if el['type'] != 'way' or el['id'] not in wanted:
            continue
        t = el.get('tags', {})
        assert t.get('man_made') in ('breakwater', 'groyne'), (el['id'], t)
        g = el['geometry']
        assert g[0] == g[-1], 'outline must be closed'
        out.append({
            'id': el['id'],
            'tags': {k: v for k, v in t.items() if k in ('man_made', 'name', 'area')},
            'ring': [[round(p['lon'], 6), round(p['lat'], 6)] for p in g[:-1]],
        })
    assert len(out) == len(wanted), 'not every id was found'
    doc_out = {
        'attribution': '© OpenStreetMap contributors (ODbL)',
        'osmTimestamp': doc.get('timestamp_osm_base'),
        'groynes': out,
    }
    with open(out_path, 'w', encoding='utf-8') as f:
        json.dump(doc_out, f, separators=(',', ':'))
    print('groynes', len(out), 'points', sum(len(o['ring']) for o in out))


if __name__ == '__main__':
    main(*sys.argv[1:])
