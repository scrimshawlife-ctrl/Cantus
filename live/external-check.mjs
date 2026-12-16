// Different campaign, unchanged coefficients. Score plot estimates as estimates.
import { readFile, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { build } from './atlas/buildings.mjs';
import { openField } from './atlas/outdoor.mjs';
import { paths } from './atlas/paths.mjs';
import { outdoorResponse, outdoorStep } from './atlas/decay.mjs';
import data from '../docs/validation/eindhoven.json' with { type: 'json' };
import lock from '../docs/validation/patras-predictions.json' with { type: 'json' };

const n = 16384;
const mean = (values) => (values.length ? values.reduce((a, b) => a + b, 0) / values.length : null);
const avg = (r, k) =>
    [r[2], r[3]].every((q) => Number.isFinite(q[k])) ? (r[2][k] + r[3][k]) / 2 : null;
function observation(g, S, radius, degrees, height) {
    const t = (degrees * Math.PI) / 180,
        x = radius * Math.sin(t),
        z = -radius * Math.cos(t);
    const L = [x, g.ground(x, z) + height, z];
    assert(g.walkable(x, z));
    const route = paths(g, S, L),
        field = openField(g, S, L, outdoorStep, n);
    const value = (gain) => {
        const r = outdoorResponse(field, route, gain);
        return { t20: avg(r, 't20'), c80: avg(r, 'c80'), ts: 1000 * avg(r, 'ts') };
    };
    return { L, raw: value(1), profile: value(lock.scale) };
}
const g = build({ id: 'epidaurus', outdoor: 'rc3', temp: 14, rh: 86 }, false);
const rows = data.records.map((r) => ({
    ...r,
    ...observation(g, [0, 1.5, 0], r.radius, r.degrees, 0.8),
}));
function metric(k, which, filter = () => true) {
    const ceiling = k === 'c80' ? 15 : 1.8;
    const usable = rows.filter(
        (r) => filter(r) && Number.isFinite(r[k]) && Number.isFinite(r[which][k]),
    );
    const a = usable.map((r) => r[k]),
        b = usable.map((r) => r[which][k]);
    const observed = mean(a),
        predicted = mean(b);
    let xx = 0,
        yy = 0,
        xy = 0;
    const errors = a.map((v, i) => {
        xx += (v - observed) ** 2;
        yy += (b[i] - predicted) ** 2;
        xy += (v - observed) * (b[i] - predicted);
        return b[i] - v;
    });
    return {
        n: a.length,
        available: rows.filter((r) => filter(r) && r[k] !== null).length,
        observed,
        predicted,
        mae: mean(errors.map(Math.abs)),
        bias: mean(errors),
        correlation: xx * yy ? xy / Math.sqrt(xx * yy) : null,
        ceiling: a.filter((v) => v === ceiling).length,
    };
}
const scores = {};
for (const k of ['c80', 't20']) {
    scores[k] = {};
    for (const name of ['raw', 'profile'])
        scores[k][name] = {
            all: metric(k, name),
            middle: metric(k, name, (r) => Math.abs(r.degrees) < 45),
            lateral: metric(k, name, (r) => Math.abs(r.degrees) >= 75),
            interiorScale: metric(k, name, (r) => (k === 'c80' ? r.c80 < 14.5 : r.t20 < 1.75)),
        };
}
// Rees & James, 2023, Figs. 4 and 6. Approximate plan coordinates only.
// Published centre times do not specify the same filtering. No fit.
const layout = build({ id: 'epidaurus', outdoor: 'rc3' }, false);
const rees = [
    [2, 53, 45, 14],
    [3, 35, 47, 16],
].map(([receiver, r, a, ms]) => {
    const o = observation(layout, [5, 1.5, 0], r, a, 1.2);
    return { receiver, observed: ms, L: o.L, raw: o.raw.ts, profile: o.profile.ts };
});
const out = {
    source: data.source,
    figure: data.figure,
    condition: 'S1 · 14 °C, 86% RH, 1.5 m source, 0.8 m above tread',
    n,
    scale: lock.scale,
    scores,
    rows,
    rees,
};
const result = JSON.stringify(out, (_, v) => (typeof v === 'number' ? +v.toFixed(6) : v), 2) + '\n';
const path = 'docs/validation/external.json';
if (process.argv.includes('--check'))
    assert.equal(result, (await readFile(path, 'utf8')).replaceAll('\r', ''));
else await writeFile(path, result);
console.log(scores.c80.raw.all, scores.c80.profile.all, scores.t20.raw.all, rees);
