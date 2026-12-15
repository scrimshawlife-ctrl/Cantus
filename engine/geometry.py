"""Analytic metre-space geometry. The plan's +Y axis follows recording time."""

from collections import defaultdict
from itertools import pairwise
from math import cos, pi, sin, sqrt, tau

import bpy
from design import vault_curve
from mathutils import Vector


class Mesh:
    def __init__(self, materials):
        self.mats = materials
        self.parts = defaultdict(lambda: [[], []])
        self.group = "01 Base"

    def add(self, mat, vs, fs):
        v, f = self.parts[self.group, mat]
        o = len(v)
        v.extend(vs)
        f.extend(tuple(o + k for k in face) for face in fs)

    def face(self, m, *p):
        self.add(m, p, [tuple(range(len(p)))])

    def prism(self, m, a, b):
        n = len(a)
        self.add(
            m,
            list(a) + list(b),
            [tuple(reversed(range(n))), tuple(range(n, n * 2))]
            + [(i, (i + 1) % n, (i + 1) % n + n, i + n) for i in range(n)],
        )

    def box(self, m, x, y, z, w, d, h):
        r, s = w / 2, d / 2
        self.prism(
            m,
            [(x - r, y - s, z), (x + r, y - s, z), (x + r, y + s, z), (x - r, y + s, z)],
            [
                (x - r, y - s, z + h),
                (x + r, y - s, z + h),
                (x + r, y + s, z + h),
                (x - r, y + s, z + h),
            ],
        )

    def taper(self, m, x, y, z, r, t, h, n=8, theta=pi / 8):
        def row(rad, zz):
            return [
                (x + rad * cos(i * tau / n + theta), y + rad * sin(i * tau / n + theta), zz)
                for i in range(n)
            ]

        self.prism(m, row(r, z), row(max(t, 0.001), z + h))

    def rod(self, m, p, q, r, n=6):
        a, b = Vector(p), Vector(q)
        v = b - a
        if v.length < 0.0001:
            return
        u = v.orthogonal().normalized() * r
        w = v.normalized().cross(u)
        off = [cos(tau * j / n) * u + sin(tau * j / n) * w for j in range(n)]
        self.prism(m, [tuple(a + t) for t in off], [tuple(b + t) for t in off])

    def path(self, m, points, r, n=6):
        for a, b in pairwise(points):
            self.rod(m, a, b, r, n)

    def build(self, scale):
        for (group, material), (v, f) in self.parts.items():
            if not f:
                continue
            c = bpy.data.collections.get(group)
            if not c:
                c = bpy.data.collections.new(group)
                bpy.context.scene.collection.children.link(c)
            mesh = bpy.data.meshes.new(group + " / " + material)
            mesh.from_pydata(v, [], f)
            if mesh.validate(verbose=False):
                raise RuntimeError(f"Invalid geometry {group}, {material}")
            mesh.update()
            obj = bpy.data.objects.new(mesh.name, mesh)
            obj.scale = (scale,) * 3
            mesh.materials.append(self.mats[material])
            c.objects.link(obj)
            if material in ("Ashlar", "Travertine", "Paving") and group[0] != "9":
                bevel = obj.modifiers.new("Cut edge", "BEVEL")
                bevel.width = 0.025
                bevel.segments = 2
                bevel.limit_method = "ANGLE"
                bevel.angle_limit = 0.48
                bevel.use_clamp_overlap = True
        return sum(len(x[0]) for x in self.parts.values())


A = "Ashlar"
S = "Travertine"
R = "Copper"
G = "Brass"
D = "Bronze"
P = "Paving"


def arch(u):
    return 1.0 - (1.0 - u * u) ** 0.5


def pointed(u):
    return sqrt(max(0, 4 - (abs(u) + 1) ** 2) / 3)


