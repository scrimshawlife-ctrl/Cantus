import assert from 'node:assert/strict';
import test from 'node:test';
import { convergence, dense } from '../convergence.mjs';
import stability from '../../docs/validation/seat-stability.json' with { type: 'json' };
import { air, octaveAir, airEnergy, quantile } from '../atlas/paths.mjs';
import { build } from '../atlas/buildings.mjs';
import { footprint, specularDensity } from '../atlas/outdoor.mjs';
import { evaluate } from '../atlas/decay.mjs';
import { linearity, midband } from '../atlas/linearity.mjs';
import { capsuleFolds, arcScore, symbols } from '../local-study.mjs';
import { caveChannels } from '../atlas/surveys.mjs';
import { extra } from '../indoor-check.mjs';
import local from '../../docs/validation/local.json' with { type: 'json' };
import arcs from '../../docs/validation/arcs-predictions.json' with { type: 'json' };
import ambient from '../../docs/validation/pantheon-ambient.json' with { type: 'json' };

function near(a, b, e = 1e-6) {
    assert(Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) < e, a + ' vs ' + b);
}
test('disk area average and folded directional density have the expected limits', () => {
    const far = footprint(3, 0, 4096);
    near(far.k, 100);
    near(far.extent, 1 / 9);
    const v = footprint(0.806, 324.84, 16384);
    const R = (4 * 324.84) / 128;
    assert(v.extent > 0 && v.extent < 0.03);
    near(v.extent * Math.PI * R ** 2, 2 * Math.PI * (1 - 0.806 / Math.hypot(R, 0.806)));
    for (const p of [v, footprint(9, 115, 16384), far]) {
        assert(p.k > 0 && p.k <= 100.000001);
        let sum = 0;
        const n = 8000;
        for (let i = 0; i < n; i++) {
            const c = (i + 0.5) / n;
            sum += specularDensity(c, c, 1, p.k);
        }
        near(sum / (2 * n), 1, 1e-5);
    }
    assert(footprint(1, 220, 65536).extent > footprint(1, 220, 16384).extent);
});
test('old and adaptive receivers keep identical image paths, with no change to source position', () => {
    const g = build(
        { id: 'epidaurus', campaign: 's1', probe: 207, temp: 14, rh: 86, sampling: 'aperture' },
        false,
    );
    const [x, y, z] = g.probe.L;
    const next = evaluate(g, { x, y, z }, null, true);
    g.c.sampling = 'pooled';
    const previous = evaluate(g, { x, y, z }, null, true);
    assert.deepEqual(next.route, previous.route);
    const row = local.epidaurus.s1.rows[207];
    near(midband(next.response, 't20'), row.t20.aperture);
    near(midband(previous.response, 't20'), row.t20.pooled);
    near(midband(next.response, 'c80'), row.c80.aperture);
    assert.notDeepEqual(previous.response[3].tail, next.response[3].tail);
    assert(next.response.every((r) => r.tail.every((v) => v >= 0 && Number.isFinite(v))));
});
test('irregular and unresolved regressions are flagged, never silently deleted from comparisons', () => {
    assert.equal(linearity({ t20: 1, t20r2: 0.99, t30: 1.1 }).status, 'straight');
    assert.equal(linearity({ t20: null }).status, 'missing');
    assert.equal(linearity({ t20: 1.2, t20r2: 0.992, t30: null }).status, 'partial');
    assert.equal(linearity({ t20: 1.2, t20r2: 0.98, t30: 1.2 }).status, 'irregular');
    assert.equal(linearity({ t20: 1.2, t20r2: 0.999, t30: 1.4 }).status, 'irregular');
    assert.equal(linearity({ t20: 1.2, t20r2: 0.999, t30: 1.25 }).status, 'straight');
    for (const s of ['s1', 's2']) {
        const d = local.epidaurus[s];
        assert.equal(
            Object.values(d.quality).reduce((a, r) => a + r.n, 0),
            228,
        );
        assert(d.quality.irregular.n > 0);
        const matched = d.rows.filter((r) =>
            [r.t20.observed, r.t20.pooled, r.t20.aperture].every(Number.isFinite),
        );
        for (const k of ['pooled', 'aperture']) {
            const errs = matched.map((r) => Math.abs(r.t20.observed - r.t20[k]));
            const q = d.t20.paired[k];
            assert.equal(q.n, matched.length);
            near(q.mae, errs.reduce((a, b) => a + b, 0) / errs.length);
            near(q.worst, Math.max(...errs));
        }
        assert(d.t20.paired.aperture.mae < d.t20.paired.pooled.mae);
        assert(d.t20.paired.aperture.worst < 0.7);
        const largest = d.rows[d.worst[0] - 1].t20;
        near(Math.abs(largest.observed - largest.aperture), d.t20.all.aperture.worst);
        assert(d.c80.common.aperture.mae < d.c80.common.pooled.mae);
    }
});
test('figure assignment uses distance order and reports the unresolved arc', () => {
    for (const source of ['A1', 'A2']) {
        const x = arcScore(arcs.receivers, source);
        const p = source === 'A1' ? local.epidaurus.central : local.epidaurus.elevated;
        assert.equal(x.symbols, source === 'A1' ? 14 : 15);
        assert.equal(x.common.single.n, source === 'A1' ? 4 : 5);
        assert.equal(x.rows.flatMap((r) => r.points).length, 15);
        near(x.common.aperture.mae, p.common.aperture.mae);
        const r = arcs.receivers.map((v) => ({ ...v, aperture: { ...v.aperture, t30: 77 } }));
        assert.deepEqual(
            arcScore(r, source).rows.map((v) => v.points),
            x.rows.map((v) => v.points),
        );
        assert.equal(x.symbols, symbols[source].flat().length);
        assert(x.distanceBias > 5);
    }
    const e = local.epidaurus;
    assert(e.central.common.aperture.mae > e.central.common.pooled.mae);
    assert(e.june.common.aperture.mae < e.june.common.single.mae);
    for (const r of e.monitor.rows) assert.equal(r.observed === null, [8, 10].includes(r.id));
});
test('high-resolution air loss agrees with separate integration on a uniform linear frequency axis', () => {
    const c = { temp: 20, rh: 50, id: 'kanheri' };
    const n = 8192,
        lo = 4000 / Math.SQRT2,
        freq = Array.from({ length: n }, (_, i) => lo * (1 + (i + 0.5) / n));
    const db = air(c, freq).db;
    for (const [model, exponent] of [
        ['pink', -1],
        ['falling', -2],
        ['white', 0],
    ]) {
        const rates = octaveAir({ c: { ...c, airModel: model } })[5];
        assert.equal(rates.length, 48);
        near(quantile(4000, 0, model), lo);
        near(quantile(4000, 1, model), 2 * lo);
        const w = freq.map((x) => (x / 4000) ** exponent);
        for (const d of [10, 350, 1200]) {
            const x =
                w.reduce((s, v, i) => s + v * 10 ** ((-db[i] * d) / 10), 0) /
                w.reduce((a, b) => a + b, 0);
            near(airEnergy(rates, d), x, 0.00006);
        }
    }
});
test('no capsule or target frequency can supply its own extended prediction', () => {
    const q = capsuleFolds();
    for (const [index, r] of q.rows.entries()) {
        const k = r.capsule - 1;
        const modified = caveChannels.map((values, i) =>
            values.map((t, j) => (i === k || j === index % 6 ? 99 : t)),
        );
        const ends = extra.map(([h, vs]) => [h, vs.map((v, i) => (i === k ? 99 : v))]);
        const newrow = capsuleFolds(modified, ends).rows[index];
        near(r.six, newrow.six);
        near(r.extended, newrow.extended);
    }
    assert.equal(q.all.extended.n, 24);
    near(q.all.extended.mae, local.kanheri.all.extended.mae);
    assert(q.all.extended.worst > q.all.six.worst);
});
test('independent uncalibrated Pantheon crowd recordings cannot serve as impulse decays', () => {
    assert.equal(new Set(ambient.map((r) => r.sha256)).size, 2);
    for (const r of ambient) {
        assert.equal(r.t20, null);
        assert.equal(r.t30, null);
        assert.equal(r.bands.length, 6);
        assert(r.bands.every((b) => b.above35 === 0 && b.maxContrastDb < 35 && b.spreadDb > 0));
    }
});
test('double-density mode reproduces both full maps at the four sensitivity anchors', () => {
    for (const k of ['s1', 's2']) {
        const r = convergence(k);
        assert.equal(r.moves.n, 228);
        assert.equal(r.base.n, r.dense.n);
        for (const s of stability[k]) {
            near(s.double, dense[k].rows[s.index - 1].t20, 2e-6);
            assert(s.ears.every(Number.isFinite));
            assert.equal(s.shifts.length, 4);
        }
    }
    const g = build(
        { id: 'epidaurus', campaign: 's1', temp: 14, rh: 86, sampling: 'dense', probe: 207 },
        false,
    );
    const [x, y, z] = g.probe.L;
    near(midband(evaluate(g, { x, y, z }).response, 't20'), dense.s1.rows[207].t20);
});
