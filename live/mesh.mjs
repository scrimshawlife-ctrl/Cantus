import { VAULT_RISE } from './form.mjs';

// Each material owns a non-indexed triangle stream. All dimensions are metres.
const TAU = Math.PI * 2;
const D = 48 / 9;
const MATERIALS = ['stone', 'trim', 'glass', 'glow', 'dark'];
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const mix = (a, b, t) => a + (b - a) * t;
const between = (a, b, t) => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];
const profiles = {
    interactive: { arc: 8, tube: 4, pier: 24, petal: 12 },
    high: { arc: 13, tube: 7, pier: 36, petal: 18 },
    cinematic: { arc: 18, tube: 9, pier: 48, petal: 24 },
};
const circleTable = new Map();
function circle(n) {
    if (!circleTable.has(n))
        circleTable.set(
            n,
            Array.from({ length: n }, (_, i) => [Math.cos((TAU * i) / n), Math.sin((TAU * i) / n)]),
        );
    return circleTable.get(n);
}

class Stream {
    constructor() {
        this.buffer = new Float32Array(2048);
        this.size = 0;
    }
    triangle(a, b, c) {
        if (this.size + 9 > this.buffer.length) {
            const expanded = new Float32Array(this.buffer.length * 2);
            expanded.set(this.buffer);
            this.buffer = expanded;
        }
        const out = this.buffer;
        let k = this.size;
        out[k++] = a[0];
        out[k++] = a[1];
        out[k++] = a[2];
        out[k++] = b[0];
        out[k++] = b[1];
        out[k++] = b[2];
        out[k++] = c[0];
        out[k++] = c[1];
        out[k++] = c[2];
        this.size = k;
    }
    quad(a, b, c, d) {
        this.triangle(a, b, c);
        this.triangle(a, c, d);
    }
    finish() {
        return this.buffer.subarray(0, this.size);
    }
}

function paths(count, fn, limit = 1) {
    const n = Math.max(1, Math.ceil(count * limit));
    return Array.from({ length: n + 1 }, (_, i) => fn((i / n) * limit));
}
function cubic(a, b, c, d, t) {
    const s = 1 - t,
        i = s * s * s,
        j = 3 * s * s * t,
        k = 3 * s * t * t,
        l = t * t * t;
    return [
        i * a[0] + j * b[0] + k * c[0] + l * d[0],
        i * a[1] + j * b[1] + k * c[1] + l * d[1],
        i * a[2] + j * b[2] + k * c[2] + l * d[2],
    ];
}

// Move a frame along the curve by projecting its previous normal into each new
// tangent plane. Ribs and mouldings remain continuous through vertical tangents.
function tube(out, pts, radius, sides, capped = false) {
    if (pts.length < 2) return;
    const unit = circle(sides);
    let nx, ny, nz, last, ring;
    for (let i = 0; i < pts.length; i++) {
        const a = pts[i ? i - 1 : i],
            b = pts[i + 1 < pts.length ? i + 1 : i];
        let dx = b[0] - a[0],
            dy = b[1] - a[1],
            dz = b[2] - a[2];
        const length = Math.hypot(dx, dy, dz);
        if (length < 1e-7) continue;
        dx /= length;
        dy /= length;
        dz /= length;
        if (!last) {
            nx = Math.abs(dx) < 0.85 ? 1 : 0;
            ny = nx ? 0 : 1;
            nz = 0;
        }
        const dot = nx * dx + ny * dy + nz * dz;
        nx -= dot * dx;
        ny -= dot * dy;
        nz -= dot * dz;
        const normal = Math.hypot(nx, ny, nz);
        nx /= normal;
        ny /= normal;
        nz /= normal;
        const bx = dy * nz - dz * ny,
            by = dz * nx - dx * nz,
            bz = dx * ny - dy * nx;
        const p = pts[i],
            r = typeof radius === 'number' ? radius : radius(i / (pts.length - 1));
        ring = unit.map(([cos, sin]) => [
            p[0] + r * (cos * nx + sin * bx),
            p[1] + r * (cos * ny + sin * by),
            p[2] + r * (cos * nz + sin * bz),
        ]);
        if (last)
            for (let j = 0; j < sides; j++) {
                const k = (j + 1) % sides;
                out.quad(last[j], last[k], ring[k], ring[j]);
            }
        if (capped && (!last || i === pts.length - 1))
            for (let j = 1; j < sides - 1; j++) {
                if (last) out.triangle(ring[0], ring[j], ring[j + 1]);
                else out.triangle(ring[0], ring[j + 1], ring[j]);
            }
        last = ring;
    }
}

function horizontalSkin(out, rows, sides, flutes = 0, endCap = true) {
    let last;
    for (const [x, y, z, r, relief = 0, twist = 0] of rows) {
        const ring = circle(sides).map(([c, s], i) => {
            const theta = (TAU * i) / sides,
                radius = r * (1 + relief * Math.cos(flutes * theta + twist));
            return [x + c * radius, y, z + s * radius];
        });
        if (last)
            for (let i = 0; i < sides; i++) {
                const j = (i + 1) % sides;
                out.quad(last[i], ring[i], ring[j], last[j]);
            }
        last = ring;
    }
    if (endCap) for (let i = 1; i < last.length - 1; i++) out.triangle(last[0], last[i + 1], last[i]);
}

