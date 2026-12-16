"""Adds a strip of buildings north of the first study area to an existing buildings.npz, keeping every existing
building's index (the landmark and hand-picked `replaced` flags are indices).

Usage: python extend_buildings.py <buildings.npz> <osm_buildings_north.json> <ms_quadkey.csv.gz> <google_heights.npz> \
                                  <terrain_dir> <out.npz> [<extra_footprints.npz>]

New footprints are those whose first vertex (Microsoft) or representative point (OSM) lies in NEW_BOX, which starts
where the old study area ended (17.86 N) and stops at 17.93 N. An OSM way already in the old file is skipped by id,
and a Microsoft footprint that overlaps 20 % or more of an OSM footprint (new or old) is dropped, as in
build_buildings.py. Heights, ground and floor are computed exactly as there. The optional extra_footprints.npz
(from fetch_open_buildings.py) adds machine-detected footprints where neither OSM nor Microsoft has any, anywhere in
the study area, if Google's 2.5D raster gives them a height of at least 2.5 m.
"""
import os
import sys

import numpy as np
import shapely

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import build_buildings as bb  # noqa: E402

NEW_BOX = (83.15, 17.86, 83.45, 17.93)  # west, south, east, north


def inside(x, y):
    w, s, e, n = NEW_BOX
    return w <= x <= e and s < y <= n


def main(old_path, osm_path, ms_path, google_path, terrain_dir, out_path, extra_path=None):
    old = dict(np.load(old_path))
    n_old = len(old['ring_counts'])
    old_geoms = bb.npz_geoms(old)
    old_ids = set(str(i) for i in old['ids'] if str(i))

    osm, _ = bb.osm_polygons(osm_path)
    osm = [b for b in osm if b['id'] not in old_ids and inside(b['geom'].representative_point().x, b['geom'].representative_point().y)]
    bb.BBOX = (NEW_BOX[0], NEW_BOX[1], NEW_BOX[2], NEW_BOX[3] + 0.0)
    ms = [b for b in bb.ms_polygons(ms_path) if inside(*b['geom'].exterior.coords[0])]
    extra = []
    if extra_path:
        z = np.load(extra_path, allow_pickle=True)
        extra = [{'geom': g, 'foot': 2, 'id': '', 'height': None, 'min_height': None, 'levels': None, 'name': '', 'kind': 'yes'}
                 for g in bb.npz_geoms(dict(z))]
    print('new osm', len(osm), 'ms', len(ms), 'extra', len(extra), flush=True)

    # Microsoft and extra footprints are kept only where OSM (new or old) has less than 20 % of them covered.
    ref_geoms = [b['geom'] for b in osm] + old_geoms
    tree = shapely.STRtree(ref_geoms)

    def novel(cands):
        geoms = [b['geom'] for b in cands]
        pairs = tree.query(geoms, predicate='intersects')
        overlap = np.zeros(len(cands))
        for ci, ri in zip(*pairs):
            overlap[ci] += geoms[ci].intersection(ref_geoms[ri]).area
        area = np.array([g.area for g in geoms])
        return [b for b, k in zip(cands, overlap / np.maximum(area, 1e-18) < 0.2) if k]

    ms_kept = novel(ms)
    # Extra footprints must also not overlap the Microsoft ones kept.
    if extra:
        ref_geoms = ref_geoms + [b['geom'] for b in ms_kept]
        tree = shapely.STRtree(ref_geoms)
    extra_kept = novel(extra) if extra else []
    print('ms kept', len(ms_kept), 'of', len(ms), '| extra kept', len(extra_kept), 'of', len(extra), flush=True)

    blds = osm + ms_kept + extra_kept
    utm = [bb.utm_geom(b['geom']) for b in blds]
    area = np.array([g.area for g in utm])
    small = area < 12
    blds = [b for b, s in zip(blds, small) if not s]
    utm = [g for g, s in zip(utm, small) if not s]
    area = area[~small]
    print('new buildings', len(blds), '(dropped', int(small.sum()), 'under 12 m2)', flush=True)

    g_h = bb.google_median(utm, np.load(google_path))
    height, src = bb.pick_height(blds, g_h)
    # An extra (Google Open Buildings v3) footprint is kept only where Google's 2.5D raster also sees a building
    # (height >= 2.5 m): about half of them read under 2.5 m there (median 0.5 m), sheds, slabs or false detections.
    keep = np.array([not (b['foot'] == 2 and s == 3) for b, s in zip(blds, src)])
    blds, utm = [b for b, k in zip(blds, keep) if k], [g for g, k in zip(utm, keep) if k]
    area, g_h, height, src = area[keep], g_h[keep], height[keep], src[keep]
    print('extra without a Google 2.5D height dropped', int((~keep).sum()), '| new buildings now', len(blds), flush=True)
    ground, lo, hi = bb.ground_levels([b['geom'] for b in blds], bb.Terrain(terrain_dir))

    rings = []
    for b in blds:
        g = shapely.set_precision(b['geom'], 1e-7)
        if g.is_empty or not isinstance(g, bb.Polygon):
            g = b['geom']
        rings.append([np.array(g.exterior.coords)] + [np.array(r.coords) for r in g.interiors])
    add = {
        'ring_counts': np.array([len(r) for r in rings], dtype=np.int32),
        'ring_lengths': np.array([len(c) for r in rings for c in r], dtype=np.int32),
        'coords': np.concatenate([c for r in rings for c in r]).astype(np.float64),
        'height': height.astype(np.float32), 'src': src, 'foot': np.array([b['foot'] for b in blds], dtype=np.uint8),
        'ground': ground.astype(np.float32), 'ground_lo': lo.astype(np.float32), 'ground_hi': hi.astype(np.float32),
        'area': area.astype(np.float32), 'ids': np.array([b['id'] for b in blds]), 'names': np.array([b['name'] for b in blds]),
        'google': g_h.astype(np.float32),
    }
    out = {k: np.concatenate([old[k], add[k]]) for k in old}
    assert len(out['ring_counts']) == n_old + len(blds)
    np.savez_compressed(out_path, **out)
    h = height
    print('saved', out_path, 'total', n_old + len(blds))
    print('new strip: footprints osm %d microsoft %d extra %d' % ((np.array([b['foot'] for b in blds]) == 0).sum(), (np.array([b['foot'] for b in blds]) == 1).sum(), (np.array([b['foot'] for b in blds]) == 2).sum()))
    print('height source (osm-height, osm-levels, google, default):', [int((src == k).sum()) for k in range(4)], 'median %.1f m' % np.median(h))


if __name__ == '__main__':
    main(*sys.argv[1:8])
