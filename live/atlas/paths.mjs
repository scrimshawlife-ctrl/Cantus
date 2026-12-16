import { add, sub, mul, unit, dot, at, norm, cross, dist } from './fabric.mjs';
import { bands, clamp, materials, rand32 } from './catalog.mjs';
const pi = Math.PI,
    eps = 1e-5;
export function air(c, frequencies = bands) {
    const t = c.temp + 273.15,
        u = t / 293.15;
    // ISO 9613-1 at 101.325 kPa. Water vapour mole fraction expressed as a percentage.
    const h = c.rh * 10 ** (-6.8346 * (273.16 / t) ** 1.261 + 4.6151);
    const O = 24 + (40400 * h * (0.02 + h)) / (0.391 + h),
        N = u ** -0.5 * (9 + 280 * h * Math.exp(-4.17 * (u ** (-1 / 3) - 1)));
    return {
        speed: 331.3 * Math.sqrt(t / 273.15),
        db: frequencies.map(
            (f) =>
                8.686 *
                f *
                f *
                (1.84e-11 * Math.sqrt(u) +
                    u ** -2.5 *
                        ((0.01275 * Math.exp(-2239.1 / t)) / (O + (f * f) / O) +
                            (0.1068 * Math.exp(-3352 / t)) / (N + (f * f) / N))),
        ),
    };
}
import { rotunda } from './pantheon.mjs';
export const useOctave = (c) =>
    c.id === 'rome' || (c.id === 'kanheri' && c.airModel && c.airModel !== 'reference');
// Sample equal-energy quantiles of a power spectral density over [lo, hi].
// White = constant/Hz, pink = 1/f, falling = 1/f². Preserve octave totals.
export function quantile(f, u, model) {
    const lo = f / Math.SQRT2;
    if (model === 'white') return lo * (1 + u);
    if (model === 'falling') return lo / (1 - 0.5 * u);
    return f * 2 ** (u - 0.5);
}
export function octaveAir(g) {
    if (g.bandAir) return g.bandAir;
    const n = !g.c.airModel || g.c.airModel === 'reference' ? 12 : 48;
    const db = air(
        g.c,
        bands.flatMap((f) =>
            Array.from({ length: n }, (_, i) => quantile(f, (i + 0.5) / n, g.c.airModel)),
        ),
    ).db;
    g.bandAir = bands.map((_, j) => db.slice(j * n, j * n + n).map((v) => Math.LN10 * 0.1 * v));
    return g.bandAir;
}
export const airEnergy = (rates, length) =>
    rates.reduce((s, r) => s + Math.exp(-length * r), 0) / rates.length;
const occupancy = (g, m, i, j, v) =>
    m === 'floorRome' ? v + g.c.visitors * (rotunda.visitors[j][i] - v) : v;
export const alpha = (g, m, i) =>
    clamp(occupancy(g, m, i, 1, materials[m].alpha[i]) * g.c.absorption, 0.002, 0.93);
const surfaceScatter = (g, m, i) => occupancy(g, m, i, 2, scatter(m, i));
export const scatter = (m, i) =>
    materials[m].scattering
        ? materials[m].scattering[i]
        : m === 'andvault'
          ? [0.25, 0.3, 0.35, 0.4, 0.45, 0.5][i]
          : ['andstone', 'arteson'].includes(m)
            ? materials[m].scatter
            : clamp(materials[m].scatter * (bands[i] / 707) ** 0.38, 0.012, 0.82);
