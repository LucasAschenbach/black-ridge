"""Small, independent eyelid and eye keys for the two supplied SWAT heads."""

import numpy as np
from hood import connected_groups


def fade(x, a, b):
    u = np.clip((x - a) / (b - a), 0, 1)
    return u * u * (3 - 2 * u)


def facial_keys(data, positions, rest, scale):
    # Work in head-local millimetres. Connectivity distinguishes the lens,
    # iris, lid and hood even where they share a material or split at UV seams.
    unit = np.linalg.norm(rest["Head"] - rest["LeftFoot"]) / 1500
    p = (positions - rest["Head"]) / unit
    classic = "face" in data["materials"]
    pick = ["face", "eyes"] if classic else ["HeadGear.001", "Eyelashes.001"]
    faces = data["triangles"][np.isin(data["materials"], pick)]
    parts = connected_groups(p, faces)
    # The face spans both sockets and is entirely forward of the ears.
    head = next(
        v
        for v in parts
        if p[v, 2].min() > 30 and np.ptp(p[v, 0]) > 112 and len(v) > 900
    )
    eyes = [
        v
        for v in parts
        if p[v, 2].min() > 43
        and len(v) > 200
        and 56 < p[v, 1].min() < 104
        and 27 < np.ptp(p[v, 0]) < 36
        and 28 < np.ptp(p[v, 1]) < 36
    ]
    assert len(eyes) == (4 if classic else 2), "Unknown operator eye topology"
    lashes = np.unique(data["triangles"][data["materials"] == "Eyelashes.001"])
    shade = np.ones_like(p)
    blink, right, up = np.zeros((3, *p.shape))
    for side in (-1, 1):
        rings = [v for v in eyes if np.mean(p[v, 0]) * side > 0]
        globe = np.concatenate(rings)
        iris = p[min(rings, key=lambda ids: p[ids, 2].max())]
        cx, cy, _ = (iris.min(0) + iris.max(0)) / 2
        cz = iris[:, 2].max() - (14.7 if classic else 16.9)
        x, y, z = (p[globe] - [cx, cy, cz]).T
        # First derivatives of a small rotation about the globe. This keeps
        # the gaze axes independent and the cornea and iris exactly together.
        right[globe, 0], right[globe, 2] = z * 0.14, -x * 0.14
        up[globe, 1], up[globe, 2] = z * 0.14, -y * 0.14
        blink[globe, 2] = -1.7
        # A narrow shadow from the upper lid, carried by the ocular surface.
        # Let both suits retain the source iris pattern in different tones.
        pigment = np.array([0.78, 0.74, 0.72] if classic else [1, 0.60, 0.29])
        radius = np.hypot(x, y + 1.5)
        shade[globe] *= 1 + (pigment - 1) * (1 - fade(radius, 5.1, 8.8))[:, None]
        shade[globe] *= (1 - 0.43 * fade(y, 0.44, 5.2))[:, None]
        # The lid rolls over the globe. The upper lid travels farther than
        # the lower lid. Fall off toward both canthi and the eyebrow.
        for vertices, lash in [(np.asarray(head), False), (lashes, True)]:
            if not len(vertices):
                continue
            x, y, z = (p[vertices] - [cx, cy, cz]).T
            x = x * side
            middle = -3.1 + 0.055 * x + 0.009 * x * x
            span = np.maximum(0, 1 - (x / 16.5) ** 2) ** 0.45
            dy = y - middle
            edge = np.where(dy > 0, 7.4, 3.8) * span
            w = (
                (1 - fade(np.abs(dy), edge, edge + 7))
                * fade(z, 3, 8)
                * (1 - fade(abs(x), 11.5, 17.4))
            )
            if lash:
                w = 1 - fade(np.abs(x), 13.5, 20.8)
            if not lash and classic:
                upper = fade(y, -1.7, -0.9) * (1 - fade(y, 1.9, 4.7))
                lower = fade(y, -8.7, -6.8) * (1 - fade(y, -5.5, -4))
                shade[vertices] *= (1 - (0.46 * upper + 0.22 * lower) * w)[:, None]
            blink[vertices, 1] -= dy * w
            blink[vertices, 2] += np.where(dy > 0, 0.93, 0.35) * w
    return (
        shade,
        {
            name: key * unit * scale
            for name, key in zip(["Blink", "GazeRight", "GazeUp"], [blink, right, up])
        },
        np.asarray(head),
    )
