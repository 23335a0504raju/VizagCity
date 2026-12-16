"""Merge OSM and Microsoft footprints for Vizag and give each one the best height available.

Footprints
  1. OpenStreetMap buildings (ODbL), extracted once via Overpass.
  2. Microsoft Global ML Building Footprints (CDLA Permissive 2.0), India quadkey
     123310330, added only where no OSM building already covers the same ground
     (overlap with OSM < 20 % of the Microsoft footprint).

Height, in order of preference
  0 osm-height   OSM `height` tag (surveyed or mapped)
  1 osm-levels   OSM `building:levels` x 3.2 m
  2 google-2.5d  Google Open Buildings 2.5D Temporal 2023 (CC BY 4.0), median of the
                 4 m height pixels inside the footprint
  3 default      no data: 3 m (one storey)

Ground (`ground`): the median of the Copernicus terrain sampled inside the footprint, which is the
terrain the app draws under the building, so a roof is never buried by a slope. (Until 2026-12-12 it was
the 25th percentile of a 15 m ring, which on a hillside put the base at the downhill end and buried
about 8.6 % of the roofs.) Floor (`ground_lo`): the lowest terrain inside the footprint or on its edge;
build_tiles.py drops the walls down to it so no gap shows on the downhill side.

Usage:
  python build_buildings.py --reground <buildings.npz> <terrain_dir>     (recompute ground and floor only)
  python build_buildings.py --reheight <buildings.npz> <google_heights.npz>   (recompute Google heights only)
  python build_buildings.py <osm_buildings.json> <ms_quadkey.csv.gz> <google_heights.npz> \
                            <terrain_dir> <out_buildings.npz> <out_report.json>
"""
import gzip
import json
import re
import sys

import numpy as np
import pyproj
import shapely
from shapely.geometry import Polygon, MultiPolygon, LineString
from shapely.ops import polygonize, unary_union

BBOX = (83.15, 17.60, 83.45, 17.86)  # west, south, east, north
LEVEL_M = 3.2
DEFAULT_M = 3.0
SRC_NAMES = ['osm-height', 'osm-levels', 'google-2.5d', 'default']
FOOT_NAMES = ['osm', 'microsoft', 'google']

to_utm = pyproj.Transformer.from_crs('EPSG:4326', 'EPSG:32644', always_xy=True)


def parse_metres(v):
    if v is None:
        return None
    m = re.match(r'^\s*([0-9]+(?:\.[0-9]+)?)\s*(m|meters|metres)?\s*$', str(v))
    return float(m.group(1)) if m else None


def parse_levels(v):
    if v is None:
        return None
    m = re.match(r'^\s*([0-9]+(?:\.[0-9]+)?)\s*$', str(v))
    return float(m.group(1)) if m else None


def osm_polygons(path):
    data = json.load(open(path, encoding='utf-8'))
    out = []
    for el in data['elements']:
        tags = el.get('tags', {})
        try:
            if el['type'] == 'way':
                pts = [(p['lon'], p['lat']) for p in el.get('geometry', [])]
                if len(pts) < 4 or pts[0] != pts[-1]:
                    continue
                geom = Polygon(pts)
            else:
                lines = [LineString([(p['lon'], p['lat']) for p in m['geometry']])
                         for m in el.get('members', []) if m.get('geometry') and m.get('role') in ('outer', 'inner', '')]
                polys = list(polygonize(unary_union(lines)))
                if not polys:
                    continue
                geom = unary_union(polys)
            if not geom.is_valid:
                geom = geom.buffer(0)
            if geom.is_empty:
                continue
        except Exception:
            continue
        for g in (geom.geoms if isinstance(geom, MultiPolygon) else [geom]):
            out.append({
                'geom': g, 'foot': 0, 'id': f"{el['type'][0]}{el['id']}",
                'height': parse_metres(tags.get('height')),
                'min_height': parse_metres(tags.get('min_height')),
                'levels': parse_levels(tags.get('building:levels')),
                'name': tags.get('name') or tags.get('name:en') or '',
                'kind': tags.get('building', 'yes'),
            })
    return out, data.get('timestamp_osm_base')