const stage = (g, from, to) => clamp((g - from) / (to - from));
const pierHeight = (g) => 1.1 + 5.6 * stage(g, 0, 0.42);
const spring = (g) => Math.min(5.85, pierHeight(g) * 0.8);
const growingTip = (t, extent) => 1 - 0.83 * (1 - stage(extent, 0.82, 1)) * stage(t, 0.5, 1) ** 2;
function pier(m, p, b, side, z, grammar) {
    const g = b.growth,
        x = side * b.span,
        h = pierHeight(g);
    const girth = 0.83 + 0.17 * g;
    const tilt = grammar === 'forest' ? side * 0.53 * g : 0;
    const ring = (y, r, relief, twist = 0) => [x + tilt * y * y, y * h, z, r * girth, relief, twist];
    horizontalSkin(
        m.stone,
        [
            ring(0, 1.02, 0.12),
            ring(0.025, 1.02, 0.12),
            ring(0.064, 0.92, 0.11),
            ring(0.15, 0.7, 0.17),
            ring(0.29, 0.57, 0.2, 0.1),
            ring(0.64, 0.46, 0.23, 0.6),
            ring(0.83, 0.49, 0.18, 1),
            ring(0.96, 0.58, 0.2, 1.15),
            ring(1, 0.55, 0.12, 1.2),
        ],
        p.pier,
        6,
    );
    for (const [a, r] of [
        [0.035, 1.04],
        [0.12, 0.78],
        [0.91, 0.56],
        [0.96, 0.63],
    ]) {
        horizontalSkin(
            m.trim,
            [ring(a, r, 0.085), ring(a + 0.009, r + 0.025, 0.085), ring(a + 0.018, r, 0.085)],
            p.arc < 10 ? 18 : p.pier,
            6,
            false,
        );
    }
    // Six attached services follow the primary shaft, peel off at the base,
    // and rejoin the crown. The wide footing reads as roots in grazing light.
    for (let f = 0; f < 6; f++) {
        const angle = (f * TAU) / 6,
            c = Math.cos(angle),
            s = Math.sin(angle);
        const knots = [
            [0, 1.2],
            [0.06, 0.97],
            [0.2, 0.57],
            [0.46, 0.48],
            [0.78, 0.44],
            [0.97, 0.57],
        ];
        const pts = knots.map(([t, r]) => [
            x + tilt * t * t + c * r * girth,
            t * h + 0.025,
            z + s * r * girth,
        ]);
        tube(m.stone, pts, (t) => 0.07 + 0.11 * (1 - t) ** 2, p.tube, true);
    }
    const outer = side * 10.7,
        chapel = stage(g, 0.04, 0.67);
    const outerH = 0.56 + (2.04 + 4.5 + 2.2 * b.branches[side + 1].mass) * chapel;
    horizontalSkin(
        m.stone,
        [
            [outer, 0, z, 0.84, 0.16],
            [outer, 0.18, z, 0.78, 0.12],
            [outer, outerH * 0.5, z, 0.39, 0.16],
            [outer, outerH * 0.85, z, 0.29, 0.16],
            [outer, outerH, z, 0.38, 0.12],
        ],
        Math.max(12, p.pier / 2),
        4,
    );
    if (chapel > 0.1) {
        const knots = paths(5, (t) => [mix(outer, side * 11.26, t), outerH * (0.72 + 0.28 * t), z]);
        tube(m.stone, knots, (t) => 0.22 - 0.065 * t, p.tube);
    }
    if (g > 0.12) {
        const height = 1.4 + 2.1 * stage(g, 0.12, 0.4),
            sx = x - side * 0.61;
        const lamp = (y, r) => [sx, y, z + 0.1, r];
        horizontalSkin(
            m.trim,
            [lamp(height - 0.5, 0.035), lamp(height - 0.24, 0.17), lamp(height - 0.18, 0.22)],
            8,
        );
        horizontalSkin(
            m.glow,
            [lamp(height - 0.17, 0.17), lamp(height + 0.07, 0.19), lamp(height + 0.33, 0.045)],
            8,
        );
        horizontalSkin(
            m.trim,
            [lamp(height + 0.12, 0.21), lamp(height + 0.29, 0.12), lamp(height + 0.43, 0.024)],
            8,
        );
    }
}

// A half pointed arch, parameterized from the springing at the pier to its apex.
function halfArch(start, end, t, grammar) {
    const dx = end[0] - start[0],
        dy = end[1] - start[1],
        dz = end[2] - start[2];
    let horizontal = t * t * (1.36 - 0.36 * t),
        vertical = t * (1.12 - 0.12 * t);
    if (grammar === 'catenary') {
        horizontal = t;
        vertical = (Math.cosh(1.6) - Math.cosh(1.6 * (1 - t))) / (Math.cosh(1.6) - 1);
    }
    if (grammar === 'shell') {
        horizontal = 1 - Math.cos((t * Math.PI) / 2);
        vertical = Math.sin((t * Math.PI) / 2);
    }
    return [start[0] + dx * horizontal, start[1] + dy * vertical, start[2] + dz * horizontal];
}
const rosePoint = (x, y, r, a, z) => [x + r * Math.cos(a), y + r * Math.sin(a), z];
function roundRing(out, x, y, r, z, width, count, sides) {
    tube(
        out,
        paths(count, (t) => rosePoint(x, y, r, t * TAU, z)),
        width,
        sides,
    );
}
function rose(m, p, g) {
    // A great wheel built from twelve compound leaves and a second, offset corona.
    const x = 0,
        z = -47.78,
        formation = stage(g, 0, 0.72);
    const R = 4.13 * (0.29 + 0.71 * formation),
        y = R * 1.06 + 0.4 + (8.3 - 4.13 * 1.06) * formation;
    const frame = stage(g, 0.035, 0.56);
    const n = 12,
        petalCount = p.petal;
    for (const [r, w, d] of [
        [1.09, 0.13, 0.0],
        [1.035, 0.08, 0.11],
        [0.985, 0.046, 0.19],
        [0.726, 0.045, 0.17],
        [0.34, 0.052, 0.2],
        [0.166, 0.047, 0.23],
    ]) {
        roundRing(
            r > 1.04 ? m.stone : m.trim,
            x,
            y,
            r * R,
            z + d,
            w * (0.4 + 0.6 * frame),
            n * 4,
            p.tube,
        );
    }
    const shell = (r, a, front = 0.03) => rosePoint(x, y, r * R, a, z + front);
    const circles = [0.02, 0.166, 0.34, 0.55, 0.726, 0.87, 0.985];
    for (let i = 0; i < 48; i++) {
        const a = (i * TAU) / 48,
            b = ((i + 1) * TAU) / 48;
        for (let j = 0; j < circles.length - 1; j++) {
            const r = circles[j],
                s = circles[j + 1],
                offset = ((j % 2) * TAU) / 96,
                next = (((j + 1) % 2) * TAU) / 96;
            const mat = j === 0 || (j === 4 && i % 4 === 0) ? m.glow : m.glass;
            mat.quad(
                shell(r, a + offset),
                shell(s, a + next),
                shell(s, b + next),
                shell(r, b + offset),
            );
        }
    }
    for (let i = 0; i < n && g > 0.045; i++) {
        const axis = (i * TAU) / n + Math.PI / 2;
        for (const [r0, r1, width, off, depth] of [
            [0.19, 0.725, 0.158, 0, 0.2],
            [0.62, 0.985, 0.127, TAU / 24, 0.155],
        ]) {
            const pts = paths(petalCount, (t) => {
                const phi = TAU * t,
                    r = r0 + (r1 - r0) * (1 - Math.cos(phi)) * 0.5;
                return shell(
                    r,
                    axis + off + width * Math.sin(phi) * (0.72 + 0.28 * Math.sin(Math.PI * t)),
                    depth,
                );
            });
            tube(m.trim, pts, 0.033 + 0.009 * frame, p.tube);
        }
        tube(
            m.stone,
            [shell(0.735, axis, 0.15), shell(0.86, axis + 0.026, 0.19), shell(1.045, axis, 0.1)],
            0.052,
            p.tube,
        );
    }
    const center = shell(0, 0, 0.38);
    for (let i = 0; i < 12; i++)
        m.glow.triangle(
            center,
            shell(0.13, (i * TAU) / 12, 0.25),
            shell(0.13, ((i + 1) * TAU) / 12, 0.25),
        );
    if (g > 0.13) {
        // The eye is a true hole in a stone screen, with layered reveals in front.
        const outer = [7.13, 0.01, 18.12],
            N = 48;
        for (let i = 0; i < N; i++) {
            const a = (i * TAU) / N,
                b = ((i + 1) * TAU) / N;
            const edge = (t) => {
                const c = Math.cos(t),
                    s = Math.sin(t);
                const reach = Math.min(
                    outer[0] / Math.max(1e-8, Math.abs(c)),
                    (s > 0 ? outer[2] - y : y - outer[1]) / Math.max(1e-8, Math.abs(s)),
                );
                const r = mix(1.1 * R, reach, s < -0.25 ? 1 : stage(g, 0.13, 0.73));
                return [c * r, y + s * r, z - 0.15];
            };
            m.stone.quad(shell(1.095, a, -0.15), edge(a), edge(b), shell(1.095, b, -0.15));
        }
    }
    for (const side of [-1, 1]) {
        const rise = y + R * (1.16 + 0.76 * formation);
        tube(
            m.stone,
            paths(p.arc, (t) =>
                halfArch([side * (R * 1.54 + 0.6), 0.025, z + 0.1], [0, rise, z + 0.1], t, 'vault'),
            ),
            (t) => 0.32 - 0.1 * t,
            p.tube,
            true,
        );
        tube(
            m.stone,
            [
                [side * R * 0.7, 0.015, z],
                [side * R * 0.75, y - R * 0.72, z],
            ],
            0.14 + 0.17 * frame,
            p.tube,
            true,
        );
    }
}

