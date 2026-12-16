import { build } from './atlas/buildings.mjs';
import { mapPairs } from './atlas/probes.mjs';
import { sampleField } from './atlas/outdoor.mjs';
import { outdoorResponse, outdoorStep } from './atlas/decay.mjs';
import { paths } from './atlas/paths.mjs';
import { midband } from './atlas/linearity.mjs';
import { stats } from './local-study.mjs';
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';

// Test only the stochastic part. Retain the same finite image events in
// both directions so that the difference has an unambiguous cause.
const campaign = process.argv[2];
const sampling = process.argv[3];
assert(
    ['s1', 's2'].includes(campaign) &&
        ['aperture', 'directional', 'edges', 'ensemble', 'finite'].includes(sampling),
);
const seats = [2, 11, 38, 95, 105, 126, 147, 175, 190, 204, 209, 226];
const g = build({ id: 'epidaurus', sampling, campaign, probe: 0, temp: 14, rh: 86 }, false);
const pairs = mapPairs(campaign);
const archive = {
    aperture: campaign + '-footprint',
    directional: 'directional-' + campaign,
    edges: 'risers-' + campaign,
    finite: 'finite-' + campaign,
    ensemble: 'ensemble-' + campaign,
};
const reference = JSON.parse(await readFile('docs/validation/' + archive[sampling] + '.json', 'utf8'));
const rows = seats.map((point) => {
    const { S, L } = pairs[point - 1];
    L[1] = g.ground(L[0], L[2]) + 0.8;
    const route = paths(g, S, L);
    const reverse = outdoorResponse(sampleField(g, L, S, outdoorStep, g.rayCount), route);
    const forward = reference.rows[point - 1];
    const pair = (k) => ({ forward: forward[k], reverse: midband(reverse, k) });
    return { point, t20: pair('t20'), c80: pair('c80') };
});
const score = (k) =>
    stats(rows, (r) =>
        Number.isFinite(r[k].reverse) && Number.isFinite(r[k].forward)
            ? r[k].reverse - r[k].forward
            : null,
    );
const out = { campaign, sampling, rows, t20: score('t20'), c80: score('c80') };
const json = JSON.stringify(out, (_, v) => (typeof v === 'number' ? +v.toFixed(6) : v), 2) + '\n';
const path = 'docs/validation/reverse-' + sampling + '-' + campaign + '.json';
if (process.argv.includes('--check'))
    assert.equal((await readFile(path, 'utf8')).replaceAll('\r', ''), json);
else await writeFile(path, json);
console.log(campaign, sampling, out.t20.mae, out.c80.mae);
