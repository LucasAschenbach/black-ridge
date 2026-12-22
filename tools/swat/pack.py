"""Pack an extracted SWAT mesh into the game's existing Mixamo skin.

Usage: python pack.py extracted.npz textures/ public/ridge/suit.glb output.glb
Use --lobby-maps to export the higher-resolution lobby textures without geometry.
Requires numpy, Pillow with WebP support, and clang++ for the short-range contact bake.
"""

import argparse
import io
import json
import re
import struct
import sys
import subprocess
import tempfile
from pathlib import Path

import numpy as np
from PIL import Image, ImageOps

from hood import connected_groups, fit_hood
from expression import facial_keys
from skin import CLASSIC_SIZE, FaceSkin, compact_uv

parser = argparse.ArgumentParser(description=__doc__)
for path in ("source", "texture_dir", "reference", "output"):
    parser.add_argument(path, type=Path)
parser.add_argument("--lobby-maps", action="store_true")
args = parser.parse_args()
source, texture_dir, reference, output = (
    args.source, args.texture_dir, args.reference, args.output
)
data = dict(np.load(source))
with reference.open("rb") as stream:
    stream.seek(12)
    length, kind = struct.unpack("<I4s", stream.read(8))
    assert kind == b"JSON"
    gltf = json.loads(stream.read(length))
    stream.read(8)
    original_blob = stream.read()

skin = gltf["skins"][0]
accessor = gltf["accessors"][skin["inverseBindMatrices"]]
offset = gltf["bufferViews"][accessor["bufferView"]].get(
    "byteOffset", 0
) + accessor.get("byteOffset", 0)
bind = np.frombuffer(original_blob, "<f4", 16 * len(skin["joints"]), offset).reshape(
    -1, 16
)
joint_names = [
    re.sub(r"_0\d+$", "", gltf["nodes"][j]["name"]).removeprefix("mixamorig:")
    for j in skin["joints"]
]
target = dict(
    zip(joint_names, np.linalg.inv(bind.reshape(-1, 4, 4).transpose(0, 2, 1))[:, :3, 3])
)
to_y_up = np.array([[1.0, 0, 0], [0, 0, 1], [0, -1, 0]])
names = [n.removeprefix("mixamorig:") for n in data["names"]]
rest = dict(zip(names, data["heads"] @ to_y_up.T))
scale = np.linalg.norm(target["Head"] - target["LeftFoot"]) / np.linalg.norm(
    rest["Head"] - rest["LeftFoot"]
)


def unit(v):
    return v / np.linalg.norm(v)


def frame(forward, across):
    x = unit(forward)
    y = unit(across - x * (across @ x))
    return np.column_stack((x, y, np.cross(x, y)))


def along(start, end, rotation):
    """Match segment direction and length, preserving the transverse scale."""
    a = rotation @ (rest[end] - rest[start])
    b = target[end] - target[start]
    u, v = unit(a), unit(b)
    x, y, z = np.cross(u, v)
    cross = np.array([[0, -z, y], [z, 0, -x], [-y, x, 0]])
    turn = np.eye(3) + cross + (cross @ cross) / (1 + u @ v)
    stretch = scale * np.eye(3) + (
        np.linalg.norm(b) / np.linalg.norm(a) - scale
    ) * np.outer(u, u)
    return turn @ stretch @ rotation


transforms = {}
for side in ("Left", "Right"):
    for start, end in (
        ("Shoulder", "Arm"),
        ("Arm", "ForeArm"),
        ("ForeArm", "Hand"),
        ("UpLeg", "Leg"),
        ("Leg", "Foot"),
        ("Foot", "ToeBase"),
    ):
        transforms[side + start] = along(side + start, side + end, np.eye(3))
    hand = side + "Hand"

    def palm(j):
        return frame(
            j[hand + "Middle1"] - j[hand], j[hand + "Index1"] - j[hand + "Pinky1"]
        )

    rotation = palm(target) @ palm(rest).T
    transforms[hand] = along(hand, hand + "Middle1", rotation)
    for finger in ("Thumb", "Index", "Middle", "Ring", "Pinky"):
        for segment in range(1, 4):
            start = hand + finger + str(segment)
            end = hand + finger + str(segment + 1)
            # Unweighted terminal bones in the reference can have identity inverse binds.
            if np.linalg.norm(target[end]) > 1:
                transforms[start] = along(start, end, rotation)
            else:
                transforms[start] = transforms[hand + finger + str(segment - 1)]

