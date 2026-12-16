import { readFile, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { build } from './atlas/buildings.mjs';
import { evaluate } from './atlas/decay.mjs';
import { cave, pantheon } from './indoor-check.mjs';
import { interpolateSeat, spatialTrend, trend, sector } from './spectral-methods.mjs';
import s1 from '../docs/validation/eindhoven.json' with { type: 'json' };
import s2 from '../docs/validation/offset.json' with { type: 'json' };
import old1 from '../docs/validation/s1-predictions.json' with { type: 'json' };
import old2 from '../docs/validation/s2-predictions.json' with { type: 'json' };
import pool1 from '../docs/validation/s1-pooled.json' with { type: 'json' };
import pool2 from '../docs/validation/s2-pooled.json' with { type: 'json' };
import patras from '../docs/validation/patras.json' with { type: 'json' };
const valid = Number.isFinite;
const mean = (xs) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null);
function stats(rows, key) {
    const d = rows.flatMap((r) => (valid(r.observed) && valid(r[key]) ? [r[key] - r.observed] : []));
    return {
        n: d.length,
        mae: mean(d.map(Math.abs)),
        bias: mean(d),
        rmse: d.length ? Math.sqrt(mean(d.map((x) => x * x))) : null,
    };
}
function compare(rows, keys) {
    return Object.fromEntries(keys.map((k) => [k, stats(rows, k)]));
}
const line = (samples) => {
    const r = samples.filter((v) => valid(v.t20));
    const [a, b] = trend(
        r.map((v) => v.radius),
        r.map((v) => v.t20),
    );
    return (radius) => a + b * radius;
};
function theatre(first) {
    const field = first ? s1.records : s2.records,
        pool = (first ? pool1 : pool2).rows;
    const old = (first ? old1 : old2).rows;
    const base = mean(s1.records.map((r) => r.t20).filter(valid));
    const radial = line(pool);
    const rows = field.map(({ radius, degrees, t20 }, i) => {
        for (const src of [old, pool]) {
            assert.equal(src[i].radius, radius);
            assert.equal(src[i].degrees, degrees);
        }
        const r = { radius, degrees };
        return {
            ...r,
            observed: t20,
            single: old[i].transport.t20,
            pooled: pool[i].t20,
            radial: radial(radius),
            angular: spatialTrend(pool, r),
            ring: interpolateSeat(field, r),
            sector: interpolateSeat(field, r, 'sector'),
            ringMean: mean(field.filter((v) => v.radius !== radius && valid(v.t20)).map((v) => v.t20)),
            sectorMean: mean(
                field
                    .filter((v) => sector(v.degrees) !== sector(degrees) && valid(v.t20))
                    .map((v) => v.t20),
            ),
            ...(first ? {} : { s1: spatialTrend(s1.records, r), constant: base }),
        };
    });
    const methods = [
        'single',
        'pooled',
        'radial',
        'angular',
        'ring',
        'sector',
        'ringMean',
        'sectorMean',
        ...(first ? [] : ['s1', 'constant']),
    ];
    const common = rows.filter(
        (r, i) => valid(r.single) && valid(r.pooled) && valid(old[i].baseline.t20),
    );
    const c = field.map((r, i) => ({
        observed: r.c80,
        single: old[i].transport.c80,
        pooled: pool[i].c80,
    }));
    return {
        all: compare(rows, methods),
        common: compare(common, methods),
        flank: compare(
            rows.filter((r) => Math.abs(r.degrees) >= 75),
            methods,
        ),
        c80: compare(
            c.filter((v) => valid(v.single) && valid(v.pooled)),
            ['single', 'pooled'],
        ),
        rows,
    };
}
function mid(g, [x, y, z], S, k) {
    const res = evaluate(g, { x, y, z }, null, false, S).response;
    const values = [res[2][k], res[3][k]];
    return values.every(valid) ? mean(values) : null;
}
// S. Psarras & M. Kountouras, 2011, Fig. 1 and Fig. 11. The R1–3
// dodecahedron measurement differs from the archived binaural B positions.
// Read T30 only. Use nearby displacements to expose geometry sensitivity.
function june() {
    const readings = [
        [15.63, 0.81, 0.96],
        [31.75, 1.07, 1.21],
        [57.6, 1.07, 1.22],
    ];
    const S = [0, 1.7, 0],
        config = { id: 'epidaurus', temp: 25, rh: 50, pattern: 'omni' };
    const g = build({ ...config, sampling: 'pooled' }, false);
    g.rayCount = 16384;
    // Independently simulate a balanced set of six azimuths per radius.
    // No June observation, including its bearing, enters the range trend.
    const grid = [...new Set(s1.records.map((r) => r.radius))].flatMap((radius) =>
        [-85, -45, -5, 5, 45, 85].map((degrees) => {
            const a = (degrees * Math.PI) / 180,
                x = radius * Math.sin(a),
                z = -radius * Math.cos(a);
            assert.ok(g.walkable(x, z));
            return { radius, degrees, t30: mid(g, [x, g.ground(x, z) + 1.2, z], S, 't30') };
        }),
    );
    const usable = grid.filter((v) => valid(v.t30));
    const [a, b] = trend(
        usable.map((v) => v.radius),
        usable.map((v) => v.t30),
    );
    const rows = readings.map(([r, lo, hi]) => {
        const value = (angle, height, sampling) => {
            const a = (angle * Math.PI) / 180,
                x = r * Math.sin(a),
                z = -r * Math.cos(a);
            assert.ok(g.walkable(x, z));
            g.c.sampling = sampling;
            return mid(g, [x, g.ground(x, z) + height, z], S, 't30');
        };
        return {
            r,
            radial: a + b * r,
            t500: lo,
            t1000: hi,
            observed: (lo + hi) / 2,
            single: value(21, 1.2, 'single'),
            pooled: value(21, 1.2, 'pooled'),
            shiftLeft: value(18, 1.2, 'pooled'),
            shiftRight: value(24, 1.2, 'pooled'),
            low: value(21, 0.8, 'pooled'),
            high: value(21, 1.5, 'pooled'),
        };
    });
    return {
        config,
        S,
        grid,
        usable: usable.length,
        a,
        b,
        rows,
        scores: compare(rows, ['radial', 'single', 'pooled', 'shiftLeft', 'shiftRight', 'low', 'high']),
    };
}
// Earlier published receiver split, retained for a different source pattern.
function monitor() {
    const rows = patras.pairs.map((p) => {
        const g = build({ id: 'epidaurus', pattern: 'monitor', probe: p.receiver - 1 }, false);
        const { S, L } = g.probe;
        const single = mid(g, L, S, 't20');
        g.c.sampling = 'pooled';
        return { receiver: p.receiver, observed: p.measured.t20, single, pooled: mid(g, L, S, 't20') };
    });
    return {
        rows,
        scores: compare(rows, ['single', 'pooled']),
        common: compare(
            rows.filter((v) => valid(v.single) && valid(v.pooled)),
            ['single', 'pooled'],
        ),
    };
}
const study = {
    rome: pantheon(),
    kanheri: cave(),
    epidaurus: {
        s1: theatre(true),
        s2: theatre(false),
        june: june(),
        monitor: monitor(),
    },
};
const json = JSON.stringify(study, (_, x) => (typeof x === 'number' ? +x.toFixed(8) : x), 2) + '\n';
const file = 'docs/validation/decay.json';
if (process.argv.includes('--check'))
    assert.equal(json, (await readFile(file, 'utf8')).replaceAll('\r', ''));
else await writeFile(file, json);
console.log(
    'Pantheon T30',
    study.rome.predicted,
    'Kanheri T10 MAE',
    study.kanheri.mae,
    'S2 simulation by radius',
    study.epidaurus.s2.all.radial.mae,
);
