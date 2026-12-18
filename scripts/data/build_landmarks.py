"""Measure the objects that the app models in 3D at the landmarks, from their OpenStreetMap outlines.

Input:  landmarks.json from `fetch_osm.py landmarks`, the merged buildings (.npz from
        build_buildings.py), the Google 2.5D heights (.npz) and the built land use (for the sea)
Output: <out.json>      positions, headings and sizes of each object, read by src/geo/landmarkModels.ts
        <replaced.npy>  one bool per building: True where a model stands in for the footprint
                        (pass it to build_tiles.py, which marks those buildings so the app hides them)

What is measured, and what is not:
- position, heading, length and width come from the OSM outline of the object itself
  (submarine hull, aircraft, wreck, memorial, lighthouse, temple compound) or its OSM node (statue, cranes);
- the aircraft's fuselage is the outline's mirror-symmetry axis; the nose is the narrow end
  (the tail end carries the tailplane); ship bows are likewise the narrower end;
- cranes (OSM points) point their jibs at the nearest water;
- the statue faces the nearest OSM sea, as the national tourism portal describes ("faces the sea");
- storage-tank diameters come from their outlines; heights from the building under them, else the
  Google 2.5D median inside the outline, else they are marked estimated;
- chimneys (OSM points or outlines) take the OSM height, else the highest Google 2.5D pixel within 6 m when it reads
  20 m or more, else an estimated 45 m; goods conveyors keep their OSM line (the gallery height is invented in the app).
Shapes of the models themselves (sail, wings, decks, tower) are stylised in code, not surveyed.

Usage: python build_landmarks.py <landmarks.json> <buildings.npz> <google_heights.npz> <vizag-landuse.json> <out.json> <replaced.npy>
"""
import json
import math
import sys

import numpy as np
import pyproj
import shapely
from shapely.geometry import Point, Polygon

to_utm = pyproj.Transformer.from_crs(4326, 32644, always_xy=True)
to_geo = pyproj.Transformer.from_crs(32644, 4326, always_xy=True)

KINDS = {
    1261364053: 'submarine',
    1125088653: 'aircraft',
    1310786741: 'wreck',
    224491094: 'memorial',
    1551778083: 'lighthouse',
    397989468: 'temple',
}
STATUE_NODE = 11699172294
REPLACE_OVERLAP = 0.3  # a building is replaced when this share of its area lies inside the object


def utm(coords):
    x, y = to_utm.transform(np.asarray(coords)[:, 0], np.asarray(coords)[:, 1])
    return np.column_stack([x, y])


def bearing(v):
    """Compass bearing (degrees clockwise from north) of a 2D UTM vector."""
    return math.degrees(math.atan2(v[0], v[1])) % 360


def axis_stats(xy, axis):
    c = xy.mean(axis=0)
    perp = np.array([-axis[1], axis[0]])
    along, across = (xy - c) @ axis, (xy - c) @ perp
    return c, along, across


def narrow_end(poly, centre, axis, length):
    """+1 if the outline is narrower at the +axis end, else -1 (width measured over the last 15 %)."""
    perp = np.array([-axis[1], axis[0]])

    def width_at(sign):
        widths = []
        for f in np.linspace(0.36, 0.49, 6):
            p = centre + axis * sign * f * length
            line = shapely.LineString([p - perp * 200, p + perp * 200])
            widths.append(poly.intersection(line).length)
        return float(np.mean(widths))

    return 1 if width_at(1) < width_at(-1) else -1


def principal(xy):
    c = xy - xy.mean(axis=0)
    w, v = np.linalg.eigh(np.cov(c.T))
    return v[:, 1] / np.linalg.norm(v[:, 1])


