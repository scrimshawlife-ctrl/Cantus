import { build } from './atlas/buildings.mjs';
import { bands } from './atlas/catalog.mjs';
import { probes, simulatePairs } from './atlas/probes.mjs';
import { channel, descriptors } from './atlas/decay.mjs';
import { surveys } from './atlas/surveys.mjs';
import { lowerSpectrum, quadraticT30, robustTime } from './spectral-methods.mjs';
import previous from '../docs/validation/surveys.json' with { type: 'json' };
const mean = (xs) => xs.reduce((s, v) => s + v, 0) / xs.length;
const mae = (xs) => mean(xs.map(Math.abs));

// The fitted loss is an effective diffuse correction, not the absorption of
// any single material. Retain the same doors, early images, atmospheric law
// and receiver weights in all inversions. No fallback when a slope fails.
export function indoor(id) {
    const g = build({ id }, false);
    const pairs = probes(id);
    const models = simulatePairs(g, id === 'rome' ? pairs.slice(0, 12) : pairs);
    const metric = id === 'rome' ? 't30' : 't10';
    const run = (i, x) => models.map(({ route, a, b }) => channel(g, route, a, b, i, x, false));
    const value = (i, x) => {
        const y = run(i, x).map((m) => m[metric]);
        return y.every(Number.isFinite) ? mean(y) : null;
    };
    function invert(i, target) {
        let lo = 1,
            hi = 1;
        const raw = value(i, 1);
        if (raw === null) throw Error('Missing unmodified decay');
        for (const scale of raw > target
            ? [1.25, 1.5, 2, 3, 4, 5, 6]
            : [0.8, 0.6, 0.4, 0.3, 0.2, 0.16]) {
            const v = value(i, scale);
            if (v === null) continue;
            if ((v - target) * (raw - target) <= 0) {
                lo = Math.min(scale, 1);
                hi = Math.max(scale, 1);
                break;
            }
        }
        if (lo === hi) throw Error('Unreachable decay ' + id + ' ' + bands[i] + ' ' + target);
        for (let j = 0; j < 15; j++) {
            const x = Math.sqrt(lo * hi),
                v = value(i, x);
            if (v === null) throw Error('Unresolved decay during inversion');
            if (v > target) lo = x;
            else hi = x;
        }
        const scale = Math.sqrt(lo * hi),
            after = value(i, scale);
        if (after === null || Math.abs(after - target) > 0.01)
            throw Error('Failed to reproduce target');
        return { scale, after };
    }
    function profile(target) {
        const corrections = target.map((t, i) =>
            t === null ? { scale: 1, after: value(i, 1) } : invert(i, t),
        );
        return {
            id,
            metric,
            mode: 'reference',
            kind: 'spectrum',
            target,
            before: bands.map((_, i) => value(i, 1)),
            scales: corrections.map((q) => q.scale),
            after: corrections.map((q) => q.after),
            diffuse: bands.map(() => 1),
        };
    }
    return { run, profile, n: models.length };
}

