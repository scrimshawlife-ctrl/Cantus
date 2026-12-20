import assert from 'node:assert/strict';
import test from 'node:test';

import { analyzeEvents, ANALYSIS_SCHEMA } from '../maker/analysis.mjs';
import { abcDrive, isAbcText, parseAbc } from '../maker/abc.mjs';
import { readDrive } from '../maker/input.mjs';
import { isMidiBytes, midiDrive, noteHz, parseMidi } from '../maker/midi.mjs';
import { generateBuildingModel, returningCourtExampleRecipe } from '../maker/proposals.mjs';
import {
    defaultRecipe,
    validateBuildingModel,
    validateMusicalAnalysis,
} from '../maker/schema.mjs';

function encodeVLQ(n) {
    const bytes = [n & 0x7f];
    let v = n >> 7;
    while (v > 0) {
        bytes.unshift((v & 0x7f) | 0x80);
        v >>= 7;
    }
    return bytes;
}

function makeMidiFile({ format = 0, ppqn = 480, tracks = [] }) {
    const chunks = [];
    const header = new Uint8Array(14);
    header.set([0x4d, 0x54, 0x68, 0x64], 0); // MThd
    header.set([0, 0, 0, 6], 4);
    header[8] = (format >> 8) & 0xff;
    header[9] = format & 0xff;
    header[10] = (tracks.length >> 8) & 0xff;
    header[11] = tracks.length & 0xff;
    header[12] = (ppqn >> 8) & 0xff;
    header[13] = ppqn & 0xff;
    chunks.push(header);

    for (const body of tracks) {
        const len = body.length;
        const trk = new Uint8Array(8 + len);
        trk.set([0x4d, 0x54, 0x72, 0x6b], 0); // MTrk
        trk[4] = (len >>> 24) & 0xff;
        trk[5] = (len >>> 16) & 0xff;
        trk[6] = (len >>> 8) & 0xff;
        trk[7] = len & 0xff;
        trk.set(body, 8);
        chunks.push(trk);
    }

    const total = chunks.reduce((s, c) => s + c.length, 0);
    const out = new Uint8Array(total);
    let offset = 0;
    for (const c of chunks) {
        out.set(c, offset);
        offset += c.length;
    }
    return out;
}

test('SMF Format 0 parser supports VLQ, running status, tempo/time/key meta, and produces valid analysis & BuildingModel', async () => {
    // 480 PPQN, 120 BPM (500,000 us/quarter -> 0.5 s per beat), 4/4, G major (1 sharp)
    // Uses running status for sequential Note On / Note Off (velocity=0) notes.
    const trackBytes = [
        // 0: Time sig 4/4
        0x00, 0xff, 0x58, 0x04, 0x04, 0x02, 0x18, 0x08,
        // 0: Key sig G major (sf=1, mi=0)
        0x00, 0xff, 0x59, 0x02, 0x01, 0x00,
        // 0: Tempo 120 BPM (0x07A120) -> clears running status
        0x00, 0xff, 0x51, 0x03, 0x07, 0xa1, 0x20,
        // 0: Note On C4 (60) vel 96
        0x00, 0x90, 60, 96,
        // +480 (0.5 s): running status Note Off C4 (vel 0)
        ...encodeVLQ(480), 60, 0,
        // +0: running status Note On E4 (64) vel 100
        0x00, 64, 100,
        // +480 (1.0 s): running status Note Off E4 (vel 0)
        ...encodeVLQ(480), 64, 0,
        // +0: running status Note On G4 (67) vel 110
        0x00, 67, 110,
        // +960 (2.0 s): Note Off G4
        ...encodeVLQ(960), 0x80, 67, 64,
        // End of track
        0x00, 0xff, 0x2f, 0x00,
    ];

    const midi = makeMidiFile({ format: 0, ppqn: 480, tracks: [trackBytes] });
    assert.equal(isMidiBytes(midi), true);

    const parsed = parseMidi(midi);
    assert.equal(parsed.metadata.format, 0);
    assert.equal(parsed.metadata.timeSignatures[0].numerator, 4);
    assert.equal(parsed.metadata.timeSignatures[0].denominator, 4);
    assert.equal(parsed.metadata.keySignatures[0].label, 'G');
    assert.equal(parsed.events.length, 3);
    assert.ok(Math.abs(parsed.events[0].start - 0) < 1e-6);
    assert.ok(Math.abs(parsed.events[0].end - 0.5) < 1e-6);
    assert.ok(Math.abs(parsed.events[1].start - 0.5) < 1e-6);
    assert.ok(Math.abs(parsed.events[1].end - 1.0) < 1e-6);
    assert.ok(Math.abs(parsed.events[2].start - 1.0) < 1e-6);
    assert.ok(Math.abs(parsed.events[2].end - 2.0) < 1e-6);
    assert.ok(Math.abs(parsed.events[0].hz - noteHz(60)) < 1e-6);

    const drive = midiDrive(midi);
    assert.equal(drive.kind, 'MIDI');
    assert.equal(drive.events.length, 3);

    // readDrive sniffs MThd even with generic .bin extension
    const sniffed = await readDrive(new File([midi], 'prelude.bin'));
    assert.equal(sniffed.kind, 'MIDI');
    assert.equal(sniffed.events.length, 3);

    const analysis = analyzeEvents(drive.events, drive.seconds, { kind: drive.kind, info: drive.info });
    assert.equal(analysis.schema, ANALYSIS_SCHEMA);
    assert.equal(validateMusicalAnalysis(analysis).ok, true);

    const model = generateBuildingModel(analysis, returningCourtExampleRecipe());
    assert.equal(validateBuildingModel(model).ok, true);
});

