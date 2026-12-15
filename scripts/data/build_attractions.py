"""Positions of the hill attractions the app models in 3D, from OpenStreetMap.

Input:  attractions.json from `fetch_osm.py attractions` (ropeways, miniature railways, glass bridges,
        hillside letter signs)
Output: public/data/landmarks/vizag-attractions.json, read by src/geo/landmarkModels.ts:
  ropeways      the cable line, its pylons and stations (aerialway=gondola/cable_car + pylon/station nodes)
  railways      miniature railway lines (railway=miniature)
  glassBridges  glass-floored footbridges (bridge=* + surface=glass)
  signs         letter signs: one entry per mapped letter (tourism=artwork, artwork_type=sculpture with a
                one-character `inscription`, within 150 m of a tourism=attraction named "... Sign"),
                with its base-line centre, width and the bearing it faces (away from the hill top)

What is mapped and what is not: lines, pylon and station positions, the letters' positions, widths and
characters are OSM data. Heights of pylons, cables, stations, letters and the bridge deck are not mapped;
the app invents them (see landmarkModels.ts). Letters a sign's name needs but OSM does not map are added
at the mapped spacing and marked `estimated`.

Usage: python build_attractions.py <attractions.json> <out.json>
"""
import json
import math
import sys

M_LAT = 110_574


def metres(a, b):
    k = 111_320 * math.cos(math.radians((a[1] + b[1]) / 2))
    return math.hypot((b[0] - a[0]) * k, (b[1] - a[1]) * M_LAT)


def bearing(a, b):
    k = 111_320 * math.cos(math.radians((a[1] + b[1]) / 2))
    return math.degrees(math.atan2((b[0] - a[0]) * k, (b[1] - a[1]) * M_LAT)) % 360


def line(el):
    return [[round(p['lon'], 7), round(p['lat'], 7)] for p in el['geometry']]