def symmetry_axis(poly):
    """Unit vector of the line through the centroid about which the outline is most nearly mirror-symmetric."""
    c = np.array(poly.centroid.coords[0])
    best, best_iou = None, -1
    for deg in np.arange(0, 180, 0.5):
        a = np.array([math.sin(math.radians(deg)), math.cos(math.radians(deg))])
        pts = np.array(poly.exterior.coords) - c
        refl = 2 * np.outer(pts @ a, a) - pts
        mirrored = Polygon(refl + c).buffer(0)
        iou = poly.intersection(mirrored).area / poly.union(mirrored).area
        if iou > best_iou:
            best, best_iou = a, iou
    return best, best_iou


def geo(xy):
    lon, lat = to_geo.transform(xy[0], xy[1])
    return round(float(lon), 7), round(float(lat), 7)


def main(landmarks_path, buildings_path, google_path, landuse_path, out_path, replaced_path):
    doc = json.load(open(landmarks_path, encoding='utf-8'))
    els = doc['elements']
    objects, tanks, cranes, replace_polys, statue = [], [], [], [], None
    chimneys, conveyors = [], []
    lighthouse_osm = None
    temple_poly = None

    # Buildings (for replacement and tank heights).
    b = np.load(buildings_path)
    rc, rl, co = b['ring_counts'], b['ring_lengths'], b['coords']
    rs = np.concatenate([[0], np.cumsum(rc)])
    ps = np.concatenate([[0], np.cumsum(rl)])
    outer = [co[ps[rs[i]]:ps[rs[i] + 1]] for i in range(len(rc))]
    bpolys = [Polygon(utm(r)).buffer(0) for r in outer]
    tree = shapely.STRtree(bpolys)
    replaced = np.zeros(len(bpolys), dtype=bool)
    heights, ids = b['height'], b['ids']

    g = np.load(google_path)
    gh, gx0, gy1, gres = g['height'], float(g['x0']), float(g['y1']), float(g['res'])

    def google_median(poly):
        minx, miny, maxx, maxy = poly.bounds
        i0, i1 = int((gy1 - maxy) // gres), int((gy1 - miny) // gres) + 1
        j0, j1 = int((minx - gx0) // gres), int((maxx - gx0) // gres) + 1
        vals = []
        for i in range(max(i0, 0), min(i1, gh.shape[0])):
            for j in range(max(j0, 0), min(j1, gh.shape[1])):
                if poly.contains(Point(gx0 + (j + 0.5) * gres, gy1 - (i + 0.5) * gres)) and np.isfinite(gh[i, j]):
                    vals.append(gh[i, j])
        return float(np.median(vals)) if vals else None

    def google_max(poly):
        minx, miny, maxx, maxy = poly.bounds
        i0, i1 = int((gy1 - maxy) // gres), int((gy1 - miny) // gres) + 1
        j0, j1 = int((minx - gx0) // gres), int((maxx - gx0) // gres) + 1
        win = gh[max(i0, 0):min(i1, gh.shape[0]), max(j0, 0):min(j1, gh.shape[1])]
        win = win[np.isfinite(win)]
        return float(win.max()) if win.size else None

    def tag_height(tags):
        try:
            return float(str(tags['height']).split()[0]) if 'height' in tags else None
        except ValueError:
            return None

    def chimney(el, tags, xy):
        sx, sy = xy.mean(axis=0)
        h, src = tag_height(tags), 'osm-height'
        if h is None:
            gm = google_max(Point(sx, sy).buffer(6))
            h, src = (round(gm, 1), 'google-2.5d') if gm is not None and gm >= 20 else (45.0, 'estimated')
        base = 2 * math.sqrt(Polygon(xy).buffer(0).area / math.pi) if len(xy) >= 4 else None
        lon, lat = geo(np.array([sx, sy]))
        chimneys.append({'osm': f"{el['type'][0]}{el['id']}", 'lon': lon, 'lat': lat, 'height': h, 'heightSource': src,
                         'diameter': round(min(12.0, max(3.0, base)), 1) if base else 5.0})

    def overlapping(poly, share):
        out = []
        for i in tree.query(poly, predicate='intersects'):
            bp = bpolys[i]
            if bp.area > 0 and bp.intersection(poly).area / bp.area >= share:
                out.append(int(i))
        return out

    for el in els:
        tags = el.get('tags', {})
        if el['type'] == 'node' and el['id'] == STATUE_NODE:
            statue = el
            continue
        if el['type'] == 'node' and tags.get('man_made') == 'crane':
            cranes.append({'osm': f"n{el['id']}", 'lon': el['lon'], 'lat': el['lat']})
            continue
        if el['type'] == 'node' and tags.get('man_made') == 'chimney':
            chimney(el, tags, utm(np.array([(el['lon'], el['lat'])])))
            continue
        if el['type'] != 'way' or 'geometry' not in el:
            continue
        ring = np.array([(p['lon'], p['lat']) for p in el['geometry']])
        xy = utm(ring)
        if tags.get('man_made') == 'goods_conveyor':
            line = shapely.LineString(xy).simplify(2.0)
            if line.length >= 20:
                conveyors.append({'osm': f"w{el['id']}", 'length': round(line.length),
                                  'line': [list(geo(np.array(p))) for p in line.coords]})
            continue
        if tags.get('man_made') == 'chimney':
            chimney(el, tags, xy)
            continue
        if len(xy) < 4:
            continue
        poly = Polygon(xy).buffer(0)
        if tags.get('man_made') == 'storage_tank':
            diameter = 2 * math.sqrt(poly.area / math.pi)
            if diameter < 3:
                continue
            under = overlapping(poly, 0.5)
            if 'height' in tags:
                try:
                    h, src = float(str(tags['height']).split()[0]), 'osm-height'
                except ValueError:
                    h, src = None, None
            else:
                h, src = None, None
            if h is None and under:
                h, src = float(max(heights[i] for i in under)), 'building'
            if h is None or (src == 'building' and h <= 3.0):
                gm = google_median(poly)
                if gm is not None and gm >= 2.5:
                    h, src = round(gm, 1), 'google-2.5d'
            if h is None or h <= 3.0:
                h, src = round(min(18.0, max(6.0, diameter * 0.5)), 1), 'estimated'
            for i in under:
                replaced[i] = True
            lon, lat = geo(np.array(poly.centroid.coords[0]))
            tanks.append({'osm': f"w{el['id']}", 'lon': lon, 'lat': lat, 'diameter': round(diameter, 1), 'height': h, 'heightSource': src})
            continue
        kind = KINDS.get(el['id'])
        if not kind:
            continue
        c = np.array(poly.centroid.coords[0])
        obj = {'kind': kind, 'osm': f"w{el['id']}", 'name': tags.get('name')}
        if kind == 'aircraft':
            axis, iou = symmetry_axis(poly)
            _, along, across = axis_stats(np.array(poly.exterior.coords), axis)
            length = float(along.max() - along.min())
            mid = c + axis * (along.max() + along.min()) / 2
            nose = narrow_end(poly, mid, axis, length)
            obj.update(heading=round(bearing(axis * nose), 1), length=round(length, 1), width=round(float(across.max() - across.min()), 1),
                       symmetry=round(iou, 2))
            c = mid
        elif kind in ('submarine', 'wreck'):
            axis = principal(np.array(poly.exterior.coords)[:-1])
            _, along, across = axis_stats(np.array(poly.exterior.coords), axis)
            length = float(along.max() - along.min())
            mid = c + axis * (along.max() + along.min()) / 2
            bow = narrow_end(poly, mid, axis, length)
            obj.update(heading=round(bearing(axis * bow), 1), length=round(length, 1), width=round(float(across.max() - across.min()), 1))
            c = mid
        else:
            # Memorial, lighthouse, temple: the outline itself, in metres east/north of the centre.
            axis = principal(np.array(poly.exterior.coords)[:-1])
            _, along, across = axis_stats(np.array(poly.exterior.coords), axis)
            pts = np.array(poly.exterior.coords)[:-1] - c
            obj.update(heading=round(bearing(axis), 1), length=round(float(along.max() - along.min()), 1),
                       width=round(float(across.max() - across.min()), 1), outline=[[round(float(x), 2), round(float(y), 2)] for x, y in pts])
            if kind == 'lighthouse':
                levels = float(tags.get('building:levels', 0) or 0)
                obj['towerHeight'] = round(levels * 3.2, 1) if levels else None
                lighthouse_osm = f"w{el['id']}"
        obj['lon'], obj['lat'] = geo(c)
        if kind in ('submarine', 'aircraft', 'wreck'):
            # The convex hull: a detected footprint often covers the whole plane or ship, not its thin outline.
            replace_polys.append(poly.convex_hull)
        if kind == 'temple':
            # The model draws the whole walled compound, so the footprints inside it go (half or more inside).
            temple_poly = poly
        objects.append(obj)

    for poly in replace_polys:
        for i in overlapping(poly, REPLACE_OVERLAP):
            replaced[i] = True
    if lighthouse_osm:
        replaced |= ids == lighthouse_osm
    if temple_poly is not None:
        for i in overlapping(temple_poly, 0.5):
            replaced[i] = True

    lu = json.load(open(landuse_path, encoding='utf-8'))

    def water_polys(classes):
        out = []
        for entry in lu['polys']:
            if lu['classes'][entry[0]] not in classes:
                continue
            r, x, y, pts = entry[1], 0, 0, []
            for k in range(0, len(r), 2):
                x += r[k]
                y += r[k + 1]
                pts.append((x / 1e5, y / 1e5))
            out.append(Polygon(utm(np.array(pts))).buffer(0))
        return out

    def nearest(lon, lat, polys):
        sx, sy = to_utm.transform(lon, lat)
        sp = Point(sx, sy)
        best = None
        for poly in polys:
            near = shapely.ops.nearest_points(sp, poly)[1]
            d = sp.distance(near)
            if best is None or d < best[0]:
                best = (d, near)
        return (best[0], bearing(np.array([best[1].x - sx, best[1].y - sy]))) if best else (None, 0.0)

    # Cranes are mapped as points: their jibs are drawn pointing at the nearest water (quay cranes face it).
    harbour = water_polys({'sea', 'water'})
    for c in cranes:
        _, c['heading'] = nearest(c['lon'], c['lat'], harbour)
        c['heading'] = round(c['heading'], 1)

    if statue is not None:
        # Facing: towards the nearest sea polygon of the drawn map's land use.
        dist, facing = nearest(statue['lon'], statue['lat'], water_polys({'sea'}))
        best = (dist,) if dist is not None else None
        objects.append({'kind': 'statue', 'osm': f"n{statue['id']}", 'name': statue['tags'].get('name'),
                        'lon': statue['lon'], 'lat': statue['lat'], 'heading': round(facing, 1),
                        'height': 12.2, 'heightNote': '40 ft, national tourism portal (see the Kailasagiri sources)',
                        'seaDistance': round(best[0]) if best else None})

    out = {
        'attribution': '© OpenStreetMap contributors (ODbL); tank heights partly Google Open Buildings 2.5D Temporal (CC BY 4.0)',
        'osmTimestamp': doc.get('timestamp_osm_base'),
        'objects': objects,
        'tanks': tanks,
        'cranes': cranes,
        'chimneys': chimneys,
        'conveyors': conveyors,
    }
    with open(out_path, 'w', encoding='utf-8') as f:
        json.dump(out, f, separators=(',', ':'), ensure_ascii=False)
    np.save(replaced_path, replaced)
    for o in objects:
        print({k: v for k, v in o.items() if k != 'outline'})
    from collections import Counter
    print('tanks', len(tanks), Counter(t['heightSource'] for t in tanks), 'cranes', len(cranes))
    print('chimneys', [(c['osm'], c['height'], c['heightSource']) for c in chimneys])
    print('conveyors', len(conveyors), sum(c['length'] for c in conveyors), 'm')
    print('replaced buildings', int(replaced.sum()), [str(ids[i]) or i for i in np.where(replaced)[0][:20]])


if __name__ == '__main__':
    import shapely.ops  # noqa: F401  (nearest_points)
    main(*sys.argv[1:7])