fit_hood(data, rest["Head"], to_y_up)
positions = data["positions"] @ to_y_up.T
indices = data["joints"].copy()
weights = data["weights"].copy()
weights /= weights.sum(axis=1, keepdims=True)
triangles = data["triangles"]


# Daylight loadout. Fold the optics at the real hinge, leaving the helmet
# shoe, face and headset untouched. The remaster shares one material across
# the whole head, so select complete connected components before retargeting.
def stow_goggles():
    classic = "night vis goggles" in data["materials"]
    selected = triangles[
        data["materials"] == ("night vis goggles" if classic else "HeadGear.001")
    ]
    groups = connected_groups(positions, selected)
    unit_scale = np.linalg.norm(rest["LeftFoot"] - rest["Head"]) / 1500
    local = (positions - rest["Head"]) / unit_scale
    optic = []
    for group in groups:
        x, y, z = local[group].min(0)
        if not classic and z > 205 and y > 168:
            # The thin cross plate belongs to the folding bridge.
            optic.extend(group)
            continue
        if z > (132 if classic else 120) and 75 < y < (158 if classic else 168):
            optic.extend(group)
    assert len(optic) > 1600
    pivot = np.array([0, 176, 156] if classic else [0, 194, 162])
    angle = np.deg2rad(-143 if classic else -139)
    c, s = np.cos(angle), np.sin(angle)
    tilt = np.array([[1, 0, 0], [0, c, -s], [0, s, c]])
    positions[optic] = ((local[optic] - pivot) @ tilt.T + pivot) * unit_scale + rest[
        "Head"
    ]
    return optic, tilt


def fabric_panels():
    """Keep connected fabric pieces together, including across UV islands.

    Both source suits share an atlas between their fatigues, webbing, hard
    armour and hardware. Tag the panels once to dye them at vertex cost.
    """
    panels = np.zeros(len(positions), dtype="<f4")
    mm = (positions - rest["Head"]) * (
        1500 / np.linalg.norm(rest["LeftFoot"] - rest["Head"])
    )
    body = triangles[np.isin(data["materials"], ["Body.001", "uniform"])]
    for group in connected_groups(positions, body):
        x, y, z = mm[group].min(0)
        width, height, depth = np.ptp(mm[group], axis=0)
        if y < -1510 or abs(x + width * 0.5) > 540:
            panel = 0  # boots and gloves
        elif height > 680:
            panel = 1  # jacket and trousers
        elif width > 240 and height > 350:
            panel = 2  # plate carrier
        elif height > 53 or width > 102:
            panel = 3  # pockets, backpack and shoulder straps
        else:
            panel = 0  # hardware
        panels[group] = panel
    assert set(panels) == {0, 1, 2, 3}
    return panels


panels = fabric_panels()
visor, fold = stow_goggles()
target_indices = np.zeros_like(indices, dtype=np.uint8)
deformed = np.zeros_like(positions)
linear = np.zeros((len(positions), 3, 3))
for i, name in enumerate(names):
    verts, slots = np.where((indices == i) & (weights > 0))
    if not len(verts):
        continue
    matrix = transforms.get(name, np.eye(3) * scale)
    target_indices[verts, slots] = joint_names.index(name)
    w = weights[verts, slots]
    deformed[verts] += w[:, None] * (
        (positions[verts] - rest[name]) @ matrix.T + target[name]
    )
    linear[verts] += w[:, None, None] * matrix
# Remastered uses one long chest bone. Share its target joint weights between the
# game's two chest pivots according to rest height, keeping four influences.
if "Spine2" not in rest:
    chest = joint_names.index("Spine1")
    upper = joint_names.index("Spine2")
    for v in np.where(((target_indices == chest) & (weights > 0)).any(axis=1))[0]:
        slot = np.where(target_indices[v] == chest)[0][0]
        blend = np.clip(
            (deformed[v, 1] - target["Spine1"][1])
            / (target["Spine2"][1] - target["Spine1"][1]),
            0,
            1,
        )
        w = weights[v, slot]
        weights[v, slot] = w * (1 - blend)
        all_weights = np.append(weights[v], w * blend)
        order = np.argsort(-all_weights, kind="stable")[:4]
        target_indices[v] = np.append(target_indices[v], upper)[order]
        weights[v] = all_weights[order] / all_weights[order].sum()

