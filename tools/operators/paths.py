"""Shared locations. Intermediate files stay in the ignored previews folder."""
import ctypes, os, subprocess
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
RIDGE = str(ROOT / "public" / "ridge") + "/"
WORK = str(Path(os.environ.get("OPERATOR_WORK", ROOT / "previews" / "operators"))) + "/"
os.makedirs(WORK, exist_ok=True)


def outfit_dir(kind, output=RIDGE):
    """Keep the original navy Flux in the viewer, outside the game's bundle."""
    if kind == "flux" and output == RIDGE:
        return HERE / "variants"
    return Path(output)


def native(name):
    """Compile one of the small C kernels on first use."""
    source, target = HERE / f"{name}.c", Path(WORK) / f"{name}.so"
    if not target.exists() or target.stat().st_mtime < source.stat().st_mtime:
        subprocess.run(
            [os.environ.get("CC", "cc"), "-O3", "-march=native", "-ffast-math", "-shared", "-fPIC", str(source), "-o", str(target), "-lm"],
            check=True,
        )
    return ctypes.CDLL(str(target))