test('SMF Format 1 parser handles multi-track, tempo map changes, CC64 sustain pedal, and ch 10 percussion filtering', async () => {
    // Track 0: tempo map (0: 120 BPM = 0.5s/beat, 480: 60 BPM = 1.0s/beat) + track name
    const conductorTrack = [
        0x00, 0xff, 0x03, 0x05, 0x54, 0x65, 0x6d, 0x70, 0x6f, // "Tempo"
        0x00, 0xff, 0x58, 0x04, 0x03, 0x02, 0x18, 0x08, // 3/4
        0x00, 0xff, 0x51, 0x03, 0x07, 0xa1, 0x20, // 120 BPM @ tick 0
        ...encodeVLQ(480), 0xff, 0x51, 0x03, 0x0f, 0x42, 0x40, // 60 BPM @ tick 480 (0.5 s)
        0x00, 0xff, 0x2f, 0x00,
    ];

    // Track 1: Melody ch 1 with sustain pedal CC64 holding note past key-off until pedal release
    const melodyTrack = [
        0x00, 0xff, 0x03, 0x05, 0x50, 0x69, 0x61, 0x6e, 0x6f, // "Piano"
        // CC64 pedal down at tick 0
        0x00, 0xb0, 64, 127,
        // A4 (69) on at tick 0 (t=0.0s)
        0x00, 0x90, 69, 100,
        // Key released at tick 480 (t=0.5s), but pedal is down so note keeps sustaining!
        ...encodeVLQ(480), 0x80, 69, 0,
        // Pedal released at tick 960 (at 60 BPM after tick 480, 480 ticks = 1.0s -> t=1.5s)
        ...encodeVLQ(480), 0xb0, 64, 0,
        // End
        0x00, 0xff, 0x2f, 0x00,
    ];

    // Track 2: Channel 10 (0x99 / ch=9) percussion pulses -> filtered into percussionPulses metadata
    const drumTrack = [
        0x00, 0x99, 36, 115, // Kick @ tick 0 (t=0.0s)
        ...encodeVLQ(480), 0x99, 38, 95, // Snare @ tick 480 (t=0.5s)
        ...encodeVLQ(480), 0x99, 42, 80, // Closed Hat @ tick 960 (t=1.5s)
        0x00, 0xff, 0x2f, 0x00,
    ];

    const midi = makeMidiFile({
        format: 1,
        ppqn: 480,
        tracks: [conductorTrack, melodyTrack, drumTrack],
    });

    const drive = await readDrive(new File([midi], 'multitrack-sustain.mid'));
    assert.equal(drive.kind, 'MIDI');
    // Only the pitched A4 note should appear in drive.events; ch10 drums go to percussionPulses!
    assert.equal(drive.events.length, 1);
    assert.ok(Math.abs(drive.events[0].hz - 440) < 1e-6);
    assert.ok(Math.abs(drive.events[0].start - 0) < 1e-6);
    assert.ok(Math.abs(drive.events[0].end - 1.5) < 1e-5, `Expected sustain to 1.5s, got ${drive.events[0].end}`);
    assert.equal(drive.percussionPulses.length, 3);
    assert.equal(drive.percussionPulses[0].drumName, 'Bass Drum 1');
    assert.ok(Math.abs(drive.percussionPulses[2].t - 1.5) < 1e-5);
    assert.equal(drive.metadata.tempos.length, 2);

    const analysis = analyzeEvents(drive.events, drive.seconds, { kind: drive.kind, info: drive.info });
    assert.equal(validateMusicalAnalysis(analysis).ok, true);
    const model = generateBuildingModel(analysis, defaultRecipe('branching-hall'));
    assert.equal(validateBuildingModel(model).ok, true);
});

