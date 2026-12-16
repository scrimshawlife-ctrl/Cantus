// Receiver geometry from Angelakis, Rindel and Gade (2011), figs. 1-2.
// Nominal row centre, ray direction and emitter elevation are approximate.
// This program has no input from the symbols in Fig. 3c.
import { build } from './atlas/buildings.mjs';
import { evaluate } from './atlas/decay.mjs';
import { midband, linearity } from './atlas/linearity.mjs';
import { readFile, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
const designs = [
    { source: 'A1', S: [0, 1.5, 0] },
    { source: 'A2', S: [-5, 3.8, Math.sqrt(14.8 ** 2 - 25)] },
];
function scene(temp = 20) {
    const g = build({ id: 'epidaurus', temp, rh: 50, pattern: 'omni' }, false);
    g.rayCount = 16384;
    return g;
}
function predict(g, S, radius, degrees, height = 1.2) {
    const a = (degrees * Math.PI) / 180,
        x = radius * Math.sin(a),
        z = -radius * Math.cos(a),
        y = g.ground(x, z) + height;
    assert(g.walkable(x, z));
    const result = {
        S,
        L: [x, y, z],
        radius,
        degrees,
        distance: Math.hypot(x - S[0], y - S[1], z - S[2]),
    };
    for (const mode of ['single', 'pooled', 'aperture']) {
        g.c.sampling = mode;
        const { response } = evaluate(g, { x, y, z }, null, false, S);
        result[mode] = {
            t30: midband(response, 't30'),
            t20: midband(response, 't20'),
            c80: midband(response, 'c80'),
            quality: response.slice(2, 4).map((r) => linearity(r).status),
        };
    }
    return result;
}
const receivers = [];
for (const { source, S } of designs) {
    const g = scene();
    for (const row of [5, 15, 25, 39, 49]) {
        const a = g.seating;
        const radius = a.r + (row - 0.5) * a.step + (row > 34 ? a.gap : 0);
        for (const [sector, degrees] of Object.entries({ U: -21, Q: -61, M: -94 })) {
            receivers.push({ source, row, sector, ...predict(g, S, radius, degrees) });
        }
    }
}
const june = scene(25);
const positions = [15.63, 31.75, 57.6].map((radius) => predict(june, [0, 1.7, 0], radius, 21));
const patras = [3, 5, 7, 8, 9, 10].map((receiver) => {
    const g = build({ id: 'epidaurus', pattern: 'monitor', probe: receiver - 1 }, false);
    const { S, L } = g.probe;
    return {
        receiver,
        ...predict(
            g,
            S,
            Math.hypot(L[0], L[2]),
            (Math.atan2(L[0], -L[2]) * 180) / Math.PI,
            L[1] - g.ground(L[0], L[2]),
        ),
    };
});
const file = 'docs/validation/arcs-predictions.json';
const data =
    JSON.stringify(
        { receivers, positions, patras },
        (_, v) => (typeof v === 'number' ? +v.toFixed(7) : v),
        2,
    ) + '\n';
if (process.argv.includes('--check'))
    assert.equal((await readFile(file, 'utf8')).replaceAll('\r', ''), data);
else await writeFile(file, data);
console.log(
    'Angelakis predictions',
    receivers.length,
    'June',
    positions.length,
    'Patras',
    patras.length,
);
