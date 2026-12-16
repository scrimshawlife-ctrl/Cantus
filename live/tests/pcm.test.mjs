import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calibrationWave } from './native-project.mjs';
import { readDrive } from '../maker/input.mjs';
import { checkSamples, pcmLayout } from '../maker/pcm.mjs';

const read = (bytes) => readDrive(new File([bytes], 'measurement.wav'));

test('Decoded recording limits cover all channels before spectrum analysis', () => {
    checkSamples(8, 6000000);
    for (const count of [0, 9, 1.5, NaN])
        assert.throws(() => checkSamples(count, 24000), /channels/);
    for (const length of [6000001, 0, Infinity, NaN])
        assert.throws(() => checkSamples(8, length), /sample limit/);
    const data = Uint8Array.from(calibrationWave());
    assert.equal(pcmLayout(data.buffer).frames, 24000);
    // Compressed formats must go through media metadata, even in a WAV container.
    new DataView(data.buffer).setUint16(20, 0x55, true);
    assert.equal(pcmLayout(data.buffer), null);
});

test('A PCM WAV can drive a design when Web Audio is unavailable', async () => {
    const drive = await read(calibrationWave());
    assert.equal(drive.kind, 'Recording');
    assert.equal(drive.seconds, 1);
    assert.ok(Math.abs(drive.entries[0].hz - 347) < 0.51);
});

test('PCM preserves antiphase channels, native rate and odd chunk alignment', async () => {
    const mono = calibrationWave();
    for (const bits of [8, 16, 24, 32]) {
        const size = bits / 8;
        const bytes = Buffer.alloc(54 + 24000 * 2 * size);
        mono.copy(bytes, 0, 0, 36);
        bytes.writeUInt32LE(bytes.length - 8, 4);
        bytes.writeUInt16LE(2, 22);
        bytes.writeUInt32LE(48000, 24);
        bytes.writeUInt32LE(48000 * size * 2, 28);
        bytes.writeUInt16LE(size * 2, 32);
        bytes.writeUInt16LE(bits, 34);
        bytes.write('JUNK', 36);
        bytes.writeUInt32LE(1, 40);
        bytes.write('data', 46);
        bytes.writeUInt32LE(bytes.length - 54, 50);
        for (let i = 0; i < 24000; i++) {
            const value = Math.round(mono.readInt16LE(44 + 2 * i) * 2 ** (bits - 16));
            for (let ch = 0; ch < 2; ch++) {
                const sample = ch === 0 ? value : -value;
                const pos = 54 + (2 * i + ch) * size;
                if (bits === 8) bytes[pos] = 128 + sample;
                else bytes.writeIntLE(sample, pos, size);
            }
        }
        const drive = await read(bytes);
        assert.equal(drive.seconds, 0.5);
        assert.ok(Math.abs(drive.entries[0].hz - 694) < 0.51);
    }
});

test('PCM reader rejects truncation, bad format, rate, alignment, data length and silence', async () => {
    for (const [at, n] of [
        [0, 0],
        [8, 0],
        [16, 1],
        [20, 3],
        [22, 0],
        [24, 0],
        [28, 1],
        [32, 4],
        [34, 12],
        [40, 0xffffffff],
        [40, 21],
    ]) {
        const bytes = calibrationWave();
        bytes.writeUInt16LE(n & 65535, at);
        await assert.rejects(read(bytes), /PCM WAV/);
    }
    await assert.rejects(read(calibrationWave().subarray(0, 80)), /PCM WAV/);
    await assert.rejects(read(calibrationWave().fill(0, 44)), /No measurable sound/);
});
