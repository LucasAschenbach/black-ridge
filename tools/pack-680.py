"""Pack the supplied Model 680 with moving foregrip, bolt and trigger.

Run with Python 3, Assimp 6 and cwebp. The input folder contains source/
and textures/ from the original archive. Only the binary glTF ships.
  python3 tools/pack-680.py UNPACKED_PATH public/view/680.glb
"""

import json
from pathlib import Path
from subprocess import run, PIPE
import struct
import sys
import tempfile

folder, output = map(Path, sys.argv[1:])
with tempfile.TemporaryDirectory() as work:
    p = Path(work)
    run(
        [
            "assimp",
            "export",
            folder / "source/bake3_low.fbx",
            p / "raw.gltf",
            "-fgltf2",
        ],
        check=True,
        stdout=PIPE,
    )
    d = json.loads((p / "raw.gltf").read_text())
    raw = (p / d["buffers"][0]["uri"]).read_bytes()

assert [a["count"] for a in d["accessors"]] == [
    15753,
    15753,
    15753,
    41286,
], "Unexpected source revision"


# Weld coincident UV-seam positions for grouping only. Retain the original
# split normals, tangent orientation and UVs when writing the mesh.
def read(a, fmt):
    b = d["bufferViews"][d["accessors"][a]["bufferView"]]
    return list(
        struct.iter_unpack(
            fmt, raw[b.get("byteOffset", 0) : b.get("byteOffset", 0) + b["byteLength"]]
        )
    )


pos = read(0, "<3f")
normals = read(1, "<3f")
uv = read(2, "<2f")
idx = [x[0] for x in read(3, "<I")]
tris = list(zip(idx[0::3], idx[1::3], idx[2::3]))
group = list(range(len(pos)))


def root(a):
    while group[a] != a:
        group[a] = group[group[a]]
        a = group[a]
    return a


seen = {}
for i, v in enumerate(pos):
    k = tuple(round(x, 3) for x in v)
    group[i] = seen.setdefault(k, i)
for a, b, c in tris:
    group[root(a)] = root(c)
    group[root(b)] = root(c)
components = {}
for t in tris:
    components.setdefault(root(t[0]), []).append(t)
components = sorted(components.values(), key=len, reverse=True)

assert [len(t) for t in components] == [
    2432,
    1940,
    1790,
    1354,
    1184,
    1088,
    686,
    686,
    662,
    416,
    348,
    284,
    218,
    188,
    112,
    100,
    78,
    68,
    68,
    44,
    16,
]
blob = bytearray()
views = []
accessors = []


def view(data, target=None):
    offset = len(blob)
    blob.extend(data)
    blob.extend(b"\0" * (-len(blob) % 4))
    v = {"buffer": 0, "byteOffset": offset, "byteLength": len(data)}
    if target:
        v["target"] = target
    views.append(v)
    return len(views) - 1


def accessor(values, code, typ, target, bounds=False):
    fmt = "<" + code * len(values[0])
    data = b"".join(struct.pack(fmt, *v) for v in values)
    a = {
        "bufferView": view(data, target),
        "componentType": {"f": 5126, "H": 5123}[code],
        "count": len(values),
        "type": typ,
    }
    if bounds:
        a.update(min=[min(x) for x in zip(*values)], max=[max(x) for x in zip(*values)])
    accessors.append(a)
    return len(accessors) - 1


scale = 1.511 / (245.044418 - 53)


def position(v):
    x, y, z = v
    return (
        (z + 4.259) * scale,
        0.128 + (y - 16.67) * scale,
        -1.011 + (245.044418 - x) * scale,
    )


def normal(v):
    x, y, z = v
    return (z, y, -x)


pump_parts = {4, 8, 11, 12, 15, 16, 19, 20}


def mesh(name, select, pivot=(0, 0, 0)):
    indices = [i for c in select for t in components[c] for i in t]
    remap = {i: j for j, i in enumerate(dict.fromkeys(indices))}
    return {
        "name": name,
        "primitives": [
            {
                "material": 0,
                "attributes": {
                    "POSITION": accessor(
                        [
                            tuple(a - b for a, b in zip(position(pos[i]), pivot))
                            for i in remap
                        ],
                        "f",
                        "VEC3",
                        34962,
                        True,
                    ),
                    "NORMAL": accessor(
                        [normal(normals[i]) for i in remap], "f", "VEC3", 34962
                    ),
                    "TEXCOORD_0": accessor([uv[i] for i in remap], "f", "VEC2", 34962),
                },
                "indices": accessor(
                    [(remap[i],) for i in indices], "H", "SCALAR", 34963
                ),
            }
        ],
    }


# Island 16 is the bolt visible in the ejection port. The foregrip,
# forend and paired action bars move by the same amount.
pivot = (0, 0.015, 0.498)
meshes = [
    mesh("Receiver", sorted(set(range(len(components))) - pump_parts - {5})),
    mesh("Pump", sorted(pump_parts)),
    mesh("Trigger", [5], pivot),
]


def artwork(role, quality, width):
    # Keep the albedo at source resolution. The metal and roughness have
    # broader features and can share a smaller mip chain.
    png = folder / "textures" / ("bake3_low_01_-_Default_" + role + ".png")
    image = run(
        [
            "cwebp",
            "-quiet",
            "-m",
            "5",
            "-sharp_yuv",
            "-q",
            str(quality),
            "-resize",
            str(width),
            str(width),
            png,
            "-o",
            "-",
        ],
        stdout=PIPE,
        check=True,
    )
    return dict(name=role, bufferView=view(image.stdout), mimeType="image/webp")


images = [
    artwork("BaseColor", 93, 2048),
    artwork("Normal", 95, 1536),
    artwork("OcclusionRoughnessM", 90, 1024),
]
ext = "EXT_texture_webp"
doc = {
    "asset": {"version": "2.0"},
    "extensionsUsed": [ext],
    "extensionsRequired": [ext],
    "scene": 0,
    "scenes": [{"nodes": [0]}],
    "nodes": [
        {"name": "Model680", "children": [1, 2, 3]},
        {"name": "Receiver", "mesh": 0},
        {"name": "Pump", "mesh": 1},
        {"name": "Trigger", "mesh": 2, "translation": pivot},
    ],
    "meshes": meshes,
    "accessors": accessors,
    "bufferViews": views,
    "buffers": [{"byteLength": len(blob)}],
    "images": images,
    "textures": [{"extensions": {ext: {"source": i}}} for i in range(len(images))],
    "materials": [
        {
            "name": "Model 680",
            "normalTexture": {"index": 1},
            "occlusionTexture": {"index": 2},
            "pbrMetallicRoughness": {
                "baseColorTexture": {"index": 0},
                "metallicRoughnessTexture": {"index": 2},
            },
        }
    ],
}
data = json.dumps(doc, separators=(",", ":")).encode()
data += b" " * (-len(data) % 4)
output.write_bytes(
    struct.pack("<4sII", b"glTF", 2, len(data) + len(blob) + 28)
    + struct.pack("<I4s", len(data), b"JSON")
    + data
    + struct.pack("<I4s", len(blob), b"BIN\0")
    + blob
)
print(output, output.stat().st_size)
