#!/usr/bin/env python3
"""Independent Python CAD/DXF verifier for Cantus drawings.

Uses ezdxf if installed AND always runs a strict independent pure-Python ASCII
DXF parser checking:
  - Valid SECTION/HEADER/TABLES/ENTITIES/EOF structure
  - $INSUNITS == 4 (millimetres) and $MEASUREMENT == 1 (metric)
  - All LINE and TEXT coordinates finite
  - Every LINE has non-zero length (> 1e-3 mm)
  - Declared layers exist in TABLES
  - Exact min/max extents in mm (and consistency with $EXTMIN/$EXTMAX)
"""

from __future__ import annotations

import json
import math
import sys
from pathlib import Path
from typing import Any

try:
    import ezdxf  # type: ignore
except ImportError:
    ezdxf = None


def parse_dxf_pure_python(path: Path) -> dict[str, Any]:
    raw_lines = path.read_text(encoding="utf-8", errors="strict").splitlines()
    if len(raw_lines) % 2 != 0:
        raise ValueError(f"{path.name}: odd number of lines ({len(raw_lines)}) in ASCII DXF.")

    pairs: list[tuple[int, str]] = []
    for idx in range(0, len(raw_lines), 2):
        code_str = raw_lines[idx].strip()
        val_str = raw_lines[idx + 1].strip()
        try:
            code = int(code_str)
        except ValueError as exc:
            raise ValueError(
                f"{path.name}: invalid group code '{code_str}' at line {idx + 1}"
            ) from exc
        pairs.append((code, val_str))

    if not pairs or pairs[-1] != (0, "EOF"):
        raise ValueError(f"{path.name}: missing trailing (0, EOF) marker.")

    header: dict[str, Any] = {}
    declared_layers: set[str] = set()
    used_layers: set[str] = set()
    lines_data: list[dict[str, Any]] = []
    texts_data: list[dict[str, Any]] = []

    section: str | None = None
    in_layer_table = False
    i = 0
    n = len(pairs)

    while i < n:
        code, val = pairs[i]
        if code == 0 and val == "SECTION":
            if i + 1 < n and pairs[i + 1][0] == 2:
                section = pairs[i + 1][1]
                i += 2
                continue
        elif code == 0 and val == "ENDSEC":
            section = None
            in_layer_table = False
            i += 1
            continue

        if section == "HEADER":
            if code == 9:
                var_name = val
                i += 1
                var_vals: dict[int, str] = {}
                while i < n and pairs[i][0] not in (0, 9):
                    var_vals[pairs[i][0]] = pairs[i][1]
                    i += 1
                if var_name in ("$INSUNITS", "$MEASUREMENT") and 70 in var_vals:
                    header[var_name] = int(var_vals[70])
                elif var_name in ("$EXTMIN", "$EXTMAX") and 10 in var_vals and 20 in var_vals:
                    header[var_name] = [float(var_vals[10]), float(var_vals[20])]
                elif 1 in var_vals:
                    header[var_name] = var_vals[1]
                continue

        elif section == "TABLES":
            if code == 0 and val == "TABLE":
                if i + 1 < n and pairs[i + 1] == (2, "LAYER"):
                    in_layer_table = True
                    i += 2
                    continue
            elif code == 0 and val == "ENDTAB":
                in_layer_table = False
                i += 1
                continue
            elif in_layer_table and code == 0 and val == "LAYER":
                i += 1
                while i < n and pairs[i][0] != 0:
                    if pairs[i][0] == 2:
                        declared_layers.add(pairs[i][1])
                    i += 1
                continue

        elif section == "ENTITIES":
            if code == 0 and val == "LINE":
                i += 1
                ent: dict[int, str] = {}
                while i < n and pairs[i][0] != 0:
                    ent[pairs[i][0]] = pairs[i][1]
                    i += 1
                layer = ent.get(8, "0")
                used_layers.add(layer)
                try:
                    x0 = float(ent[10])
                    y0 = float(ent[20])
                    x1 = float(ent[11])
                    y1 = float(ent[21])
                except (KeyError, ValueError) as exc:
                    raise ValueError(
                        f"{path.name}: malformed LINE entity on layer '{layer}'."
                    ) from exc
                lines_data.append({"layer": layer, "a": [x0, y0], "b": [x1, y1]})
                continue
            elif code == 0 and val == "TEXT":
                i += 1
                ent = {}
                while i < n and pairs[i][0] != 0:
                    ent[pairs[i][0]] = pairs[i][1]
                    i += 1
                layer = ent.get(8, "0")
                used_layers.add(layer)
                x = float(ent.get(10, "0"))
                y = float(ent.get(20, "0"))
                texts_data.append({"layer": layer, "x": x, "y": y, "text": ent.get(1, "")})
                continue

        i += 1

    errors: list[str] = []
    if header.get("$INSUNITS") != 4:
        errors.append(f"Expected $INSUNITS=4 (mm), got {header.get('$INSUNITS')}.")
    if header.get("$MEASUREMENT") != 1:
        errors.append(f"Expected $MEASUREMENT=1 (metric), got {header.get('$MEASUREMENT')}.")
    if not lines_data:
        errors.append("DXF contains zero LINE entities.")

    min_x = math.inf
    min_y = math.inf
    max_x = -math.inf
    max_y = -math.inf
    zero_length = 0
    non_finite = 0
    by_layer: dict[str, int] = {}

    for ln in lines_data:
        ax, ay = ln["a"]
        bx, by = ln["b"]
        by_layer[ln["layer"]] = by_layer.get(ln["layer"], 0) + 1
        if not all(math.isfinite(v) for v in (ax, ay, bx, by)):
            non_finite += 1
            continue
        length = math.hypot(bx - ax, by - ay)
        if length <= 1e-3:
            zero_length += 1
        min_x = min(min_x, ax, bx)
        min_y = min(min_y, ay, by)
        max_x = max(max_x, ax, bx)
        max_y = max(max_y, ay, by)

    for tx in texts_data:
        if not (math.isfinite(tx["x"]) and math.isfinite(tx["y"])):
            non_finite += 1

    if non_finite > 0:
        errors.append(f"Found {non_finite} non-finite coordinates.")
    if zero_length > 0:
        errors.append(f"Found {zero_length} zero-length LINE entities (<= 0.001 mm).")

    undeclared = sorted(used_layers - declared_layers)
    if undeclared:
        errors.append(f"Entities reference undeclared layers: {undeclared}.")

    ext_min = [round(min_x, 3), round(min_y, 3)] if math.isfinite(min_x) else [0.0, 0.0]
    ext_max = [round(max_x, 3), round(max_y, 3)] if math.isfinite(max_x) else [0.0, 0.0]
    ext_size = [round(ext_max[0] - ext_min[0], 3), round(ext_max[1] - ext_min[1], 3)]

    if "$EXTMIN" in header and "$EXTMAX" in header and math.isfinite(min_x):
        for axis in (0, 1):
            if (
                abs(
                    header["$EXTMIN"][axis] - min_x
                    if axis == 0
                    else header["$EXTMIN"][axis] - min_y
                )
                > 1.0
            ):
                errors.append(f"$EXTMIN[{axis}] disagrees with actual LINE extents by > 1 mm.")
            if (
                abs(
                    header["$EXTMAX"][axis] - max_x
                    if axis == 0
                    else header["$EXTMAX"][axis] - max_y
                )
                > 1.0
            ):
                errors.append(f"$EXTMAX[{axis}] disagrees with actual LINE extents by > 1 mm.")

    ezdxf_ok = None
    if ezdxf is not None:
        try:
            doc = ezdxf.readfile(str(path))
            msp = doc.modelspace()
            ezdxf_lines = sum(1 for e in msp if e.dxftype() == "LINE")
            if ezdxf_lines != len(lines_data):
                errors.append(
                    f"ezdxf LINE count ({ezdxf_lines}) != pure-Python count ({len(lines_data)})."
                )
            ezdxf_ok = True
        except Exception as exc:
            ezdxf_ok = False
            errors.append(f"ezdxf failed to parse {path.name}: {exc}")

    return {
        "file": str(path),
        "ok": len(errors) == 0,
        "errors": errors,
        "acadver": header.get("$ACADVER"),
        "insunits": header.get("$INSUNITS"),
        "measurement": header.get("$MEASUREMENT"),
        "lineCount": len(lines_data),
        "textCount": len(texts_data),
        "layers": sorted(declared_layers),
        "usedLayers": sorted(used_layers),
        "linesByLayer": by_layer,
        "extentsMm": {
            "min": ext_min,
            "max": ext_max,
            "size": ext_size,
        },
        "ezdxfVerified": ezdxf_ok,
    }


