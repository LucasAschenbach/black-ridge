"""Measure cloth strain on the shipped, quantized mesh across recorded poses."""
# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy", "scipy", "pillow", "trimesh", "rtree"]
# ///
from pathlib import Path
import re
import sys

import numpy as np
from scipy.spatial import cKDTree
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components
from trimesh import Trimesh
from trimesh.proximity import closest_point

from glb import Glb
from paths import outfit_dir
from skin import K, poses


# Percentile and maximum allowed deformed / rest edge length by region.
STRETCH = {"sleeve": (1.80, 3.0), "armhole": (2.00, 3.0),
           "seat": (2.12, 3.25), "knees": (2.12, 3.25)}


def cloth_edges(vertices, faces):
    # Reconnect UV seams by position. The shirt runs between the wrists,
    # unlike the armour and pockets, which would bias this measurement.
    _, weld = np.unique(vertices.round(6), axis=0, return_inverse=True)
    weld = weld.ravel()
    edges = np.vstack([faces[:, [a, b]] for a, b in ((0, 1), (1, 2), (2, 0))])
    i, j = weld[edges].T
    graph = coo_matrix((np.ones(len(i)), (i, j)), shape=(weld.max()+1,)*2)
    labels = connected_components(graph, directed=False)[1][weld]
    spans = np.zeros((labels.max()+1, 2))
    np.maximum.at(spans[:, 0], labels, vertices[:, 0])
    np.maximum.at(spans[:, 1], labels, -vertices[:, 0])
    shirt = np.argmax(spans.min(axis=1))
    if spans[shirt].min() < .6:
        raise ValueError("Cannot identify a continuous shirt between the wrists")
    # The arm badges, zipped pockets and armour are separate pieces.
    # Measure their drift with respect to the same point on the original
    # sleeve, even if a different fold moves underneath in a later pose.
    # Select whole connected components with a centre on the upper arm.
    centres = np.column_stack([np.bincount(labels, weights=ax) for ax in vertices.T])
    centres /= np.bincount(labels)[:, None]
    cx, cy, _ = centres.T
    panels = (abs(cx) > .235) & (abs(cx) < .465) & (cy > 1.24) & (cy < 1.535)
    panel_ids = np.flatnonzero(panels[labels])
    sleeve = np.flatnonzero(labels == shirt)
    _, match = cKDTree(vertices[sleeve]).query(vertices[panel_ids])
    anchors = np.column_stack([panel_ids, sleeve[match]])
    if len(panel_ids) < 200 or not np.any(panels & (cx > 0)) or not np.any(panels & (cx < 0)):
        raise ValueError("Cannot identify panels on both sleeves")
    # Only the main trouser panel joins both calves to the waist.
    low = np.full(len(spans), np.inf)
    high = np.full(len(spans), -np.inf)
    np.minimum.at(low, labels, vertices[:, 1])
    np.maximum.at(high, labels, vertices[:, 1])
    pants = np.flatnonzero((low < .266) & (high > .887) & (spans.min(axis=1) > .135))
    if len(pants) != 1:
        raise ValueError("Cannot identify a continuous trouser panel")
    which = labels[edges[:, 0]]
    edges = np.unique(np.sort(edges[(which == shirt) | (which == pants[0])], axis=1), axis=0)
    x = abs(vertices[edges, 0].mean(axis=1))
    y = vertices[edges, 1].mean(axis=1)
    # Tiny triangles give unstable ratios after quantization. Sample the
    # axilla separately so that the broad outer sleeve cannot hide tears.
    length = np.linalg.norm(vertices[edges[:, 0]] - vertices[edges[:, 1]], axis=1)
    top = (labels[edges[:, 0]] == shirt) & (length > .004)
    legs = (labels[edges[:, 0]] == pants[0]) & (length > .004)
    return anchors.T, faces[labels[faces[:, 0]] == shirt], {
        "sleeve": edges[top & (x > .285) & (x < .430)],
        "armhole": edges[top & (x >= .14) & (x <= .285) & (y > 1.17) & (y < 1.38)],
        "seat": edges[legs & (x < .18) & (y > .63) & (y < .93)],
        "knees": edges[legs & (x > .028) & (y > .34) & (y < .63)],
    }


