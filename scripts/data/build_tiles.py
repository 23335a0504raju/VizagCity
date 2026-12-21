"""Write the merged Vizag buildings as a 3D Tiles tileset (b3dm + glTF 2.0).

Input:  the .npz written by build_buildings.py
Output: <out_dir>/tileset.json, <out_dir>/l1/*.b3dm (large buildings, seen from afar),
        <out_dir>/l2/*.b3dm (every building, ~1.1 km cells)

Each building is a flat-roofed extrusion: walls from 4 m below the ground estimate to
ground + height, roof triangulated with earcut (holes kept). Buildings of PARAPET_MIN_HEIGHT
or more get a parapet: the roof sits PARAPET m below the top of the walls, with inward-facing
walls round its edge. Every vertex carries _FACADE (uint16 x2), the facade grid the app draws
windows and floor lines from (see FACADE_* below and src/geo/sources/buildings.ts). Geometry is Draco-compressed
(KHR_draco_mesh_compression). Each building is a feature with these batch-table properties:
  height        metres above ground
  heightSource  osm-height | osm-levels | google-2.5d | default
  footprint     osm | microsoft | google
  osmId         e.g. w123456 (OSM footprints only)
  name          OSM name, if any
  use           generic | residential | commercial | industrial | civic | religious
                (only with the optional uses.npy from classify_buildings.py)
  replaced      1 where a landmark model stands in for the footprint, else 0 (only in tiles that hold one)
                (only with the optional replaced.npy from build_landmarks.py; the app hides these)

Usage: python build_tiles.py <buildings.npz> <out_dir> [uses.npy] [replaced.npy]
"""
import json
import math
import os
import struct
import sys

import DracoPy
import mapbox_earcut
import numpy as np

SRC_NAMES = ['osm-height', 'osm-levels', 'google-2.5d', 'default']
FOOT_NAMES = ['osm', 'microsoft', 'google']
USE_NAMES = ['generic', 'residential', 'commercial', 'industrial', 'civic', 'religious']
L1_DEG = 0.05
L2_DEG = 0.01
BURY = 4.0  # walls start below the ground estimate, so buildings never float where terrains differ by a few metres
FLOOR_MARGIN = 1.0  # ...or, on a slope, this far below the lowest terrain under the footprint (`ground_lo`), if that is deeper
STOREY = 3.2  # nominal storey height (m); a building's height is split into a whole number of storeys
BAY = 3.4  # nominal window bay width (m); each wall is split into a whole number of bays
MIN_BAY_WALL = 2.2  # walls shorter than this get no windows
PARAPET = 0.8  # roof drop below the wall tops (m)
# Only tall buildings get one: a parapet adds a wall per edge, and on every building of two storeys it added 25 % to the tiles.
PARAPET_MIN_HEIGHT = 15.0
# _FACADE = (bays along the wall x FACADE_U, (storeys above ground + FACADE_V0) x FACADE_V);
# FACADE_FLAT in x marks roofs and parapet insides (no windows).
FACADE_U = 64
FACADE_V = 256
FACADE_V0 = 4
FACADE_FLAT = 65535
# Industrial buildings (use 'industrial') are marked in the same attribute, since the shader can't read the `use` text:
# wall x gets + FACADE_IND (so bays are capped at 480) and a roof's x is FACADE_IND_ROOF instead of FACADE_FLAT.
FACADE_IND = 32768
FACADE_IND_ROOF = 65400
IND_MAX_BAYS = 480

A = 6378137.0
E2 = 6.69437999014e-3


def ecef(lon, lat, h):
    lo, la = np.radians(lon), np.radians(lat)
    n = A / np.sqrt(1 - E2 * np.sin(la) ** 2)
    return np.stack([(n + h) * np.cos(la) * np.cos(lo), (n + h) * np.cos(la) * np.sin(lo), (n * (1 - E2) + h) * np.sin(la)], axis=-1)


def up(lon, lat):
    lo, la = math.radians(lon), math.radians(lat)
    return np.array([math.cos(la) * math.cos(lo), math.cos(la) * math.sin(lo), math.sin(la)])


