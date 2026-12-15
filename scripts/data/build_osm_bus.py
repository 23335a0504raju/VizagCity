"""Bus routes by their public numbers, and named bus stops, as mapped in OpenStreetMap.

The timetable feed (build_buses.py) knows APSRTC's internal route codes and 210 stops; people in Vizag know
buses by the number on the board (28A, 222V, 900K) and stops by name (RK Beach, Dwaraka Nagar). OSM maps
48 numbered route relations in the study area with their paths and stops. This script keeps those the
timetable does not already carry under the same number, so search and the map can show them, clearly
marked as having no published timetable.

Input:  bus.json      from `fetch_osm.py bus` (route relations with geometry)
        busstops.json from `fetch_osm.py busstops` (stop nodes with their tags)
        vizag-buses.json (the timetable build, to skip numbers it already has)
Output: public/data/buses/vizag-osm-routes.json:
  stops   [lon*1e5, lat*1e5, name]: named stops on the routes, plus every other named bus stop OSM maps
          (same name within 150 m merged)
  routes  [ref, from, to, stops (indices, in order), paths (each a flat [lon*1e5, lat*1e5, ...] list)]
          paths are the route's ways chained in member order, cut to the study area and simplified to 4 m

What is mapped and what is not: path, stop order, stop names, number and ends are OSM data. No times,
frequencies or operating days: OSM does not map them.

Usage: python build_osm_bus.py <bus.json> <busstops.json> <vizag-buses.json> <out.json>
"""
import json
import math
import sys

S, W, N, E = 17.60, 83.15, 17.86, 83.45
M_LAT = 110_574


def metres(a, b):
    k = 111_320 * math.cos(math.radians((a[1] + b[1]) / 2))
    return math.hypot((b[0] - a[0]) * k, (b[1] - a[1]) * M_LAT)


def inside(p):
    return W <= p[0] <= E and S <= p[1] <= N


def simplify(pts, tol=4.0):
    """Douglas-Peucker in metres."""
    if len(pts) < 3:
        return pts
    k = 111_320 * math.cos(math.radians(pts[0][1]))
    xy = [((p[0] - pts[0][0]) * k, (p[1] - pts[0][1]) * M_LAT) for p in pts]
    keep = [False] * len(pts)
    keep[0] = keep[-1] = True
    stack = [(0, len(pts) - 1)]
    while stack:
        a, b = stack.pop()
        ax, ay = xy[a]
        bx, by = xy[b]
        dx, dy = bx - ax, by - ay
        L = math.hypot(dx, dy) or 1e-9
        best, at = 0.0, -1
        for i in range(a + 1, b):
            d = abs((xy[i][0] - ax) * dy - (xy[i][1] - ay) * dx) / L
            if d > best:
                best, at = d, i
        if best > tol:
            keep[at] = True
            stack += [(a, at), (at, b)]
    return [p for p, k_ in zip(pts, keep) if k_]


def chain(ways):
    """Joins the route's ways, in member order, into one line, turning each way to meet the last."""
    out = []
    for i, w in enumerate(ways):
        if not out:
            # Turn the first way so that its end meets the next way.
            if i + 1 < len(ways):
                nxt = ways[i + 1]
                ends = [w[0], w[-1]]
                d_end = min(metres(w[-1], nxt[0]), metres(w[-1], nxt[-1]))
                d_start = min(metres(w[0], nxt[0]), metres(w[0], nxt[-1]))
                if d_start < d_end:
                    w = w[::-1]
                del ends
            out = list(w)
            continue
        if metres(out[-1], w[-1]) < metres(out[-1], w[0]):
            w = w[::-1]
        out += w[1:] if metres(out[-1], w[0]) < 1 else w
    return out


def pieces(line):
    """The parts of a line inside the study area."""
    parts, cur = [], []
    for p in line:
        if inside(p):
            cur.append(p)
        elif cur:
            parts.append(cur)
            cur = []
    if cur:
        parts.append(cur)
    return [p for p in parts if len(p) >= 2]


