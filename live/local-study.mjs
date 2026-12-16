import { bands } from './atlas/catalog.mjs';
import { caveChannels } from './atlas/surveys.mjs';
import { robustTime } from './spectral-methods.mjs';
import { extra } from './indoor-check.mjs';

const valid = Number.isFinite;
const mean = (xs) => (xs.length ? xs.reduce((u, v) => u + v, 0) / xs.length : null);
export function stats(records, fn) {
    const error = records.map(fn).filter(valid);
    const a = error.map(Math.abs).sort((x, y) => x - y);
    return {
        n: a.length,
        mae: mean(a),
        bias: mean(error),
        p90: a[Math.ceil(0.9 * a.length) - 1] ?? null,
        worst: a.at(-1) ?? null,
    };
}

export function capsuleFolds(channels = caveChannels, outer = extra) {
    // A held capsule donates no data, even at 63 Hz or 8 kHz. The target
    // frequency is excluded from all other capsules simultaneously.
    const rows = channels.flatMap((observations, k) => {
        const train = channels.flatMap((_, i) => (i === k ? [] : [i]));
        const rest = outer.map(([hz, values]) => [hz, mean(train.map((i) => values[i]))]);
        return observations.map((observed, j) => {
            const core = bands.flatMap((hz, h) =>
                h === j ? [] : [[hz, mean(train.map((i) => channels[i][h]))]],
            );
            return {
                capsule: k + 1,
                hz: bands[j],
                observed,
                six: robustTime(core, bands[j]),
                extended: robustTime([...core, ...rest], bands[j]),
            };
        });
    });
    const summarize = (r) => ({
        six: stats(r, (x) => x.six - x.observed),
        extended: stats(r, (x) => x.extended - x.observed),
    });
    return {
        rows,
        all: summarize(rows),
        byHz: bands.map((hz) => ({ hz, ...summarize(rows.filter((r) => r.hz === hz)) })),
    };
}
const methods = ['single', 'pooled', 'aperture'];
const compare = (rows) =>
    Object.fromEntries(methods.map((k) => [k, stats(rows, (r) => r[k] - r.observed)]));
const complete = (r) => valid(r.observed) && methods.every((k) => valid(r[k]));
function scores(rows) {
    const common = rows.filter(complete);
    const paired = rows.filter((r) => valid(r.observed) && valid(r.aperture) && valid(r.pooled));
    return {
        paired: {
            pooled: stats(paired, (r) => r.pooled - r.observed),
            aperture: stats(paired, (r) => r.aperture - r.observed),
        },
        available: rows.filter((r) => valid(r.observed)).length,
        common: compare(common),
        flanks: compare(common.filter((r) => Math.abs(r.degrees) >= 75)),
        centre: compare(common.filter((r) => Math.abs(r.degrees) < 45)),
        improved: common.filter(
            (r) => Math.abs(r.aperture - r.observed) < Math.abs(r.pooled - r.observed),
        ).length,
        all: Object.fromEntries(
            methods.map((k) => [
                k,
                stats(
                    rows.filter((r) => valid(r.observed) && valid(r[k])),
                    (r) => r[k] - r.observed,
                ),
            ]),
        ),
    };
}
export function mapScore(field, old, pooled, aperture) {
    const rows = field.records.map(({ radius, degrees, t20, c80 }, j) => {
        const a = aperture.rows[j],
            p = pooled.rows[j],
            s = old.rows[j];
        if ([s, a, p].some((r) => r.radius !== radius || r.degrees !== degrees))
            throw Error('Receiver mismatch');
        const check = (observed, k) => ({
            observed,
            single: s.transport[k],
            pooled: p[k],
            aperture: a[k],
        });
        return {
            point: j + 1,
            radius,
            degrees,
            t20: check(t20, 't20'),
            c80: check(c80, 'c80'),
            quality: a.quality.map((q) => q.status),
        };
    });
    const metric = (k) => scores(rows.map((r) => ({ ...r[k], degrees: r.degrees })));
    const quality = {};
    for (const status of ['straight', 'irregular', 'partial', 'missing']) {
        const sub = rows.filter((r) => {
            const q = r.quality;
            const label = q.includes('missing')
                ? 'missing'
                : q.includes('irregular')
                  ? 'irregular'
                  : q.includes('partial')
                    ? 'partial'
                    : 'straight';
            return label === status;
        });
        quality[status] = {
            n: sub.length,
            score: stats(
                sub.filter((r) => valid(r.t20.observed) && valid(r.t20.aperture)),
                (r) => r.t20.aperture - r.t20.observed,
            ),
        };
    }
    const worstOrder = (k) =>
        rows
            .filter((r) => valid(r.t20.observed) && valid(r.t20[k]))
            .sort((u, v) => Math.abs(v.t20[k] - v.t20.observed) - Math.abs(u.t20[k] - u.t20.observed))
            .map((r) => r.point);
    return {
        t20: metric('t20'),
        c80: metric('c80'),
        quality,
        rows,
        oldWorst: worstOrder('pooled').slice(0, 10),
        worst: worstOrder('aperture').slice(0, 10),
    };
}