def ms_polygons(path):
    w, s, e, n = BBOX
    out = []
    with gzip.open(path, 'rt') as f:
        for line in f:
            feat = json.loads(line)
            ring = feat['geometry']['coordinates'][0]
            x, y = ring[0]
            if not (w <= x <= e and s <= y <= n):
                continue
            g = Polygon(ring)
            if not g.is_valid:
                g = g.buffer(0)
            if g.is_empty or not isinstance(g, Polygon):
                continue
            out.append({'geom': g, 'foot': 1, 'id': '', 'height': None, 'min_height': None, 'levels': None, 'name': '', 'kind': 'yes'})
    return out


def utm_geom(g):
    return shapely.transform(g, lambda c: np.column_stack(to_utm.transform(c[:, 0], c[:, 1])))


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
        tx = np.clip(fx - x0, 0, 1)
        ty = np.clip(fy - y0, 0, 1)
        d = self.data
        return (d[y0, x0] * (1 - tx) * (1 - ty) + d[y0, x0 + 1] * tx * (1 - ty)
                + d[y0 + 1, x0] * (1 - tx) * ty + d[y0 + 1, x0 + 1] * tx * ty)


MXD = 111_320 * np.cos(np.radians(17.73))
MYD = 110_650


def ground_levels(geoms, terrain):
    """(ground, floor, ceiling) per footprint (lon/lat polygons): median, minimum and maximum terrain inside it."""
    ground = np.zeros(len(geoms))
    floor = np.zeros(len(geoms))
    ceil = np.zeros(len(geoms))
    for i, g in enumerate(geoms):
        minx, miny, maxx, maxy = g.bounds
        area = g.area * MXD * MYD
        step = max(3.0, (area / 50) ** 0.5)
        gx = np.arange(minx + step / MXD / 2, maxx, step / MXD)
        gy = np.arange(miny + step / MYD / 2, maxy, step / MYD)
        px, py = (a.ravel() for a in np.meshgrid(gx, gy)) if len(gx) and len(gy) else (np.array([]), np.array([]))
        inside = shapely.contains_xy(g, px, py) if len(px) else np.array([], dtype=bool)
        # Footprints too small for the grid are sampled at an interior point.
        rp = g.representative_point()
        px = np.concatenate([px[inside], [rp.x]])
        py = np.concatenate([py[inside], [rp.y]])
        inner = terrain.sample(px, py)
        edge = np.array(g.exterior.coords)
        edge_h = terrain.sample(edge[:, 0], edge[:, 1])
        ground[i] = float(np.median(inner))
        floor[i] = float(min(inner.min(), edge_h.min()))
        ceil[i] = float(max(inner.max(), edge_h.max()))
    return ground, floor, ceil


def reground(npz_path, terrain_dir):
    """Recomputes ground and ground_lo in an existing buildings.npz, from its own footprints."""
    d = dict(np.load(npz_path))
    geoms = npz_geoms(d)
    old = d['ground'].copy()
    g, lo, hi = ground_levels(geoms, Terrain(terrain_dir))
    d['ground'], d['ground_lo'], d['ground_hi'] = g.astype(np.float32), lo.astype(np.float32), hi.astype(np.float32)
    np.savez_compressed(npz_path, **d)
    delta = g - old
    print('buildings', len(g), 'ground moved: median %.2f m, 90th pct %.2f m, max %.1f m' % (np.median(delta), np.percentile(delta, 90), delta.max()))
    print('floor below ground: median %.2f m, 90th pct %.2f m, max %.1f m' % (np.median(g - lo), np.percentile(g - lo, 90), (g - lo).max()))


def google_median(utm, gz):
    """Median of the Google 2.5D height pixels (4 m, UTM 44N) whose centres fall inside each footprint; NaN where none."""
    H = gz['height']
    x0, y1, res = float(gz['x0']), float(gz['y1']), float(gz['res'])
    g_h = np.full(len(utm), np.nan)
    for i, g in enumerate(utm):
        minx, miny, maxx, maxy = g.bounds
        c0, c1 = int((minx - x0) / res), int((maxx - x0) / res) + 1
        r0, r1 = int((y1 - maxy) / res), int((y1 - miny) / res) + 1
        if c1 <= 0 or r1 <= 0 or c0 >= H.shape[1] or r0 >= H.shape[0]:
            continue
        c0, r0 = max(c0, 0), max(r0, 0)
        cc, rr = np.meshgrid(np.arange(c0, min(c1, H.shape[1])), np.arange(r0, min(r1, H.shape[0])))
        px = x0 + (cc + 0.5) * res
        py = y1 - (rr + 0.5) * res
        inside = shapely.contains_xy(g, px, py)
        vals = H[rr[inside], cc[inside]] if inside.any() else np.array([])
        if vals.size == 0:
            p = g.representative_point()
            c, r = int((p.x - x0) / res), int((y1 - p.y) / res)
            if 0 <= r < H.shape[0] and 0 <= c < H.shape[1]:
                vals = np.array([H[r, c]])
        vals = vals[np.isfinite(vals)]
        if vals.size:
            g_h[i] = float(np.median(vals))
    return g_h