def signed_area(r):
    x, y = r[:, 0], r[:, 1]
    return 0.5 * np.sum(x[:-1] * y[1:] - x[1:] * y[:-1])


def building_mesh(rings, ground, height, bottom=None, industrial=False):
    """Return (positions ECEF Nx3, normals Nx3, facade Nx2 uint16, triangle indices) for one building."""
    lon0, lat0 = rings[0][:, 0].mean(), rings[0][:, 1].mean()
    k = math.cos(math.radians(lat0))
    top = ground + height
    bottom = ground - BURY if bottom is None else bottom
    parapet = height >= PARAPET_MIN_HEIGHT
    roof_h = top - PARAPET if parapet else top
    storeys = max(1, round(height / STOREY))
    storey = height / storeys
    u = up(lon0, lat0)
    pos, nor, fac, idx = [], [], [], []
    n0 = 0

    def fv(h):  # facade v of an absolute height
        return int(round((max((h - ground) / storey, -FACADE_V0 + 0.01) + FACADE_V0) * FACADE_V))

    # Roof: earcut over all rings (exterior first, closing point dropped).
    flat = [r[:-1] for r in rings]
    pts2 = np.concatenate([np.column_stack([(r[:, 0] - lon0) * k, r[:, 1] - lat0]) for r in flat])
    ends = np.cumsum([len(r) for r in flat]).astype(np.uint32)
    tri = mapbox_earcut.triangulate_float64(pts2, ends)
    allpts = np.concatenate(flat)
    roof = ecef(allpts[:, 0], allpts[:, 1], np.full(len(allpts), roof_h))
    # earcut winding depends on input; make roof triangles face up.
    t = tri.reshape(-1, 3)
    if len(t):
        a, b, c = roof[t[0, 0]], roof[t[0, 1]], roof[t[0, 2]]
        if np.dot(np.cross(b - a, c - a), u) < 0:
            t = t[:, [0, 2, 1]]
    pos.append(roof)
    nor.append(np.repeat(u[None, :], len(roof), axis=0))
    fac.append(np.tile([FACADE_IND_ROOF if industrial else FACADE_FLAT, fv(roof_h)], (len(roof), 1)))
    idx.append(t.reshape(-1) + n0)
    n0 += len(roof)
    vb, vt, vr = fv(bottom), fv(top), fv(roof_h)
    # Walls: exterior counter-clockwise, holes clockwise, so outward = edge x up.
    for ri, r in enumerate(rings):
        ccw = signed_area(np.column_stack([(r[:, 0] - lon0) * k, r[:, 1]])) > 0
        if (ri == 0) != ccw:
            r = r[::-1]
        lo, la = r[:, 0], r[:, 1]
        topp = ecef(lo, la, np.full(len(r), top))
        botp = ecef(lo, la, np.full(len(r), bottom))
        roofp = ecef(lo, la, np.full(len(r), roof_h)) if parapet else None
        for j in range(len(r) - 1):
            p0, p1, p2, p3 = botp[j], botp[j + 1], topp[j + 1], topp[j]
            e = p1 - p0
            nrm = np.cross(e, u)
            ln = np.linalg.norm(nrm)
            if ln < 1e-9:
                continue
            nrm /= ln
            wall = float(np.linalg.norm(e))
            bays = 0 if wall < MIN_BAY_WALL else max(1, round(wall / BAY))
            ue = min(bays, IND_MAX_BAYS if industrial else 1023) * FACADE_U
            x0 = FACADE_IND if industrial else 0
            ue += x0
            pos.append(np.stack([p0, p1, p2, p3]))
            nor.append(np.repeat(nrm[None, :], 4, axis=0))
            fac.append(np.array([[x0, vb], [ue, vb], [ue, vt], [x0, vt]]))
            idx.append(np.array([0, 1, 2, 0, 2, 3]) + n0)
            n0 += 4
            if parapet:
                # Inside face of the parapet: same edge, reversed, facing the roof.
                q0, q1, q2, q3 = roofp[j + 1], roofp[j], topp[j], topp[j + 1]
                pos.append(np.stack([q0, q1, q2, q3]))
                nor.append(np.repeat(-nrm[None, :], 4, axis=0))
                fac.append(np.array([[FACADE_FLAT, vr], [FACADE_FLAT, vr], [FACADE_FLAT, vt], [FACADE_FLAT, vt]]))
                idx.append(np.array([0, 1, 2, 0, 2, 3]) + n0)
                n0 += 4
    return np.concatenate(pos), np.concatenate(nor), np.concatenate(fac).astype(np.uint16), np.concatenate(idx)