function apseDoor(m, p, g) {
    if (g < 0.16) return;
    const z = -47.34,
        rise = stage(g, 0.16, 0.79),
        h = 0.65 + 2.64 * rise;
    for (const side of [-1, 1]) {
        const start = [side * 1.65, 0.03, z],
            end = [0, h, z];
        const arch = paths(p.arc, (t) => halfArch(start, end, t, 'vault'));
        for (let i = 0; i < arch.length - 1; i++) {
            const a = arch[i],
                b = arch[i + 1];
            const onAxis = (v) => [0, v[1], z - 0.006];
            const leaf = i / (arch.length - 1) > 0.61 ? m.glass : m.dark;
            if (i < arch.length - 2) leaf.quad(a, b, onAxis(b), onAxis(a));
            else leaf.triangle(a, b, onAxis(a));
        }
        for (const [size, front, radius, mat] of [
            [1.36, -0.09, 0.155, m.stone],
            [1.18, 0, 0.093, m.trim],
            [1, 0.08, 0.12, m.stone],
        ]) {
            const profile = arch.map(([x, y, depth]) => [
                x * size,
                0.03 + (y - 0.03) * size,
                depth + front,
            ]);
            tube(mat, profile, radius, p.tube, true);
        }
        // Engraved brass leaves meet along the shadowed bronze sanctuary doors.
        for (const y0 of [0.22, 0.44, 0.64]) {
            const lo = [side * 0.055, y0 * h, z + 0.025],
                hi = [side * (1.33 - y0), h * (y0 + 0.18), z + 0.025];
            tube(m.trim, [lo, between(lo, hi, 0.47), hi], 0.029, p.tube);
        }
        for (const position of [3.7, 5.25]) {
            const column = side * position,
                y = (position === 3.7 ? 5.1 : 7.6) * rise;
            horizontalSkin(
                m.stone,
                [
                    [column, 0.01, z, 0.27, 0.1],
                    [column, 0.36, z, 0.32, 0.1],
                    [column, 0.41 + y, z, 0.12, 0.16],
                    [column, 0.8 + y, z, 0.2, 0.12],
                    [column, 1.15 + y, z, 0.045, 0.08],
                ],
                12,
                4,
            );
        }
    }
}

function windowPanel(m, p, x, center, width, sill, height, cap, glass, ornament = 1) {
    // One wall module has two masonry spandrels and a recessed pointed opening.
    // The face left behind the tracery is a set of kite-shaped glass panes.
    const side = Math.sign(x),
        outer = x + side * 0.13,
        half = width * 0.39;
    const edge = (t, sign, depth = x) => [
        depth,
        sill + t * height,
        center + sign * half * (1 - Math.max(0, (t - 0.53) / 0.47) ** 1.7),
    ];
    for (const sign of [-1, 1]) {
        const inner = paths(p.arc < 10 ? 5 : 7, (t) => edge(t, sign));
        for (let i = 0; i < inner.length - 1; i++) {
            const a = inner[i],
                b = inner[i + 1];
            m.stone.quad(
                a,
                b,
                [x, b[1], center + sign * width * 0.5],
                [x, a[1], center + sign * width * 0.5],
            );
            m.dark.quad(a, b, [outer, b[1], b[2]], [outer, a[1], a[2]]);
        }
        tube(m.stone, inner, 0.085 * ornament, p.tube);
    }
    m.stone.quad(
        [x, sill + height, center - width / 2],
        [x, cap, center - width / 2],
        [x, cap, center + width / 2],
        [x, sill + height, center + width / 2],
    );
    for (let k = 0; k < 6; k++) {
        const a = k / 6,
            b = (k + 1) / 6;
        const l = edge(a, -1, outer),
            r = edge(a, 1, outer),
            lt = edge(b, -1, outer),
            rt = edge(b, 1, outer);
        const lo = between(l, r, 0.5),
            hi = between(lt, rt, 0.5);
        if (k < 5) glass.quad(l, lt, hi, lo);
        else glass.triangle(l, lt, lo);
        if (k < 5) glass.quad(lo, hi, rt, r);
        else glass.triangle(lo, rt, r);
        if (k === 1 || k === 3) tube(m.trim, [l, r], 0.02 * ornament, 4);
    }
    for (const sign of [-1, 1]) {
        tube(
            m.trim,
            paths(p.arc < 10 ? 5 : 7, (t) => {
                const y = sill + height * t * 0.85;
                const dz = sign * half * (0.35 - 0.35 * Math.max(0, (t - 0.5) / 0.5) ** 1.7);
                return [x - side * 0.055, y, center + dz];
            }),
            0.033 * ornament,
            p.tube,
        );
        tube(
            m.trim,
            paths(p.arc < 10 ? 3 : 5, (t) => [
                x - side * 0.055,
                sill + height * (0.45 + t * 0.36),
                center + sign * half * (0.33 + 0.38 * t * t),
            ]),
            0.026 * ornament,
            4,
        );
    }
}