def pick_height(blds, g_h):
    """Height and its source for each building: OSM height, OSM levels, Google 2.5D, else the default."""
    height = np.zeros(len(blds))
    src = np.zeros(len(blds), dtype=np.uint8)
    for i, b in enumerate(blds):
        if b['height'] and 2 <= b['height'] <= 300:
            height[i], src[i] = b['height'], 0
        elif b['levels'] and 1 <= b['levels'] <= 80:
            height[i], src[i] = b['levels'] * LEVEL_M, 1
        elif np.isfinite(g_h[i]) and g_h[i] >= 2.5:
            height[i], src[i] = round(g_h[i] * 2) / 2, 2
        else:
            height[i], src[i] = DEFAULT_M, 3
    return height, src


def npz_geoms(d):
    """The footprints (lon/lat polygons) stored in a buildings.npz."""
    rc, rl, co = d['ring_counts'], d['ring_lengths'], d['coords']
    rs = np.concatenate([[0], np.cumsum(rc)])
    ps = np.concatenate([[0], np.cumsum(rl)])
    out = []
    for i in range(len(rc)):
        rings = [co[ps[r]:ps[r + 1]] for r in range(rs[i], rs[i + 1])]
        out.append(Polygon(rings[0], rings[1:]))
    return out


def reheight(npz_path, google_path):
    """Recomputes the Google heights of an existing buildings.npz from another raster. A building whose height came
    from OSM (source 0 or 1) keeps it; the rest take the Google median, or the default where the raster has none."""
    d = dict(np.load(npz_path))
    utm = [utm_geom(g) for g in npz_geoms(d)]
    g_h = google_median(utm, np.load(google_path))
    src_old, h_old = d['src'].copy(), d['height'].copy()
    redo = src_old >= 2
    for i in np.flatnonzero(redo):
        if np.isfinite(g_h[i]) and g_h[i] >= 2.5:
            d['height'][i], d['src'][i] = round(g_h[i] * 2) / 2, 2
        else:
            d['height'][i], d['src'][i] = DEFAULT_M, 3
    d['google'] = g_h.astype(np.float32)
    np.savez_compressed(npz_path, **d)
    print('buildings', len(g_h), 'recomputed', int(redo.sum()))
    print('default (3 m) before %d, after %d' % ((src_old == 3).sum(), (d['src'] == 3).sum()))
    print('changed height: %d buildings; median change %.1f m' % ((d['height'] != h_old).sum(), float(np.median((d['height'] - h_old)[d['height'] != h_old]))))


