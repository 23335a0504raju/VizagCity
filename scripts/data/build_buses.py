"""Cut the APSRTC timetable feed to the city bus services inside the study area.

Input:  apsrtc-gtfs.zip from github.com/reclaimchennai/apsrtc (ODbL), the OSM roads from
        `fetch_osm.py roads` (the paths are snapped to them, see match_roads.py), and the OSM
        bus relations from `fetch_osm.py bus` (used only to check the feed and to borrow the
        public route number where an OSM route runs along the same path).
Output: <out.json>, a derivative database under ODbL 1.0.

Kept: routes the feed classes as "City" (City Ordinary, Metro Express, Metro Luxury),
and their trips with at least two stops inside the area. A trip that leaves the area is
cut at the edge; each stretch inside it becomes a "leg" with its own path.

The feed has one calendar ("daily"): it cannot tell which services skip some days.

Output format (all coordinates are lon/lat x 1e5 integers):
  stops:    [[lon, lat, name], ...]
  routes:   [[name, service type, OSM route number or "", APSRTC route code], ...]
  shapes:   [[lon0, lat0, dlon, dlat, ...], ...]       the leg paths, delta-encoded
  patterns: [[route, shape, destination, flags, [[metres, stop or -1], ...]], ...]
            flags: 1 = the leg enters from outside the map, 2 = it continues outside
  trips:    [[pattern, start, [minutes after start at each of the pattern's points], timetable trip], ...]
            start is minutes after midnight IST; "timetable trip" indexes the route's trips below

A second file, <out>-timetable beside it (vizag-timetable.json), keeps the published timetable of those
routes unaltered (no map clipping, no evening out), for the route details panel:
  types:  [service type, ...]
  stops:  [[lon, lat, name], ...]
  routes: (same order as above) [{seqs: [[stop, ...], ...], trips: [[seq, service number, type, [minutes]], ...]}]
          minutes are after midnight IST, one per stop of the sequence

Usage: python build_buses.py <apsrtc-gtfs.zip> <feed commit> <osm bus.json> <osm roads.json> <out.json>
"""
import collections
import csv
import io
import json
import math
import re
import sys
import zipfile
from pathlib import Path

import numpy as np
from shapely import STRtree, points
from shapely.geometry import LineString

sys.path.insert(0, str(Path(__file__).parent))  # -I leaves the script's folder off the path
from match_roads import RoadNet

BOX = (83.15, 17.60, 83.45, 17.93)
K = np.array([111320 * math.cos(math.radians(17.73)), 110650])  # degrees -> metres, near enough here
ORIGIN = np.array([83.3, 17.73])
TYPES = ['City Ordinary', 'Metro Express', 'Metro Luxury']
MAX_TRIP_MIN = 300
SIMPLIFY_M = 2
MAX_M_PER_MIN = 55 / 60 * 1000  # a city bus between stops: anything faster is a timetable slip


def metres(ll):
    return (np.asarray(ll) - ORIGIN) * K


def inside(p):
    return BOX[0] <= p[0] <= BOX[2] and BOX[1] <= p[1] <= BOX[3]


def minutes(text):
    h, m, s = map(int, text.split(':'))
    return h * 60 + m + s / 60


def tidy(name):
    """The feed's title-cased place names: drop the "Vsp" (Visakhapatnam) suffix, restore initials."""
    name = re.sub(r'\s*\bVsp\b\.?', '', name)
    for short in ('Rtc', 'Gwk', 'Nad', 'Hb', 'Vuda', 'Mvp', 'Bhpv', 'Sez', 'It', 'Nstl', 'Gvmc', 'Ntpc'):
        name = re.sub(rf'\b{short}\b', short.upper(), name)
    return re.sub(r'\s+', ' ', name).strip(' -')


def read_feed(path):
    z = zipfile.ZipFile(path)

    def rows(name):
        return csv.DictReader(io.TextIOWrapper(z.open(name), 'utf-8-sig'))

    routes = {}
    for r in rows('routes.txt'):
        parts = [p.strip() for p in r['route_desc'].split('·')]
        if parts[0] == 'City' and len(parts) > 1 and parts[1] in TYPES:
            routes[r['route_id']] = (r['route_long_name'], TYPES.index(parts[1]), r['route_short_name'])
    trips = {r['trip_id']: r for r in rows('trips.txt') if r['route_id'] in routes}
    stops = {r['stop_id']: ((float(r['stop_lon']), float(r['stop_lat'])), r['stop_name']) for r in rows('stops.txt')}
    times = collections.defaultdict(list)
    for r in rows('stop_times.txt'):
        text = r['departure_time'] or r['arrival_time']
        if r['trip_id'] in trips and text:  # a few stops have no time: the bus passes at an even pace
            times[r['trip_id']].append((int(r['stop_sequence']), r['stop_id'], minutes(text)))
    for t in list(times):
        times[t] = [(s, m) for _, s, m in sorted(times[t])]
        if sum(inside(stops[s][0]) for s, _ in times[t]) < 2:
            del times[t]
    need = {trips[t]['shape_id'] for t in times}
    shapes = collections.defaultdict(list)
    for r in rows('shapes.txt'):
        if r['shape_id'] in need:
            shapes[r['shape_id']].append((int(r['shape_pt_sequence']), float(r['shape_pt_lon']), float(r['shape_pt_lat'])))
    shapes = {k: np.array([p[1:] for p in sorted(v)]) for k, v in shapes.items()}
    return routes, trips, stops, times, shapes


