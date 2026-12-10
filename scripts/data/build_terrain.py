"""Build the open terrain grids for Vizag 3D from Copernicus GLO-30.

Input: Copernicus GLO-30 DEM GeoTIFF tiles (1 arc-second, heights above the
EGM2008 geoid). Download them anonymously from the AWS open data registry:

  https://copernicus-dem-30m.s3.amazonaws.com/Copernicus_DSM_COG_10_N17_00_E083_00_DEM/Copernicus_DSM_COG_10_N17_00_E083_00_DEM.tif
  (also N17_E082, N18_E082 and N18_E083)

Output (public/data/terrain/):
  vizag-dem.json   grid metadata and attribution
  core.bin         Int16 decimetres, ellipsoidal (WGS84) height, 1" grid over the city
  outer.bin        Int16 decimetres, ellipsoidal height, 6" grid over the surroundings

Heights are converted from EGM2008 orthometric to WGS84 ellipsoidal heights
(Cesium works in ellipsoidal heights; the geoid is about -72 m here).

Usage:
  python build_terrain.py <dem_dir> <out_dir>
Requires: numpy, rasterio, pyproj (PROJ network access for the EGM2008 grid).
"""
import json
import os
import sys

import numpy as np
import pyproj
import rasterio
from rasterio.merge import merge
from rasterio.enums import Resampling

GRIDS = {
    # name: (west, south, east, north, arc-seconds per sample)
    'core': (83.14, 17.58, 83.46, 17.88, 1),
    'outer': (82.70, 17.25, 83.90, 18.15, 6),
}


def main(dem_dir: str, out_dir: str) -> None:
    os.makedirs(out_dir, exist_ok=True)
    paths = sorted(os.path.join(dem_dir, f) for f in os.listdir(dem_dir) if f.endswith('_DEM.tif'))
    sources = [rasterio.open(p) for p in paths]
    pyproj.network.set_network_enabled(True)
    to_ellipsoid = pyproj.Transformer.from_crs('EPSG:4326+3855', 'EPSG:4979', always_xy=True)

    meta = {
        'format': 'int16-decimetre-ellipsoidal',
        'source': 'Copernicus GLO-30 DEM (DSM), 2021 release, via AWS Open Data',
        'attribution': 'Contains Copernicus DEM GLO-30 data, © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018, provided under COPERNICUS by the European Union and ESA. All rights reserved.',
        'note': 'Digital surface model: includes buildings and tree canopy. Heights converted from EGM2008 to WGS84 ellipsoid.',
        'grids': {},
    }
    for name, (w, s, e, n, arcsec) in GRIDS.items():
        step = arcsec / 3600.0
        width = int(round((e - w) / step)) + 1
        height = int(round((n - s) / step)) + 1
        mosaic, transform = merge(
            sources,
            bounds=(w - step / 2, s - step / 2, e + step / 2, n + step / 2),
            res=step,
            resampling=Resampling.average if arcsec > 1 else Resampling.nearest,
        )
        grid = mosaic[0][:height, :width].astype(np.float64)
        # Sea and voids: the DEM reports ~0 m over the ocean; keep them at the geoid.
        grid[~np.isfinite(grid)] = 0.0
        grid[grid < -20] = 0.0
        # Geoid undulation on a coarse lattice, bilinearly expanded (it varies < 4 m across the area).
        lons = np.linspace(w, e, 9)
        lats = np.linspace(n, s, 9)
        und = np.array([[to_ellipsoid.transform(lo, la, 0.0)[2] for lo in lons] for la in lats])
        yi = np.linspace(0, 8, height)
        xi = np.linspace(0, 8, width)
        y0 = np.clip(np.floor(yi).astype(int), 0, 7)
        x0 = np.clip(np.floor(xi).astype(int), 0, 7)
        fy = (yi - y0)[:, None]
        fx = (xi - x0)[None, :]
        u = (und[y0][:, x0] * (1 - fy) * (1 - fx) + und[y0 + 1][:, x0] * fy * (1 - fx)
             + und[y0][:, x0 + 1] * (1 - fy) * fx + und[y0 + 1][:, x0 + 1] * fy * fx)
        ell = grid + u
        dm = np.clip(np.round(ell * 10), -32768, 32767).astype('<i2')
        dm.tofile(os.path.join(out_dir, f'{name}.bin'))
        meta['grids'][name] = {
            'west': w, 'south': s, 'east': e, 'north': n,
            'width': width, 'height': height, 'rowOrder': 'north-to-south',
            'file': f'{name}.bin', 'scale': 0.1,
            'minHeight': float(ell.min()), 'maxHeight': float(ell.max()),
            # EGM2008 undulation (ellipsoid minus geoid), 9x9 lattice north-to-south, for showing
            # heights above sea level: orthometric = ellipsoidal - undulation.
            'geoid': [[round(float(v), 3) for v in row] for row in und],
        }
        print(name, width, height, 'ellipsoidal range', round(ell.min(), 1), round(ell.max(), 1), 'undulation', round(und.min(), 2), round(und.max(), 2))
    with open(os.path.join(out_dir, 'vizag-dem.json'), 'w', encoding='utf-8') as f:
        json.dump(meta, f, indent=1)


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