def main(argv: list[str]) -> int:
    as_json = "--json" in argv
    paths = [Path(arg).resolve() for arg in argv if not arg.startswith("--")]
    if not paths:
        print(
            "Usage: python3 live/dxf_verify.py <file.dxf> [<file2.dxf> ...] [--json]",
            file=sys.stderr,
        )
        return 2

    results = []
    all_ok = True
    for p in paths:
        if not p.is_file():
            results.append({"file": str(p), "ok": False, "errors": [f"File not found: {p}"]})
            all_ok = False
            continue
        try:
            res = parse_dxf_pure_python(p)
        except Exception as exc:
            res = {"file": str(p), "ok": False, "errors": [str(exc)]}
        if not res["ok"]:
            all_ok = False
        results.append(res)

    payload = {"ok": all_ok, "count": len(results), "files": results}
    if as_json:
        print(json.dumps(payload, indent=2))
    else:
        for r in results:
            status = "PASS" if r["ok"] else "FAIL"
            size = r.get("extentsMm", {}).get("size", [0, 0])
            print(
                f"[{status}] {Path(r['file']).name}: {r.get('lineCount', 0)} lines, {r.get('textCount', 0)} texts, extents={size[0]}x{size[1]} mm"
            )
            for err in r.get("errors", []):
                print(f"  ERROR: {err}", file=sys.stderr)

    return 0 if all_ok else 1


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
