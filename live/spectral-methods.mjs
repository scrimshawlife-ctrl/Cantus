// A reduced model for unresolved *total* decay, never for the atmosphere
// alone. Sum squared pressure over a pink octave before reverse integration.
// EDC(t) = sum(exp(-rate * t) / rate). T30 regresses dB on time.
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
export function trend(x, y) {
    const u = mean(x),
        v = mean(y);
    const b = mean(x.map((t, i) => (t - u) * (y[i] - v))) / mean(x.map((t) => (t - u) ** 2));
    return [v - b * u, b];
}
export function quadraticT30(hz, a, b, samples = 48) {
    const rates = Array.from(
        { length: samples },
        (_, i) => a + b * ((hz / 1000) * 2 ** ((i + 0.5) / samples - 0.5)) ** 2,
    );
    if (!rates.every((r) => r > 0)) throw Error('Nondecaying spectrum');
    const edc = (t) => mean(rates.map((r) => Math.exp(-r * t) / r));
    const norm = edc(0),
        db = (t) => 10 * Math.log10(edc(t) / norm);
    const time = (target) => {
        let lo = 0,
            hi = 10 / Math.min(...rates);
        for (let i = 0; i < 32; i++) {
            const mid = (lo + hi) * 0.5;
            if (db(mid) > target) lo = mid;
            else hi = mid;
        }
        return (lo + hi) * 0.5;
    };
    const begin = time(-5),
        end = time(-35);
    const ts = Array.from({ length: 129 }, (_, j) => begin + ((end - begin) * j) / 128);
    return -60 / trend(ts, ts.map(db))[1];
}
// Minimise errors in decay rate, changing just two parameters. Estimate
// them exclusively from the four lower readings.
export function lowerSpectrum(values) {
    const x = [250, 500, 1000, 2000];
    const y = values.map((t) => (6 * Math.LN10) / t);
    if (y.length !== 4 || y.some((v) => !(v > 0))) throw Error('Expected four positive lower readings');
    let [a, b] = trend(
        x.map((h) => (h / 1000) ** 2),
        y,
    );
    const evaluate = (a, b) => x.map((h) => (6 * Math.LN10) / quadraticT30(h, a, b));
    for (let n = 0; n < 6; n++) {
        const r = evaluate(a, b),
            da = evaluate(a + 1e-5, b),
            db = evaluate(a, b + 1e-5);
        const A = da.map((v, i) => (v - r[i]) * 1e5),
            B = db.map((v, i) => (v - r[i]) * 1e5);
        const d = y.map((v, i) => v - r[i]);
        const dot = (v, w) => mean(v.map((t, i) => t * w[i]));
        const aa = dot(A, A),
            ab = dot(A, B),
            bb = dot(B, B),
            ad = dot(A, d),
            bd = dot(B, d);
        const det = aa * bb - ab * ab;
        a += (ad * bb - bd * ab) / det;
        b += (bd * aa - ad * ab) / det;
    }
    return { a, b };
}

function median(values) {
    const x = values.slice().sort((a, b) => a - b);
    return (x[(x.length - 1) >> 1] + x[x.length >> 1]) / 2;
}

// Siegel repeated median. Each distinct frequency gets one vote regardless of
// channel count. Estimate intercept after slope. The extended endpoints use
// actual nominal frequencies, including 63 Hz.
export function robustTime(pairs, frequency) {
    if (
        pairs.length < 3 ||
        new Set(pairs.map((p) => p[0])).size !== pairs.length ||
        pairs.some((p) => p.some((v) => !Number.isFinite(v) || v <= 0))
    )
        throw Error('Need distinct positive bands');
    const points = pairs.map(([f, t]) => [Math.log(f), Math.log(t)]);
    const slope = median(
        points.map(([x, y], i) =>
            median(points.flatMap(([u, v], j) => (i === j ? [] : [(v - y) / (u - x)]))),
        ),
    );
    return Math.exp(median(points.map(([x, y]) => y - slope * x)) + slope * Math.log(frequency));
}

// Group the entire ring or an absolute-angle sector across both sides of
// the theatre. No coordinate is allowed to donate its own measurement.
export const sector = (degrees) => Math.min(5, Math.floor(Math.abs(degrees) / 18));
export function interpolateSeat(records, target, hold = 'ring') {
    const nearest = records
        .flatMap(({ radius, degrees, t20 }) => {
            if (
                !Number.isFinite(t20) ||
                (hold === 'ring' && radius === target.radius) ||
                (hold === 'sector' && sector(degrees) === sector(target.degrees))
            )
                return [];
            const radians = ((degrees - target.degrees) * Math.PI) / 180;
            const r2 =
                (radius - target.radius) ** 2 + 2 * radius * target.radius * (1 - Math.cos(radians));
            return [{ r2, t20 }];
        })
        .sort((a, b) => a.r2 - b.r2)
        .slice(0, 4);
    if (!nearest.length) return null;
    return (
        mean(nearest.map((p) => p.t20 / Math.max(0.25, p.r2))) /
        mean(nearest.map((p) => 1 / Math.max(0.25, p.r2)))
    );
}

// Broad trends in the reverberant field, independent of either measured
// map. Range from orchestra and proximity to the opposing wings. Fit to
// resolved simulated samples only. Use signed angles for displaced sources.
export function spatialTrend(records, target) {
    const basis = ({ radius, degrees }) => {
        const a = (degrees * Math.PI) / 180;
        return [1, (radius - 35) / 20, Math.cos(a), Math.sin(a)];
    };
    const mat = Array.from({ length: 4 }, () => new Float64Array(5));
    for (const r of records) {
        if (!Number.isFinite(r.t20)) continue;
        const x = basis(r);
        for (let i = 0; i < 4; i++) {
            for (let j = 0; j < 4; j++) mat[i][j] += x[i] * x[j];
            mat[i][4] += x[i] * r.t20;
        }
    }
    for (let i = 0; i < 4; i++) {
        const d = mat[i][i];
        if (d < 1e-10) return null;
        for (let j = i; j <= 4; j++) mat[i][j] /= d;
        for (let k = 0; k < 4; k++)
            if (k !== i) {
                const q = mat[k][i];
                for (let j = i; j <= 4; j++) mat[k][j] -= q * mat[i][j];
            }
    }
    return basis(target).reduce((a, x, i) => a + x * mat[i][4], 0);
}