linear[visor] = linear[visor] @ fold
normal_xforms = np.linalg.inv(linear).transpose(0, 2, 1)
normals = np.einsum(
    "ijk,ik->ij", normal_xforms[triangles.ravel()], data["normals"] @ to_y_up.T
)
normals /= np.maximum(1e-14, np.linalg.norm(normals, axis=1, keepdims=True))
quantized = np.rint(weights * 255).astype("i2")
quantized[np.arange(len(weights)), weights.argmax(axis=1)] += 255 - quantized.sum(
    axis=1
)
assert quantized.min() >= 0 and quantized.max() <= 255


# Preserve stable, local contact shadows when the actor changes orientation.
# Degenerate corners can disagree across seams, so trace each unique position
# and authored normal once. The sample radius only reaches neighboring gear.
def bake_contact():
    samples, sample_ids = np.unique(
        np.column_stack((triangles.ravel(), normals.round(4))),
        axis=0,
        return_inverse=True,
    )
    fitted = deformed / scale
    queries = np.column_stack((fitted[samples[:, 0].astype(int)], samples[:, 1:]))
    geometry = fitted[triangles].astype("<f4")
    payload = (
        struct.pack("<II", len(triangles), len(samples))
        + geometry.tobytes()
        + queries.astype("<f4").tobytes()
    )
    with tempfile.TemporaryDirectory() as work:
        binary = Path(work) / "contact"
        subprocess.run(
            [
                "clang++",
                "-std=c++17",
                "-O3",
                str(Path(__file__).with_name("contact.cpp")),
                "-o",
                str(binary),
            ],
            check=True,
        )
        result = subprocess.run(
            [binary], input=payload, stdout=subprocess.PIPE, check=True
        )
    return np.frombuffer(result.stdout, dtype="u1")[sample_ids.ravel()]


blob = bytearray()
for key in ("accessors", "bufferViews", "textures", "images", "materials"):
    gltf[key] = []
gltf.pop("samplers", None)
gltf["asset"] = {
    "version": "2.0",
    "generator": "tools/swat/pack.py",
    "extras": {"referenceSkeleton": gltf["asset"].get("extras", {})},
}
gltf["extensionsUsed"] = gltf["extensionsRequired"] = ["EXT_texture_webp"]


def view(raw):
    blob.extend(bytes(-len(blob) % 4))
    gltf["bufferViews"].append(
        dict(buffer=0, byteOffset=len(blob), byteLength=len(raw))
    )
    blob.extend(raw)
    return len(gltf["bufferViews"]) - 1


def accessor_for(arr, component, shape, **extra):
    gltf["accessors"].append(
        dict(
            bufferView=view(arr.tobytes()),
            componentType=component,
            type=shape,
            count=len(arr),
            **extra,
        )
    )
    return len(gltf["accessors"]) - 1


def write_glb():
    blob.extend(bytes(-len(blob) % 4))
    gltf["buffers"] = [dict(byteLength=len(blob))]
    header = json.dumps(gltf, separators=(",", ":")).encode()
    header += b" " * (-len(header) % 4)
    with output.open("wb") as stream:
        stream.write(
            struct.pack(
                "<4sIII4s", b"glTF", 2, 28 + len(header) + len(blob), len(header), b"JSON"
            )
        )
        stream.write(header)
        stream.write(struct.pack("<I4s", len(blob), b"BIN\0"))
        stream.write(blob)


def texture(im, label, quality):
    encoded = io.BytesIO()
    im.save(encoded, "WEBP", quality=quality, method=5)
    gltf["images"].append(
        dict(name=label, bufferView=view(encoded.getvalue()), mimeType="image/webp")
    )
    gltf["textures"].append(
        dict(extensions={"EXT_texture_webp": {"source": len(gltf["images"]) - 1}})
    )
    return {"index": len(gltf["textures"]) - 1}


