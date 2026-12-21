"""Build the 3D trees of the model view as a 3D Tiles tileset of instanced low-poly models.

Inputs:
  vizag-landuse.json   the built land use (build_landuse.py): where forest, scrub, parks, grass and cemeteries are
  trees.json           `fetch_osm.py trees`: individual natural=tree nodes and natural=tree_row ways
  vizag-roads.json     the built roads (build_roads.py), kept clear of trees
  buildings.npz        the merged footprints (build_buildings.py), kept clear of trees
  terrain dir          public/data/terrain, for the ground height of each tree
  overlays (optional)  public/data/vizag-overlays.geojson: the Kambalakonda sanctuary boundary (OSM relation 9332867)
  objects (optional)   public/data/landmarks/vizag-landmark-objects.json: trees are kept clear of the landmark models
  extras (optional)    --sites=<file>,... : the station, stadium and pads files; trees are kept off the station's site, inside the stadium's ring of stands, and stand on the levelled ground
  pads (optional)      --pads=public/data/buildings-pads.json: trees on levelled ground (and within 5 m of it) take the pad's height, as the app's terrain does
Output:
  <out_dir>/tileset.json, <out_dir>/models/*.glb (one shared model per tree type),
  <out_dir>/t/<x>_<y>.cmpt (one composite tile per 0.01° cell: an i3dm per tree type)

What is real and what is not:
- OSM trees (nodes and rows, sampled every 9 m) are at their mapped positions;
- everywhere else trees are a stylised scatter: a jittered grid inside the mapped land use, at a density
  chosen per class. They show *that* an area is wooded, not where individual trees stand;
- Kambalakonda Wildlife Sanctuary is mapped in OSM only as a boundary. Its sources describe it as dry
  evergreen forest mixed with scrub and meadows, so where OSM maps no land use inside the boundary it gets
  a sparser mixed scatter (SANCTUARY);
- no tree is placed on a building footprint, within a road's width, or where a later land-use polygon
  (water, a pitch, a parking area) is drawn on top of the vegetation.

Usage: python build_trees.py <vizag-landuse.json> <trees.json> <vizag-roads.json> <buildings.npz> <terrain_dir> <out_dir> [overlays.geojson] [objects.json] [--landmarks-dir=public/data/landmarks] [--pads=public/data/buildings-pads.json]
"""
import json
import math
import os
import struct
import sys

import numpy as np
import shapely
from shapely.geometry import LineString, Point, Polygon

LAT0, LON0 = 17.73, 83.30
KX = 111_320 * math.cos(math.radians(LAT0))
KY = 110_574
CELL = 0.01
SEED = 20261210

# Land-use class -> (spacing in metres, {tree type: share}, size range)
SCATTER = {
    'forest': (11.0, {'broadleaf': 0.82, 'shrub': 0.18}, (0.8, 1.25)),
    'scrub': (17.0, {'shrub': 0.65, 'broadleaf': 0.35}, (0.6, 0.95)),
    'park': (13.0, {'broadleaf': 0.7, 'palm': 0.3}, (0.8, 1.2)),
    'cemetery': (14.0, {'broadleaf': 1.0}, (0.8, 1.1)),
    'grass': (24.0, {'broadleaf': 0.6, 'palm': 0.4}, (0.75, 1.1)),
}
SANCTUARY = (19.0, {'broadleaf': 0.5, 'shrub': 0.5}, (0.7, 1.15))
TYPES = ['broadleaf', 'palm', 'shrub']
# Half-widths of the road classes (major, secondary, local, service, path) plus a margin.
ROAD_CLEAR = [7.0, 5.5, 4.0, 3.0, 1.8]
BUILDING_CLEAR = 2.0
BURY = 3.0  # trunks reach this far below the ground estimate, so trees never float where terrains differ


def to_m(lon, lat):
    return (np.asarray(lon) - LON0) * KX, (np.asarray(lat) - LAT0) * KY


def decode(r):
    out, x, y = [], 0, 0
    for k in range(0, len(r), 2):
        x += r[k]
        y += r[k + 1]
        out.append((x / 1e5, y / 1e5))
    return np.array(out)


