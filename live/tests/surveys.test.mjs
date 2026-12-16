import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from '../atlas/buildings.mjs';
import { places, bands, observed, settings } from '../atlas/catalog.mjs';
import { surveys } from '../atlas/surveys.mjs';
import checks from '../../docs/validation/surveys.json' with { type: 'json' };
import { descriptors, evaluate, coefficients, calibrate, matchedRecord } from '../atlas/decay.mjs';
import { probes, comparison } from '../atlas/probes.mjs';
import { eigenvalues, pagoda } from '../atlas/structure-check.mjs';
import { cast, scatter } from '../atlas/paths.mjs';
import { openField } from '../atlas/outdoor.mjs';
const close = (x, y, tol = 1e-6) => assert.ok(Math.abs(x - y) < tol, x + ' vs ' + y);
test('survey sources, geometric constraints and scope exclusions cover every non-York site', () => {
    assert.deepEqual(
        Object.keys(surveys),
        places.map((p) => p.id).filter((id) => id !== 'york'),
    );
    assert.deepEqual(Object.keys(checks), Object.keys(surveys));
    for (const [id, d] of Object.entries(checks)) {
        assert.ok(
            surveys[id].sources.every(([label, link]) => label && new URL(link).protocol === 'https:'),
        );
        for (const v of d.geometry) {
            assert.ok(v.predicted > 0 && v.observed > 0);
            if (['constraint', 'volume input'].includes(v.role)) close(v.predicted, v.observed, 0.001);
        }
        for (const f of d.finishes) {
            assert.equal(f.alpha.length, 6);
            assert.ok(f.alpha.every((v) => v >= 0 && v <= 1));
        }
    }
    for (const id of ['karnak', 'nara', 'athens'])
        assert.ok(!checks[id].series && checks[id].check.rows.length > 0);
    assert.equal(checks.rome.fit, null);
    assert.equal(checks.kanheri.fit, null);
    assert.equal(checks.paris.series.t20[0].observed, null);
    assert.equal(checks.paris.series.t20[0].role, 'unreported');
});
test('spatial averages never attach to a different structure or air volume', () => {
    for (const id of ['pattadakal', 'hampi', 'york']) {
        for (const mode of ['custom', 'living', 'hypothesis'])
            assert.equal(matchedRecord(settings({ id, mode })), null);
    }
    const open = build({ id: 'hampi', probe: 1 }, false),
        room = build({ id: 'hampi', mode: 'survey', probe: 1 }, false);
    assert.equal(open.members.length, 56);
    assert.equal(open.c.probe, -1);
    assert.equal(matchedRecord(room.c).id, 'hampi');
    assert.throws(() => calibrate(open, open.pose(), observed.records[1]), /scopes/);
    const sky = cast(room, [0, 1, 0], [0, 19, 0]);
    assert.equal(sky, null);
    assert.ok(cast(room, [1.5, 1, 0], [1.5, 19, 0]));
    assert.equal(settings({ id: 'rome', mode: 'survey' }).mode, 'reference');
});
test('profile targets do not leak from other bands or secondary metrics', () => {
    const id = 'pattadakal',
        g = build({ id }, false);
    const altered = structuredClone(surveys[id]);
    altered.measurements.t30[3] = 100;
    altered.measurements.c80.fill(110);
    const run = comparison(g, altered);
    run.fit.scales.forEach((x, i) => close(x, checks[id].fit.scales[i]));
    assert.ok(run.profileMae > 15);
    for (const d of Object.values(checks).filter((d) => d.fit)) {
        const s = d.series[Object.keys(d.series)[0]];
        assert.deepEqual(
            s.filter((v) => v.role === 'fit').map((v) => v.hz),
            [250, 2000],
        );
        assert.ok(d.profileMae < d.rawMae);
        assert.ok(d.rendered.every((p) => p.ears.every((a) => a.every((v) => v > 0))));
    }
    assert.ok(checks.istanbul.rendered[0].seconds > 10);
});
test('each simulated pair is walkable, with the same emitter used in replay', () => {
    for (const [id, d] of Object.entries(checks)) {
        if (!d.pairs) continue;
        const g = build({ id, mode: d.mode, probe: 1 }, false);
        assert.deepEqual(probes(id), d.pairs);
        assert.deepEqual(g.source(), d.pairs[1].S);
        for (const { S, L } of d.pairs) {
            assert.ok(g.walkable(S[0], S[2]) && g.walkable(L[0], L[2]), id);
        }
        const [x, y, z] = g.probe.L;
        const sim = evaluate(g, { x, y, z }, d.fit);
        assert.deepEqual(sim.L, g.probe.L);
        assert.ok(sim.response.every((v) => Number.isFinite(v.energy)));
    }
});
test('Istanbul gallery, both narthexes and the lower aisle have separate energies', () => {
    const g = build({ id: 'istanbul' }, false);
    assert.equal(g.zone(24, 0, 1), 2);
    assert.equal(g.zone(24, 0, 17), 3);
    assert.equal(g.zone(0, 41, 1), 4);
    assert.equal(g.zone(0, 41, 19), 3);
    assert.equal(g.zone(0, 50, 1), 5);
    const cf = coefficients(g, 2);
    assert.ok(cf.areas.every((v) => v > 0));
    const floor = g.faces.filter((f) => f.role === 'gallery');
    assert.ok(floor.every((f) => f.zone === 3));
    assert.equal(scatter('andvault', 5), 0.5);
});
test('short decay slopes require adequate dynamic range and D50 uses 50 ms', () => {
    const decay = Float64Array.from({ length: 4000 }, (_, i) => 10 ** ((-6 * i * 0.001) / 1.7));
    close(descriptors(decay, 0.001).t10, 1.7);
    assert.equal(descriptors(decay, 0.001, 24).t10, null);
    const h = new Float64Array(105);
    h[3] = 1;
    h[52] = 2;
    h[53] = 3;
    h[83] = 4;
    const metrics = descriptors(h, 0.001);
    close(metrics.d50, 0.3);
    close(metrics.c80, 10 * Math.log10(1.5));
});
test('lumped modes recover a two-floor analytical solution and the pagoda fundamental', () => {
    const eig = eigenvalues([
        [2, -1],
        [-1, 1],
    ]);
    close(eig[0], (3 - Math.sqrt(5)) / 2);
    close(eig[1], (3 + Math.sqrt(5)) / 2);
    const modes = pagoda(build({ id: 'nara' }, false).pagoda);
    close(modes[0], 1.11);
    assert.ok(modes.every((v, i) => v > 0 && (!i || v < modes[i - 1])));
    assert.ok(Math.abs(modes[1] - 0.42) > 0.01);
});
test('outdoor propagation uses escaped rays and finite arrival times, independent of box volume', () => {
    const g = build({ id: 'epidaurus' }, false);
    g.rayCount = 512;
    const { S, L, response, route } = evaluate(g);
    g.cells.forEach((c) => (c.volume *= 4));
    assert.deepEqual(evaluate(g).response, response);
    const hist = openField(g, S, L, 0.004, 512);
    const ahead = Math.floor(route.direct / route.speed / 0.004);
    assert.equal(hist.length, bands.length);
    for (const band of hist) {
        assert.ok(band.every((v, i) => v >= 0 && Number.isFinite(v) && (v === 0 || i >= ahead)));
    }
    assert.equal(checks.epidaurus.check.receivers.length, 48);
});
test('editing the two study interiors retains the footprint and clears the probe', () => {
    for (const id of ['hampi', 'cordoba']) {
        const initial = settings({ id, mode: 'survey', probe: 0 });
        const g = build({ ...initial, mode: 'custom', width: 1.09 }, false);
        assert.equal(g.c.probe, -1);
        assert.equal(g.c.surveyBase, true);
        assert.equal(g.cells[1].name, id === 'hampi' ? 'Passage' : 'Cathedral crossing');
        assert.equal(matchedRecord(g.c), null);
        assert.equal(settings({ ...g.c, mode: 'reference' }).surveyBase, false);
    }
});
