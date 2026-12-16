import test from 'node:test';
import assert from 'node:assert/strict';
import { trainSurvival } from '../atlas/outdoor.mjs';
import summary from '../../docs/validation/finite.json' with { type: 'json' };
import extra from '../../docs/validation/patras-remaining.json' with { type: 'json' };
import primary from '../../docs/validation/finite-s1.json' with { type: 'json' };
import central from '../../docs/validation/eindhoven.json' with { type: 'json' };
import offset from '../../docs/validation/offset.json' with { type: 'json' };
import { build } from '../atlas/buildings.mjs';
import { evaluate } from '../atlas/decay.mjs';
import { midband } from '../atlas/linearity.mjs';
test('Finite return weights are dimensionless, passive and symmetric', () => {
    for (const s of [0, 0.04, 0.5, 1]) {
        assert.equal(trainSurvival(0, 20, s), 1);
        let previous = 1;
        for (const x of [1, 100, 800, 1600, 30000]) {
            const q = trainSurvival(x, 20, s);
            assert(q >= 0 && q <= previous);
            assert.equal(q, trainSurvival(4 * x, 40, -s));
            previous = q;
        }
    }
});
test('The finite experiment retains regressions and distinguishes reserved outcomes', () => {
    for (const key of ['s1', 's2']) {
        const q = summary[key].vsCombined.t20;
        assert.equal(q.after.n, key === 's1' ? 226 : 228);
        assert(q.after.worst < q.before.worst && q.worse > 0);
    }
    assert(summary.s1.vsCombined.t20.after.mae > summary.s1.vsCombined.t20.before.mae);
    assert.deepEqual(
        extra.observations.map((q) => q.receiver),
        [1, 2, 4, 6],
    );
    for (const k of ['central', 'elevated', 'june', 'patrasT30', 'balloon-5-1.2']) {
        const { before, after } = summary.external[k].vsCombined;
        assert(after.mae < before.mae);
    }
    assert(summary.external.remaining.rows.every((q) => q.after > q.observed));
});
test('Live finite returns match the saved impulse metrics without access to contours', () => {
    const maps = [central, offset];
    const descriptors = maps.map((m) => Object.getOwnPropertyDescriptor(m, 'records'));
    try {
        for (const map of maps)
            Object.defineProperty(map, 'records', {
                configurable: true,
                get() {
                    throw Error('Unexpected measurement lookup');
                },
            });
        const g = build(
            { id: 'epidaurus', campaign: 's1', temp: 14, rh: 86, sampling: 'finite', probe: 10 },
            false,
        );
        const [x, y, z] = g.probe.L;
        const result = evaluate(g, { x, y, z }, null, true);
        assert.equal(result.calibration, null);
        for (const k of ['t20', 'c80', 't30'])
            assert(Math.abs(midband(result.response, k) - primary.rows[10][k]) < 1e-6);
        assert(result.response.every((q) => q.tail.some((v) => v > 0)));
    } finally {
        maps.forEach((m, i) => Object.defineProperty(m, 'records', descriptors[i]));
    }
});