class Terrain:
    def __init__(self, terrain_dir):
        meta = json.load(open(f'{terrain_dir}/vizag-dem.json', encoding='utf-8'))
        g = meta['grids']['core']
        self.g = g
        self.data = np.fromfile(f"{terrain_dir}/{g['file']}", dtype='<i2').reshape(g['height'], g['width']).astype(np.float32) * g['scale']

    def sample(self, lon, lat):
        g = self.g
        fx = (np.asarray(lon) - g['west']) / (g['east'] - g['west']) * (g['width'] - 1)
        fy = (g['north'] - np.asarray(lat)) / (g['north'] - g['south']) * (g['height'] - 1)
        x0 = np.clip(np.floor(fx).astype(int), 0, g['width'] - 2)
        y0 = np.clip(np.floor(fy).astype(int), 0, g['height'] - 2)
        tx, ty = np.clip(fx - x0, 0, 1), np.clip(fy - y0, 0, 1)
        d = self.data
        return (d[y0, x0] * (1 - tx) * (1 - ty) + d[y0, x0 + 1] * tx * (1 - ty)
                + d[y0 + 1, x0] * (1 - tx) * ty + d[y0 + 1, x0 + 1] * tx * ty)


# ------------------------------------------------------------------ models

def icosahedron():
    t = (1 + 5 ** 0.5) / 2
    v = np.array([[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t],
                  [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]], dtype=float)
    v /= np.linalg.norm(v[0])
    f = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8],
         [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]]
    return v, np.array(f)


def blob(centre, radii, colour, jitter=0.0, seed=0):
    v, f = icosahedron()
    if jitter:
        rng = np.random.default_rng(seed)
        v = v * (1 + rng.uniform(-jitter, jitter, (len(v), 1)))
    return v * np.array(radii) + np.array(centre), f, colour


def prism(r0, r1, y0, y1, sides, colour):
    a = np.linspace(0, 2 * np.pi, sides, endpoint=False)
    bottom = np.column_stack([np.cos(a) * r0, np.full(sides, y0), np.sin(a) * r0])
    top = np.column_stack([np.cos(a) * r1, np.full(sides, y1), np.sin(a) * r1])
    v = np.concatenate([bottom, top])
    f = []
    for i in range(sides):
        j = (i + 1) % sides
        f += [[i, sides + j, j], [i, sides + i, sides + j]]
    return v, np.array(f), colour


def fronds(top, n, length, droop, width, colour):
    """Palm fronds: n bent leaves, each two triangles from the crown out and down (double-sided material)."""
    v, f = [], []
    for k in range(n):
        a = 2 * np.pi * k / n + 0.3
        d = np.array([np.cos(a), 0, np.sin(a)])
        side = np.array([-np.sin(a), 0, np.cos(a)]) * width / 2
        base = np.array(top)
        mid = base + d * length * 0.55 + np.array([0, 0.35, 0])
        tip = base + d * length + np.array([0, -droop, 0])
        i = len(v)
        v += [base, mid + side, mid - side, tip]
        f += [[i, i + 1, i + 2], [i + 1, i + 3, i + 2]]
    return np.array(v), np.array(f), colour


def hexcol(h):
    return [int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)]


MODELS = {
    # glTF is y-up; Cesium's i3dm EAST_NORTH_UP frame puts y up. Origin = ground; trunks go BURY below it.
    'broadleaf': [
        prism(0.38, 0.28, -BURY, 3.4, 6, '#8a6b4c'),
        blob((0, 5.4, 0), (2.9, 2.5, 2.9), '#6aa356', jitter=0.12, seed=1),
        blob((0.8, 7.0, 0.3), (1.8, 1.5, 1.8), '#78b062', jitter=0.1, seed=2),
    ],
    'palm': [
        prism(0.26, 0.18, -BURY, 9.0, 6, '#9c7d58'),
        fronds((0, 9.0, 0), 8, 3.8, 1.4, 0.95, '#5f9c4a'),
        blob((0, 8.9, 0), (0.55, 0.45, 0.55), '#7a6a3a'),
    ],
    'shrub': [
        prism(0.2, 0.2, -BURY, 0.4, 5, '#7d6448'),
        blob((0, 1.0, 0), (1.6, 1.15, 1.6), '#7aa35e', jitter=0.15, seed=3),
    ],
}