def pad(b, n=8, fill=b' '):
    return b + fill * ((n - len(b) % n) % n)


def make_glb(pos, nor, fac, bid, idx):
    """pos: positions relative to RTC centre in Cesium's frame (z-up ECEF offset).

    The mesh is one KHR_draco_mesh_compression primitive. Positions are snapped to a
    uint16 grid first and Draco quantises on that same grid (16 bits, step 1), so
    compressing adds no position error; the node matrix scales the grid back to metres.
    """
    # glTF is y-up; Cesium rotates y-up to z-up, so store (X, Z, -Y).
    p = np.column_stack([pos[:, 0], pos[:, 2], -pos[:, 1]])
    n = np.column_stack([nor[:, 0], nor[:, 2], -nor[:, 1]])
    pmin, pmax = p.min(axis=0), p.max(axis=0)
    # One scale for all axes: a non-uniform node scale would skew the normals
    # (they are transformed by the inverse transpose of the node matrix).
    ext = max(float((pmax - pmin).max()), 1e-6)
    q = np.round((p - pmin) / ext * 65535)
    assert bid.max() < 65536, 'a tile holds more than 65536 buildings'
    draco = DracoPy.encode(
        q.astype(np.float32), idx.reshape(-1, 3).astype(np.uint32),
        quantization_bits=16, quantization_range=65535, quantization_origin=[0, 0, 0],
        compression_level=7, normals=n.astype(float), normal_quantization_bits=10,
        generic_attributes={2: bid.reshape(-1, 1).astype(np.uint16), 3: fac.astype(np.uint16)})
    # Draco merges identical points and may drop degenerate triangles: take the counts from the result.
    mesh = DracoPy.decode(draco)
    n_pts, n_idx = len(mesh.points), mesh.faces.size
    ids = {a['attribute_type']: a['unique_id'] for a in mesh.attributes if a['attribute_type'] != 4}  # 0 position, 1 normal
    assert {a['unique_id'] for a in mesh.attributes if a['attribute_type'] == 4} == {2, 3}  # generic: 2 batch id, 3 facade
    blob = pad(draco, 4, b'\0')
    gltf = {
        'asset': {'version': '2.0', 'generator': 'vizag-3d build_tiles.py'},
        'extensionsUsed': ['KHR_draco_mesh_compression'],
        'extensionsRequired': ['KHR_draco_mesh_compression'],
        'scene': 0, 'scenes': [{'nodes': [0]}],
        'nodes': [{'mesh': 0, 'translation': pmin.tolist(), 'scale': [ext / 65535] * 3}],
        'meshes': [{'primitives': [{
            'attributes': {'POSITION': 0, 'NORMAL': 1, '_BATCHID': 2, '_FACADE': 3}, 'indices': 4, 'material': 0, 'mode': 4,
            'extensions': {'KHR_draco_mesh_compression': {
                'bufferView': 0, 'attributes': {'POSITION': ids[0], 'NORMAL': ids[1], '_BATCHID': 2, '_FACADE': 3}}},
        }]}],
        'materials': [{'pbrMetallicRoughness': {'baseColorFactor': [1, 1, 1, 1], 'metallicFactor': 0, 'roughnessFactor': 1}}],
        'buffers': [{'byteLength': len(blob)}],
        'bufferViews': [{'buffer': 0, 'byteOffset': 0, 'byteLength': len(draco)}],
        'accessors': [
            {'componentType': 5126, 'count': n_pts, 'type': 'VEC3',
             'min': mesh.points.min(axis=0).tolist(), 'max': mesh.points.max(axis=0).tolist()},
            {'componentType': 5126, 'count': n_pts, 'type': 'VEC3'},
            {'componentType': 5123, 'count': n_pts, 'type': 'SCALAR'},
            {'componentType': 5123, 'count': n_pts, 'type': 'VEC2'},
            {'componentType': 5125 if n_pts > 65535 else 5123, 'count': n_idx, 'type': 'SCALAR'},
        ],
    }
    js = pad(json.dumps(gltf, separators=(',', ':')).encode(), 4)
    total = 12 + 8 + len(js) + 8 + len(blob)
    return (struct.pack('<4sII', b'glTF', 2, total) + struct.pack('<I4s', len(js), b'JSON') + js
            + struct.pack('<I4s', len(blob), b'BIN\0') + blob)


