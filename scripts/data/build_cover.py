"""Land cover for the ground the OpenStreetMap land use leaves blank, from ESA WorldCover 2021.

Dataset: ESA WorldCover 10 m 2021 v200 (https://esa-worldcover.org), CC BY 4.0, public bucket
`esa-worldcover` on AWS (no key). Attribution: "(c) ESA WorldCover project 2021 / Contains modified Copernicus
Sentinel data (2021) processed by ESA WorldCover consortium".

The 3 degree tile holding Vizag is read by HTTP range for the study area plus a margin, reduced 2x2 (to about
18 m) by majority, and cut down to the classes the drawn map shows: tree cover, shrub, grass, cropland and
wetland or mangrove. Everything the drawn map already paints from OpenStreetMap (every land-use polygon, the sea,
the beaches) is then cleared, so this only fills what OSM leaves blank. So are cells where more than 15 % of the
nearby ones (within about 40 m) are built-up: WorldCover counts street and garden trees there, and the blocks
are already full of buildings. Built-up land, bare ground and water are
left out: the buildings and OSM draw those. The result is an 8-bit greyscale PNG whose pixel values are the codes
below, read by src/geo/sources/cover.ts.

Usage: python build_cover.py <landuse.json> <out.png> [<tile url>]
"""
import collections
import json
import struct
import sys
import zlib

import numpy as np
import rasterio
from rasterio.features import rasterize
from rasterio.transform import from_bounds as transform_from_bounds
from rasterio.windows import from_bounds
from shapely.geometry import Polygon

URL = 'https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map/ESA_WorldCover_10m_2021_v200_N15E081_Map.tif'
# The drawn map's terrain area (a little beyond the 83.15-83.45 E, 17.60-17.86 N study area).
W, S, E, N = 83.14, 17.58, 83.46, 17.95
# WorldCover class -> code. 0 is left blank.
CODES = {10: 1, 20: 2, 30: 3, 40: 4, 90: 5, 95: 5}
NAMES = {1: 'tree cover', 2: 'shrub', 3: 'grass', 4: 'cropland', 5: 'wetland / mangrove'}


def read_cover(url):
    with rasterio.Env(GDAL_DISABLE_READDIR_ON_OPEN='EMPTY_DIR', GDAL_HTTP_MULTIRANGE='YES', VSI_CACHE='TRUE'):
        with rasterio.open(url) as ds:
            win = from_bounds(W, S, E, N, ds.transform)
            a = ds.read(1, window=win.round_offsets().round_lengths())
    return a


def majority(a):
    """2x2 majority of the WorldCover classes (ties go to the first class listed)."""
    h, w = a.shape[0] // 2 * 2, a.shape[1] // 2 * 2
    blocks = a[:h, :w].reshape(h // 2, 2, w // 2, 2).transpose(0, 2, 1, 3).reshape(h // 2, w // 2, 4)
    classes = [10, 20, 30, 40, 50, 60, 70, 80, 90, 95, 100]
    counts = np.stack([(blocks == c).sum(axis=2) for c in classes])
    return np.array(classes, dtype=np.uint8)[counts.argmax(axis=0)]


def built_up_nearby(classes, radius=2, share=0.15):
    """True where more than `share` of the cells within `radius` cells (about 40 m) are built-up (WorldCover 50)."""
    built = (classes == 50).astype(np.float32)
    k = 2 * radius + 1
    padded = np.pad(built, radius)
    c = padded.cumsum(axis=0).cumsum(axis=1)
    c = np.pad(c, ((1, 0), (1, 0)))
    total = c[k:, k:] - c[:-k, k:] - c[k:, :-k] + c[:-k, :-k]
    return total / (k * k) > share


def osm_mask(landuse_path, shape):
    """True where an OpenStreetMap land-use polygon (or the sea) is drawn."""
    doc = json.load(open(landuse_path, encoding='utf-8'))
    transform = transform_from_bounds(W, S, E, N, shape[1], shape[0])
    shapes = []
    for entry in doc['polys']:
        cls = doc['classes'][entry[0]]
        if cls == 'groyne':  # not painted
            continue
        rings = []
        for flat in entry[1:]:
            x = np.cumsum(flat[0::2]) / 1e5
            y = np.cumsum(flat[1::2]) / 1e5
            rings.append(list(zip(x, y)))
        poly = Polygon(rings[0], rings[1:])
        if not poly.is_valid:
            poly = poly.buffer(0)
        if not poly.is_empty:
            shapes.append((poly, 1))
    return rasterize(shapes, out_shape=shape, transform=transform, fill=0, dtype='uint8').astype(bool)


def write_png(path, a):
    """8-bit greyscale PNG, no libraries beyond zlib."""
    h, w = a.shape
    raw = b''.join(b'\x00' + a[y].tobytes() for y in range(h))

    def chunk(tag, data):
        c = struct.pack('>I', len(data)) + tag + data
        return c + struct.pack('>I', zlib.crc32(tag + data) & 0xFFFFFFFF)

    png = b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 0, 0, 0, 0))
    png += chunk(b'IDAT', zlib.compress(raw, 9)) + chunk(b'IEND', b'')
    open(path, 'wb').write(png)


def main(landuse_path, out_path, url=URL):
    raw = read_cover(url)
    print('window', raw.shape, 'classes', dict(sorted(collections.Counter(raw.ravel().tolist()).items())))
    classes = majority(raw)
    mask = osm_mask(landuse_path, classes.shape)
    codes = np.zeros(classes.shape, dtype=np.uint8)
    for wc, code in CODES.items():
        codes[classes == wc] = code
    land = classes != 80
    blank = land & ~mask
    codes[mask] = 0
    town = built_up_nearby(classes)
    codes[town] = 0
    print('grid', codes.shape, 'cell about %.1f x %.1f m' % ((E - W) / codes.shape[1] * 106_000, (N - S) / codes.shape[0] * 110_650))
    print('land cells', int(land.sum()), 'OSM paints', int((land & mask).sum()), 'blank', int(blank.sum()))
    for code, name in NAMES.items():
        print('  %-20s %7d cells (%4.1f %% of the blank land)' % (name, int((codes == code).sum()), 100 * (codes == code).sum() / blank.sum()))
    print('  built-up neighbourhoods cleared: %.1f %% of the blank land' % (100 * (blank & town).sum() / blank.sum()))
    print('  left blank in all (built-up, bare, water): %.1f %%' % (100 * (blank & (codes == 0)).sum() / blank.sum()))
    write_png(out_path, codes)
    import os
    print(out_path, os.path.getsize(out_path), 'bytes')


if __name__ == '__main__':
    main(*sys.argv[1:])
