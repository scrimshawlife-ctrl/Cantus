"""Optional read-back of the creator's CAD cuts using an independent DXF library.
Run after node live/maker-check.mjs with ezdxf 1.4.3 available.
"""

import json
import math
import sys
from io import StringIO
from pathlib import Path
from zipfile import ZipFile

import ezdxf

folder = Path(sys.argv[1]) if len(sys.argv) > 1 else Path("reports/creator")
catalog = json.loads((folder / "checks.json").read_text(encoding="utf-8"))
results = []
for item in catalog["checks"]:
    with ZipFile(folder / (item["id"] + ".zip")) as files:
        for i, name in enumerate(("Plan", "Section-A", "Section-B")):
            doc = ezdxf.read(StringIO(files.read(name + ".dxf").decode("ascii"), newline=None))
            model = list(doc.modelspace())
            audit = doc.audit()
            assert not audit.errors, [(issue.code, issue.message) for issue in audit.errors]
            assert doc.units == 4
            assert len(model) == item["segments"][i]
            assert all(line.dxftype() == "LINE" for line in model)
            assert all(
                math.isfinite(v)
                for line in model
                for point in (line.dxf.start, line.dxf.end)
                for v in point
            )
            zero = sum(line.dxf.start.distance(line.dxf.end) < 1e-7 for line in model)
            if audit.fixes:
                print(item["id"], name, [(issue.code, issue.message) for issue in audit.fixes[:2]])
            results.append(
                dict(
                    family=item["id"],
                    view=name,
                    lines=len(model),
                    units="mm",
                    zero=zero,
                    fixes=len(audit.fixes),
                )
            )
assert len(results) == 39
assert not any(row["zero"] or row["fixes"] for row in results)
print(
    "CAD reader",
    ezdxf.__version__,
    len(results),
    "views",
    sum(r["lines"] for r in results),
    "lines",
    sum(r["zero"] for r in results),
    "zero-length",
    sum(r["fixes"] for r in results),
    "repairs",
)
(folder / "cad-check.json").write_text(
    json.dumps(dict(ezdxf=ezdxf.__version__, views=results), indent=2) + "\n", encoding="utf-8"
)