test('ABC 2.1 parser handles multi-voice, modes, accidentals, octaves, chords, tuplets, and repeats', async () => {
    const abcSource = [
        'X:1',
        'T:Cantus Study in D Dorian',
        'M:4/4',
        'L:1/8',
        'Q:1/4=120',
        'K:Ddor',
        'V:1 name="Cantus"',
        '|: D2 ^F2 =F2 A2 | (3Bcd [CEG]2 z2 |1 e\'2 d,2 - d,2 |: _b2 =b2 z4 :|',
        '[2 A4 z4 |]',
        'V:2 name="Tenor"',
        'D,4 A,4 | G,4 C4 | D,4 G,4 | C4 F,4 |]',
    ].join('\n');

    assert.equal(isAbcText(abcSource), true);
    const parsed = parseAbc(abcSource);
    assert.equal(parsed.metadata.title, 'Cantus Study in D Dorian');
    assert.equal(parsed.metadata.voices.length, 2);
    assert.ok(parsed.events.length >= 16);

    // Check voices preserved
    const v1Events = parsed.events.filter((e) => e.voice === '1');
    const v2Events = parsed.events.filter((e) => e.voice === '2');
    assert.ok(v1Events.length > 0 && v2Events.length > 0);

    // Check accidental ^F4 -> F#4 (~369.99 Hz) and bar-scoped explicit =F4 -> F4 (~349.23 Hz)
    const fSharp = v1Events.find((e) => Math.abs(e.hz - noteHz(66)) < 0.05);
    const fNatural = v1Events.find((e) => Math.abs(e.hz - noteHz(65)) < 0.05);
    assert.ok(fSharp, 'Expected ^F4 accidental pitch');
    assert.ok(fNatural, 'Expected =F4 bar-local natural pitch');

    // Check octave ticks: e' (MIDI 88) in v1 and D, (MIDI 50) in v2
    assert.ok(v1Events.some((e) => Math.abs(e.hz - noteHz(88)) < 0.1), "Expected high e' pitch");
    assert.ok(v2Events.some((e) => Math.abs(e.hz - noteHz(50)) < 0.1), 'Expected low D, pitch');

    // Check readDrive supports .abc file and text auto-sniff
    const drive = await readDrive(new File([abcSource], 'study.abc'));
    assert.equal(drive.kind, 'ABC');
    assert.equal(drive.events.length, parsed.events.length);

    const driveDirect = abcDrive(abcSource);
    assert.equal(driveDirect.kind, 'ABC');

    const analysis = analyzeEvents(drive.events, drive.seconds, { kind: drive.kind, info: drive.info });
    assert.equal(analysis.schema, ANALYSIS_SCHEMA);
    assert.equal(validateMusicalAnalysis(analysis).ok, true);

    const model = generateBuildingModel(analysis, defaultRecipe('excavated-terrace'));
    assert.equal(validateBuildingModel(model).ok, true);
});
