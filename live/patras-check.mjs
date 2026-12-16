// Reproduce from the original university archive, without extracting files to disk.
// node live/patras-check.mjs <epidaurus-measurements.zip> [--test] [--check]
import { readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { inflateRawSync, crc32 } from 'node:zlib';
import assert from 'node:assert/strict';
import { build } from './atlas/buildings.mjs';
import { development, patrasPairs } from './atlas/epidaurus.mjs';
import { paths } from './atlas/paths.mjs';
import { outdoorStep, outdoorResponse, descriptors } from './atlas/decay.mjs';
import { openField } from './atlas/outdoor.mjs';
import { octave } from './atlas/octave.mjs';
import { bands } from './atlas/catalog.mjs';

const hash = (v) => createHash('sha256').update(v).digest('hex');
const expected = '415d10d488759657ef9c92b82a3dbc246a306c34696a8d7ff4cf16fe46bbdb7d';
const file = await readFile(process.argv[2]);
assert.equal(hash(file), expected, 'Expected the original April 2004 S1 archive');
const remaining = process.argv.includes('--remaining');
const longDecay = process.argv.includes('--long-decay');
assert(!remaining || longDecay);
const testing = longDecay || process.argv.includes('--test'),
    checking = process.argv.includes('--check');
const lock = 'docs/validation/patras-predictions.json',
    resultPath = 'docs/validation/patras.json';
const rate = 44100,
    mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
const serialize = (v) =>
    JSON.stringify(v, (_, x) => (typeof x === 'number' ? +x.toFixed(7) : x), 2) + '\n';
async function record(path, value) {
    if (checking) assert.equal((await readFile(path, 'utf8')).replaceAll('\r', ''), serialize(value));
    else await writeFile(path, serialize(value));
}
function read(number) {
    assert(testing || development.includes(number));
    const end = file.lastIndexOf(Buffer.from('504b0506', 'hex'));
    let cursor = file.readUInt32LE(end + 16);
    while (cursor < end) {
        assert.equal(file.readUInt32LE(cursor), 0x02014b50);
        const size = file.readUInt32LE(cursor + 20),
            len = file.readUInt16LE(cursor + 28);
        const name = file.toString('ascii', cursor + 46, cursor + 46 + len);
        if (name === `r${number}w_a.txt`) {
            const start = file.readUInt32LE(cursor + 42);
            assert.equal(file.readUInt32LE(start), 0x04034b50);
            const off = start + 30 + file.readUInt16LE(start + 26) + file.readUInt16LE(start + 28);
            const raw = inflateRawSync(file.subarray(off, off + size), { maxOutputLength: 1300000 });
            assert.equal(crc32(raw), file.readUInt32LE(cursor + 16));
            const v = raw.toString('ascii').trim().split(/\s+/).map(Number);
            const header = v.length - rate;
            assert.ok(header === 0 || header === 3);
            if (header) {
                assert.equal(v[0], 1);
                assert(Math.abs(v[1] - 1000 / rate) < 1e-10);
                assert.equal(v[2], rate);
            }
            const samples = Float32Array.from(v.slice(header));
            assert(samples.every(Number.isFinite));
            return { samples, header };
        }
        cursor += 46 + len + file.readUInt16LE(cursor + 30) + file.readUInt16LE(cursor + 32);
    }
    throw Error('Missing R' + number);
}
function condensed(a) {
    const mid = (k, n) => {
        const v = a.slice(2, 2 + n).map((x) => x[k]);
        return v.every(Number.isFinite) ? mean(v) : null;
    };
    return { c80: mid('c80', 3), d50: mid('d50', 2), t20: mid('t20', 2), ts: mid('ts', 2) };
}
function extract(receiver) {
    const { samples, header } = read(receiver);
    // These one-second records already start at the arrival. No peak alignment
    // between microphones or arbitrary time offset is applied.
    const byBand = bands.map((hz) => {
        const q = octave(samples, rate, hz);
        const h = new Float64Array(2000);
        q.forEach((v, i) => (h[Math.floor((i * 2000) / rate)] += v * v));
        const floor = mean(h.slice(-160)),
            peak = Math.max(...h);
        const snr = 10 * Math.log10(peak / Math.max(1e-25, floor));
        const raw = descriptors(h, outdoorStep, snr);
        const m = descriptors(
            h.map((x) => Math.max(0, x - floor)),
            outdoorStep,
            snr,
        );
        return {
            c80: m.c80,
            d50: m.d50,
            t20: m.t20,
            t20r2: m.t20r2,
            ...(longDecay ? { t30: m.t30, t30r2: m.r2, noSubtraction: raw.t30 } : {}),
            ts: m.ts,
            snr,
            uncorrected: raw.c80,
        };
    });
    return { header, ...condensed(byBand), byBand };
}
function errors(pairs, k) {
    const a = pairs.map((x) => x[k]).filter(Number.isFinite);
    return a.length
        ? {
              n: a.length,
              mae: mean(a.map(Math.abs)),
              bias: mean(a),
              rmse: Math.sqrt(mean(a.map((v) => v * v))),
              worst: Math.max(...a.map(Math.abs)),
          }
        : null;
}
function model(g, { S, L }, count) {
    const route = paths(g, S, L),
        energy = openField(g, S, L, outdoorStep, count);
    return (scale) => {
        const response = outdoorResponse(energy, route, scale);
        const byBand = response.map(({ c80, d50, t20, t20r2, ts }) => ({ c80, d50, t20, t20r2, ts }));
        return { ...condensed(byBand), byBand };
    };
}
if (longDecay) {
    const observations = (remaining ? development : [3, 5, 7, 8, 9, 10]).map((receiver) => {
        const bands = extract(receiver).byBand.slice(2, 4);
        const both = (k) =>
            bands.every((r) => Number.isFinite(r[k])) ? mean(bands.map((r) => r[k])) : null;
        return {
            receiver,
            t30: both('t30'),
            t20: both('t20'),
            withoutSubtraction: both('noSubtraction'),
            bands,
        };
    });
    await record(
        remaining ? 'docs/validation/patras-remaining.json' : 'docs/validation/patras-long.json',
        { archive: expected, observations },
    );
    console.log(observations.map((r) => [r.receiver, r.t30, r.withoutSubtraction]));
} else if (!testing) {
    const g = build({ id: 'epidaurus', outdoor: 'rc3' }, false),
        pairs = patrasPairs();
    const training = development.map((receiver) => ({ receiver, ...extract(receiver) }));
    const solver = pairs.map((p) => model(g, p, 16384));
    // A single bounded correction to scattered and unresolved higher-order energy.
    // Minimise signed mean C80 residual on the development receivers.
    const baseline = mean(training.map((r) => r.c80));
    let lo = 1 / 64,
        hi = 4,
        best = 1,
        error = Infinity;
    for (let i = 0; i < 14; i++) {
        const value = Math.sqrt(lo * hi);
        const bias = mean(training.map((r) => solver[r.receiver - 1](value).c80 - r.c80));
        if (Math.abs(bias) < error) {
            best = value;
            error = Math.abs(bias);
        }
        if (bias > 0) lo = value;
        else hi = value;
    }
    const scale = +best.toFixed(7);
    const predictions = pairs.map((p, i) => ({ ...p, raw: solver[i](1), adjusted: solver[i](scale) }));
    const scenarios = {
        lower: patrasPairs(0.8),
        higher: patrasPairs(1.5),
        slant: patrasPairs(1.2, true),
        coarse: pairs,
        live: pairs,
    };
    for (const [name, list] of Object.entries(scenarios))
        list.forEach((p, i) => {
            const { byBand, ...score } = model(
                g,
                p,
                name === 'live' ? 2048 : name === 'coarse' ? 8192 : 16384,
            )(scale);
            predictions[i][name] = score;
        });
    const value = {
        archive: expected,
        source: 'https://ancientacoustics2011.upatras.gr/extra.html',
        scale,
        baseline,
        training,
        predictions,
    };
    await record(lock, value);
    console.log(
        'Development only',
        scale,
        training.map((r) => [
            r.receiver,
            r.c80,
            r.t20,
            solver[r.receiver - 1](1).c80,
            solver[r.receiver - 1](scale).c80,
        ]),
    );
    console.log('Lock', hash(serialize(value)));
} else {
    const original = (await readFile(lock, 'utf8')).replaceAll('\r', '');
    const data = JSON.parse(original);
    assert.equal(data.archive, expected);
    const test = data.predictions.filter((p) => !p.training);
    assert.deepEqual(
        test.map((x) => x.receiver),
        [3, 5, 7, 8, 9, 10],
    );
    const pairs = test.map((p) => {
        const m = extract(p.receiver);
        const diff = (q, k) =>
            Number.isFinite(m[k]) && Number.isFinite(p[q][k]) ? p[q][k] - m[k] : null;
        return {
            receiver: p.receiver,
            measured: m,
            raw: diff('raw', 'c80'),
            profile: diff('adjusted', 'c80'),
            constant: data.baseline - m.c80,
            d50: diff('adjusted', 'd50'),
            t20: diff('adjusted', 't20'),
            live: diff('live', 'c80'),
            coarse: diff('coarse', 'c80'),
            lower: diff('lower', 'c80'),
            higher: diff('higher', 'c80'),
            slant: diff('slant', 'c80'),
        };
    });
    const scores = Object.fromEntries(
        Object.keys(pairs[0])
            .slice(2)
            .map((k) => [k, errors(pairs, k)]),
    );
    await record(resultPath, { lock: hash(original), pairs, scores });
    console.log(scores);
}
