import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readDrive } from '../maker/input.mjs';
import { calibrationWave } from './native-project.mjs';

test('Zero-byte recordings are rejected before reading bytes or requesting media metadata', async () => {
    // Chromium reports a range error if asked for the metadata of an empty Blob.
    for (const ext of ['wav', 'flac', 'mp3', 'm4a', 'ogg']) {
        const file = new File([], 'empty.' + ext);
        let reads = 0;
        file.arrayBuffer = async () => {
            reads++;
            return new ArrayBuffer(0);
        };
        await assert.rejects(readDrive(file), /recording is empty/i, file.name);
        assert.equal(reads, 0, file.name);
    }
    const recovered = await readDrive(new File([calibrationWave()], 'empty.wav'));
    assert.equal(recovered.kind, 'Recording');
    assert.ok(Math.abs(recovered.entries[0].hz - 347) < 0.51);
});
