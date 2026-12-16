import { build } from './atlas/buildings.mjs';
import { mapPairs } from './atlas/probes.mjs';
import { linearity, midband } from './atlas/linearity.mjs';
import { adjustLate, outdoorStep, outdoorResponse, analyzeImpulse } from './atlas/decay.mjs';
import { sampleField } from './atlas/outdoor.mjs';
import { paths } from './atlas/paths.mjs';
import { impulse } from './atlas/kernel.mjs';
import { donorModel } from './atlas/late-field.mjs';
import { interpolateSeat } from './spectral-methods.mjs';
import central from '../docs/validation/eindhoven.json' with { type: 'json' };
import offset from '../docs/validation/offset.json' with { type: 'json' };
import { readFile, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';

const campaign = process.argv.includes('--development') ? 's1' : 's2';
const config = { id: 'epidaurus', campaign, probe: 0, temp: 14, rh: 86, sampling: 'calibrated' };
const g = build(config, false);
const [own, other] =
    campaign === 's1' ? [central.records, offset.records] : [offset.records, central.records];
const rows = mapPairs(campaign).map((p) => {
    const { S, L, seat: point, radius, degrees } = p;
    const route = paths(g, S, L);
    const h = sampleField(g, S, L, outdoorStep, g.rayCount);
    const { target, radii } = donorModel(own, p);
    const fit = adjustLate(h, route, target);
    const checkAudio = (campaign === 's1' ? [208, 38] : [209, 95]).includes(point);
    const raw = outdoorResponse(h, route);
    const response = outdoorResponse(fit.field, route, 1, checkAudio);
    const t20 = midband(response, 't20'),
        c80 = midband(response, 'c80');
    const deltaC80 = c80 - midband(raw, 'c80');
    const relativeEnergy = Math.max(...raw.map((a, i) => Math.abs(response[i].energy / a.energy - 1)));
    assert(Math.abs(deltaC80) < 1e-8 && relativeEnergy < 1e-10);
    assert(t20 === fit.time && fit.raw === midband(raw, 't20'));
    // Alternative fits change only the training subset or donor estimator.
    const sector = adjustLate(h, route, interpolateSeat(own, p, 'sector')).time;
    const transfer = adjustLate(h, route, donorModel(other, p).target).time;
    const ears = checkAudio
        ? impulse({ S, L, route, response, openAir: true }, 0, 48000, 1).channels.map((c) =>
              midband(analyzeImpulse(c, 48000).metrics, 't20'),
          )
        : undefined;
    return {
        point,
        radius,
        degrees,
        raw: fit.raw,
        target,
        radii,
        beta: fit.beta,
        t20,
        c80,
        quality: response.slice(2, 4).map((a) => linearity(a).status),
        sector,
        transfer,
        ears,
    };
});
const file = 'docs/validation/' + campaign + '-calibration.json';
const text =
    JSON.stringify({ config, rows }, (_, v) => (typeof v === 'number' ? +v.toFixed(6) : v), 2) + '\n';
if (process.argv.includes('--check'))
    assert.equal((await readFile(file, 'utf8')).replaceAll('\r', ''), text);
else await writeFile(file, text);
console.log(
    campaign,
    rows.length,
    rows.filter((x) => x.ears),
);
