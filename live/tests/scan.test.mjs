import assert from 'node:assert/strict';
import test from 'node:test';
import { findStaffs } from '../maker/staff.mjs';
import { analyzePage } from '../maker/heads.mjs';
import { pitch, readings, printedDrive } from '../maker/score-events.mjs';
import { target } from './print-fixture.mjs';

import { shapes } from '../maker/symbols.mjs';
// Controlled printed-symbol tests use the reader's own glyph set.
// Independent outline and skew checks use the ellipse in print-fixture.
function printedGlyph(clef, head = 'black', mark = null, dot = false, beams = 0) {
    const { gray, width, height } = target({ head: false, gap: 12 });
    const ink = (x, y) => (gray[y * width + x] = 0);
    function stamp(name, x, y) {
        const [w, base, ...rows] = shapes[name];
        for (const [j, bits] of rows.entries())
            for (let i = 0; i < w; i++) if (Math.floor(bits / 2 ** i) % 2) ink(x + i, y + j - base);
    }
    stamp(clef, 40, { treble: 132, bass: 108, alto: 120 }[clef]);
    if (mark) stamp(mark, 405, 126);
    stamp(head, 418, 126);
    if (head !== 'whole')
        for (let y = 84; y <= 126; y++) {
            ink(431, y);
            ink(432, y);
        }
    for (let k = 0; k < beams; k++)
        for (let j = 0; j < 6; j++) for (let x = 431; x < 459; x++) ink(x, 84 + 10 * k + j);
    if (dot) for (let x = 439; x <= 443; x++) for (let y = 124; y <= 128; y++) ink(x, y);
    return analyzePage(findStaffs(gray, width, height)).rows[0];
}
test('standard staff glyphs recover clef, hollow heads, a single dot and explicit accidentals', () => {
    for (const clef of ['treble', 'bass', 'alto']) {
        for (const [glyph, beats] of [
            ['black', 1],
            ['half', 2],
            ['whole', 4],
        ]) {
            const row = printedGlyph(clef, glyph);
            assert.equal(row.clef, clef);
            assert.equal(row.notes.length, 1);
            assert.equal(row.notes[0].step, -1);
            assert.equal(row.notes[0].beats, beats);
        }
        for (const [mark, alter] of [
            ['sharp', 1],
            ['natural', 0],
            ['flat', -1],
        ]) {
            const row = printedGlyph(clef, 'black', mark);
            assert.equal(row.notes.length, 1);
            assert.equal(row.notes[0].accidental, alter);
        }
        assert.equal(printedGlyph(clef, 'black', null, true).notes[0].beats, 1.5);
    }
});
function read(options = {}) {
    const { gray, width, height } = target(options);
    return { ...analyzePage(findStaffs(gray, width, height)), number: 1 };
}
test('beam thickness is still measured where a beam crosses a printed line', () => {
    for (const beams of [1, 2])
        assert.equal(
            printedGlyph('treble', 'black', null, false, beams).notes[0].beats,
            1 / 2 ** beams,
        );
});
test('individual staff positions, deskew, paper curvature and ledger lines', () => {
    for (const params of [
        {},
        { step: 3 },
        { step: -6 },
        { step: 7 },
        { step: 0, gap: 10 },
        { gap: 22 },
        { skew: 0.063 },
        { skew: -0.04, bend: 6 },
        { broken: true },
    ]) {
        const page = read(params);
        assert.equal(page.rows.length, 1);
        assert.ok(Math.abs(page.slope - (params.skew || 0)) < 0.004);
        const row = page.rows[0];
        assert.equal(row.weakClef, true, 'A missing clef must be flagged');
        assert.equal(row.notes.length, 1);
        assert.equal(row.notes[0].step, params.step ?? -1);
        assert.equal(row.notes[0].beats, 1);
    }
    const drive = printedDrive([read()]);
    assert.equal(drive.entries[0].hz, 440);
    assert.equal(drive.scan.uncertain, 1);
    assert.equal(drive.seconds, 0.5);
});
test('empty staves, insufficient lines and invalid dimensions cannot create a hall', () => {
    for (const params of [{ head: false }, { lines: 4 }, { lines: 0, head: false }]) {
        const page = read(params);
        assert.equal(page.rows.length, 0);
        assert.throws(() => printedDrive([page]), /at least one/);
    }
    assert.throws(() => findStaffs(new Uint8Array(8), 400, 300), /dimensions/);
});
test('clefs, key, same-octave accidentals and resets at barlines', () => {
    for (const [clef, name] of Object.entries({ treble: 'B4', bass: 'D3', alto: 'C4', tenor: 'A3' }))
        assert.equal(pitch({ clef, key: 0 }, { step: 0 }).name, name);
    const a = read().rows[0];
    a.key = 1;
    assert.equal(pitch(a, { step: 4 }).name, 'F♯5');
    a.key = -1;
    assert.equal(pitch(a, { step: 0 }).name, 'B♭4');
    a.bars = [80];
    a.notes = [
        { step: 0, x: 10, accidental: 0 },
        { step: 0, x: 35 },
        { step: -7, x: 43 },
        { step: 0, x: 85 },
    ];
    assert.deepEqual(
        readings(a).map((q) => q.name),
        ['B4', 'B4', 'B♭3', 'B♭4'],
    );
});
test('aligned staves sound together, separate systems and pages advance independently', () => {
    const a = read(),
        b = read(),
        blank = read({ head: false });
    blank.number = 2;
    b.number = 3;
    const bass = structuredClone(a.rows[0]);
    bass.clef = 'bass';
    bass.joined = true;
    a.rows.push(bass);
    a.rows[0].notes[0].checked = true;
    a.rows[0].notes[0].uncertain = false;
    let drive = printedDrive([a, blank, b]);
    assert.equal(drive.seconds, 1);
    assert.deepEqual(drive.scan, {
        pages: 3,
        skipped: [2],
        small: [],
        staves: 3,
        systems: 2,
        notes: 3,
        uncertain: 2,
        tempoAssumption: 120,
    });
    assert.equal(drive.entries.length, 2);
    a.enabled = false;
    assert.deepEqual(printedDrive([a, b]).scan.skipped, [1]);
    a.enabled = true;
    bass.joined = false;
    assert.equal(printedDrive([a, b]).seconds, 1.5);
    bass.enabled = false;
    const single = printedDrive([a]);
    assert.equal(single.entries.length, 1);
    assert.equal(single.scan.uncertain, 0);
    assert.equal(single.scan.notes, 1);
    a.rows[0].enabled = false;
    assert.throws(() => printedDrive([a]), /at least one/);
});