// Separate implementation of the high-band detector, integrating decaying
// energy numerically with 4 ms steps and a denser frequency mesh.
export function integratedT30(hz, a, b, n = 192) {
    const step = 0.004;
    const energy = new Float64Array(6000);
    for (let j = 0; j < n; j++) {
        const f = hz * 2 ** ((j + 0.5) / n - 0.5);
        const u = Math.exp(-step * (a + b * (f / 1000) ** 2));
        let v = 1 / n;
        for (let k = 0; k < energy.length; k++) {
            energy[k] += v;
            v *= u;
        }
    }
    return descriptors(energy, step).t30;
}
export function pantheon() {
    const observed = surveys.rome.measurements.rt;
    const training = observed.slice(1, 5);
    const { a, b } = lowerSpectrum(training);
    const predict = (f) => quadraticT30(f, a, b);
    const model = indoor('rome');
    const fit = model.profile(bands.map(predict));
    const guard = 6600;
    const corners = [];
    for (let j = 0; j < 16; j++) {
        const q = lowerSpectrum(training.map((t, i) => t + ((j >> i) & 1 ? 0.3 : -0.3)));
        if (q.b >= 0) corners.push(quadraticT30(4000, q.a, q.b));
    }
    // Test the same reduction on both separate CATT scenarios. This is a
    // numerical stress test, not a measurement at the historical occupancy.
    const catt = previous.rome.romeStudy.catt.map(({ visitors, source, sim }) => {
        const q = lowerSpectrum(source.slice(1, 5));
        return {
            visitors,
            reference: source[5],
            materials: sim[5],
            reduced: quadraticT30(4000, q.a, q.b),
        };
    });
    const rc4 = previous.rome.romeStudy.fit.after;
    const score = (y) => mae(y.slice(1).map((v, i) => v - observed[i + 1]));
    return {
        observed,
        catt,
        trainingHz: bands.slice(1, 5),
        a,
        b,
        fit,
        n: model.n,
        old: rc4[5],
        mae: score(fit.after),
        oldMae: score(rc4),
        predicted: predict(4000),
        integrated: integratedT30(4000, a, b),
        center: (6 * Math.LN10) / (a + b * 16),
        endpoint: { hz: guard, observed: 4.95, predicted: predict(guard) },
        corners: {
            low: Math.min(...corners),
            high: Math.max(...corners),
            feasible: corners.length,
            tried: 16,
        },
    };
}

// Table 3, original A-format capsule readings at the two adjacent octaves.
// The incompletely tabulated 31.5 Hz band and the more distant 16 kHz band
// are not counted. These are additional bands, not independent microphones.
export const extra = [
    [63, [10.68, 9.76, 10.46, 10.17]],
    [8000, [0.367, 0.51, 0.405, 0.413]],
];
export function caveFolds(y, extended = false) {
    return bands.map((hz, i) => {
        const train = bands.flatMap((f, j) => (i === j ? [] : [[f, y[j]]]));
        if (extended) train.push(...extra.map(([h, x]) => [h, mean(x)]));
        return { hz, train: train.map((x) => x[0]), predicted: robustTime(train, hz), observed: y[i] };
    });
}
export function cave() {
    const { t10, edt, d50 } = surveys.kanheri.measurements;
    const model = indoor('kanheri');
    const fold = (extended) => {
        const rows = caveFolds(t10, extended);
        return { rows, mae: mae(rows.map((r) => r.predicted - r.observed)) };
    };
    const six = fold(false),
        expanded = fold(true);
    // Cross-fitted profile. Each individual octave omits its own T10.
    const fit = model.profile(expanded.rows.map((x) => x.predicted));
    const other = {};
    for (const [k, y] of Object.entries({ edt, d50 })) {
        const errors = (scales) =>
            scales.map((x, i) => {
                const ys = model.run(i, x).map((r) => r[k]);
                if (!ys.every(Number.isFinite)) return null;
                return mean(ys) - y[i];
            });
        const before = errors(bands.map(() => 1)),
            after = errors(fit.scales);
        const common = bands.map((_, i) => i).filter((i) => before[i] !== null && after[i] !== null);
        const score = (xs) => (common.length ? mae(common.map((i) => xs[i])) : null);
        other[k] = { before, after, n: common.length, raw: score(before), profile: score(after) };
    }
    const outer = extra.map(([hz, x]) => ({
        hz,
        observed: mean(x),
        predicted: robustTime(
            bands.map((f, i) => [f, t10[i]]),
            hz,
        ),
    }));
    return {
        n: model.n,
        six,
        expanded,
        outer,
        other,
        fit,
        mae: mae(fit.after.map((x, i) => x - t10[i])),
        old: previous.kanheri.spectral.mae,
        raw: previous.kanheri.spectral.rawMae,
    };
}