function chapels(m, p, b, next, side, z0, z1) {
    const g = b.growth,
        x = side * 11.26,
        z = b.center,
        grow = stage(g, 0.04, 0.67);
    const plinth = 0.55 + 1.32 * grow;
    m.stone.quad([x, 0, z0], [x, plinth, z0], [x, plinth, z1], [x, 0, z1]);
    if (g < 0.052) return;
    const height = (4.5 + 2.2 * b.branches[side + 1].mass) * grow;
    const cap = plinth + height + 0.72 * grow;
    for (const offset of [-1, 0, 1]) {
        const c = z + (offset * D) / 3;
        const h = height * (offset === 0 ? 1 : 0.81);
        windowPanel(m, p, x, c, D / 3, plinth, h, cap, m.glass, 0.73);
    }
    for (const [y, r] of [
        [plinth, 0.12],
        [cap, 0.16],
    ])
        tube(
            m.stone,
            [
                [x, y, z0],
                [x, y, z1],
            ],
            r,
            6,
        );
    // A lower arcade runs down the length of each aisle. The narrow clerestory
    // above it has its own sill and responds to the same support growth.
    const top = 10.45 + 0.55 * b.rhythm;
    const x2 = side * b.span;
    const arcGrow = stage(g, 0.14, 0.66);
    if (arcGrow > 0) {
        for (const end of [z0, z1]) {
            const support = end === z0 ? b : next;
            const start = [side * support.span, spring(support.growth), end],
                tip = [x2, top, z];
            for (const [dx, r] of [
                [0, 0.24],
                [side * 0.23, 0.1],
            ]) {
                tube(
                    m.stone,
                    paths(
                        p.arc,
                        (t) =>
                            halfArch([start[0] + dx, start[1], end], [tip[0] + dx, top, z], t, 'vault'),
                        arcGrow,
                    ),
                    (t) => r * growingTip(t, arcGrow),
                    p.tube,
                    true,
                );
            }
        }
    }
    const gallery = stage(g, 0.66, 0.88);
    if (gallery > 0.015) {
        const xc = side * (b.span + 0.22),
            bottom = 10.75 + 0.52 * b.rhythm,
            topY = bottom + 2.95 * gallery;
        for (const offset of [-0.5, 0.5]) {
            windowPanel(
                m,
                p,
                xc,
                z + offset * D * 0.48,
                D * 0.48,
                bottom,
                2.56 * gallery,
                topY,
                m.glass,
                0.67,
            );
        }
        tube(
            m.stone,
            [
                [xc, bottom, z0],
                [xc, bottom, z1],
            ],
            0.14,
            p.tube,
        );
        for (const [end, support] of [
            [z0, b],
            [z1, next],
        ]) {
            const arch = paths(p.arc, (t) =>
                halfArch([side * support.span, spring(support.growth), end], [x2, top, z], t, 'vault'),
            );
            for (let j = 0; j < arch.length - 1; j++) {
                const a = arch[j],
                    c = arch[j + 1];
                m.stone.quad(a, c, [xc, bottom, c[2]], [xc, bottom, a[2]]);
            }
        }
    }
    // A low transept roof makes a side aisle with walkable connected chapels.
    const canopy = stage(g, 0.31, 0.94);
    if (canopy > 0.03) {
        const sx = side * b.span;
        const rim = (t) => [mix(x, sx, t), cap + 2.05 * Math.sin(t * Math.PI * 0.72), z0];
        const front = paths(5, rim, canopy);
        for (let i = 0; i < front.length - 1; i++) {
            const a = front[i],
                b = front[i + 1],
                c = [b[0], b[1], z1],
                d = [a[0], a[1], z1];
            m.stone.quad(a, b, c, d);
        }
        tube(m.stone, front, 0.13, p.tube);
    }
}

