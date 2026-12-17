import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { unzipSync } from 'three/addons/libs/fflate.module.js';
import { macKit } from '../mac-kit.mjs';

test('Mac kit includes the supplied document, local launchers and calibration files only', async () => {
    const release = Buffer.from('<title>Cantus Live</title>');
    const zip = await macKit(release);
    const files = unzipSync(zip);
    const get = (name) => Buffer.from(files['Cantus/' + name]);
    assert.deepEqual(get('Cantus Live.html'), release);
    assert.match(get('LICENSE').toString(), /^MIT License\n\nCopyright \(c\) 2026 Daniel Meyer\n/);
    assert.equal(get('Try/Scan.pdf').toString('ascii', 0, 5), '%PDF-');
    assert.equal(get('Try/Score #1.png').toString('hex', 0, 8), '89504e470d0a1a0a');
    assert.equal(get('Try/Measurement.wav').readUInt32LE(24), 24000);
    for (const script of [
        'Start Cantus Live.command',
        'Open File in Safari.command',
        'Start Cantus.command',
    ]) {
        assert.ok(get(script).toString().startsWith('#!/bin/sh\n'));
    }
    const rows = get('SHA256SUMS.txt').toString().trimEnd().split('\n');
    assert.equal(rows.length, Object.keys(files).length - 1);
    const names = new Set();
    for (const row of rows) {
        const [digest, name] = row.split('  ');
        assert.doesNotMatch(name, /(^\/|\.\.|Projects|\.qa\.|node_modules|reports|\.env)/i);
        assert.equal(createHash('sha256').update(get(name)).digest('hex'), digest);
        names.add(name);
    }
    assert.equal(names.size, rows.length);
    assert.deepEqual(await macKit(release), zip);
});