export function tree(fs) {
    let lo = [Infinity, Infinity, Infinity],
        hi = [-Infinity, -Infinity, -Infinity];
    for (const f of fs)
        for (const p of f.p)
            for (let i = 0; i < 3; i++) {
                if (p[i] < lo[i]) lo[i] = p[i];
                if (p[i] > hi[i]) hi[i] = p[i];
            }
    if (fs.length <= 8) return { lo, hi, fs };
    const span = sub(hi, lo),
        axis = span.indexOf(Math.max(...span));
    fs.sort((a, b) => a.center[axis] - b.center[axis]);
    const mid = fs.length >> 1;
    return { lo, hi, left: tree(fs.slice(0, mid)), right: tree(fs.slice(mid)) };
}
export function inside(f, p) {
    const v = f.p,
        n = f.n;
    for (let i = 0; i < v.length; i++) {
        const a = v[i],
            b = v[(i + 1) % v.length];
        if (dot(cross(sub(b, a), sub(p, a)), n) < -1e-7) return false;
    }
    return true;
}
export function cast(g, a, b, skip = null) {
    const root = (g.bvh ??= tree(g.faces.slice())),
        d = sub(b, a);
    let t = 1 - eps,
        face = null,
        point = null;
    function visit(node) {
        let lo = 0,
            hi = t;
        for (let i = 0; i < 3; i++) {
            if (Math.abs(d[i]) < 1e-11) {
                if (a[i] < node.lo[i] - eps || a[i] > node.hi[i] + eps) return;
                continue;
            }
            const x = (node.lo[i] - a[i]) / d[i],
                y = (node.hi[i] - a[i]) / d[i];
            lo = Math.max(lo, Math.min(x, y));
            hi = Math.min(hi, Math.max(x, y));
            if (hi < lo - 1e-9) return;
        }
        if (!node.fs) {
            visit(node.left);
            visit(node.right);
            return;
        }
        for (const f of node.fs) {
            if (f === skip) continue;
            const k = dot(f.n, d);
            if (Math.abs(k) < 1e-10) continue;
            const u = dot(f.n, sub(f.p[0], a)) / k;
            if (u <= eps || u >= t) continue;
            const p = at(a, b, u);
            if (!inside(f, p)) continue;
            t = u;
            face = f;
            point = p;
        }
    }
    visit(root);
    return face ? { face, point, t } : null;
}
export function imagePath(g, S, L, f) {
    // Evaluate visibility only after the finite polygon test.
    const x = dot(sub(S, f.p[0]), f.n),
        y = dot(sub(L, f.p[0]), f.n);
    if (x * y < 1e-8) return;
    const image = add(S, mul(f.n, -2 * x)),
        hit = at(image, L, x / (x + y));
    if (!inside(f, hit) || cast(g, S, hit, f) || cast(g, L, hit, f)) return;
    return { hit, length: dist(L, image) };
}
function around(g, S, L, obstacle) {
    // Shortest visible route over a finite boundary edge. Never tunnel through other surfaces.
    const best = [],
        see = new Set();
    const connected = new Set([g.zone(S[0], S[2], S[1])]);
    for (let pass = 0; pass < g.cells.length; pass++)
        for (const p of g.ports) {
            if (p.area * p.transmission <= 0) continue;
            if (connected.has(p.a) || connected.has(p.b)) {
                connected.add(p.a);
                connected.add(p.b);
            }
        }
    if (!connected.has(g.zone(L[0], L[2], L[1]))) return;
    const a = obstacle.face;
    const local = [
        a,
        ...g.faces
            .filter((f) => f !== a && f.role === a.role && dist(f.center, a.center) < 4.5)
            .slice(0, 36),
    ];
    for (const f of local)
        for (let i = 0; i < f.p.length; i++) {
            const from = f.p[i],
                to = f.p[(i + 1) % f.p.length],
                e = sub(to, from),
                len = norm(e);
            if (len < 0.1) continue;
            const k = unit(e),
                ds = dot(sub(S, from), k),
                dl = dot(sub(L, from), k);
            const rs = dist(S, add(from, mul(k, ds))),
                rl = dist(L, add(from, mul(k, dl)));
            const u = clamp((ds * rl + dl * rs) / (rs + rl || 1), 0, len),
                B = add(from, mul(k, u)),
                length = dist(S, B) + dist(L, B);
            if (B[1] < 0.05 || see.has(length.toFixed(4))) continue;
            const edgeNormal = unit(cross(k, f.n));
            const test = add(B, mul(edgeNormal, 0.018));
            if (!cast(g, add(test, mul(f.n, 0.017)), sub(test, mul(f.n, 0.017)))) {
                see.add(length.toFixed(4));
                best.push({ B, length });
            }
        }
    best.sort((u, v) => u.length - v.length);
    return best.find((p) => !cast(g, S, p.B) && !cast(g, L, p.B));
}
// Rindel finite strip approximation. The narrow physical width is independent
// of the rendering mesh. The long direction is treated as continuous.
// https://strutt.arup.com/help/Auditorium_Acoustics/Reflector.htm
export function stripPower(width, cos2, d1, d2, hz, c) {
    if (!(width > 0 && d1 > 0 && d2 > 0)) return 1;
    return clamp((2 * width ** 2 * clamp(cos2) * hz * (1 / d1 + 1 / d2)) / c);
}
export function stripProjection(f, d) {
    if (!f?.strip) return 1;
    return clamp(1 - dot(d, f.strip.axis) ** 2);
}
function finiteReflection(f, a, b, hit, hz, c) {
    if (!f?.strip) return 1;
    const q = stripProjection(f, unit(sub(a, hit)));
    return stripPower(f.strip.width, q, dist(a, hit), dist(b, hit), hz, c);
}
export function emitterPower(c, cosine) {
    if (c.pattern === 'omni') return 1;
    return Math.max(0, (1 + cosine) / 2) ** (c.pattern === 'monitor' ? 2 * c.beamOrder : 2);
}
export function paths(g, S, L, options = {}) {
    const sensor = air(g.c),
        spectral = useOctave(g.c) ? octaveAir(g) : null,
        direct = dist(S, L),
        obstruction = cast(g, S, L),
        angle = (g.c.orientation * pi) / 180,
        axis = [Math.sin(angle), 0, -Math.cos(angle)],
        hits = [];
    const point = (type, B, len, f = null, extra = null, first = null) => {
        const v = unit(sub(first || B || L, S));
        const dir = Math.sqrt(emitterPower(g.c, dot(axis, v)));
        const gains = bands.map((hz, i) => {
            const reflection = f
                ? Math.sqrt(
                      (1 - alpha(g, f.m, i)) *
                          (1 - surfaceScatter(g, f.m, i)) *
                          finiteReflection(f, first || S, L, B, hz, sensor.speed),
                  )
                : 1;
            const diff =
                type === 'edge' ? 1 / Math.sqrt(3 + (40 * (len - direct) * hz) / sensor.speed) : 1;
            return (
                ((dir *
                    reflection *
                    diff *
                    (spectral
                        ? Math.sqrt(airEnergy(spectral[i], len))
                        : 10 ** ((-sensor.db[i] * len) / 20))) /
                    Math.max(1, len)) *
                (extra ? extra[i] : 1)
            );
        });
        hits.push({
            type,
            first,
            hit: B,
            length: len,
            delay: len / sensor.speed,
            gains,
            arrival: unit(sub(B || S, L)),
            material: f?.m || null,
        });
    };
    if (!obstruction) point('direct', null, direct);
    else {
        const edge = around(g, S, L, obstruction);
        if (edge) point('edge', edge.B, edge.length);
    }
    for (const f of g.faces) {
        const p = imagePath(g, S, L, f);
        if (p && p.length - direct < sensor.speed * 0.22) point(f.role, p.hit, p.length, f);
    }
    // Second-order paths use the same finite polygons. Keep the largest reflectors
    // in the live budget. Sort independent of the listener to preserve reciprocity.
    if (options.order !== 1) {
        const top = (g.large ??= g.faces
            .slice()
            .sort((a, b) => b.area - a.area)
            .slice(0, 52));
        for (const a of top) {
            const s = dot(sub(S, a.p[0]), a.n),
                img = add(S, mul(a.n, -2 * s));
            for (const b of top) {
                if (a === b) continue;
                const u = dot(sub(img, b.p[0]), b.n),
                    v = dot(sub(L, b.p[0]), b.n);
                if (u * v < 1e-8) continue;
                const end = at(add(img, mul(b.n, -2 * u)), L, u / (u + v));
                if (!inside(b, end)) continue;
                const w = dot(sub(end, a.p[0]), a.n);
                if (s * w < 1e-8) continue;
                const begin = at(img, end, s / (s + w));
                if (!inside(a, begin) || dist(begin, end) < 0.01) continue;
                const len = dist(S, begin) + dist(begin, end) + dist(end, L);
                if (
                    len - direct > sensor.speed * 0.22 ||
                    cast(g, S, begin, a) ||
                    cast(g, begin, end) ||
                    cast(g, L, end, b)
                )
                    continue;
                point(
                    'double',
                    end,
                    len,
                    b,
                    bands.map((_, i) =>
                        Math.sqrt(
                            (1 - alpha(g, a.m, i)) *
                                (1 - surfaceScatter(g, a.m, i)) *
                                finiteReflection(a, S, end, begin, bands[i], sensor.speed),
                        ),
                    ),
                    begin,
                );
            }
        }
    }
    hits.sort((a, b) => a.length - b.length);
    const unique = [];
    // A reflection at a shared triangle edge is one physical arrival.
    for (const item of hits) {
        if (
            item.hit &&
            unique.some(
                (h) =>
                    h.hit &&
                    Math.abs(h.length - item.length) < 0.0001 &&
                    dist(h.hit, item.hit) < 0.0005,
            )
        )
            continue;
        unique.push(item);
    }
    return {
        events: unique,
        visible: !obstruction,
        direct,
        speed: sensor.speed,
        blockedBy: obstruction?.face.role || null,
    };
}
// Deterministic Monte Carlo diagnostic. Per-band absorption, diffuse scattering and escape.
export function trace(g, S, count = 256, bounces = 6) {
    const rng = rand32(g.c.seed),
        D = 4 * g.scale,
        loss = bands.map(() => 0),
        escaped = loss.slice(),
        residual = loss.slice(),
        scatterEnergy = loss.slice(),
        atm = air(g.c);
    const direction = () => {
        let y = rng() * 2 - 1,
            t = rng() * pi * 2,
            a = Math.sqrt(1 - y * y);
        return [a * Math.sin(t), y, a * Math.cos(t)];
    };
    for (let k = 0; k < count; k++) {
        let x = S,
            d = direction(),
            e = bands.map(() => 1 / count);
        for (let bounce = 0; bounce < bounces; bounce++) {
            const h = cast(g, x, add(x, mul(d, D)));
            if (!h) {
                for (let i = 0; i < 6; i++) {
                    escaped[i] += e[i];
                    e[i] = 0;
                }
                break;
            }
            const n = dot(h.face.n, d) < 0 ? h.face.n : mul(h.face.n, -1),
                diff = rng() < surfaceScatter(g, h.face.m, 2);
            for (let i = 0; i < 6; i++) {
                const left = e[i] * (1 - alpha(g, h.face.m, i)) * 10 ** ((-atm.db[i] * D * h.t) / 10);
                loss[i] += e[i] - left;
                e[i] = left;
                if (diff) scatterEnergy[i] += left;
            }
            d = diff ? unit(add(n, direction())) : sub(d, mul(n, 2 * dot(d, n)));
            x = add(h.point, mul(n, 0.0003));
        }
        for (let i = 0; i < 6; i++) residual[i] += e[i];
    }
    return { count, bounces, loss, escaped, residual, scatterEnergy };
}
