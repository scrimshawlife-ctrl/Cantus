// Frozen RC4 map coordinates. No measured decay or clarity enters the transport.
import { build } from './atlas/buildings.mjs';
import { mapPairs } from './atlas/probes.mjs';
import { evaluate } from './atlas/decay.mjs';
import { offsets } from './atlas/outdoor.mjs';
import { readFile, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';

const source = process.argv.includes('--development') ? 's1' : 's2';
const config = { id: 'epidaurus', campaign: source, probe: 0, temp: 14, rh: 86, sampling: 'pooled' };
const g = build(config, false);
const rows = mapPairs(source).map(({ radius, degrees, S, L: [x, y, z] }) => {
    const { response } = evaluate(g, { x, y, z }, null, false, S);
    const band = (k) =>
        Number.isFinite(response[2][k]) && Number.isFinite(response[3][k])
            ? (response[2][k] + response[3][k]) / 2
            : null;
    return { radius, degrees, t20: band('t20'), c80: band('c80') };
});
const result = { source, config, seeds: offsets.map((v) => g.c.seed + v), rays: g.rayCount, rows };
const file = 'docs/validation/' + source + '-pooled.json';
const value = JSON.stringify(result, (_, v) => (typeof v === 'number' ? +v.toFixed(6) : v), 2) + '\n';
if (process.argv.includes('--check'))
    assert.equal(value, (await readFile(file, 'utf8')).replaceAll('\r', ''));
else await writeFile(file, value);
console.log(file, rows.length, rows.filter((r) => r.t20 != null).length);
