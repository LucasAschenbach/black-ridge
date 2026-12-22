"""Fit the open lower edge of the remastered balaclava beneath the jacket."""

from collections import Counter

import numpy as np


def connected_groups(points, triangles):
    """Treat coincident UV-seam vertices as a single vertex for connectivity."""
    parent = np.arange(len(points))

    def root(i):
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    for a, b, c in triangles:
        parent[root(a)] = parent[root(b)] = root(c)
    welded = {}
    vertices = np.unique(triangles)
    for v in vertices:
        key = tuple(np.round(points[v], 5))
        parent[root(v)] = root(welded.setdefault(key, v))
    groups = {}
    for v in vertices:
        groups.setdefault(root(v), []).append(v)
    return list(groups.values())


def fit_hood(data, head, basis):
    triangles = data["triangles"]
    headgear = data["materials"] == "HeadGear.001"
    if not headgear.any():
        return
    positions = data["positions"] @ basis.T
    local = positions - head
    parts = connected_groups(positions, triangles[headgear])
    hood = next(
        ids
        for ids in parts
        if local[ids, 1].min() < -0.10 and local[ids, 1].max() > 0.22
    )
    hood_faces = np.isin(triangles[:, 0], hood)
    # The original throat has several narrow overlapping folds. Keep the
    # whole face aperture and chin, and use the exact cut edge for the join.
    throat = hood_faces & (local[triangles, 1].mean(1) < -0.018)
    kept = triangles[hood_faces & ~throat]
    weld = {tuple(np.round(positions[v], 6)): v for v in hood}
    original = {v: weld[tuple(np.round(positions[v], 6))] for v in hood}
    edges = [
        (original[a], original[b])
        for tri in kept
        for a, b in zip(tri, np.roll(tri, -1))
    ]
    counts = Counter(tuple(sorted(edge)) for edge in edges)
    rim = {
        a: b for a, b in edges if counts[tuple(sorted((a, b)))] == 1 and local[a, 1] < 0
    }
    order = [next(iter(rim))]
    while rim[order[-1]] != order[0]:
        order.append(rim[order[-1]])
    assert len(order) == len(rim) and len(rim) >= 24
    rim_points = local[order]
    n = len(order)
    # Even spacing below the original edge prevents the chin's sculpted darts
    # from pinching the fabric lower down. Curve the grain around the throat.
    angles = np.unwrap(np.arctan2(rim_points[:, 0] + 0.006, rim_points[:, 2] + 0.012))
    step = np.sign(angles[-1] - angles[0]) * np.arange(n) * 2 * np.pi / n
    angle = step + np.mean(angles - step)
    vertices = [rim_points]
    joints = [data["joints"][order]]
    weights = [data["weights"][order]]
    names = list(data["names"])
    neck = names.index("mixamorig:Neck")
    chest = names.index("mixamorig:Spine1")
    rows = 12
    for row in range(1, rows + 1):
        t = row / rows
        y = rim_points[:, 1] * (1 - t) - 0.166 * t
        # A pair of shallow diagonal creases where the knit collects above
        # the collar. The ribbing comes from the source cloth normal map.
        ripple = (
            0.0026
            * np.cos(2 * np.pi * (t * 2.35) + 0.62 * np.sin(angle - 0.3))
            * np.sin(np.pi * t)
        )
        x = -0.006 + (0.067 + 0.009 * t + ripple) * np.sin(angle)
        z = -0.017 - 0.005 * t + (0.074 + 0.007 * t + ripple) * np.cos(angle)
        ring = np.column_stack((x, y, z))
        transition = min(t / 0.33, 1)
        ring[:, [0, 2]] = (1 - transition) * rim_points[:, [0, 2]] + transition * ring[
            :, [0, 2]
        ]
        vertices.append(ring)
        # Match every weight at the attachment and let the hem move with the
        # chest inside the collar. Source has one long chest joint.
        row_joints = np.zeros((n, 4), dtype=int)
        row_weights = np.zeros((n, 4))
        for i, v in enumerate(order):
            chest_share = np.clip((t - 0.45) / 0.55, 0, 1) * 0.86
            inherited = 1 - min(t / 0.54, 1)
            blend = Counter()
            for j, w in zip(data["joints"][v], data["weights"][v]):
                blend[j] += w * inherited
            blend[neck] += (1 - inherited) * (1 - chest_share)
            blend[chest] += (1 - inherited) * chest_share
            for slot, (j, w) in enumerate(blend.most_common(4)):
                row_joints[i, slot], row_weights[i, slot] = j, w
        joints.append(row_joints)
        weights.append(row_weights)

    strip = np.asarray(vertices).reshape(-1, 3) + head
    faces, uvs = [], []
    for row in range(rows):
        for i in range(n):
            a, b = row * n + i, row * n + (i + 1) % n
            faces += [(b, a, a + n), (b, a + n, b + n)]
            u0, u1 = 6 * i / n, 6 * (i + 1) / n
            v0, v1 = 1.8 * row / rows, 1.8 * (row + 1) / rows
            uvs += [(u1, v0), (u0, v0), (u0, v1), (u1, v0), (u0, v1), (u1, v1)]
    faces = np.array(faces)
    face_normals = np.cross(
        strip[faces[:, 1]] - strip[faces[:, 0]], strip[faces[:, 2]] - strip[faces[:, 0]]
    )
    normals = np.zeros_like(strip)
    for col in faces.T:
        np.add.at(normals, col, face_normals)
    normals /= np.maximum(1e-14, np.linalg.norm(normals, axis=1, keepdims=True))
    corner_mask = np.repeat(~throat, 3)
    materials = data["materials"].astype(object)
    materials[hood_faces] = "Balaclava"
    data["materials"] = np.concatenate(
        (materials[~throat], np.repeat("Neck knit", len(faces)))
    ).astype(str)
    data["triangles"] = np.vstack((triangles[~throat], len(positions) + faces))
    data["positions"] = np.vstack((data["positions"], strip @ basis))
    data["joints"] = np.vstack((data["joints"], np.vstack(joints)))
    data["weights"] = np.vstack((data["weights"], np.vstack(weights)))
    data["uv"] = np.vstack((data["uv"][corner_mask], uvs))
    data["normals"] = np.vstack(
        (data["normals"][corner_mask], normals[faces.ravel()] @ basis)
    )
