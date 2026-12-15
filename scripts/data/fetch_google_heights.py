"""Fetch the Google Open Buildings 2.5D Temporal building-height raster for Vizag.

Dataset: Google Open Buildings 2.5D Temporal, v1, 2023 epoch (imagery 2023).
Licence: CC BY 4.0 or ODbL v1.0 (user's choice); derived from Copernicus Sentinel-2.
Public bucket (no key, no billing): gs://open-buildings-temporal-data/v1/
Tiles are 12.5 km UTM GeoTIFFs at 0.5 m pixels with 3 bands
(building_fractional_count, building_height, building_presence); the model's
effective resolution is ~4 m, so we read the 1/8 overview (4 m).

Output: an .npz with the height raster (metres above terrain, NaN = no data),
its UTM 44N transform and the source tile list.

Usage: python fetch_google_heights.py <out.npz>
"""
import json
import os
import sys
import urllib.request

import numpy as np
import rasterio
from rasterio.windows import from_bounds
from rasterio.enums import Resampling

BUCKET = 'https://storage.googleapis.com/open-buildings-temporal-data'
MANIFEST = f'{BUCKET}/v1/manifests/3b_EPSG_32644_2023_06_30.json'
# City bounding box in UTM 44N (EPSG:32644), covering 83.15-83.45 E, 17.60-17.86 N.
X0, Y0, X1, Y1 = 733000.0, 1946500.0, 757500.0, 1975500.0
RES = 4.0
# GH_BOX="x0,y0,x1,y1" (UTM 44N metres, multiples of 4) reads another box, e.g. a strip added north of the first one.
if os.environ.get('GH_BOX'):
    X0, Y0, X1, Y1 = (float(v) for v in os.environ['GH_BOX'].split(','))


def main(out: str) -> None:
    manifest = json.load(urllib.request.urlopen(MANIFEST))
    prefix = manifest['uriPrefix'].replace('gs://open-buildings-temporal-data', BUCKET)
    width = int((X1 - X0) / RES)
    height = int((Y1 - Y0) / RES)
    canvas = np.full((height, width), np.nan, dtype=np.float32)
    used = []
    with rasterio.Env(GDAL_DISABLE_READDIR_ON_OPEN='EMPTY_DIR', GDAL_HTTP_MULTIRANGE='YES', VSI_CACHE='TRUE'):
        for src in manifest['tilesets'][0]['sources']:
            a = src['affineTransform']
            tx0, ty1 = a['translateX'], a['translateY']
            tx1 = tx0 + a['scaleX'] * src['dimensions']['width']
            ty0 = ty1 + a['scaleY'] * src['dimensions']['height']
            ix0, iy0, ix1, iy1 = max(X0, tx0), max(Y0, ty0), min(X1, tx1), min(Y1, ty1)
            if ix0 >= ix1 or iy0 >= iy1:
                continue
            url = prefix + src['uris'][0]
            with rasterio.open('/vsicurl/' + url) as d:
                win = from_bounds(ix0, iy0, ix1, iy1, d.transform)
                cols = int(round((ix1 - ix0) / RES))
                rows = int(round((iy1 - iy0) / RES))
                band = d.read(2, window=win, out_shape=(rows, cols), resampling=Resampling.average).astype(np.float32)
            band[band <= -90] = np.nan
            r0 = int(round((Y1 - iy1) / RES))
            c0 = int(round((ix0 - X0) / RES))
            canvas[r0:r0 + rows, c0:c0 + cols] = band
            used.append(url)
            print('read', url.rsplit('/', 1)[-1], rows, cols, 'valid', int(np.isfinite(band).sum()), flush=True)
    np.savez_compressed(out, height=canvas, x0=X0, y1=Y1, res=RES, epsg=32644, tiles=np.array(used))
    print('saved', out, canvas.shape)


if __name__ == '__main__':
    main(sys.argv[1])
