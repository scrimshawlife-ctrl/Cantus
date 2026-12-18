import assert from 'node:assert/strict';
import test from 'node:test';
import { analyzeAudio } from '../maker/analysis.mjs';
import { readDrive } from '../maker/input.mjs';
import { pointSourceBuffer } from '../maker/listener.mjs';
import { pcm } from '../maker/pcm.mjs';
import { calibrationWave } from './native-project.mjs';

const context = {
    createBuffer(count, frames, rate) {
        assert.equal(count, 1);
        const data = new Float32Array(frames);
        return { duration: frames / rate, getChannelData: () => data };
    },
};

test('Web Audio uses the decoded rate and retains both polarities for analysis', async t => {
    const file = new File([calibrationWave()], 'calibration.wav');
    const original = Object.getOwnPropertyDescriptor(globalThis, 'OfflineAudioContext');
    t.after(() => {
        if (original) Object.defineProperty(globalThis, 'OfflineAudioContext', original);
        else delete globalThis.OfflineAudioContext;
    });
    globalThis.OfflineAudioContext = class {
        async decodeAudioData(bytes) {
            const [left] = pcm(bytes).channels;
            const right = left.map(v => -v);
            return {
                sampleRate: 12000, length: left.length, numberOfChannels: 2,
                getChannelData: index => [left, right][index],
            };
        }
    };
    let decoded;
    const drive = await readDrive(file, undefined, (samples, rate) => { decoded = { samples, rate }; });
    assert.equal(decoded.rate, 12000);
    assert.equal(decoded.samples.length, 2);
    assert.equal(drive.seconds, 2);
    assert.ok(Math.abs(drive.entries[0].hz - 173.5) < 0.51);
    const analysis = analyzeAudio(decoded.samples, decoded.rate);
    assert.equal(analysis.source.duration, 2);
    assert.notEqual(analysis.source.classification, 'silent');
});

test('point source preserves a conventional mix and recovers a canceled passage without changing either source', () => {
    const left = new Float32Array(1200).fill(0.25);
    const right = new Float32Array(1200).fill(0.5);
    right.fill(-0.25, 400, 800);
    const original = right.slice();
    const output = pointSourceBuffer(context, [left, right], 8000).getChannelData(0);
    assert.equal(output[200], 0.375);
    assert.equal(output[600], 0.25);
    assert.equal(output[1100], 0.375);
    assert.deepEqual(right, original);
    const inverted = left.map(v => -v);
    assert.deepEqual(pointSourceBuffer(context, [left, inverted], 8000).getChannelData(0), left);
    const silent = new Float32Array(left.length);
    const surround = pointSourceBuffer(context, [silent, left, inverted, silent], 8000);
    assert.deepEqual(surround.getChannelData(0), left);
    assert.deepEqual(pointSourceBuffer(context, [silent, silent], 8000).getChannelData(0), silent);
});

test('playback accepts six minutes of PCM and enforces the import sample budget across channels', () => {
    const source = new Float32Array(360 * 8000);
    source[source.length - 1] = 0.7;
    const result = pointSourceBuffer(context, source, 8000);
    assert.equal(result.duration, 360);
    assert.equal(result.getChannelData(0).at(-1), source.at(-1));
    const over = Array(8).fill(new Float32Array(6000001));
    assert.throws(() => pointSourceBuffer({}, over, 24000), /sample limit/);
    assert.throws(() => pointSourceBuffer({}, [source, source.subarray(1)], 8000), /equally sized/);
    assert.throws(() => pointSourceBuffer({}, [], 8000), /channels/);
    assert.throws(() => pointSourceBuffer({}, source, 0), /decoded recording/);
});