def model_glb(parts, double_sided):
    """Flat-shaded mesh with vertex colours: each triangle gets its own three vertices and face normal."""
    pos, nor, col = [], [], []
    for v, f, colour in parts:
        c = hexcol(colour)
        for tri in f:
            p = v[tri]
            n = np.cross(p[1] - p[0], p[2] - p[0])
            ln = np.linalg.norm(n)
            if ln < 1e-12:
                continue
            n /= ln
            # Make outward-ish faces point away from the part's centre (consistent shading on blobs and prisms).
            centre = v.mean(axis=0)
            if np.dot(n, p.mean(axis=0) - centre) < 0 and not double_sided:
                p = p[[0, 2, 1]]
                n = -n
            # Subtle shade per face so the crowns read as faceted, like a model.
            shade = 0.92 + 0.08 * n[1]
            for q in p:
                pos.append(q)
                nor.append(n)
                col.append([c[0] * shade, c[1] * shade, c[2] * shade, 1.0])
    pos = np.array(pos, dtype='<f4')
    nor = np.array(nor, dtype='<f4')
    col = np.array(col, dtype='<f4')
    chunks = [pos.tobytes(), nor.tobytes(), col.tobytes()]
    blob_, offsets = b'', []
    for c in chunks:
        offsets.append(len(blob_))
        blob_ += c
    gltf = {
        'asset': {'version': '2.0', 'generator': 'vizag-3d build_trees.py'},
        'scene': 0, 'scenes': [{'nodes': [0]}], 'nodes': [{'mesh': 0}],
        'meshes': [{'primitives': [{'attributes': {'POSITION': 0, 'NORMAL': 1, 'COLOR_0': 2}, 'material': 0, 'mode': 4}]}],
        'materials': [{'pbrMetallicRoughness': {'baseColorFactor': [1, 1, 1, 1], 'metallicFactor': 0, 'roughnessFactor': 1},
                       'doubleSided': double_sided}],
        'buffers': [{'byteLength': len(blob_)}],
        'bufferViews': [{'buffer': 0, 'byteOffset': o, 'byteLength': len(c), 'target': 34962} for o, c in zip(offsets, chunks)],
        'accessors': [
            {'bufferView': 0, 'componentType': 5126, 'count': len(pos), 'type': 'VEC3', 'min': pos.min(axis=0).tolist(), 'max': pos.max(axis=0).tolist()},
            {'bufferView': 1, 'componentType': 5126, 'count': len(nor), 'type': 'VEC3'},
            {'bufferView': 2, 'componentType': 5126, 'count': len(col), 'type': 'VEC4'},
        ],
    }
    return glb_bytes(gltf, blob_), len(pos) // 3


def pad(b, n=8, fill=b' '):
    return b + fill * ((n - len(b) % n) % n)


def glb_bytes(gltf, binary):
    js = pad(json.dumps(gltf, separators=(',', ':')).encode(), 4)
    binary = pad(binary, 4, b'\0')
    total = 12 + 8 + len(js) + 8 + len(binary)
    return (struct.pack('<4sII', b'glTF', 2, total) + struct.pack('<I4s', len(js), b'JSON') + js
            + struct.pack('<I4s', len(binary), b'BIN\0') + binary)


# ------------------------------------------------------------------ tiles

A_ = 6378137.0
E2 = 6.69437999014e-3


def ecef(lon, lat, h):
    lo, la = np.radians(lon), np.radians(lat)
    n = A_ / np.sqrt(1 - E2 * np.sin(la) ** 2)
    return np.stack([(n + h) * np.cos(la) * np.cos(lo), (n + h) * np.cos(la) * np.sin(lo), (n * (1 - E2) + h) * np.sin(la)], axis=-1)