def check(path, samples):
    glb = Glb(path)
    body = glb.j['meshes'][0]['primitives'][0]
    attr = {k: glb.acc(i) for k, i in body['attributes'].items()}
    faces = glb.acc(body['indices']).reshape(-1, 3)
    v = attr['POSITION'] * (K / 1e6)
    if faces.max() >= len(v) or not all(np.isfinite(a).all() for a in attr.values()):
        raise ValueError(f"{path}: invalid uniform geometry")
    uv = attr['TEXCOORD_0']
    if uv.min() < 0 or uv.max() > 1:
        raise ValueError(f"{path}: uniform UVs outside the baked atlas")
    weights = attr['WEIGHTS_0']
    np.testing.assert_allclose(weights.sum(axis=1), 1, atol=1/255)
    joints = glb.j['skins'][0]['joints']
    bones = [re.sub(r'_0\d+$', '', glb.j['nodes'][j]['name']).replace('mixamorig:', '') for j in joints]
    (panel, anchor), shirt, regions = cloth_edges(v, faces)
    offset = np.linalg.norm(v[panel] - v[anchor], axis=1)
    # A patch can travel parallel to a fold and get further from its
    # original vertex without ever lifting off the fabric. Also measure
    # distance to the closest point on the moving triangles themselves.
    # Subtract each point's rest distance to allow for padding thickness.
    def clearance(points):
        cloth = Trimesh(points, shirt, process=False)
        return closest_point(cloth, points[panel])[1]

    thickness = clearance(v)
    slip, lift = [], []
    if any(not len(e) for e in regions.values()):
        raise ValueError(f"{path}: missing cloth samples")
    a, b = np.concatenate(list(regions.values())).T
    rest = np.linalg.norm(v[a] - v[b], axis=1)
    points = np.c_[v, np.ones(len(v))]
    ratios = []
    # Legacy pouch joints have no recorded transforms. Ensure that no
    # sampled vertex actually uses one before filling unused slots.
    vertices = np.unique(np.concatenate([a, b, panel, shirt.ravel()]))
    used = np.unique(attr['JOINTS_0'][vertices][weights[vertices] > 0])
    for name, pose in samples.items():
        missing = {bones[j] for j in used} - pose.keys()
        if missing:
            raise ValueError(f"{path}: missing cloth transforms in {name}: {missing}")
        matrices = np.stack([pose.get(bone, np.eye(4))[:3] for bone in bones])
        deform = matrices[attr['JOINTS_0']]
        p = np.einsum('vbij,vj,vb->vi', deform, points, weights)
        ratios.append(np.linalg.norm(p[a] - p[b], axis=1) / rest)
        slip.append((np.linalg.norm(p[panel] - p[anchor], axis=1) - offset) * 1000)
        lift.append((clearance(p) - thickness) * 1000)
    start = 0
    failed = []
    for region, edges in regions.items():
        local = np.asarray(ratios)[:, start:start+len(edges)]
        start += len(edges)
        worst = local.max()
        p99 = np.percentile(local, 99)
        pose_name = list(samples)[np.argmax(local.max(axis=1))]
        print(f"{Path(path).stem} {region}   {len(samples)} poses   {len(edges)} edges   "
              f"p99 {p99:.2f}×   peak {worst:.2f}× ({pose_name})")
        target, ceiling = STRETCH[region]
        if p99 > target or worst > ceiling:
            failed.append(f"{Path(path).stem} {region}")
    for metric, series, limit, ceiling in [
        ("anchor drift", slip, 8, 15),
        ("panel lift", lift, 2, 5),
    ]:
        drift = np.asarray(series)
        peak = drift.max()
        p99 = np.percentile(drift, 99)
        pose_name = list(samples)[np.argmax(drift.max(axis=1))]
        print(f"{Path(path).stem} {metric}   {len(samples)} poses   "
              f"{len(offset)} anchors   p99 {p99:.1f} mm   peak {peak:.1f} mm ({pose_name})")
        if not (p99 <= limit and peak <= ceiling):
            failed.append(f"{Path(path).stem} {metric}")
    return failed


if __name__ == '__main__':
    samples = poses()
    paths = sys.argv[1:] or [outfit_dir(op) / f'{op}.glb'
                             for op in ('rook', 'gray', 'vale', 'flint', 'flux')]
    failures = [region for path in paths for region in check(path, samples)]
    if failures:
        sys.exit("Excessive stretch or separation at " + ", ".join(failures))