def project(shape, stop_points):
    """Distance in metres along the shape of each stop, in order (the path may pass a place twice)."""
    xy = metres(shape)
    seg = np.diff(xy, axis=0)
    length = np.hypot(*seg.T)
    along = np.concatenate([[0], np.cumsum(length)])
    out, prev, last = [], 0.0, None
    for p in metres(stop_points):
        u = np.clip(((p - xy[:-1]) * seg).sum(1) / np.maximum(length ** 2, 1e-9), 0, 1)
        off = np.hypot(*(xy[:-1] + seg * u[:, None] - p).T)
        at = along[:-1] + u * length
        # Look ahead only as far as this hop could plausibly be, then anywhere further on.
        reach = prev + (3 * np.linalg.norm(p - last) + 600 if last is not None else along[-1])
        for window in ((at >= prev) & (at <= reach), at >= prev):
            if window.any() and (off[window].min() < 120 or window[-1]):
                best = np.where(window)[0][off[window].argmin()]
                prev = float(at[best])
                break
        out.append(prev)
        last = p
    return out, along


def point_at(shape, along, d):
    i = int(np.clip(np.searchsorted(along, d, 'right') - 1, 0, len(shape) - 2))
    f = (d - along[i]) / max(along[i + 1] - along[i], 1e-9)
    return shape[i] + (shape[i + 1] - shape[i]) * min(max(f, 0), 1)


def inside_runs(shape, along):
    """Stretches of the path inside the box, as (start m, end m)."""
    flags = [inside(p) for p in shape]
    runs, start = [], 0.0 if flags[0] else None
    for i in range(len(shape) - 1):
        if flags[i] == flags[i + 1]:
            continue
        lo, hi = 0.0, 1.0
        for _ in range(30):  # bisect for the edge crossing
            mid = (lo + hi) / 2
            if inside(shape[i] + (shape[i + 1] - shape[i]) * mid) == flags[i]:
                lo = mid
            else:
                hi = mid
        cross = float(along[i] + (along[i + 1] - along[i]) * lo)
        if flags[i]:
            runs.append((start, cross))
            start = None
        else:
            start = cross
    if start is not None:
        runs.append((start, float(along[-1])))
    return [(a, b) for a, b in runs if b - a > 200]


def cut(shape, along, a, b):
    keep = shape[(along > a) & (along < b)]
    return np.vstack([point_at(shape, along, a), keep, point_at(shape, along, b)])


def clean_times(raw):
    """Minutes that never go backwards: midnight wraps add a day, small slips are held."""
    out = [raw[0]]
    for m in raw[1:]:
        while m < out[-1] - 720:
            m += 1440
        out.append(max(m, out[-1]))
    return out


def smooth(d, t):
    """Drop interior time points until no stretch needs more than MAX_M_PER_MIN, spreading the bus evenly."""
    while len(d) > 2:
        speed = np.diff(d) / np.diff(t)
        i = int(speed.argmax())
        if speed[i] <= MAX_M_PER_MIN:
            break
        # Remove the end of the fast stretch whose other side is slower: that averages the two.
        before = speed[i - 1] if i > 0 else np.inf
        after = speed[i + 1] if i + 1 < len(speed) else np.inf
        j = i if before < after else i + 1
        del d[j], t[j]
    return d, t


def osm_matcher(path):
    """OSM route number for a path, when one OSM bus route and the path cover each other (85 % within 40 m)."""
    relations = []
    for e in json.load(open(path, encoding='utf-8'))['elements']:
        ref = e.get('tags', {}).get('ref')
        ways = [metres([[g['lon'], g['lat']] for g in m['geometry']]) for m in e['members']
                if m['type'] == 'way' and m.get('geometry') and m.get('role') not in ('platform', 'stop')]
        ways = [LineString(w) for w in ways if len(w) > 1]
        if ref and ways:
            samples = [w.interpolate(d) for w in ways for d in np.arange(0, w.length, 25)]
            samples = [p for p in samples if inside((p.x / K[0] + ORIGIN[0], p.y / K[1] + ORIGIN[1]))]
            if samples:
                relations.append((ref, STRtree(ways), samples))

    def match(shape):
        line = LineString(metres(shape))
        mine = points([line.interpolate(d).coords[0] for d in np.arange(0, line.length, 25)])
        tree = STRtree([LineString(c) for c in zip(line.coords[:-1], line.coords[1:])])
        found = set()
        for ref, ways, theirs in relations:
            near = lambda t, pts: (t.query_nearest(pts, return_distance=True, all_matches=False)[1] < 40).mean()
            if near(ways, mine) >= 0.85 and near(tree, theirs) >= 0.85:
                found.add(ref)
        return found

    return match