def i3dm(uri, pts, scale, tone):
    """Instanced model tile; positions quantised to uint16 inside the cell's box; models oriented east-north-up."""
    lo, hi = pts.min(axis=0), pts.max(axis=0)
    ext = np.maximum(hi - lo, 1e-3)
    q = np.round((pts - lo) / ext * 65535).astype('<u2')
    body = pad(q.tobytes(), 4, b'\0')
    scale_off = len(body)
    body += pad(scale.astype('<f4').tobytes(), 8, b'\0')
    ft = {
        'INSTANCES_LENGTH': len(pts),
        'QUANTIZED_VOLUME_OFFSET': lo.tolist(),
        'QUANTIZED_VOLUME_SCALE': ext.tolist(),
        'POSITION_QUANTIZED': {'byteOffset': 0},
        'SCALE': {'byteOffset': scale_off},
        'EAST_NORTH_UP': True,
    }
    ftj = pad(json.dumps(ft, separators=(',', ':')).encode(), 8)
    body = pad(body, 8, b'\0')
    btj = pad(json.dumps({'tone': {'byteOffset': 0, 'componentType': 'UNSIGNED_BYTE', 'type': 'SCALAR'}}, separators=(',', ':')).encode(), 8)
    btb = pad(tone.astype('<u1').tobytes(), 8, b'\0')
    gl = pad(uri.encode(), 8)
    total = 32 + len(ftj) + len(body) + len(btj) + len(btb) + len(gl)
    return struct.pack('<4sIIIIIII', b'i3dm', 1, total, len(ftj), len(body), len(btj), len(btb), 0) + ftj + body + btj + btb + gl


def cmpt(tiles):
    tiles = [pad(t, 8, b'\0') for t in tiles]
    total = 16 + sum(len(t) for t in tiles)
    return struct.pack('<4sIII', b'cmpt', 1, total, len(tiles)) + b''.join(tiles)


# ------------------------------------------------------------------ main

PAD_BLEND = 5.0  # metres, as BLEND in src/geo/sources/pads.ts


def pad_ground(pads_path, X, Y, ground):
    """Ground height under each tree as the app draws it: terrain levelled under building pads (public/data/buildings-pads.json,
    build_pads.py), blended back to the natural height over PAD_BLEND metres. Same rule as PadIndex.apply (the smoothstep of the
    distance outside the footprint, the strongest pad wins), so a tree next to a cut or terrace doesn't float or sink."""
    data = json.load(open(pads_path, encoding='utf-8'))['pads']
    polys, heights = [], []
    for e in data:
        n = (len(e) - 1) // 2
        d = np.array(e[1:1 + 2 * n], dtype=np.int64).reshape(n, 2).cumsum(axis=0) / 1e5
        polys.append(Polygon(np.column_stack(to_m(d[:, 0], d[:, 1]))).buffer(0))
        heights.append(e[0] / 10)
    heights = np.array(heights)
    tree = shapely.STRtree(polys)
    pts = shapely.points(X, Y)
    ti, pi = tree.query(pts, predicate='dwithin', distance=PAD_BLEND)
    best = np.zeros(len(X))
    out = ground.copy()
    dist = shapely.distance(pts[ti], np.array(polys, dtype=object)[pi])
    t = np.clip(1 - dist / PAD_BLEND, 0, 1)
    w = t * t * (3 - 2 * t)
    for k in np.argsort(w):  # weakest first, so the strongest pad is applied last
        i = ti[k]
        if w[k] >= best[i]:
            best[i] = w[k]
            out[i] = ground[i] + (heights[pi[k]] - ground[i]) * w[k]
    print('trees on or beside a pad', int((best > 0).sum()), 'moved more than 1 m', int((np.abs(out - ground) > 1).sum()), 'max', float(np.abs(out - ground).max()))
    for i in np.argsort(-np.abs(out - ground))[:4]:
        print('  largest shift %.1f m at lon %.5f lat %.5f' % (out[i] - ground[i], X[i] / KX + LON0, Y[i] / KY + LAT0))
    return out


