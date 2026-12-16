import { portico, porticoHeight } from './portico.mjs';
import { treatments } from './pantheon.mjs';
import { probes } from './probes.mjs';
import { assemble } from './assembly.mjs';
import { Fabric, polar, at, add, mul } from './fabric.mjs';
import { TAU, seq } from './catalog.mjs';
import { kanheri, nara, cordoba, istanbul, paris, epidaurus } from './east.mjs';
const two = [-1, 1],
    pi = Math.PI;
const range = (a, b, n) => seq(n).map((i) => a + ((b - a) * i) / (n - 1));
const xz = (a) => [a[0], a[2]];
function sides(g, x, z0, z1, h, m = g.skin, cx = 0) {
    for (const s of two) g.wall([cx + s * x, z0], [cx + s * x, z1], 0, h, m);
}
function lintels(g, cols, zs, h, w = 0.45, m = g.skin) {
    for (const x of cols)
        g.box(x, h - 0.03, (zs[0] + zs.at(-1)) / 2, w, 0.4, zs.at(-1) - zs[0] + w, m, false);
    for (const z of zs)
        g.box((cols[0] + cols.at(-1)) / 2, h + 0.27, z, cols.at(-1) - cols[0] + w, 0.36, w, m, false);
}
function sanctum(g, x, z, w, d, h, m) {
    for (let i = 0; i < 5; i++) {
        const t = 1 - i * 0.15;
        g.box(x, h + i * 0.86, z, w * t, 0.86, d * t, m, false);
        g.box(x, h + i * 0.86 + 0.7, z, w * t + 0.36, 0.15, d * t + 0.36, 'trim', false);
        for (const s of two)
            for (let j = 0; j < 5; j++)
                g.box(
                    x + w * (j - 2) * t * 0.205,
                    h + i * 0.86,
                    z + (s * d * t) / 2,
                    0.27,
                    0.61,
                    0.28,
                    m,
                    false,
                );
    }
    g.ring(x, z, h + 4.3, 0.72, 0.18, 0.74, 'gilt');
}
function pattadakal(g, { w, h, o, alt }) {
    const r = 7 * w,
        // Infer the clear height at unit scale from the published interior volume.
        footprints = 16 * (1.7 * 0.39) ** 2,
        H =
            (1186 - (500 - 1.45 ** 2 * 1.23) - 4.3 * 3 * 4.35 - 0.53 * footprints) /
            (14 * 12 - footprints),
        A = 3.1 * o,
        z0 = -6,
        z1 = 6,
        b = -6 - 3 * h;
    g.skin = 'sand';
    g.rect(2 * r + 8, 18.85 - b + 10, (18.85 + b - 10) / 2);
    g.floor(0, 12.425, 2 * r + 8, 12.85, 'sand');
    g.limit = (x, z, t) =>
        z >= 6
            ? true
            : z >= -6
              ? Math.abs(x) < r - t || (Math.abs(z) < 1.9 - t && Math.abs(x) < r + 3 - t)
              : z >= b
                ? Math.abs(x) < 2.15 - t
                : Math.abs(x) < 5 - t;
    g.floor(0, 0, 2 * r, 12, 'sand');
    g.plane(0, 0, 2 * r, 12, H, 'sand', 'roof');
    g.gate(z0, 2 * r, H, 2.35 * o, 3.5);
    const front = g.gate(z1, 2 * r, H, A, 3.7);
    for (const s of two) {
        const x = s * r;
        for (const t of two) g.wall([x, t * 1.5], [x, 6 * t], 0, H);
        g.wall([x, -1.5], [x, 1.5], 3.7, H - 3.7);
        g.floor(s * (r + 1.5), 0, 3, 3.8, 'sand');
        g.plane(s * (r + 1.5), 0, 3, 3.8, 4, 'sand', 'roof');
        for (const z of [-1.4, 1.4]) g.column(s * (r + 2.56), z, 4, 0.26, 'square');
        if (alt) g.wall([s * (r + 2.65), -1.5], [s * (r + 2.65), 1.5], 0, 2.9, 'wood');
    }
    const cols = [-0.75, -0.31, 0.31, 0.75].map((v) => v * r),
        zs = [-4.3, -1.92, 1.92, 4.3];
    for (const x of cols) for (const z of zs) g.column(x, z, H - 0.53, 0.39, 'square');
    lintels(g, cols, zs, H - 0.53, 0.74);
    for (const x of cols)
        for (const z of zs)
            for (let j = 0; j < 5; j++) g.box(x, 0.6 + j * 0.74, z, 0.78, 0.115, 0.78, 'trim', false);
    g.box(0, H - 0.22, 0, 2 * r, 0.22, 12, 'sand', false);
    for (let i = 0; i < 4; i++)
        g.ring(0, 0, H - 0.52 + i * 0.1, 1.34 - 0.23 * i, 1.22 - 0.23 * i, 0.12, 'gilt', 24);
    sides(g, 2.15, b, z0, 4.35);
    g.floor(0, (b + z0) / 2, 4.3, z0 - b, 'sand');
    g.plane(0, (b + z0) / 2, 4.3, z0 - b, 4.35, 'sand', 'roof');
    g.gate(b, 10, 5, 2.55, 3.55);
    sides(g, 5, b - 10, b, 5);
    g.wall([-5, b - 10], [5, b - 10], 0, 5);
    // Split the floor and roof at the inner chamber so each loss belongs to the right volume.
    for (const [x, z, width, depth] of [
        [0, b - 4.95, 5.5, 5.9],
        [0, b - 1, 5.5, 2],
        [0, b - 8.95, 5.5, 2.1],
        [-3.875, b - 5, 2.25, 10],
        [3.875, b - 5, 2.25, 10],
    ]) {
        g.floor(x, z, width, depth, 'sand');
        g.plane(x, z, width, depth, 5, 'sand', 'roof');
    }
    const shrineStart = g.faces.length;
    g.gate(b - 2, 5.5, 5, 1.75, 2.8);
    sides(g, 2.75, b - 7.9, b - 2, 5);
    g.wall([-2.75, b - 7.9], [2.75, b - 7.9], 0, 5);
    for (const f of g.faces.slice(shrineStart)) f.reverseZone = 3;
    g.box(0, 0, b - 6, 1.45, 1.23, 1.45, 'granite');
    sanctum(g, 0, b - 5, 7.7, 7.7, 5, 'sand');
    for (const z of [8.6, 12, 16])
        for (const s of two) g.column(s * (z === 8.6 ? 2.4 : 1.94), z, 4, 0.32, 'square');
    g.plane(0, 7.5, 5.7, 3.2, 4, 'sand', 'roof');
    g.plane(0, 14, 5, 5, 4, 'sand', 'roof');
    g.box(0, 0, 14, 1.75, 1.1, 2.1, 'granite');
    g.cell('Forecourt', 2 * r * 12 * 5, 240, (_, z) => z > 6);
    g.cell(
        'Pillared hall',
        2 * r * 12 * H - footprints * (H - 0.53),
        alt ? 3 * 2 * 0.8 : 3 * 2 * 3.7,
        (_, z) => z >= -6,
    );
    g.cell('Vestibule', 4.3 * 3 * h * 4.35, 0, (_, z) => z > b);
    g.cell(
        'Ambulatory',
        5 * (100 - 5.5 * 5.9),
        0,
        (x, z) => Math.abs(x) > 2.75 || z < b - 7.9 || z > b - 2,
    );
    g.cell('Sanctuary', 5 * 5.5 * 5.9 - 1.45 ** 2 * 1.23);
    g.link(0, 1, front);
    g.link(1, 2, 2.35 * o * 3.5 * g.c.door);
    g.link(2, 3, 2.55 * 3.55 * g.c.door);
    g.link(3, 4, 1.75 * 2.8 * g.c.door);
    g.station('Threshold', 0, 4.94);
    g.station('Mandapa', 0.3, -0.5);
    g.station('Ambulatory', 3.85, b - 3.3, -0.06);
}
// Separate reduced model for the closed hall and inner shrine. No pavilion data transfer.
function hampiInterior(g, w, h, o) {
    const a = 6.5 * w,
        b = 6.8,
        partition = -b - 2.4,
        r = 3.55,
        side = 1.7 * 0.38;
    const H = ((1061 - 2.4 * 3.8 * 4.2 - (2 * r) ** 2 * 4.5) / (4 * 6.5 * b - 16 * side ** 2)) * h;
    g.skin = 'granite';
    g.rect(2 * a, b - partition + 2 * r, (b + partition - 2 * r) / 2);
    g.floor(0, 0, 2 * a, 2 * b, 'granite');
    sides(g, a, -b, b, H);
    const exit = g.gate(b, 2 * a, H, 2.4, 3.55);
    const aperture = g.gate(-b, 2 * a, H, 2.25, 3.25);
    const xs = [-4.8, -1.95, 1.95, 4.8].map((x) => x * w),
        zs = [-5.14, -2.18, 2.18, 5.14];
    for (const x of xs) for (const z of zs) g.column(x, z, H, 0.38, 'square');
    lintels(g, xs, zs, H - 0.43, 0.66);
    // A small missing panel is represented by a literal aperture.
    const half = 0.84 * o;
    for (const s of two) {
        g.plane((s * (a + half)) / 2, 0, a - half, 2 * b, H, 'granite', 'roof');
        g.plane(0, (s * (b + half)) / 2, 2 * half, b - half, H, 'granite', 'roof');
    }
    for (const [w, z0, z1, y] of [
        [3.8, partition, -b, 4.2],
        [2 * r, partition - 2 * r, partition, 4.5],
    ]) {
        sides(g, w / 2, z0, z1, y);
        g.floor(0, (z0 + z1) / 2, w, z1 - z0, 'granite');
        g.plane(0, (z0 + z1) / 2, w, z1 - z0, y, 'granite', 'roof');
    }
    const inner = g.gate(partition, 2 * r, 4.5, 1.68, 2.92);
    g.wall([-r, partition - 2 * r], [r, partition - 2 * r], 0, 4.5);
    sanctum(g, 0, partition - r, 2 * r, 2 * r, 4.5, 'granite');
    g.limit = (x, z, t) => Math.abs(x) < (z >= -b ? a : z >= partition ? 1.9 : r) - t;
    g.cell('Closed hall', (4 * a * b - 16 * side ** 2) * H, exit + 4 * half ** 2, (_, z) => z >= -b);
    g.cell('Passage', 2.4 * 3.8 * 4.2, 0, (_, z) => z >= partition);
    g.cell('Inner shrine', (2 * r) ** 2 * 4.5);
    g.link(0, 1, aperture);
    g.link(1, 2, inner);
    g.station('Entrance', 0, 5.4);
    g.station('Hall', 0, -1);
    g.station('Inner shrine', 0, partition - 3, pi);
}
function hampi(g, { w, h, o, alt }) {
    if (g.c.surveyBase) return hampiInterior(g, w, h, o);
    // ASI describes a recessed 30.5 m maha-mandapa, 40 outer and 16 inner supports.
    const R = (14.05 + 1.2 * o) * w,
        D = 14.05 + 1.2 * o,
        H = 4.35 * h;
    g.rect(2 * R + 8, 2 * D + 8);
    g.skin = 'granite';
    const cols = [-6, -2, 2, 6].map((x) => x * w),
        zs = [-6, -2, 2, 6];
    const pillar = (x, z) => {
        g.column(x, z, H - 0.48, 0.48, 'square');
        for (const s of two) {
            // Attached colonnettes are parts of a compound pier.
            g.ring(x + s * 0.54, z, 0.16, 0.146, 0.12, H - 0.8, 'granite', 10, true);
            g.box(x + s * 0.53, H - 0.72, z, 0.43, 0.34, 0.57, 'trim', false);
        }
    };
    for (const x of cols) for (const z of zs) pillar(x, z);
    lintels(g, cols, zs, H - 0.48, 0.8);
    for (const s of two) {
        for (const x of range(-8.75 * w, 8.75 * w, 6)) for (const z of [9.5, 12.65]) pillar(x, s * z);
        for (const x of [9.5, 12.65]) for (const z of [-6, -2, 2, 6]) pillar(s * x * w, z);
        for (const z of [9.5, 12.65]) g.box(0, H - 0.48, s * z, 18.5 * w, 0.48, 0.74, g.skin, false);
        for (const x of [9.5, 12.65]) g.box(s * x * w, H - 0.48, 0, 0.74, 0.48, 13, g.skin, false);
    }
    const a = 10 * w,
        b = 8,
        area = 4 * (R * b + a * (D - b));
    const pieces = [
        [0, 0, 2 * R, 2 * b],
        [0, (D + b) / 2, 2 * a, D - b],
        [0, -(D + b) / 2, 2 * a, D - b],
    ];
    for (const [x, z, width, depth] of pieces) {
        g.box(x, -1.5, z, width, 1.48, depth, g.skin, false);
        g.floor(x, z, width, depth, 'granite');
        if (!alt || z !== 0) {
            g.plane(x, z, width, depth, H, 'granite', 'roof');
            g.box(x, H, z, width, 0.48, depth, g.skin, false);
            for (const s of two) g.box((s * width) / 2, H - 0.12, z, 0.26, 0.23, depth, 'trim', false);
        }
    }
    // Access stairs at the front. The acoustic walkway ends at the last tread.
    for (let j = 0; j < 8; j++)
        g.box(0, -1.5, D + 0.21 + j * 0.42, 6, 1.5 - j * 0.1875, 0.42, g.skin, false);
    g.limit = (x, z, t) =>
        (Math.abs(z) < D - t && (Math.abs(z) < b - t ? Math.abs(x) < R - t : Math.abs(x) < a - t)) ||
        (z >= D - t && z < D + 3.36 - t && Math.abs(x) < 3 - t);
    g.ground = (_, z) => (z > D ? -Math.min(7, Math.floor((z - D) / 0.42)) * 0.1875 : 0);
    g.cell(
        'Canopy',
        area * H - 56 * (1.7 * 0.48) ** 2 * (H - 0.48),
        alt ? 4 * R * b : 0,
        (_, z) => z <= D,
    );
    g.cell('Open edge', 2 * D * 8 * H, 800);
    g.link(0, 1, 4 * (R + D) * H * 0.82);
    g.station('Outer steps', 0, D + 1.2);
    g.station('Canopy', 0, 0.5, 0.31);
    g.station('Open edge', R - 1.25, 4, 1.35);
}
function york(g, { w, h, o, alt }) {
    const a = (6.95 / (2 * Math.tan(pi / 8))) * w,
        R = a / Math.cos(pi / 8),
        H = 14.6,
        rise = 5.7 * h,
        F = 2.15 * o;
    g.rect(2 * a + 0.4, 2 * a + 7, 3.25);
    g.trim = 'trim';
    for (let i = 0; i < 8; i++) {
        const A = polar(R, ((i - 0.5) * pi) / 4),
            B = polar(R, ((i + 0.5) * pi) / 4),
            base = xz(A),
            end = xz(B);
        g.face([[0, 0, 0], A, B], g.c.finish === 'original' ? 'tile' : g.c.finish, true, 'floor');
        if (!i) g.gate(a, 2 * R * Math.sin(pi / 8), 4.4, F, 3.5);
        else g.wall(base, end, 0, 4.4);
        g.wall(base, end, 4.4, 8.4, 'glass');
        g.wall(base, end, 12.8, 1.8);
        const center = [0, H + rise, 0];
        for (let j = 0; j < 6; j++) {
            const lo = (t) => {
                let v = at(A, B, t);
                return [v[0], H, v[2]];
            };
            const e = lo(j / 6),
                f = lo((j + 1) / 6);
            for (let u = 0; u < 6; u++) {
                const roof = (p, k) => {
                    let q = at(p, center, k / 6);
                    q[1] = H + rise * (1 - (1 - k / 6) ** 2);
                    return q;
                };
                g.face(
                    [roof(e, u), roof(f, u), roof(f, u + 1), roof(e, u + 1)],
                    alt ? 'wood' : 'plaster',
                    true,
                    'roof',
                );
                if (j % 2 === 0) g.beam(roof(e, u), roof(e, u + 1), 0.115, 'trim');
            }
        }
        for (const t of range(0, 1, 9)) {
            const [x, , z] = at(A, B, t);
            g.beam([x * 0.984, 4.35, z * 0.984], [x * 0.984, 12.83, z * 0.984], 0.074);
            if (i !== 0 || Math.abs(x) > F / 2 + 0.36) {
                g.column(x * 0.958, z * 0.958, 3.54, 0.098, 'gothic', 'marble');
                g.box(x * 0.94, 0, z * 0.94, 0.57, 0.48, 0.57, 'stone', false);
            }
        }
        for (const y of [4.35, 8.4, 12.85, 14.47]) g.beam(add(A, [0, y, 0]), add(B, [0, y, 0]), 0.105);
        for (let j = 0; j < 4; j++) {
            const q = (t) => xz(mul(at(A, B, t), 0.983));
            g.arch(q(j / 4), q((j + 1) / 4), 10.3, 2.38, 0.11, 'trim', 'point', false);
            g.arch(q(j / 4), q((j + 1) / 4), 2.45, 1.48, 0.14, 'trim', 'point', false);
        }
        g.column(A[0] * 0.971, A[2] * 0.971, H, 0.19, 'gothic');
    }
    for (let j = 1; j <= 5; j++)
        for (let k = 0; k < 32; k++)
            g.beam(
                polar(0.45 * j, (TAU * k) / 32, 0.018),
                polar(0.45 * j, (TAU * (k + 1)) / 32, 0.018),
                0.015,
                'brick',
            );
    const q = F / 2,
        t = a + 4.6;
    g.floor(0, a + 2.3, F, 4.6);
    g.plane(0, a + 2.3, F, 4.6, 4.4, 'stone', 'roof');
    g.floor(q + 2.5, t - q, 5, F);
    g.plane(q + 2.5, t - q, 5, F, 4.4, 'stone', 'roof');
    for (const [a1, b1] of [
        [
            [-q, a],
            [-q, t],
        ],
        [
            [-q, t],
            [q + 5, t],
        ],
        [
            [q, a],
            [q, t - F],
        ],
        [
            [q, t - F],
            [q + 5, t - F],
        ],
        [
            [q + 5, t - F],
            [q + 5, t],
        ],
    ])
        g.wall(a1, b1, 0, 4.4);
    g.limit = (x, z, r) =>
        z > a
            ? z < t - r && x > -q + r && x < q + 5 - r && (x < q - r || z > t - F + r)
            : Math.abs(x) + Math.abs(z) < a * Math.SQRT2 - r;
    g.cell('Octagon', 8 * a * a * Math.tan(pi / 8) * (H + rise / 2), 0, (_, z) => z <= a);
    g.cell('Bent entry', 9.6 * F * 4.4);
    g.link(0, 1, F * 3.5 * g.c.door);
    g.station('East side', 0, -5.012 * w, pi, 0.42);
    g.station('Centre', 0, 0, 0.44, 0.49);
    g.station('Vestibule', 0, a + 2, 0, 0.19);
}
function karnak(g, { w, h, o, alt }) {
    const W = 51 * w,
        D = 26,
        H = Math.max(15, 21.2 * h),
        low = 13.17,
        soffit = low + 1,
        roof = H + 2.8;
    g.skin = 'sandstone';
    g.rect(2 * W, 2 * D);
    g.floor(0, 0, 2 * W, 2 * D, g.skin);
    g.faces.at(-1).exposed = [
        [0, 16.4 * 2 * D],
        [1, (W - 8.2) * 2 * D],
        [2, (W - 8.2) * 2 * D],
    ];
    sides(g, W, -D, D, soffit);
    for (const s of two) {
        g.gate(s * D, 16.4, soffit, 6 * o, 10);
        for (const side of two) g.wall([side * 8.2, s * D], [side * W, s * D], 0, soffit);
        g.wall([-8.2, s * D], [8.2, s * D], soffit, roof - soffit);
        for (const z of range(-21.2, 21.2, 6)) g.column(s * 5.15, z, H, 1.74, 'lotus');
        // Six ranks of nine closed papyri, then seven against the high nave.
        const xs = range(10.6, W - 3.2, 7).map((x) => x * s);
        for (const [i, x] of xs.entries()) {
            const zs = i ? range(-22.4, 22.4, 9) : range(-21.2, 21.2, 7);
            for (const z of zs) g.column(x, z, low, 1.4, 'bud');
            g.box(x, low, 0, 2, 1, D * 2, g.skin, false);
        }
        for (const z of range(-21.2, 21.2, 6)) g.box(s * 5.15, H, z, 3.4, 1.4, 3.4, g.skin, true);
        g.box(s * 5.15, H + 1.4, 0, 3.4, 1.4, D * 2, g.skin, true);
        // Clerestory grille at the high roof edge, open fraction 72%.
        const pitch = (2 * D) / 36,
            thick = 0.28 * pitch;
        for (let j = 0; j < 36; j++)
            g.box(s * 8.15, soffit, -D + pitch * (j + 0.5), 0.52, roof - soffit, thick, g.skin, true);
        for (let j = 0; j < 6; j++) {
            const len = (2 * D) / 6,
                z = -D + len * (j + 0.5);
            if (!alt || j % 3 === 0)
                g.plane((s * (W + 8.2)) / 2, z, W - 8.2, len, soffit, g.skin, 'roof');
        }
    }
    if (!alt) g.plane(0, 0, 16.4, 2 * D, roof, g.skin, 'roof');
    const displaced = (height, r, lip) => {
        const shaft = height - 1.65 * r;
        const frustum = (a, b, length) => (a * a + a * b + b * b) * length;
        return (
            frustum(r, 0.92 * r, shaft) +
            frustum(0.92 * r, lip * r, 1.35 * r) +
            (2.53 * r) ** 2 * 0.3 * r
        );
    };
    g.cell(
        'High nave',
        16.4 * 2 * D * roof -
            12 * (displaced(H, 1.74, 2.7 / 1.74) + 3.4 ** 2 * 1.4) -
            2 * 3.4 * 1.4 * 2 * D,
        4 * D * (roof - soffit) * 0.72 + 120 * o * g.c.door + (alt ? 16.4 * 2 * D : 0),
        (x) => Math.abs(x) < 8.2,
    );
    for (const s of two) {
        g.cell(
            s < 0 ? 'North forest' : 'South forest',
            (W - 8.2) * 2 * D * soffit - 61 * displaced(low, 1.4, 0.72),
            alt ? ((W - 8.2) * 2 * D * 2) / 3 : 0,
            (x) => x * s >= 8.2,
        );
        g.link(0, g.cells.length - 1, 2 * D * soffit);
    }
    g.station('Pylon', 0, 24.2, 0, 0.27);
    g.station('Nave', 0, -4, 0.43, 0.39);
    g.station('Side aisle', 10.6 + ((W - 13.8) * 3.5) / 6, 2.8, pi / 2, 0.21);
}
function rome(g, { w, h, o, alt }) {
    const R = 21.65 * w,
        H = 21.65,
        eye = alt ? 0 : 4.45 * o,
        n = 56,
        q = 2.225,
        faceAngle = (1.5 * TAU) / n,
        chord = R * Math.cos(faceAngle);
    g.skin = 'roman';
    g.rect(2 * R + 8, 2 * R + 22, 7);
    let niches = 0;
    g.dome(0, 0, H, R, R * h, eye, 'roman', 28, 8, -pi / n, TAU, 'coffer');
    // Each dome chord spans two drum facets. Close the narrow openings
    // along the springing without superposing a second ceiling.
    for (let i = 0; i < n; i += 2)
        g.face(
            [0, 1, 2].map((j) => polar(R, ((i + j - 0.5) * TAU) / n, H)),
            'stone',
            true,
            'ledge',
        );
    const entryStart = g.faces.length;
    const entry = g.gate(chord, 2 * R * Math.sin(faceAngle), 10.8, 2 * q, 7.53, 0, 'marble');
    g.expose(entryStart, 0, 1);
    g.entry = { width: 2 * q, height: 7.53, area: entry };
    for (let i = 0; i < n; i++) {
        const t = ((i - 0.5) * TAU) / n,
            u = ((i + 0.5) * TAU) / n;
        const A = polar(R, t),
            B = polar(R, u);
        g.face([[0, 0, 0], A, B], g.c.finish === 'original' ? 'tile' : g.c.finish, true, 'floor');
        if (i === 0 || i === 1 || i === n - 1) {
            const up = (p) => [p[0], 10.8, p[2]];
            g.face([up(A), up(B), [0, 10.8, chord]], 'marble', true, 'ledge');
        } else if ([0, 1, 6].includes(i % 7)) {
            // Seven bays. Alternate straight and splayed backs, with a deeper axial exedra.
            const j = Math.round(i / 7),
                k = i - j * 7;
            const depth = (v) =>
                j % 2 ? 2.6 : (j === 4 ? 3.6 : 3.2) * Math.sqrt(Math.max(0, 1 - (v / 1.5) ** 2));
            const d0 = depth(k - 0.5),
                d1 = depth(k + 0.5),
                C = polar(R + d1, u),
                E = polar(R + d0, t);
            const up = (p) => add(p, [0, 10.8, 0]);
            g.face([A, B, C, E], g.c.finish === 'original' ? 'marble' : g.c.finish, true, 'floor');
            g.face([A, B, C, E].map(up), 'marble', true, 'roof');
            g.wall(xz(E), xz(C), 0, 10.8, 'marble');
            if (k === -1) g.wall(xz(A), xz(E), 0, 10.8, 'marble');
            if (k === 1) g.wall(xz(B), xz(C), 0, 10.8, 'marble');
            niches += 10.8 * 0.5 * ((R + d0) * (R + d1) - R * R) * Math.sin(u - t);
        } else g.wall(xz(A), xz(B), 0, 10.8, 'marble');
        g.wall(xz(A), xz(B), 10.8, H - 10.8, 'stone');
        for (const y of [1.6, 10.4, 11, 15.8, 20.9, 21.48])
            g.beam(polar(R - 0.19, t, y), polar(R - 0.19, u, y), 0.27, y < 11 ? 'trim' : 'marble');
        if (i % 7 === 2 || i % 7 === 5) {
            const [x, , z] = polar(R - 1.15, (i * TAU) / n);
            g.column(x, z, 10.4, 0.61, 'classical', i % 7 === 5 ? 'sand' : 'marble');
            g.beam(polar(R - 0.44, t, 12), polar(R - 0.44, t, 20.6), 0.22, 'trim');
        }
    }
    treatments(g, R, H, R * h);
    g.portico = portico(g, R);
    g.floor(0, R + 8, 32, 17, 'marble');
    g.plane(0, R + 8, 32, 17, porticoHeight, 'stone', 'roof');
    g.face(
        [
            [-16, porticoHeight, R + 16],
            [16, porticoHeight, R + 16],
            [0, 17, R + 16],
        ],
        'stone',
    );
    g.limit = (x, z, r) =>
        Math.hypot(x, z) < R - r ||
        (z > R - 1 && Math.abs(x) < (z > R + 0.25 ? 16 : q) - r && z < R + 16);
    const cut = Math.sqrt(1 - (eye / R) ** 2);
    g.cell(
        'Rotunda',
        pi * R * R * (H + R * h * (cut - cut ** 3 / 3)) + niches,
        pi * eye * eye,
        (_, z) => z <= R,
    );
    g.cell('Portico', 32 * 17 * porticoHeight - g.portico.volume, (880 * porticoHeight) / 13);
    g.link(0, 1, entry);
    g.station('Bronze doors', 0, R - 2, 0, 0.72);
    g.station('Oculus', 0, 0, 0.1, 1.16);
    g.station('Portico', 0, R + 10, 0, 0.28);
}
function athens(g, { w, h, o, alt }) {
    const W = 15.44 * w,
        D = 34.7515,
        H = 10.433,
        cornice = 13.728,
        room = 13.09;
    g.skin = 'marble';
    g.rect(2 * W, 2 * D);
    g.floor(0, 0, 2 * W, 2 * D, 'marble');
    // Corner contraction closes the difference from the average clear run.
    const axes = (half, n, spacing) => [
        -half + 1.18,
        ...range((-spacing * (n - 3)) / 2, (spacing * (n - 3)) / 2, n - 2),
        half - 1.18,
    ];
    for (const [i, x] of axes(W, 8, 4.296 * w).entries())
        for (const [j, z] of axes(D, 17, 4.296).entries())
            if (!i || !j || i === 7 || j === 16) g.column(x, z, H, 1.905 / 2, 'doric');
    const r = (19.065 * w) / 2,
        front = 21.9,
        rear = -21.37;
    const divided = [
        [1, 2 * r * 29.9],
        [2, 2 * r * 13.37],
    ];
    g.faces.find((f) => f.role === 'floor').exposed = [
        [0, 4 * W * D - 2 * r * (front - rear)],
        ...divided,
    ];
    for (const x of [-r, r]) {
        g.wall([x, rear], [x, front], 0, room);
        g.faces.at(-1).exposed = [
            [0, (front - rear) * room],
            [1, 29.9 * room],
            [2, 13.37 * room],
        ];
    }
    const east = g.faces.length;
    const gate = g.gate(front, 2 * r, room, 4.6 * o, 7.3);
    g.expose(east, 0, 1);
    const west = g.faces.length;
    const westArea = g.gate(rear, 2 * r, room, 4 * o, 6);
    g.expose(west, 0, 2);
    g.wall([-r, -8], [r, -8], 0, room);
    g.expose(g.faces.length - 1, 1, 2);
    for (const s of two)
        for (const x of range(-r + 0.74, r - 0.74, 6)) g.column(x, s * 24.7, 10, 0.74, 'doric');
    const inner = (x, z) => {
        g.column(x, z, 7, 0.47, 'doric');
        g.column(x, z, room - 7, 0.36, 'doric', 'marble', 7);
    };
    for (const s of two) for (const z of range(-5, 16, 9)) inner(s * r * 0.69, z);
    for (const x of range(-r * 0.345, r * 0.345, 3)) inner(x, -5);
    for (const x of [-3, 3]) for (const z of [-12, -18]) g.column(x, z, 11.6, 0.6, 'classical');
    if (!alt) {
        for (const s of two) {
            g.box(s * (W - 1), H, 0, 2.2, cornice - H, D * 2, 'marble', false);
            g.face(
                [
                    [0, cornice + 3.428 * h, -D],
                    [0, cornice + 3.428 * h, D],
                    [s * W, cornice, D],
                    [s * W, cornice, -D],
                ],
                'wood',
                true,
                'roof',
            );
            g.box(0, H, s * (D - 1), 2 * W, cornice - H, 2.25, 'marble', false);
            g.face(
                [
                    [-W, cornice, s * D],
                    [W, cornice, s * D],
                    [0, cornice + 3.428 * h, s * D],
                ],
                'marble',
            );
            for (const x of range(-W + 0.5, W - 0.5, 22))
                g.box(x, H + 0.32, s * (D + 0.16), 0.47, 1.13, 0.19, 'granite', false);
        }
        g.plane(0, (front + rear) / 2, r * 2, front - rear, room, 'wood', 'roof');
        g.faces.at(-1).exposed = divided;
        // The timber ceiling screens the central attic from both chambers.
        for (const f of g.faces.filter((f) => f.role === 'roof' && Math.abs(f.n[1]) < 0.999))
            f.exposed = [[0, f.area * (1 - (r * (front - rear)) / (W * 2 * D))]];
    }
    // Project the tapered shaft, echinus and abacus onto the actual
    // perimeter. Two half-ends at each corner count as one column.
    const rad = 0.9525;
    const solid =
        46 *
        (rad * (1 + 0.79) * (H - 1.05 * rad) +
            0.75 * rad * rad * (0.79 + 1.27) +
            0.3 * 2.53 * rad * rad);
    g.perimeterOpening = 4 * (W + D - 2 * 1.18) * H - solid;
    g.cell(
        'Peristyle',
        (4 * W * D - 2 * r * (front - rear)) * cornice - 46 * pi * 0.9525 ** 2 * 0.81 * H,
        g.perimeterOpening + (alt ? 4 * W * D - 2 * r * (front - rear) : 0),
        (x, z) => Math.abs(x) > r || z < rear || z > front,
    );
    g.cell(
        'Cella',
        2 * r * 29.9 * room - 21 * pi * (0.47 ** 2 * 7 + 0.36 ** 2 * (room - 7)) * 0.81,
        alt ? 2 * r * 29.9 : 0,
        (_, z) => z >= -8,
    );
    g.cell(
        'Rear chamber',
        2 * r * 13.37 * room - 4 * pi * 0.6 ** 2 * 11.6 * 0.87,
        alt ? 2 * r * 13.37 : 0,
    );
    g.link(0, 1, gate);
    g.link(0, 2, westArea);
    g.station('East porch', 0, 31, 0.58, 0.38);
    g.station('Cella', 0, 16, 0, 0.19);
    g.station('Outer walk', W * 0.76, 14, 0, 0.18);
}
const builders = {
    pattadakal,
    hampi,
    york,
    karnak,
    rome,
    athens,
    kanheri,
    nara,
    cordoba,
    istanbul,
    paris,
    epidaurus,
};
export function build(user = {}, visual = true, caveLength = 25.6) {
    const g = new Fabric(user, visual),
        c = g.c,
        living = c.mode === 'living',
        v = c.growth;
    const p = {
        w: c.width,
        h: c.rise * (living ? 0.8 + 0.38 * v : 1),
        o: c.opening * (living ? 0.72 + 0.49 * v : 1),
        alt: c.mode === 'hypothesis',
    };
    g.params = p;
    if (c.id === 'kanheri') p.length = caveLength;
    builders[c.id](g, p);
    if (g.outside) g.transport = c.outdoor === 'transport';
    if (c.probe >= 0) {
        const interior = ['hampi', 'cordoba'].includes(c.id);
        const q = (interior ? c.mode === 'survey' : c.mode === 'reference')
            ? probes(c.id, c.outdoor, c.campaign)[c.probe]
            : null;
        if (q) {
            g.probe = q;
            if (c.id === 'epidaurus') {
                g.rayCount = 16384;
                if (g.threeCentres) q.L[1] = g.ground(q.L[0], q.L[2]) + (q.seat ? 0.8 : 1.2);
                if (c.pattern === 'monitor')
                    c.orientation = q.seat
                        ? (Math.atan2(q.L[0] - q.S[0], q.S[2] - q.L[2]) * 180) / Math.PI
                        : q.degrees;
            }
            g.source = () => q.S.slice();
        } else c.probe = -1;
    }
    if (living) assemble(g);
    return g.finish();
}