function crowns(m, p, b, side, z0, grammar) {
    const g = b.growth,
        branch = b.branches[side + 1],
        x = side * b.span,
        H = b.height,
        lean = b.bend;
    const tilt = grammar === 'forest' ? side * 0.4 * g : 0;
    const from = [x + tilt, spring(g), z0],
        to = [lean * 0.7, H, z0];
    const a = stage(g, 0.19, 0.78);
    if (a > 0) {
        // A structural rib with two recessed mouldings, not a set of floating hoops.
        const copies = [
            [0, 0, 0.36, m.stone],
            [-0.3, 0.18, 0.115, m.stone],
            [0.3, 0.18, 0.11, m.stone],
            [-0.19, -0.11, 0.055, m.trim],
            [0.19, -0.11, 0.055, m.trim],
        ];
        for (const [dz, yoff, r, mat] of copies) {
            const path = paths(
                p.arc,
                (t) => {
                    const v = halfArch(from, to, t, grammar);
                    v[1] += yoff * (0.35 + 0.65 * t);
                    v[2] += dz;
                    return v;
                },
                a,
            );
            tube(mat, path, (t) => r * (1 - 0.33 * t) * growingTip(t, a), p.tube, true);
        }
    }
    // The crown sends branches into the ceiling at different azimuths. Each lane
    // keeps its own acoustic deposition. The two sides can mature independently.
    const strength = clamp(branch.mass * 0.78 + g * 0.25);
    const fork = stage(strength, 0.105, 0.56);
    const spread = grammar === 'forest' ? 3.4 : 1;
    const brace = stage(b.stress, 0.17, 0.69) * stage(g, 0.42, 0.88);
    if (brace > 0) {
        const foot = [x, Math.min(4.95, pierHeight(g) * 0.76), z0];
        for (const direction of [-1, 1]) {
            const path = paths(
                p.arc,
                (t) =>
                    cubic(
                        foot,
                        [x + side * 0.21, 6.7, z0],
                        [x + side * 1.25, 8.2, z0 + direction * 0.52],
                        [x + side * 2.35, 9.75, z0 + direction * 1.65],
                        t,
                    ),
                brace,
            );
            tube(m.stone, path, (t) => (0.24 - 0.13 * t) * growingTip(t, brace), p.tube, true);
        }
    }
    if (fork > 0) {
        for (const direction of [-1, 1]) {
            const apex = [
                side * (b.span * 0.49 + 0.22 * branch.phase) + lean * 0.85,
                H * 0.86,
                z0 + direction * D * 0.46,
            ];
            const start = [x + tilt * 0.52, Math.min(4.6, pierHeight(g) * 0.64), z0 + direction * 0.25];
            const path = paths(
                p.arc,
                (t) =>
                    cubic(
                        start,
                        [x, 7.5, z0 + direction * 0.34],
                        [x - side * 0.25 * spread, 9.1, z0 + direction * D * 0.4],
                        apex,
                        t,
                    ),
                fork,
            );
            tube(
                m.stone,
                path,
                (t) => (0.33 * (1 - 0.62 * t) + 0.05 * b.stress) * growingTip(t, fork),
                p.tube + 1,
                true,
            );
            if (branch.active) {
                const lateral = paths(
                    p.arc,
                    (t) =>
                        cubic(
                            start,
                            [x + side * 0.18, 7.2, z0 + direction * 0.4],
                            [x + side * 1.2, 8.1, z0 + direction * 0.55],
                            [side * 9.25, 10.0, z0 + direction * D * 0.33],
                            t,
                        ),
                    fork,
                );
                tube(
                    m.stone,
                    lateral,
                    (t) => (0.25 - 0.14 * t) * (grammar === 'forest' ? 1.4 : 1),
                    p.tube,
                    true,
                );
            }
        }
    }
}
function ceiling(m, p, b, next, z0, z1, grammar) {
    const G = b.growth,
        H = b.height,
        span = b.span,
        z = b.center;
    const fill = stage(G, 0.51, 0.94),
        lace = stage(b.branches[1].mass, 0.085, 0.41);
    const archReach = stage(Math.min(G, next.growth), 0.19, 0.78);
    if (fill <= 0 && lace <= 0) return;
    const cx = b.bend * 0.72,
        slit = (grammar === 'shell' ? 1.2 : 0.82) * (1 + 0.52 * b.voicing);
    const slitDepth = 0.8 * (1 - 0.2 * b.voicing);
    const edgeCache = Array.from({ length: 4 }, () => new Map());
    function boundaryAt(side, s) {
        // Square bay on the outside, elliptical oculus on the inside. Each corner
        // shares a springing with a transverse arch and the neighbouring vault web.
        const across = side % 2 === 0,
            sign = side < 2 ? 1 : -1,
            v = s * 2 - 1;
        const support = across ? (sign > 0 ? b : next) : v > 0 ? b : next;
        const edgeSide = across ? (v < 0 ? -1 : 1) : sign;
        const forestTilt = grammar === 'forest' ? edgeSide * 0.4 * support.growth : 0;
        const edgeX = edgeSide * support.span + forestTilt;
        const boundary = across
            ? halfArch(
                  [edgeX, spring(support.growth), 0],
                  [support.bend * 0.7, support.height, 0],
                  1 - Math.abs(v),
                  grammar,
              )
            : halfArch(
                  [edgeX, spring(support.growth), 0],
                  [sign * span, 10.45 + 0.55 * b.rhythm, 0],
                  1 - Math.abs(v),
                  'vault',
              );
        const ox = boundary[0],
            oz = across ? (sign * D) / 2 : (v * D) / 2;
        const angle = Math.atan2(oz / (D / 2), ox / span);
        const innerX = cx + slit * Math.cos(angle),
            innerZ = slitDepth * Math.sin(angle);
        return [ox, oz, boundary[1], innerX, innerZ, 1 - v * v];
    }
    function point(side, s, t) {
        let edge = edgeCache[side].get(s);
        if (!edge) {
            edge = boundaryAt(side, s);
            edgeCache[side].set(s, edge);
        }
        const horizontal = grammar === 'shell' ? t : t * t * (1.46 - 0.46 * t);
        const vertical = Math.sin(t * Math.PI * 0.5);
        return [
            mix(edge[0], edge[3], horizontal),
            mix(edge[2], H + 1.1, vertical) + 0.32 * Math.sin(Math.PI * t) * edge[5],
            z + mix(edge[1], edge[4], horizontal),
        ];
    }
    for (let side = 0; side < 4; side++) {
        const n = p.arc + (p.arc % 2),
            depth = p.arc > 12 ? 7 : 5;
        if (fill > 0) {
            for (let i = 0; i < n; i++) {
                const a = i / n,
                    c = (i + 1) / n;
                if (1 - Math.abs(a + c - 1) > archReach) continue;
                for (let k = 0; k < depth; k++) {
                    const s = (fill * k) / depth,
                        t = (fill * (k + 1)) / depth;
                    m.stone.quad(
                        point(side, a, s),
                        point(side, c, s),
                        point(side, c, t),
                        point(side, a, t),
                    );
                }
            }
        }
        if (lace > 0) {
            const lanes = grammar === 'fan' ? 6 : grammar === 'groin' ? 2 : 4;
            const sideLace = clamp(lace * (0.8 + 0.4 * b.branches[side % 2 === 0 ? 0 : 2].mass));
            for (let i = 0; i < lanes; i++) {
                const start = i / lanes;
                const fan = grammar === 'fan';
                const anchor = start <= 0.5 ? 0 : 1;
                if (!fan && 1 - Math.abs(2 * start - 1) > archReach) continue;
                const main = i === 0,
                    r = main ? 0.155 : 0.061;
                const path = paths(
                    p.arc,
                    (t) => {
                        const s = fan ? mix(anchor, start, t) : start;
                        const v = point(side, s, t);
                        v[1] -= r * 0.8;
                        return v;
                    },
                    sideLace,
                );
                tube(main ? m.stone : m.trim, path, (t) => r * (1 - 0.38 * t), p.tube, true);
            }
            // Star-shaped liernes run between fan ribs, leaving broad clear web faces.
            if (lace > 0.38 && archReach >= 1 && grammar !== 'groin') {
                const level = stage(lace, 0.38, 1);
                for (let i = 0; i < 2; i++) {
                    const path = paths(
                        p.arc,
                        (t) => {
                            const s = i * 0.5 + t * 0.5,
                                q = 0.4 + 0.21 * (1 - Math.abs(t * 2 - 1));
                            const v = point(side, s, q);
                            v[1] -= 0.075;
                            return v;
                        },
                        level,
                    );
                    tube(m.trim, path, 0.047, p.tube);
                }
            }
        }
    }
    if (fill >= 0.995 && archReach >= 1) {
        const ring = paths(32, (t) => [
            cx + slit * Math.cos(TAU * t),
            H + 1.1,
            z + slitDepth * Math.sin(TAU * t),
        ]);
        tube(m.trim, ring, 0.1, p.tube);
        const crownHeight = stage(fill, 0.66, 1) * 0.51;
        for (let i = 0; i < 12; i++) {
            const rad = (i * TAU) / 12;
            const r = [cx + slit * Math.cos(rad), H + 1.14, z + slitDepth * Math.sin(rad)];
            const s = [
                cx + slit * Math.cos(rad + TAU / 12),
                H + 1.14,
                z + slitDepth * Math.sin(rad + TAU / 12),
            ];
            m.glass.triangle(r, s, [cx, H + 1.18 + crownHeight, z]);
        }
        if (next.growth >= 0.94 && b.connections?.includes(b.id + 1)) {
            const nextLip = 0.8 * (1 - 0.2 * next.voicing);
            tube(
                m.stone,
                paths(p.arc, (t) => [
                    mix(cx, next.bend * 0.72, t),
                    mix(H, next.height, t) + 1.02 - 0.36 * Math.sin(t * Math.PI),
                    mix(z - slitDepth, next.center + nextLip, t),
                ]),
                0.082,
                p.tube,
            );
        }
    }
}

let cache = null;
const snap = (v, n) => Math.round(v * n) / n;
function readBay(b, grammar) {
    // Quantization avoids re-sweeping the building for <1% material changes.
    const voicing = snap(b.voicing || 0, 30);
    return {
        id: b.id,
        span: b.span,
        center: b.center,
        rhythm: b.rhythm,
        voicing,
        height: b.height + (VAULT_RISE[grammar] || 0) + 1.25 * voicing * snap(b.growth, 100),
        growth: snap(b.growth, 100),
        bend: snap(b.bend, 30),
        stress: snap(1 - Math.exp(-35 * b.stress), 18),
        branches: b.branches.map((a) => ({
            mass: snap(a.mass, 60),
            phase: snap(a.phase, 20),
            active: a.active,
        })),
        connections: b.connections,
    };
}
export function meshHall(hall, config = {}) {
    const grammar = config.grammar || 'vault',
        profile = config.profile || 'interactive';
    const family = [config.seed || 0, grammar, profile].join('|');
    const p = profiles[profile] || profiles.interactive;
    if (!cache || cache.family !== family) cache = { family, bays: [], mesh: null };
    let dirty = false;
    const bays = hall.bays.map((b) => readBay(b, grammar));
    for (const b of bays) {
        const next = bays[Math.min(b.id + 1, bays.length - 1)],
            key = JSON.stringify([b, next.span, next.height, next.bend, next.growth, next.voicing]);
        if (cache.bays[b.id]?.key === key) continue;
        dirty = true;
        const m = Object.fromEntries(MATERIALS.map((k) => [k, new Stream()]));
        const z0 = b.center + D / 2,
            z1 = b.center - D / 2;
        if (grammar === 'forest') forestBay(m, p, b, z0);
        else if (grammar === 'groin') ruledBay(m, p, b, next, z0, z1);
        else if (grammar === 'fan') fanBay(m, p, b, next, z0, z1);
        else {
            for (const side of [-1, 1]) {
                pier(m, p, b, side, z0, grammar);
                crowns(m, p, b, side, z0, grammar);
                chapels(m, p, b, next, side, z0, z1);
            }
            ceiling(m, p, b, next, z0, z1, grammar);
            if (b.id === 8) {
                rose(m, p, b.growth);
                apseDoor(m, p, b.growth);
            }
        }
        cache.bays[b.id] = {
            key,
            streams: Object.fromEntries(MATERIALS.map((k) => [k, m[k].finish()])),
        };
    }
    // A worker may transfer the combined buffer and detach it. The private
    // per-bay streams remain usable even when the consumer transfers ownership.
    if (!dirty && cache.mesh?.stone?.byteLength) return cache.mesh;
    const combined = {};
    for (const k of MATERIALS) {
        const chunks = cache.bays.map((v) => v.streams[k]);
        const size = chunks.reduce((sum, v) => sum + v.length, 0);
        const total = new Float32Array(size);
        let offset = 0;
        for (const chunk of chunks) {
            total.set(chunk, offset);
            offset += chunk.length;
        }
        combined[k] = total;
    }
    cache.mesh = combined;
    return combined;
}

