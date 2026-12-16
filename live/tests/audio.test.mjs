import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    AudioEngine,
    SCORE_DURATION,
    SILENCE,
    roomAcoustics,
    scoreFrame,
    scoreVoice,
    toneFrame,
} from '../audio.mjs';
import { EDGES, SignalAnalyzer, bandOf } from '../dsp.mjs';

const hzToMidi = (hz) => Math.round(69 + 12 * Math.log2(hz / 440));
const bounded = [
    'rms',
    'confidence',
    'flux',
    'entropy',
    'coherence',
    'sustain',
    'consonance',
    'transient',
    'dynamicRange',
    'tempoConfidence',
];
function check(frame) {
    for (const name of bounded) assert.ok(frame[name] >= 0 && frame[name] <= 1, name);
    for (const name of ['fundamental', 'centroid', 'bpm'])
        assert.ok(Number.isFinite(frame[name]) && frame[name] >= 0, name);
    assert.ok(frame.onset === 0 || frame.onset === 1);
    assert.equal(frame.bands.length, 8);
    const bandPower = frame.bands.reduce((sum, band) => sum + band * band, 0);
    assert.ok(bandPower === 0 || Math.abs(1 - bandPower) < 1e-5);
}

function generate(analyzer, time, signal) {
    return Float32Array.from({ length: analyzer.size }, (_, sample) =>
        signal(time + (sample - analyzer.size + 1) / analyzer.rate),
    );
}

test('reference sources are deterministic, normalized and clamped', () => {
    EDGES.forEach((edge, index) => assert.equal(bandOf(edge), index + 1));
    const tone = toneFrame(2, { hz: 220 });
    check(tone);
    assert.equal(tone.fundamental, 220);
    assert.equal(tone.bands[2], 1);
    assert.equal(toneFrame(2, { hz: Infinity }).fundamental, 220);
    assert.equal(toneFrame(2, { hz: -10 }).fundamental, 80);
    assert.equal(hzToMidi(scoreFrame(0, {}).fundamental), 60);
    const faster = scoreFrame(5, { tempo: 1.25 });
    const reference = scoreFrame(6.25, { tempo: 1 });
    assert.equal(faster.fundamental, reference.fundamental);
    assert.equal(faster.bpm, reference.bpm * 1.25);
    assert.deepEqual(faster, scoreFrame(5, { tempo: 1.25 }));
    assert.deepEqual(scoreFrame(SCORE_DURATION, {}), scoreFrame(0, {}));
    assert.equal(scoreFrame(SCORE_DURATION - 0.04, {}), SILENCE);
    check(scoreFrame(1e200, { tempo: 1.5 }));
    for (let t = 0; t < SCORE_DURATION * 2; t += 0.126) check(scoreFrame(t, { tempo: 1.14 }));
    const voice = scoreVoice(60);
    assert.equal(voice[0], 0);
    assert.ok(voice.at(-1) === 0);
    const limit = voice.slice(0, 4000).reduce((max, sample) => Math.max(max, Math.abs(sample)), 0);
    assert.ok(limit > 0.15 && limit < 0.45);
    assert.deepEqual(voice, scoreVoice(60));
});

test('multiresolution analysis detects sine pitch and activity, releases to silence, and treats noise as unpitched', () => {
    for (const rate of [44100, 48000, 96000]) {
        const analyzer = new SignalAnalyzer(rate);
        assert.equal(analyzer.analyze(new Float32Array(analyzer.size), 0), SILENCE);
        let frame;
        for (let n = 1; n < 18; n++) {
            const time = n / 30;
            frame = analyzer.analyze(
                generate(analyzer, time, (t) => 0.15 * Math.sin(2 * Math.PI * 110 * t)),
                time,
            );
        }
        check(frame);
        assert.ok(Math.abs(frame.fundamental - 110) < 1, JSON.stringify(frame));
        assert.ok(frame.confidence > 0.92 && frame.sustain > 0.78);
        assert.ok(Math.abs(frame.centroid - 110) < 3);
        assert.ok(Math.abs(frame.rms - 0.15 / Math.SQRT2) < 0.014);
        assert.ok(frame.entropy < 0.29);
        assert.equal(frame.onset, 0);
        assert.equal(analyzer.analyze(new Float32Array(analyzer.size), 0.65), SILENCE);
        let random = 9827;
        const noise = Float32Array.from({ length: analyzer.size }, () => {
            random = (1664525 * random + 1013904223) >>> 0;
            return (random / 2 ** 32 - 0.5) * 0.42;
        });
        const noiseFrame = analyzer.analyze(noise, 0.7);
        check(noiseFrame);
        assert.ok(noiseFrame.confidence < 0.2);
        assert.ok(noiseFrame.entropy > 0.84);
    }
});