def build_timetable(route_ids, trips, stops, times):
    """The routes' published trips, unaltered. Returns the document and each trip's place in its route."""
    types, stop_ids, stop_list, index = [], {}, [], {}
    by_route = collections.defaultdict(list)
    for trip_id, seq in times.items():
        if trips[trip_id]['route_id'] in route_ids:
            by_route[trips[trip_id]['route_id']].append(trip_id)
    out = [None] * len(route_ids)
    for rid, r in route_ids.items():
        seqs, rows = {}, []
        for i, trip_id in enumerate(sorted(by_route[rid], key=lambda t: (times[t][0][1], t))):
            index[trip_id] = i
            row = []
            for sid, _ in times[trip_id]:
                if sid not in stop_ids:
                    stop_ids[sid] = len(stop_list)
                    (lon, lat), name = stops[sid]
                    stop_list.append([round(lon * 1e5), round(lat * 1e5), tidy(name)])
                row.append(stop_ids[sid])
            kind = trips[trip_id]['trip_type']
            if kind not in types:
                types.append(kind)
            key = tuple(row)
            seqs.setdefault(key, len(seqs))
            rows.append([seqs[key], trips[trip_id]['trip_short_name'], types.index(kind), [round(m) % 1440 for _, m in times[trip_id]]])
        out[r] = {'seqs': [list(k) for k in seqs], 'trips': rows}
    return {'types': types, 'stops': stop_list, 'routes': out}, index


