// Independent acquisition. No Rees decay values or scores are read here.
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { build } from './atlas/buildings.mjs';
import { level, theatreLayout } from './atlas/epidaurus.mjs';
import { midband } from './atlas/linearity.mjs';
import { adjustLate, outdoorStep, outdoorResponse } from './atlas/decay.mjs';
import { sampleField } from './atlas/outdoor.mjs';
import { paths } from './atlas/paths.mjs';
import { interpolateSeat } from './spectral-methods.mjs';
import reference from '../docs/validation/eindhoven.json' with { type: 'json' };

const config = { id: 'epidaurus', temp: 20, rh: 50, sampling: 'aperture', pattern: 'omni', seed: 846 };
const g = build(config, false);
g.rayCount = 16384;
const describe = (r) => ({
    t30: r.slice(2, 4).map((q) => q.t30),
    mean: midband(r, 't30'),
    t20: midband(r, 't20'),
});
const rows = [];
for (const [x, height] of [
    [6.7, 1.2],
    [5, 1.2],
    [6.7, 0.8],
    [6.7, 1.5],
]) {
    const S = [x, 1.5, 0];
    for (const [receiver, radius, degrees] of [
        [1, 53, 0],
        [2, 53, 45],
        [3, 35, 47],
    ]) {
        const a = (degrees * Math.PI) / 180;
        const L = [radius * Math.sin(a), level(theatreLayout, radius) + height, -radius * Math.cos(a)];
        const route = paths(g, S, L);
        const field = sampleField(g, S, L, outdoorStep, g.rayCount);
        const target = interpolateSeat(reference.records, { radius, degrees }, 'external');
        const tuned = adjustLate(field, route, target);
        rows.push({
            receiver,
            S,
            height,
            L,
            radius,
            degrees,
            raw: describe(outdoorResponse(field, route)),
            target,
            beta: tuned.beta,
            transfer: describe(outdoorResponse(tuned.field, route)),
        });
    }
}
const file = 'docs/validation/balloon-predictions.json';
const value =
    JSON.stringify(
        { config, rays: g.rayCount, rows },
        (_, v) => (typeof v === 'number' ? +v.toFixed(6) : v),
        2,
    ) + '\n';
if (process.argv.includes('--check'))
    assert.equal((await readFile(file, 'utf8')).replaceAll('\r', ''), value);
else await writeFile(file, value);
console.log(rows.slice(0, 3).map((q) => [q.receiver, q.raw.mean, q.transfer.mean]));
