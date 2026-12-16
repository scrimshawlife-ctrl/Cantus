import { pantheonPairs } from './pantheon.mjs';
import { bands } from './catalog.mjs';
import { channel, evaluate } from './decay.mjs';
import { paths } from './paths.mjs';
import { patrasPairs, level, theatreLayout, mapGrid } from './epidaurus.mjs';
export function mapPairs(campaign) {
    return mapGrid().map(({ radius, degrees }, i) => {
        const a = (degrees * Math.PI) / 180;
        return {
            seat: i + 1,
            radius,
            degrees,
            S: campaign === 's2' ? [-5.75, 1.5, 3.55] : [0, 1.5, 0],
            L: [radius * Math.sin(a), level(theatreLayout, radius) + 0.8, -radius * Math.cos(a)],
        };
    });
}
const pair = (s, l, sh = 1.5, lh = 1.5) => ({ S: [s[0], sh, s[1]], L: [l[0], lh, l[1]] });
const cross = (sources, listeners, sh, lh) =>
    sources.flatMap((s) => listeners.map((l) => pair(s, l, sh, lh)));
const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
const valid = (a) => a.filter(Number.isFinite);
export function probes(id, outdoor = 'transport', campaign = 'patras') {
    switch (id) {
        case 'epidaurus':
            return campaign === 'patras'
                ? patrasPairs(1.2, false, outdoor !== 'rc3')
                : mapPairs(campaign);
        case 'pattadakal':
            return cross(
                [
                    [0, 4.9],
                    [0, -5.2],
                    [0, -10.1],
                ],
                [
                    [0, 3.2],
                    [-1, 1.5],
                    [1, 0],
                    [-3.45, -0.4],
                    [3.4, 1],
                    [-3.6, 3.7],
                    [3.8, -3.6],
                    [0, -2.6],
                    [0.15, -7.3],
                    [3.9, -12],
                    [-3.8, -12.4],
                    [1, -13],
                ],
            );
        case 'hampi':
            return cross(
                [
                    [0, 5.7],
                    [0, -5.7],
                    [3, 0],
                    [0, -11.2],
                ],
                [
                    [0, 3.7],
                    [3.35, 3.4],
                    [-3.5, 2.7],
                    [0, 0.6],
                    [-1, -3.7],
                    [3.5, -3.8],
                    [0, -8],
                    [0.6, -13.9],
                ],
            ).filter(({ S, L }) => Math.hypot(S[0] - L[0], S[2] - L[2]) > 2.4);
        case 'kanheri': {
            const points = [
                [0, 1],
                [0, 5],
                [0, 9],
                [-5.27, 1],
                [5.27, 1],
                [-5.27, 7],
                [5.27, 7],
                [0, -10.12],
            ];
            return [1.5, 1.2].flatMap((height) => cross([[0, -3.42]], points, 1.5, height));
        }
        case 'karnak':
        case 'athens':
        case 'nara': {
            const stations = {
                karnak: [
                    [0, 24.2],
                    [0, -4],
                    [32.3, 2.8],
                ],
                athens: [
                    [0, 31],
                    [0, 16],
                    [11.7344, 14],
                ],
                nara: [
                    [0, 15.9],
                    [10.78, 10],
                    [10.78, 2],
                ],
            }[id];
            return stations.flatMap((s) =>
                cross(
                    [s],
                    stations.filter((l) => l !== s),
                    1.5,
                    1.5,
                ),
            );
        }
        case 'rome':
            return cross(
                [
                    [0, -14],
                    [0, 10],
                ],
                [
                    [0, 0],
                    [6, -4],
                    [10, 6],
                    [-13, 1],
                    [-5, 11],
                    [1, 15],
                ],
                1.5,
                1.2,
            ).concat(pantheonPairs());
        case 'cordoba':
            return cross(
                [[-26.95, -50.5]],
                [
                    [4, -33],
                    [-26.95, -33],
                    [-40.4, -33],
                    [-47, -33],
                    [-26.95, -22],
                    [-26.95, -10],
                    [-26.95, 3.2],
                    [-26.95, 30],
                ],
                1.6,
                1.2,
            );
        case 'istanbul':
            return cross(
                [
                    [0, -17.2],
                    [24.5, -25.5],
                ],
                [
                    [0, 0],
                    [0, 16.1],
                    [24.5, 0],
                    [0, -10.5],
                    [24.5, 25],
                    [-24, 21],
                ],
                1.5,
                1.2,
            );
        case 'paris': {
            const src = [
                [0, 15],
                [0, 3],
                [0, -14],
                [-18, 0],
            ];
            return [
                ...cross(
                    src,
                    [
                        [0, 31],
                        [0, 47],
                        [-12, 46],
                        [12, 18],
                        [-10, -23],
                        [10, -32],
                        [0, -29],
                        [0, -8],
                    ],
                    1.5,
                    1.5,
                ),
                ...cross(
                    src,
                    [
                        [-3, 6],
                        [3, 11],
                        [3, 18],
                        [-3, 26],
                        [3, 35],
                        [-3, 44],
                    ],
                    1.5,
                    7,
                ),
            ];
        }
        default:
            return [];
    }
}
export function simulatePairs(g, pairs) {
    return pairs.map(({ S, L }) => {
        if (!g.walkable(S[0], S[2], 0.06) || !g.walkable(L[0], L[2], 0.06))
            throw Error(g.c.id + ' obstructed probe ' + JSON.stringify({ S, L }));
        const { a, b, route, response } = evaluate(g, { x: L[0], y: L[1], z: L[2] }, null, false, S);
        return { S, L, a, b, route, response };
    });
}
export function summary(models, metric, index) {
    const vals = valid(models.map((p) => p.response[index][metric]));
    return {
        mean: mean(vals),
        min: vals.length ? Math.min(...vals) : null,
        max: vals.length ? Math.max(...vals) : null,
        valid: vals.length,
    };
}
export function comparison(g, survey) {
    const pairs = probes(g.c.id),
        raw = simulatePairs(g, pairs);
    const metric = survey.metric === 'rt' ? 't30' : survey.metric;
    const eligible = metric === 't20' || survey.metric === 't30';
    const train = eligible ? [1, 4] : [];
    const target = survey.measurements[survey.metric];
    function loss(i) {
        const y = target[i];
        let lo = 0.35,
            hi = 4,
            err = Infinity,
            best = 1;
        for (let j = 0; j < 13; j++) {
            const x = j ? Math.sqrt(lo * hi) : 1;
            const estimates = raw.map(
                ({ route, a, b }) => channel(g, route, a, b, i, x, false)[metric],
            );
            const v = mean(valid(estimates));
            if (v !== null && valid(estimates).length === pairs.length && Math.abs(v - y) < err) {
                err = Math.abs(v - y);
                best = x;
            }
            if (v === null || v > y) lo = x;
            else hi = x;
        }
        return best;
    }
    const factors = train.map(loss);
    const scales = eligible
        ? bands.map((_, i) => {
              const t = Math.min(1, Math.max(0, (i - 1) / 3));
              return factors[0] ** (1 - t) * factors[1] ** t;
          })
        : null;
    const adjusted = scales
        ? raw.map(({ a, b, route }) => ({
              response: scales.map((scale, i) => channel(g, route, a, b, i, scale, false)),
          }))
        : null;
    const series = {};
    for (const [key, data] of Object.entries(survey.measurements)) {
        const m = key === 'rt' ? 't30' : key;
        series[key] = data.map((value, i) => {
            const item = summary(raw, m, i);
            const post = adjusted ? summary(adjusted, m, i) : null;
            return {
                hz: bands[i],
                observed: value,
                raw: item.mean,
                valid: item.valid,
                range: [item.min, item.max],
                profile: post?.mean ?? null,
                profileValid: post?.valid ?? null,
                role:
                    value == null
                        ? 'unreported'
                        : key !== survey.metric
                          ? 'secondary'
                          : !eligible
                            ? 'context'
                            : train.includes(i)
                              ? 'fit'
                              : 'other band',
            };
        });
    }
    const fit = scales
        ? {
              id: g.c.id,
              mode: g.c.mode,
              scales,
              kind: 'survey',
              target,
              before: series[survey.metric].map((q) => q.raw),
              after: series[survey.metric].map((q) => q.profile),
              diffuse: bands.map(() => 1),
          }
        : null;
    const rows = series[survey.metric].filter((v) => v.role === 'other band');
    const error = (k) =>
        rows.length && rows.every((v) => Number.isFinite(v[k]))
            ? mean(rows.map((v) => Math.abs(v[k] - v.observed)))
            : null;
    const out = { pairs, series, fit, rawMae: error('raw'), profileMae: error('profile') };
    if (g.c.id === 'istanbul') {
        // Table II field single-slope values. Compare with model T30 as a proxy.
        out.positions = [
            [0, 1, 9.6],
            [1, 1, 9.8],
            [2, 1, 9.78],
            [6, 1, 9.8],
            [7, 1, 9.71],
            [0, 3, 7.9],
            [1, 3, 8.25],
            [6, 3, 8.1],
            [7, 3, 7.93],
        ].map(([i, j, observed]) => ({
            label: 'S' + (i < 6 ? 1 : 2) + ' P' + [171, 8, 160][i % 6] + ' · ' + bands[j] + ' Hz',
            observed,
            raw: raw[i].response[j].t30,
            profile: adjusted[i].response[j].t30,
            unit: 's',
        }));
    }
    return out;
}
export function theatre(g, count = 16384) {
    g.rayCount = count;
    const { r, step, gap } = g.seating,
        S = [0, 1.5, 0];
    const receivers = [];
    for (const degrees of [-96, -71, -45, -15, 15, 45, 71, 96])
        for (const row of [2, 12, 25, 36, 43, 52]) {
            const t = (degrees * Math.PI) / 180,
                d = r + step * (row + 0.54) + (row >= 34 ? gap : 0),
                x = d * Math.sin(t),
                z = -d * Math.cos(t);
            const y = g.ground(x, z) + 0.8;
            const { response, route } = evaluate(g, { x, y, z }, null, false, S);
            function score(key, indices) {
                const values = indices.map((i) => response[i][key]);
                return values.every(Number.isFinite) ? mean(values) : null;
            }
            receivers.push({
                degrees,
                row: row + 1,
                L: [x, y, z],
                direct: route.visible,
                t20: score('t20', [2, 3]),
                c80: score('c80', [2, 3, 4]),
            });
        }
    const summarize = (key, filter = () => true) => {
        const vals = valid(receivers.filter(filter).map((v) => v[key]));
        return { mean: mean(vals), valid: vals.length };
    };
    const nearFar = [2, 45].map((row) => {
        const d = r + (row + 0.5) * step + (row >= 34 ? gap : 0),
            t = (3 * Math.PI) / 180,
            x = d * Math.sin(t),
            z = -d * Math.cos(t),
            y = g.ground(x, z) + 0.8;
        const path = paths(g, S, [x, y, z], { order: 1 });
        const event = path.events.find(
            (e) => e.hit && Math.abs(e.hit[1]) < 0.001 && e.type === 'floor',
        );
        return {
            label: row === 2 ? 'Orchestra · near' : 'Orchestra · far',
            unit: 'ms',
            predicted: event ? (1000 * (event.length - path.direct)) / path.speed : null,
            observed: row === 2 ? 1.7 : 3.75,
            role: row === 2 ? 'approximate' : '3.5–4.0 ms',
        };
    });
    const mid = summarize('t20'),
        clarity = summarize('c80');
    return {
        rays: count,
        receivers,
        rows: [
            ...nearFar,
            {
                label: 'S1 T20',
                predicted: mid.mean,
                observed: 1.3,
                unit: 's',
                role: mid.valid + ' / 48 resolved',
            },
            {
                label: 'C80 context',
                predicted: clarity.mean,
                observed: 11.5,
                unit: 'dB',
                role: clarity.valid + ' / 48 resolved',
            },
        ],
        flank: summarize('t20', (r) => Math.abs(r.degrees) === 96),
        centre: summarize('t20', (r) => Math.abs(r.degrees) === 15),
    };
}