def main(bus_path, stops_path, feed_path, out_path):
    rels = [e for e in json.load(open(bus_path, encoding='utf-8'))['elements'] if e['type'] == 'relation']
    sdoc = json.load(open(stops_path, encoding='utf-8'))
    tags = {e['id']: e.get('tags', {}) for e in sdoc['elements'] if e['type'] == 'node'}
    where = {e['id']: (e['lon'], e['lat']) for e in sdoc['elements'] if e['type'] == 'node' and 'lon' in e}
    feed = json.load(open(feed_path, encoding='utf-8'))
    have = {r[2].upper() for r in feed['routes'] if r[2]}

    stops, by_name = [], {}

    def stop_id(name, p):
        for i in by_name.get(name.lower(), []):
            if metres(stops[i][:2], p) < 150:
                return i
        stops.append([p[0], p[1], name])
        by_name.setdefault(name.lower(), []).append(len(stops) - 1)
        return len(stops) - 1

    routes, skipped = [], []
    for r in rels:
        t = r.get('tags', {})
        ref = (t.get('ref') or '').strip()
        if ref.upper() in have:
            skipped.append((ref, 'in the timetable'))
            continue
        ways = [[(g['lon'], g['lat']) for g in m['geometry']] for m in r['members'] if m['type'] == 'way' and m.get('geometry') and m.get('role', '') in ('', 'forward', 'backward')]
        line = chain(ways)
        paths = [simplify(p) for p in pieces(line)]
        seq = []
        for m in r['members']:
            if m['type'] != 'node':
                continue
            name = tags.get(m['ref'], {}).get('name')
            p = where.get(m['ref']) or ((m['lon'], m['lat']) if 'lon' in m else None)
            if not name or not p or not inside(p):
                continue
            i = stop_id(name.strip(), p)
            if not seq or seq[-1] != i:
                seq.append(i)
        length = sum(metres(a, b) for p in paths for a, b in zip(p, p[1:]))
        # A numbered line with named ends is worth showing even where few stops along it carry a name.
        if length < 1000 or (len(seq) < 2 and not (t.get('from') and t.get('to'))):
            skipped.append((ref or t.get('name'), f'{len(seq)} named stops, {length:.0f} m inside the map'))
            continue
        frm = (t.get('from') or stops[seq[0]][2]).strip()
        to = (t.get('to') or stops[seq[-1]][2]).strip()
        enc = [[v for q in p for v in (round(q[0] * 1e5), round(q[1] * 1e5))] for p in paths]
        routes.append([ref, frm, to, seq, enc, r['id']])

    # Named stops no mapped route uses: still places people search for.
    loose = 0
    for e in sdoc['elements']:
        if e['type'] != 'node' or 'lon' not in e:
            continue
        tg = e.get('tags', {})
        if not tg.get('name') or not (tg.get('highway') == 'bus_stop' or tg.get('public_transport') == 'platform'):
            continue
        p = (e['lon'], e['lat'])
        if not inside(p):
            continue
        n = len(stops)
        stop_id(tg['name'].strip(), p)
        loose += len(stops) > n

    routes.sort(key=lambda r: (r[0] == '', [int(c) if c.isdigit() else c for c in __import__('re').split(r'(\d+)', r[0])], r[1]))
    doc = {
        'attribution': '© OpenStreetMap contributors (ODbL 1.0)',
        'timestamp': sdoc.get('timestamp_osm_base'),
        'stops': [[round(s[0] * 1e5), round(s[1] * 1e5), s[2]] for s in stops],
        'routes': [r[:5] + [f'r{r[5]}'] for r in routes],
    }
    json.dump(doc, open(out_path, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    print(f'{len(routes)} routes, {len(stops)} stops ({loose} on no mapped route); skipped {len(skipped)}:')
    for s in skipped:
        print('  ', s)
    print(' refs:', ' '.join(sorted({r[0] or '-' for r in routes})))


if __name__ == '__main__':
    main(*sys.argv[1:5])
