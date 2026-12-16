"""Cantus launcher and CLI. Standard Python, no installed packages required."""

import argparse
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
from datetime import datetime
from pathlib import Path

HERE = Path(__file__).resolve().parent


def _blender_path(value):
    path = Path(value).expanduser()
    if sys.platform == "darwin" and path.suffix.lower() == ".app":
        path = path / "Contents/MacOS/Blender"
    # The worker changes directory. Keep the invoked name for Linux launchers
    # such as /snap/bin/blender, whose target dispatches according to argv[0].
    return path.resolve() if sys.platform == "win32" else path.absolute()


def find_blender(selected=None):
    if selected:
        f = _blender_path(selected)
        if not f.is_file():
            raise FileNotFoundError("Select the Blender executable or Blender.app on macOS.")
        if sys.platform != "win32" and not os.access(f, os.X_OK):
            raise PermissionError(f"Blender does not have execute permission at {f}")
        return f
    names = [os.environ.get("CANTUS_BLENDER"), shutil.which("blender")]
    if sys.platform == "win32":
        root = Path(os.environ.get("ProgramFiles", "C:/Program Files")) / "Blender Foundation"
        other = Path(os.environ.get("LOCALAPPDATA", "")) / "Programs/Blender Foundation"
        files = [p for r in (root, other) for p in r.glob("Blender */blender.exe")]
        names.extend(
            sorted(
                files,
                key=lambda p: tuple(map(int, re.findall(r"\d+", p.parent.name))),
                reverse=True,
            )
        )
    elif sys.platform == "darwin":
        names.extend([Path.home() / "Applications/Blender.app", "/Applications/Blender.app"])
    elif sys.platform.startswith("linux"):
        names.extend(
            [Path.home() / ".local/bin/blender", "/opt/blender/blender", "/snap/bin/blender"]
        )
    for name in names:
        if name:
            path = _blender_path(name)
            if path.is_file() and (sys.platform == "win32" or os.access(path, os.X_OK)):
                return path
    return None


def reveal(path):
    if not path:
        return
    if sys.platform == "win32":
        os.startfile(str(path))
    elif sys.platform == "darwin":
        subprocess.Popen(["open", str(path)])
    elif shutil.which("xdg-open"):
        subprocess.Popen(["xdg-open", str(path)])
    elif shutil.which("gio"):
        subprocess.Popen(["gio", "open", str(path)])
    else:
        raise FileNotFoundError(f"Install xdg-utils or open this path manually.\n{path}")


def generate(
    audio=None,
    style="vault",
    bays=9,
    scale=1,
    quality="share",
    views=2,
    output=None,
    blender=None,
    progress=print,
    stop=None,
):
    app = find_blender(blender)
    if not app:
        raise FileNotFoundError(
            "Blender was not found. Select the Blender application or set CANTUS_BLENDER."
        )
    if audio and not Path(audio).is_file():
        raise FileNotFoundError("Select an audio file first.")
    if (
        style not in ("vault", "terrace")
        or not 7 <= int(bays) <= 12
        or not 0.5 <= float(scale) <= 2
    ):
        raise ValueError("Select 7 to 12 bays and a scale of 50% to 200%.")
    if quality not in ("draft", "share", "fine") or views not in (1, 2, 3):
        raise ValueError("Invalid render settings.")
    base = Path(output or HERE / "Projects").resolve()
    base.mkdir(parents=True, exist_ok=True)
    name = ("Vaulted" if style == "vault" else "Terraced") + datetime.now().strftime(
        "-%Y%m%d-%H%M%S"
    )
    for suffix in range(1000):
        out = base / (name + (f"-{suffix}" if suffix else ""))
        try:
            out.mkdir()
        except FileExistsError:
            continue
        break
    else:
        raise FileExistsError("Choose a new destination folder.")
    task = dict(
        folder=str(out),
        audio=str(Path(audio).resolve()) if audio else None,
        style=style,
        bays=int(bays),
        scale=float(scale),
        quality=quality,
        views=views,
    )
    progress("Starting Blender in the background")
    with tempfile.TemporaryDirectory(prefix="cantus-") as tmp:
        job = Path(tmp) / "job.json"
        job.write_text(json.dumps(task), encoding="utf-8")
        env = os.environ.copy()
        for key in (
            "PYTHONPATH",
            "PYTHONHOME",
            "BLENDER_USER_SCRIPTS",
            "BLENDER_USER_EXTENSIONS",
            "BLENDER_USER_CONFIG",
        ):
            env.pop(key, None)
        env.update(
            PYTHONUTF8="1",
            BLENDER_USER_RESOURCES=tmp,
            BLENDER_USER_EXTENSIONS=str(Path(tmp) / "extensions"),
            OPENBLAS_NUM_THREADS="1",
            OMP_NUM_THREADS="1",
            PYTHONDONTWRITEBYTECODE="1",
        )
        cmd = [
            str(app),
            "--background",
            "--factory-startup",
            "--disable-autoexec",
            "--offline-mode",
            "--python-exit-code",
            "1",
            "--python",
            str(HERE / "engine" / "build.py"),
            "--",
            str(job),
        ]
        log = Path(tmp) / "run.log"
        with log.open("wb") as handle:
            proc = subprocess.Popen(
                cmd,
                cwd=tmp,
                stdout=handle,
                stderr=subprocess.STDOUT,
                env=env,
                creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
            )
            start = time.monotonic()
            last = current = ""
            try:
                while proc.poll() is None:
                    if stop and stop.is_set():
                        raise InterruptedError(
                            "Build cancelled. Incomplete files were left in " + str(out)
                        )
                    if time.monotonic() - start > 2700:
                        raise TimeoutError("This build exceeded 45 minutes. Try Draft quality.")
                    for ln in log.read_text("utf-8", errors="replace").splitlines():
                        if ln.startswith("CANTUS | "):
                            current = ln[9:]
                    if last != current:
                        progress(current)
                        last = current
                    time.sleep(0.25)
            finally:
                if proc.poll() is None:
                    proc.terminate()
                    try:
                        proc.wait(timeout=4)
                    except subprocess.TimeoutExpired:
                        proc.kill()
                        proc.wait()
        if proc.returncode or not (out / "complete.json").exists():
            text = log.read_text("utf-8", errors="replace").replace(tmp, "[temporary folder]")
            (out / "diagnostics.txt").write_text(text, encoding="utf-8")
            reason = (
                (out / "error.txt").read_text("utf-8")
                if (out / "error.txt").exists()
                else "Blender did not complete the build."
            )
            raise RuntimeError(reason + "\nSee " + str(out / "diagnostics.txt"))
    progress("Complete")
    return out


def main():
    p = argparse.ArgumentParser(
        description="Generate a silent architectural project from a recording or the built-in example."
    )
    p.add_argument(
        "audio", nargs="?", help="Local recording. Omit to use the included Bach spectrum."
    )
    p.add_argument("--style", choices=["vault", "terrace"], default="vault")
    p.add_argument("--bays", type=int, default=9, choices=range(7, 13))
    p.add_argument("--scale", type=float, default=1, help="Uniform scale, 0.5 to 2.0")
    p.add_argument("--quality", choices=["draft", "share", "fine"], default="share")
    p.add_argument("--views", type=int, choices=[1, 2, 3], default=2)
    p.add_argument("--output", help="Parent folder for a unique new project")
    p.add_argument("--blender", help="Blender executable, if not auto-detected")
    try:
        print("Project:", generate(**vars(p.parse_args())))
    except Exception as exc:
        p.exit(1, str(exc) + "\n")


if __name__ == "__main__":
    main()
