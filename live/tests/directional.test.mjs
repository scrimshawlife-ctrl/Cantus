import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from '../atlas/buildings.mjs';
import { mapPairs } from '../atlas/probes.mjs';
import { rowCoordinate, wingRadius } from '../atlas/epidaurus.mjs';
import { scatterBranch, lateralRay, lateralDensity } from '../atlas/lateral.mjs';
import { sampleField, redistribute } from '../atlas/outdoor.mjs';
import { evaluate, outdoorStep } from '../atlas/decay.mjs';
import { midband } from '../atlas/linearity.mjs';
import central from '../../docs/validation/eindhoven.json' with { type: 'json' };
import offset from '../../docs/validation/offset.json' with { type: 'json' };
import caseOne from '../../docs/validation/ensemble-s1.json' with { type: 'json' };
import summary from '../../docs/validation/ensemble.json' with { type: 'json' };
import other from '../../docs/validation/risers.json' with { type: 'json' };
import recordings from '../../docs/validation/patras-long.json' with { type: 'json' };
const near = (a, b, e = 1e-8) =>
    assert(Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) < e, a + ' vs ' + b);
const config = { id: 'epidaurus', campaign: 's1', probe: 10, temp: 14, rh: 86, sampling: 'ensemble' };
test('Wings are tangent, symmetric and invertible. The marked receiver stays on the correct tread.', () => {
    for (const radius of [12.2, 32, 58.98]) {
        for (const degrees of [0, 74, 75, 75.01, 85, 95, 105]) {
            const a = (degrees * Math.PI) / 180;
            const r = wingRadius(radius, a);
            near(r, wingRadius(radius, -a));
            if (degrees <= 75) near(r, radius);
            else assert(r > radius);
            const x = r * Math.sin(a),
                z = -r * Math.cos(a);
            near(rowCoordinate(x, z), radius);
            if (degrees >= 75)
                near(
                    Math.hypot(
                        x + 3.5 * Math.sin((75 * Math.PI) / 180),
                        z - 3.5 * Math.cos((75 * Math.PI) / 180),
                    ),
                    radius + 3.5,
                );
        }
    }
    const g = build(config, false);
    assert.equal(g.threeCentres, true);
    assert.equal(g.probe.L[1], g.ground(g.probe.L[0], g.probe.L[2]) + 0.8);
    for (const [campaign, field] of [
        ['s1', central],
        ['s2', offset],
    ]) {
        const points = mapPairs(campaign);
        assert.equal(points.length, 228);
        for (const [i, p] of points.entries()) {
            assert.equal(p.radius, field.records[i].radius);
            assert.equal(p.degrees, field.records[i].degrees);
            assert(g.walkable(p.L[0], p.L[2]));
        }
    }
});
test('A vertical joint has a normalized receiver lobe and conserves ray inclination', () => {
    for (const y of [-0.99, -0.55, 0, 0.3, 0.99]) {
        for (const k of [1.7, 3, 15, 100]) {
            let sum = 0;
            const N = 1024;
            for (let i = 0; i < N; i++) {
                const elevation = (2 * (i + 0.5)) / N - 1;
                // Azimuthal cosine integral is two, gain is relative to 4 pi.
                sum += lateralDensity(elevation, Math.sqrt(1 - elevation ** 2), y, k) / (Math.PI * N);
            }
            near(sum, 1, 1e-7);
        }
        for (const u of [0, 0.1, 0.5, 0.8, 0.999]) {
            const v = lateralRay([0, 0, 1], y, u);
            near(Math.hypot(...v), 1);
            near(v[1], y);
            assert(v[2] >= 0);
        }
    }
});
test('Secondary edges redistribute energy without gain or a zero-probability bass branch', () => {
    const base = [0.68, 0.46, 0.28, 0.16, 0.13, 0.17],
        wide = [0.83, 0.51, 0.28, 0.16, 0.13, 0.17];
    const fan = scatterBranch(wide, base, wide, 0),
        diffuse = scatterBranch(wide, base, wide, 0.99999);
    assert(fan.fan && !diffuse.fan);
    for (let i = 0; i < 6; i++) {
        near(0.95 * fan.energy[i] + 0.05 * diffuse.energy[i], wide[i]);
        const s = base[i];
        for (const width of [0.1, 0.4, 1, 40]) {
            const split = redistribute(
                s,
                { width, cos2: 0.8, distance: 24, secondary: true },
                42,
                500,
                343,
            );
            assert(split >= s && split <= 1);
            near(1 - split + (split - s) + s, 1);
        }
    }
});
test('The uncalibrated solver reproduces a marked seat when both measured maps are inaccessible', () => {
    const fields = [central, offset];
    const saved = fields.map((x) => Object.getOwnPropertyDescriptor(x, 'records'));
    try {
        for (const v of fields)
            Object.defineProperty(v, 'records', {
                get() {
                    throw Error('Measured field read by uncalibrated solver');
                },
                configurable: true,
            });
        const g = build(config, false),
            [x, y, z] = g.probe.L;
        const r = evaluate(g, { x, y, z }, null, true);
        assert.equal(r.calibration, null);
        near(midband(r.response, 't20'), caseOne.rows[10].t20, 1e-6);
        assert(r.response.every((q) => q.tail.length > 0 && q.tail.every(Number.isFinite)));
        assert.equal(evaluate(g, { x: x + 0.08, y, z }).calibration, null);
    } finally {
        fields.forEach((x, i) => Object.defineProperty(x, 'records', saved[i]));
    }
});
test('The combined model averages scattered energy before direct paths and regressions', () => {
    const run = (sampling) => {
        const g = build({ ...config, sampling }, false);
        return sampleField(g, g.probe.S, g.probe.L, outdoorStep, 512);
    };
    const x = run('ensemble'),
        a = run('directional'),
        b = run('edges');
    assert(x[2].some((v, i) => v !== a[2][i]));
    for (let i = 0; i < 6; i++)
        for (let j = 0; j < x[i].length; j++) assert.equal(x[i][j], (a[i][j] + b[i][j]) / 2);
});
test('Reference metrics keep all usable positions, reversals and missing slopes visible', () => {
    assert.equal(recordings.observations.length, 6);
    assert.equal(other.external.patrasT30.after.n, 6);
    for (const row of recordings.observations) {
        assert(row.bands.every((b) => b.snr >= 45 && b.t30r2 < 0.99));
        near(row.t30, row.withoutSubtraction, 0.00005);
    }
    for (const [k, n] of [
        ['s1', 226],
        ['s2', 228],
    ]) {
        const v = summary[k];
        assert.equal(v.t20.after.n, n);
        assert(v.t20.after.mae < v.t20.before.mae);
        assert(v.t20.worse > 0);
        assert.equal(v.t20.worst.length, 10);
    }
});
