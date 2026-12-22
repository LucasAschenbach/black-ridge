"""One macOS login-session job per unique label, with an exclusive start marker."""

import os
import plistlib
import shutil
import subprocess
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def main():
    focused = sys.argv[1:] == ["--focused"]
    name = "ridge-selfplay-" + time.strftime("%Y%m%d-%H%M%S")
    job = ROOT / ".bot-lab" / name
    job.mkdir(mode=0o700)
    label = "local.blackridge." + name
    node = Path(shutil.which("node")).parent
    # The plist lives outside the auto-loaded LaunchAgents directories.
    spec = {
        "Label": label,
        "RunAtLoad": True,
        "KeepAlive": False,
        "WorkingDirectory": str(ROOT),
        "EnvironmentVariables": {"PATH": f"{node}:/usr/bin:/bin:/usr/sbin:/sbin"},
        "StandardOutPath": str(job / "train.log"),
        "StandardErrorPath": str(job / "train.err"),
        "ProgramArguments": [
            "/bin/sh",
            "-c",
            'mkdir "$1" || exit 0; shift; exec /usr/bin/caffeinate -i "$@"',
            label,
            str(job / "started"),
            str(ROOT / "training/.venv/bin/python"),
            "-u",
            "training/robust_plan.py" if focused else "training/selfplay.py",
            *(
                ["--execute"]
                if focused
                else (
                    []
                    if "--config" in sys.argv[1:]
                    else ["--config", "training/configs/selfplay-v2.yaml"]
                )
            ),
            *sys.argv[1:],
        ],
    }
    path = job / "job.plist"
    path.write_bytes(plistlib.dumps(spec))
    print(job, flush=True)
    subprocess.run(["launchctl", "bootstrap", f"gui/{os.getuid()}", path], check=True)


if __name__ == "__main__":
    main()
