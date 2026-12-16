// Only coordinate and model inputs. Keep numeric slope results even when
// the regression is unreliable. Report coverage separately.
import { build } from './atlas/buildings.mjs';
import { mapPairs } from './atlas/probes.mjs';
import { evaluate } from './atlas/decay.mjs';
import { linearity, midband } from './atlas/linearity.mjs';
import { offsets } from './atlas/outdoor.mjs';
import { readFile, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
const source = process.argv.includes('--development') ? 's1' : 's2';
const config = { id: 'epidaurus', campaign: source, probe: 0, temp: 14, rh: 86, sampling: 'aperture' };
const g = build(config, false);
const dense = process.argv.includes('--dense');
if (dense) g.rayCount *= 2;
const rows = mapPairs(source).map(({ radius, degrees, S, L: [x, y, z] }) => {
    const { response } = evaluate(g, { x, y, z }, null, false, S);
    const quality = response.slice(2, 4).map(linearity);
    return { radius, degrees, t20: midband(response, 't20'), c80: midband(response, 'c80'), quality };
});
const result = { source, config, rays: g.rayCount, seeds: offsets.map((u) => g.c.seed + u), rows };
const file = 'docs/validation/' + source + (dense ? '-dense.json' : '-footprint.json');
const value = JSON.stringify(result, (_, v) => (typeof v === 'number' ? +v.toFixed(6) : v), 2) + '\n';
if (process.argv.includes('--check'))
    assert.equal((await readFile(file, 'utf8')).replaceAll('\r', ''), value);
else await writeFile(file, value);
console.log(source, rows.length, rows.filter((v) => v.t20 != null).length);
