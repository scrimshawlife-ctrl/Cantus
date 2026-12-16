// Retrospective diagnostics. None of these functions loads a profile into Cantus.
import { build } from './atlas/buildings.mjs';
import { bands } from './atlas/catalog.mjs';
import { probes, simulatePairs, summary } from './atlas/probes.mjs';
import { channel, coefficients } from './atlas/decay.mjs';
import { trace, air } from './atlas/paths.mjs';
import sealed from '../docs/validation/patras-predictions.json' with { type: 'json' };
import field from '../docs/validation/patras.json' with { type: 'json' };
import external from '../docs/validation/external.json' with { type: 'json' };

const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const mae = (xs) => mean(xs.filter(Number.isFinite).map(Math.abs));
export function outdoorStudy() {
    const pairs = sealed.predictions.map((p) => {
        const m =
            sealed.training.find((x) => x.receiver === p.receiver) ??
            field.pairs.find((x) => x.receiver === p.receiver).measured;
        return {
            receiver: p.receiver,
            training: p.training,
            observed: m.c80,
            raw: p.raw.c80,
            adjusted: p.adjusted.c80,
            d50: m.d50,
            t20: m.t20,
            adjustedT20: p.adjusted.t20,
            adjustedD50: p.adjusted.d50,
        };
    });
    return {
        hash: field.lock,
        scale: sealed.scale,
        baseline: sealed.baseline,
        pairs,
        scores: field.scores,
        external: external.scores,
        rees: external.rees,
    };
}

// Hold out a whole frequency. Derive one effective multiplier per other
// frequency and fit log(multiplier) against log2(frequency) on usable bands.
// Censored roots never enter the regression. A separate unconstrained model
// of the held-out frequency supplies the reference prediction.
export function spectralStudy(g, survey) {
    const metric = survey.metric === 'rt' ? 't30' : survey.metric;
    const models = simulatePairs(g, probes(g.c.id));
    const value = (i, x) => {
        const ys = models.map(({ route, a, b }) => channel(g, route, a, b, i, x, false)[metric]);
        return ys.every(Number.isFinite) ? mean(ys) : null;
    };
    const y = survey.measurements[survey.metric];
    const roots = y.map((v, i) => {
        if (v == null) return null;
        // A very short decay can fail the slope screen at the far
        // end of the search. Start at unity, stopping at the first
        // valid bracket rather than discarding a solvable frequency.
        let lo = 1,
            hi = 1;
        const unit = value(i, 1);
        if (unit === null) return null;
        if (unit > v) {
            for (const x of [1.25, 1.5, 2, 3, 4]) {
                const b = value(i, x);
                if (b !== null && b <= v) {
                    hi = x;
                    break;
                }
            }
        } else if (unit < v) {
            for (const x of [0.85, 0.7, 0.5, 0.35]) {
                const a = value(i, x);
                if (a !== null && a >= v) {
                    lo = x;
                    break;
                }
            }
        } else return 1;
        if (lo === hi) return null;
        for (let j = 0; j < 14; j++) {
            const x = Math.sqrt(lo * hi),
                r = value(i, x);
            if (r === null) return null;
            if (r > v) lo = x;
            else hi = x;
        }
        const x = Math.sqrt(lo * hi);
        const check = value(i, x);
        return check !== null && Math.abs(check - v) < 0.01 ? x : null;
    });
    const folds = y.flatMap((observed, i) => {
        if (observed === null) return [];
        const train = roots.flatMap((v, j) => (v === null || i === j ? [] : [j]));
        const raw = value(i, 1);
        let scale = null,
            predicted = null;
        if (train.length >= 3) {
            const x = mean(train),
                z = mean(train.map((j) => Math.log(roots[j])));
            const slope =
                mean(train.map((j) => (j - x) * (Math.log(roots[j]) - z))) /
                mean(train.map((j) => (j - x) ** 2));
            scale = Math.min(4, Math.max(0.35, Math.exp(z + (i - x) * slope)));
            predicted = value(i, scale);
        }
        return [
            {
                hz: bands[i],
                observed,
                raw,
                train: train.map((j) => bands[j]),
                scale,
                predicted,
                delta: predicted === null ? null : predicted - observed,
            },
        ];
    });
    const eligible = folds.filter((r) => r.raw !== null && r.predicted !== null);
    return {
        roots,
        folds,
        n: eligible.length,
        mae: mae(eligible.map((r) => r.delta)),
        rawMae: mae(eligible.map((r) => r.raw - r.observed)),
    };
}