// A ridged lamina with two margins and a herringbone of veins. The two tips
// are triangles; the intermediate sections share the raised central midrib.
function leafPanel(m, p, start, end, width, fold, skin, vein = 0.055) {
    const count = p.arc < 10 ? 8 : 12;
    const row = (t, side) => {
        const mid = between(start, end, t),
            wave = Math.sin(Math.PI * t);
        for (let j = 0; j < 3; j++)
            mid[j] += wave * (side * width[j] + (1 - Math.abs(side)) * 0.55 * fold[j]);
        return mid;
    };
    for (const side of [-1, 1]) {
        for (let i = 0; i < count; i++) {
            const a = i / count,
                b = (i + 1) / count;
            if (i === 0) skin.triangle(start, row(b, side), row(b, 0));
            else if (i === count - 1) skin.triangle(row(a, 0), row(a, side), end);
            else skin.quad(row(a, 0), row(a, side), row(b, side), row(b, 0));
        }
        tube(
            m.stone,
            paths(count, (t) => row(t, side)),
            vein * 1.8,
            p.tube,
        );
        for (let i = 1; i <= 4; i++)
            tube(m.trim, [row(i / 7, 0), row(i / 7 + 0.19, side)], vein * 0.68, 4);
    }
    tube(
        m.trim,
        paths(count, (t) => row(t, 0)),
        vein,
        p.tube,
    );
}

function forestBay(m, p, b, z0) {
    const g = b.growth;
    for (const side of [-1, 1]) {
        const lane = b.branches[side + 1],
            x = side * b.span;
        const rhythm = Math.sin(b.id * 1.61 + side * 1.2);
        const stem = (t) => [
            x + side * (1.15 * Math.sin(t * 5 + rhythm * 0.75) - 1.15 * Math.sin(rhythm * 0.75)) * t,
            t * (8.5 + 1.6 * rhythm),
            z0 + (1.1 * rhythm + 0.46 * side) * t,
        ];
        const extent = 0.1 + 0.9 * stage(g, 0, 0.56);
        tube(
            m.stone,
            paths(p.arc + 2, stem, extent),
            (t) => (0.62 - 0.3 * t) * (1 + 0.12 * rhythm),
            p.tube + 3,
            true,
        );
        // Attached roots twist into separate trunks before splaying at different heights.
        for (let i = 0; i < 5; i++) {
            const a = (i * TAU) / 5 + rhythm * 0.4;
            const root = (t) => {
                const v = stem(t),
                    reach = 0.33 + 0.72 * (1 - t) ** 6 + 0.17 * Math.sin(t * Math.PI);
                v[0] += Math.cos(a + t * 1.7) * reach;
                v[2] += Math.sin(a + t * 1.7) * reach;
                return v;
            };
            tube(m.stone, paths(p.arc + 2, root, extent), (t) => 0.28 - 0.16 * t, p.tube + 1, true);
        }
        const shooting = stage(g * 0.75 + lane.mass * 0.55, 0.2, 0.8);
        if (shooting > 0) {
            for (let n = 0; n < 6; n++) {
                const dir = n % 2 === 0 ? -1 : 1;
                const anchor = stem(extent * (0.48 + 0.095 * n));
                const delta =
                    n < 4
                        ? -side * (2.65 + 1.0 * n + 0.65 * rhythm + 0.95 * b.stress)
                        : side * (2.2 + 0.56 * n);
                const lift = 5.15 + (n % 3) * 1.3;
                const end = [
                    anchor[0] + delta + lane.phase,
                    anchor[1] + lift,
                    z0 + dir * (2.1 + 0.35 * n),
                ];
                const branch = (t) =>
                    cubic(
                        anchor,
                        [anchor[0] + delta * 0.06, anchor[1] + 2.2, anchor[2]],
                        [anchor[0] + delta * 0.51, anchor[1] + lift * 0.88, end[2] - 0.75 * dir],
                        end,
                        t,
                    );
                tube(
                    m.stone,
                    paths(p.arc, branch, shooting),
                    (t) => (0.37 + 0.14 * b.stress - 0.27 * t) * growingTip(t, shooting),
                    p.tube + 1,
                    true,
                );
                if (lane.active) {
                    const junction = branch(0.58 * shooting),
                        tip = [end[0] - side * 0.88, end[1] + 1.3, end[2] - dir * 2.45];
                    tube(
                        m.stone,
                        paths(
                            6,
                            (t) =>
                                cubic(
                                    junction,
                                    [junction[0], junction[1] + 0.77, junction[2]],
                                    [tip[0] + side * 0.58, tip[1] - 0.2, tip[2]],
                                    tip,
                                    t,
                                ),
                            shooting,
                        ),
                        (t) => 0.16 - 0.115 * t,
                        p.tube,
                        true,
                    );
                }
                if (shooting > 0.47 && n < 5) {
                    const tip = branch(shooting),
                        length = stage(shooting, 0.47, 1);
                    leafPanel(
                        m,
                        p,
                        tip,
                        [
                            tip[0] - side * (2.25 + length),
                            tip[1] + 1.65 * length,
                            tip[2] + dir * 1.9 * length,
                        ],
                        [0.3 * length, 0, (1.0 + 0.48 * lane.mass) * length],
                        [0, 0.55 * length, 0],
                        n === 2 ? m.glass : m.stone,
                        0.046,
                    );
                }
            }
        }
        // Flat facades yield to narrow glazed leaves behind an outer grove.
        const outer = [side * 10.92, 0.05, b.center];
        const top = [side * 10.45, 0.6 + 11.8 * g, b.center + rhythm * 1.05];
        leafPanel(m, p, outer, top, [0, 0, 0.35 + 1.62 * g], [-side * 0.5, 0, 0], m.glass, 0.084);
        if (g > 0.18) {
            const h = stage(g, 0.18, 0.9);
            for (const dir of [-1, 1]) {
                const path = paths(
                    p.arc,
                    (t) =>
                        cubic(
                            [side * 10.7, 0.08, z0],
                            [side * 10.0, 3.8, z0],
                            [side * 9.8, 6.4, z0 + dir * 1.6],
                            [side * 8.8, 9.5, z0 + dir * 2.6],
                            t,
                        ),
                    h,
                );
                tube(m.stone, path, (t) => 0.4 - 0.26 * t, p.tube + 2, true);
            }
        }
        if (g > 0.18) {
            const knot = stem(0.53 * extent),
                a = [knot[0] - side * 0.8, knot[1] - 0.32, knot[2] + 0.3];
            tube(m.trim, [knot, a], 0.045, p.tube);
            leafPanel(m, p, [a[0], a[1] - 0.68, a[2]], a, [0.19, 0, 0.12], [0, 0, 0.12], m.glow, 0.028);
        }
    }
    if (b.id === 8) {
        const h = 2.4 + 12.5 * g,
            z = -47.7,
            width = 0.8 + 2.55 * g;
        leafPanel(m, p, [0, 0.05, z], [0, h, z], [width, 0, 0], [0, 0, 0.9], m.glass, 0.17);
        leafPanel(
            m,
            p,
            [0, h * 0.19, z + 0.71],
            [0, h * 0.67, z + 0.71],
            [width * 0.45, 0, 0],
            [0, 0, 0.52],
            m.glow,
            0.092,
        );
        for (const side of [-1, 1])
            for (let i = 0; i < 5; i++) {
                const spread = width * (0.82 + 0.34 * i),
                    y = h * (0.53 + 0.094 * i);
                const root = [side * width * 0.48, 0.04, z + 0.34],
                    tip = [side * spread, y, z + 0.18];
                tube(
                    m.stone,
                    paths(p.arc, (t) =>
                        cubic(
                            root,
                            [side * width * 0.14, y * 0.44, z + 0.38],
                            [side * spread * 0.94, y * 0.65, z + 0.2],
                            tip,
                            t,
                        ),
                    ),
                    (t) => 0.34 * (1 - 0.86 * t),
                    p.tube + 1,
                    true,
                );
                leafPanel(
                    m,
                    p,
                    between(root, tip, 0.73),
                    tip,
                    [0.28 * g + 0.04, 0, 0],
                    [0, 0, 0.15],
                    m.glow,
                    0.036,
                );
            }
    }
}

