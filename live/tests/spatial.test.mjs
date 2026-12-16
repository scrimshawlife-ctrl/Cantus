import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { build } from '../atlas/buildings.mjs';
import { air, cast, stripPower } from '../atlas/paths.mjs';
import { advance, coefficients, evaluate } from '../atlas/decay.mjs';
import { residence } from '../atlas/residence.mjs';
import { specularDensity } from '../atlas/outdoor.mjs';
import { patrasPairs, development } from '../atlas/epidaurus.mjs';
import { mac, symmetricModes, tierModes } from '../atlas/structure-check.mjs';
import results from '../../docs/validation/surveys.json' with { type: 'json' };
import predicted from '../../docs/validation/patras-predictions.json' with { type: 'json' };
import tests from '../../docs/validation/patras.json' with { type: 'json' };
import external from '../../docs/validation/external.json' with { type: 'json' };
import contour from '../../docs/validation/eindhoven.json' with { type: 'json' };
import { spectralStudy } from '../spatial-study.mjs';
import { surveys } from '../atlas/surveys.mjs';

const near = (a, b, t = 1e-6) =>
    assert.ok(Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) < t, String(a) + ' vs ' + b);
const mean = (a) => a.reduce((u, v) => u + v, 0) / a.length;
const mae = (a) => mean(a.map(Math.abs));

test('the Patras split and pre-extraction predictions are immutable', async () => {
    const s = (
        await readFile(
            new URL('../../docs/validation/patras-predictions.json', import.meta.url),
            'utf8',
        )
    ).replaceAll('\r', '');
    const hash = createHash('sha256').update(s).digest('hex');
    assert.equal(hash, '8841a53c7624144b1c35b01a5f66f4a951e92d250478f14a7c7759fc81fbdbe0');
    assert.equal(hash, tests.lock);
    assert.deepEqual(
        predicted.training.map((x) => x.receiver),
        development,
    );
    assert.deepEqual(
        tests.pairs.map((x) => x.receiver),
        [3, 5, 7, 8, 9, 10],
    );
    assert.equal(predicted.predictions.length, 10);
    const baseline = mean(predicted.training.map((x) => x.c80));
    near(predicted.baseline, baseline);
    for (const [which, key] of [
        ['raw', 'raw'],
        ['profile', 'adjusted'],
        ['constant', null],
    ]) {
        const delta = tests.pairs.map(({ receiver, measured }) => {
            const p = predicted.predictions[receiver - 1];
            assert(!p.training && !development.includes(receiver));
            return (key ? p[key].c80 : baseline) - measured.c80;
        });
        near(tests.scores[which].mae, mae(delta));
        near(tests.scores[which].bias, mean(delta));
    }
    assert(tests.scores.profile.mae > tests.scores.constant.mae);
    assert.equal(results.epidaurus.fit, undefined);
});

