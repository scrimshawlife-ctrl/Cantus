"""Independent trimesh audit for Cantus exported 3D-print STL solids.

Usage:
    python tests/verify_print_trimesh.py <manifest.json>

Expects a JSON object mapping design labels to {"stl": path, "reportedCm3": float}.
Validates watertightness, winding consistency, non-empty face count, and volume
agreement within 2% against the reported union volume.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

TOLERANCE_REL = 0.02


def main(argv: list[str]) -> int:
    if len(argv) != 2:
        print("Usage: python tests/verify_print_trimesh.py <manifest.json>", file=sys.stderr)
        return 2

    try:
        import trimesh
    except ImportError as exc:
        print(f"Missing trimesh: {exc}", file=sys.stderr)
        return 2

    manifest_path = Path(argv[1])
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    print(f"trimesh {trimesh.__version__} | files={len(manifest)} | vol_tol={TOLERANCE_REL:.0%}")

    failures = 0
    for name in sorted(manifest):
        entry = manifest[name]
        stl_path = Path(entry["stl"])
        reported_cm3 = float(entry["reportedCm3"])
        mesh = trimesh.load(str(stl_path), force="mesh")
        actual_cm3 = float(mesh.volume) / 1000.0
        rel_err = abs(actual_cm3 - reported_cm3) / max(reported_cm3, 1e-9)
        ok = (
            bool(mesh.is_watertight)
            and bool(mesh.is_winding_consistent)
            and len(mesh.faces) > 0
            and actual_cm3 > 0.0
            and rel_err <= TOLERANCE_REL
        )
        status = "PASS" if ok else "FAIL"
        print(
            f"  [{status}] {name}: faces={len(mesh.faces)} "
            f"watertight={mesh.is_watertight} winding={mesh.is_winding_consistent} "
            f"vol={actual_cm3:.2f}cm3 reported={reported_cm3:.2f}cm3 err={rel_err:.4%}"
        )
        if not ok:
            failures += 1

    print(f"Total failures: {failures}")
    return 0 if failures == 0 else 1


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
