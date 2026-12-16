import s1 from '../docs/validation/s1-predictions.json' with { type: 'json' };
import s2 from '../docs/validation/s2-predictions.json' with { type: 'json' };
import first from '../docs/validation/eindhoven.json' with { type: 'json' };
import second from '../docs/validation/offset.json' with { type: 'json' };
import { readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
const digest = '95252e0c72d5fa0466c1ed03737e996f2d5405d2387987e7bae887791c6a2920';
const file = (await readFile('docs/validation/s2-predictions.json', 'utf8')).replaceAll('\r', '');
assert.equal(createHash('sha256').update(file).digest('hex'), digest);
const avg = (xs) => (xs.length ? xs.reduce((s, v) => s + v, 0) / xs.length : null);
const valid = Number.isFinite;
const keys = ['c80', 't20'];
const base = Object.fromEntries(
    keys.map((k) => [k, avg(first.records.map((r) => r[k]).filter(valid))]),
);
function score(k, records, range) {
    const usable = records.filter((r) => valid(r[k]));
    const common = usable.filter((r) => valid(r.transport[k]) && valid(r.baseline[k]));
    function metrics(rows, pred) {
        const e = rows.map((r) => pred(r) - r[k]);
        return {
            n: rows.length,
            mae: avg(e.map(Math.abs)),
            bias: avg(e),
            rmse: rows.length ? Math.sqrt(avg(e.map((x) => x * x))) : null,
        };
    }
    function group(sub) {
        const rows = common.filter(sub);
        const rep = rows.filter((r) => valid(r.repeat[k]));
        return {
            n: rows.length,
            measured: avg(rows.map((v) => v[k])),
            baseline: metrics(rows, (r) => r.baseline[k]),
            transport: metrics(rows, (r) => r.transport[k]),
            constant: metrics(rows, () => base[k]),
            repeat: metrics(rep, (r) => r.repeat[k]),
            seedDifference: avg(rep.map((r) => Math.abs(r.repeat[k] - r.transport[k]))),
        };
    }
    return {
        available: usable.length,
        oldSupport: usable.filter((r) => valid(r.baseline[k])).length,
        newSupport: usable.filter((r) => valid(r.transport[k])).length,
        all: group(() => true),
        centre: group((r) => Math.abs(r.degrees) < 45),
        flank: group((r) => Math.abs(r.degrees) >= 75),
        interior: group(
            (r) =>
                r[k] > range[0] + 0.04 * (range[1] - range[0]) &&
                r[k] < range[1] - 0.04 * (range[1] - range[0]),
        ),
    };
}
function study(source, measurements, limits) {
    const rows = source.rows.map((p, i) => {
        const m = measurements.records[i];
        assert.equal(m.radius, p.radius);
        assert.equal(m.degrees, p.degrees);
        return { ...m, ...p };
    });
    const totals = Object.fromEntries(keys.map((k) => [k, score(k, rows, limits[k])]));
    return { S: source.S, totals };
}
const result = {
    digest,
    base,
    s1: study(s1, first, { t20: [0.8, 1.8], c80: [0, 15] }),
    s2: study(s2, second, { t20: [0.6, 2], c80: [2, 18] }),
};
const path = 'docs/validation/transfer.json';
const data = JSON.stringify(result, (_, v) => (typeof v === 'number' ? +v.toFixed(6) : v), 2) + '\n';
if (process.argv.includes('--check'))
    assert.equal(data, (await readFile(path, 'utf8')).replaceAll('\r', ''));
else await writeFile(path, data);
for (const source of ['s1', 's2'])
    for (const k of keys) {
        const v = result[source].totals[k],
            q = v.all;
        console.log(
            source,
            k,
            v.available,
            v.oldSupport,
            v.newSupport,
            q.n,
            ...['baseline', 'transport', 'constant', 'repeat'].map((n) => q[n].mae.toFixed(4)),
            q.transport.bias.toFixed(4),
            q.seedDifference.toFixed(3),
        );
    }