test('positive spectral flux identifies a steady pulse train at 120 BPM', () => {
    const analyzer = new SignalAnalyzer(24000);
    const pulse = (t) => {
        if (t < 0) return 0;
        const distance = t % 0.5;
        const envelope = distance < 0.09 ? Math.exp(-distance / 0.055) : 0;
        return 0.2 * envelope * Math.sin(2 * Math.PI * 330 * t);
    };
    let detected = 0;
    let peakTempoConfidence = 0;
    for (let index = 0; index < 190; index++) {
        const t = index / 30;
        const frame = analyzer.analyze(generate(analyzer, t, pulse), t);
        if (frame.onset) detected++;
        if (Math.abs(120 - frame.bpm) <= 2)
            peakTempoConfidence = Math.max(peakTempoConfidence, frame.tempoConfidence);
    }
    assert.ok(detected >= 11 && detected <= 14, String(detected));
    assert.ok(peakTempoConfidence > 0.63, String(peakTempoConfidence));
});

test('room dimensions, surface, orientation and geometry materially change the response', () => {
    const listener = { x: -8, y: 1.7, z: -8, yaw: 0 };
    const open = roomAcoustics(
        { material: 'bronze', wet: 0.7 },
        { width: 22, height: 15, length: 45 },
        listener,
    );
    const turned = roomAcoustics(
        { material: 'bronze', wet: 0.7 },
        { width: 22, height: 15, length: 45 },
        { ...listener, yaw: Math.PI },
    );
    assert.ok(open.pan > 0.3 && turned.pan < -0.3);
    assert.ok(open.directCutoff > 3 * turned.directCutoff);
    assert.ok(open.reflections.every((path) => path.delay > open.directDelay));
    const block = { minX: -7, minY: 0, minZ: -18, maxX: -1, maxY: 4, maxZ: -14 };
    const obstructed = roomAcoustics(
        { material: 'bronze', wet: 0.7 },
        {
            width: 22,
            height: 15,
            length: 45,
            occluders: [block],
        },
        listener,
    );
    assert.ok(obstructed.occlusion > 0.82);
    assert.ok(obstructed.directGain < open.directGain * 0.6);
    const slate = roomAcoustics(
        { material: 'slate', wet: 0.7 },
        { width: 22, height: 15, length: 45 },
        listener,
    );
    assert.ok(slate.rt60 < open.rt60 && slate.lines[0].cutoff < open.lines[0].cutoff);
    const dry = roomAcoustics({ wet: 0 });
    assert.ok(dry.reflections.every((path) => path.gain === 0));
    assert.equal(dry.lateGain, 0);
    const extreme = roomAcoustics(
        { material: '__proto__', wet: 200 },
        {
            width: 200,
            height: Infinity,
            length: 100,
            density: -8,
            openness: NaN,
            feedback: 20,
        },
        { x: Infinity, y: -40, z: NaN, yaw: Infinity },
    );
    assert.ok(extreme.rt60 <= 4.9 && extreme.lines.every((line) => line.gain < 1));
    assert.ok(extreme.reflections.every((path) => Number.isFinite(path.gain)));
});

test('virtual transport starts in silence and rejects playing after disposal', async () => {
    const engine = new AudioEngine();
    assert.equal(engine.read(), SILENCE);
    assert.equal(await engine.play({ source: 'silence', tempo: 1.3 }, 7), true);
    assert.equal(engine.position(), 7);
    engine.pause();
    assert.equal(engine.position(), 7);
    assert.equal(await engine.play({ source: 'silence' }, 1e200), true);
    assert.equal(engine.position(), 2 ** 31);
    engine.dispose();
    assert.equal(await engine.play({ source: 'tone' }), false);
});