def main(landuse_path, trees_path, roads_path, buildings_path, terrain_dir, out_dir, overlays_path=None, objects_path=None, landmarks_dir=None, pads_path=None):
    lu = json.load(open(landuse_path, encoding='utf-8'))
    classes = lu['classes']
    polys, cls_of = [], []
    for entry in lu['polys']:
        rings = [decode(r) for r in entry[1:]]
        rm = [np.column_stack(to_m(r[:, 0], r[:, 1])) for r in rings]
        p = Polygon(rm[0], rm[1:]).buffer(0)
        polys.append(p)
        cls_of.append(classes[entry[0]])
    lu_tree = shapely.STRtree(polys)
    print('land-use polygons', len(polys))

    # Obstacles: buildings and roads.
    b = np.load(buildings_path)
    rc, rl, co = b['ring_counts'], b['ring_lengths'], b['coords']
    rs = np.concatenate([[0], np.cumsum(rc)])
    ps = np.concatenate([[0], np.cumsum(rl)])
    bpolys = []
    for i in range(len(rc)):
        r = co[ps[rs[i]]:ps[rs[i] + 1]]
        bpolys.append(Polygon(np.column_stack(to_m(r[:, 0], r[:, 1]))))
    b_tree = shapely.STRtree(bpolys)
    roads = json.load(open(roads_path, encoding='utf-8'))['roads']
    rlines, rclear = [], []
    for cls, _, flat, *_flags in roads:
        pts = decode(flat)
        if len(pts) < 2:
            continue
        rlines.append(LineString(np.column_stack(to_m(pts[:, 0], pts[:, 1]))))
        rclear.append(ROAD_CLEAR[cls])
    r_tree = shapely.STRtree(rlines)
    rclear = np.array(rclear)
    print('buildings', len(bpolys), 'roads', len(rlines))

    # Landmark models (build_landmarks.py): a clear circle around each, so trees don't stand in them.
    zones = []
    if objects_path:
        doc = json.load(open(objects_path, encoding='utf-8'))
        for o in doc['objects']:
            r = {'statue': 16.0, 'lighthouse': 9.0, 'temple': 14.0}.get(o['kind'], max(o.get('length', 0), o.get('width', 0)) / 2 + 8)
            zones.append(Point(*to_m(o['lon'], o['lat'])).buffer(r, 12))
        for t in doc['tanks']:
            zones.append(Point(*to_m(t['lon'], t['lat'])).buffer(t['diameter'] / 2 + 3, 12))
        for c in doc['cranes']:
            zones.append(Point(*to_m(c['lon'], c['lat'])).buffer(12.0, 12))
        for c in doc.get('chimneys', []):
            zones.append(Point(*to_m(c['lon'], c['lat'])).buffer(c['diameter'] / 2 + 3, 12))
        for c in doc.get('conveyors', []):
            ln = np.array(c['line'])
            zones.append(LineString(np.column_stack(to_m(ln[:, 0], ln[:, 1]))).buffer(3.0))
    if landmarks_dir:
        # The railway station's site (levelled) and the cricket ground's stands plus masts.
        st = json.load(open(f'{landmarks_dir}/vizag-station.json', encoding='utf-8'))
        pad = np.array(st['pad'])
        zones.append(Polygon(np.column_stack(to_m(pad[:, 0], pad[:, 1]))).buffer(2.0))
        sd = json.load(open(f'{landmarks_dir}/vizag-stadium.json', encoding='utf-8'))
        outer = max(r for stand in sd['stands'] for _, _, r in stand['sections'])
        reach = max(outer, max(math.hypot(*m) for m in sd['masts'])) + 8.0
        zones.append(Point(*to_m(sd['lon'], sd['lat'])).buffer(reach, 24))
    print('clear zones', len(zones))
    zone_tree = shapely.STRtree(zones) if zones else None

    def clear_of_obstacles(x, y, extra_road=0.0):
        pts = shapely.points(x, y)
        keep = np.ones(len(pts), dtype=bool)
        if zone_tree is not None:
            hit, _ = zone_tree.query(pts, predicate='intersects')
            keep[hit] = False
        hit, _ = b_tree.query(pts, predicate='dwithin', distance=BUILDING_CLEAR)
        keep[hit] = False
        # Roads: per-class clearance, tested at the largest and then exactly.
        pi, li = r_tree.query(pts, predicate='dwithin', distance=float(ROAD_CLEAR[0]) + extra_road)
        if len(pi):
            d = shapely.distance(pts[pi], np.array(rlines, dtype=object)[li])
            close = d < rclear[li] + extra_road
            keep[pi[close]] = False
        return keep

    areas = [(idx, p, SCATTER[cls]) for idx, (p, cls) in enumerate(zip(polys, cls_of)) if cls in SCATTER and not p.is_empty]
    if overlays_path:
        for f in json.load(open(overlays_path, encoding='utf-8'))['features']:
            if 'Kambalakonda' not in f['properties'].get('name', ''):
                continue
            g = f['geometry']
            for rings in [g['coordinates']] if g['type'] == 'Polygon' else g['coordinates']:
                rm = [np.column_stack(to_m(np.array(r)[:, 0], np.array(r)[:, 1])) for r in rings]
                # idx -1: kept only where no land-use polygon is drawn at all.
                areas.append((-1, Polygon(rm[0], rm[1:]).buffer(0), SANCTUARY))

    xs, ys, types, scales, tones = [], [], [], [], []
    for n_area, (idx, p, (spacing, mix, (smin, smax))) in enumerate(areas):
        # One random stream per area, so a change elsewhere doesn't reshuffle this area's trees (stable tiles).
        rng = np.random.default_rng([SEED, n_area])
        minx, miny, maxx, maxy = p.bounds
        gx = np.arange(minx + spacing / 2, maxx, spacing)
        gy = np.arange(miny + spacing / 2, maxy, spacing)
        if not len(gx) or not len(gy):
            continue
        X, Y = np.meshgrid(gx, gy)
        X = X.ravel() + rng.uniform(-0.45, 0.45, X.size) * spacing
        Y = Y.ravel() + rng.uniform(-0.45, 0.45, Y.size) * spacing
        inside = shapely.contains_xy(p, X, Y)
        X, Y = X[inside], Y[inside]
        if not len(X):
            continue
        # The polygon drawn on top at each point must be this one (later polygons cover earlier ones).
        pts = shapely.points(X, Y)
        pi, qi = lu_tree.query(pts, predicate='within')
        top = np.full(len(X), -1)
        np.maximum.at(top, pi, qi)
        ok = top == idx
        X, Y = X[ok], Y[ok]
        if not len(X):
            continue
        keep = clear_of_obstacles(X, Y)
        X, Y = X[keep], Y[keep]
        names = list(mix)
        t = rng.choice([TYPES.index(n) for n in names], size=len(X), p=[mix[n] for n in names])
        xs.append(X)
        ys.append(Y)
        types.append(t)
        scales.append(rng.uniform(smin, smax, len(X)))
        tones.append(rng.integers(0, 256, len(X)))
    n_scatter = sum(len(x) for x in xs)

    # Mapped trees: nodes at their position, rows sampled every 9 m.
    osm = json.load(open(trees_path, encoding='utf-8'))
    mx, my = [], []
    for el in osm['elements']:
        if el['type'] == 'node':
            x, y = to_m(el['lon'], el['lat'])
            mx.append(float(x))
            my.append(float(y))
        elif el.get('geometry'):
            g = np.array([(q['lon'], q['lat']) for q in el['geometry']])
            line = LineString(np.column_stack(to_m(g[:, 0], g[:, 1])))
            for d in np.arange(0, line.length + 0.01, 9.0):
                pt = line.interpolate(d)
                mx.append(pt.x)
                my.append(pt.y)
    mx, my = np.array(mx), np.array(my)
    if len(mx):
        pts = shapely.points(mx, my)
        hit, _ = b_tree.query(pts, predicate='intersects')
        keep = np.ones(len(mx), dtype=bool)
        keep[hit] = False
        if zone_tree is not None:
            hit, _ = zone_tree.query(pts, predicate='intersects')
            keep[hit] = False
        mx, my = mx[keep], my[keep]
        xs.append(mx)
        ys.append(my)
        rng = np.random.default_rng([SEED, 10**6])
        types.append(np.zeros(len(mx), dtype=int))
        scales.append(rng.uniform(0.9, 1.2, len(mx)))
        tones.append(rng.integers(0, 256, len(mx)))
    X, Y = np.concatenate(xs), np.concatenate(ys)
    T, S = np.concatenate(types), np.concatenate(scales)
    tone = np.concatenate(tones)
    lon, lat = X / KX + LON0, Y / KY + LAT0
    ground = Terrain(terrain_dir).sample(lon, lat)
    if pads_path:
        ground = pad_ground(pads_path, X, Y, ground)
    print('trees', len(X), 'scatter', n_scatter, 'mapped', len(mx), {n: int((T == k).sum()) for k, n in enumerate(TYPES)})

    os.makedirs(f'{out_dir}/models', exist_ok=True)
    os.makedirs(f'{out_dir}/t', exist_ok=True)
    tops = {}
    for name, parts in MODELS.items():
        data, ntri = model_glb(parts, double_sided=(name == 'palm'))
        with open(f'{out_dir}/models/{name}.glb', 'wb') as f:
            f.write(data)
        tops[name] = max(float(np.max(v[:, 1])) for v, _, _ in parts)
        print('model', name, ntri, 'triangles', len(data), 'bytes')

    cx = np.floor(lon / CELL).astype(int)
    cy = np.floor(lat / CELL).astype(int)
    children, total = [], 0
    for key in sorted(set(zip(cx.tolist(), cy.tolist()))):
        sel = np.where((cx == key[0]) & (cy == key[1]))[0]
        inner = []
        for k, name in enumerate(TYPES):
            s = sel[T[sel] == k]
            if not len(s):
                continue
            pts = ecef(lon[s], lat[s], ground[s])
            inner.append(i3dm(f'../models/{name}.glb', pts, S[s], tone[s]))
        data = cmpt(inner)
        uri = f't/{key[0]}_{key[1]}.cmpt'
        with open(f'{out_dir}/{uri}', 'wb') as f:
            f.write(data)
        total += len(data)
        region = [math.radians(float(lon[sel].min())) - 1e-6, math.radians(float(lat[sel].min())) - 1e-6,
                  math.radians(float(lon[sel].max())) + 1e-6, math.radians(float(lat[sel].max())) + 1e-6,
                  float(ground[sel].min() - BURY), float(ground[sel].max() + 12)]
        # An empty parent whose geometric error decides from how far the cell's trees appear (~3 km).
        children.append({'boundingVolume': {'region': region}, 'geometricError': 24, 'refine': 'REPLACE',
                         'children': [{'boundingVolume': {'region': region}, 'geometricError': 0, 'content': {'uri': uri}}]})
    allr = [c['boundingVolume']['region'] for c in children]
    root_region = [min(r[0] for r in allr), min(r[1] for r in allr), max(r[2] for r in allr), max(r[3] for r in allr),
                   min(r[4] for r in allr), max(r[5] for r in allr)]
    tileset = {
        'asset': {'version': '1.0', 'tilesetVersion': 'vizag-trees-1'},
        'geometricError': 5000,
        'root': {'boundingVolume': {'region': root_region}, 'geometricError': 5000, 'refine': 'ADD', 'children': children},
    }
    with open(f'{out_dir}/tileset.json', 'w', encoding='utf-8') as f:
        json.dump(tileset, f, separators=(',', ':'))
    print('cells', len(children), 'MB', round(total / 1e6, 2))


if __name__ == '__main__':
    flags = dict(a[2:].split('=', 1) for a in sys.argv[1:] if a.startswith('--'))
    main(*[a for a in sys.argv[1:] if not a.startswith('--')][:8], landmarks_dir=flags.get('landmarks-dir'), pads_path=flags.get('pads'))
