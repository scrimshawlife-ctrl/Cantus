// Explicit, local-only input. Read only the measured W channels, in memory.
// node live/york-check.mjs path/to/CA-PUB-YM-CH-DataSet-v1.0.zip
import { open, writeFile, mkdir } from 'node:fs/promises';
import { inflateRawSync, crc32 } from 'node:zlib';
import assert from 'node:assert/strict';
import { build } from './atlas/buildings.mjs';
import { microphones, planPairs } from './atlas/york.mjs';
import { analyzeImpulse, calibrate, evaluate } from './atlas/decay.mjs';
import { impulse } from './atlas/kernel.mjs';
import { bands } from './atlas/catalog.mjs';
const file = await open(process.argv[2], 'r');
const read = async (len, off) => {
    const a = Buffer.alloc(len);
    const r = await file.read(a, 0, len, off);
    assert.equal(r.bytesRead, len);
    return a;
};
const records = [];
let pos = 0;
for (let i = 0; i < 32 && records.length < 18; i++) {
    const head = await read(30, pos);
    assert.equal(head.readUInt32LE(), 0x04034b50);
    const size = head.readUInt32LE(18),
        length = head.readUInt16LE(26),
        name = (await read(length, pos + 30)).toString();
    pos += 30 + length + head.readUInt16LE(28);
    const match = name.match(/\/CA-MRIR-YM-CH\/MRIR_YM_S([12])_DO_Sw_R(\d+)_Bformat\.wav$/);
    if (match) {
        assert(size < 9e6);
        const data = inflateRawSync(await read(size, pos), { maxOutputLength: 10e6 });
        assert.equal(crc32(data), head.readUInt32LE(14));
        assert.equal(data.readUInt16LE(20), 3);
        assert.equal(data.readUInt16LE(22), 4);
        assert.equal(data.readUInt32LE(24), 48000);
        const start = data.indexOf('data') + 8;
        assert.equal(start, 58);
        const W = new Float32Array((data.length - start) / 16);
        for (let j = 0; j < W.length; j++) W[j] = data.readFloatLE(start + j * 16);
        const m = analyzeImpulse(W, 48000);
        const source = +match[1] - 1,
            receiver = +match[2];
        assert(planPairs[source].includes(receiver));
        records.push({ source, receiver, training: !source && receiver <= 8, measured: m.metrics });
    }
    pos += size;
}
assert.equal(records.length, 18);
const training = records.filter((q) => q.training);
assert.equal(training.length, 8);
const mean = (v) => v.reduce((a, b) => a + b, 0) / v.length;
const target = bands.map((_, i) => mean(training.map((r) => r.measured[i].t30).filter((x) => x > 0)));
const cases = [0, 1].map((source) => build({ id: 'york', source }, false));
const fit = calibrate(
    cases[0],
    microphones[0],
    { t30: target, source: 'S1 · R01–R08' },
    training.map((row) => ({ pose: microphones[row.receiver - 1], measured: row.measured })),
);
for (const row of records) {
    const g = cases[row.source],
        pose = microphones[row.receiver - 1];
    assert(g.walkable(pose.x, pose.z));
    row.baseline = evaluate(g, pose).response;
    const sim = evaluate(g, pose, fit, true);
    row.fitted = sim.response.map(({ tail, ...rest }) => rest);
    const rendered = impulse(sim, pose.yaw, 48000, 1, null, g.c.seed);
    row.rendered = analyzeImpulse(rendered.channels[0], 48000).metrics;
}
const stats = (method, metric, indices, subset = (rows) => !rows.training) => {
    const errors = [];
    for (const row of records.filter(subset))
        for (const i of indices) {
            const y = row.measured[i][metric],
                x = row[method][i][metric];
            if (Number.isFinite(x) && Number.isFinite(y))
                errors.push((x - y) * (metric === 'c80' ? 1 : 100 / y));
        }
    const ordered = errors.map(Math.abs).sort((a, b) => a - b),
        n = ordered.length;
    const p = (q) => ordered[Math.ceil(q * n) - 1];
    return {
        n,
        excluded: records.filter(subset).length * indices.length - n,
        median: (ordered[(n - 1) >> 1] + ordered[n >> 1]) / 2,
        p90: p(0.9),
        max: p(1),
        bias: mean(errors),
    };
};
const summary = {};
for (const k of ['baseline', 'fitted', 'rendered']) {
    summary[k] = {};
    for (const metric of ['t30', 'edt', 'c80']) {
        summary[k][metric] = {
            speech: stats(k, metric, [2, 3, 4]),
            bands: bands.map((_, i) => stats(k, metric, [i])),
            newReceivers: stats(k, metric, [2, 3, 4], (r) => r.receiver > 8),
        };
    }
}
const out = {
    campaign: 'Álvarez-Morales et al. 2020, York Chapter House, 26 May 2019',
    url: 'https://zenodo.org/records/4040994',
    archiveMD5: 'ade45f29924c5adc936b5a2773c1c063',
    basis: 'Measured normalized B-format W. Figure 1 approximate locations, assumed receiver height 1.2 m. Training S1/R01–08. Holdout S1/R09–10 and S2/all. Published global averages were previously seen. Render uses left channel with full wet gain, before output limiter. Percent errors except C80 in dB.',
    bands,
    fit,
    summary,
};
await file.close();
await mkdir('reports', { recursive: true });
await writeFile('reports/york-check.json', JSON.stringify(out, null, 2));
for (const k of Object.keys(summary))
    console.log(
        k,
        Object.values(summary[k]).map((x) => [x.speech.median.toFixed(3), x.speech.n]),
    );
console.log(
    'Fitted multipliers',
    fit.scales.map((x) => x.toFixed(3)),
    'source measurements',
    records.length,
);
