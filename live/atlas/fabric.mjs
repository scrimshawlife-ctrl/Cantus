import { settings, TAU, clamp } from './catalog.mjs';
export const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const mul = (a, t) => [a[0] * t, a[1] * t, a[2] * t];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a, b) => [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
];
export const norm = (a) => Math.sqrt(dot(a, a));
export const unit = (a) => mul(a, 1 / (norm(a) || 1));
export const dist = (a, b) => norm(sub(a, b));
export const at = (a, b, t) => add(a, mul(sub(b, a), t));
export const polar = (r, t, y = 0, x = 0, z = 0) => [x + r * Math.sin(t), y, z + r * Math.cos(t)];
export function footDistance(x, z, a, b) {
    const dx = b[0] - a[0],
        dz = b[1] - a[1],
        u = clamp(((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1));
    return Math.hypot(x - a[0] - u * dx, z - a[1] - u * dz);
}
// The shell is built once in metres. Decorative relief is excluded from the propagation mesh.
export class Fabric {
    constructor(user, visual = true) {
        this.c = settings(user);
        this.visual = visual;
        this.faces = [];
        this.buffers = {};
        this.blocks = [];
        this.members = [];
        this.cells = [];
        this.ports = [];
        this.annotations = [];
        this.stations = [];
        this.outside = false;
        this.ground = () => 0;
        this.limit = () => true;
        this.kind = 'masonry';
        this.skin = 'stone';
        this.trim = 'trim';
        this.openBoundary = 0;
    }
    rect(w, d, z = 0) {
        this.bounds = [-w / 2, w / 2, z - d / 2, z + d / 2];
        this.scale = Math.max(w, d);
        this.center = [0, z];
    }
    cell(name, volume, loss = 0, contains = () => true) {
        this.cells.push({ name, volume, loss, contains });
    }
    zone(x, z, y = 1.5) {
        const i = this.cells.findIndex((c) => c.contains(x, z, y));
        return Math.max(0, i < 0 ? this.cells.length - 1 : i);
    }
    link(a, b, area, transmission = 1) {
        this.ports.push({ a, b, area, transmission });
    }
    // Retain one polygon for early reflections, and account for both faces
    // of partitions or area shares across several diffuse volumes.
    expose(start, ...zones) {
        for (const f of this.faces.slice(start)) f.exposed = zones.map((i) => [i, f.area]);
    }
    station(name, x, z, yaw = 0, pitch = 0.12) {
        this.stations.push({ name, x, z, y: this.ground(x, z) + 1.55, yaw, pitch });
    }
    pose(i = 0) {
        const s = this.stations[i];
        return { ...s, y: this.ground(s.x, s.z) + 1.6 };
    }
    source() {
        const s = this.stations[this.c.source];
        return [s.x, this.ground(s.x, s.z) + 1.5, s.z];
    }
    walkable(x, z, r = 0.24) {
        const [x0, x1, z0, z1] = this.bounds;
        if (x < x0 + r || x > x1 - r || z < z0 + r || z > z1 - r || !this.limit(x, z, r)) return false;
        return !this.blocks.some((b) =>
            b.a
                ? footDistance(x, z, b.a, b.b) < b.r + r
                : b.r
                  ? Math.hypot(x - b.x, z - b.z) < b.r + r
                  : Math.hypot(
                        Math.max(0, Math.abs(b.x - x) - b.w / 2),
                        Math.max(0, Math.abs(b.z - z) - b.d / 2),
                    ) < r,
        );
    }
    move(p, dx, dz) {
        const n = Math.ceil(Math.hypot(dx, dz) / 0.11) || 1;
        for (let i = 0; i < n; i++) {
            if (this.walkable(p.x + dx / n, p.z)) p.x += dx / n;
            if (this.walkable(p.x, p.z + dz / n)) p.z += dz / n;
        }
        p.y = this.ground(p.x, p.z) + 1.6;
        return p;
    }
    face(points, m = this.skin, physical = true, role = 'wall') {
        if (!physical && !this.visual) return;
        if (role === 'roof' && this.c.ceiling !== 'original') m = this.c.ceiling;
        const a = points[0],
            b = points[1],
            c = points[2],
            d = points[3],
            n = cross(sub(b, a), sub(c, a)),
            s = norm(n);
        if (s < 1e-7) {
            if (d) this.face([a, c, d], m, physical, role);
            return;
        }
        if (this.visual) {
            const v = (this.buffers[m] ??= []);
            v.push(...a, ...b, ...c);
            if (d && dist(c, d) > 1e-6 && dist(a, d) > 1e-6) v.push(...a, ...c, ...d);
        }
        if (physical) {
            const area = 0.5 * (s + (d ? norm(cross(sub(c, a), sub(d, a))) : 0));
            const center = mul(points.reduce(add, [0, 0, 0]), 1 / points.length);
            const normal = mul(n, 1 / s);
            if (d && Math.abs(dot(sub(d, a), normal)) > 0.008) {
                this.physTri(a, b, c, m, role);
                this.physTri(a, c, d, m, role);
                return;
            }
            this.faces.push({ p: points, n: normal, area, m, role, center });
        }
    }
    physTri(a, b, c, m, role) {
        const n = cross(sub(b, a), sub(c, a)),
            area = norm(n) / 2;
        if (area > 1e-7)
            this.faces.push({
                p: [a, b, c],
                n: unit(n),
                area,
                m,
                role,
                center: mul(add(add(a, b), c), 1 / 3),
            });
    }
    plane(x, z, w, d, y = 0, m = 'tile', role = 'floor', physical = true) {
        if (w < 0.001 || d < 0.001) return;
        this.face(
            [
                [x - w / 2, y, z - d / 2],
                [x - w / 2, y, z + d / 2],
                [x + w / 2, y, z + d / 2],
                [x + w / 2, y, z - d / 2],
            ],
            m,
            physical,
            role,
        );
    }
    floor(x, z, w, d, m = 'tile', y = 0) {
        this.plane(x, z, w, d, y, this.c.finish === 'original' ? m : this.c.finish);
    }
    wall(a, b, y, h, m = this.skin, physical = true, role = 'wall') {
        if (h <= 0.001 || (!physical && !this.visual) || Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.001)
            return;
        const A = (t) => [a[0], t, a[1]],
            B = (t) => [b[0], t, b[1]];
        this.face([A(y), B(y), B(y + h), A(y + h)], m, physical, role);
        if (physical && y < 1.95 && y + h > 0.12) this.blocks.push({ a, b, r: 0.045 });
    }
    gate(z, w, h, open, head, x = 0, m = this.skin) {
        head = Math.min(h, head);
        const avail = Math.min(w, open) / 2,
            hole = avail * this.c.door,
            L = x - w / 2,
            R = x + w / 2;
        this.wall([L, z], [x - avail, z], 0, h, m);
        this.wall([x + avail, z], [R, z], 0, h, m);
        this.wall([x - avail, z], [x + avail, z], head, h - head, m);
        if (hole < avail)
            for (const side of [-1, 1])
                this.wall([x + side * hole, z], [x + side * avail, z], 0, head, 'wood', true, 'door');
        for (const s of [-1, 1])
            this.box(x + s * (avail + 0.13), 0, z, 0.26, head, 0.38, this.trim, false);
        this.box(x, head, z, 2 * avail + 0.65, 0.23, 0.42, this.trim, false);
        return 2 * hole * head;
    }
    box(x, y, z, w, h, d, m = this.skin, physical = true, role = 'wall') {
        if (w <= 0.0001 || h <= 0.0001 || d <= 0.0001 || (!physical && !this.visual)) return;
        const corners = (t) =>
            [
                [-1, -1],
                [1, -1],
                [1, 1],
                [-1, 1],
            ].map(([i, j]) => [x + w * i * 0.5, t, z + d * j * 0.5]);
        const b = corners(y),
            t = corners(y + h);
        for (let i = 0; i < 4; i++) {
            const j = (i + 1) % 4;
            this.face([b[i], b[j], t[j], t[i]], m, physical, role);
        }
        this.face(t, m, physical, role);
        this.face(b, m, physical, role);
        if (physical && y < 1.95 && y + h > 0.12) this.blocks.push({ x, z, w, d });
    }
    beam(a, b, r, m = this.trim, physical = false) {
        if (!this.visual && !physical) return;
        const u = unit(sub(b, a)),
            v = mul(unit(cross(u, Math.abs(u[1]) > 0.93 ? [1, 0, 0] : [0, 1, 0])), r),
            w = cross(u, v);
        const k = [add(v, w), sub(w, v), mul(add(v, w), -1), sub(v, w)];
        for (let i = 0; i < 4; i++) {
            const j = (i + 1) % 4;
            this.face([add(a, k[i]), add(b, k[i]), add(b, k[j]), add(a, k[j])], m, physical, 'beam');
        }
    }
    ring(x, z, y, r, R, h, m = this.skin, n = 16, physical = false, role = 'column', flutes = 0) {
        if ((!physical && !this.visual) || h <= 0) return;
        const vertex = (i, t) =>
            polar((t ? R : r) * (1 - (i % 2) * flutes), (TAU * i) / n, y + t * h, x, z);
        for (let i = 0; i < n; i++)
            this.face(
                [vertex(i, 0), vertex(i + 1, 0), vertex(i + 1, 1), vertex(i, 1)],
                m,
                physical,
                role,
            );
        if (physical && y < 1.95) this.blocks.push({ x, z, r: Math.max(r, R) });
    }
    column(x, z, h, r, style = 'classical', m = this.skin, y = 0) {
        if (this.c.support !== 'original') m = this.c.support;
        const bud = style === 'bud',
            e = style === 'lotus' || bud,
            tim = style === 'timber',
            doric = style === 'doric',
            fac = style === 'square',
            thin = style === 'gothic',
            top = tim ? 1 : e ? 0.92 : doric ? 0.79 : 0.86;
        const shaft = h - (e ? 1.65 : tim ? 0.8 : 1.05) * r;
        const start = this.faces.length;
        this.members.push({ x, y, z, h, r, m, style });
        if (fac) {
            this.box(x, y, z, 1.7 * r, h, 1.7 * r, m, true, 'column');
        } else if (e || doric) {
            const n = e ? 12 : 16;
            this.ring(x, z, y, r, top * r, shaft, m, n, true);
            const lip = bud ? 0.72 : e ? 2.7 / r : 1.27;
            this.ring(x, z, y + shaft, top * r, r * lip, h - shaft - 0.3 * r, m, n, true);
            this.box(x, y + h - 0.3 * r, z, 2.53 * r, 0.3 * r, 2.53 * r, m, true, 'column');
        } else this.ring(x, z, y, r, top * r, h, m, 8, true);
        if (['karnak', 'kanheri', 'nara', 'rome', 'athens'].includes(this.c.id)) {
            for (let i = start; i < this.faces.length; i++) {
                const f = this.faces[i];
                if (Math.abs(f.n[1]) < 0.25)
                    f.strip = {
                        width: fac ? 1.7 * r : (1 + top) * r,
                        axis: unit([f.n[2], 0, -f.n[0]]),
                    };
            }
        }
        if (!this.visual) return;
        if (!fac) {
            const N = doric ? 40 : e ? 24 : 16,
                fl = doric ? 0.065 : 0.0;
            this.ring(
                x,
                z,
                y,
                r * 1.025,
                r * (1 + top) * 0.54,
                0.41 * shaft,
                m,
                N,
                false,
                'column',
                fl,
            );
            this.ring(
                x,
                z,
                y + 0.41 * shaft,
                r * (1 + top) * 0.54,
                r * top * 1.025,
                0.59 * shaft,
                m,
                N,
                false,
                'column',
                fl,
            );
        }
        const band = (y0, base, cap, dy, mat = this.trim) =>
            this.ring(x, z, y + y0, r * base, r * cap, dy * r, mat, 20);
        if (!doric) band(0.02, 1.19, 1.19, 0.18, m);
        if (!doric) band(0.18 * r, 1.19, 1, 0.16);
        if (tim) {
            for (let j = 0; j < 3; j++)
                this.box(
                    x,
                    y + shaft + j * r * 0.26,
                    z,
                    (2.2 + 0.9 * j) * r,
                    0.26 * r,
                    (2.3 + 0.85 * j) * r,
                    j === 2 ? 'gilt' : 'wood',
                    false,
                );
        } else {
            band(shaft - 0.18 * r, top * 1.07, top * 1.07, 0.17);
            if (bud) {
                band(shaft, 0.96, 1.07, 0.33, m);
                band(shaft + 0.33 * r, 1.07, 0.73, 0.84, m);
            } else band(shaft, top * 1.02, e ? 2.7 / r : 1.27, e ? 1.17 : 0.65, m);
            band(
                shaft + (e ? 1.17 : 0.65) * r,
                bud ? 0.73 : e ? 1.64 : 1.27,
                bud ? 0.8 : e ? 2.7 / r : 1.29,
                0.14,
            );
            this.box(x, y + h - 0.3 * r, z, 2.53 * r, 0.3 * r, 2.53 * r, m, false);
        }
        if (thin || fac)
            for (let k = 0; k < 4; k++) {
                const [a, , b] = polar(0.94 * r, (k * Math.PI) / 2, y, x, z);
                this.ring(a, b, y, r * 0.23, r * 0.23, shaft, this.trim, 8);
            }
        if (e)
            for (let j = 1; j < 9; j++)
                band(
                    (j * shaft) / 10,
                    1.055 - j * 0.006,
                    1.055 - j * 0.006,
                    0.046,
                    j % 3 ? 'trim' : 'gilt',
                );
    }
    // Finite arch voussoirs in a vertical plane through two points.
    arch(a, b, y, rise, t, m = this.trim, style = 'round', physical = true) {
        if (!physical && !this.visual) return;
        const span = Math.hypot(b[0] - a[0], b[1] - a[1]),
            striped = style === 'stripe' || style === 'upper',
            n = striped ? (this.c.surveyBase ? 9 : 17) : 16;
        const curve = (i, offset) => {
            const f = i / n,
                A =
                    (f - 0.5) *
                    Math.PI *
                    (style === 'stripe' ? 1 + (2 * Math.asin(0.39 / 1.2)) / Math.PI : 1),
                u = Math.sin(A),
                c = Math.cos(A);
            const q =
                style === 'point'
                    ? Math.sqrt(Math.max(0, (1 - Math.abs(u)) * (1 + Math.abs(u) / 3)))
                    : c;
            const s = 0.5 + u * (0.5 + offset / span);
            return [a[0] + (b[0] - a[0]) * s, y + q * (rise + offset), a[1] + (b[1] - a[1]) * s];
        };
        const v = mul(unit([b[1] - a[1], 0, a[0] - b[0]]), t * 0.48);
        for (let i = 0; i < n; i++) {
            const A = curve(i, 0),
                B = curve(i + 1, 0),
                C = curve(i + 1, t),
                D = curve(i, t),
                mat = striped && i % 2 ? 'brick' : m;
            this.face([add(A, v), add(B, v), add(C, v), add(D, v)], mat, physical, 'arch');
            this.face([sub(A, v), sub(B, v), sub(C, v), sub(D, v)], mat, physical && striped, 'arch');
            this.face([add(A, v), add(B, v), sub(B, v), sub(A, v)], mat, physical && striped, 'arch');
            this.face([add(C, v), add(D, v), sub(D, v), sub(C, v)], mat, false);
        }
    }
    // Revolution with a real aperture. Roof panels and ribs follow the same meridians.
    dome(
        x,
        z,
        base,
        r,
        h,
        eye = 0,
        m = this.skin,
        n = 32,
        rows = 10,
        start = 0,
        sweep = TAU,
        style = 'rib',
        zScale = 1,
    ) {
        const max = Math.acos(eye / r);
        const pt = (i, j) => {
            const v = polar(
                r * Math.cos((max * j) / rows),
                start + (i * sweep) / n,
                base + h * Math.sin((max * j) / rows),
                x,
                z,
            );
            v[2] = z + (v[2] - z) * zScale;
            return v;
        };
        for (let i = 0; i < n; i++)
            for (let j = 0; j < rows; j++) {
                const a = pt(i, j),
                    b = pt(i + 1, j),
                    c = pt(i + 1, j + 1),
                    d = pt(i, j + 1);
                if (style === 'coffer' && j < 5) {
                    const loop = [a, b, c, d],
                        center = mul(loop.reduce(add), 0.25);
                    const outward = unit(sub(center, [x, base, z]));
                    let last = loop;
                    // Stepped annuli replace the smooth patch, with no hidden reflector across the recess.
                    for (const [inset, depth] of [
                        [0.13, 0],
                        [0.18, 0.17],
                        [0.32, 0.17],
                        [0.37, 0.31],
                    ]) {
                        const next = loop.map((v) =>
                            add(at(v, center, inset), mul(outward, depth * (1 - j * 0.115))),
                        );
                        for (let k = 0; k < 4; k++) {
                            const l = (k + 1) % 4;
                            this.face([last[k], last[l], next[l], next[k]], m, true, 'roof');
                        }
                        last = next;
                    }
                    this.face(last, m, true, 'roof');
                } else this.face([a, b, c, d], m, true, 'roof');
                if (!this.visual) continue;
                if (style === 'rib' && i % 2 === 0) this.beam(a, d, r * 0.009, this.trim);
                if (j === 0 || (j === rows - 1 && eye > 0))
                    this.beam(j ? d : a, j ? c : b, r * 0.015, this.trim);
            }
    }
    // Polygon barrel, also used for the rock-cut nave.
    barrel(x, z0, z1, base, r, h, m = this.skin, n = 18, point = false) {
        const pt = (i, z) => {
            const u = -Math.cos((i * Math.PI) / n);
            return [
                x + r * u,
                base +
                    h *
                        (point
                            ? Math.sqrt((1 - Math.abs(u)) * (1 + Math.abs(u) / 3))
                            : Math.sin((i * Math.PI) / n)),
                z,
            ];
        };
        for (let i = 0; i < n; i++)
            this.face([pt(i, z0), pt(i, z1), pt(i + 1, z1), pt(i + 1, z0)], m, true, 'roof');
    }
    finish() {
        const c = this.c;
        if (this.stations.length !== 3) throw Error('Missing listening station');
        for (const f of this.faces) f.zone = this.zone(f.center[0], f.center[2], f.center[1]);
        for (const s of this.stations)
            if (!this.walkable(s.x, s.z)) throw Error(c.id + ' blocked station ' + s.name);
        for (const k in this.buffers) this.buffers[k] = new Float32Array(this.buffers[k]);
        return this;
    }
}