# Material names and map prefixes in the two supplied archives.
classic = {
    "uniform": ("scp_operator_uniform", 1536),
    "helmet": ("scp_operator_helmet", 1024),
    "pouch": ("scp_operator_pouch", 768),
    "night vis goggles": ("scp_operator_goggles", 768),
    "boots": ("army_boot_boot_lp", 768),
    "mask": ("scp_operator_mask", 768),
    "gloves": ("scp_operator_glove", 768),
    "face": ("swat_face", 512),
    "lambert1.003": ("swat_lambert1.003", 512),
    "eyes": ("blue_eye", 512),
    "patch": ("swat_patch", 512),
}
lobby_size = {
    "uniform": 2560,
    "helmet": 1536,
    "pouch": 1536,
    "Body.001": 2560,
    "HeadGear.001": 2560,
}


def knit_material(name):
    # The lower band uses a flat textile swatch from the upper balaclava,
    # away from its baked-in darts. Reflect the borders for a seamless tile.
    def swatch(suffix):
        with Image.open(texture_dir / ("HeadGear_" + suffix + ".png")) as atlas:
            x, y = round(atlas.width * 140 / 768), round(atlas.height * 457 / 768)
            patch = atlas.convert("RGB").crop((x - 64, y - 64, x + 64, y + 64))
        tile = Image.new("RGB", (256, 256))
        mirror = ImageOps.mirror(patch)
        flipped = ImageOps.flip(patch)
        opposite = ImageOps.flip(mirror)
        if suffix == "Normal_OpenGL":

            def reflect_normal(im, flip_x, flip_y):
                r, g, b = im.split()
                return Image.merge(
                    "RGB",
                    (
                        ImageOps.invert(r) if flip_x else r,
                        ImageOps.invert(g) if flip_y else g,
                        b,
                    ),
                )

            mirror = reflect_normal(mirror, True, False)
            flipped = reflect_normal(flipped, False, True)
            opposite = reflect_normal(opposite, True, True)
        for im, pos in (
            (patch, (0, 0)),
            (mirror, (128, 0)),
            (flipped, (0, 128)),
            (opposite, (128, 128)),
        ):
            tile.paste(im, pos)
        return texture(tile, name + " " + suffix, 91)

    mat = dict(
        name=name,
        pbrMetallicRoughness=dict(
            baseColorTexture=swatch("Base_color"),
            metallicFactor=0,
            roughnessFactor=0.96,
        ),
        normalTexture=dict(swatch("Normal_OpenGL"), scale=0.23),
        extensions={"KHR_materials_specular": {"specularFactor": 0.28}},
    )
    gltf["materials"].append(mat)
    return len(gltf["materials"]) - 1