function ruledBay(m, p, b, next, z0, z1) {
    const g = b.growth,
        direction = b.id % 2 ? 1 : -1,
        peakX = direction * (2.7 + 0.55 * b.bend + 1.3 * b.voicing);
    const peak = [peakX, 1.4 + g * (b.height - 0.7), z0];
    const nextPeak = [
        -direction * (2.7 + 0.55 * next.bend + 1.3 * next.voicing),
        1.4 + next.growth * (next.height - 0.7),
        z1,
    ];
    const width = b.span;
    for (const side of [-1, 1]) {
        const root = [side * width, 0.05, z0];
        const h = 1.25 + g * (6.55 + 2.15 * side * direction);
        const shoulder = [side * (width + 1.65 * g), h, z0];
        const back = [
            side * (next.span + 1.65 * next.growth),
            1.25 + next.growth * (6.55 - 2.15 * side * direction),
            z1,
        ];
        const extent = stage(g, 0.12, 0.82);
        // Three solid blades form each asymmetric V. No circular section or capital.
        for (const shift of [-0.54, 0.54]) {
            const toe = [root[0], root[1], z0 + shift],
                heel = [root[0] + side * 0.68, root[1], z0 + shift * 0.55];
            const head = [shoulder[0], h, z0 + shift * 0.46];
            m.stone.triangle(toe, heel, head);
            tube(m.stone, [toe, head], (t) => 0.23 - 0.08 * t, 4, true);
            tube(m.trim, [heel, head], 0.043, 4);
        }
        tube(m.stone, [shoulder, back], 0.2, 4, true);
        // Outer side wall as a sawtooth band of raking solid and translucent fins.
        const wallX = side * 11.2;
        const A = [wallX, 0.02, z0],
            B = [wallX, 0.02, z1],
            C = [wallX - side * 1.05, h * 1.18, z1],
            E = [wallX + side * 0.12, h * 0.82, z0];
        m.stone.triangle(A, B, E);
        m.glass.triangle(B, C, E);
        for (let k = 0; k < 8; k++) {
            const t = (k + 0.5) / 8;
            tube(m.trim, [between(B, E, t), between(C, E, t)], 0.03 + 0.014 * (k % 3 === 0), 4);
        }
        tube(m.stone, [E, C], 0.17, 4, true);
        tube(m.stone, [B, C], 0.18, 4, true);
        if (extent <= 0) continue;
        const apex = between(shoulder, peak, extent),
            far = between(back, nextPeak, extent);
        const surface = (s, t) => between(between(shoulder, apex, s), between(back, far, s), t);
        const N = p.arc + 2;
        for (let j = 0; j < N; j++) {
            const a = j / N,
                c = (j + 1) / N;
            for (let k = 0; k < 4; k++) {
                const s = k / 4,
                    t = (k + 1) / 4;
                const mat = j === N - 2 || (k === 2 && j % 5 === 0) ? m.glass : m.stone;
                mat.quad(surface(a, s), surface(c, s), surface(c, t), surface(a, t));
            }
            const k = (j + 0.4) / N;
            tube(m.trim, [surface(k, 0), surface(k, 1)], 0.042, 4);
        }
        tube(m.stone, [shoulder, apex], 0.29, 4, true);
        tube(m.stone, [shoulder, far], 0.14, 4, true);
        tube(m.trim, [back, apex], 0.092, 4, true);
        if (b.stress > 0.19)
            tube(m.stone, [between(root, shoulder, 0.76), far], 0.075 + 0.13 * b.stress, 4, true);
        // Sloping counterforts and luminous triangular facets bracket the aisle.
        const buttress = [wallX, 0.02, z0 - 0.18];
        if (h > 5.2) tube(m.stone, [buttress, shoulder], 0.21, 4, true);
        const v = between(root, shoulder, 0.44),
            lens = [v[0] - side * 0.26, v[1] + 0.69, v[2]];
        m.glow.triangle(v, [v[0], v[1] + 1.02, v[2] + 0.28], lens);
    }
    if (b.id === 8) {
        // Three interlocking fields of straight strings surround a prism of light.
        const z = -47.7,
            h = 1.2 + g * 14.2,
            w = 0.6 + g * 6.5;
        const A = [-w, 0.05, z],
            B = [w, 0.05, z],
            C = [-w * 0.29, h, z],
            O = [w * 0.14, h * 0.42, z + 0.8];
        for (const [U, V, mat] of [
            [A, B, m.dark],
            [B, C, m.glass],
            [C, A, m.stone],
        ]) {
            mat.triangle(U, V, O);
            tube(m.stone, [U, V], 0.23, 4, true);
            for (let i = 1; i <= 14; i++) {
                const t = i / 15;
                tube(m.trim, [between(U, V, t), between(V, O, t)], 0.058, 4);
            }
        }
        const jewel = [O[0], O[1], O[2] + 0.76];
        const facet = (dx, dy) => [jewel[0] + w * dx, jewel[1] + h * dy, jewel[2] - 0.4];
        const north = facet(-0.12, 0.28),
            east = facet(0.35, 0.07),
            south = facet(0.11, -0.25),
            west = facet(-0.31, -0.04);
        m.glow.triangle(north, east, jewel);
        m.glass.triangle(east, south, jewel);
        m.glow.triangle(south, west, jewel);
        m.glass.triangle(west, north, jewel);
        tube(m.trim, [north, east, south, west, north], 0.062, 4);
        for (const t of [0.35, 0.58, 0.8])
            tube(
                m.trim,
                [between(A, O, t), between(B, O, t), between(C, O, t), between(A, O, t)],
                0.065,
                4,
            );
    }
}

