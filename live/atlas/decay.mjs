import { bands, clamp, observed } from './catalog.mjs';
import { air, alpha, paths, octaveAir, useOctave } from './paths.mjs';
import central from '../../docs/validation/eindhoven.json' with { type: 'json' };
import offset from '../../docs/validation/offset.json' with { type: 'json' };
import { donorModel, matchTail } from './late-field.mjs';
import { midband } from './linearity.mjs';
import { sampleField } from './outdoor.mjs';
import { evolve } from './exchange.mjs';
import { octave } from './octave.mjs';
// Symmetric power exchange c A (e_i - e_j) / 4 between well mixed volumes.
// E are energies. A boundary to the exterior appears only as a sink.
export function coefficients(g, band, scale = 1) {
    const atm = air(g.c),
        c = atm.speed,
        areas = g.cells.map(() => 0),
        walls = areas.slice(),
        port = areas.slice(),
        V = g.cells.map((q) => q.volume);
    // A horizontal gallery has two exposed sides. Sum by material once per immutable mesh.
    if (!g.exposure) {
        const byZone = g.cells.map(() => new Map());
        function add(i, f) {
            byZone[i].set(f.m, (byZone[i].get(f.m) || 0) + f.area);
        }
        for (const f of g.faces) {
            if (f.exposed) {
                for (const [zone, area] of f.exposed) add(zone, { m: f.m, area });
                continue;
            }
            add(f.zone, f);
            if (f.role === 'gallery') add(g.zone(f.center[0], f.center[2], f.center[1] - 0.05), f);
            if (f.role === 'partition') add(f.zone, f);
            if (f.reverseZone != null) add(f.reverseZone, f);
        }
        g.exposure = byZone;
    }
    g.exposure.forEach((list, i) => {
        for (const [m, area] of list) {
            areas[i] += area;
            const a = clamp(alpha(g, m, band) * scale, 0, 0.97);
            // Modified diffuse boundary loss (Gül 2021). Keep legacy York regression fixed.
            walls[i] += area * (g.c.id === 'york' ? a : a / (1 - 0.5 * a));
        }
    });
    const transfer = g.ports.map((p) => {
        const K = (p.area * p.transmission * c) / 4;
        port[p.a] += K / V[p.a];
        port[p.b] += K / V[p.b];
        return { ...p, K };
    });
    const loss = V.map(
        (v, i) => c * ((walls[i] + g.cells[i].loss) / (4 * v) + Math.LN10 * 0.1 * atm.db[band]),
    );
    const exact = ['rome', 'kanheri', 'karnak', 'athens', 'nara'].includes(g.c.id);
    return {
        exact,
        loss,
        V,
        transfer,
        areas,
        walls,
        rate: Math.max(...loss.map((d, i) => d + port[i])),
    };
}
export function advance(E, cf, dt, temp = new Float64Array(E.length)) {
    if (cf.exact) return evolve(E, cf, dt, temp);
    const n = Math.max(1, Math.ceil((cf.rate * dt) / 0.35)),
        t = dt / n;
    for (let k = 0; k < n; k++) {
        for (let i = 0; i < E.length; i++) temp[i] = E[i] * Math.exp(-cf.loss[i] * t);
        E.set(temp);
        for (const { a, b, K } of cf.transfer) {
            const exchanged = t * K * (temp[a] / cf.V[a] - temp[b] / cf.V[b]);
            E[a] -= exchanged;
            E[b] += exchanged;
        }
    }
    return E;
}
function fit(points) {
    if (points.length < 4) return null;
    let x = 0,
        y = 0,
        xy = 0,
        xx = 0,
        yy = 0;
    for (const [a, b] of points) {
        x += a;
        y += b;
        xx += a * a;
        yy += b * b;
        xy += a * b;
    }
    const n = points.length,
        B = n * xy - x * y,
        A = n * xx - x * x;
    if (!(B < 0 && A > 0)) return null;
    return { seconds: (-60 * A) / B, r2: clamp((B * B) / (A * (n * yy - y * y) || 1)) };
}
// Backward integration. A missing interval is retained as null, including noisy tails.
export function descriptors(hist, dt, available = 100) {
    const sum = hist.reduce((a, b) => a + b, 0);
    if (!(sum > 1e-17))
        return {
            t30: null,
            t10: null,
            d50: null,
            edt: null,
            c80: null,
            t20: null,
            r2: null,
            energy: 0,
        };
    let moment = 0;
    let left = 0,
        early = 0,
        speech = 0,
        first = 0;
    while (first < hist.length && hist[first] <= sum * 1e-10) first++;
    const sets = [[], [], [], []],
        windows = [
            [0, 10],
            [5, 25],
            [5, 35],
            [5, 15],
        ];
    for (let i = hist.length - 1; i >= first; i--) {
        left += hist[i];
        moment += hist[i] * (i - first) * dt;
        if ((i - first) * dt < 0.05) speech += hist[i];
        if ((i - first) * dt < 0.08) early += hist[i];
        if (!left) continue;
        const db = -10 * Math.log10(Math.min(1, left / sum));
        for (let j = 0; j < windows.length; j++)
            if (db >= windows[j][0] && db <= windows[j][1]) sets[j].push([(i - first) * dt, -db]);
    }
    const estimates = sets.map((p, i) =>
        available >= windows[i][1] + 10 &&
        p.length > 3 &&
        p[0][1] - p.at(-1)[1] < -0.87 * (windows[i][1] - windows[i][0])
            ? fit(p)
            : null,
    );
    return {
        t30: estimates[2]?.seconds ?? null,
        edt: estimates[0]?.seconds ?? null,
        t20: estimates[1]?.seconds ?? null,
        t20r2: estimates[1]?.r2 ?? null,
        ts: moment / sum,
        t10: estimates[3]?.seconds ?? null,
        d50: clamp(speech / sum),
        r2: estimates[2]?.r2 ?? null,
        c80: early > 0 && sum > early ? 10 * Math.log10(early / (sum - early)) : null,
        energy: sum,
    };
}
export const step = 0.004;
// Air attenuation is spatially uniform. It commutes with the energy
// exchange matrix. Advance the weakest air loss in the matrix, and average
// the remaining exponentials without exponential growth or extra time steps.
export function bandDecay(g, i, cf, dt) {
    const rates = octaveAir(g)[i],
        atm = air(g.c),
        slow = Math.min(...rates);
    const delta = atm.speed * (Math.LN10 * 0.1 * atm.db[i] - slow);
    cf.loss = cf.loss.map((v) => v - delta);
    const relative = rates.map((r) => (r - slow) * atm.speed);
    const steps = relative.map((r) => Math.exp(-dt * r));
    const cache = (g.airWeights ??= new Map()),
        key = i + '/' + dt;
    if (!cache.has(key)) cache.set(key, { curve: [], next: rates.map(() => 1) });
    const { curve, next } = cache.get(key);
    return (j) => {
        while (curve.length <= j) {
            let value = 0;
            for (let k = 0; k < rates.length; k++) {
                value += next[k];
                next[k] *= steps[k];
            }
            curve.push(value / rates.length);
        }
        return curve[j];
    };
}
export function channel(g, route, a, b, i, scale = 1, withTail = true, level = 1) {
    const cf = coefficients(g, i, scale),
        c = route.speed,
        v = cf.V[a],
        mean = (4 * v) / Math.max(1, cf.areas[a] + g.cells[a].loss);
    const E = new Float64Array(cf.V.length),
        temp = E.slice(),
        start = route.direct / c;
    E[a] = 1;
    const mixing = clamp((1.35 * mean) / c, 0.012, 0.115),
        lead = Math.round((start + mixing) / step),
        N = lead + (g.c.id === 'york' ? 7500 : 15000);
    const H = new Float64Array(N),
        tail = withTail ? new Float32Array(N) : null;
    for (const e of route.events) H[Math.round(e.delay / step)] += e.gains[i] ** 2;
    const lateFactor =
        ((level * 4 * Math.PI * c * step) / cf.V[b]) * (g.c.pattern === 'cardioid' ? 1 / 3 : 1);
    let last = lead;
    const factor = useOctave(g.c) ? bandDecay(g, i, cf, step) : null;
    advance(E, cf, factor ? lead * step : start + mixing, temp);
    for (let j = lead; j < N; j++) {
        const energy = E[b] * lateFactor * Math.min(1, (j - lead + 1) / 4) * (factor ? factor(j) : 1);
        H[j] += energy;
        if (tail) tail[j] = energy;
        advance(E, cf, step, temp);
        last = j;
        if (j > lead + 32 && E.every((v) => v < 1e-9)) break;
    }
    const truncated = last === N - 1 && E.reduce((x, y) => x + y, 0) > 1e-5;
    const metrics = descriptors(H.subarray(0, last + 1), step, truncated ? 30 : 100);
    return {
        ...metrics,
        truncated,
        tail: tail?.slice(0, last + 1),
        area: cf.walls[b],
        loss: cf.loss[b],
        mixing,
    };
}
export const point = (p) => [p.x, p.y, p.z];
// The room renderer uses 4 ms bins. Keep sub-millisecond timing in the
// outdoor energy analysis, including the first orchestra-floor reflection.
const pulse = new Map();
export const outdoorStep = 0.0005;
function bandEnergy(hist, i) {
    // Unit-energy detector from the same filter as the measurement reader.
    if (!pulse.has(i)) {
        const v = new Float32Array(4800);
        v[0] = 1;
        const out = octave(v, 48000, bands[i]),
            weights = new Float64Array(200);
        out.forEach((x, j) => (weights[Math.floor(j / 24)] += x * x));
        const sum = weights.reduce((a, b) => a + b);
        pulse.set(
            i,
            weights.map((v) => v / sum),
        );
    }
    const result = new Float64Array(hist.length + 200),
        weights = pulse.get(i);
    hist.forEach((v, j) => {
        if (!v) return;
        for (let u = 0; u < weights.length; u++) result[j + u] += v * weights[u];
    });
    return result;
}
export function outdoorResponse(scattered, route, scale = 1, tail = false) {
    return scattered.map((field, i) => {
        const h = new Float64Array(field.length);
        const audio = tail
            ? new Float32Array(Math.ceil((field.length * outdoorStep) / step) + 1)
            : null;
        field.forEach((v, j) => {
            h[j] = v * scale;
            if (audio) audio[Math.round((j * outdoorStep) / step)] += h[j];
        });
        for (const e of route.events) h[Math.round(e.delay / outdoorStep)] += e.gains[i] ** 2;
        return {
            ...descriptors(bandEnergy(h, i), outdoorStep),
            tail: audio,
            mixing: 0,
            truncated: false,
            area: null,
            loss: null,
        };
    });
}
// Keep the same detector, direct field and slope estimator throughout the fit.
export function adjustLate(scattered, route, target) {
    return matchTail(scattered, route, outdoorStep, target, (h) => {
        const pair = [];
        for (const i of [2, 3]) pair[i] = h[i];
        return midband(outdoorResponse(pair, route), 't20');
    });
}

