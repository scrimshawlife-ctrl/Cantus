import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { air, airEnergy, octaveAir, alpha, cast, emitterPower } from '../atlas/paths.mjs';
import { bandDecay, advance, coefficients, evaluate, step } from '../atlas/decay.mjs';
import { build } from '../atlas/buildings.mjs';
import { probes, mapPairs } from '../atlas/probes.mjs';
import { redistribute } from '../atlas/outdoor.mjs';
import { settings } from '../atlas/catalog.mjs';
import d from '../../docs/validation/surveys.json' with { type: 'json' };
import targets from '../../docs/validation/offset.json' with { type: 'json' };
import transfer from '../../docs/validation/transfer.json' with { type: 'json' };
import s2 from '../../docs/validation/s2-predictions.json' with { type: 'json' };
import s1 from '../../docs/validation/s1-predictions.json' with { type: 'json' };
import rc3 from '../../docs/validation/external.json' with { type: 'json' };
const mean = (v) => v.reduce((x, y) => x + y, 0) / v.length;
const near = (x, y, t = 1e-6) => assert.ok(Number.isFinite(x) && Math.abs(x - y) < t, x + ' vs ' + y);
test('the S2 predictions and indexing remain sealed independently of the new map', async () => {
    const s = await readFile(
        new URL('../../docs/validation/s2-predictions.json', import.meta.url),
        'utf8',
    );
    const pinned = '95252e0c72d5fa0466c1ed03737e996f2d5405d2387987e7bae887791c6a2920';
    assert.equal(createHash('sha256').update(s.replaceAll('\r', '')).digest('hex'), pinned);
    assert.equal(transfer.digest, pinned);
    assert.equal(targets.records.length, 228);
    for (const k of ['c80', 't20']) {
        assert.equal(new Set(targets.records.map((r) => String(r[k + 'Pixel']))).size, 228);
        const metrics = transfer.s2.totals[k];
        for (const method of ['transport', 'baseline']) {
            const res = targets.records.flatMap((r, i) => {
                const v = s2.rows[i];
                assert.equal(r.radius, v.radius);
                assert.equal(r.degrees, v.degrees);
                return [v.transport[k], v.baseline[k], r[k]].every(Number.isFinite)
                    ? [v[method][k] - r[k]]
                    : [];
            });
            assert.equal(metrics.all.n, res.length);
            near(mean(res.map(Math.abs)), metrics.all[method].mae);
            near(mean(res), metrics.all[method].bias);
        }
    }
    assert(transfer.s2.totals.t20.all.constant.mae < transfer.s2.totals.t20.all.transport.mae);
});
test('the first-source baseline still reproduces the archived campaign', () => {
    s1.rows.forEach((r, i) => {
        for (const k of ['c80', 't20']) assert.equal(r.baseline[k], rc3.rows[i].raw[k]);
    });
});
test('both map emitters and all their listener positions are navigable, with matching live scores', () => {
    for (const campaign of ['s1', 's2']) {
        const source = campaign === 's2' ? s2 : s1;
        const g = build({ id: 'epidaurus', campaign, temp: 14, rh: 86, probe: 227 }, false);
        assert.deepEqual(g.source(), source.S);
        assert.equal(g.probe.seat, 228);
        for (const [i, p] of mapPairs(campaign).entries()) {
            const [x, y, z] = p.L;
            assert(g.walkable(x, z));
            near(g.ground(x, z) + 0.8, y);
            if ([0, 70, 131, 227].includes(i)) {
                const a = evaluate(g, { x, y, z }).response;
                for (const k of ['c80', 't20']) {
                    if (source.rows[i].transport[k] === null) {
                        assert([a[2], a[3]].some((v) => v[k] === null));
                        continue;
                    }
                    near((a[2][k] + a[3][k]) / 2, source.rows[i].transport[k]);
                }
            }
        }
    }
    assert.equal(probes('epidaurus')[9].degrees, 45);
    assert.equal(probes('epidaurus', 'rc3')[9].degrees, 38);
});
test('the finite strip energy partition and monitor angular response are bounded', () => {
    for (const s of [0, 0.1, 0.8, 1])
        for (const f of [125, 500, 4000]) {
            const q = redistribute(s, { cos2: 0.8, distance: 15, width: 0.35 }, 5, f, 343);
            const lost = (q - s) / 2;
            assert(q >= s - 1e-14 && q <= 1);
            near(1 - q + s + lost + lost, 1);
        }
    const m = settings({ id: 'epidaurus', pattern: 'monitor', beamOrder: 2 });
    near(emitterPower(m, 1), 1);
    near(emitterPower(m, 0), 1 / 16);
    near(emitterPower(m, -1), 0);
    const g = build({ id: 'epidaurus', pattern: 'monitor', probe: 9 }, false);
    assert.equal(g.c.orientation, 45);
    const [x, y, z] = g.probe.L;
    near(
        mean(
            evaluate(g, { x, y, z })
                .response.slice(2, 5)
                .map((q) => q.c80),
        ),
        d.epidaurus.monitor.rows[9].monitor,
    );
});
test('late-field air quadrature equals separate coupled propagations at twelve frequencies', () => {
    const g = build({ id: 'rome' }, false),
        cf = coefficients(g, 5);
    const relative = bandDecay(g, 5, cf, step);
    const rate = air(g.c),
        rates = octaveAir(g)[5],
        duration = 2;
    assert.equal(rates.length, 12);
    const check = rates.map((k) => {
        const base = coefficients(g, 5);
        const delta = rate.speed * (k - rate.db[5] * Math.LN10 * 0.1);
        base.loss = base.loss.map((v) => v + delta);
        base.rate += delta;
        return advance(new Float64Array([1, 0]), base, duration)[0];
    });
    const e = advance(new Float64Array([1, 0]), cf, duration);
    near(e[0] * relative(duration / step), mean(check), 1e-11);
    near(airEnergy(rates, 0), 1);
    assert(airEnergy(rates, 500) > airEnergy(rates, 1000));
    const fine = air(
        g.c,
        Array.from({ length: 256 }, (_, i) => 4000 * 2 ** ((i + 0.5) / 256 - 0.5)),
    );
    near(airEnergy(rates, 420), mean(fine.db.map((k) => 10 ** (-42 * k))), 0.001);
});
test('Pantheon coverage replaces floor absorption and recess area is counted once', () => {
    const empty = build({ id: 'rome' }, false),
        full = build({ id: 'rome', visitors: 1 }, false),
        mesh = build({ id: 'rome', recess: 'mesh' }, false);
    const cf = coefficients(empty, 2),
        cfMesh = coefficients(mesh, 2);
    near(alpha(full, 'floorRome', 2), 0.41);
    near(alpha(empty, 'floorRome', 2), 0.01);
    near(cf.areas[0] - cfMesh.areas[0], 2778.9 - empty.recess.area);
    near(empty.exposure[0].get('recessRome'), 2778.9);
    assert(coefficients(full, 2).walls[0] > cf.walls[0]);
    const r = d.rome.romeStudy;
    assert.equal(d.rome.fit, null);
    assert.deepEqual(r.anchors, [1, 4]);
    assert.equal(d.rome.spectral.n, 5);
    for (const q of d.rome.spectral.folds) assert(!q.train.includes(q.hz));
    assert.equal(probes('rome').filter((p) => p.location).length, 15);
    assert(r.current.mae < r.old.mae);
    assert(r.profile.other < r.current.other);
    assert(r.fit.target[5] - r.fit.after[5] > 1);
});
test('Cave 3 has three passageways, four front supports and two distinct stupa hypotheses', () => {
    const g = build({ id: 'kanheri' }, false),
        h = build({ id: 'kanheri', stupa: 'tall' }, false);
    for (const x of [0, -5.255, 5.255]) assert.equal(cast(g, [x, 1.2, 12], [x, 1.2, 13.7]), null);
    assert(cast(g, [3, 1.2, 12], [3, 1.2, 13.7]));
    assert.equal(g.members.filter((m) => Math.abs(m.z - 11.45) < 1e-6).length, 4);
    for (const scene of [g, h]) {
        const hit = cast(scene, [0, 9, -6.725], [0, 0, -6.725]);
        near(hit.point[1], scene.cave.height);
    }
    assert(g.cells[2].volume > h.cells[2].volume);
});
test('new material and architectural constraints stay separate from air measurements', () => {
    const g = build({ id: 'nara' }, false);
    near(g.kondo.W, 14.024);
    near(g.kondo.D, 10.792);
    assert.deepEqual(
        g.pagoda.bays.map((q) => q.length),
        [3, 3, 3, 3, 2],
    );
    assert.equal(d.athens.check.marble.parallel.ranges.length, 4);
    assert.equal(d.athens.check.marble.normal.ranges.length, 7);
    assert.deepEqual(d.karnak.check.proxy.density, [1500, 1870]);
    assert(!d.athens.series && !d.karnak.fit && !d.nara.series);
    for (const v of d.karnak.geometry.filter(
        (q) => q.label === 'Open capital diameter' || q.label === 'Nave roof',
    ))
        near(v.predicted, v.observed);
});
