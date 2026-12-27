"""Rebuild the operators from the drape to the packed GLB files.

uv run tools/operators/build.py [--res 4096] [rook flux vale flint gray]
"""
# /// script
# requires-python = "==3.13.*"
# dependencies = ["bpy==5.3.1", "numpy", "scipy", "opencv-python-headless", "pillow", "scikit-image", "trimesh", "pymeshlab", "embreex", "shapely", "rtree", "xatlas"]
# ///
import argparse, subprocess, sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--res", type=int, default=4096, help="lobby map size. Match maps are half of a 4096 bake")
parser.add_argument("operators", nargs="*", default=["rook", "flux", "vale", "flint", "gray"])
args = parser.parse_args()


def run(script, *rest):
    subprocess.run([sys.executable, str(HERE / script), *map(str, rest)], check=True)


run("body.py")
run("hood.py")
run("garment.py", *args.operators)
for face in dict.fromkeys("flux" if op == "gray" else op for op in args.operators):
    run("face.py", face)
for name in args.operators:
    run("bake.py", args.res, name)
    run("pack.py", name)

if any(name != "flux" for name in args.operators):
    for script in ("lod.mjs", "motion.mjs"):
        subprocess.run(["node", str(HERE / script)], cwd=HERE.parents[1], check=True)
