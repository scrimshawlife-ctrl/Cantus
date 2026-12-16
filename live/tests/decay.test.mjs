import test from 'node:test';
import assert from 'node:assert/strict';
import study from '../../docs/validation/decay.json' with { type: 'json' };
import rendered from '../../docs/validation/decay-render.json' with { type: 'json' };
import s1 from '../../docs/validation/eindhoven.json' with { type: 'json' };
import s2 from '../../docs/validation/offset.json' with { type: 'json' };
import pool1 from '../../docs/validation/s1-pooled.json' with { type: 'json' };
import pool2 from '../../docs/validation/s2-pooled.json' with { type: 'json' };
import {
    trend,
    quadraticT30,
    lowerSpectrum,
    robustTime,
    interpolateSeat,
    sector,
    spatialTrend,
} from '../spectral-methods.mjs';
import { integratedT30, caveFolds } from '../indoor-check.mjs';
import { build } from '../atlas/buildings.mjs';
import { probes } from '../atlas/probes.mjs';
import { evaluate, outdoorStep } from '../atlas/decay.mjs';
import { sampleField, openField, offsets } from '../atlas/outdoor.mjs';
const avg = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
const near = (a, b, tol = 1e-6) =>
    assert.ok(Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) < tol, a + ' vs ' + b);

test('broadband model reduces to exact exponential, with a separate numerical integration check', () => {
    for (const hz of [125, 1000, 4000]) {
        near(quadraticT30(hz, 1.7, 0), (6 * Math.LN10) / 1.7);
        near(quadraticT30(hz, 1.51, 0.038), integratedT30(hz, 1.51, 0.038), 0.002);
    }
    assert.throws(() => quadraticT30(4000, 1, -0.75));
    assert.throws(() => lowerSpectrum([9, 9.2, 9, 8.3, 6.8]));
});
test('only four lower Pantheon readings enter the high-frequency estimate', () => {
    const d = study.rome,
        { a, b } = lowerSpectrum(d.observed.slice(1, 5));
    assert.deepEqual(d.trainingHz, [250, 500, 1000, 2000]);
    assert.equal(d.observed[0], null);
    near(quadraticT30(4000, a, b), d.predicted);
    near(d.predicted, d.integrated, 0.001);
    near(d.fit.after[5], d.predicted, 0.001);
    near(d.predicted, d.observed[5], 0.3);
    assert.equal(d.corners.feasible, 16);
    assert(d.corners.low < d.observed[5] && d.corners.high > d.observed[5]);
    assert(
        d.catt.every((r) => Math.abs(r.materials - r.reference) < Math.abs(r.reduced - r.reference)),
    );
});
test('robust slope tolerates a contaminated band, rejects duplicate and nonphysical data', () => {
    const values = [125, 250, 500, 1000, 2000, 4000].map((f) => [f, 10 * (f / 125) ** -0.6]);
    values[2][1] *= 15;
    near(robustTime(values, 500), 10 * 4 ** -0.6);
    assert.throws(() => robustTime([...values, values[0]], 125));
    assert.throws(() => robustTime([...values, [63, 0]], 125));
});
test('changing the withheld Kanheri reading never changes its prediction', () => {
    const k = study.kanheri;
    for (const extended of [true, false]) {
        const d = extended ? k.expanded : k.six;
        const y = d.rows.map((r) => r.observed);
        d.rows.forEach((r, i) => {
            const modified = y.slice();
            modified[i] *= 8;
            const row = caveFolds(modified, extended)[i];
            assert(!row.train.includes(row.hz));
            assert.equal(row.train.length, extended ? 7 : 5);
            near(row.predicted, r.predicted);
        });
        near(avg(d.rows.map((r) => Math.abs(r.predicted - r.observed))), d.mae);
    }
    assert(k.mae < k.six.mae && k.six.mae < 0.31 && k.six.mae < k.old);
    for (const q of Object.values(k.other)) assert(q.n === 6 && q.profile < q.raw);
});
test('live profiles change only the diffuse energy and reproduce the reported means', () => {
    for (const id of ['rome', 'kanheri']) {
        const { fit, n } = study[id],
            g = build({ id }, false);
        const ms = probes(id)
            .slice(0, n)
            .map(({ L: [x, y, z], S }, i) => {
                const pose = { x, y, z },
                    result = evaluate(g, pose, fit, true, S);
                if (i === 0) {
                    const raw = evaluate(g, pose, null, true, S);
                    assert.deepEqual(raw.route.events, result.route.events);
                    assert.notDeepEqual(raw.response[5].tail, result.response[5].tail);
                }
                return result.response;
            });
        fit.after.forEach((v, j) => {
            assert(fit.scales[j] >= 0.16 && fit.scales[j] <= 6);
            near(avg(ms.map((row) => row[j][fit.metric])), v, 0.001);
        });
    }
});

