"""Population density for the Control Room: Meta High Resolution Population Density (HRSL), cut to the study area.

Usage: python -I build_population.py public/data/population

Reads Meta's "general" population raster (about 30 m cells, people per cell, CC BY 4.0, Meta Data for Good and CIESIN
Columbia University) straight from its public cloud-optimised files, so only the study area is downloaded (a few MB).
Writes vizag-pop.json (the box, the grid size, the total, the source) and vizag-pop.bin (uint16 little-endian,
people per cell x 16, rows north to south).

HRSL is modelled from satellite-detected buildings and census totals, not counted house by house: it is good for
density at the scale of streets and wards, and says nothing about the individual building.
"""
import json
import sys
from pathlib import Path

import numpy as np
import rasterio
from rasterio.windows import from_bounds

URL = '/vsicurl/https://dataforgood-fb-data.s3.amazonaws.com/hrsl-cogs/hrsl_general/hrsl_general-latest.vrt'
WEST, SOUTH, EAST, NORTH = 83.14, 17.60, 83.46, 17.94
SCALE = 16


def main(out_dir):
    out = Path(out_dir)
    out.mkdir(parents=True, exist_ok=True)
    with rasterio.Env(GDAL_HTTP_TIMEOUT=120, GDAL_DISABLE_READDIR_ON_OPEN='EMPTY_DIR', CPL_VSIL_CURL_ALLOWED_EXTENSIONS='.vrt,.tif'):
        with rasterio.open(URL) as ds:
            w = from_bounds(WEST, SOUTH, EAST, NORTH, ds.transform).round_offsets().round_lengths()
            a = ds.read(1, window=w)
            t = ds.window_transform(w)
            tags = ds.tags()
    a = np.nan_to_num(a, nan=0.0)
    a[a < 0] = 0
    q = np.minimum(np.rint(a * SCALE), 65535).astype('<u2')
    (out / 'vizag-pop.bin').write_bytes(q.tobytes())
    meta = {
        'source': 'Meta High Resolution Population Density Maps (HRSL, general population), CC BY 4.0, Meta Data for Good and CIESIN Columbia University',
        'url': 'https://dataforgood.facebook.com/dfg/tools/high-resolution-population-density-maps',
        'west': t.c, 'north': t.f, 'east': t.c + t.a * w.width, 'south': t.f + t.e * w.height,
        'width': int(w.width), 'height': int(w.height), 'scale': SCALE,
        'total': round(float(a.sum())), 'populatedCells': int((a > 0).sum()), 'maxPerCell': round(float(a.max()), 1),
        'tags': {k: v for k, v in tags.items() if k.lower() in ('datatype', 'year', 'date', 'description')},
    }
    (out / 'vizag-pop.json').write_text(json.dumps(meta, indent=1))
    print(json.dumps(meta, indent=1))


if __name__ == '__main__':
    main(sys.argv[1])