def main(osm_path, ms_path, google_path, terrain_dir, out_path, report_path):
    osm, osm_base = osm_polygons(osm_path)
    ms = ms_polygons(ms_path)
    print('osm', len(osm), 'ms in bbox', len(ms), flush=True)

    # --- Conflation: keep every OSM footprint, add Microsoft ones that OSM lacks.
    tree = shapely.STRtree([b['geom'] for b in osm])
    ms_geoms = [b['geom'] for b in ms]
    pairs = tree.query(ms_geoms, predicate='intersects')
    overlap = np.zeros(len(ms))
    for mi, oi in zip(*pairs):
        overlap[mi] += ms_geoms[mi].intersection(osm[oi]['geom']).area
    ms_area = np.array([g.area for g in ms_geoms])
    keep = overlap / np.maximum(ms_area, 1e-18) < 0.2
    ms_kept = [b for b, k in zip(ms, keep) if k]
    print('ms kept', len(ms_kept), 'dropped as duplicates', int((~keep).sum()), flush=True)

    blds = osm + ms_kept
    utm = [utm_geom(b['geom']) for b in blds]
    area = np.array([g.area for g in utm])
    small = area < 12  # slivers and sheds below 12 m2 are mostly noise
    print('dropping', int(small.sum()), 'footprints under 12 m2', flush=True)
    blds = [b for b, s in zip(blds, small) if not s]
    utm = [g for g, s in zip(utm, small) if not s]
    area = area[~small]

    # --- Google 2.5D heights: median of 4 m pixels whose centres fall inside the footprint.
    g_h = google_median(utm, np.load(google_path))

    # --- Choose height and record where it came from.
    height, src = pick_height(blds, g_h)

    # --- Compare Google 2.5D against OSM where OSM has a value.
    def compare(mask, ref):
        sel = mask & np.isfinite(g_h)
        if sel.sum() < 5:
            return None
        d = g_h[sel] - ref[sel]
        return {
            'n': int(sel.sum()), 'mean_error_m': round(float(d.mean()), 2), 'median_error_m': round(float(np.median(d)), 2),
            'mae_m': round(float(np.abs(d).mean()), 2), 'pearson_r': round(float(np.corrcoef(g_h[sel], ref[sel])[0, 1]), 3),
            'within_3m_pct': round(float((np.abs(d) <= 3).mean() * 100), 1),
        }
    lv = np.array([b['levels'] * LEVEL_M if b['levels'] else np.nan for b in blds])
    ht = np.array([b['height'] if b['height'] else np.nan for b in blds])

    # --- Ground height from the open terrain.
    terrain = Terrain(terrain_dir)
    ground, ground_lo, ground_hi = ground_levels([b['geom'] for b in blds], terrain)

    # --- Save for the tile builder.
    rings, offsets = [], [0]
    for b in blds:
        g = shapely.set_precision(b['geom'], 1e-7)
        if g.is_empty or not isinstance(g, Polygon):
            g = b['geom']
        coords = [np.array(g.exterior.coords)] + [np.array(r.coords) for r in g.interiors]
        rings.append(coords)
    np.savez_compressed(
        out_path,
        ring_counts=np.array([len(r) for r in rings], dtype=np.int32),
        ring_lengths=np.array([len(c) for r in rings for c in r], dtype=np.int32),
        coords=np.concatenate([c for r in rings for c in r]).astype(np.float64),
        height=height.astype(np.float32), src=src, foot=np.array([b['foot'] for b in blds], dtype=np.uint8),
        ground=ground.astype(np.float32), ground_lo=ground_lo.astype(np.float32), ground_hi=ground_hi.astype(np.float32), area=area.astype(np.float32),
        ids=np.array([b['id'] for b in blds]), names=np.array([b['name'] for b in blds]),
        google=g_h.astype(np.float32),
    )

    foot = np.array([b['foot'] for b in blds])
    report = {
        'bbox': BBOX,
        'osm_timestamp': osm_base,
        'footprints': {
            'osm': int((foot == 0).sum()), 'microsoft_added': int((foot == 1).sum()),
            'microsoft_in_bbox': len(ms), 'microsoft_duplicates_of_osm': int((~keep).sum()),
            'dropped_under_12m2': int(small.sum()), 'total': len(blds),
        },
        'height_source': {SRC_NAMES[k]: int((src == k).sum()) for k in range(4)},
        'height_source_pct': {SRC_NAMES[k]: round(float((src == k).mean() * 100), 1) for k in range(4)},
        'google_coverage_pct': round(float(np.isfinite(g_h).mean() * 100), 1),
        'google_vs_osm_levels': compare(np.isfinite(lv), lv),
        'google_vs_osm_height': compare(np.isfinite(ht), ht),
        'height_m_percentiles': {p: round(float(np.percentile(height, p)), 1) for p in (10, 50, 90, 99)},
        'buildings_over_30m': int((height > 30).sum()),
    }
    json.dump(report, open(report_path, 'w', encoding='utf-8'), indent=1)
    print(json.dumps(report, indent=1))


if __name__ == '__main__':
    if sys.argv[1] == '--reground':
        reground(*sys.argv[2:4])
    elif sys.argv[1] == '--reheight':
        reheight(*sys.argv[2:4])
    else:
        main(*sys.argv[1:7])