// Independent simulation reference (not field observations). Compare the
// same F2 layout in two occupancy states, then separately score the older
// approximate RT trace in the twelve original RC3 probe pairs.
export function romeStudy(g, survey, spectral) {
    const raw = simulatePairs(g, probes('rome').slice(0, 12));
    const targets = survey.measurements.rt;
    const anchors = [1, 4],
        [low, high] = anchors.map((i) => spectral.roots[i]);
    if (!low || !high) throw Error('Pantheon anchors unresolved');
    const scales = bands.map((_, i) =>
        Math.min(4, Math.max(0.35, low * (high / low) ** ((Math.max(i, 1) - 1) / 3))),
    );
    const center = raw.map(({ route, a, b }) =>
        scales.map((scale, i) => channel(g, route, a, b, i, scale, false).t30),
    );
    const average = (rows, i) => mean(rows.map((r) => r[i]));
    const before = bands.map((_, i) => summary(raw, 't30', i).mean);
    const after = bands.map((_, i) => average(center, i));
    const rc3 = [34.9669909, 28.5848482, 20.2124949, 14.4394396, 9.3217688, 4.4785823];
    const other = [2, 3, 5];
    const scores = (v) => ({
        mae: mae(v.slice(1).map((x, j) => x - targets[j + 1])),
        other: mae(other.map((i) => v[i] - targets[i])),
    });
    // Fig. 6 T30 estimates, manual graph readings, roughly 0.2 s precision.
    const catt = [
        [17.1, 15.5, 12.5, 9.9, 7.4, 4],
        [13.6, 10, 6.5, 4.4, 3.6, 2.5],
    ].map((source, visitors) => {
        const scene = build({ id: 'rome', mode: 'custom', door: 0, visitors }, false);
        const m = simulatePairs(scene, probes('rome').slice(12));
        const sim = bands.map((_, i) => summary(m, 't30', i).mean);
        return { source, sim, visitors, mae: mae(sim.map((v, i) => v - source[i])) };
    });
    return {
        rc3,
        recess: g.recess,
        volume: g.cells[0].volume,
        catt,
        anchors,
        old: scores(rc3),
        current: scores(before),
        profile: scores(after),
        fit: {
            kind: 'curve',
            id: 'rome',
            mode: 'reference',
            scales,
            before,
            after,
            target: targets,
            diffuse: bands.map(() => 1),
        },
    };
}
const variants = {
    rome: [
        ['Mesh area only', { recess: 'mesh' }],
        ['Visitor coverage 25%', { visitors: 0.25 }],
        ['Visitor coverage 100%', { visitors: 1 }],
        ['Closed doors', { mode: 'custom', door: 0 }],
        ['Half open', { mode: 'custom', door: 0.5 }],
        ['Warm and humid', { temp: 28, rh: 80 }],
        ['Cool and dry', { temp: 12, rh: 35 }],
        ['8.3 m oculus', { mode: 'custom', opening: 8.3 / 8.9 }],
    ],
    kanheri: [
        [
            'Gazetteer section',
            {
                mode: 'custom',
                width: ((39 + 10 / 12) * 0.3048) / 12.15,
                rise: ((37 + 7 / 12) * 0.3048 - 6.4) / 4.16,
            },
            86 * 0.3048,
        ],
        ['86½ ft length', {}, 86.5 * 0.3048],
        ['6.7 m stupa', { stupa: 'tall' }],
        ['Timber ribs', { mode: 'hypothesis' }],
    ],
    karnak: [['Partial roof', { mode: 'hypothesis' }]],
    athens: [['Roof removed', { mode: 'hypothesis' }]],
    nara: [['Hall sealed', { mode: 'hypothesis' }]],
};

export function sensitivity(id) {
    const pairs = probes(id);
    const variantsAtSite = [
        ['Reference', {}],
        ...variants[id],
        ['Loss × 0.8', { absorption: 0.8 }],
        ['Loss × 1.2', { absorption: 1.2 }],
    ];
    return variantsAtSite.map(([label, params, length]) => {
        const g = build({ id, ...params }, false, length);
        const models = simulatePairs(g, pairs);
        const cf = coefficients(g, 2),
            atm = air(g.c);
        const { loss, escaped, residual } = trace(g, pairs[0].S, 2048, 12);
        const byPair = models.map(({ route, response }) => ({
            direct: route.visible,
            t10: response[2].t10,
            t20: response[2].t20,
            t30: response[2].t30,
            c80: response[2].c80,
            d50: response[2].d50,
        }));
        return {
            label,
            air: {
                temp: g.c.temp,
                rh: g.c.rh,
                dbPerMetre: atm.db,
                airOnlySeconds: atm.db.map((v) => 60 / (v * atm.speed)),
            },
            highT30: summary(models, 't30', 5),
            areas: cf.areas,
            volumes: cf.V,
            escape: escaped[2],
            loss: loss[2],
            residual: residual[2],
            byPair,
            ...Object.fromEntries(
                ['t10', 't20', 't30', 'c80', 'd50'].map((k) => [k, summary(models, k, 2)]),
            ),
        };
    });
}