def make_b3dm(glb, center, batch):
    ft = pad(json.dumps({'BATCH_LENGTH': len(batch['height']), 'RTC_CENTER': center}, separators=(',', ':')).encode(), 8)
    bt = pad(json.dumps(batch, separators=(',', ':'), ensure_ascii=False).encode('utf-8'), 8)
    glb = pad(glb, 8, b'\0')
    total = 28 + len(ft) + len(bt) + len(glb)
    return struct.pack('<4sIIIIII', b'b3dm', 1, total, len(ft), 0, len(bt), 0) + ft + bt + glb


def write_tile(path, sel, data):
    rings_of, ground, height, src, foot, ids, names, uses, replaced, bottoms = data
    pos, nor, fac, bid, idx = [], [], [], [], []
    nv = 0
    for k, i in enumerate(sel):
        p, n, f, t = building_mesh(rings_of(i), float(ground[i]), float(height[i]), float(bottoms[i]),
                                   industrial=uses is not None and USE_NAMES[uses[i]] == 'industrial')
        pos.append(p); nor.append(n); fac.append(f); bid.append(np.full(len(p), k)); idx.append(t + nv)
        nv += len(p)
    pos = np.concatenate(pos)
    center = ((pos.min(axis=0) + pos.max(axis=0)) / 2).round(2)
    glb = make_glb(pos - center, np.concatenate(nor), np.concatenate(fac), np.concatenate(bid), np.concatenate(idx))
    batch = {
        'height': [round(float(height[i]), 1) for i in sel],
        'heightSource': [SRC_NAMES[src[i]] for i in sel],
        'footprint': [FOOT_NAMES[foot[i]] for i in sel],
        'osmId': [str(ids[i]) for i in sel],
        'name': [str(names[i]) for i in sel],
    }
    if uses is not None:
        batch['use'] = [USE_NAMES[uses[i]] for i in sel]
    if replaced is not None and replaced[sel].any():
        # Only tiles that hold a replaced building carry the flag (the others stay byte-identical).
        batch['replaced'] = [int(replaced[i]) for i in sel]
    data_bytes = make_b3dm(glb, center.tolist(), batch)
    with open(path, 'wb') as f:
        f.write(data_bytes)
    return len(data_bytes)


def region(lons, lats, hmin, hmax):
    return [math.radians(min(lons)), math.radians(min(lats)), math.radians(max(lons)), math.radians(max(lats)), float(hmin), float(hmax)]


