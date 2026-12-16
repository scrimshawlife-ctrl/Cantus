// Frozen 3-D low-frequency reference. Pressure leapfrog on a cubic grid with
// face-normal, locally reacting cut links. Do not confuse with the RC1 formation field.
import { air, alpha, inside } from './paths.mjs';
import { dist, sub, dot } from './fabric.mjs';
import { clamp } from './catalog.mjs';
export function wave(g, S, L, options = {}) {
    const speed = air(g.c).speed,
        cfl = 0.52,
        pad = 3;
    const lo = [...S],
        hi = [...L];
    for (const p of [S, L])
        for (let i = 0; i < 3; i++) {
            lo[i] = Math.min(lo[i], p[i]);
            hi[i] = Math.max(hi[i], p[i]);
        }
    for (const f of g.faces)
        for (const p of f.p)
            for (let i = 0; i < 3; i++) {
                lo[i] = Math.min(lo[i], p[i]);
                hi[i] = Math.max(hi[i], p[i]);
            }
    const dims = sub(hi, lo),
        budget = clamp(options.cells || 88000, 5000, 1250000);
    let dx = Math.max(0.12, options.dx || 0.26);
    const size = () => dims.map((q) => Math.ceil(q / dx) + 2 * pad + 1);
    while (size().reduce((u, v) => u * v) > budget) dx *= 1.04;
    const n = size(),
        stride = [1, n[0], n[0] * n[1]],
        N = stride[2] * n[2],
        dt = (dx * cfl) / speed;
    const start = lo.map((x, i) => x - (pad - 0.48 + 0.019 * i) * dx);
    const index = (p) => p.reduce((s, x, i) => s + Math.round((x - start[i]) / dx) * stride[i], 0);
    const nearest = (p) => p.map((x, i) => start[i] + Math.round((x - start[i]) / dx) * dx);
    const origin = index(S),
        listener = index(L),
        flags = new Uint8Array(N),
        D = new Float32Array(N);
    let cuts = 0;
    function block(k, d, adm) {
        if (flags[k] & (1 << d)) return;
        flags[k] |= 1 << d;
        D[k] += adm * cfl * 0.5;
        cuts++;
    }
    // Each intersected lattice link is closed on both sides. No sound leaks through a zero-thickness wall.
    for (const f of g.faces) {
        const R = Math.sqrt(1 - alpha(g, f.m, 0)),
            admittance = (1 - R) / (1 + R);
        for (let j = 0; j < 3; j++) {
            if (Math.abs(f.n[j]) < 1e-8) continue;
            const a = (j + 1) % 3,
                b = (j + 2) % 3;
            const limits = (i) => {
                const s = f.p.map((p) => (p[i] - start[i]) / dx);
                return [Math.ceil(Math.min(...s)), Math.floor(Math.max(...s))];
            };
            const [x0, x1] = limits(a),
                [y0, y1] = limits(b);
            const p = [0, 0, 0],
                off = dot(f.n, f.p[0]);
            for (let x = x0; x <= x1; x++)
                for (let y = y0; y <= y1; y++) {
                    p[a] = start[a] + x * dx;
                    p[b] = start[b] + y * dx;
                    p[j] = (off - f.n[a] * p[a] - f.n[b] * p[b]) / f.n[j];
                    if (!inside(f, p)) continue;
                    const k =
                        Math.floor((p[j] - start[j]) / dx) * stride[j] + x * stride[a] + y * stride[b];
                    block(k, 2 * j + 1, admittance);
                    block(k + stride[j], 2 * j, admittance);
                }
        }
    }
    const interior = new Int32Array(N),
        boundary = new Int32Array(N);
    let I = 0,
        B = 0;
    for (let z = 0; z < n[2]; z++)
        for (let y = 0; y < n[1]; y++)
            for (let x = 0; x < n[0]; x++) {
                const k = x + y * stride[1] + z * stride[2];
                if (x === 0) block(k, 0, 1);
                if (x === n[0] - 1) block(k, 1, 1);
                if (y === 0) block(k, 2, 1);
                if (y === n[1] - 1) block(k, 3, 1);
                if (z === 0) block(k, 4, 1);
                if (z === n[2] - 1) block(k, 5, 1);
                if (flags[k]) boundary[B++] = k;
                else interior[I++] = k;
            }
    const nt = Math.min(5000, Math.ceil(clamp(options.duration || 0.75, 0.07, 2.5) / dt)),
        signal = new Float32Array(nt);
    let prev = new Float32Array(N),
        cur = new Float32Array(N);
    const j = stride[1],
        k = stride[2],
        lambda = cfl * cfl;
    for (let tick = 0; tick < nt; tick++) {
        for (let i = 0; i < I; i++) {
            const u = interior[i],
                p = cur[u];
            prev[u] =
                2 * p -
                prev[u] +
                lambda *
                    (cur[u - 1] +
                        cur[u + 1] +
                        cur[u - j] +
                        cur[u + j] +
                        cur[u - k] +
                        cur[u + k] -
                        6 * p);
        }
        for (let i = 0; i < B; i++) {
            const u = boundary[i],
                p = cur[u],
                m = flags[u],
                d = D[u];
            const lap =
                (m & 1 ? 0 : cur[u - 1] - p) +
                (m & 2 ? 0 : cur[u + 1] - p) +
                (m & 4 ? 0 : cur[u - j] - p) +
                (m & 8 ? 0 : cur[u + j] - p) +
                (m & 16 ? 0 : cur[u - k] - p) +
                (m & 32 ? 0 : cur[u + k] - p);
            prev[u] = (2 * p - (1 - d) * prev[u] + lambda * lap) / (1 + d);
        }
        if (tick === 0) prev[origin] += 1;
        signal[tick] = prev[listener];
        const t = prev;
        prev = cur;
        cur = t;
    }
    const limit = speed / (10 * dx),
        bins = [];
    for (let f = 1 / (nt * dt); f <= limit; f += 1 / (nt * dt)) {
        let a = 0,
            b = 0;
        for (let i = 0; i < nt; i++) {
            const phase = 2 * Math.PI * f * dt * i,
                y = signal[i] * (i < nt * 0.8 ? 1 : 0.5 + 0.5 * Math.cos(Math.PI * (i / nt - 0.8) * 5));
            a += y * Math.cos(phase);
            b += y * Math.sin(phase);
        }
        bins.push([f, Math.hypot(a, b)]);
    }
    const peaks = bins
        .filter(
            (p, i) => i > 0 && i < bins.length - 1 && p[1] > bins[i - 1][1] && p[1] >= bins[i + 1][1],
        )
        .sort((a, b) => b[1] - a[1])
        .slice(0, 6);
    const peak = signal.reduce((a, b) => Math.max(a, Math.abs(b)), 0);
    if (!Number.isFinite(peak)) throw Error('Non-finite pressure field.');
    return {
        n,
        dx,
        N,
        dt,
        cfl,
        cuts,
        limit,
        signal,
        bins,
        peaks,
        peak,
        seconds: nt * dt,
        sourceError: dist(S, nearest(S)),
        listenerError: dist(L, nearest(L)),
        coincident: origin === listener,
        arrival: peak ? signal.findIndex((x) => Math.abs(x) > 0.05 * peak) * dt : null,
    };
}
export function refine(g, S, L, deep = false) {
    const coarse = wave(g, S, L, deep ? { cells: 430000, dx: 0.23 } : { cells: 58000, dx: 0.37 }),
        fine = wave(g, S, L, deep ? { cells: 1200000, dx: 0.14 } : { cells: 240000, dx: 0.22 });
    const a = coarse.bins,
        b = fine.bins,
        common = Math.min(a.length, b.length);
    let xx = 0,
        yy = 0,
        xy = 0;
    for (let i = 0; i < common; i++) {
        xx += a[i][1] ** 2;
        yy += b[i][1] ** 2;
        xy += a[i][1] * b[i][1];
    }
    const agreement = xy / Math.sqrt(xx * yy || 1);
    return {
        coarse,
        fine,
        agreement,
        overlap: coarse.limit,
        qualified:
            agreement > 0.9 &&
            common > 14 &&
            !fine.coincident &&
            !coarse.coincident &&
            fine.peak > 1e-9,
    };
}
