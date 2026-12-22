#!/usr/bin/env python3
"""Independent IFC4X3_ADD2 schema and EXPRESS rule validator for Cantus exports.

Uses ``ifcopenshell.validate`` against the official ``IFC4X3_ADD2`` schema to verify:
  - STEP header framing and declared schema (``validate_ifc_header``)
  - Application declarations (``validate_ifc_applications``)
  - Entity attribute counts, types, enumerations, and inverse attributes
  - Optional EXPRESS WHERE/UNIQUE rules (``express_rules=True``, default; requires ``pytest``)
  - ``IfcRoot.GlobalId`` format (``validate_guid``) and uniqueness
  - ``IfcTriangulatedFaceSet`` finite coordinates and 1-based ``CoordIndex`` bounds

Exits 0 only when every input file passes with zero errors.
Exits 2 when ``ifcopenshell`` (or ``pytest`` for EXPRESS rules) is not installed.
"""

from __future__ import annotations

import argparse
import json
import math
import sys
from pathlib import Path
from typing import Any

EXPECTED_SCHEMA = "IFC4X3_ADD2"


def _load_ifcopenshell() -> tuple[Any, Any]:
    try:
        import ifcopenshell  # type: ignore[import-not-found]
        import ifcopenshell.validate  # type: ignore[import-not-found]
    except ImportError as exc:
        raise RuntimeError(
            "ifcopenshell is required to validate IFC4X3_ADD2 files "
            "(install pinned ifcopenshell==0.9.0.post1 in a dev venv)."
        ) from exc
    return ifcopenshell, ifcopenshell.validate