def main(feed_path, commit, osm_path, roads_path, out_path):
    routes, trips, stops, times, shapes = read_feed(feed_path)
    match = osm_matcher(osm_path)
    roads = RoadNet(roads_path, K, ORIGIN)
    snapped = {}

    stop_ids, stop_list = {}, []
    route_ids, route_list = {}, []
    shape_ids, shape_list, shape_refs = {}, [], []
    pattern_ids, pattern_list = {}, []
    out_trips = {}
    projected = {}
    skipped = collections.Counter()

    def e5(p):
        return [round(p[0] * 1e5), round(p[1] * 1e5)]

    for trip_id in sorted(times):
        trip, seq = trips[trip_id], times[trip_id]
        shape = shapes.get(trip['shape_id'])
        if shape is None or len(shape) < 2:
            skipped['no path'] += 1
            continue
        clock = clean_times([m for _, m in seq])
        if clock[-1] - clock[0] > MAX_TRIP_MIN or clock[-1] == clock[0]:
            skipped['implausible duration'] += 1
            continue
        key = (trip['shape_id'], tuple(s for s, _ in seq))
        if key not in projected:
            projected[key] = project(shape, [stops[s][0] for s, _ in seq])
        dist, along = projected[key]
        # Time at any distance: linear between stops that have both a distinct time and a distinct place.
        knots_d, knots_t = [dist[0]], [clock[0]]
        for d, t in zip(dist[1:], clock[1:]):
            if d > knots_d[-1] and t > knots_t[-1]:
                knots_d.append(d)
                knots_t.append(t)
        if len(knots_d) < 2:
            skipped['no movement'] += 1
            continue
        # The last knot is the last stop at the last time, so no stretch is left without a duration.
        if dist[-1] > knots_d[-1] and clock[-1] > knots_t[-1]:
            knots_d.append(dist[-1])
            knots_t.append(clock[-1])
        else:
            knots_d[-1], knots_t[-1] = dist[-1], clock[-1]
        smooth(knots_d, knots_t)
        if (knots_d[-1] - knots_d[0]) / (knots_t[-1] - knots_t[0]) > MAX_M_PER_MIN * 1.2:
            skipped['timetable too fast for its path'] += 1
            continue

        for a, b in inside_runs(shape, along):
            a, b = max(a, dist[0]), min(b, dist[-1])
            if b - a <= 200:
                continue
            leg = cut(shape, along, a, b)
            lkey = (trip['shape_id'], round(a), round(b))
            if lkey not in snapped:
                moved, old, new = roads.match(metres(leg))
                line = LineString(moved)
                simple = line.simplify(SIMPLIFY_M)
                snapped[lkey] = (np.array(simple.coords) / K + ORIGIN, old, new * simple.length / line.length)
            path, old, new = snapped[lkey]
            flat, px, py = [], 0, 0
            for p in path:
                x, y = e5(p)
                flat += [x - px, y - py]
                px, py = x, y
            skey = tuple(flat)
            if skey not in shape_ids:
                shape_ids[skey] = len(shape_list)
                shape_list.append(flat)
                shape_refs.append(match(leg))
            # Points the bus passes: the leg's two ends plus each stop on it, in metres from the leg's start.
            pts = [(a, -1)]
            for (sid, _), d in zip(seq, dist):
                if a - 1 <= d <= b + 1:
                    if sid not in stop_ids:
                        stop_ids[sid] = len(stop_list)
                        stop_list.append(e5(stops[sid][0]) + [tidy(stops[sid][1])])
                    pts.append((min(max(d, a), b), stop_ids[sid]))
            pts.append((b, -1))
            # Drop the end markers where a stop already sits there (the terminus).
            if len(pts) > 2 and pts[1][0] - a < 5:
                pts = pts[1:]
            if len(pts) > 2 and b - pts[-2][0] < 5:
                pts = pts[:-1]
            at = np.interp([d for d, _ in pts], knots_d, knots_t)
            flags = (1 if a > dist[0] + 100 else 0) | (2 if b < dist[-1] - 100 else 0)

            rid = trip['route_id']
            if rid not in route_ids:
                name, kind, code = routes[rid]
                route_ids[rid] = len(route_list)
                route_list.append([' – '.join(tidy(x) for x in re.split(r'\s+[–—-]\s+', name)), kind, '', code])
            pkey = (route_ids[rid], shape_ids[skey], tidy(trip['trip_headsign']), flags,
                    tuple((round(float(np.interp(d - a, old, new))), s) for d, s in pts))
            if pkey not in pattern_ids:
                pattern_ids[pkey] = len(pattern_list)
                pattern_list.append([*pkey[:4], [list(x) for x in pkey[4]]])
            start = round(float(at[0]), 1)
            out_trips.setdefault((pattern_ids[pkey], start % 1440, tuple(round(float(t) - start, 1) for t in at)), trip_id)

    # A route gets a number only when every OSM match along its legs agrees on one.
    refs = collections.defaultdict(set)
    for route, shape, *_ in pattern_list:
        refs[route] |= shape_refs[shape]
    for i, found in refs.items():
        if len(found) == 1:
            route_list[i][2] = next(iter(found))

    clean = lambda v: int(v) if v == int(v) else v
    timetable, timetable_index = build_timetable(route_ids, trips, stops, times)
    trip_list = [[p, clean(s), [clean(t) for t in offs], timetable_index[out_trips[p, s, offs]]]
                 for p, s, offs in sorted(out_trips, key=lambda t: (t[1], t[0]))]
    out = {
        'attribution': 'Bus timetables and stops: reclaim.city — github.com/reclaimchennai/apsrtc (collected from the APSRTC '
                       'Live Track app); road paths (snapped to OpenStreetMap roads) and route numbers: © OpenStreetMap contributors',
        'licence': 'ODbL-1.0, https://opendatacommons.org/licenses/odbl/1-0/',
        'source': {'feed': 'https://github.com/reclaimchennai/apsrtc', 'commit': commit},
        'types': TYPES,
        'stops': stop_list, 'routes': route_list, 'shapes': shape_list, 'patterns': pattern_list, 'trips': trip_list,
    }
    with open(out_path, 'w', encoding='utf-8') as f:
        json.dump(out, f, separators=(',', ':'), ensure_ascii=False)
    timetable = {'attribution': out['attribution'], 'licence': out['licence'], 'source': out['source'], **timetable}
    with open(Path(out_path).with_name('vizag-timetable.json'), 'w', encoding='utf-8') as f:
        json.dump(timetable, f, separators=(',', ':'), ensure_ascii=False)

    running = np.zeros(1440, int)
    for _, start, offs, _ in trip_list:
        running[np.arange(int(start), int(start + offs[-1]) + 1) % 1440] += 1
    print('routes', len(route_list), 'with an OSM number', sum(bool(r[2]) for r in route_list),
          'stops', len(stop_list), 'shapes', len(shape_list), 'patterns', len(pattern_list), 'trip legs', len(trip_list))
    print('skipped', dict(skipped))
    print('numbers', sorted({r[2] for r in route_list if r[2]}))
    print('buses on the road: peak', running.max(), 'at %02d:%02d' % divmod(int(running.argmax()), 60),
          '| by hour', [int(running[h * 60]) for h in range(24)])


if __name__ == '__main__':
    main(*sys.argv[1:6])