function fanBay(m, p, b, next, z0, z1) {
    const g = b.growth;
    for (const side of [-1, 1]) {
        pier(m, p, b, side, z0, 'fan');
        const x = side * b.span,
            lane = b.branches[side + 1];
        const startY = Math.min(5.25, pierHeight(g) * 0.72);
        const chapel = stage(g, 0.04, 0.67),
            outerH = 0.56 + (6.54 + 2.2 * lane.mass) * chapel;
        if (chapel > 0.04) {
            const root = [side * 10.7, outerH * 0.88, z0];
            for (let j = -2; j <= 2; j++) {
                const spread = stage(g, 0.04, 0.86),
                    tip = [
                        side * (10.7 - 2.2 * spread),
                        outerH + 1.45 * spread,
                        z0 + j * 1.07 * spread,
                    ];
                tube(
                    m.stone,
                    paths(5, (t) =>
                        cubic(
                            root,
                            [root[0], outerH, root[2]],
                            [tip[0] + side * 0.72, tip[1], tip[2] * 0.22 + root[2] * 0.78],
                            tip,
                            t,
                        ),
                    ),
                    (t) => 0.16 - 0.09 * t,
                    p.tube,
                );
            }
        }
        const extent = stage(g + 0.2 * lane.mass, 0.14, 0.9);
        if (extent > 0) {
            // The fan flares from a single springing into a scalloped half-disc.
            // Alternating flutes form a folded stone conoid with glazed outer facets.
            const fans = p.arc < 10 ? 12 : 18,
                rings = p.arc < 10 ? 6 : 9;
            const point = (s, t) => {
                const a = (s - 0.5) * Math.PI * 1.11;
                const scallop = 0.86 + (0.14 + 0.09 * b.stress) * Math.cos(Math.PI * 2 * fans * s);
                const r = t * t * (0.91 + 0.09 * t);
                return [
                    x - side * (b.span + 0.85 + b.bend * 0.65) * Math.cos(a) * r,
                    startY +
                        (b.height * 0.76 - startY) * Math.sin(Math.PI * t * 0.5) +
                        r * (0.58 * scallop + 0.33 * Math.cos(2 * a) + 0.48 * b.voicing),
                    z0 + (0.52 * D + 1.05 * lane.mass) * Math.sin(a) * r,
                ];
            };
            for (let j = 0; j < fans; j++) {
                for (let i = 0; i < rings; i++) {
                    const a = j / fans,
                        c = (j + 1) / fans,
                        mid = (a + c) / 2;
                    const t = (i / rings) * extent,
                        u = ((i + 1) / rings) * extent;
                    for (const [l, r] of [
                        [a, mid],
                        [mid, c],
                    ]) {
                        const mat = i === rings - 1 && j % 3 === 1 ? m.glass : m.stone;
                        if (i === 0) mat.triangle(point(l, t), point(l, u), point(r, u));
                        else mat.quad(point(l, t), point(l, u), point(r, u), point(r, t));
                    }
                }
                const s = j / fans;
                tube(
                    m.trim,
                    paths(
                        p.arc,
                        (t) => {
                            const v = point(s, t);
                            v[1] -= 0.075;
                            return v;
                        },
                        extent,
                    ),
                    (t) => 0.105 + 0.055 * b.stress - 0.045 * t,
                    p.tube,
                    true,
                );
                if (j % 2 === 0) {
                    const ridge = paths(8, (t) => {
                        const v = point(
                            (j + t * 2) / fans,
                            extent * (0.6 + 0.14 * Math.sin(Math.PI * t)),
                        );
                        v[1] -= 0.08;
                        return v;
                    });
                    tube(m.trim, ridge, 0.052, p.tube);
                }
            }
            for (const t of [0.8, 1])
                tube(
                    m.stone,
                    paths(fans * 2, (s) => point(s, extent * t)),
                    0.092,
                    p.tube,
                );
            if (extent > 0.85) {
                const tip = point(0.5, extent),
                    peak = [b.bend * 0.55, b.height + 0.65, z0];
                tube(
                    m.stone,
                    paths(p.arc, (t) => halfArch(tip, peak, t, 'shell')),
                    0.13,
                    p.tube,
                    true,
                );
                const apex = point(0.5, extent);
                m.glass.triangle(point(0.22, extent), apex, peak);
                m.glass.triangle(apex, point(0.78, extent), peak);
            }
        }
        // A branching screen repeats the scallop at the much smaller chapel scale.
        const h = 0.7 + 6.3 * g,
            wallX = side * 11.23,
            k = b.center;
        m.stone.quad([wallX, 0, z0], [wallX, 0.59, z0], [wallX, 0.59, z1], [wallX, 0, z1]);
        for (let j = 0; j < 5; j++) {
            const a = (j / 4 - 0.5) * Math.PI * 0.81;
            const root = [wallX, 0.51, k],
                tip = [wallX, h * (0.65 + 0.35 * Math.cos(a)), k + 0.47 * D * Math.sin(a)];
            tube(m.stone, [root, tip], (t) => 0.12 - 0.048 * t, p.tube);
            if (j < 4) {
                const a2 = ((j + 1) / 4 - 0.5) * Math.PI * 0.81;
                const other = [wallX, h * (0.65 + 0.35 * Math.cos(a2)), k + 0.47 * D * Math.sin(a2)];
                m.glass.triangle(root, tip, other);
            }
        }
    }
    if (b.id === 8) {
        const z = -47.67,
            w = 1.0 + 6.2 * g,
            h = 1.2 + 10.9 * g;
        const base = [0, 0.15, z + 0.44],
            ribs = 16;
        const top = (t) => {
            const a = (t - 0.5) * Math.PI * 0.96;
            return [w * Math.sin(a), 0.54 + h * (0.22 + 0.78 * Math.cos(a)), z];
        };
        for (let i = 0; i < ribs; i++) {
            const left = top(i / ribs),
                right = top((i + 1) / ribs);
            m.glass.triangle(base, left, right);
            const path = paths(p.arc, (t) =>
                cubic(
                    base,
                    [left[0] * 0.05, h * 0.27, z + 0.72],
                    [left[0] * 0.68, left[1] * 0.67, z + 0.3],
                    left,
                    t,
                ),
            );
            tube(m.trim, path, (t) => 0.14 - 0.085 * t, p.tube);
            tube(m.stone, [left, right], 0.12, p.tube);
        }
        tube(m.stone, [base, top(1)], 0.16, p.tube);
    }
}
