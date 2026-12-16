import assert from 'node:assert/strict';
import test from 'node:test';
import { settings } from '../atlas/catalog.mjs';
import { build } from '../atlas/buildings.mjs';
import { evaluate, adjustLate } from '../atlas/decay.mjs';
import { donorModel, reshape, matchTail } from '../atlas/late-field.mjs';
import { midband } from '../atlas/linearity.mjs';
import central from '../../docs/validation/eindhoven.json' with { type: 'json' };
import offset from '../../docs/validation/offset.json' with { type: 'json' };
import s1 from '../../docs/validation/s1-calibration.json' with { type: 'json' };
import s2 from '../../docs/validation/s2-calibration.json' with { type: 'json' };
import summary from '../../docs/validation/calibration.json' with { type: 'json' };
import sources from '../../docs/validation/decay-sources.json' with { type: 'json' };

const near = (x, y, tol = 1e-6) => assert(Math.abs(x - y) < tol, x + ' vs ' + y);
const config = { id: 'epidaurus', campaign: 's2', probe: 94, temp: 14, rh: 86, sampling: 'calibrated' };
test('Neither withheld readings nor adjacent rings enter the calibrated target', () => {
    for (const [map, pred] of [
        [central, s1],
        [offset, s2],
    ]) {
        const rings = [...new Set(map.records.map((p) => p.radius))].sort((a, b) => a - b);
        for (const q of pred.rows) {
            const excludes = (p) => Math.abs(rings.indexOf(p.radius) - rings.indexOf(q.radius)) <= 1;
            const poison = map.records.map((r) =>
                excludes(r) || r.degrees !== q.degrees ? { ...r, t20: 999 } : r,
            );
            const model = donorModel(poison, q);
            near(model.target, q.target);
            assert.deepEqual(model.radii, q.radii);
            assert(q.radii.every((radius) => !excludes({ radius })));
        }
    }
    assert.equal(donorModel([{ radius: 1, degrees: 0, t20: 1 }], { radius: 1, degrees: 0 }), null);
    assert.equal(donorModel(central.records, { radius: 777, degrees: 9 }), null);
});
test('Late diffusion conserves integrated energy and support, including at the rate limits', () => {
    const a = Float64Array.from({ length: 2000 }, (_, i) => (i % 7 ? Math.exp(-i / 250) : 0));
    const original = a.slice();
    for (const beta of [-6, 0, 6]) {
        const b = reshape(a, 203, 0.0005, beta);
        assert.deepEqual(b.slice(0, 203), a.slice(0, 203));
        assert(b.every((v, i) => v >= 0 && (v === 0) === (a[i] === 0)));
        const sum = (x) => x.reduce((a, b) => a + b, 0);
        near(sum(a), sum(b), 1e-10);
        near(b[1300] / b[1500], a[1300] / a[1500], 1e-10);
    }
    assert.deepEqual(a, original);
    const route = { direct: 10, speed: 343, events: [] };
    const h = Array.from({ length: 6 }, () => new Float64Array(400));
    assert.equal(adjustLate(h, route, 1.2).time, null);
    const capped = matchTail(h, route, 0.0005, 20, () => 1);
    assert.equal(capped.beta, 0);
    for (const q of [null, 0, NaN, Infinity])
        assert.equal(matchTail(h, route, 0.0005, q, () => 1).field, h);
});
test('Calibration needs an original map configuration', () => {
    assert.equal(settings(config).sampling, 'calibrated');
    for (const change of [
        { id: 'rome' },
        { campaign: 'patras' },
        { probe: -1 },
        { temp: 15 },
        { rh: 85 },
        { seed: 847 },
        { absorption: 0.9 },
        { beamOrder: 1 },
        { mode: 'custom' },
        { pattern: 'monitor' },
        { outdoor: 'rc3' },
    ])
        assert.equal(settings({ ...config, ...change }).sampling, 'aperture');
});
test('Live map evaluation and audio tails follow the prediction only at a matching pose', () => {
    const g = build(config, false);
    const [x, y, z] = g.probe.L;
    const here = { x, y, z };
    const tuned = evaluate(g, here, null, true);
    const untuned = evaluate(g, here, { outdoorScale: 1 }, true);
    const expected = s2.rows[94];
    near(tuned.calibration.time, expected.t20);
    near(tuned.calibration.raw, expected.raw);
    near(midband(untuned.response, 't20'), expected.raw);
    near(midband(tuned.response, 't20'), expected.t20);
    assert.equal(untuned.calibration, null);
    assert.deepEqual(tuned.route.events, untuned.route.events);
    for (let i = 0; i < 6; i++) {
        const a = tuned.response[i],
            b = untuned.response[i];
        for (const key of ['energy', 'd50', 'c80']) near(a[key], b[key], 1e-10);
        if (i !== 2 && i !== 3) assert.deepEqual(a, b);
        else assert.notDeepEqual(a.tail, b.tail);
    }
    assert.equal(evaluate(g, { x: x + 0.05, y, z }).calibration, null);
    assert.equal(evaluate(g, here, null, false, [0, 1.5, 0]).calibration, null);
});
test('Check all available seats, including regressions and independent transfer failure', () => {
    const { s1: a, s2: b, balloon } = summary.epidaurus;
    assert.deepEqual([a.all.t20.n, b.all.t20.n], [226, 228]);
    for (const q of [a, b]) {
        assert.equal(q.improved + q.worsened, q.all.raw.n);
        assert(q.worsened > 0 && q.straight < q.rawStraight);
        assert(q.all.t20.mae < 0.05 && Math.abs(q.all.t20.bias) < 0.005 && q.all.t20.worst < 0.201);
        assert(q.all.sector.mae < q.all.raw.mae && q.all.t20.mae < q.all.shifted.mae);
        assert(q.maxRate <= 6 && q.maxMismatch < 0.0011);
    }
    assert.equal(balloon.length, 4);
    for (const trial of balloon) assert(trial.raw.mae < trial.transfer.mae && trial.raw.n === 3);
    near(balloon[0].raw.mae, 0.105859);
    assert.equal(balloon[1].x, 5);
    near(balloon[1].raw.mae, 0.06097);
    near(balloon[1].transfer.mae, 0.542002);
    assert.equal(sources.rome.usedForFitting, false);
    assert.equal(sources.rome.usedForScoring, false);
    assert.equal(sources.kanheri.outer[0].channels.filter(Number.isFinite).length, 2);
    near(summary.kanheri.meanT10, 4.538125);
});