def material(name):
    if name == "Neck knit":
        return knit_material(name)
    if name == "Balaclava":
        # Reuse the head atlas, with a cloth response distinct from the helmet.
        assert "HeadGear.001" in material_ids
        gear = gltf["materials"][material_ids["HeadGear.001"]]
        mat = dict(
            name=name,
            pbrMetallicRoughness=dict(
                baseColorTexture=gear["pbrMetallicRoughness"]["baseColorTexture"],
                roughnessFactor=0.95,
                metallicFactor=0,
            ),
            normalTexture=dict(gear["normalTexture"], scale=0.32),
            occlusionTexture=gear["occlusionTexture"],
            extensions={"KHR_materials_specular": {"specularFactor": 0.30}},
        )
        gltf["materials"].append(mat)
        return len(gltf["materials"]) - 1
    if name in classic:
        prefix, size = classic[name]
        albedo = prefix + (
            "_BaseColor.jpeg"
            if name not in ("eyes", "patch")
            else ".png"
            if name == "eyes"
            else ".jpeg"
        )
        normal, rough, metal = [
            prefix + "_" + suffix + ".jpeg"
            for suffix in ("Normal", "Roughness", "Metallic")
        ]
        if name == "patch":
            normal = "swat_patch_normal.jpeg"
        ao, emissive = (
            "",
            (
                "scp_operator_goggles_Emissive.jpeg"
                if name == "night vis goggles"
                else ""
            ),
        )
    else:
        prefix = name.split(".")[0]
        size = {"Body": 2048, "HeadGear": 2048, "Eyelashes": 512}[prefix]
        albedo = (
            "eyelashes01.png" if prefix == "Eyelashes" else prefix + "_Base_color.png"
        )
        normal, rough, metal, ao, emissive = [
            prefix + "_" + suffix + ".png"
            for suffix in (
                "Normal_OpenGL",
                "Roughness",
                "Metallic",
                "Mixed_AO",
                "Emissive",
            )
        ]

    if args.lobby_maps:
        size = lobby_size[name]

    def read(file, resolution, mode="RGB"):
        path = texture_dir / file
        if not path.is_file():
            return None
        with Image.open(path) as src:
            image = src.convert(mode)
            if name in ("face", "HeadGear.001"):
                channels = {albedo: "color", normal: "normal", rough: "rough"}
                if file in channels:
                    size = CLASSIC_SIZE if name == "face" else (resolution, resolution)
                    return face_skin.bake(image, channels[file], size)
            return image.resize((resolution, resolution), Image.Resampling.LANCZOS)

    lashes = name.startswith("Eyelashes")
    base = read(albedo, size, "RGBA" if lashes or name == "eyes" else "RGB")
    if base is None:
        raise FileNotFoundError(albedo)
    if lashes:
        # Keep the source hair coverage, including the fine translucent tips.
        base.putalpha(base.getchannel("A").point(lambda a: round(a * 0.74)))
    high_quality = args.lobby_maps or name == "face"
    pbr = dict(
        baseColorTexture=texture(base, name + " color", 95 if high_quality else 88),
        metallicFactor=0,
        roughnessFactor=0.78,
    )
    if name == "face":
        pbr["baseColorFactor"] = [0.8, 0.83, 0.84, 1]
    elif name == "uniform":
        pbr["baseColorFactor"] = [0.91, 0.92, 0.93, 1]
    mat = dict(name=name, pbrMetallicRoughness=pbr)
    if name == "eyes":
        # Transparent UV island on the outer cornea reveals the iris underneath.
        mat.update(alphaMode="MASK", alphaCutoff=0.45)
        pbr["roughnessFactor"] = 0.176
    if lashes:
        mat.update(alphaMode="BLEND", doubleSided=True)
    normal_map = read(normal, size)
    if normal_map:
        if name == "lambert1.003":
            r, g, b = normal_map.split()
            normal_map = Image.merge("RGB", (r, ImageOps.invert(g), b))
        mat["normalTexture"] = texture(
            normal_map, name + " normal", 94 if high_quality else 88
        )
    if args.lobby_maps:
        gltf["materials"].append(mat)
        return len(gltf["materials"]) - 1
    dim = min(size, 768)
    roughness = read(rough, dim, "L")
    if roughness:
        # Keep the dense fabric weave matte even at glancing angles.
        if name == "uniform":
            roughness = roughness.point(lambda r: 101 + 0.585 * r)
        if name in ("gloves", "pouch"):
            roughness = roughness.point(lambda r: 44 + 0.812 * r)
        occlusion = read(ao, dim, "L")
        metallic = read(metal, dim, "L")
        packed = Image.merge(
            "RGB",
            (
                occlusion or Image.new("L", roughness.size, 255),
                roughness,
                metallic or Image.new("L", roughness.size, 0),
            ),
        )
        mr = texture(packed, name + " ORM", 85)
        pbr.update(metallicRoughnessTexture=mr, metallicFactor=1, roughnessFactor=1)
        if occlusion:
            mat["occlusionTexture"] = mr
    emission = read(emissive, min(512, size))
    if emission:
        mat.update(
            emissiveTexture=texture(emission, name + " emission", 83),
            emissiveFactor=[0.025, 0.025, 0.025],
        )
    gltf["materials"].append(mat)
    return len(gltf["materials"]) - 1


def sparse_key(delta):
    # Remastered shares a material across its entire headset. Keep the
    # zero-weight vertices of large primitives out of the binary.
    ids = np.flatnonzero((delta != 0).any(axis=1)).astype("<u2")
    values = delta[ids].astype("<f4")
    gltf["accessors"].append(
        dict(
            componentType=5126,
            count=len(delta),
            type="VEC3",
            min=np.minimum(0, values.min(0)).tolist(),
            max=np.maximum(0, values.max(0)).tolist(),
            sparse=dict(
                count=len(ids),
                indices=dict(bufferView=view(ids.tobytes()), componentType=5123),
                values=dict(bufferView=view(values.tobytes())),
            ),
        )
    )
    return len(gltf["accessors"]) - 1