def verify_file(
    path: Path,
    *,
    expected_schema: str = EXPECTED_SCHEMA,
    express_rules: bool = True,
) -> dict[str, Any]:
    ifcopenshell, ifc_validate = _load_ifcopenshell()

    schema_logger = ifc_validate.json_logger()
    try:
        ifc_validate.validate(str(path), schema_logger, express_rules=express_rules)
    except ModuleNotFoundError as exc:
        if express_rules and exc.name == "_pytest":
            raise RuntimeError(
                "pytest is required for ifcopenshell EXPRESS rule validation "
                "(install pytest==9.2.0 or pass --no-rules explicitly)."
            ) from exc
        raise

    ifc_file = ifcopenshell.open(str(path))
    actual_schema = ifc_file.schema_identifier

    header_logger = ifc_validate.json_logger()
    ifc_validate.validate_ifc_header(ifc_file, header_logger)

    app_logger = ifc_validate.json_logger()
    ifc_validate.validate_ifc_applications(ifc_file, app_logger)

    guid_errors: list[dict[str, Any]] = []
    seen_guids: set[str] = set()
    duplicate_guids: list[str] = []
    for inst in ifc_file.by_type("IfcRoot"):
        guid = inst.GlobalId
        if guid in seen_guids:
            duplicate_guids.append(str(guid))
        else:
            seen_guids.add(str(guid))
        err = ifc_validate.validate_guid(guid)
        if err:
            guid_errors.append({"id": inst.id(), "guid": str(guid), "error": err})

    tfs_errors: list[dict[str, Any]] = []
    tfs_count = 0
    for tfs in ifc_file.by_type("IfcTriangulatedFaceSet"):
        tfs_count += 1
        coords_ent = tfs.Coordinates
        coord_list = getattr(coords_ent, "CoordList", None) or ()
        coord_count = len(coord_list)
        bad_coord = False
        for pt in coord_list:
            if len(pt) != 3 or not all(math.isfinite(float(c)) for c in pt):
                bad_coord = True
                break
        if bad_coord:
            tfs_errors.append({"id": tfs.id(), "error": "non-finite or non-3D coordinate"})
        coord_index = tfs.CoordIndex or ()
        for tri in coord_index:
            if len(tri) != 3 or any(idx < 1 or idx > coord_count for idx in tri):
                tfs_errors.append(
                    {
                        "id": tfs.id(),
                        "error": f"CoordIndex {tri} out of bounds for {coord_count} coords",
                    }
                )
                break

    schema_mismatch = actual_schema != expected_schema
    schema_errors = list(schema_logger.statements)
    header_errors = list(header_logger.statements)
    app_errors = list(app_logger.statements)

    error_count = (
        len(schema_errors)
        + len(header_errors)
        + len(app_errors)
        + len(guid_errors)
        + len(duplicate_guids)
        + len(tfs_errors)
        + (1 if schema_mismatch else 0)
    )

    return {
        "file": str(path),
        "name": path.name,
        "ok": error_count == 0,
        "schema": actual_schema,
        "expectedSchema": expected_schema,
        "schemaMismatch": schema_mismatch,
        "expressRules": express_rules,
        "entityCount": sum(1 for _ in ifc_file),
        "triangulatedFaceSetCount": tfs_count,
        "errorCount": error_count,
        "schemaErrorCount": len(schema_errors),
        "headerErrorCount": len(header_errors),
        "appErrorCount": len(app_errors),
        "guidErrorCount": len(guid_errors),
        "duplicateGuidCount": len(duplicate_guids),
        "tfsErrorCount": len(tfs_errors),
        "schemaErrors": schema_errors,
        "headerErrors": header_errors,
        "appErrors": app_errors,
        "guidErrors": guid_errors,
        "duplicateGuids": duplicate_guids,
        "tfsErrors": tfs_errors,
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Validate IFC files against the official IFC4X3_ADD2 schema."
    )
    parser.add_argument("files", nargs="+", type=Path, help="IFC file(s) to validate")
    parser.add_argument("--schema", default=EXPECTED_SCHEMA, help="Expected IFC schema identifier")
    parser.add_argument(
        "--no-rules",
        action="store_true",
        help="Skip EXPRESS WHERE/UNIQUE rule execution (not recommended)",
    )
    parser.add_argument("--json", action="store_true", help="Emit JSON report")
    args = parser.parse_args(argv)

    try:
        ifcopenshell, _ = _load_ifcopenshell()
        version = str(ifcopenshell.version)
        results = [
            verify_file(
                fp,
                expected_schema=args.schema,
                express_rules=not args.no_rules,
            )
            for fp in args.files
        ]
    except RuntimeError as exc:
        if args.json:
            print(json.dumps({"ok": False, "error": str(exc)}, indent=2))
        else:
            print(f"ERROR: {exc}", file=sys.stderr)
        return 2

    all_ok = all(r["ok"] for r in results)
    total_errors = sum(r["errorCount"] for r in results)

    if args.json:
        print(
            json.dumps(
                {
                    "ok": all_ok,
                    "validator": "ifcopenshell",
                    "validatorVersion": version,
                    "expectedSchema": args.schema,
                    "expressRules": not args.no_rules,
                    "count": len(results),
                    "totalErrors": total_errors,
                    "files": results,
                },
                indent=2,
            )
        )
    else:
        print(
            f"ifcopenshell {version} | schema={args.schema} | "
            f"express_rules={not args.no_rules} | files={len(results)}"
        )
        for r in results:
            status = "PASS" if r["ok"] else "FAIL"
            print(
                f"  [{status}] {r['name']}: schema={r['schema']} entities={r['entityCount']} "
                f"errors={r['errorCount']} (schema={r['schemaErrorCount']} "
                f"hdr={r['headerErrorCount']} app={r['appErrorCount']} "
                f"guid={r['guidErrorCount']} dupGuid={r['duplicateGuidCount']} "
                f"tfs={r['tfsErrorCount']})"
            )
            for item in r["schemaErrors"][:5]:
                print(f"         - {item.get('message', item)}")
            for item in r["headerErrors"][:3]:
                print(f"         - [header] {item.get('message', item)}")
            for item in r["appErrors"][:3]:
                print(f"         - [app] {item.get('message', item)}")
            for item in r["guidErrors"][:3]:
                print(f"         - [guid] {item}")
            for item in r["tfsErrors"][:3]:
                print(f"         - [tfs] {item}")
        print(f"Total errors: {total_errors}")

    return 0 if all_ok else 1


if __name__ == "__main__":
    raise SystemExit(main())
