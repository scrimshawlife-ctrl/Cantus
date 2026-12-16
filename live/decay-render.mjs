// Local consistency test for the final 48 kHz stereo return. Generated
// broadband probes only. No fitted reference is used in the measurement.
import { readFile, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { build } from './atlas/buildings.mjs';
import { evaluate, analyzeImpulse } from './atlas/decay.mjs';
import { impulse } from './atlas/kernel.mjs';
import study from '../docs/validation/decay.json' with { type: 'json' };
const data = {};
for (const [id, indices] of [
    ['rome', [0, 6, 11]],
    ['kanheri', [0, 8, 15]],
    ['epidaurus', [0, 114, 227]],
]) {
    const fit = study[id].fit,
        metric = fit?.metric ?? 't20';
    const rows = [];
    for (const i of indices) {
        const g = build(
            { id, probe: i, ...(fit ? {} : { campaign: 's2', temp: 14, rh: 86, sampling: 'pooled' }) },
            false,
        );
        const {
            S,
            L: [x, y, z],
        } = g.probe;
        const model = evaluate(g, { x, y, z }, fit, true, S);
        const ir = impulse(model, 0, 48000, 1);
        const ears = ir.channels.map((c) => analyzeImpulse(c, 48000).metrics);
        rows.push({
            position: i + 1,
            model: model.response.map((v) => v[metric]),
            ears: ears.map((ms) => ms.map((m) => m[metric])),
        });
    }
    const results = Array.from({ length: 6 }, (_, i) => {
        const differences = rows.flatMap((r) =>
            r.ears.flatMap((e) =>
                Number.isFinite(e[i]) && Number.isFinite(r.model[i])
                    ? [Math.abs(e[i] - r.model[i])]
                    : [],
            ),
        );
        return {
            n: differences.length,
            mae: differences.length
                ? differences.reduce((p, q) => p + q, 0) / differences.length
                : null,
        };
    });
    data[id] = { metric, rows, results };
    console.log(
        id,
        metric,
        results.map((r) => r.mae?.toFixed(3) + '/' + r.n),
    );
}
const json = JSON.stringify(data, (_, x) => (typeof x === 'number' ? +x.toFixed(7) : x), 2) + '\n';
const file = 'docs/validation/decay-render.json';
if (process.argv.includes('--check'))
    assert.equal(json, (await readFile(file, 'utf8')).replaceAll('\r', ''));
else await writeFile(file, json);