eye_shade, expressions, head_vertices = facial_keys(data, positions, rest, scale)
face_skin = FaceSkin(data, head_vertices, positions, rest["Head"], texture_dir)
if args.lobby_maps:
    for key in ("nodes", "skins", "meshes", "accessors", "animations"):
        gltf.pop(key, None)
    gltf["scenes"] = [{}]
    gltf["scene"] = 0
    for name in sorted(set(data["materials"]) & lobby_size.keys()):
        material(name)
    write_glb()
    print(f"{output}: {len(gltf['images'])} maps, {output.stat().st_size:,} bytes")
    sys.exit(0)

contact = bake_contact()
face_meshes = []
skin["inverseBindMatrices"] = accessor_for(bind, 5126, "MAT4")
primitives = []
material_ids = {}
if "Neck knit" in data["materials"]:
    gltf["extensionsUsed"] = [*gltf["extensionsUsed"], "KHR_materials_specular"]
for name in sorted(np.unique(data["materials"]), key=lambda n: (n == "Balaclava", n)):
    material_ids[name] = material(str(name))
    used = data["materials"] == name
    # Keep authored corner normals and UV seams. Use shared indexed vertices within each material.
    corners = np.repeat(used, 3)
    records = np.column_stack(
        (
            triangles[used].ravel(),
            data["uv"][corners],
            normals[corners].round(5),
            contact[corners],
        )
    )
    unique, index = np.unique(records, axis=0, return_inverse=True)
    ids = unique[:, 0].astype(int)
    p = deformed[ids].astype("<f4")
    texcoords = unique[:, 1:3]
    if name == "face":
        texcoords = compact_uv(texcoords)
    attrs = dict(
        POSITION=accessor_for(
            p, 5126, "VEC3", min=p.min(0).tolist(), max=p.max(0).tolist()
        ),
        NORMAL=accessor_for(unique[:, 3:6].astype("<f4"), 5126, "VEC3"),
        TEXCOORD_0=accessor_for(texcoords.astype("<f4"), 5126, "VEC2"),
        JOINTS_0=accessor_for(target_indices[ids], 5121, "VEC4"),
        WEIGHTS_0=accessor_for(
            quantized[ids].astype("u1"), 5121, "VEC4", normalized=True
        ),
    )
    if name in ("Body.001", "uniform"):
        attrs["_GARMENT"] = accessor_for(panels[ids], 5126, "SCALAR")
    # Existing painted AO on Remastered is supplemented gently. The eyes and
    # lashes retain their original reflectance under the helmet rim.
    if name != "Eyelashes.001":
        strength = 0 if name == "eyes" else 0.48 if str(name) in classic else 0.22
        shade = np.rint(255 - strength * (255 - unique[:, 6])).astype("u1")
        colors = np.column_stack(
            (shade, shade, shade, np.full(len(shade), 255, dtype="u1"))
        )
        colors[:, :3] = np.rint(colors[:, :3] * eye_shade[ids])
        attrs["COLOR_0"] = accessor_for(colors, 5121, "VEC4", normalized=True)
    assert len(unique) < 65536
    primitives.append(
        dict(
            attributes=attrs,
            indices=accessor_for(index.astype("<u2").ravel(), 5123, "SCALAR"),
            material=material_ids[name],
        )
    )
    keys = {k: v[ids] for k, v in expressions.items() if v[ids].any()}
    if keys:
        primitive = primitives.pop()
        primitive["targets"] = [dict(POSITION=sparse_key(v)) for v in keys.values()]
        face_meshes.append(
            dict(
                name=str(name),
                primitives=[primitive],
                weights=[0.0] * len(keys),
                extras=dict(targetNames=list(keys)),
            )
        )

mesh_node = next(n for n in gltf["nodes"] if "skin" in n)
for node in gltf["nodes"]:
    node.pop("mesh", None)
    node.pop("skin", None)
mesh_node.update(mesh=0, skin=0)
gltf["meshes"] = [dict(name=output.stem, primitives=primitives), *face_meshes]
mesh_index = gltf["nodes"].index(mesh_node)
parent = next(n for n in gltf["nodes"] if mesh_index in n.get("children", []))
for i, mesh in enumerate(face_meshes, 1):
    parent["children"].append(len(gltf["nodes"]))
    gltf["nodes"].append(dict(name=mesh["name"] + " rig", mesh=i, skin=0))
write_glb()
print(
    f"{output}: {len(triangles):,} triangles, {len(material_ids)} materials, {output.stat().st_size:,} bytes"
)
