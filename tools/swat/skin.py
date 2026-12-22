"""Preserve facial texel density and bake local skin response into the existing PBR maps."""

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

# Classic's UV layout allocates only 197 x 418 pixels of its 2K map to
# visible skin. Pack that chart and its separate socket interiors together.
FACE_BOX = (1596, 840, 1812, 1280)
SOCKET_BOX = (16, 744, 320, 936)
REMASTER_BOX = (2860, 2056, 3936, 3912)
CLASSIC_SIZE = (512, 1024)


def compact_uv(uv):
    source = uv * 2048
    face = uv[:, 0] > 0.6
    mapped = np.empty_like(uv)
    mapped[face] = (source[face] - FACE_BOX[:2]) * 2 + [8, 8]
    mapped[~face] = (source[~face] - SOCKET_BOX[:2]) * 0.625 + [8, 896]
    return mapped / CLASSIC_SIZE


def blurred(field, radius):
    image = Image.fromarray(np.uint8(np.clip(field, 0, 255)))
    return np.asarray(image.filter(ImageFilter.GaussianBlur(radius)), dtype=np.float32)


def local_coordinates(tri_uv, tri_position, width, height):
    # Interpolate physical millimetres at texel centres. All pigmentation
    # follows the underlying face through gaze, blinks and skeletal poses.
    coordinates = np.zeros((height, width, 3), dtype=np.float32)
    coverage = np.zeros((height, width), dtype=bool)
    for tri, world in zip(tri_uv, tri_position):
        low = np.maximum(0, np.floor(tri.min(0)).astype(int))
        high = np.minimum([width, height], np.ceil(tri.max(0)).astype(int))
        if (high <= low).any():
            continue
        a, b = tri[:2] - tri[2]
        det = a[0] * b[1] - a[1] * b[0]
        if abs(det) < 1e-8:
            continue
        x = np.arange(low[0], high[0])[None, :] + 0.5 - tri[2, 0]
        y = np.arange(low[1], high[1])[:, None] + 0.5 - tri[2, 1]
        u = (x * b[1] - y * b[0]) / det
        v = (a[0] * y - a[1] * x) / det
        pick = (u >= 0) & (v >= 0) & (u + v <= 1)
        dest = np.s_[low[1] : high[1], low[0] : high[0]]
        coordinates[dest][pick] = (
            world[2]
            + u[pick, None] * (world[0] - world[2])
            + v[pick, None] * (world[1] - world[2])
        )
        coverage[dest][pick] = True
    return coordinates, coverage


def brow_fibers(x, y, eye_height):
    # Short, tapered vellus/terminal hairs follow the orbital ridge. Only
    # supplement the sparse brows on the remaster; Classic has painted brows.
    density = 10
    atlas = Image.new("L", (160 * density, 160 * density))
    draw = ImageDraw.Draw(atlas)
    rng = np.random.default_rng(4137)
    for side in (-1, 1):
        for _ in range(270):
            t = rng.beta(1.7, 1.7)
            h = eye_height + 10.5 + 6 * np.sin(np.pi * t) - 1.8 * t
            h += rng.normal(0, 1.1 + 0.6 * np.sin(np.pi * t))
            root = np.array([(12 + 44 * t) * side, h])
            direction = np.array([(1.9 + 1.7 * t) * side, 2.8 - 4.1 * t])
            tip = root + direction * rng.uniform(0.65, 1.3)
            bend = 0.5 * (root + tip) + [0, 0.45]

            def pixel(point):
                return tuple(
                    np.rint(
                        [(point[0] + 80) * density, (160 - point[1]) * density]
                    ).astype(int)
                )

            opacity = int(rng.uniform(36, 124))
            draw.line((pixel(root), pixel(bend)), fill=opacity, width=2)
            draw.line((pixel(bend), pixel(tip)), fill=int(opacity * 0.74), width=1)
    image = (
        np.asarray(atlas.filter(ImageFilter.GaussianBlur(0.66)), dtype=np.float32) / 255
    )
    return image[
        np.clip(np.rint((160 - y) * density).astype(int), 0, image.shape[0] - 1),
        np.clip(np.rint((x + 80) * density).astype(int), 0, image.shape[1] - 1),
    ]


