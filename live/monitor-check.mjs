// Diagnostic only. The real sound source polar data are unavailable.
// Do not transfer the local residual correction to an omnidirectional survey.
import { readFile, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { build } from './atlas/buildings.mjs';
import { paths } from './atlas/paths.mjs';
import { openField } from './atlas/outdoor.mjs';
import { outdoorResponse, outdoorStep } from './atlas/decay.mjs';
import { probes } from './atlas/probes.mjs';
import { outdoorStudy } from './spatial-study.mjs';
const mean = (xs) => xs.reduce((s, x) => s + x, 0) / xs.length;
const fields = outdoorStudy();
function measure(i, order) {
    const g = build(
        { id: 'epidaurus', pattern: order ? 'monitor' : 'omni', beamOrder: order, probe: i },
        false,
    );
    const { S, L } = g.probe;
    const route = paths(g, S, L),
        field = openField(g, S, L, outdoorStep, g.rayCount);
    return (scale) =>
        mean(
            outdoorResponse(field, route, scale)
                .slice(2, 5)
                .map((v) => v.c80),
        );
}
const pairs = probes('epidaurus');
const solvers = pairs.map((_, i) => measure(i, 2));
let lo = 1 / 64,
    hi = 4;
for (let n = 0; n < 16; n++) {
    const gain = Math.sqrt(lo * hi);
    const v = mean(
        pairs.flatMap((p, i) => (p.training ? [solvers[i](gain) - fields.pairs[i].observed] : [])),
    );
    if (v > 0) lo = gain;
    else hi = gain;
}
const scale = +Math.sqrt(lo * hi).toFixed(7);
const rows = pairs.map((p, i) => ({
    receiver: i + 1,
    training: p.training,
    degrees: p.degrees,
    observed: fields.pairs[i].observed,
    omni: measure(i, 0)(1),
    cardioid: measure(i, 1)(1),
    monitor: solvers[i](1),
    narrow: measure(i, 4)(1),
    adjusted: solvers[i](scale),
}));
const scores = {};
for (const key of ['omni', 'cardioid', 'monitor', 'narrow', 'adjusted']) {
    const errs = rows.filter((p) => !p.training).map((p) => p[key] - p.observed);
    scores[key] = {
        bias: mean(errs),
        mae: mean(errs.map(Math.abs)),
        worst: Math.max(...errs.map(Math.abs)),
    };
}
const path = 'docs/validation/monitor.json';
const json =
    JSON.stringify({ scale, rows, scores }, (_, x) => (typeof x === 'number' ? +x.toFixed(7) : x), 2) +
    '\n';
if (process.argv.includes('--check'))
    assert.equal(json, (await readFile(path, 'utf8')).replaceAll('\r', ''));
else await writeFile(path, json);
console.log(scale, scores);