def architecture(d, M):
    st = d["stations"]
    bays = d["bays"]
    vault = d["style"] == "vault"
    X = st[d["crossing"]]["y"]
    W = max(p["width"] for p in st)
    box, rod, path, taper, face = M.box, M.rod, M.path, M.taper, M.face
    # Every finished floor is at elevation zero, including the porch.
    for i in range(5):
        border = 1.65 - i * 0.26
        M.box(P if i < 4 else S, 0, 18, -1 + i * 0.20, 2 * (W + border), 36 + 2 * border, 0.2)
    for j in range(6):
        box(S, 0, -1.68 - 0.49 * j, -1.2, 10 - j * 0.13, 1.16, 1.19 - 0.165 * j)
    for i in (-1, 1):
        box(D, i * 4.27, -3.1, -0.96, 0.075, 3.8, 0.024)

    def arch_frame(xyz, width, bottom, peak, mat, radius=0.1, shape=True):
        span = width / 2
        spring = peak - min((peak - bottom) * 0.56, span * 1.48)
        pts = [xyz(-span, bottom), xyz(-span, spring)]
        pts.extend(
            xyz(span * i / 12, spring + (peak - spring) * pointed(i / 12)) for i in range(-11, 13)
        )
        pts.append(xyz(span, bottom))
        path(mat, pts, radius, 8)

    def lancet(mapper, span, base, tip, lights, border=0.13):
        # Mapper accepts width along the wall, world height, and outward offset.
        spring = tip - min(span * 1.40, (tip - base) * 0.47)
        for i in range(lights * 4):
            a = -1 + 2 * i / (lights * 4)
            b = -1 + 2 * (i + 1) / (lights * 4)
            h = spring + (tip - spring) * pointed(a)
            k = spring + (tip - spring) * pointed(b)
            mat = ["Honey", "Opal", "Amber", "Opal"][(i // 4) % 4]
            face(
                mat,
                mapper(a * span, base, 0.012),
                mapper(b * span, base, 0.012),
                mapper(b * span, k, 0.012),
                mapper(a * span, h, 0.012),
            )
        arch_frame(lambda t, z: mapper(t, z, 0.05), 2 * span, base, tip, S, border)
        for j in range(1, lights):
            u = 2 * j / lights - 1
            rod(
                D,
                mapper(u * span, base, 0.032),
                mapper(u * span, spring + (tip - spring) * pointed(u), 0.032),
                0.032,
            )
        for u in [0.31, 0.64]:
            z = base + (spring - base) * u
            rod(D, mapper(-span, z, 0.041), mapper(span, z, 0.041), 0.026)
        rod(S, mapper(-span - 0.08, base, 0.05), mapper(span + 0.08, base, 0.05), border * 1.2)

    def rose(y, z, r, petals):
        def circle(rad, dy=0):
            return [
                (rad * cos(tau * j / 80), y + dy, z + rad * sin(tau * j / 80)) for j in range(81)
            ]

        ring = circle(r)
        for j in range(80):
            face(["Opal", "Amber", "Honey", "Lapis"][j % 4], (0, y, z), ring[j], ring[j + 1])
        for rad, dy, w, m in [
            (1, -0.07, 0.16, S),
            (1.105, -0.08, 0.085, A),
            (1.155, -0.04, 0.07, G),
            (0.81, -0.14, 0.04, D),
            (0.23, -0.14, 0.07, G),
            (0.16, -0.16, 0.04, S),
        ]:
            path(m, circle(rad * r, dy), w, 8)
        for j in range(petals):
            v = tau * j / petals

            def pt(u, k):
                return (r * (cos(v) * u - sin(v) * k), y - 0.11, z + r * (sin(v) * u + cos(v) * k))

            rod(S, pt(0.21, 0), pt(1, 0), 0.035)
            path(
                G,
                [pt(0.58 + 0.34 * cos(tau * k / 20), 0.095 * sin(tau * k / 20)) for k in range(21)],
                0.031,
            )

    def pin(x, y, z, h=0.95):
        box(A, x, y, z, 0.51, 0.51, h * 0.25)
        box(S, x, y, z + h * 0.25, 0.61, 0.61, 0.09)
        taper(R, x, y, z + h * 0.25 + 0.09, 0.40, 0.04, h * 0.76, 4, pi / 4)
        taper(G, x, y, z + h + 0.09, 0.056, 0.022, 0.27)

    def post(x, y, h, rad=0.36, stone=A):
        taper(stone, x, y, 0, rad * 1.04, rad * 0.85, h, 12)
        for z, r, t in [
            (0, 1.52, 0.31),
            (0.31, 1.25, 0.12),
            (h - 0.45, 1.23, 0.14),
            (h - 0.25, 1.48, 0.25),
        ]:
            taper(S, x, y, z, r * rad, r * rad, t, 12)
        taper(G, x, y, h - 0.57, rad * 1.04, rad * 1.04, 0.065, 12)

    M.group = "02 Piers"
    for k, v in enumerate(st):
        yy, E, B = v["y"], v["edge"], v["spring"]
        for side in [-1, 1]:
            x = side * v["width"]
            post(x, yy, E, 0.31 if vault else 0.4)
            post(6 * side, yy, B if vault else B - 0.48, 0.44)
            if vault:
                for level, ext, high in [
                    (0, 0.68, 0.62),
                    (0.62, 0.44, E - 0.92),
                    (E - 0.30, 0.33, 1.16),
                ]:
                    box(A, x + side * ext * 0.53, yy, level, 0.59 + ext, 0.67, high)
                for h in [0.62, E * 0.57, E - 0.30, E + 0.74]:
                    box(S, x + side * 0.31, yy, h, 1.19, 0.82, 0.13)
                pin(x + side * 0.25, yy, E + 0.87, 1.65)
                box(A, 6 * side, yy, B - 4.75, 0.74, 0.88, 5.12)
                box(S, 6 * side, yy, B + 0.16, 0.95, 0.99, 0.18)
                pin(6 * side, yy, B + 0.37, 1.46)
                # Curved buttresses tie the aisle piers to each clerestory station.
                for dz, mat, r in [(0.23, S, 0.18), (-0.22, A, 0.22)]:
                    pts = []
                    for m in range(15):
                        u = m / 14
                        xx = x * (1 - u) + side * 6 * u
                        zz = (E + 0.44) * (1 - u) + (B - 1.65) * u + 0.74 * sin(pi * u) + dz
                        pts.append((xx, yy, zz))
                    path(mat, pts, r, 8)
                path(G, [(xx, yy, zz + 0.75) for xx, _, zz in pts], 0.029)
            else:
                for inset in (0.0, 0.26, 0.51):
                    box(D, x, yy, E - 0.52 + inset, 1.13 + inset * 1.3, 1.19 + inset * 1.22, 0.16)
            if k < len(bays):
                nv = st[k + 1]
                if vault:
                    u = nv["y"] - yy
                    arch_frame(lambda t, z: (6 * side, yy + u / 2 + t, z), u, 0, 8.36, S, 0.21)
    # Light, openings and lower aisles.
    for i, bay in enumerate(bays):
        p, q = st[i : i + 2]
        y0, y1 = p["y"], q["y"]
        span = y1 - y0
        for side in (-1, 1):
            x0 = side * p["width"]
            x1 = side * q["width"]
            e0, e1 = p["edge"], q["edge"]
            b0, b1 = p["spring"], q["spring"]

            def outer(t, z, o=0):
                u = t / span + 0.5
                return (x0 * (1 - u) + x1 * u + side * o, y0 + u * span, z)

            def upper(t, z, o=0):
                return (side * (6 + o), y0 + span / 2 + t, z)

            M.group = "03 Aisles"
            if vault:

                def wall(mapper, z0, z1, h0, h1, mat):
                    face(
                        mat,
                        mapper(-span / 2, z0),
                        mapper(span / 2, z1),
                        mapper(span / 2, h1),
                        mapper(-span / 2, h0),
                    )

                wall(outer, 0, 0, e0, e1, A)
                wall(upper, e0 + 1.29, e1 + 1.29, b0, b1, A)
                for height, thick in [(0.21, 0.24), (0.93, 0.09)]:
                    rod(S, outer(-span / 2, height, 0.05), outer(span / 2, height, 0.05), thick, 8)
                lancet(outer, span * 0.315, 1.17, min(e0, e1) - 0.42, bay["lights"])
                top = min(b0, b1) - 0.46
                bot = max(e0, e1) + 1.94
                for si in (-1, 1):
                    lancet(
                        lambda t, z, o: upper(si * span * 0.194 + t, z, o),
                        span * 0.147,
                        bot,
                        top,
                        2,
                        0.085,
                    )
            else:
                # Open ambulatory around a dark, carved inner hall.
                face(
                    D,
                    upper(-span / 2, 0),
                    upper(span / 2, 0),
                    upper(span / 2, b1),
                    upper(-span / 2, b0),
                )
                for j in range(bay["lights"]):
                    off = span * ((j + 0.5) / bay["lights"] - 0.5)
                    hw = span * 0.34 / bay["lights"]
                    face(
                        "Honey",
                        *[
                            upper(t, z, 0.03)
                            for t, z in [
                                (off - hw, 1.42),
                                (off + hw, 1.42),
                                (off + hw, b1 - 0.88),
                                (off - hw, b0 - 0.88),
                            ]
                        ],
                    )
                rod(G, (x0, y0, e0 - 0.19), (x1, y1, e1 - 0.19), 0.11)
                rod(D, (x0, y0, e0 - 0.44), (x1, y1, e1 - 0.44), 0.19)
                for j in range(bay["lights"] + 1):
                    t = span * (j / (bay["lights"] + 1) - 0.5) + 0.18
                    rod(G, outer(t, e0 - 0.5), outer(t, e0 - 0.97), 0.042)
            M.group = "04 Roof"
            for m in range(6):

                def aisle(k, u):
                    v = st[k]
                    delta = 0.30 if vault else 1.08
                    return (
                        side * (5.84 + (v["width"] + delta - 5.84) * u),
                        v["y"],
                        v["edge"] + 1.6 * (1 - u) + (0.43 * u**6 if not vault else 0),
                    )

                u, v = m / 6, (m + 1) / 6
                face(R, aisle(i, u), aisle(i + 1, u), aisle(i + 1, v), aisle(i, v))
                if m == 5:
                    rod(G, aisle(i, v), aisle(i + 1, v), 0.115)
                    rod(
                        D,
                        Vector(aisle(i, v)) - Vector((0, 0, 0.16)),
                        Vector(aisle(i + 1, v)) - Vector((0, 0, 0.16)),
                        0.105,
                    )
            for j in range(1, 8):
                u = j / 8
                path(
                    R,
                    [
                        Vector(aisle(i, m / 6)).lerp(Vector(aisle(i + 1, m / 6)), u)
                        for m in range(7)
                    ],
                    0.028,
                    5,
                )
    M.group = "05 Nave"
    for side in (-1, 1):

        def roofline(row):
            return [(side * 6.23 * j / 16, row[0], row[j + 1]) for j in range(17)]

        for i, (row, nxt) in enumerate(pairwise(d["roof"])):
            lo, hi = roofline(row), roofline(nxt)
            for j in range(16):
                face(R, lo[j], lo[j + 1], hi[j + 1], hi[j])
            rod(G, lo[-1], hi[-1], 0.12)
            if side == 1:
                rod(G, lo[0], hi[0], 0.155)
            path(D if i % 4 else G, lo, 0.021 if i % 4 else 0.048, 5)
        if not vault:
            # Successive copper eaves echo the transverse spectrum.
            for tier in [0, 1]:
                for p, q in pairwise(st):

                    def ledge(v, k):
                        t = 0.37 + tier * 0.31
                        x = (1 - t) * 6.24
                        h = v["peak"] - (v["peak"] - v["spring"]) * (1 - t)
                        return (side * (x + k * 1.21), v["y"], h + 0.42 - 0.30 * k)

                    face(R, ledge(p, 0), ledge(p, 1), ledge(q, 1), ledge(q, 0))
                    rod(G, ledge(p, 1), ledge(q, 1), 0.103)
                    rod(
                        D,
                        Vector(ledge(p, 1)) - Vector((0, 0, 0.17)),
                        Vector(ledge(q, 1)) - Vector((0, 0, 0.17)),
                        0.11,
                    )
    if vault:
        M.group = "08 Rib vaults"
        for i, v in enumerate(st):
            curve = vault_curve(d, i)
            path(S, [(x, v["y"], z) for x, z in curve], 0.143, 8)
            if i >= len(bays):
                continue
            following = vault_curve(d, i + 1)
            for sign in (-1, 1):
                rib = []
                for j, ((x, z), (_, nz)) in enumerate(zip(curve, following, strict=True)):
                    u = j / 32
                    rib.append(
                        (sign * x, v["y"] * (1 - u) + st[i + 1]["y"] * u, z * (1 - u) + nz * u)
                    )
                path(S, rib, 0.104)
            _, y, z = rib[16]
            taper(G, 0, y, z - 0.23, 0.22, 0.31, 0.27, 12)
    M.group = "06 Gables"
    for idx, dy in [(0, -1), (-1, 1)]:
        v = st[idx]
        y = v["y"]
        w = v["width"]
        # Open central portal, transom and flanking walls.
        opening = 1.95
        for side in (-1, 1):
            box(A if vault else D, side * (6 + opening) / 2, y, 0, 6 - opening, 0.43, 6.3)
            face(
                A,
                (side * 6, y, 0),
                (side * w, y, 0),
                (side * w, y, v["edge"]),
                (side * 6, y, v["edge"] + 1.6),
            )
            lancet(
                lambda u, z, o: (side * (w + 6) / 2 + u, y + dy * o, z),
                min((w - 6) * 0.31, 1.24),
                0.98,
                v["edge"] - 0.65,
                2,
            )
        box(A if vault else D, 0, y, 6.3, 12, 0.43, v["spring"] - 6.3)
        row = d["roof"][idx]
        for side in [-1, 1]:
            gable = [(side * 6.23 * j / 16, y, row[j + 1]) for j in range(17)]
            for j in range(16):
                face(A if vault else D, (0, y, v["spring"] - 0.08), gable[j], gable[j + 1])
            path(S, gable, 0.20, 8)
            path(G, [(a, y + dy * 0.14, c + 0.14) for a, _, c in gable], 0.053)
        if vault:

            def Y(u, h, o):
                return (u, y + dy * o, h)

            for j in range(17):
                x = -1.95 + 3.9 * j / 16
                if j < 16:
                    xx = x + 3.9 / 16
                    face(
                        A,
                        Y(x, 3.23 + 2.96 * pointed(x / 1.95), 0.20),
                        Y(xx, 3.23 + 2.96 * pointed(xx / 1.95), 0.20),
                        Y(xx, 6.31, 0.2),
                        Y(x, 6.31, 0.2),
                    )
            for j in range(6):
                arch_frame(
                    lambda u, z: Y(u, z, 0.28 + j * 0.108),
                    3.92 + j * 0.354,
                    0,
                    6.19 + j * 0.32,
                    S if j % 2 == 0 else A,
                    0.125,
                )
            if idx == 0:
                rose(-0.245, v["spring"] - 0.95, 2.65, d["lights"])
            else:
                for x in (-2.5, 0, 2.5):
                    lancet(
                        lambda u, z, o: (x + u, y + 0.26 + o, z), 0.92, 7.2, v["spring"] - 0.28, 3
                    )
            for side in [-1, 1]:
                for j in (3.69, 4.88):
                    lancet(
                        lambda u, z, o: (side * j + u, y + dy * (0.25 + o), z),
                        0.355,
                        1.09,
                        v["spring"] - 1.08,
                        1,
                        0.073,
                    )
                box(S, side * 5.8, y + dy * 0.24, 0, 0.87, 1.22, v["spring"] + 0.65)
                for z in [1.05, 6.04, v["spring"] - 0.7, v["spring"] + 0.58]:
                    box(A, side * 5.8, y + dy * 0.28, z, 1.19, 1.47, 0.21)
                pin(side * 5.8, y + dy * 0.24, v["spring"] + 0.81, 2.23)
            pin(0, y, v["peak"] + 0.02, 1.24)
        else:
            for side in (-1, 1):
                for j in [2.11, 3.45, 4.8]:
                    post(j * side, y + 0.52 * dy, 7.16, 0.35)
            for k in range(3):
                box(
                    G if k == 1 else A,
                    0,
                    y + dy * 0.48,
                    6.26 + k * 0.33,
                    12.81 - k * 0.35,
                    1.54,
                    0.30,
                )
            for j in range(-4, 5):
                h = v["peak"] - 1 - abs(j) * 0.59
                if h > 7.7:
                    box("Amber", j * 0.89, y + 0.27 * dy, 7.65, 0.20, 0.06, h - 7.65)
        box(D, 0, y - dy * 0.65, 0, 3.94, 0.19, 6.3)
        for j in range(-7, 8):
            box(
                G, j * 0.24, y - dy * 0.54, 0, 0.023, 0.04, (5.83 - abs(j) * 0.30) if vault else 6.1
            )
    M.group = "07 Lantern"
    B, H, C = d["drum"], d["tierheight"], d["cap"]
    if vault:
        taper(A, 0, X, B - 5.0, 3.48, 3.45, 5.10)
        for z, r, ma in [
            (B - 0.55, 3.65, S),
            (B - 0.19, 3.85, G),
            (B + H - 0.27, 3.68, S),
            (B + H, 3.78, G),
        ]:
            taper(ma, 0, X, z, r, r, 0.20)
        taper("Honey", 0, X, B, 3.13, 3.13, H)
        for j in range(8):
            theta = tau * j / 8 + pi / 8
            x, y = 3.42 * cos(theta), X + 3.42 * sin(theta)
            taper(A, x, y, B, 0.30, 0.26, H)
            pin(x, y, B + H + 0.12, 1.10)
            for i in range(1, 5):
                t = theta + i * pi / 20
                taper(D, 3.17 * cos(t), X + 3.17 * sin(t), B, 0.062, 0.062, H)
        steps = [(3.93, 0), (3.10, 0.12), (2.45, 0.32), (0.73, 0.79), (0.17, 1)]
        for (r, u), (s, v) in pairwise(steps):
            taper(R, 0, X, B + H + C * u, r, s, (v - u) * C)
            for j in range(8):
                t = (j + 0.5) * pi / 4
                rod(
                    G,
                    (r * cos(t), X + r * sin(t), B + H + C * u),
                    (s * cos(t), X + s * sin(t), B + H + C * v),
                    0.071,
                )
    else:
        taper(A, 0, X, B - 6, 5.1, 5.1, 6, 4, pi / 4)
        taper("Honey", 0, X, B, 4.56, 4.56, H, 4, pi / 4)
        for i in (-1, 1):
            for j in range(-3, 4):
                for x, y in [(3.25 * i, j), (j, 3.25 * i)]:
                    taper(D, x, X + y, B, 0.16, 0.15, H)
        for j in range(5):
            r = 6.68 - j * 1.12
            z = B + H + j * C / 5
            taper(G, 0, X, z, r, r, 0.17, 4, pi / 4)
            taper(R, 0, X, z + 0.17, r, r - 1.37, C / 5 - 0.17, 4, pi / 4)
            for ix in (-1, 1):
                for iy in (-1, 1):
                    h = r / sqrt(2)
                    taper(G, h * ix, X + iy * h, z, 0.18, 0.027, 0.84, 6)
    taper(G, 0, X, B + H + C, 0.28, 0.08, 0.55)
    taper(G, 0, X, B + H + C + 0.55, 0.09, 0.012, 0.87)
    return W