test('ensemble averages energy at each sample before filtering and leaves the launch state intact', () => {
    const g = build({ id: 'epidaurus', campaign: 's2', probe: 5, sampling: 'pooled' }, false);
    const { S, L } = g.probe;
    const seed = g.c.seed;
    const actual = sampleField(g, S, L, outdoorStep, 512);
    const expected = offsets.map((d) => {
        const h = build({ ...g.c, seed: seed + d }, false);
        return openField(h, S, L, outdoorStep, 512);
    });
    for (let i = 0; i < 6; i++) {
        assert(actual[i].some((x) => x > 0));
        assert(actual[i].every((x, j) => x === avg(expected.map((y) => y[i][j]))));
    }
    assert.equal(seed, g.c.seed);
    assert.deepEqual(sampleField(g, S, L, outdoorStep, 512), actual);
});
test('whole ring and bilateral sector folds exclude all readings in the test region', () => {
    for (const [key, data, pool] of [
        ['s1', s1, pool1],
        ['s2', s2, pool2],
    ]) {
        const d = study.epidaurus[key];
        const usable = pool.rows.filter((r) => Number.isFinite(r.t20));
        const [a, b] = trend(
            usable.map((r) => r.radius),
            usable.map((r) => r.t20),
        );
        assert.equal(d.rows.length, 228);
        d.rows.forEach((target, i) => {
            assert.equal(data.records[i].t20, target.observed);
            near(target.radial, a + b * target.radius);
            near(target.angular, spatialTrend(pool.rows, target));
            for (const k of ['ring', 'sector']) {
                const filtered = data.records.map((r) =>
                    (
                        k === 'ring'
                            ? r.radius === target.radius
                            : sector(r.degrees) === sector(target.degrees)
                    )
                        ? { ...r, t20: 1000 }
                        : r,
                );
                near(target[k], interpolateSeat(filtered, target, k));
            }
        });
        for (const k of ['single', 'pooled', 'radial', 'sector', 'ring']) {
            const errors = d.rows
                .filter((r) => Number.isFinite(r[k]) && Number.isFinite(r.observed))
                .map((r) => Math.abs(r[k] - r.observed));
            assert.equal(errors.length, d.all[k].n);
            near(avg(errors), d.all[k].mae);
        }
        assert(d.all.ring.mae < d.all.ringMean.mae && d.all.sector.mae < d.all.sectorMean.mae);
    }
    const { common, c80 } = study.epidaurus.s2;
    assert.equal(common.pooled.n, common.single.n);
    assert(common.pooled.mae < common.single.mae && common.radial.mae < common.constant.mae);
    assert(c80.pooled.mae > c80.single.mae);
});
test('separate June check uses T30 and an independent simulation grid, with adverse results retained', () => {
    const d = study.epidaurus.june;
    const usable = d.grid.filter((r) => Number.isFinite(r.t30));
    const [a, b] = trend(
        usable.map((r) => r.radius),
        usable.map((r) => r.t30),
    );
    assert.equal(d.grid.length, 84);
    assert.equal(d.usable, usable.length);
    assert.equal(d.rows.length, 3);
    for (const r of d.rows) {
        assert(!d.grid.some((p) => p.radius === r.r));
        near(r.radial, a + b * r.r);
        near(r.observed, (r.t500 + r.t1000) / 2);
    }
    assert(d.scores.pooled.mae > d.scores.single.mae);
    assert.equal(study.epidaurus.monitor.common.single.n, 4);
});
test('rendered response checks preserve unresolved ear slopes and low-frequency extrapolation', () => {
    for (const d of Object.values(rendered)) {
        assert.equal(d.rows.length, 3);
        d.results.forEach((v, i) => {
            const errors = d.rows.flatMap((r) =>
                r.ears.flatMap((e) =>
                    Number.isFinite(e[i]) && Number.isFinite(r.model[i])
                        ? [Math.abs(e[i] - r.model[i])]
                        : [],
                ),
            );
            assert.equal(errors.length, v.n);
            near(avg(errors), v.mae);
        });
    }
    assert(rendered.rome.results[1].mae < 0.15);
    assert(rendered.rome.results[5].mae < 0.3);
});