def main(src, out):
    doc = json.load(open(src, encoding='utf-8'))
    els = doc['elements']
    nodes = [e for e in els if e['type'] == 'node']
    ways = [e for e in els if e['type'] == 'way' and 'geometry' in e]

    ropeways = []
    for w in ways:
        t = w['tags']
        if t.get('aerialway') not in ('gondola', 'cable_car', 'chair_lift', 'mixed_lift'):
            continue
        pts = line(w)
        near = lambda n: min(metres([n['lon'], n['lat']], p) for p in pts) < 15  # noqa: E731
        pylons = [[n['lon'], n['lat']] for n in nodes if n['tags'].get('aerialway') == 'pylon' and near(n)]
        stations = [{'lon': n['lon'], 'lat': n['lat'], 'kind': n['tags'].get('aerialway:station', '')}
                    for n in nodes if n['tags'].get('aerialway') == 'station' and near(n)]
        # Order the supports along the line: start station, pylons, end station.
        along = lambda p: min(range(len(pts)), key=lambda i: metres(p, pts[i])) + metres(p, pts[0]) * 1e-6  # noqa: E731
        pylons.sort(key=along)
        stations.sort(key=lambda s: along([s['lon'], s['lat']]))
        ropeways.append({'osm': f"w{w['id']}", 'name': t.get('name'), 'kind': t['aerialway'],
                         'occupancy': t.get('aerialway:occupancy'), 'line': pts, 'pylons': pylons, 'stations': stations,
                         'length': round(sum(metres(a, b) for a, b in zip(pts, pts[1:])))})

    railways = [{'osm': f"w{w['id']}", 'kind': 'miniature', 'line': line(w)} for w in ways if w['tags'].get('railway') == 'miniature']
    bridges = [{'osm': f"w{w['id']}", 'name': w['tags'].get('name'), 'line': line(w)} for w in ways
               if w['tags'].get('surface') == 'glass' and w['tags'].get('bridge') not in (None, 'no')]

    signs = []
    for s in nodes:
        name = s['tags'].get('name', '')
        if s['tags'].get('tourism') != 'attraction' or not name.lower().endswith(' sign'):
            continue
        text = name[: -len(' sign')].upper()
        here = [s['lon'], s['lat']]
        letters = []
        for e in els:
            t = e.get('tags', {})
            if t.get('artwork_type') != 'sculpture':
                continue
            if e['type'] == 'way':
                a, b = [e['geometry'][0]['lon'], e['geometry'][0]['lat']], [e['geometry'][-1]['lon'], e['geometry'][-1]['lat']]
                c = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
                width = metres(a, b)
            else:
                a = b = c = [e['lon'], e['lat']]
                width = 0
            if metres(c, here) > 150:
                continue
            ch = t.get('inscription', '')
            letters.append({'osm': f"{e['type'][0]}{e['id']}", 'letter': ch, 'lon': c[0], 'lat': c[1], 'width': round(width, 1), 'a': a, 'b': b})
        if not letters:
            continue
        # The line of the sign: from the first to the last letter, west to east.
        letters.sort(key=lambda x: x['lon'])
        # A way and a node at the same spot (under 3 m apart) are one letter: keep the tagged one.
        merged = []
        for x in letters:
            if merged and metres([x['lon'], x['lat']], [merged[-1]['lon'], merged[-1]['lat']]) < 3:
                keep = merged[-1] if merged[-1]['letter'] else x
                if not keep['width']:
                    keep['width'] = max(merged[-1]['width'], x['width'])
                merged[-1] = keep
            else:
                merged.append(x)
        mapped = ''.join(x['letter'] or '?' for x in merged)
        first, last = [merged[0]['lon'], merged[0]['lat']], [merged[-1]['lon'], merged[-1]['lat']]
        run = bearing(first, last)
        # OSM maps no facing. A sign is read left to right, so it faces the side from which its first-to-last
        # letter run (west to east here) goes left to right: 90 degrees clockwise from the run.
        facing = (run + 90) % 360
        # Missing leading letters (the name is longer than what is mapped): add them at the mapped spacing.
        lead = text.find(mapped.replace('?', '')) if '?' not in mapped else -1
        if lead > 0:
            step = metres(first, last) / max(1, len(merged) - 1)
            k = 111_320 * math.cos(math.radians(first[1]))
            ux, uy = math.sin(math.radians(run)), math.cos(math.radians(run))
            widths = [x['width'] for x in merged if x['width'] > 4]
            w0 = sum(widths) / len(widths) if widths else 6
            for i in range(lead, 0, -1):
                d = step * (lead - i + 1)
                merged.insert(0, {'osm': None, 'letter': text[i - 1], 'estimated': True, 'width': round(w0, 1),
                                  'lon': first[0] - ux * d / k, 'lat': first[1] - uy * d / M_LAT})
        signs.append({'osm': f"n{s['id']}", 'name': name, 'text': text, 'mapped': mapped, 'facing': round(facing, 1),
                      'letters': [{'osm': x['osm'], 'letter': x['letter'], 'lon': round(x['lon'], 7), 'lat': round(x['lat'], 7),
                                   'width': x['width'], **({'estimated': True} if x.get('estimated') else {})} for x in merged]})

    result = {
        'attribution': '© OpenStreetMap contributors (ODbL)',
        'osmTimestamp': doc.get('timestamp_osm_base') or doc.get('osm3s', {}).get('timestamp_osm_base'),
        'ropeways': ropeways, 'railways': railways, 'glassBridges': bridges, 'signs': signs,
    }
    with open(out, 'w', encoding='utf-8') as f:
        json.dump(result, f, separators=(',', ':'), ensure_ascii=False)
    print('ropeways', [(r['name'], r['length'], len(r['pylons']), len(r['stations'])) for r in ropeways])
    print('railways', [(r['osm'], len(r['line'])) for r in railways], 'glass bridges', [(b['name'], round(metres(*b['line']))) for b in bridges])
    for s in signs:
        print('sign', s['name'], 'mapped', s['mapped'], '->', ''.join(x['letter'] for x in s['letters']), 'facing', s['facing'])


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
