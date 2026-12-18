import { Fabric } from '../atlas/fabric.mjs';
import { build } from '../atlas/buildings.mjs';
import { places } from '../atlas/catalog.mjs';
import { limit } from './plate.mjs';
export const families = [{ id: 'hall', type: 'Cymatic hall' }, ...places];
export const designDefaults = { id: 'hall', strength: 0.85, target: 'quiet', span: 24, bays: 7 };
const mean = (a) => a.reduce((s, v) => s + v, 0) / a.length;
const seq = (n, fn) => Array.from({ length: n }, (_, i) => fn(i));
const mix = (a, b, t) => a + (b - a) * t;
// Additional metres at full register influence. The walking datum stays fixed.
export function stratumOffsets(strata, influence) {
    const offset = (name, max) => {
        const amount = strata?.[name] * influence;
        return Number.isFinite(amount) ? Math.round(max * limit(amount) * 1000) / 1000 : 0;
    };
    return {
        plinth: offset('plinth', 0.30),
        arcade: offset('arcade', 0.12),
        lantern: offset('lantern', 0.60),
    };
}
const clock = (r, t) => {
    const v = r.summary.motion;
    return limit(v[Math.floor(limit(t, 0, 0.999999) * v.length)] / 2);
};
const merit = (c, v) => (c.target === 'quiet' ? 1 - v : v);
function range(buffers) {
    const low = [Infinity, Infinity, Infinity],
        high = low.map(() => -Infinity);
    for (const a of Object.values(buffers))
        for (let j = 0; j < a.length; j++) {
            const k = j % 3;
            low[k] = Math.min(low[k], a[j]);
            high[k] = Math.max(high[k], a[j]);
        }
    return { low, high, size: high.map((x, i) => x - low[i]) };
}
// Positive spacings keep every grid line in sequence. Broader bays reserve
// more space opposite the chosen support condition. Preserve endpoints.
function redistribution(r, c, along) {
    const N = r.summary.N;
    const weights = seq(N, (i) => {
        const t = (i + 0.5) / N;
        const profile = mean(
            seq(32, (k) => {
                const u = (k + 0.5) / 32;
                return along ? r.at(u, t) : r.at(t, u);
            }),
        );
        const density = along ? 0.75 * profile + 0.25 * clock(r, t) : profile;
        return 0.5 + (1 - merit(c, density));
    });
    const avg = mean(weights);
    const nodes = [0];
    for (const w of weights) nodes.push(nodes.at(-1) + mix(1, w / avg, c.strength) / N);
    nodes[N] = 1;
    const at = (t) => {
        const x = limit(t) * N,
            i = Math.min(N - 1, Math.floor(x));
        return mix(nodes[i], nodes[i + 1], x - i);
    };
    return { at, nodes };
}
function transform(g, xyz) {
    const point = (p) => p.map((x, i) => xyz[i](x));
    const buffers = {};
    for (const [k, a] of Object.entries(g.buffers)) {
        const next = new Float32Array(a.length);
        for (let i = 0; i < a.length; i++) next[i] = xyz[i % 3](a[i]);
        buffers[k] = next;
    }
    const members = g.members.map((q) => {
        const [x, y, z] = point([q.x, q.y, q.z]);
        return { x, y, z, height: xyz[1](q.y + q.h) - y, style: q.style, material: q.m };
    });
    // Context for split-level plans uses projected boundaries of actual floor panels.
    const floors = g.faces
        .filter((f) => ['floor', 'riser'].includes(f.role))
        .map((f) => f.p.map(point));
    return { buffers, members, floors };
}
function precedent(r, c) {
    const g = build({ id: c.id }),
        { low, size } = range(g.buffers);
    const X = redistribution(r, c, false),
        Z = redistribution(r, c, true);
    const scale = c.span / size[0];
    const lift = 1 + c.strength * 0.55 * (mean(Array.from(r.field)) - 0.35);
    const maps = [
        (x) => c.span * (X.at((x - low[0]) / size[0]) - 0.5),
        (y) => y * scale * lift,
        (z) => size[2] * scale * (Z.at((z - low[2]) / size[2]) - 0.5),
    ];
    return {
        ...transform(g, maps),
        rules: {
            family: c.id,
            kind: 'Adapted plan',
            xGrid: X.nodes,
            zGrid: Z.nodes,
            lift,
            scale,
            spaces: g.cells.map((q) => q.name),
            description:
                'The original room connections and support count stay fixed. Plate profiles redistribute wall and column coordinates along both axes. Mean motion sets height. The timeline runs from negative Z to positive Z.',
        },
    };
}
// The free hall uses no reference geometry. A sequence of transverse
// sections determines its quiet support lines, side rooms and roof.
function freeHall(r, c) {
    const g = new Fabric({ id: 'pattadakal' }),
        s = c.strength,
        B = c.bays;
    const Z = redistribution(r, c, true);
    const length = 5.4 * B,
        width = 24;
    const rows = seq(B + 1, (i) => {
        const t = Z.at(i / B),
            z = length * (t - 0.5),
            sample = limit(t, 0.035, 0.965);
        const motion = mean(seq(19, (k) => r.at((k + 1) / 20, sample)));
        const drive = clock(r, sample);
        const eave = mix(5.8, 4.5 + 2.5 * motion + 1.1 * drive, s);
        const rise = mix(4, 2.25 + 3.8 * r.at(0.5, sample) + 1.65 * drive, s);
        const boundary = mix(11.5, 10.1 + 1.9 * motion + 0.9 * drive, s);
        return { z, t, sample, motion, drive, eave, rise, boundary, x: [], response: [] };
    });
    for (const sign of [-1, 1]) {
        // Dynamic programming trades off support response, grid regularity
        // and the change in centreline between neighbouring frames.
        const choices = seq(33, (k) => 4.25 + (3.5 * k) / 32);
        const trace = [];
        let cost = choices.map(() => 0);
        for (const row of rows) {
            const parent = [];
            const next = choices.map((x, k) => {
                const val = r.at(0.5 + (sign * x) / width, row.sample);
                const local = s * (1 - merit(c, val)) + (0.12 + (1 - s) * 0.9) * ((x - 6) / 1.75) ** 2;
                let prev = Infinity;
                choices.forEach((q, j) => {
                    const p = cost[j] + 0.24 * (q - x) ** 2;
                    if (p < prev) {
                        parent[k] = j;
                        prev = p;
                    }
                });
                return prev + local;
            });
            trace.push(parent);
            cost = next;
        }
        let k = cost.indexOf(Math.min(...cost));
        for (let i = B; i >= 0; i--) {
            const x = sign * mix(6, choices[k], s);
            rows[i].x.push(x);
            rows[i].response.push(r.at(0.5 + x / width, rows[i].sample));
            k = trace[i][k];
        }
    }
    const segments = 24;
    const pt = (row, j) => [
        mix(row.x[0], row.x[1], (1 - Math.cos((Math.PI * j) / segments)) / 2),
        row.eave + row.rise * Math.sin((Math.PI * j) / segments),
        row.z,
    ];
    const edge = (q, k) => [(2 * k - 1) * q.boundary, 3.45, q.z];
    const spaces = ['Main hall'];
    for (const [i, q] of rows.entries()) {
        for (let k = 0; k < 2; k++) {
            const sign = 2 * k - 1,
                x = q.x[k];
            g.column(x, q.z, q.eave, 0.34, 'classical', 'stone');
            g.beam([x, q.eave, q.z], edge(q, k), 0.095, 'cedar');
            if (i && i < B) {
                const active = merit(c, r.at(0.5 + sign * 0.39, q.sample));
                const a = Math.abs(x) + 1.35,
                    b = q.boundary;
                if (mix(i % 2 === 0 ? 0.75 : 0.25, active, s) > 0.48 && b > a + 0.8) {
                    g.box((sign * (a + b)) / 2, 0, q.z, b - a, 3.4, 0.2, 'stone');
                    spaces.push((sign < 0 ? 'West' : 'East') + ' bay at frame ' + (i + 1));
                }
            }
        }
        for (let j = 0; j < segments; j++) g.beam(pt(q, j), pt(q, j + 1), 0.105, 'bronzeLeaf');
        if (!i || i === B) {
            const left = q.x[0],
                right = q.x[1];
            for (const k of [0, 1]) {
                const x = q.x[k],
                    outer = edge(q, k);
                g.box((x + outer[0]) / 2, 0, q.z, Math.abs(x - outer[0]), 3.45, 0.22, 'stone');
                g.face([[x, 3.45, q.z], outer, [x, q.eave, q.z]], 'glass');
            }
            const gate = i === 0 ? 0 : 2.15;
            for (const [a, b] of [
                [left, -gate],
                [gate, right],
            ])
                g.box((a + b) / 2, 0, q.z, b - a, q.eave, 0.24, 'stone');
            if (gate) {
                g.box(0, 3.55, q.z, gate * 2, q.eave - 3.55, 0.24, 'stone');
                const head = Math.min(1.65, q.eave - 3.8);
                g.arch([-gate, q.z + 0.16], [gate, q.z + 0.16], 3.5, head, 0.29, 'trim');
                for (const side of [-1, 1]) {
                    g.box(side * (gate + 0.18), 0, q.z + 0.15, 0.38, 3.58, 0.42, 'trim');
                    const jamb = side < 0 ? left : right;
                    g.box(jamb, 0, q.z + 0.22, 0.83, q.eave, 0.68, 'stone');
                    g.box(jamb, q.eave - 0.25, q.z + 0.25, 1.02, 0.33, 0.82, 'trim');
                    g.box(
                        (side * (q.boundary + Math.abs(jamb))) / 2,
                        0.85,
                        q.z + 0.13,
                        1.4,
                        1.9,
                        0.04,
                        'glass',
                    );
                    g.box(
                        (side * (q.boundary + Math.abs(jamb))) / 2,
                        0.79,
                        q.z + 0.15,
                        1.68,
                        0.16,
                        0.25,
                        'trim',
                    );
                }
                g.beam([left, q.eave, q.z + 0.16], [right, q.eave, q.z + 0.16], 0.16, 'trim');
                for (let j = 0; j < segments; j++) {
                    const front = (k) => {
                        const p = pt(q, k);
                        p[2] += 0.18;
                        return p;
                    };
                    g.beam(front(j), front(j + 1), 0.145, 'trim');
                }
            }
            for (let j = 0; j < segments; j++)
                g.face([[(left + right) / 2, q.eave, q.z], pt(q, j), pt(q, j + 1)], 'glass');
            for (let j = 2; j < segments; j += 2)
                g.beam([(left + right) / 2, q.eave, q.z], pt(q, j), 0.042, 'bronzeLeaf');
        }
        if (!i) continue;
        const p = rows[i - 1];
        const floor = (a, t) => [a.boundary * t, 0, a.z];
        g.face([floor(p, -1), floor(q, -1), floor(q, 1), floor(p, 1)], 'tile', true, 'floor');
        for (let k = 0; k < 2; k++) {
            const a = edge(p, k),
                b = edge(q, k),
                v = 2 * k - 1;
            // Glazed side openings occupy real gaps in the wall. Recessed sills
            // and jambs remain aligned when the hall changes width.
            const pane = (t, y, offset = 0) => [
                v * (mix(p.boundary, q.boundary, t) + offset),
                y,
                mix(p.z, q.z, t),
            ];
            const band = (t0, t1, y0, y1, mat) =>
                g.face([pane(t0, y0), pane(t1, y0), pane(t1, y1), pane(t0, y1)], mat);
            band(0, 1, 0, 0.86, 'stone');
            band(0, 1, 2.85, 3.45, 'stone');
            band(0, 0.18, 0.86, 2.85, 'stone');
            band(0.82, 1, 0.86, 2.85, 'stone');
            band(0.18, 0.82, 0.86, 2.85, 'glass');
            for (const y of [0.12, 0.86, 2.85]) g.beam(pane(0, y), pane(1, y), 0.09, 'trim');
            for (const t of [0.18, 0.34, 0.5, 0.66, 0.82])
                g.beam(pane(t, 0.88), pane(t, 2.85), 0.048, 'bronzeLeaf');
            g.box(a[0], 0, p.z, 0.48, 3.57, 0.5, 'stone');
            if (i === B) g.box(b[0], 0, q.z, 0.48, 3.57, 0.5, 'stone');
            for (const t of [0.18, 0.82]) {
                const x = mix(p.x[k], q.x[k], t);
                g.beam(
                    [x, mix(p.eave, q.eave, t) + 0.02, mix(p.z, q.z, t)],
                    pane(t, 3.47),
                    0.065,
                    'bronzeLeaf',
                );
            }
            g.face([a, b, [q.x[k], q.eave, q.z], [p.x[k], p.eave, p.z]], 'cedar', true, 'roof');
            g.beam(a, b, 0.11, 'trim');
            g.beam([p.x[k], p.eave, p.z], [q.x[k], q.eave, q.z], 0.16, 'cedar');
        }
        for (let j = 0; j < segments; j++) {
            g.face(
                [pt(p, j), pt(q, j), pt(q, j + 1), pt(p, j + 1)],
                j === 11 || j === 12 ? 'glass' : 'sandstone',
                true,
                'roof',
            );
            if (j % 4 === 0) g.beam(pt(p, j), pt(q, j), 0.045, 'bronzeLeaf');
        }
    }
    const { size, low } = range(g.buffers),
        scale = c.span / size[0],
        f = (x) => scale * x;
    const origin = low[2] + size[2] * 0.5;
    return {
        ...transform(g, [f, f, (z) => f(z - origin)]),
        rules: {
            family: 'hall',
            kind: 'Generated hall',
            scale,
            origin,
            rows,
            spaces,
            description:
                'Twelve time windows run from negative Z to positive Z. The transverse response and time profile set bay depth, outside walls and vault heights. Two paths of supports follow the selected motion range with spacing and smoothness penalties. Side partitions stop short of the aisle.',
        },
    };
}
export function generate(r, c) {
    const family = families.find((q) => q.id === c.id);
    if (
        !family ||
        !(
            c.span >= 8 &&
            c.span <= 120 &&
            c.strength >= 0 &&
            c.strength <= 1 &&
            Number.isInteger(c.bays) &&
            c.bays >= 4 &&
            c.bays <= 12
        ) ||
        !['quiet', 'active'].includes(c.target)
    )
        throw Error('Invalid building parameters.');
    const model = c.id === 'hall' ? freeHall(r, c) : precedent(r, c);
    return { ...model, title: family.type, bounds: range(model.buffers) };
}
