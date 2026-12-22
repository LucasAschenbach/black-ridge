# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy", "scipy", "rasterio", "Pillow"]
# ///
"""uv run tools/cascade-terrain.py /path/to/USGS_13_n49w122.tif

Build a fictional basin from three North Cascades landforms. Source: USGS
3DEP, 1/3 arc second DEM, tile n49w122, public domain (see ridge/credits).
All texture and geometry are made here, including the individual fir crowns.
Each shore has different rock, drainage, light and silhouette on every bearing.
"""
from pathlib import Path
import math
import io
import struct
import sys
import numpy as np
import rasterio
from PIL import Image, ImageDraw
from scipy import ndimage as nd

DEST = Path("public/ridge")
W = 8192
COLS = 1024
SUN = 0.2548
# Tile row, column, yaw, start and end radii, setback, world scale,
# vertical exaggeration, texture height, mesh rows, snow line above valley.
RANGES = [
    (2892, 7210, 76, 140, 4360, 630, 0.227, 0.65, 448, 42, 1850),
    (2220, 7882, 248, 110, 6830, 625, 0.487, 1.095, 832, 88, 905),
    (1836, 7498, 59, 140, 6930, 560, 0.816, 1.05, 544, 60, 780),
]
GUTTER = 3


def smooth(a, b, x):
    u = np.clip((x - a) / (b - a), 0, 1)
    return u*u*(3 - 2*u)


