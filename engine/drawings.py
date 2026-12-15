"""Vector architectural sheets. Metres internally, millimetres in both DXFs."""

from html import escape
from itertools import pairwise
from math import cos, pi, sin, sqrt

from design import vault_curve

STYLE = {
    "A-GRID": ("#45637a", 8, 0.82),
    "A-BASE": ("#8bb9d0", 4, 1.2),
    "A-WALL": ("#ebf6f8", 7, 2),
    "A-ROOF": ("#ade1ed", 4, 1.6),
    "A-GLAZ": ("#80c3d5", 5, 0.94),
    "A-COLS": ("#c7e8f4", 7, 1.25),
    "A-DIMS": ("#86d7da", 3, 1.15),
    "A-NOTE": ("#f3f8f7", 7, 1.1),
    "A-ACCENT": ("#f7bb70", 2, 1.85),
    "A-SIGNAL": ("#74c4d8", 4, 0.67),
}


class Drawing:
    def __init__(self):
        self.items = []
        self.paint = []

    def line(self, layer, *coords):
        self.items.append((layer, "LINE", coords))

    def circ(self, layer, u, v, r):
        self.items.append((layer, "CIRCLE", (u, v, r)))

    def label(self, u, v, s, size=13, layer="A-NOTE", align="left"):
        self.items.append((layer, "TEXT", (u, v, str(s), size, align)))

    def path(self, layer, pts, close=False):
        for a, b in pairwise([*pts, pts[0]] if close else pts):
            if a != b:
                self.line(layer, *a, *b)

    def rect(self, layer, x, y, w, h):
        self.path(layer, [(x, y), (x + w, y), (x + w, y + h), (x, y + h)], True)

    def svg(self):
        buf = [
            '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1800 1272" width="1800" height="1272">',
            '<title>Cantus | Architectural concept</title><rect width="1800" height="1272" fill="#0b2135"/>',
            '<g stroke-linejoin="round" stroke-linecap="round" fill="none">',
        ]
        buf.extend(self.paint)
        for layer, typ, values in self.items:
            color, _, weight = STYLE[layer]
            stroke = f'stroke="{color}" stroke-width="{weight}"'
            if typ == "LINE":
                x, y, a, b = values
                buf.append(f'<path d="M{x:.2f} {y:.2f}L{a:.2f} {b:.2f}" {stroke}/>')
            elif typ == "CIRCLE":
                x, y, r = values
                buf.append(f'<circle cx="{x:.2f}" cy="{y:.2f}" r="{r:.2f}" {stroke}/>')
            else:
                x, y, s, h, align = values
                anchor = {"center": "middle", "right": "end", "left": "start"}[align]
                buf.append(
                    f'<text x="{x:.2f}" y="{y:.2f}" text-anchor="{anchor}" font-family="DejaVu Sans Mono,monospace" font-size="{h}" fill="{color}" xml:space="preserve">{escape(s)}</text>'
                )
        return "\n".join(buf + ["</g></svg>"])

    def dxf(self, origin, factor, plan=False):
        # Classic ASCII DXF. No proxy entities, external references or font files.
        buf = []

        def put(*args):
            for v in args:
                buf.append(f"{v:.4f}" if isinstance(v, float) else str(v))

        def XY(x, y):
            a = (x - origin[0]) * factor
            b = (y - origin[1]) * factor
            return (b, a) if plan else (a, -b)

        def pt(code, x, y):
            a, b = XY(x, y)
            put(code, a, code + 10, b, code + 20, 0)

        put(
            0,
            "SECTION",
            2,
            "HEADER",
            9,
            "$ACADVER",
            1,
            "AC1009",
            9,
            "$INSUNITS",
            70,
            4,
            9,
            "$MEASUREMENT",
            70,
            1,
        )
        put(9, "$EXTMIN")
        pt(10, *((origin[0] - 70, origin[1] - 170) if plan else (0, 1272)))
        put(9, "$EXTMAX")
        pt(10, *((origin[0] + 490, origin[1] + 170) if plan else (1800, 0)))
        put(
            0,
            "ENDSEC",
            0,
            "SECTION",
            2,
            "TABLES",
            0,
            "TABLE",
            2,
            "LTYPE",
            70,
            1,
            0,
            "LTYPE",
            2,
            "CONTINUOUS",
            70,
            0,
            3,
            "Solid line",
            72,
            65,
            73,
            0,
            40,
            0.0,
            0,
            "ENDTAB",
        )
        put(0, "TABLE", 2, "LAYER", 70, len(STYLE) + 1)
        for name, idx in [("0", 7)] + [(k, v[1]) for k, v in STYLE.items()]:
            put(0, "LAYER", 2, name, 70, 0, 62, idx, 6, "CONTINUOUS")
        put(
            0,
            "ENDTAB",
            0,
            "TABLE",
            2,
            "STYLE",
            70,
            1,
            0,
            "STYLE",
            2,
            "STANDARD",
            70,
            0,
            40,
            0,
            41,
            1,
            50,
            0,
            71,
            0,
            42,
            200,
            3,
            "txt",
            4,
            "",
            0,
            "ENDTAB",
        )
        put(0, "ENDSEC", 0, "SECTION", 2, "BLOCKS", 0, "ENDSEC", 0, "SECTION", 2, "ENTITIES")
        for layer, typ, v in self.items:
            put(0, typ, 8, layer)
            pt(10, v[0], v[1])
            if typ == "LINE":
                pt(11, v[2], v[3])
            elif typ == "CIRCLE":
                put(40, v[2] * factor)
            else:
                x, y, s, h, align = v
                put(
                    40,
                    h * factor * 0.77,
                    1,
                    s,
                    7,
                    "STANDARD",
                    72,
                    {"left": 0, "center": 1, "right": 2}[align],
                )
                pt(11, x, y)
        put(0, "ENDSEC", 0, "EOF")
        return "\n".join(buf) + "\n"


