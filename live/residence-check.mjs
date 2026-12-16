import { writeFile, readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { build } from './atlas/buildings.mjs';
import { probes } from './atlas/probes.mjs';
import { coefficients } from './atlas/decay.mjs';
import { residence, rayResidence } from './atlas/residence.mjs';
const records = {};
for (const id of ['rome', 'kanheri', 'karnak', 'athens', 'nara']) {
    const g = build({ id }, false);
    const expected = residence(coefficients(g, 2));
    const positions = new Map();
    for (const { L } of probes(id)) positions.set(L.join('/'), L);
    const rows = [...positions.values()].map((L) => {
        const zone = g.zone(L[0], L[2], L[1]);
        const runs = [471, 9871].map((seed) => rayResidence(g, L, 1024, seed));
        const avg = (k) => (runs[0][k] + runs[1][k]) / 2;
        return {
            L,
            zone: g.cells[zone].name,
            diffuse: expected[zone],
            short: avg('short'),
            long: avg('long'),
            repeat: Math.abs(runs[0].short - runs[1].short),
            runs,
        };
    });
    const mean = (k) => rows.reduce((s, r) => s + r[k], 0) / rows.length;
    records[id] = {
        hz: 500,
        count: 2048,
        rows,
        short: mean('short'),
        long: mean('long'),
        diffuse: mean('diffuse'),
        repeat: mean('repeat'),
    };
    console.log(id, rows.length, mean('short'), mean('long'), mean('diffuse'), mean('repeat'));
}
const path = 'docs/validation/residence.json',
    data = JSON.stringify(records, (_, v) => (typeof v === 'number' ? +v.toFixed(8) : v), 2) + '\n';
if (process.argv.includes('--check'))
    assert.equal(data, (await readFile(path, 'utf8')).replaceAll('\r', ''));
else await writeFile(path, data);