def main(npz_path, out_dir, uses_path=None, replaced_path=None):
    d = np.load(npz_path)
    ring_counts, ring_lengths, coords = d['ring_counts'], d['ring_lengths'], d['coords']
    ring_start = np.concatenate([[0], np.cumsum(ring_counts)])
    pt_start = np.concatenate([[0], np.cumsum(ring_lengths)])

    def rings_of(i):
        return [coords[pt_start[r]:pt_start[r + 1]] for r in range(ring_start[i], ring_start[i + 1])]

    ground, height, src, foot = d['ground'], d['height'], d['src'], d['foot']
    area, ids, names = d['area'], d['ids'], d['names']
    uses = np.load(uses_path) if uses_path else None
    replaced = np.load(replaced_path) if replaced_path else None
    # Walls reach 4 m below the ground estimate, or down to the lowest terrain under the footprint on a slope.
    bottoms = ground - BURY
    if 'ground_lo' in d.files:
        bottoms = np.minimum(bottoms, d['ground_lo'] - FLOOR_MARGIN)
    data = (rings_of, ground, height, src, foot, ids, names, uses, replaced, bottoms)
    n = len(height)
    cx = np.array([coords[pt_start[ring_start[i]]:pt_start[ring_start[i] + 1]][:-1, 0].mean() for i in range(n)])
    cy = np.array([coords[pt_start[ring_start[i]]:pt_start[ring_start[i] + 1]][:-1, 1].mean() for i in range(n)])
    lo = np.array([coords[pt_start[ring_start[i]]:pt_start[ring_start[i] + 1]][:, 0].min() for i in range(n)])
    hi = np.array([coords[pt_start[ring_start[i]]:pt_start[ring_start[i] + 1]][:, 0].max() for i in range(n)])
    so = np.array([coords[pt_start[ring_start[i]]:pt_start[ring_start[i] + 1]][:, 1].min() for i in range(n)])
    no = np.array([coords[pt_start[ring_start[i]]:pt_start[ring_start[i] + 1]][:, 1].max() for i in range(n)])
    big = (area >= 250) | (height >= 15)

    os.makedirs(f'{out_dir}/l1', exist_ok=True)
    os.makedirs(f'{out_dir}/l2', exist_ok=True)
    w0, s0 = math.floor(cx.min() / L1_DEG) * L1_DEG, math.floor(cy.min() / L1_DEG) * L1_DEG
    l1x = np.floor((cx - w0) / L1_DEG + 1e-9).astype(int)
    l1y = np.floor((cy - s0) / L1_DEG + 1e-9).astype(int)
    l2x = np.floor((cx - w0) / L2_DEG + 1e-9).astype(int)
    l2y = np.floor((cy - s0) / L2_DEG + 1e-9).astype(int)
    per = int(round(L1_DEG / L2_DEG))
    children, total_bytes, total_l1, n_l2 = [], 0, 0, 0
    for gx, gy in sorted(set(zip(l1x.tolist(), l1y.tolist()))):
        in1 = np.where((l1x == gx) & (l1y == gy))[0]
        sub = []
        for sx in range(gx * per, gx * per + per):
            for sy in range(gy * per, gy * per + per):
                sel = in1[(l2x[in1] == sx) & (l2y[in1] == sy)]
                if not len(sel):
                    continue
                name = f'l2/{sx}_{sy}.b3dm'
                total_bytes += write_tile(f'{out_dir}/{name}', sel, data)
                n_l2 += 1
                sub.append({
                    'boundingVolume': {'region': region(
                        [lo[sel].min(), hi[sel].max()], [so[sel].min(), no[sel].max()],
                        float(bottoms[sel].min()), float((ground[sel] + height[sel]).max()))},
                    'geometricError': 0, 'content': {'uri': name},
                })
        coarse = in1[big[in1]]
        node = {
            'boundingVolume': {'region': region([lo[in1].min(), hi[in1].max()], [so[in1].min(), no[in1].max()],
                                                float(bottoms[in1].min()), float((ground[in1] + height[in1]).max()))},
            'geometricError': 60, 'refine': 'REPLACE', 'children': sub,
        }
        if len(coarse):
            name = f'l1/{gx}_{gy}.b3dm'
            total_bytes += write_tile(f'{out_dir}/{name}', coarse, data)
            total_l1 += len(coarse)
            node['content'] = {'uri': name}
        children.append(node)
        print('L1', gx, gy, 'buildings', len(in1), 'coarse', len(coarse), 'L2 tiles', len(sub), flush=True)

    tileset = {
        'asset': {'version': '1.0', 'tilesetVersion': 'vizag-open-buildings-12'},
        'properties': {'height': {'minimum': float(height.min()), 'maximum': float(height.max())}},
        'geometricError': 600,
        'root': {
            'boundingVolume': {'region': region([lo.min(), hi.max()], [so.min(), no.max()], float(bottoms.min()), float((ground + height).max()))},
            'geometricError': 600, 'refine': 'REPLACE', 'children': children,
        },
    }
    with open(f'{out_dir}/tileset.json', 'w', encoding='utf-8') as f:
        json.dump(tileset, f, separators=(',', ':'))
    print('buildings', n, 'coarse', total_l1, 'L1 tiles', len(children), 'L2 tiles', n_l2, 'MB', round(total_bytes / 1e6, 1))


if __name__ == '__main__':
    main(*sys.argv[1:5])
