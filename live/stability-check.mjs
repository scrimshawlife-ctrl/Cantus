// Diagnostic only. Fixed prior extremes and current extremes, no refitting.
import { build } from './atlas/buildings.mjs';
import { evaluate, analyzeImpulse } from './atlas/decay.mjs';
import { midband } from './atlas/linearity.mjs';
import { mapPairs } from './atlas/probes.mjs';
import { impulse } from './atlas/kernel.mjs';
import benchmarks from '../docs/validation/local.json' with { type: 'json' };
import { readFile, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';

function study(campaign) {
    const q = benchmarks.epidaurus[campaign];
    const points = [q.oldWorst[0], q.worst[0]];
    const pairs = mapPairs(campaign);
    const make = (seed, rays) => {
        const g = build(
            { id: 'epidaurus', campaign, temp: 14, rh: 86, probe: 0, sampling: 'aperture', seed },
            false,
        );
        g.rayCount = rays;
        return g;
    };
    const original = make(846, 16384);
    const rows = points.map((index) => {
        const {
            S,
            L: [x, y, z],
        } = pairs[index - 1];
        const result = evaluate(original, { x, y, z }, null, true, S);
        const t20 = midband(result.response, 't20');
        assert(Math.abs(t20 - q.rows[index - 1].t20.aperture) < 1e-5);
        const ears = impulse(result, 0, 48000, 1).channels.map((c) =>
            midband(analyzeImpulse(c, 48000).metrics, 't20'),
        );
        const shifts = [
            [-0.5, 0],
            [0.5, 0],
            [0, -0.1],
            [0, 0.1],
        ].map(([angle, dy]) => {
            const a = (angle * Math.PI) / 180;
            const pose = {
                x: x * Math.cos(a) - z * Math.sin(a),
                z: z * Math.cos(a) + x * Math.sin(a),
                y: y + dy,
            };
            assert(original.walkable(pose.x, pose.z));
            return {
                angle,
                dy,
                t20: midband(evaluate(original, pose, null, false, S).response, 't20'),
            };
        });
        return { index, t20, observed: q.rows[index - 1].t20.observed, shifts, ears };
    });
    for (const [test, seed, count] of [
        ['repeat', 43751, 16384],
        ['double', 846, 32768],
    ]) {
        const g = make(seed, count);
        for (const r of rows) {
            const {
                S,
                L: [x, y, z],
            } = pairs[r.index - 1];
            r[test] = midband(evaluate(g, { x, y, z }, null, false, S).response, 't20');
        }
    }
    return rows;
}
const data = { s1: study('s1'), s2: study('s2') };
const text = JSON.stringify(data, (_, v) => (typeof v === 'number' ? +v.toFixed(6) : v), 2) + '\n';
const file = 'docs/validation/seat-stability.json';
if (process.argv.includes('--check'))
    assert.equal((await readFile(file, 'utf8')).replaceAll('\r', ''), text);
else await writeFile(file, text);
console.log(file);
