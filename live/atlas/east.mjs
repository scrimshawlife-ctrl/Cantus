import { theatreLayout, wingRadius, rowCoordinate } from './epidaurus.mjs';
import { polar, at } from './fabric.mjs';
import { TAU, seq, clamp } from './catalog.mjs';
const pi = Math.PI,
    two = [-1, 1],
    range = (a, b, n) => seq(n).map((i) => a + ((b - a) * i) / (n - 1)),
    xz = (a) => [a[0], a[2]];
function kanheri(g, { w, h, o, alt, length = 25.6 }) {
    const front = length - 12.8;
    const R = 6.075 * w,
        z = -12.8 + R,
        nave = R - 1.64,
        top = 6.4,
        rise = 4.16 * h,
        door = 3.6 * o;
    g.kind = 'rock';
    g.skin = 'rock';
    g.trim = 'granite';
    g.rect(2 * R, length + 4.4, (length - 25.6) / 2 + 2.2);
    g.floor(0, (front + z) / 2, 2 * R, front - z, 'rock');
    g.floor(0, front + 2.2, 2 * R, 4.4, 'rock');
    const start = g.faces.length;
    // ASI describes three entrances. Widths and soffits are approximate.
    const apertures = [g.gate(front, 2 * nave, top, door, 4.85)];
    for (const sign of two)
        apertures.push(g.gate(front, R - nave, top, 1.12 * o, 2.65, (sign * (R + nave)) / 2));
    const entry = apertures.reduce((a, b) => a + b, 0);
    g.cave = { apertures, height: g.c.stupa === 'tall' ? 6.7 : 4.9 };
    g.expose(start, 0, 1);
    const material = alt ? 'wood' : 'rock';
    g.barrel(0, z, front, top, nave, rise, material, 22);
    for (const s of two) {
        g.wall([s * R, z], [s * R, front], 0, top);
        g.plane((s * (R + nave)) / 2, (front + z) / 2, R - nave, front - z, top, 'rock', 'roof');
        // ASI inventory, p. 167. Four of the 34 belong to the front row.
        for (const a of range(z, front - 1.35, 11)) g.column(s * nave, a, top, 0.36, 'plain');
        g.column(s * (door / 2 + 0.5), front - 1.35, top, 0.36, 'plain');
    }
    g.dome(0, z, top, nave, rise, 0, material, 22, 8, pi / 2, pi, 'plain');
    for (let i = 0; i < 22; i++) {
        const a = (0.5 + i / 22) * pi,
            b = a + pi / 22,
            A = polar(R, a, 0, 0, z),
            B = polar(R, b, 0, 0, z);
        g.wall(xz(A), xz(B), 0, top);
        g.face([[0, 0, z], A, B], 'rock', true, 'floor');
        g.face(
            [
                polar(nave, a, top, 0, z),
                polar(R, a, top, 0, z),
                polar(R, b, top, 0, z),
                polar(nave, b, top, 0, z),
            ],
            'rock',
            true,
            'roof',
        );
        if (i % 2 === 0 && i > 0) {
            const [x, , v] = polar(nave, a, 0, 0, z);
            g.column(x, v, top, 0.36, 'plain');
        }
        const pt = (t) => [nave * Math.cos((t * pi) / 22), top + rise * Math.sin((t * pi) / 22), front];
        // Leave a segmented clerestory over the entrance. Its area is an assumption.
        const panel = g.faces.length;
        const inner = (t) => at([0, top, front], pt(t), 0.48);
        g.face([pt(i), pt(i + 1), inner(i + 1), inner(i)], 'rock');
        if (i % 7 === 3) g.face([[0, top, front], inner(i), inner(i + 1)], 'rock');
        g.expose(panel, 0, 1);
    }
    if (alt)
        for (const u of range(z, front, 14))
            g.arch(
                [-0.994 * nave, u],
                [0.994 * nave, u],
                top - 0.06,
                rise - 0.17,
                0.17,
                'cedar',
                'round',
                false,
            );
    const r = 2.45,
        cap = r,
        drum = g.cave.height - cap;
    g.ring(0, z, 0, r, r, drum, 'rock', 32, true);
    g.dome(0, z, drum, r, cap, 0, 'rock', 32, 8, 0, TAU, 'plain');
    // The upper enclosure is reported lost. The surviving mound is
    // approximated by a circular drum and a hemisphere.
    const half = 0.5 * pi * r * r * (drum + (2 * cap) / 3);
    const column = ((((8 * Math.sin(pi / 4)) / 2) * 0.36 ** 2 * (1 + 0.86 + 0.86 ** 2)) / 3) * top;
    const window = 19 * 0.5 * nave * rise * 0.48 ** 2 * Math.sin(pi / 22);
    g.limit = (x, q, t) => q >= z || Math.hypot(x, q - z) < R - t;
    g.cell('Verandah', 2 * R * 4.4 * 7, 210, (_, q) => q > front);
    g.cell(
        'Chaitya',
        (front - z) * (2 * R * top + (pi * nave * rise) / 2) - 23 * column - half,
        0,
        (_, q) => q >= z,
    );
    g.cell('Apse', pi * ((R * R * top) / 2 + (nave ** 2 * rise) / 3) - 11 * column - half);
    g.link(0, 1, entry + window);
    g.link(1, 2, 2 * R * top + (pi * nave * rise) / 2 - 2 * r * drum - (pi * r * cap) / 2 - 1.44 * top);
    g.station('Entrance', 0, 10);
    g.station('Nave', 0, 1, 0, 0.22);
    g.station('Stupa', 0.1, z + 3.3, pi, 0.33);
}
function nara(g, { w, h, o, alt }) {
    const X = 22 * w,
        Y = 5.7 * h,
        P = X * 0.49;
    // Historical Metrology, table 1, column centres, metres.
    const narrow = 2.164,
        wide = 3.232;
    const W = 3 * wide + 2 * narrow,
        D = 2 * wide + 2 * narrow,
        floor = W * D;
    const hallX = [-W / 2, -1.5 * wide, -0.5 * wide, 0.5 * wide, 1.5 * wide, W / 2];
    const hallZ = [-D / 2, -wide, 0, wide, D / 2];
    g.kondo = { W, D, hallX, hallZ };
    g.rect(2 * X, 40);
    g.kind = 'timber';
    g.skin = 'wood';
    g.trim = 'cedar';
    g.floor(0, 0, 2 * X, 40, 'soil');
    g.faces.at(-1).exposed = [
        [1, 2 * X * 40 - (2 * X - 6.8) * 33],
        [2, (2 * X - 6.8) * 33 - floor - 6.421 ** 2],
    ];
    g.plane(P, -1, W, D, 0.01, 'wood', 'floor');
    function eaves(x, z, wide, deep, y, rise) {
        const f = (a, b, t) => [
            x + a * wide * (1 - 0.74 * t),
            y + rise * (0.1 * t + 0.9 * t * t) + 0.83 * (1 - t) * Math.abs(a * b) ** 3,
            z + b * deep * (1 - 0.75 * t),
        ];
        for (let side = 0; side < 4; side++) {
            const pos = (u, v) =>
                side === 0
                    ? f(1, u, v)
                    : side === 1
                      ? f(-1, u, v)
                      : side === 2
                        ? f(u, 1, v)
                        : f(u, -1, v);
            for (let i = 0; i < 14; i++) {
                const u = i / 7 - 1,
                    U = u + 1 / 7;
                for (let j = 0; j < 4; j++)
                    g.face(
                        [pos(u, j / 4), pos(U, j / 4), pos(U, (j + 1) / 4), pos(u, (j + 1) / 4)],
                        'clay',
                        true,
                        'roof',
                    );
                g.beam(pos(u, 0), pos(U, 0), 0.125, 'gilt');
                g.beam(pos(u, 0), pos(u, 0.29), 0.073, 'cedar');
            }
        }
        g.plane(x, z, 0.52 * wide, 0.5 * deep, y + rise, 'clay', 'roof');
    }
    for (const s of two) {
        for (const x of range(-X + 1.5, X - 1.5, 12)) g.column(x, s * 18.18, 3.88, 0.21, 'timber');
        for (const z of range(-14.7, 14.7, 10)) g.column(s * (X - 1.5), z, 3.88, 0.22, 'timber');
        g.plane(0, s * 18.18, 2 * X, 3.65, 3.87, 'wood', 'roof');
        g.plane(s * (X - 1.5), 0, 3.12, 32.7, 3.87, 'wood', 'roof');
        g.wall([s * X, -20], [s * X, 20], 0, 4, 'plaster');
        g.wall([-X, s * 20], [X, s * 20], 0, 4, 'plaster');
    }
    // Rectangular cores from measured centre and outer bays. The top has two bays.
    const tower = 32.55,
        spire = tower / 3.4,
        tiers = [0, 5.28, 9.42, 13.42, 17.38, tower - spire];
    const bays = [
        [1.877, 2.667, 1.877],
        [1.625, 2.419, 1.625],
        [1.345, 2.148, 1.345],
        [1.069, 1.879, 1.069],
        [1.617, 1.617],
    ];
    const core = bays.map((parts) => parts.reduce((a, b) => a + b, 0)),
        roofs = [14.55, 14.27, 12.76, 11.22, 9.69];
    g.pagoda = { tower, spire, tiers, core, roofs, bays };
    for (let i = 0; i < 5; i++) {
        const a = core[i] / 2,
            half = roofs[i] / 2,
            y = tiers[i],
            height = tiers[i + 1] - y;
        g.box(-P, y, -1, core[i] - 0.32, height, core[i] - 0.32, 'wood', true);
        let step = -a;
        for (const delta of [0, ...bays[i]]) {
            step += delta;
            for (const s of two) {
                g.column(-P + step, -1 + s * a, height - 0.95, 0.23, 'timber', 'wood', y);
                if (Math.abs(step) < a - 0.01)
                    g.column(-P + s * a, -1 + step, height - 0.95, 0.23, 'timber', 'wood', y);
            }
        }
        eaves(-P, -1, half, half, y + height - 1.45, 1.45);
    }
    for (const s of two)
        for (const x of range(-5.425, 5.425, 6)) {
            g.column(-P + x, -1 + s * 5.425, 2.65, 0.165, 'timber');
            if (Math.abs(x) < 5.4) g.column(-P + s * 5.425, -1 + x, 2.65, 0.165, 'timber');
        }
    eaves(-P, -1, 6.6, 6.6, 2.63, 0.98);
    g.ring(-P, -1, tower - spire, 0.38, 0.08, spire, 'gilt', 14, true);
    for (let i = 0; i < 9; i++)
        g.ring(
            -P,
            -1,
            tower - spire + 1.9 + i * 0.55,
            0.94 - i * 0.061,
            0.91 - i * 0.061,
            0.17,
            'gilt',
        );
    const front = -1 + D / 2,
        rear = -1 - D / 2;
    const hall = g.faces.length;
    for (const s of two) g.wall([P + (s * W) / 2, rear], [P + (s * W) / 2, front], 0, Y, 'wood');
    g.wall([P - W / 2, rear], [P + W / 2, rear], 0, Y);
    const door = Math.min(wide - 0.5, 2.68 * o);
    const A = g.gate(front, W, Y, door, 3.9, P, 'wood');
    if (alt) g.wall([P - door / 2, front], [P + door / 2, front], 0, 3.9, 'wood');
    g.expose(hall, 0, 2);
    for (const s of two) {
        for (const x of hallX) g.column(P + x, -1 + (s * D) / 2, Y, 0.24, 'timber');
        for (const z of hallZ.slice(1, -1)) g.column(P + (s * W) / 2, z - 1, Y, 0.24, 'timber');
        g.wall([P + s * (W / 2 - 1), rear + 1], [P + s * (W / 2 - 1), front - 1], Y, 3.66, 'wood');
    }
    g.plane(P, -1, W, D, Y, 'cedar', 'roof');
    g.box(P, Y, -1, W - 2, 4, D - 2, 'plaster', false);
    eaves(P, -1, W / 2 + 1.9, D / 2 + 1.9, Y, 2.3);
    eaves(P, -1, W / 2 + 0.55, D / 2 + 0.55, Y + 3.88, 3.1);
    // Upper cladding above the timber ceiling belongs outside the hall.
    for (const f of g.faces)
        if (f.center[0] > P - 8 && f.center[1] > Y + 1e-5) f.exposed = [[2, f.area]];
    g.cell(
        'Main hall',
        (floor - 9 * pi * 0.24 ** 2) * Y,
        0,
        (x, z) => Math.abs(x - P) < W / 2 && Math.abs(z + 1) < D / 2,
    );
    g.cell(
        'Covered walk',
        (X * 4 + 65) * 3.5 * 3.88,
        0,
        (x, z) => Math.abs(x) > X - 3.4 || Math.abs(z) > 16.5,
    );
    g.cell('Court', (X * 2 - 7) * 33 * 7 - floor * Y - core[0] ** 2 * 7, 2 * X * 33 + 270);
    g.link(0, 2, alt ? 0 : A);
    g.link(1, 2, (4 * X + 64) * 3.5);
    g.station('South gate', 0, 15.9, 0, 0.4);
    g.station('Forecourt', P, 10, 0, 0.31);
    g.station('Main hall', P, 2, 0, 0.08);
}
function cordoba(g, { w, h, o, alt }) {
    const survey = g.c.surveyBase,
        wide = survey || alt;
    const n = wide ? 19 : 11,
        m = survey ? 34 : alt ? 25 : 12;
    const step = ((wide ? 128 : 74) * w) / n,
        pitch = survey ? 3.15 * o : (alt ? 79 : 37) / m;
    const W = (n * step) / 2,
        D = (pitch * m) / 2,
        H = 6.3 + 3.3 * h,
        mihrab = wide ? -4 * step : 0;
    g.rect(2 * W, 2 * D + 14 + (wide ? 4.8 : 0), 7 - (wide ? 2.4 : 0));
    g.skin = 'andstone';
    g.trim = 'marble';
    if (!survey) for (const s of two) g.floor(0, (s * D) / 2, 2 * W, D, g.skin);
    g.floor(0, D + 7, 2 * W, 14, g.skin);
    for (const s of two) g.wall([s * W, -D], [s * W, D], 0, H);
    // The later mihrab is an octagonal room behind the qibla, with a shell vault.
    // Its polygon is scaled from the plan. Individual flutes are visual ribs.
    const apothem = 2.32,
        halfDoor = apothem * Math.tan(pi / 8),
        mz = -D - apothem,
        head = 3.5;
    const nicheVolume = wide ? 8 * apothem * halfDoor * (4.1 + (2 * 1.62) / 3) : 0;
    if (wide) {
        const radius = apothem / Math.cos(pi / 8);
        const vertex = (i) => polar(radius, ((i - 0.5) * pi) / 4, 0, mihrab, mz);
        for (let i = 0; i < 8; i++) {
            const a = vertex(i),
                b = vertex(i + 1);
            g.face(
                [[mihrab, 0, mz], a, b],
                g.c.finish === 'original' ? 'marble' : g.c.finish,
                true,
                'floor',
            );
            if (i) g.wall(xz(a), xz(b), 0, 4.1, 'marble');
        }
        g.dome(mihrab, mz, 4.1, radius, 1.62, 0, 'andvault', 8, 7, -pi / 8, TAU, 'plain');
        for (let i = 0; i < 16; i++) {
            const pt = (j) =>
                polar(
                    apothem * Math.cos((pi * j) / 16),
                    (i * pi) / 8,
                    4.08 + 1.57 * Math.sin((pi * j) / 16),
                    mihrab,
                    mz,
                );
            for (let j = 0; j < 8; j++) g.beam(pt(j), pt(j + 1), 0.046, 'gilt');
        }
        g.wall([-W, -D], [mihrab - halfDoor, -D], 0, H);
        g.wall([mihrab + halfDoor, -D], [W, -D], 0, H);
        g.wall([mihrab - halfDoor, -D], [mihrab + halfDoor, -D], head, H - head);
        for (const s of two) {
            for (const offset of [0.2, 0.48])
                g.ring(
                    mihrab + s * (halfDoor + offset),
                    -D + 0.16,
                    0,
                    0.134,
                    0.132,
                    2.03,
                    'granite',
                    12,
                    true,
                );
            g.box(mihrab + s * 1.8, 0, -D + 0.1, 0.16, 4.52, 0.21, 'gilt', false);
        }
        for (let j = 0; j < 7; j++) {
            const x = mihrab + (j - 3) * 0.49;
            g.arch(
                [x - 0.22, -D + 0.14],
                [x + 0.22, -D + 0.14],
                4.24,
                0.27,
                0.07,
                'gilt',
                'point',
                false,
            );
        }
        g.box(mihrab, 4.62, -D + 0.08, 3.92, 0.19, 0.15, 'gilt', false);
        g.arch(
            [mihrab - 1.03, -D + 0.22],
            [mihrab + 1.03, -D + 0.22],
            2.41,
            1.09,
            0.5,
            'gilt',
            'stripe',
        );
    } else g.wall([-W, -D], [W, -D], 0, H);
    let A = 0;
    for (let j = 0; j < n; j++) {
        const x = -W + step * (j + 0.5);
        if (survey) g.wall([x - step / 2, D], [x + step / 2, D], 0, H, j % 3 ? 'andstone' : 'arteson');
        else A += g.gate(D, step, H, step * 0.66 * o, 5.9, x);
    }
    // Rectangle of the inserted crucero regularised from the later survey plan.
    const cx = -0.5 * step,
        halfX = 3 * step,
        cz = pitch,
        halfZ = 3 * pitch,
        foot = 4 * halfX * halfZ;
    const cross = (x, z) =>
        survey && Math.abs(x - cx) < halfX - 0.01 && Math.abs(z - cz) < halfZ - 0.01;
    const roof = (x, z, width, length) => {
        g.plane(x, z, width, length, H, 'arteson', 'roof');
        if (survey) g.floor(x, z, width, length, g.skin);
    };
    if (survey) {
        for (const s of two) {
            const len = D - halfZ - s * cz;
            roof(0, s * (D - len / 2), 2 * W, len);
            const width = W - halfX - s * cx;
            roof(s * (W - width / 2), cz, width, 2 * halfZ);
        }
        g.floor(cx, cz, 2 * halfX, 2 * halfZ, 'marble');
        const y = 24,
            cap = 8;
        g.barrel(cx, cz - halfZ, cz + halfZ, y, halfX, cap, 'andvault', 22);
        for (const s of two) {
            const x = cx + s * halfX,
                z = cz + s * halfZ;
            g.wall([x, cz - halfZ], [x, cz + halfZ], H, y - H, 'andvault');
            g.wall([cx - halfX, z], [cx + halfX, z], H, y - H, 'andvault');
            const end = (i) => [
                cx + halfX * Math.cos((i * pi) / 22),
                y + cap * Math.sin((i * pi) / 22),
                z,
            ];
            for (let k = 0; k < 22; k++) g.face([[cx, y, z], end(k), end(k + 1)], 'andvault');
            for (const t of two) g.box(x, 0, cz + t * halfZ, 1.8, y, 1.8, 'andstone', true, 'column');
        }
    } else roof(0, 0, 2 * W, 2 * D);
    for (let i = 1; i < n; i++) {
        const x = -W + i * step;
        for (let j = 0; j <= m; j++) {
            const z = -D + j * pitch;
            if (cross(x, z)) continue;
            if (j > 0 && j < m) {
                g.column(x, z, 3.87, 0.22, 'classical', (i + j) % 3 ? 'marble' : 'granite');
                g.box(x, 3.87, z, 0.75, 2.43, 0.66, g.skin, true, 'column');
            }
            if (j === m || cross(x, z + pitch / 2)) continue;
            for (const [diam, y, t, style] of [
                [2.4, 4.26, 0.56, 'stripe'],
                [2.6, 6.3, 0.47, 'upper'],
            ]) {
                const dz = (pitch - diam) / 2;
                g.arch([x, z + dz], [x, z + pitch - dz], y, diam / 2, t, g.skin, style);
            }
            g.box(x, 8.07, z + pitch / 2, 0.66, H - 8.07, pitch, g.skin, false);
        }
    }
    if (!survey)
        for (let j = 0; j < n; j++)
            for (let k = 0; k < 8; k++)
                g.box(-W + (j + (k + 0.5) / 8) * step, H - 0.11, 0, 0.12, 0.14, D * 2, 'wood', false);
    if (!wide) {
        g.arch([-1.32, -D + 0.22], [1.32, -D + 0.22], 2.82, 1.4, 0.48, 'marble', 'stripe', false);
        for (const s of two) g.ring(s * 1.39, -D + 0.21, 0, 0.24, 0.23, 2.52, 'marble', 12, true);
    }
    const solid = g.members.length * (pi * 0.22 ** 2 * 0.86 * 3.87 + 0.75 * 2.43 * 0.66);
    g.cell('Court', W * 28 * 9, W * 28 + 410, (_, z) => z > D);
    if (survey) {
        g.cell('Cathedral crossing', foot * (24 + (pi * 8) / 4), 0, cross);
        g.cell('Mosque aisles', (4 * W * D - foot) * H - solid);
        g.link(1, 2, 4 * (halfX + halfZ) * 7 * 0.73);
        g.station('Mihrab', mihrab, -D + 3, pi, 0.23);
        g.station('Arcades', mihrab, -D + 6 * pitch, 0, 0.21);
        g.station('Crossing', 0, cz, pi, 0.4);
        g.limit = (_, z, r) => z < D - r;
    } else {
        g.cell('Front aisles', 2 * W * D * H - solid / 2, 0, (_, z) => z > 0);
        g.cell('Prayer hall', 2 * W * D * H - solid / 2);
        g.link(0, 1, A);
        g.link(1, 2, 2 * W * H * 0.82);
        g.station('Arcades', 0, D - 2, 0, 0.23);
        g.station('Prayer hall', mihrab, -D * 0.72, pi, 0.18);
        g.station('Court', 0, D + 9);
    }
    if (wide) {
        g.cells[2].contains = (_, z) => z >= -D;
        g.cell('Mihrab chamber', nicheVolume);
        g.link(2, 3, 2 * halfDoor * head);
        g.limit = (x, z, r) =>
            (!survey || z < D - r) &&
            (z >= -D ||
                (Math.abs(x - mihrab) < apothem - r &&
                    Math.abs(x - mihrab) + Math.abs(z - mz) < Math.SQRT2 * (apothem - r)));
    }
}
function istanbul(g, { w, h, o, alt }) {
    const R = 15.6 * w,
        Z = 16.4 * w,
        H = 40,
        rise = 15 * h,
        L = R + 15.9 * o,
        D = 2 * Z + 5;
    g.skin = 'stone';
    g.trim = 'gilt';
    const depth = 16.4,
        vestibule = 9.3;
    // Cross walls and buttress pairs occupy part of the gross side bays in the measured plan.
    const bay = L - R,
        innerWing = 0.34 * bay,
        outerWing = 0.29 * bay,
        thick = 6.4;
    const masonry = 4 * (innerWing + outerWing) * thick;
    for (const s of two)
        for (const t of two) {
            for (const [x, width] of [
                [R + 2.65 + innerWing / 2, innerWing],
                [L - outerWing / 2, outerWing],
            ]) {
                g.box(s * x, 0, t * Z, width, 14, thick, 'marble', true, 'wall');
                g.box(s * x, 14, t * Z, width, 11, thick, 'mosaic', true, 'wall');
            }
        }
    g.rect(2 * L + 7, 2 * D + depth, depth / 2);
    g.limit = (x, z, t) => Math.abs(x) < L - t;
    for (const s of two) g.box(s * (L + 1.75), 0, depth / 2, 3.5, 25, 2 * D + depth, 'stone', false);
    // Inner and outer narthex run across the west end. Openings connect the central bay.
    const westA = g.gate(D, 2 * R, 14, 5.6, 7.4, 0, 'marble');
    const westB = g.gate(D + vestibule, 2 * L, 14, 4.8, 6, 0, 'marble');
    g.wall([-L, D + depth], [L, D + depth], 0, 14, 'marble');
    for (const [a, b] of [
        [D, D + vestibule],
        [D + vestibule, D + depth],
    ]) {
        g.floor(0, (a + b) / 2, 2 * L, b - a, alt ? 'carpet' : 'paving');
        for (const s of two) g.wall([s * L, a], [s * L, b], 0, 14, 'marble');
    }
    g.plane(0, D + vestibule / 2, 2 * L, vestibule, 14, 'marble', 'gallery');
    g.plane(0, D + (vestibule + depth) / 2, 2 * L, depth - vestibule, 14, 'mosaic', 'roof');
    g.plane(0, D + vestibule / 2, 2 * L, vestibule, 25, 'mosaic', 'roof');
    g.wall([-L, D + vestibule], [L, D + vestibule], 14, 11, 'mosaic');
    for (const s of two) g.wall([s * L, D], [s * L, D + vestibule], 14, 11, 'mosaic');
    for (const s of two) {
        g.floor(0, (s * (D + Z)) / 2, 2 * R, D - Z, alt ? 'carpet' : 'paving');
        g.floor((s * (R + L)) / 2, 0, L - R, 2 * D, alt ? 'carpet' : 'paving');
    }
    g.floor(0, 0, 2 * R, 2 * Z, alt ? 'carpet' : 'paving');
    g.dome(0, 0, H, R, rise, 0, 'mosaic', 80, 10, 0, TAU, 'rib', Z / R);
    const rim = (a, y = 0) => [R * Math.sin(a), y, Z * Math.cos(a)];
    for (let i = 0; i < 40; i++) {
        const a = (TAU * i) / 40,
            b = a + TAU / 40;
        g.wall(xz(rim(a)), xz(rim(b)), H - 3.1, 3.1, 'glass');
        g.beam(rim(a, H - 3.1), rim(a, H), 0.27);
    }
    for (const s of two) {
        g.dome(0, s * Z, 29, R, 8, 0, 'mosaic', 24, 7, s < 0 ? pi / 2 : -pi / 2, pi, 'rib', Z / R);
        for (let i = 0; i < 24; i++) {
            const arc = (j) => {
                const angle = (s < 0 ? pi / 2 : -pi / 2) + (pi * j) / 24;
                return [R * Math.sin(angle), 29, s * Z + Z * Math.cos(angle)];
            };
            const a = arc(i),
                b = arc(i + 1);
            g.face([a, b, [b[0], 29, 2 * s * Z], [a[0], 29, 2 * s * Z]], 'mosaic', true, 'roof');
        }
        for (let j = 0; j < 12; j++) {
            const t = (j + 0.5) / 12;
            const x = (2 * t - 1) * R;
            g.beam([x, 0, s * (D - 0.12)], [x, 24, s * (D - 0.12)], 0.23, 'granite');
            g.arch(
                [x - 0.072 * R, s * (D - 0.23)],
                [x + 0.072 * R, s * (D - 0.23)],
                12,
                4,
                0.36,
                'gilt',
                'round',
                false,
            );
        }
        for (const [base, height] of [
            [0, 14],
            [14, 11],
        ]) {
            g.wall([L * s, -D], [L * s, D], base, height, base ? 'mosaic' : 'marble');
            if (!base || s < 0)
                for (const t of two)
                    g.wall([t * R, s * D], [t * L, s * D], base, height, base ? 'mosaic' : 'marble');
        }
        if (s < 0) g.wall([-R, s * D], [R, s * D], 0, 14, 'marble');
        g.wall([-R, s * D], [R, s * D], 14, 15, 'mosaic');
        g.wall([s * R, -D], [s * R, -Z], 25, 4, 'mosaic');
        g.wall([s * R, Z], [s * R, D], 25, 4, 'mosaic');
        g.plane((s * (R + L)) / 2, 0, L - R, 2 * D, 14, 'marble', 'gallery');
        g.plane((s * (R + L)) / 2, 0, L - R, 2 * D, 25, 'mosaic', 'roof');
        g.plane(0, s * (D - 2.5), 2 * R, 5, 29, 'stone', 'roof');
        for (const t of two) {
            g.box(s * R, 0, t * Z, 5.3, 29, 5.3, 'granite', true, 'column');
            g.members.push({ x: s * R, z: t * Z, h: 29, r: 2.65, m: 'granite', style: 'pier' });
            for (let j = 0; j < 12; j++) {
                const a = (j * pi) / 24,
                    b = ((j + 1) * pi) / 24;
                const pt = (u) => [s * R * Math.sin(u), H - 3.1, t * Z * Math.cos(u)];
                g.face([[s * R, 25, t * Z], pt(a), pt(b)], 'mosaic', true, 'roof');
            }
        }
        for (const line of [
            [
                [s * R, -Z],
                [s * R, Z],
            ],
            [
                [-R, s * Z],
                [R, s * Z],
            ],
        ])
            g.arch(...line, 24, 12.9, 1.62, 'trim');
        for (const [tier, y] of [0, 14].entries()) {
            const n = tier ? 7 : 5;
            for (let j = -n; j <= n; j++) {
                const z = (j * Z) / n;
                if (Math.abs(z) < Z - 2.7) g.column(s * R, z, 9, 0.67, 'classical', 'granite', y);
                if (j < n) g.arch([s * R, z], [s * R, z + Z / n], y + 9, 3.4, 0.63, 'stone');
            }
        }
        g.wall([s * R, -Z], [s * R, Z], 25, 11.9, 'glass');
    }
    // Upper galleries require vertical zone classification.
    const pier = 5.3 ** 2 * 29;
    g.cell(
        'Central dome',
        4 * R * Z * H + (2 * pi * R * Z * rise) / 3 - pier,
        0,
        (x, z) => Math.abs(x) <= R && Math.abs(z) <= Z,
    );
    g.cell(
        'Half-domes',
        4 * R * (D - Z) * 29 + (2 * pi * R * Z * 8) / 3 - pier,
        0,
        (x, z) => Math.abs(x) <= R && z <= D,
    );
    g.cell(
        'Aisles',
        (4 * D * (L - R) - masonry) * 14 - 2 * 5.3 ** 2 * 14,
        0,
        (x, z, y) => y < 14 && z <= D,
    );
    g.cell(
        'Galleries',
        (4 * D * (L - R) + 2 * L * vestibule - masonry) * 11 - 2 * 5.3 ** 2 * 11,
        0,
        (x, z, y) => y >= 14 && z <= D + vestibule,
    );
    g.cell('Inner narthex', 2 * L * vestibule * 14, 0, (x, z) => z <= D + vestibule);
    g.cell('Outer narthex', 2 * L * (depth - vestibule) * 14);
    g.link(1, 4, westA);
    g.link(4, 5, westB);
    for (const [a, len] of [
        [0, 4 * Z],
        [1, 4 * (D - Z)],
    ]) {
        g.link(a, 2, len * 10 * 0.72);
        g.link(a, 3, len * 9 * 0.72);
    }
    g.link(0, 1, 4 * R * 24);
    g.station('Inner narthex', 0, D + 3.6, 0, 0.43);
    g.station('Under dome', 0, 0, 0.18, 0.84);
    g.station('Aisle', (R + L) / 2, 0.34, pi / 2, 0.29);
}
function paris(g, { w, h, o, alt }) {
    const A = 6.5 * w,
        Q = 6 * w,
        T = 24,
        C = 7 * o,
        H = 22 + 11 * h,
        F = 60 + C,
        R = -38 - C;
    const paving = alt ? 'wood' : 'marble',
        W = Q + 11.8;
    g.rect(2 * T, F - R + 15, (F + R - 15) / 2);
    g.skin = 'stone';
    // Separate floor polygons at all changes of coupled volume and clear span.
    for (const [lo, hi, n, a] of [
        [R, -C, 6, Q],
        [C, F, 10, A],
    ]) {
        const b = a + 5.9,
            outer = b + 5.9,
            z = (hi + lo) / 2,
            d = hi - lo,
            zs = range(lo, hi, n + 1);
        g.floor(0, z, 2 * a, d, paving);
        g.barrel(0, lo, hi, 22, a, H - 22, 'stone', 24, true);
        for (const s of two) {
            g.floor((s * (T + a)) / 2, z, T - a, d, paving);
            g.wall([s * T, lo], [s * T, hi], 0, 10.1);
            g.wall([s * a, lo], [s * a, hi], 10.5, 6.7);
            g.wall([s * a, lo], [s * a, hi], 17.2, 4.8, 'glass');
            g.wall([s * b, lo], [s * b, hi], 10.1, 0.4);
            g.plane((s * (a + b)) / 2, z, 5.9, d, 10.5, 'stone', 'roof');
            g.plane((s * (b + T)) / 2, z, T - b, d, 10.1, 'stone', 'roof');
            g.wall([s * a, Math.sign(z) * C], [s * T, Math.sign(z) * C], 10.1, H - 10.1);
            for (const [i, u] of zs.entries()) {
                g.column(s * a, u, 22, 0.78, 'gothic');
                g.column(s * b, u, 7, 0.56, 'gothic');
                if (i > 0 && i < n)
                    g.wall([s * outer, u], [s * T, u], 0, 10.1, 'stone', true, 'partition');
                if (s > 0) g.arch([-a, u], [a, u], 21.95, H - 22.35, 0.4, 'trim', 'point');
                if (i === n) continue;
                const next = zs[i + 1];
                for (const [x, y] of [
                    [a, 6.8],
                    [b, 6.53],
                    [a, 17.6],
                ])
                    g.arch([s * x, u], [s * x, next], y, y > 12 ? 6 : 3.35, 0.43, 'trim', 'point');
                g.arch([s * a, u], [s * b, u], 6.6, 3.45, 0.32, 'trim', 'point', false);
                for (const v of [u, next]) g.beam([s * a, 22, v], [0, H - 0.24, (u + next) / 2], 0.19);
            }
        }
    }
    const doorway = g.gate(F, 2 * T, 10.1, 5.8, 8.5);
    g.wall([-A, F], [A, F], 10.1, 11.9);
    const vault = (x, a) =>
        22 + (H - 22) * Math.sqrt(Math.max(0, (1 - Math.abs(x / a)) * (1 + Math.abs(x / a) / 3)));
    for (const [z, a, top] of [
        [F, A, 0],
        [C, A, H],
        [-C, Q, H],
    ]) {
        for (let i = 0; i < 24; i++) {
            const l = -a * Math.cos((i * pi) / 24),
                r = -a * Math.cos(((i + 1) * pi) / 24);
            const y = top || 22;
            g.face(
                [
                    [l, y, z],
                    [r, y, z],
                    [r, vault(r, a), z],
                    [l, vault(l, a), z],
                ],
                top ? 'stone' : 'glass',
            );
        }
    }
    g.floor(0, 0, 2 * T, 2 * C, paving);
    g.plane(0, 0, 2 * T, 2 * C, H, 'stone', 'roof');
    for (const s of two) {
        g.wall([s * T, -C], [s * T, C], 0, 22);
        g.wall([s * T, -C], [s * T, C], 22, H - 22, 'glass');
        g.arch([s * A, -C], [s * A, C], 21.95, H - 22.35, 0.4, 'trim', 'point');
        g.wall([s * W, R], [s * T, R], 0, 10.1);
    }
    const point = (radius, j, y) => [
        radius * Math.cos((j * pi) / 24),
        y,
        R - ((15 * radius) / W) * Math.sin((j * pi) / 24),
    ];
    g.dome(0, R, 22, Q, H - 22, 0, 'stone', 24, 7, pi / 2, pi, 'rib', 15 / W);
    for (let i = 0; i < 24; i++) {
        const pt = (a, y) => point(a, i, y),
            next = (a, y) => point(a, i + 1, y);
        g.face([[0, 0, R], pt(Q, 0), next(Q, 0)], paving, true, 'floor');
        g.face([pt(Q, 0), pt(W, 0), next(W, 0), next(Q, 0)], paving, true, 'floor');
        g.wall(xz(pt(W, 0)), xz(next(W, 0)), 0, 10.1);
        g.wall(xz(pt(Q, 0)), xz(next(Q, 0)), 10.1, 11.9, 'glass');
        g.face([pt(Q, 10.1), pt(W, 10.1), next(W, 10.1), next(Q, 10.1)], 'stone', true, 'roof');
        if (i % 3 === 1) {
            const [x, , z] = pt(Q, 0);
            g.column(x, z, 10.2, 0.65, 'gothic');
        }
    }
    g.limit = (x, z, r) => z >= R || Math.hypot(x / (W - r), (z - R) / (15 - r)) < 1;
    const mean = 22 + 0.7092 * (H - 22),
        apse = (pi * Q * Q * 15) / W / 2;
    g.cell('Nave', 2 * A * 60 * mean, doorway, (x, z) => z > C && Math.abs(x) < A);
    g.cell('Crossing', 4 * T * C * H, 0, (_, z) => Math.abs(z) <= C);
    g.cell(
        'Choir',
        2 * Q * 38 * mean + apse * (22 + (2 * (H - 22)) / 3),
        0,
        (x, z) => z < -C && Math.hypot(x, (Math.min(0, z - R) * W) / 15) < Q,
    );
    g.cell(
        'Aisles and chapels',
        2 * ((T - A) * 60 + (T - Q) * 38) * 10.1 +
            2 * 98 * 5.9 * 0.4 +
            ((pi * W * 15) / 2 - apse) * 10.1,
    );
    g.link(0, 1, 2 * A * mean);
    g.link(1, 2, 2 * Q * mean);
    g.link(0, 3, 60 * 15);
    g.link(1, 3, 2 * (2 * T - A - Q) * 8);
    g.link(2, 3, (38 + (pi * Q) / 2) * 15);
    g.station('Nave', 0, F - 5, 0, 0.31);
    g.station('Crossing', 0, 0, 0, 0.46);
    g.station('South aisle', A + 8.85, 21, 0.19, 0.12);
}
function epidaurus(g, { w, h, o, alt }) {
    g.rect(132, 100, -30);
    g.outside = true;
    g.edgeSpread = g.c.sampling === 'edges';
    g.threeCentres = ['directional', 'ensemble', 'finite'].includes(g.c.sampling) || g.edgeSpread;
    const atRow = g.threeCentres ? (rad, t, y = 0) => polar(wingRadius(rad, t - pi), t, y) : polar;
    const distance = g.threeCentres ? rowCoordinate : Math.hypot;
    g.trim = 'stone';
    g.skin = 'stone';
    const { orchestra, r, gap } = theatreLayout,
        step = theatreLayout.step * w,
        rise = theatreLayout.rise * h,
        upper = theatreLayout.upper * h;
    const height = (i) => Math.min(i, 34) * rise + Math.max(0, i - 34) * upper;
    const spread = (i) => ((i >= 34 ? 210 : 205) * pi) / 180;
    const R = (i) => r + i * step + (i >= 34 ? gap : 0),
        end = R(55);
    g.seating = { orchestra, r, step, rise, upper, gap, end };
    g.rect(2 * end + 2, end + 28, (26 - end) / 2);
    // Match the orchestra apron to the first riser, then close the rear arc.
    const front = spread(0);
    const pt = (q, k) => {
        if (!g.threeCentres) return polar(q, (TAU * k) / 72);
        const t =
            pi - front / 2 + (k <= 48 ? (front * k) / 48 : front + ((TAU - front) * (k - 48)) / 24);
        if (q !== r) return polar(q, t);
        const bearing = Math.min(Math.abs(t - pi), Math.abs(t - 3 * pi));
        return polar(wingRadius(q, Math.min(front / 2, bearing)), t);
    };
    for (let j = 0; j < 72; j++) {
        g.face([[0, 0, 0], pt(orchestra, j), pt(orchestra, j + 1)], 'earth', true, 'floor');
        g.face(
            [pt(orchestra, j), pt(r, j), pt(r, j + 1), pt(orchestra, j + 1)],
            'stone',
            true,
            'floor',
        );
    }
    for (let i = 0; i < 55; i++) {
        const n = 48,
            span = spread(i),
            start = pi - span / 2;
        for (let j = 0; j < n; j++) {
            const t = start + (span * j) / n,
                u = start + (span * (j + 1)) / n;
            const rad = R(i),
                y = height(i + 1),
                base = height(i);
            g.face(
                [atRow(rad, t, base), atRow(rad, u, base), atRow(rad, u, y), atRow(rad, t, y)],
                g.c.finish === 'original' ? 'tierFace' : g.c.finish,
                true,
                'riser',
            );
            g.faces.at(-1).strip = { width: y - base, axis: [0, 1, 0] };
            g.face(
                [atRow(rad, t, y), atRow(rad, u, y), atRow(R(i + 1), u, y), atRow(R(i + 1), t, y)],
                g.c.finish === 'original' ? 'tierTop' : g.c.finish,
                true,
                'floor',
            );
            g.faces.at(-1).strip = { width: R(i + 1) - rad, axis: polar(1, (t + u) / 2) };
            if (
                Math.floor((j * (i >= 34 ? 22 : 12)) / n) !==
                Math.floor(((j - 1) * (i >= 34 ? 22 : 12)) / n)
            )
                g.beam(atRow(rad, t, y + 0.015), atRow(R(i + 1), t, y + 0.015), 0.105, 'trim');
        }
    }
    g.box(0, 0, 14, 27 * o, alt ? 8 : 1.5, 2.2, 'stone');
    g.box(0, 0, 12, 25 * o, 0.55, 1.82, 'marble');
    const idx = (x, z) => {
        const q = distance(x, z);
        if (q < r || Math.abs(Math.atan2(x, -z)) > spread(q >= R(34) ? 34 : 0) / 2) return -1;
        return clamp(Math.floor((q - r - (q >= R(34) ? gap : 0)) / step), 0, q < R(34) ? 33 : 54);
    };
    g.limit = (x, z, p) => Math.hypot(x, z) < r || (idx(x, z) >= 0 && distance(x, z) < end - p);
    g.ground = (x, z) => height(idx(x, z) + 1);
    const span = spread(0);
    g.cell('Orchestra', pi * r * r * 12, pi * r * r + 420, (x, z) => idx(x, z) < 0);
    g.cell(
        'Lower tier',
        span * (R(34) ** 2 - r * r) * 6,
        (span * (R(34) ** 2 - r * r)) / 2 + 400,
        (x, z) => idx(x, z) < 34,
    );
    g.cell(
        'Upper tier',
        spread(34) * (end ** 2 - R(34) ** 2) * 6,
        (spread(34) * (end ** 2 - R(34) ** 2)) / 2 + span * end * 12,
    );
    g.link(0, 1, r * span * 10);
    g.link(1, 2, R(34) * span * 10);
    g.station('Lower seats', 0.9, -R(13) - step * 0.55, pi, -0.23);
    g.station('Orchestra', 0, 0, 0, 0.16);
    g.station('Upper tier', 1, -R(47) - step * 0.55, pi, -0.31);
}
export { kanheri, nara, cordoba, istanbul, paris, epidaurus };
