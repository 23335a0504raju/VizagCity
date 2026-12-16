"""Google Open Buildings v3 footprints for the study area, as extra footprints for extend_buildings.py.

Usage: python fetch_open_buildings.py <out.npz> [<filtered.csv>]

Google Open Buildings v3 (CC BY 4.0 or ODbL, at the user's choice; https://sites.research.google/open-buildings/)
publishes machine-detected footprints from 50 cm imagery in gzipped CSVs, one per S2 level-4 cell, in the public
bucket gs://open-buildings-data/v3/polygons_s2_level_4_gzip/. Vizag lies in cell 3a3 (about 3 GB gzipped, rows
not sorted by place). Without <filtered.csv> the script streams that file over HTTP and keeps only rows inside BOX,
writing them to <out.npz>.csv as it goes so a rerun can pass that file instead of downloading again.

Kept: first vertex inside STUDY, confidence >= MIN_CONFIDENCE and area >= 12 m2. extend_buildings.py then drops any that overlap an OSM or
Microsoft footprint by 20 % or more, so these only fill places the other two sources leave empty.
"""
import math
import sys
import urllib.request
import zlib

import numpy as np
import shapely

URL = 'https://storage.googleapis.com/open-buildings-data/v3/polygons_s2_level_4_gzip/3a3_buildings.csv.gz'
BOX = (83.14, 17.59, 83.46, 17.94)  # west, south, east, north: the study area plus a margin (the streamed CSV)
STUDY = (83.15, 17.60, 83.45, 17.93)  # the study area: a footprint is kept when its first vertex lies inside
MIN_CONFIDENCE = 0.70
MIN_AREA_M2 = 12.0


def s2_token(lat, lon, level):
    """S2 cell token holding a point (face projection, quadratic st transform, Hilbert order), to check URL's cell."""
    pos2ij = [[0, 1, 3, 2], [0, 2, 3, 1], [3, 2, 0, 1], [3, 1, 0, 2]]
    ij2pos = [[pos2ij[o].index(k) for k in range(4)] for o in range(4)]
    pos2or = [1, 0, 0, 3]
    la, lo = math.radians(lat), math.radians(lon)
    x, y, z = math.cos(la) * math.cos(lo), math.cos(la) * math.sin(lo), math.sin(la)
    a = [abs(x), abs(y), abs(z)]
    ax = a.index(max(a))
    face = ax if (x, y, z)[ax] > 0 else ax + 3
    u, v = {0: (y / x, z / x), 1: (-x / y, z / y), 2: (-x / z, -y / z), 3: (z / x, y / x), 4: (z / y, -x / y), 5: (-y / z, -x / z)}[face]

    def st(t):
        return 0.5 * math.sqrt(1 + 3 * t) if t >= 0 else 1 - 0.5 * math.sqrt(1 - 3 * t)

    i, j = min(int(st(u) * 2**30), 2**30 - 1), min(int(st(v) * 2**30), 2**30 - 1)
    o, cid = face & 1, face
    for k in range(level):
        b = 29 - k
        p = ij2pos[o][(((i >> b) & 1) << 1) | ((j >> b) & 1)]
        o ^= pos2or[p]
        cid = (cid << 2) | p
    cid = (cid << 1 | 1) << (60 - 2 * level)
    return ('%016x' % cid).rstrip('0')


def inside(line):
    p = line.split(b',', 2)
    try:
        la, lo = float(p[0]), float(p[1])
    except ValueError:
        return False
    return BOX[1] <= la <= BOX[3] and BOX[0] <= lo <= BOX[2]


def stream_filtered(csv_out):
    for lat, lon in ((BOX[1], BOX[0]), (BOX[3], BOX[2])):
        assert s2_token(lat, lon, 4) == '3a3', 'BOX is not inside S2 cell 3a3'
    d = zlib.decompressobj(31)
    buf, n, k = b'', 0, 0
    with urllib.request.urlopen(URL) as r, open(csv_out, 'wb') as out:
        while True:
            chunk = r.read(1 << 20)
            if not chunk:
                break
            buf += d.decompress(chunk)
            lines = buf.split(b'\n')
            buf = lines.pop()
            for line in lines:
                n += 1
                if n == 1 or inside(line):
                    out.write(line + b'\n')
                    k += n > 1
            if n % 5_000_000 < 20_000:
                print('rows', n, 'kept', k, flush=True)
    print('rows', n, 'kept', k)


def main(out_path, csv_path=None):
    if not csv_path:
        csv_path = out_path + '.csv'
        stream_filtered(csv_path)
    import csv
    from pyproj import Transformer
    to_utm = Transformer.from_crs('EPSG:4326', 'EPSG:32644', always_xy=True)
    geoms, conf = [], []
    with open(csv_path, newline='') as f:
        for row in csv.DictReader(f):
            c = float(row['confidence'])
            if c < MIN_CONFIDENCE:
                continue
            g = shapely.from_wkt(row['geometry'])
            if g.geom_type != 'Polygon' or not g.is_valid:
                continue
            x, y = g.exterior.coords[0]
            if not (STUDY[0] <= x <= STUDY[2] and STUDY[1] <= y <= STUDY[3]):
                continue
            geoms.append(g)
            conf.append(c)
    area = np.array([shapely.transform(g, lambda xy: np.c_[to_utm.transform(xy[:, 0], xy[:, 1])]).area for g in geoms])
    keep = area >= MIN_AREA_M2
    geoms = [g for g, k in zip(geoms, keep) if k]
    rings = [[np.array(g.exterior.coords)] + [np.array(r.coords) for r in g.interiors] for g in geoms]
    np.savez_compressed(
        out_path,
        ring_counts=np.array([len(r) for r in rings], dtype=np.int32),
        ring_lengths=np.array([len(c) for r in rings for c in r], dtype=np.int32),
        coords=np.concatenate([c for r in rings for c in r]).astype(np.float64),
        confidence=np.array(conf, dtype=np.float32)[keep],
    )
    print('saved', out_path, len(geoms), 'footprints (confidence >= %.2f, area >= %g m2)' % (MIN_CONFIDENCE, MIN_AREA_M2))


if __name__ == '__main__':
    main(*sys.argv[1:3])
