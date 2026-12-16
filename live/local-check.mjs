import { build } from './atlas/buildings.mjs';
import { simulatePairs, probes, summary } from './atlas/probes.mjs';
import { arcScore, mapScore, capsuleFolds, repeat } from './local-study.mjs';
import s1 from '../docs/validation/eindhoven.json' with { type: 'json' };
import s2 from '../docs/validation/offset.json' with { type: 'json' };
import model1 from '../docs/validation/s1-predictions.json' with { type: 'json' };
import model2 from '../docs/validation/s2-predictions.json' with { type: 'json' };
import p1 from '../docs/validation/s1-pooled.json' with { type: 'json' };
import p2 from '../docs/validation/s2-pooled.json' with { type: 'json' };
import a1 from '../docs/validation/s1-footprint.json' with { type: 'json' };
import a2 from '../docs/validation/s2-footprint.json' with { type: 'json' };
import seats from '../docs/validation/arcs-predictions.json' with { type: 'json' };
import decay from '../docs/validation/decay.json' with { type: 'json' };
import { readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
const earlier = decay.epidaurus;
const digest = createHash('sha256');
for (const source of ['arcs-predictions', 's1-footprint', 's2-footprint'])
    digest.update((await readFile('docs/validation/' + source + '.json', 'utf8')).replaceAll('\r', ''));
const fingerprint = digest.digest('hex');
assert.equal(fingerprint, 'a08489f42bdf5070b24e44cbce74bf65dfed4075d95f7688b954e0cc5331ff6a');
function sensitivity(id) {
    const points = probes(id).slice(0, id === 'rome' ? 12 : 16);
    const metric = id === 'rome' ? 't30' : 't10';
    return ['reference', 'pink', 'white', 'falling'].map((airModel) => {
        const g = build({ id, airModel }, false);
        const v = simulatePairs(g, points);
        const m = summary(v, metric, 5);
        return { airModel, metric, n: m.valid, mean: m.mean };
    });
}
const result = {
    fingerprint,
    air: { rome: sensitivity('rome'), kanheri: sensitivity('kanheri') },
    kanheri: capsuleFolds(),
    epidaurus: {
        s1: mapScore(s1, model1, p1, a1),
        s2: mapScore(s2, model2, p2, a2),
        central: arcScore(seats.receivers, 'A1'),
        elevated: arcScore(seats.receivers, 'A2'),
        june: repeat(
            seats.positions,
            earlier.june.rows.map((r) => r.observed),
            't30',
        ),
        monitor: repeat(
            seats.patras,
            earlier.monitor.rows.map((r) => r.observed),
            't20',
        ),
    },
};
const text = JSON.stringify(result, (_, v) => (typeof v === 'number' ? +v.toFixed(7) : v), 2) + '\n';
const file = 'docs/validation/local.json';
if (process.argv.includes('--check'))
    assert.equal(text, (await readFile(file, 'utf8')).replaceAll('\r', ''));
else await writeFile(file, text);
console.log(fingerprint);
