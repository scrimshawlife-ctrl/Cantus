// Only positions, settings and material priors. Published decay and
// clarity measurements are compared in directional-check.mjs.
import { build } from './atlas/buildings.mjs';
import { mapPairs } from './atlas/probes.mjs';
import { evaluate, analyzeImpulse } from './atlas/decay.mjs';
import { impulse } from './atlas/kernel.mjs';
import { linearity, midband } from './atlas/linearity.mjs';
import { readFile, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';

const mode = process.argv[2];
const finite = process.argv.includes('--finite');
const ensemble = process.argv.includes('--ensemble');
const refined = process.argv.includes('--refined');
assert(['s1', 's2', 'other'].includes(mode));
const run = process.argv.includes('--repeat')
    ? 'repeat'
    : process.argv.includes('--dense')
      ? 'dense'
      : 'primary';
const rays = run === 'dense' ? 32768 : 16384;
const seed = run === 'repeat' ? 43751 : 846;
function make(options = {}) {
    const g = build(
        {
            id: 'epidaurus',
            sampling: finite ? 'finite' : ensemble ? 'ensemble' : refined ? 'edges' : 'directional',
            seed,
            ...options,
        },
        false,
    );
    g.rayCount = rays;
    assert.equal(g.edgeSpread, refined && g.threeCentres);
    return g;
}
function predict(g, S, x, z, height, audio = false) {
    const y = g.ground(x, z) + height;
    assert(g.walkable(x, z));
    const result = evaluate(g, { x, y, z }, null, audio, S);
    const { response: r } = result;
    assert.equal(result.calibration, null);
    const ears = audio
        ? impulse(result, 0, 48000, 1).channels.map((c) =>
              midband(analyzeImpulse(c, 48000).metrics, 't20'),
          )
        : undefined;
    return {
        y,
        distance: result.route.direct,
        t20: midband(r, 't20'),
        t30: midband(r, 't30'),
        c80: midband(r, 'c80'),
        quality: r.slice(2, 4).map((a) => linearity(a).status),
        ears,
    };
}
function map(campaign) {
    const g = make({ campaign, temp: 14, rh: 86, probe: 0 });
    const selected = finite
        ? campaign === 's1'
            ? [11, 38, 208]
            : [95, 204, 209]
        : campaign === 's1'
          ? [38, 208]
          : [95, 209];
    const rows = mapPairs(campaign).map(({ seat: point, radius, degrees, S, L }) => {
        const d = predict(g, S, L[0], L[2], 0.8, run === 'primary' && selected.includes(point));
        return run === 'primary' ? { point, radius, degrees, ...d } : { point, t20: d.t20, c80: d.c80 };
    });
    return { campaign, source: g.source(), rows };
}
function other() {
    const g = make();
    const polar = (S, r, a, h = 1.2, room = g) =>
        predict(room, S, r * Math.sin((a * Math.PI) / 180), -r * Math.cos((a * Math.PI) / 180), h);
    const receivers = [];
    for (const [source, S] of [
        ['A1', [0, 1.5, 0]],
        ['A2', [-5, 3.8, Math.sqrt(14.8 ** 2 - 25)]],
    ]) {
        for (const row of [5, 15, 25, 39, 49]) {
            const a = g.seating;
            const r = a.r + (row - 0.5) * a.step + (row > 34 ? a.gap : 0);
            for (const [sector, degrees] of Object.entries({ U: -21, Q: -61, M: -94 })) {
                receivers.push({ source, row, sector, ...polar(S, r, degrees) });
            }
        }
    }
    const balloon = [];
    for (const [x, h] of [
        [6.7, 1.2],
        [5, 1.2],
        [6.7, 0.8],
        [6.7, 1.5],
    ]) {
        for (const [receiver, r, a] of [
            [1, 53, 0],
            [2, 53, 45],
            [3, 35, 47],
        ]) {
            balloon.push({ receiver, x, h, ...polar([x, 1.5, 0], r, a, h) });
        }
    }
    const j = make({ temp: 25 });
    const june = [15.63, 31.75, 57.6].map((r) => polar([0, 1.7, 0], r, 21, 1.2, j));
    const monitor = (finite ? [3, 5, 7, 8, 9, 10, 1, 2, 4, 6] : [3, 5, 7, 8, 9, 10]).map((receiver) => {
        const room = make({ pattern: 'monitor', probe: receiver - 1 });
        const { S, L } = room.probe;
        const prior =
            refined || ensemble || finite
                ? make({ pattern: 'monitor', probe: receiver - 1, sampling: 'aperture' })
                : null;
        const combined = finite
            ? make({ pattern: 'monitor', probe: receiver - 1, sampling: 'ensemble' })
            : null;
        return {
            receiver,
            combinedT30: combined
                ? predict(combined, combined.probe.S, combined.probe.L[0], combined.probe.L[2], 1.2).t30
                : undefined,
            ...predict(room, S, L[0], L[2], 1.2),
            priorT30: prior
                ? predict(prior, prior.probe.S, prior.probe.L[0], prior.probe.L[2], 1.2).t30
                : undefined,
        };
    });
    return { receivers, balloon, june, monitor };
}
const result = { mode, run, seed, rays, ...(mode === 'other' ? other() : map(mode)) };
const filename =
    (finite
        ? 'docs/validation/finite-'
        : ensemble
          ? 'docs/validation/ensemble-'
          : refined
            ? 'docs/validation/risers-'
            : 'docs/validation/directional-') +
    mode +
    (run === 'primary' ? '' : '-' + run) +
    '.json';
const value = JSON.stringify(result, (_, v) => (typeof v === 'number' ? +v.toFixed(6) : v), 2) + '\n';
if (process.argv.includes('--check'))
    assert.equal((await readFile(filename, 'utf8')).replaceAll('\r', ''), value);
else await writeFile(filename, value);
console.log(filename);