def noise(rng, rows, dy, dx):
    y = np.arange(rows, dtype="f")[:, None] / dy
    x = np.arange(W, dtype="f")[None, :] / dx
    lattice = rng.standard_normal((math.ceil(rows / dy) + 1, W // dx), dtype=np.float32)
    return nd.map_coordinates(lattice, np.broadcast_arrays(y, x), order=1, mode="grid-wrap")


def sample(field, row, col):
    # Angular seam wraps. Never wrap from the summit to the foot of a ridge.
    y = np.clip(row, 0, len(field)-1)
    return nd.map_coordinates(field, np.broadcast_arrays(y, col), order=1, mode="grid-wrap")


def smooth_slope(field, sigma):
    return nd.gaussian_filter(field, sigma=sigma, mode=("nearest", "wrap") + ("nearest",)*(field.ndim-2))


def shadow(height, r, a):
    """Sun visibility at each saddle, baked at lower frequency than the crags."""
    rows = len(height)
    sub = height[::3, ::3]
    x = r[::3]*np.sin(a[:, ::3])
    z = -r[::3]*np.cos(a[:, ::3])
    shade = np.full_like(sub, -1000)
    levels = (rows - 1) / math.log(r[-1, 0] / r[0, 0])
    for step in np.geomspace(24, 3150, 25).astype("f"):
        tx, tz = x + step*math.sin(SUN), z - step*math.cos(SUN)
        dist = np.hypot(tx, tz)
        u = np.arctan2(tx, -tz)*(W / (2*math.pi))
        v = np.log(dist/r[0, 0])*levels
        diff = (sample(height, v, u) - sub)/step - 0.429
        np.maximum(shade, np.where((v > 0) & (v < rows-1), diff, -1), out=shade)
    return 1 - smooth(-0.15, 0.08, nd.zoom(shade, (rows / shade.shape[0], W / shade.shape[1]), order=1))


def terrain(source, conf, rng):
    cy, cx, angle, r0, r1, offset, scale, rise, rows, rings, snowline = conf
    r = np.geomspace(r0+offset, r1+offset, rows, dtype="f")[:, None]
    a = np.arange(W, dtype="f")[None, :]*(2*np.pi/W)
    b = a + np.deg2rad(np.float32(angle))
    dy = (r - offset)*np.cos(b) / 10.296
    dx = (r - offset)*np.sin(b) / 6.809
    h = nd.map_coordinates(source, [cy-dy, cx+dx], order=1, mode="nearest")
    h -= source[cy, cx] + 74
    # Keep a natural notch at the known solar bearing. The asset remains
    # separate from the sky, including when seen in moving water.
    notch = smooth(0.777, 0.993, np.cos(a-SUN))
    stretch = rise * (1 - 0.503*notch)
    height = h*stretch
    # Separate spurs entering the valley and erode the broad glaciated
    # shoulders at a smaller scale than the contour intervals in this tile.
    peak = np.maximum(0, np.cos(a + 1.033))**13
    height *= 1 + .127*peak + .048*np.sin(a*7)
    shattered = (noise(rng, rows, 29, 128)*.018 +
                 noise(rng, rows, 37, 32)*.009 +
                 noise(rng, rows, 12, 16)*.0053 +
                 noise(rng, rows, 5, 8)*.0037)
    height += r*shattered*smooth(0.083, 0.346, height/r)
    # Join the inside skirt below the yard horizon, even at grazing angles.
    height -= r*0.095*smooth(355, 0, r-offset)
    # Small faults and shelves below the survey resolution break up the
    # snow boundary without replacing the DEM's actual gullies and crests.
    dust = noise(rng, rows, 1, 1)
    grit = noise(rng, rows, 3, 2)
    shelves = noise(rng, rows, 5, 16)
    blocks = noise(rng, rows, 14, 8)
    slide = noise(rng, rows, 27, 32)
    faults = blocks*2.7 + shelves*1.65 + grit*0.91 + dust*0.32
    # The tangent axes here are radial and clockwise around the basin.
    visibility = shadow(height, r, a)
    high = height + faults * np.minimum(1, r*0.00042)
    dR = np.gradient(high, axis=0)/np.gradient(r, axis=0)
    dA = (np.roll(high, -1, 1)-np.roll(high, 1, 1)) / (r*(4*np.pi/W))
    ny = 1/np.sqrt(1 + dR*dR + dA*dA)
    light = ny*(0.394 - 0.919*(dR*np.cos(a-SUN) - dA*np.sin(a-SUN)))
    insolation = np.maximum(0, light)*visibility
    fold = (smooth_slope(high,(4,4))-high)/np.maximum(2.5, 0.00155*r)
    shelter = np.tanh((smooth_slope(height, (17,17))-height)/(0.006*r))
    ao = np.clip(0.82 - 0.17*shelter - 0.134*fold, 0.33, 1.21)
    # Snow lies first in sheltered couloirs and on terraces. Rock beds
    # stay exposed on steep faces and cast shadows over adjacent snowfields.
    altitude = h + 47*slide + 19*shelves + 125*shelter
    ledge = ny + 0.158*fold + 0.05*grit - 0.028*dust
    snow = smooth(snowline-274, snowline+103, altitude) * smooth(
        0.721, 0.92, ledge + np.clip((h-snowline)*0.00035, -0.07, 0.22))
    canopy = smooth(snowline+30, snowline-290, altitude) * smooth(0.36, 0.66, ny+0.086*blocks)
    outcrop = (1 + 0.12*slide + 0.19*shelves + 0.096*dust + 0.083*grit)
    pixels = np.empty((rows, W, 3), dtype="f")
    for i, (rock, leaf, ice, sun) in enumerate(zip(
        (0.043, 0.055, 0.072), (0.012, 0.020, 0.018),
        (0.268, 0.381, 0.523), (1.25, 0.96, 0.645))):
        bare = rock * outcrop * (0.439 + 0.407*ny + 1.83*insolation*sun)
        forest = leaf * (0.68 + 0.29*ny + 2.64*insolation*sun) * (
            0.97 + 0.24*dust + 0.2*grit + 0.17*blocks)
        ground = bare + canopy*(forest-bare)
        frost = ice*(0.62 + 0.33*ny + 1.2*sun*insolation)
        pixels[...,i] = ao * (ground + (frost-ground)*snow)
    # Keep the radiance linear until export. The game adds the air, not
    # the bake, so cloud veils move between (and behind) individual ridges.
    pixels = np.clip(pixels, 0, 1)
    pixels = smooth_slope(pixels, (1.1, 1.6, 0))
    # The close rock and tree detail has its own projection. Integrate the
    # low-frequency irradiance in linear light before packing a 4K wide atlas.
    pixels = pixels.reshape(rows//2, 2, W//2, 2, 3).mean(axis=(1,3))
    srgb = np.where(pixels < 0.0031308, pixels*12.92, 1.055*pixels**(1/2.4)-0.055)
    atlas = np.uint8(np.rint(srgb*255))
    # Sample the same slope for the actual terrain mesh. Capture narrow
    # crests that would fall between rows but keep the forest floor smooth.
    profile = smooth_slope(height/r, (1.0, 0.9))
    envelope = nd.maximum_filter1d(profile, size=7, axis=0)
    ring = np.linspace(0, rows-1, rings+1, dtype="f")[:,None]
    col = np.arange(COLS, dtype="f")[None,:]*(W/COLS)
    topo = sample(profile*0.31 + envelope*0.69, ring, col)
    print(cy, cx, "slope by sector", np.round(topo.reshape(rings+1,16,-1).max((0,2)),2))
    return atlas, topo


def firs():
    """Branch whorls seen from the road. Red holds the lit crown face."""
    atlas = Image.new("RGBA", (8*96, 192))
    rng = np.random.default_rng(9075)
    rand = rng.uniform
    paint = ImageDraw.Draw(atlas)
    for tree in range(8):
        x = tree*96+48
        lean = rand(-6, 6)
        height = rand(165, 187)
        root = 189
        def bough(tip, end, size, sun):
            shade = int(np.clip(sun, 16, 255))
            paint.line((tip, end), (shade, shade, shade, 255), max(1, round(size)))
        def stem(t):
            return (x + lean*(1-t), root-height*(1-t))
        bough(stem(0), stem(1), 2.4, 33)
        width = rand(25, 42)
        for t in np.linspace(rand(0.74, 0.9), 0.026, int(rand(24, 43))):
            start = stem(t)
            width_here = width * t**rand(0.59, 0.88)
            for k in rng.permutation(5):
                ang = (k + rand(-0.49, 0.49))*math.tau/5
                dx = math.cos(ang)*width_here*rand(0.54, 1.16)
                dy = width_here*(rand(.065, .74)+math.sin(ang)*.29)
                light = rand(57, 169) * (1.25 - .69*t) * (1+.29*math.cos(ang))
                end = start[0]+dx, start[1]+dy
                bough(start, end, 2, light*.65)
                for u in np.linspace(.11, 1, 15):
                    px, py = start[0]+dx*u, start[1]+dy*u
                    l = (1.37-u)*rand(.13,.41)*width_here+2
                    side = dx*u*.22
                    bough((px,py), (px+rand(-l,l)+side, py+rand(-l,l*.5)),
                          rand(.9, 3.9)*(1.12-.44*u), light*rand(.55, 1.67))
    atlas.save(DEST/"firs.webp", lossless=True)


def main():
    firs()
    with rasterio.open(sys.argv[1]) as tile:
        assert tile.shape == (10812,10812) and tile.crs.to_epsg()==4269
        source = tile.read(1)
    rng = np.random.default_rng(744992)
    pages = []
    with io.BytesIO() as file:
        total = sum(conf[-3]//2 + 2*GUTTER for conf in RANGES)
        file.write(struct.pack("<HH", COLS, len(RANGES)))
        used = 0
        for conf in RANGES:
            atlas, topo = terrain(source, conf, rng)
            pages.append(np.pad(atlas, ((GUTTER,GUTTER),(0,0),(0,0)), mode="edge"))
            start,end,setback,scale = conf[3:7]
            rows = atlas.shape[0]
            file.write(struct.pack("<Iffff", len(topo), scale*(start+setback),
                scale*(end+setback), (used+GUTTER+0.5) / total, (rows-1)/total))
            file.write(np.int16(np.rint(np.clip(topo,-1,1)*32760)).astype("<i2").tobytes())
            used += rows + 2*GUTTER
        mesh = file.getvalue()
    atlas = np.concatenate(pages)
    Image.fromarray(atlas).save(DEST/"basin.webp", quality=89, method=5)
    (DEST/"basin.bin").write_bytes(mesh)


if __name__ == "__main__":
    main()

