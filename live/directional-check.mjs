// Predictions are produced by directional-predict.mjs separately.
import { readFile, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { stats } from './local-study.mjs';
import baseline from '../docs/validation/local.json' with { type: 'json' };
import comparisons from '../docs/validation/calibration.json' with { type: 'json' };
const finite = process.argv.includes('--finite');
const ensemble = process.argv.includes('--ensemble');
const refined = finite || ensemble || process.argv.includes('--refined');
const stem = finite ? 'finite' : ensemble ? 'ensemble' : refined ? 'risers' : 'directional';
const read = async (k) =>
    JSON.parse(await readFile('docs/validation/' + stem + '-' + k + '.json', 'utf8'));
const others = await read('other');
const saved = async (name) => JSON.parse(await readFile('docs/validation/' + name + '.json', 'utf8'));
const combined = finite ? await saved('ensemble') : null;
const valid = Number.isFinite;
const mean = (a) => (a.every(valid) ? a.reduce((s, v) => s + v, 0) / a.length : null);
function compare(rows) {
    const available = rows.filter((q) => valid(q.observed));
    const common = available.filter((q) => valid(q.before) && valid(q.after));
    const a = (q) => Math.abs(q.before - q.observed),
        b = (q) => Math.abs(q.after - q.observed);
    return {
        available: available.length,
        prior: available.filter((q) => valid(q.before)).length,
        now: available.filter((q) => valid(q.after)).length,
        before: stats(common, (q) => q.before - q.observed),
        after: stats(common, (q) => q.after - q.observed),
        improved: common.filter((q) => b(q) < a(q)).length,
        worse: common.filter((q) => b(q) > a(q)).length,
        worst: common
            .slice()
            .sort((x, y) => b(y) - b(x))
            .slice(0, 10)
            .map((q) => q.point),
    };
}
async function study(key) {
    const original = baseline.epidaurus[key];
    const [main, repeat, dense] = await Promise.all([
        read(key),
        read(key + '-repeat'),
        read(key + '-dense'),
    ]);
    assert.equal(main.rows.length, 228);
    const forMetric = (k) =>
        main.rows.map((q, i) => {
            const b = original.rows[i],
                r = repeat.rows[i],
                d = dense.rows[i];
            assert.deepEqual(
                [q.point, q.radius, q.degrees, r.point, d.point],
                [b.point, b.radius, b.degrees, b.point, b.point],
            );
            return {
                point: q.point,
                degrees: q.degrees,
                before: b[k].aperture,
                after: q[k],
                observed: b[k].observed,
                repeat: r[k],
                dense: d[k],
            };
        });
    const rows = forMetric('t20');
    const reference = finite ? (await saved('ensemble-' + key)).rows : null;
    const paired = (metric, subset = () => true) =>
        compare(
            forMetric(metric)
                .map((q, i) => {
                    assert.equal(reference[i].point, q.point);
                    return { ...q, before: reference[i][metric] };
                })
                .filter(subset),
        );
    const withRun = (key) => compare(rows.map((q) => ({ ...q, after: q[key] })));
    const explored = (p) => p % 6 === 4 || p % 13 === 3 || p === 38 || p === 208;
    const changes = (key) =>
        stats(rows, (q) => (valid(q.after) && valid(q[key]) ? q[key] - q.after : null));
    const straight = (rows) => rows.filter((q) => q.quality.every((x) => x === 'straight')).length;
    return {
        vsCombined: finite
            ? {
                  t20: paired('t20'),
                  c80: paired('c80'),
                  flanks: paired('t20', (r) => Math.abs(r.degrees) >= 75),
                  core: paired('t20', (r) => Math.abs(r.degrees) < 45),
                  lowerWings: paired(
                      't20',
                      (r) => Math.abs(r.degrees) >= 75 && main.rows[r.point - 1].radius <= 39.5,
                  ),
                  upperWings: paired(
                      't20',
                      (r) => Math.abs(r.degrees) >= 75 && main.rows[r.point - 1].radius > 39.5,
                  ),
              }
            : undefined,
        t20: compare(rows),
        c80: compare(forMetric('c80')),
        flanks: compare(rows.filter((q) => Math.abs(q.degrees) >= 75)),
        core: compare(rows.filter((q) => Math.abs(q.degrees) < 45)),
        unused: !refined && key === 's1' ? compare(rows.filter((q) => !explored(q.point))) : undefined,
        repeat: withRun('repeat'),
        dense: withRun('dense'),
        repeatChange: changes('repeat'),
        denseChange: changes('dense'),
        straight: [straight(original.rows), straight(main.rows)],
        extremes: rows
            .filter((q) => main.rows[q.point - 1].ears)
            .map((q) => ({ ...q, ears: main.rows[q.point - 1].ears })),
    };
}
function external() {
    const cases = {};
    const add = (key, rows) => {
        cases[key] = { ...compare(rows), rows };
    };
    for (const [source, name] of [
        ['A1', 'central'],
        ['A2', 'elevated'],
    ]) {
        const values = others.receivers.filter((q) => q.source === source);
        add(
            name,
            baseline.epidaurus[name].rows.map((r) => {
                const data = r.points.map((k) => values.find((q) => q.sector + q.row === k).t30);
                return { point: r.group, before: r.aperture, after: mean(data), observed: r.observed };
            }),
        );
    }
    for (const key of ['monitor', 'june']) {
        add(
            key,
            baseline.epidaurus[key].rows.map((r, i) => {
                const value = others[key][i];
                if (key === 'monitor') assert.equal(value.receiver, r.id);
                return {
                    point: r.id,
                    before: r.aperture,
                    after: key === 'monitor' ? value.t20 : value.t30,
                    observed: r.observed,
                };
            }),
        );
    }
    for (const { x, height, rows } of comparisons.epidaurus.balloon) {
        add(
            'balloon-' + x + '-' + height,
            rows.map((r) => ({
                point: r.receiver,
                before: r.raw,
                after: others.balloon.find(
                    (q) => q.x === x && q.h === height && q.receiver === r.receiver,
                ).t30,
                observed: r.observed,
            })),
        );
    }
    return cases;
}
const [s1, s2] = await Promise.all([study('s1'), study('s2')]);
const result = { s1, s2, external: external() };
if (refined) {
    const observed = JSON.parse(await readFile('docs/validation/patras-long.json', 'utf8'));
    const rows = observed.observations.map(({ receiver: point, t30 }) => {
        const prediction = others.monitor.find((r) => r.receiver === point);
        return { point, before: prediction.priorT30, after: prediction.t30, observed: t30 };
    });
    result.external.patrasT30 = { ...compare(rows), rows };
}
if (finite) {
    const remaining = await saved('patras-remaining');
    const original = await saved('patras-long');
    assert.equal(remaining.archive, original.archive);
    for (const [key, trial] of Object.entries(result.external)) {
        const ref = combined.external[key].rows;
        const rows = trial.rows.map((q, i) => {
            assert.deepEqual(
                [q.point, q.observed == null ? null : +q.observed.toFixed(6)],
                [ref[i].point, ref[i].observed],
            );
            if (key === 'patrasT30')
                assert.equal(
                    others.monitor.find((x) => x.receiver === q.point).combinedT30,
                    ref[i].after,
                );
            return { ...q, before: ref[i].after };
        });
        trial.vsCombined = compare(rows);
    }
    assert.deepEqual(
        remaining.observations.map((q) => q.receiver),
        [1, 2, 4, 6],
    );
    const rows = remaining.observations.map(({ receiver: point, t30 }) => {
        const p = others.monitor.find((q) => q.receiver === point);
        return { point, observed: t30, before: p.priorT30, combined: p.combinedT30, after: p.t30 };
    });
    result.external.remaining = {
        ...compare(rows),
        rows,
        vsCombined: compare(rows.map((q) => ({ ...q, before: q.combined }))),
    };
}
const path = 'docs/validation/' + stem + '.json';
const value = JSON.stringify(result, (_, v) => (typeof v === 'number' ? +v.toFixed(6) : v), 2) + '\n';
if (process.argv.includes('--check'))
    assert.equal((await readFile(path, 'utf8')).replaceAll('\r', ''), value);
else await writeFile(path, value);
console.log(path);