class FaceSkin:
    def __init__(self, data, head_ids, positions, rest_head, texture_dir):
        self.classic = "face" in data["materials"]
        self.box = FACE_BOX if self.classic else REMASTER_BOX
        self.source_size = 2048 if self.classic else 4096
        self.box = np.array(self.box)
        factor = 2 if self.classic else 1
        self.size = tuple((self.box[2:] - self.box[:2]) * factor)
        tri = data["triangles"]
        uv = data["uv"].reshape(-1, 3, 2)
        # Exclude the two socket-interior islands and both optical surfaces.
        select = np.isin(tri[:, 0], head_ids) & (
            uv[:, :, 0].mean(1) > (0.7 if self.classic else 0.67)
        )
        texels = (uv[select] * self.source_size - self.box[:2]) * factor
        physical = (positions - rest_head) * 1000
        physical[:, 0] -= (
            physical[head_ids, 0].min() + physical[head_ids, 0].max()
        ) * 0.5
        coords, mask = local_coordinates(texels, physical[tri[select]], *self.size)
        x, y = coords[..., 0], coords[..., 1]
        self.mask = mask
        eye_y = 97 if self.classic else 105

        def oval(cx, cy, sx, sy):
            return np.exp(-0.5 * ((abs(x) - cx) / sx) ** 2 - 0.5 * ((y - cy) / sy) ** 2)

        orbit = oval(30, eye_y - 4, 17, 7)
        bridge = oval(1, eye_y - 14, 8, 23)
        cheeks = oval(43, eye_y - 20, 17, 15)
        self.flush = np.stack(
            (
                0.029 * cheeks + 0.022 * bridge,
                -0.019 * orbit - 0.010 * bridge,
                -0.009 * cheeks + 0.010 * orbit,
            ),
            axis=-1,
        )
        self.zone_roughness = 8 * cheeks - 12 * bridge + 3 * orbit
        self.hairs = 0 if self.classic else brow_fibers(x, y, eye_y)
        prefix = "swat_face_" if self.classic else "HeadGear_"
        albedo = prefix + ("BaseColor.jpeg" if self.classic else "Base_color.png")
        with Image.open(texture_dir / albedo) as image:
            patch = self.patch(image.convert("RGB"))
        base = np.asarray(patch, dtype=np.float32)
        lum = base @ np.array([0.213, 0.715, 0.072], dtype=np.float32)
        # Retain the source's asymmetric freckles, follicle pigmentation and
        # fine lid creases. Use the same frequency bands in colour and relief.
        medium = lum - blurred(lum, 9 * factor)
        fine = lum - blurred(lum, 1.4 * factor)
        self.detail = 0.40 * medium + 0.18 * fine
        # Pores are shallow, nonrepeating depressions. They primarily affect
        # the highlight; avoid painting a layer of visible grain over the skin.
        rng = np.random.default_rng(2719)
        seeds = np.zeros(lum.shape, dtype=np.float32)
        spots = rng.random(lum.shape) < (0.077 if self.classic else 0.035)
        seeds[spots] = rng.uniform(55, 190, spots.sum())
        pores = blurred(seeds, 0.68 if self.classic else 1.06)
        relief = np.clip(fine, -20, 20) * 0.012 - pores * 0.008
        gy, gx = np.gradient(relief)
        self.slope = np.stack((-gx, gy), axis=-1)

    def patch(self, image):
        return image.crop(tuple(self.box)).resize(self.size, Image.Resampling.LANCZOS)

    def bake(self, image, channel, output_size):
        patch = self.patch(image)
        src = np.asarray(patch, dtype=np.float32)
        mask = self.mask
        if channel == "color":
            colored = src * (1 + self.flush) + self.detail[..., None]
            if not self.classic:
                colored *= 1 - self.hairs[..., None] * np.array(
                    [0.59, 0.66, 0.68], dtype=np.float32
                )
            shaded = np.where(mask[..., None], colored, src)
        elif channel == "normal":
            normals = src / 127.5 - 1
            normals[..., :2] = normals[..., :2] * 1.30 + self.slope
            normals /= np.maximum(1e-6, np.linalg.norm(normals, axis=-1, keepdims=True))
            shaded = np.where(mask[..., None], (normals + 1) * 127.5, src)
        else:
            # A broader dry cheek highlight and a slightly oilier nasal bridge.
            rough = np.clip(
                78 + 0.50 * src + self.zone_roughness - 0.14 * self.detail, 92, 207
            )
            shaded = np.where(mask, rough, src)
        enhanced = Image.fromarray(np.uint8(np.clip(np.rint(shaded), 0, 255)))
        if self.classic:
            atlas = Image.new(image.mode, CLASSIC_SIZE)
            atlas.paste(enhanced, (8, 8))
            atlas.paste(
                image.crop(SOCKET_BOX).resize((190, 120), Image.Resampling.LANCZOS),
                (8, 896),
            )
            return atlas.resize(output_size, Image.Resampling.LANCZOS)
        result = image.copy()
        result.paste(enhanced, tuple(self.box[:2]))
        return result.resize(output_size, Image.Resampling.LANCZOS)
