// Uses the S1 receiver list and weather. Does not load the S2 contours.
import { build } from './atlas/buildings.mjs';
import { evaluate } from './atlas/decay.mjs';
import data from '../docs/validation/eindhoven.json' with { type: 'json' };
import { readFile, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
const rays = 16384;
const which = process.argv.includes('--development') ? 's1' : 's2';
const S = which === 's1' ? [0, 1.5, 0] : [-5.75, 1.5, 3.55];
function predict(outdoor, seed) {
    const g = build({ id: 'epidaurus', outdoor, temp: 14, rh: 86, seed }, false);
    g.rayCount = rays;
    const vals = data.records.map(({ radius, degrees }) => {
        const a = (degrees * Math.PI) / 180,
            x = radius * Math.sin(a),
            z = -radius * Math.cos(a),
            y = g.ground(x, z) + 0.8;
        assert(g.walkable(x, z));
        const { response } = evaluate(g, { x, y, z }, null, false, S);
        const band = (k) =>
            Number.isFinite(response[2][k]) && Number.isFinite(response[3][k])
                ? (response[2][k] + response[3][k]) / 2
                : null;
        return { t20: band('t20'), c80: band('c80') };
    });
    return vals;
}
const baseline = predict('rc3', 846),
    transport = predict('transport', 846),
    repeat = predict('transport', 9107);
const rows = data.records.map(({ radius, degrees }, i) => ({
    radius,
    degrees,
    baseline: baseline[i],
    transport: transport[i],
    repeat: repeat[i],
}));
const result = { S, source: which, temp: 14, rh: 86, rays, seeds: [846, 9107], rows };
const filename = 'docs/validation/' + which + '-predictions.json';
const raw = JSON.stringify(result, (_, v) => (typeof v === 'number' ? +v.toFixed(6) : v), 2) + '\n';
if (process.argv.includes('--check'))
    assert.equal((await readFile(filename, 'utf8')).replaceAll('\r', ''), raw);
else await writeFile(filename, raw);
console.log(filename, rows.length);