// The map estimates the decay of a particular source/receiver pair.
function mapTarget(g, S, L) {
    const q = g.probe;
    const same = (x, y) => x.every((v, i) => Math.abs(v - y[i]) < 1e-6);
    if (g.c.sampling !== 'calibrated' || !q?.seat || !same(S, q.S) || !same(L, q.L)) return null;
    return donorModel((g.c.campaign === 's1' ? central : offset).records, q);
}

export function evaluate(g, pose = g.pose(g.c.station), fit = null, tail = false, S = g.source()) {
    const L = point(pose),
        a = g.zone(S[0], S[2], S[1]),
        b = g.zone(L[0], L[2], L[1]);
    const route = paths(g, S, L);
    if (g.outside) {
        const scattered = sampleField(g, S, L, outdoorStep, g.rayCount);
        const model = fit ? null : mapTarget(g, S, L);
        const tuned = model && adjustLate(scattered, route, model.target);
        const response = outdoorResponse(
            tuned?.field ?? scattered,
            route,
            fit?.outdoorScale ?? 1,
            tail,
        );
        const calibration =
            tuned && Number.isFinite(tuned.time)
                ? { ...model, raw: tuned.raw, time: tuned.time, beta: tuned.beta }
                : null;
        return { S, L, a, b, route, response, openAir: true, calibration };
    }
    const response = bands.map((_, i) =>
        channel(g, route, a, b, i, fit?.scales?.[i] ?? 1, tail, fit?.diffuse?.[i] ?? 1),
    );
    return { S, L, a, b, route, response, openAir: g.outside, site: g.c.id };
}
export function matchedRecord(c) {
    if (c.mode !== (c.id === 'hampi' ? 'survey' : 'reference')) return null;
    return observed.records.find((r) => r.id === c.id) ?? null;
}
// Fit a bounded wall-loss multiplier. A fitted condition is never a held-out validation.
export function calibrate(g, pose, record = matchedRecord(g.c), samples = null) {
    if (record?.id && record.id !== matchedRecord(g.c)?.id)
        throw Error('Measurement and model scopes differ.');
    if (g.outside) throw Error('An open theatre has no diffuse room loss to fit.');
    if (!record || !record.t30?.some((v) => v > 0))
        throw Error('Select a measured response with sufficient decay range.');
    const { a, b, route, response } = evaluate(g, pose),
        after = [],
        before = response.map((x) => x.t30);
    const scales = bands.map((_, i) => {
        const target = record.t30[i];
        if (!(target > 0)) {
            after.push(null);
            return 1;
        }
        let lo = 0.16,
            hi = 6,
            best = 1,
            err = Infinity,
            value = null;
        for (let j = 0; j < 15; j++) {
            const x = j === 0 ? 1 : (lo + hi) / 2;
            const p = channel(g, route, a, b, i, x, false).t30;
            if (p != null && Math.abs(p - target) < err) {
                err = Math.abs(p - target);
                value = p;
                best = x;
            }
            if (p == null || p > target) lo = x;
            else hi = x;
        }
        after.push(value);
        return best;
    });
    // Fit diffuse energy separately from the decay slope. For each pair solve
    // C80 = 10 log10 ((early + x*diffuseEarly) / (late + x*diffuseLate)).
    const items = samples ?? (record.metrics ? [{ pose, measured: record.metrics }] : []);
    const factors = bands.map(() => []);
    for (const item of items) {
        const model = evaluate(g, item.pose, { scales }, true);
        for (let i = 0; i < 6; i++) {
            const c80 = item.measured[i]?.c80,
                t = model.response[i].tail;
            if (!Number.isFinite(c80) || !model.route.events.length) continue;
            const ratio = 10 ** (c80 / 10),
                cut = Math.round(model.route.events[0].delay / step) + Math.round(0.08 / step);
            let e = 0,
                l = 0,
                de = 0,
                dl = 0;
            for (const path of model.route.events) {
                if (Math.round(path.delay / step) < cut) e += path.gains[i] ** 2;
                else l += path.gains[i] ** 2;
            }
            for (let j = 0; j < t.length; j++) {
                if (j < cut) de += t[j];
                else dl += t[j];
            }
            const factor = (e - ratio * l) / (ratio * dl - de);
            if (factor > 0 && Number.isFinite(factor)) factors[i].push(clamp(factor, 0.18, 5));
        }
    }
    const diffuse = factors.map((v) => {
        if (!v.length) return 1;
        v.sort((a, b) => a - b);
        return Math.sqrt(v[(v.length - 1) >> 1] * v[v.length >> 1]);
    });
    return {
        id: g.c.id,
        scales,
        diffuse,
        before,
        after,
        target: record.t30.slice(),
        source: record.source,
        pair: [g.c.source, ...point(pose)],
        kind: 'in-sample',
    };
}
// Recorded mono impulse, with the start aligned to the first significant onset.
// Cascaded octave bandpass, end-noise subtraction and reverse integration.
export function analyzeImpulse(samples, rate) {
    if (
        !Number.isFinite(rate) ||
        rate < 16000 ||
        rate > 192000 ||
        samples.length < rate * 0.22 ||
        samples.length > rate * 20
    )
        throw Error('Choose a mono room response between 0.22 and 20 seconds at 16–192 kHz.');
    let peak = 0;
    for (const x of samples) {
        if (!Number.isFinite(x)) throw Error('Response contains invalid samples.');
        peak = Math.max(peak, Math.abs(x));
    }
    if (peak < 1e-7) throw Error('The response is silent.');
    let t0 = 0;
    while (t0 < samples.length && Math.abs(samples[t0]) < 0.04 * peak) t0++;
    const data = samples.subarray(t0),
        dt = 1 / rate;
    const metrics = bands.map((f) => {
        const square = octave(data, rate, f);
        for (let j = 0; j < square.length; j++) square[j] *= square[j];
        const n = Math.max(1, Math.floor(data.length * 0.08)),
            noise = square.slice(-n).reduce((a, b) => a + b, 0) / n,
            block = Math.max(1, Math.round(rate * 0.01));
        let strongest = 0,
            last = 0;
        for (let i = 0; i < square.length; i += block) {
            let s = 0;
            for (let j = i; j < i + block && j < square.length; j++) s += square[j];
            strongest = Math.max(strongest, s / block);
            if (s > noise * block * 3.16) last = i + block;
        }
        const snr = 10 * Math.log10(Math.max(strongest, 1e-30) / Math.max(noise, 1e-30));
        const bins = Math.max(1, Math.round(rate * 0.001)),
            hist = new Float64Array(Math.ceil(last / bins));
        for (let j = 0; j < Math.min(last, square.length); j++)
            hist[Math.floor(j / bins)] += square[j] - noise;
        for (let j = 0; j < hist.length; j++) hist[j] = Math.max(0, hist[j]);
        return { ...descriptors(hist, bins * dt, snr), snr };
    });
    return {
        source: 'Local impulse · paired position',
        t30: metrics.map((r) => r.t30),
        edt: metrics.map((r) => r.edt),
        metrics,
        seconds: samples.length / rate,
        arrival: t0 / rate,
    };
}