def draw(out, d, a):
    D = Drawing()
    S = d["stations"]
    B = d["bays"]
    ix = d["crossing"]
    C = S[ix]
    vault = d["style"] == "vault"
    K = d["scale"]
    U = 12.9
    L = 36
    W = max(t["width"] for t in S)

    def mm(v):
        return str(round(v * K * 1000))

    def m(v):
        return f"{v * K:.2f}"

    wall = "A-WALL"
    gl = "A-GLAZ"
    grid = "A-GRID"
    col = "A-COLS"
    r = "A-ROOF"
    dim = "A-DIMS"
    hot = "A-ACCENT"
    txt = D.label
    seg = D.line
    ring = D.circ

    def hdim(x1, x2, y, text, h=12):
        seg(dim, x1, y, x2, y)
        for x in (x1, x2):
            seg(dim, x - 3, y + 4, x + 3, y - 4)
        txt((x1 + x2) / 2, y - 6, text, h, dim, "center")

    def vdim(y1, y2, x, text):
        seg(dim, x, y1, x, y2)
        for y in (y1, y2):
            seg(dim, x - 4, y + 3, x + 4, y - 3)
        txt(x + 8, (y1 + y2) / 2 + 5, text, 12, dim)

    def heading(x, y, no, title):
        txt(x, y, no, 16, hot)
        txt(x + 45, y, title, 16)

    def linexy(layer, fn, x, y, u, v):
        seg(layer, *fn(x, y), *fn(u, v))

    def trace(layer, fn, pts, closed=False):
        D.path(layer, [fn(*p) for p in pts], closed)

    def arch(fn, x, w, z, tip, n):
        h = tip - min(w * 1.4, (tip - z) * 0.47)

        def top(u):
            return h + (tip - h) * sqrt(max(0, 4 - (abs(u) + 1) ** 2) / 3)

        trace(
            col,
            fn,
            [(x - w, z)] + [(x + w * j / 12, top(j / 12)) for j in range(-12, 13)] + [(x + w, z)],
            True,
        )
        for j in range(1, n):
            u = 2 * j / n - 1
            linexy(gl, fn, x + u * w, z, x + u * w, top(u))
        for v in [0.31, 0.64]:
            linexy(gl, fn, x - w, z + (h - z) * v, x + w, z + (h - z) * v)

    D.rect(grid, 23, 23, 1754, 1226)
    for yy in (99, 756, 1202):
        seg(grid, 23, yy, 1777, yy)
    seg(grid, 830, 99, 830, 1202)
    seg(grid, 1390, 99, 1390, 756)
    txt(54, 72, "C A N T U S", 30)
    txt(334, 69, ("VAULTED HALL" if vault else "TERRACED HALL") + "    /    SPATIAL STUDY", 21, hot)
    txt(1740, 66, "01    ARCHITECTURAL CONCEPT    /    MODEL UNITS  mm", 16, "A-NOTE", "right")
    heading(53, 139, "01", "LONG ELEVATION    /    EAST")
    heading(861, 139, "02", "TRANSVERSE SECTION    /    A-A")
    heading(1413, 139, "03", "BAY SCHEDULE")
    heading(53, 794, "04", "GROUND PLAN    /    ENTRY AT LEFT")
    heading(861, 794, "05", "RECORDING    /    TIME AND FREQUENCY")
    left_origin = 425 - U * 18
    Z = 692
    P = 1002
    T = 1090

    def ex(y, z):
        return (left_origin + U * y, Z - U * z)

    def sx(x, z):
        return (T + U * x, Z - U * z)

    def plan(x, y):
        return (left_origin + U * y, P + U * x)

    # The lantern and cupola use the same drum, levels and upper cap as the 3D mesh.
    def tower(fn, x, base):
        b, h, c, top = d["drum"], d["tierheight"], d["cap"], d["top"]
        for sign in (-1, 1):
            join = base
            if fn is ex:
                yy = x + sign * 3.45
                pair = next((p, q) for p, q in pairwise(S) if p["y"] <= yy <= q["y"])
                p, q = pair
                join = p["peak"] + (yy - p["y"]) * (q["peak"] - p["peak"]) / (q["y"] - p["y"])
            trace(wall, fn, [(x + sign * 3.45, join), (x + sign * 3.45, b), (x + sign * 3.65, b)])
        for z in [b - 0.21, b, b + h - 0.13, b + h]:
            linexy(wall, fn, x - 3.6, z, x + 3.6, z)
        for j in range(-8, 9):
            linexy(col if j % 4 == 0 else gl, fn, x + j * 0.41, b, x + j * 0.41, b + h)
        if vault:
            for k in [-1, -0.42, 0.42, 1]:
                trace(
                    r,
                    fn,
                    [
                        (x + k * rad * 0.924, b + h + c * u)
                        for rad, u in [
                            (3.93, 0),
                            (3.10, 0.12),
                            (2.45, 0.32),
                            (0.73, 0.79),
                            (0.17, 1),
                        ]
                    ],
                )
        else:
            for j in range(5):
                q = (6.68 - j * 1.12) / sqrt(2)
                z = b + h + c * j / 5
                trace(
                    r,
                    fn,
                    [(x - q, z), (x + q, z), (x + q - 0.97, z + c / 5), (x - q + 0.97, z + c / 5)],
                    True,
                )
        linexy(hot, fn, x, b + h + c, x, top)

    for fn, x0, x1 in [(ex, -0.8, L + 0.8), (sx, -W - 1, W + 1)]:
        for j in range(5):
            linexy("A-BASE", fn, x0 - j * 0.18, -j * 0.2, x1 + j * 0.18, -j * 0.2)
    # Long elevation.
    for p in S:
        y, e, g = p["y"], p["edge"], p["spring"]
        linexy(grid, ex, y, -0.3, y, p["peak"] + 0.4)
        trace(
            col, ex, [(y - 0.32, 0), (y - 0.32, e + 0.8), (y + 0.32, e + 0.8), (y + 0.32, 0)], True
        )
        if vault:
            for z in (e + 0.77, g + 0.42):
                trace(col, ex, [(y - 0.29, z), (y, z + 1.54), (y + 0.29, z)], True)
            trace(
                col,
                ex,
                [
                    (y - 0.25, e + 2.1),
                    (y - 0.25, g + 0.42),
                    (y + 0.25, g + 0.42),
                    (y + 0.25, e + 2.1),
                ],
            )
    for key in ("edge", "spring", "peak"):
        trace(r, ex, [(p["y"], p[key]) for p in S])
    for q in d["roof"][::3]:
        linexy(grid, ex, q[0], q[17], q[0], q[1])
    for i, b in enumerate(B):
        p, q = S[i : i + 2]
        y = (p["y"] + q["y"]) / 2
        dy = q["y"] - p["y"]
        bot = min(p["edge"], q["edge"])
        hi = min(p["spring"], q["spring"])
        if vault:
            arch(ex, y, dy * 0.315, 1.17, bot - 0.42, b["lights"])
            for s in (-1, 1):
                arch(
                    ex,
                    y + s * 0.194 * dy,
                    0.147 * dy,
                    max(p["edge"], q["edge"]) + 1.94,
                    hi - 0.46,
                    2,
                )
            linexy(col, ex, p["y"], p["edge"] + 1.6, q["y"], q["edge"] + 1.6)
        else:
            for j in range(b["lights"]):
                a0 = y + dy * ((j + 0.5) / b["lights"] - 0.5)
                w = dy * 0.34 / b["lights"]
                trace(
                    gl,
                    ex,
                    [(a0 - w, 1.42), (a0 + w, 1.42), (a0 + w, hi - 0.88), (a0 - w, hi - 0.88)],
                    True,
                )
            for f in (0.37, 0.68):
                linexy(
                    r,
                    ex,
                    p["y"],
                    p["spring"] + f * (p["peak"] - p["spring"]),
                    q["y"],
                    q["spring"] + f * (q["peak"] - q["spring"]),
                )
        txt(*ex(y, -2.24), f"{i + 1:02}", 13, hot, "center")
    tower(ex, C["y"], C["peak"] - 0.42)
    vdim(Z - U * d["top"], Z, left_origin - 77, mm(d["top"]))
    for h in [0, d["top"]]:
        seg(grid, left_origin - 82, Z - U * h, left_origin - 10, Z - U * h)
    # A transverse cut through the selected bay transition.
    w, g, e, t = C["width"], C["spring"], C["edge"], C["peak"]
    cross = d["roof"][B[ix]["start"]]
    for sign in (-1, 1):
        for x, high, rad in [(w, e, 0.34), (6, g if vault else g - 0.48, 0.43)]:
            trace(
                wall,
                sx,
                [
                    (sign * x - rad, 0),
                    (sign * x - rad, high),
                    (sign * x + rad, high),
                    (sign * x + rad, 0),
                ],
                True,
            )
            for z in [0.33, high - 0.4]:
                linexy(col, sx, sign * x - 0.64, z, sign * x + 0.64, z)
        trace(r, sx, [(sign * j * 6.23 / 16, cross[j + 1]) for j in range(17)])
        linexy(r, sx, sign * 5.84, e + 1.6, sign * (w + (0.30 if vault else 1.08)), e)
        if vault:
            for off in (-0.22, 0.23):
                trace(
                    col,
                    sx,
                    [
                        (
                            sign * (w + (6 - w) * j / 20),
                            e + 0.44 + (g - e - 2.09) * j / 20 + 0.74 * sin(pi * j / 20) + off,
                        )
                        for j in range(21)
                    ],
                )
            linexy(col, sx, sign * w, e, sign * w, e + 1.14)
        else:
            for f in (0.37, 0.68):
                z = t - (t - g) * (1 - f)
                u = (1 - f) * 6.24
                linexy(col, sx, sign * u, z + 0.42, sign * (u + 1.21), z + 0.12)
    if vault:
        for z0 in (-0.14, 0.14):
            trace(col, sx, [(x, z + z0) for x, z in vault_curve(d, ix)])
    tower(sx, 0, cross[9] + (cross[10] - cross[9]) * (3.45 * 16 / 6.23 - 8))
    seg(grid, T, Z - U * t, T, Z)
    txt(T, Z - 42, "CENTRAL HALL", 13, hot, "center")
    hdim(T - 6 * U, T + 6 * U, 737, mm(12))
    hdim(T - w * U, T - 6 * U, 737, mm(w - 6), 11)
    hdim(T + 6 * U, T + w * U, 737, mm(w - 6), 11)
    vdim(Z - U * e, Z, T + w * U + 30, mm(e))
    # Plan only is also written at the project origin in the model's coordinate system.
    planstart = len(D.items)
    for i, p in enumerate(S):
        for sign in [-1, 1]:
            for x, rad in [(6, 0.44), (p["width"], 0.32 if vault else 0.40)]:
                ring(col, *plan(sign * x, p["y"]), rad * U)
                ring(wall, *plan(sign * x, p["y"]), rad * 1.44 * U)
            if vault:
                trace(
                    wall,
                    plan,
                    [
                        (sign * (p["width"] + a), p["y"] + b)
                        for a, b in [(-0.13, -0.34), (0.96, -0.34), (0.96, 0.34), (-0.13, 0.34)]
                    ],
                    True,
                )
            if i < len(B):
                q = S[i + 1]
                for j in [0, -0.21]:
                    if vault:
                        linexy(
                            wall,
                            plan,
                            sign * (p["width"] + j),
                            p["y"],
                            sign * (q["width"] + j),
                            q["y"],
                        )
                    else:
                        linexy(wall, plan, sign * (6 + j), p["y"], sign * (6 + j), q["y"])
                u, v = (0.24, 0.76)
                aa = p["width"] if vault else 6
                bb = q["width"] if vault else 6
                linexy(
                    gl,
                    plan,
                    sign * (aa + (bb - aa) * u + 0.08),
                    p["y"] + (q["y"] - p["y"]) * u,
                    sign * (aa + (bb - aa) * v + 0.08),
                    p["y"] + (q["y"] - p["y"]) * v,
                )
    for p, sgn in [(S[0], 1), (S[-1], -1)]:
        for sign in [-1, 1]:
            for z in [-0.2, 0.2]:
                linexy(wall, plan, 1.95 * sign, p["y"] + z, p["width"] * sign, p["y"] + z)
            linexy(col, plan, 1.95 * sign, p["y"], 1.95 * sign, p["y"] + sgn * 1.95)
            trace(
                gl,
                plan,
                [
                    (sign * 1.95 * (1 - cos(j * pi / 32)), p["y"] + sgn * 1.95 * sin(j * pi / 32))
                    for j in range(17)
                ],
            )
    for k in range(6):
        linexy("A-BASE", plan, -4.9, -1.25 - k * 0.49, 4.9, -1.25 - k * 0.49)
    clean = Drawing()
    clean.items = D.items[planstart:].copy()
    (out / "Plan.dxf").write_text(clean.dxf((left_origin, P), 1000 * K / U, True), encoding="ascii")
    for i, p in enumerate(S):
        linexy(grid, plan, -p["width"] - 0.9, p["y"], p["width"] + 0.95, p["y"])
        if not i:
            continue
        prev = S[i - 1]
        delta = p["y"] - prev["y"]
        hdim(left_origin + prev["y"] * U, left_origin + p["y"] * U, 824, mm(delta), 11)
        txt(*plan(3.82, (p["y"] + prev["y"]) / 2), f"{i:02}", 12, hot, "center")
    hdim(left_origin, left_origin + L * U, 1192, "TOTAL  " + mm(L))
    x = left_origin + C["y"] * U
    seg(hot, x, P - w * U - 12, x, P + w * U + 12)
    for h in [P - w * U - 11, P + w * U + 11]:
        txt(x + 8, h + 4, "A", 14, hot)
    seg(dim, left_origin - 112, P, left_origin - 72, P)
    seg(dim, left_origin - 72, P, left_origin - 82, P - 4)
    seg(dim, left_origin - 72, P, left_origin - 82, P + 4)
    txt(left_origin - 113, P - 13, "ENTRY", 12, dim)
    vdim(
        P - S[-1]["width"] * U,
        P + S[-1]["width"] * U,
        left_origin + L * U + 21,
        mm(2 * S[-1]["width"]),
    )
    # Right-hand schedule and source data.
    txt(1415, 182, "BAY", 13, dim)
    for x, s in [(1535, "END s"), (1635, "WIDTH m"), (1742, "APEX m")]:
        txt(x, 182, s, 13, dim, "right")
    for i, b in enumerate(B):
        y = 218 + i * 29
        seg(grid, 1414, y - 20, 1747, y - 20)
        txt(1418, y, f"{i + 1:02}", 14, hot)
        for x, v in [
            (1535, f"{b['to_s']:.1f}"),
            (1635, m(S[i]["width"] + S[i + 1]["width"])),
            (1742, m((S[i]["peak"] + S[i + 1]["peak"]) / 2)),
        ]:
            txt(x, y, v, 14, "A-NOTE", "right")
    for j, (name, value) in enumerate(
        [
            ("HALL LENGTH", m(L) + " m"),
            ("MAX. PIER SPAN", m(2 * W) + " m"),
            ("FINIAL HEIGHT", m(d["top"]) + " m"),
            ("CUT A-A", f"{C['time']:.1f} s"),
        ]
    ):
        y = 603 + j * 36
        txt(1416, y, name, 14, dim)
        txt(1743, y, value, 15, "A-NOTE", "right")
    # SVG contains the full heat map. DXF carries reduced vector traces.
    x0 = 973
    y0 = 842
    sw = 760
    sh = 204
    for i, levels in enumerate(a["levels"]):
        for j, v in enumerate(levels):
            x = x0 + i * sw / 120
            y = y0 + (31 - j) * sh / 32
            if v < 4:
                continue
            rgb = (
                round(22 + v * 0.21 + max(0, v - 198) * 3),
                round(47 + 0.58 * v),
                round(68 + 0.55 * v - max(0, v - 196) * 1.4),
            )
            color = "#%02x%02x%02x" % rgb
            D.paint.append(
                f'<rect x="{x:.2f}" y="{y:.2f}" width="{sw / 120 + 0.14:.2f}" height="{sh / 32 + 0.14:.2f}" fill="{color}"/>'
            )
    for j in range(8):
        y = y0 + sh * (1 - j / 8)
        txt(951, y - 6, str(32 * 2**j) + " Hz", 12, dim, "right")
        pts = [
            (x0 + (i + 0.5) * sw / 120, y - sum(v[4 * j : 4 * j + 4]) / (4 * 255) * sh / 8)
            for i, v in enumerate(a["levels"])
        ]
        D.path("A-SIGNAL", pts)
    for i, p in enumerate(S):
        x = x0 + p["time"] / d["seconds"] * sw
        seg(hot if i == ix else "A-BASE", x, y0 - 3, x, y0 + sh + 8)
        if i < len(B):
            txt(x + 5, y0 + sh + 25, f"{i + 1:02}", 12, hot)
    txt(x0, 1103, "0 s", 14)
    txt(x0 + sw, 1103, f"{d['seconds']:.1f} s", 14, "A-NOTE", "right")
    txt(864, 1149, "LOW BANDS   /   AISLE WIDTH", 15)
    txt(864, 1177, "HIGH BANDS  /   WINDOW DIVISIONS", 15)
    txt(1260, 1149, "MID BANDS   /   SPRING HEIGHT", 15)
    txt(1260, 1177, "LEVEL       /   ROOF RISE", 15)
    txt(53, 1234, "CANTUS    /    PRELIMINARY GEOMETRY ONLY    /    NOT FOR CONSTRUCTION", 14, hot)
    txt(
        1740,
        1234,
        "WIDTH AT BAY MIDPOINT    /    DIMENSIONS GOVERN    /    DXF  1:1",
        13,
        dim,
        "right",
    )
    (out / "Blueprint.svg").write_text(D.svg(), encoding="utf-8")
    (out / "Blueprint.dxf").write_text(D.dxf((0, 1272), 1000 * K / U), encoding="ascii")
