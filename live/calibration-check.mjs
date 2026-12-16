// Score predictions against separate observations after simulation.
import { readFile, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { robustTime } from './spectral-methods.mjs';
import local from '../docs/validation/local.json' with { type: 'json' };
import decay from '../docs/validation/decay.json' with { type: 'json' };
import s1 from '../docs/validation/s1-calibration.json' with { type: 'json' };
import s2 from '../docs/validation/s2-calibration.json' with { type: 'json' };
import frozen from '../docs/validation/balloon-predictions.json' with { type: 'json' };
import observations from '../docs/validation/decay-sources.json' with { type: 'json' };

const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
function score(rows, k) {
    const e = rows.map((r) => r[k] - r.observed);
    assert(e.length && e.every(Number.isFinite));
    const errors = e.map(Math.abs).sort((x, y) => x - y);
    return {
        n: e.length,
        mae: mean(errors),
        bias: mean(e),
        p90: errors[Math.ceil(0.9 * errors.length) - 1],
        worst: errors.at(-1),
    };
}
function study({ config, rows }) {
    const reference = local.epidaurus[config.campaign];
    const rings = [...new Set(rows.map((q) => q.radius))].sort((a, b) => a - b);
    const all = rows.map((q, i) => {
        const r = reference.rows[i];
        assert.equal(r.point, q.point);
        assert.equal(r.radius, q.radius);
        assert.equal(r.degrees, q.degrees);
        assert.equal(r.t20.aperture, q.raw);
        assert.equal(r.c80.aperture, q.c80);
        const distance = (x) => Math.abs(rings.indexOf(q.radius) - rings.indexOf(x));
        assert(q.radii.every((x) => distance(x) > 1));
        const train = reference.rows.filter(
            (x) => distance(x.radius) > 1 && Number.isFinite(x.t20.observed),
        );
        const constant = mean(train.map((x) => x.t20.observed));
        const shifted = q.raw + mean(train.map((x) => x.t20.observed - x.t20.aperture));
        return { ...q, observed: r.t20.observed, constant, shifted };
    });
    const available = all.filter((q) => Number.isFinite(q.observed));
    const group = (a) =>
        Object.fromEntries(
            ['raw', 'constant', 'shifted', 'target', 't20', 'sector', 'transfer'].map((k) => [
                k,
                score(a, k),
            ]),
        );
    const ae = (r, k) => Math.abs(r[k] - r.observed);
    const worst = available
        .slice()
        .sort((a, b) => ae(b, 't20') - ae(a, 't20'))
        .slice(0, 10)
        .map((r) => r.point);
    const improved = available.filter((q) => ae(q, 't20') < ae(q, 'raw')).length;
    const worsened = available.filter((q) => ae(q, 't20') > ae(q, 'raw')).length;
    const straight = (q) => q.quality.every((v) => v === 'straight');
    return {
        all: group(available),
        flanks: group(available.filter((x) => Math.abs(x.degrees) >= 75)),
        middle: group(available.filter((x) => Math.abs(x.degrees) < 45)),
        worst,
        improved,
        worsened,
        straight: rows.filter(straight).length,
        rawStraight: reference.rows.filter(straight).length,
        maxMismatch: Math.max(...rows.map((q) => Math.abs(q.target - q.t20))),
        maxRate: Math.max(...rows.map((q) => Math.abs(q.beta))),
    };
}
function balloon() {
    const { points, axis, averageY } = observations.epidaurus;
    const seconds = (y) => (1.8 * (y - axis[0])) / (axis[1] - axis[0]);
    const bands = points.map((pair) => [0, 1].map((j) => mean(pair.map((row) => seconds(row[j])))));
    // Check series assignment and axis registration against the mean polyline.
    averageY.forEach((y, j) => assert(Math.abs(seconds(y) - mean(bands.map((row) => row[j]))) < 0.002));
    return [0, 3, 6, 9].map((i) => {
        const rows = frozen.rows
            .slice(i, i + 3)
            .map((q) => ({
                receiver: q.receiver,
                observed: mean(bands[q.receiver - 1]),
                bands: bands[q.receiver - 1],
                raw: q.raw.mean,
                transfer: q.transfer.mean,
            }));
        return {
            x: frozen.rows[i].S[0],
            height: frozen.rows[i].height,
            raw: score(rows, 'raw'),
            transfer: score(rows, 'transfer'),
            rows,
        };
    });
}
function cave() {
    const { outer, aggregate } = observations.kanheri;
    const train = decay.kanheri.six.rows.map((q) => [q.hz, q.observed]);
    const edges = outer.map(({ hz, channels }) => ({
        hz,
        observed: mean(channels.filter(Number.isFinite)),
        predicted: robustTime(train, hz),
    }));
    const meanT10 = mean([
        ...train.map((r) => r[1]),
        ...decay.kanheri.outer.map((r) => r.observed),
        ...edges.map((r) => r.observed),
    ]);
    assert(Math.abs(meanT10 - aggregate) < 0.0005);
    return { edges, meanT10, aggregate };
}
const result = {
    epidaurus: { s1: study(s1), s2: study(s2), balloon: balloon() },
    kanheri: cave(),
    rome: { historical: decay.rome.observed.slice(2, 4), independentVerified: false },
};
const value = JSON.stringify(result, (_, v) => (typeof v === 'number' ? +v.toFixed(6) : v), 2) + '\n';
const path = 'docs/validation/calibration.json';
if (process.argv.includes('--check'))
    assert.equal((await readFile(path, 'utf8')).replaceAll('\r', ''), value);
else await writeFile(path, value);
console.log(path);