// Large Sanctuary theatre only. PDF p. 3, 6600 px long edge, crop
// x=916 y=2880 w=1115 h=812. One visibly fused observation in A1.
// Symbols are grouped by distance rank with no pairing by T30.
export const symbols = {
    A1: [
        [
            [400, 240],
            [402, 231],
            [404, 179],
        ],
        [
            [482, 231],
            [485, 249],
        ],
        [
            [561, 216],
            [564, 263],
            [570, 267],
        ],
        [
            [714, 237],
            [726, 344],
            [736, 313],
        ],
        [
            [808, 297],
            [810, 266],
            [815, 238],
        ],
    ],
    A2: [
        [
            [389, 296],
            [455, 273],
            [469, 344],
        ],
        [
            [525, 375],
            [529, 246],
            [531, 342],
        ],
        [
            [598, 362],
            [608, 344],
            [672, 340],
        ],
        [
            [697, 261],
            [759, 253],
            [770, 251],
        ],
        [
            [831, 324],
            [840, 232],
            [919, 123],
        ],
    ],
};
export function arcScore(receivers, source) {
    const select = receivers.filter((r) => r.source === source).sort((u, v) => u.distance - v.distance);
    const rows = symbols[source].map((group, i) => {
        const model = select.slice(i * 3, i * 3 + 3);
        const measurements = group.map(([x, y]) => ({
            distance: ((x - 150) * 80) / 845,
            t30: ((636 - y) * 2) / 593,
        }));
        const avg = (k) => {
            const v = model.map((r) => r[k].t30);
            return v.every(valid) ? mean(v) : null;
        };
        return {
            group: i + 1,
            points: model.map((r) => r.sector + r.row),
            count: group.length,
            measuredDistance: mean(measurements.map((r) => r.distance)),
            modelDistance: mean(model.map((r) => r.distance)),
            observed: mean(measurements.map((r) => r.t30)),
            single: avg('single'),
            pooled: avg('pooled'),
            aperture: avg('aperture'),
        };
    });
    const common = rows.filter(complete);
    return {
        rows,
        n: select.length,
        symbols: symbols[source].flat().length,
        common: compare(common),
        distanceBias: mean(rows.map((r) => r.measuredDistance - r.modelDistance)),
        direct: rows.filter((v) => valid(v.aperture)).length,
    };
}
export function repeat(receivers, observed, k) {
    const rows = receivers.map((r, j) => ({
        id: r.receiver ?? j + 1,
        observed: observed[j],
        single: r.single[k],
        pooled: r.pooled[k],
        aperture: r.aperture[k],
    }));
    return { rows, common: compare(rows.filter(complete)) };
}