test('all ten seat coordinates and the archived RC3 C80 agree with the lock', () => {
    const g = build({ id: 'epidaurus', outdoor: 'rc3', probe: 0 }, false);
    assert.equal(g.rayCount, 16384);
    for (const r of patrasPairs()) {
        const [x, y, z] = r.L;
        near(g.ground(x, z) + 1.2, y);
        const a = evaluate(g, { x, y, z }).response;
        near(mean(a.slice(2, 5).map((b) => b.c80)), predicted.predictions[r.receiver - 1].raw.c80);
    }
});
test('independent map scores exclude unavailable samples and use the same two bands', () => {
    assert.equal(external.rows.length, 228);
    near(external.scale, predicted.scale);
    for (const k of ['c80', 't20'])
        for (const method of ['raw', 'profile']) {
            const err = [];
            external.rows.forEach((v, i) => {
                const original = contour.records[i];
                assert.equal(v[k], original[k]);
                near(v.radius, original.radius);
                near(v.degrees, original.degrees);
                if (Number.isFinite(v[k]) && Number.isFinite(v[method][k]))
                    err.push(v[method][k] - v[k]);
            });
            const q = external.scores[k][method].all;
            near(q.mae, mae(err), 2e-6);
            near(q.bias, mean(err), 2e-6);
            assert.equal(q.n, err.length);
        }
    assert.equal(external.scores.c80.raw.all.n, 225);
    assert(external.scores.c80.raw.all.mae < external.scores.c80.profile.all.mae);
    assert.equal(external.scores.t20.profile.all.n, 75);
});
test('finite strip attenuation is reciprocal and the mirror lobe conserves energy at grazing incidence', () => {
    const k = (x, y, f) => stripPower(0.34, 0.65, x, y, f, 343);
    near(k(13, 21, 500), k(21, 13, 500));
    assert(k(13, 21, 125) < k(13, 21, 2000));
    for (const m of [0, 0.3, 0.97]) {
        let p = 0;
        for (let i = 0; i < 500; i++)
            for (let j = 0; j < 240; j++) {
                const mu = (i + 0.5) / 500,
                    angle = ((j + 0.5) * 2 * Math.PI) / 240;
                const cos = mu * m + Math.sqrt((1 - m * m) * (1 - mu * mu)) * Math.cos(angle);
                p += specularDensity(cos, mu, m);
            }
        near(p / (2 * 500 * 240), 1, 0.0003);
    }
});
test('exact passive exchange matches the two-volume solution at large and small time steps', () => {
    for (const loss of [0, 0.2])
        for (const dt of [0.0002, 0.2, 20]) {
            const cf = {
                exact: true,
                rate: loss + 10,
                loss: [loss, loss],
                V: [2, 8],
                transfer: [{ a: 0, b: 1, K: 20 }],
            };
            const E = advance(new Float64Array([1, 0]), cf, dt);
            near(E[0], (0.2 + 0.8 * Math.exp(-12.5 * dt)) * Math.exp(-loss * dt), 1e-11);
            near(E[0] + E[1], Math.exp(-loss * dt), 1e-11);
            if (loss) residence(cf).forEach((t) => near(t, 1 / loss));
        }
});
test('residence from the independent linear system matches direct integration', () => {
    for (const id of ['kanheri', 'rome', 'karnak', 'nara', 'athens']) {
        const cf = coefficients(build({ id }, false), 2);
        const times = residence(cf);
        for (let j = 0; j < times.length; j++) {
            const E = new Float64Array(cf.V.length);
            E[j] = 1;
            const dt = 0.0005,
                tmp = E.slice();
            let area = -0.5 * dt;
            for (let t = 0; t < 40; t += dt) {
                const sum = E.reduce((x, y) => x + y, 0);
                area += sum * dt;
                if (sum < 1e-10) break;
                advance(E, cf, dt, tmp);
            }
            near(times[j], area, 0.000005);
        }
        const r = results[id].residence;
        assert.equal(r.rows.length, new Set(results[id].pairs.map((p) => p.L.join('/'))).size);
        for (const x of r.rows) {
            assert(x.long >= x.short && x.short > 0 && x.diffuse > 0);
            assert(x.runs.every((v) => v.remaining < 0.00001));
        }
        for (const scenario of results[id].scenarios)
            near(scenario.loss + scenario.escape + scenario.residual, 1);
    }
});
test('Pantheon portico has sixteen physical shafts in three ranks with documented profiles', () => {
    const g = build({ id: 'rome' }, false),
        columns = results.rome.portico;
    assert.equal(g.members.filter((m) => m.shaftId).length, 16);
    assert.deepEqual(
        ['A', 'B', 'C'].map((row) => columns.filter((c) => c.id.startsWith(row)).length),
        [8, 4, 4],
    );
    assert.deepEqual(
        columns.filter((c) => !c.measured).map((c) => c.id),
        ['A1', 'B1', 'C1'],
    );
    for (const c of columns) {
        near(c.samples[0], c.lower);
        near(c.samples.at(-1), c.upper);
        assert(c.samples[4] > (c.lower + c.upper) / 2);
        for (const [y, r] of [
            [0.731, c.lower],
            [12.429, c.upper],
        ]) {
            const h = cast(g, [c.x, y, c.z - 1.8], [c.x, y, c.z]);
            assert(h);
            near(c.z - h.point[2], r, 0.0001);
        }
    }
    assert(!cast(g, [10, 1.2, 24.65], [10, 1.2, 31]));
});
test('escape openings match their modeled areas, and no floor is credited twice', () => {
    const k = build({ id: 'karnak' }, false),
        a = build({ id: 'athens' }, false);
    for (const g of [k, a]) {
        const floor = g.faces.find((f) => f.role === 'floor');
        assert.equal(floor.exposed.length, 3);
        near(
            floor.exposed.reduce((s, [, v]) => s + v, 0),
            floor.area,
        );
    }
    near(k.faces.find((f) => f.role === 'floor').exposed[0][1], 16.4 * 52);
    near(coefficients(k, 2).areas[1], coefficients(k, 2).areas[2]);
    const r = build({ id: 'rome' }, false);
    near(r.ports[0].area, 4.45 * 7.53);
    assert.equal(cast(r, [0, 2, 19], [0, 2, 24]), null);
    assert(cast(r, [2.4, 2, 19], [2.4, 2, 24]));
    assert(cast(build({ id: 'rome', mode: 'custom', door: 0 }, false), [0, 2, 19], [0, 2, 24]));
    assert.equal(cast(r, [0, 1, 0], [0, 60, 0]), null);
    assert(cast(r, [5, 1, 0], [5, 60, 0]));
    assert.equal(
        r.faces.filter(
            (f) => f.role === 'ledge' && f.m === 'drumRome' && Math.abs(f.center[1] - 21.65) < 1e-6,
        ).length,
        28,
    );
    const atm = air(r.c);
    near(results.rome.scenarios[0].air.airOnlySeconds[5], 60 / (atm.speed * atm.db[5]));
});
test('one-frequency diagnostics exclude the target and retain missing predictions', () => {
    for (const id of ['rome', 'kanheri']) {
        const d = results[id];
        assert.equal(d.fit, null);
        for (const f of d.spectral.folds) {
            assert(!f.train.includes(f.hz));
            if (f.train.length < 3) assert.equal(f.predicted, null);
        }
    }
    const spec = structuredClone(surveys.kanheri);
    spec.measurements.t10[2] = 100;
    const fold = spectralStudy(build({ id: 'kanheri' }, false), spec).folds[2];
    near(fold.predicted, results.kanheri.spectral.folds[2].predicted);
    assert(Math.abs(fold.delta) > 90);
});
test('floor eigenvectors solve the matrix and the spatial comparison retains the third mode miss', () => {
    const a = [
        [4, 1, -3],
        [1, 2, 0.7],
        [-3, 0.7, 6],
    ];
    for (const { value, vector } of symmetricModes(a)) {
        a.forEach((row, i) =>
            near(
                row.reduce((s, x, j) => s + x * vector[j], 0),
                value * vector[i],
                1e-11,
            ),
        );
    }
    const q = results.nara.check.tower;
    const modes = tierModes(build({ id: 'nara' }, false).pagoda, q.weights, q.beta);
    near(modes[1].period, 0.42);
    near(modes[2].period, q.periods[2]);
    for (const [i, s] of q.shapes.entries()) {
        near(mac(modes[i].shape, s.pixels), s.mac);
        near(
            mac(
                s.pixels,
                s.pixels.map((x) => -3 * x),
            ),
            1,
        );
    }
    assert(q.shapes[2].mac < 0.3);
});
test('stone and colonnade comparisons retain their proper units and specimen boundaries', () => {
    const q = results.karnak.check.stone;
    near(q.fittedUs, mean(q.samples.map((x) => 100 / x)));
    assert.equal(q.specimens.flatMap((s) => s.values).length, 31);
    for (const b of q.specimens) near(b.maeUs, mae(b.values.map((v) => 100 / v - q.fittedUs)));
    const f = results.athens.check.frame;
    assert.equal(f.west.tributary.length, 8);
    assert.equal(f.north.tributary.length, 17);
    assert(f.west.lengths[0] < f.west.lengths[1]);
    for (const id of ['nara', 'athens', 'karnak']) assert(!results[id].series && !results[id].fit);
});
