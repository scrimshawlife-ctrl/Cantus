import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { demonstrationForces } from '../audio.mjs';
import {
    ANALYSIS_SCHEMA,
    analyzeAudio,
    analyzeEvents,
    applySectionEdits,
    deserializeAnalysis,
    recoverPlacementsFromTrace,
    serializeAnalysis,
} from '../maker/analysis.mjs';

const hash = (value) => createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 16);

function makeLcgPacket(length = 1024, initialSeed = 756881) {
    const out = new Float32Array(length);
    let seed = initialSeed >>> 0;
    for (let i = 0; i < length; i++) {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        out[i] = ((seed >>> 16) - 32768) / 32768;
    }
    return out;
}

function makeTripartiteEvents(pattern) {
    // Exact same pitch-class histogram and total duration for A-B-A vs A-A-B:
    // Each block is 12 seconds (4 groups of 3s, 8 notes per group).
    // Two 'A' blocks (C-major triad) + one 'B' block (F#-diminished/tritone contrast).
    const chords = {
        A: [261.63, 329.63, 392.0, 523.25],
        B: [369.99, 440.0, 554.37, 739.99],
    };
    const events = [];
    let t = 0;
    for (const part of pattern) {
        const pitches = chords[part];
        for (let bar = 0; bar < 4; bar++) {
            for (let step = 0; step < 8; step++) {
                const hz = pitches[step % pitches.length];
                events.push({ hz, start: t, end: t + 0.34, power: 0.7 });
                t += 0.375;
            }
        }
    }
    return { events, duration: t };
}

test('BWV 846 independent analysis reproduces 32x 8/8 match, group 29 peak, group 33-34 break, and final sustain', () => {
    const events = demonstrationForces();
    const duration = Math.max(...events.map((e) => e.end));
    const analysis = analyzeEvents(events, duration, { kind: 'BWV 846' });

    assert.equal(analysis.schema, ANALYSIS_SCHEMA);
    assert.equal(analysis.source.classification, 'pitched');
    assert.equal(analysis.groups.length, 35);

    // Paired motifs auto-detected without Bach hardcoding
    assert.equal(analysis.cues.pairedMotifs.detected, true);
    assert.equal(analysis.cues.pairedMotifs.periodOnsets, 16);
    assert.equal(analysis.cues.pairedMotifs.halfPeriod, 8);
    assert.equal(analysis.cues.pairedMotifs.matchedGroups, 32);

    // First 32 groups have 8/8 (1.0) half-match
    for (let i = 0; i < 32; i++) {
        assert.equal(analysis.groups[i].halfMatch, 1, `Group ${i + 1} expected 8/8 match`);
    }

    // Groups 33 & 34 (indices 32, 33) drop to 2/8 (0.25) starting around 103.49s
    assert.equal(analysis.groups[32].halfMatch, 0.25);
    assert.equal(analysis.groups[33].halfMatch, 0.25);
    assert.ok(Math.abs(analysis.groups[32].start - 103.489) < 0.01);
    assert.equal(analysis.cues.recurrenceBreak.detected, true);
    assert.equal(analysis.cues.recurrenceBreak.groupIndex, 32);
    assert.ok(Math.abs(analysis.cues.recurrenceBreak.time - 103.489) < 0.01);

    // Peak drive in group 29 (index 28, ~90.43-93.58s)
    assert.equal(analysis.cues.energyPeak.detected, true);
    assert.equal(analysis.cues.energyPeak.groupIndex, 28);
    assert.ok(Math.abs(analysis.cues.energyPeak.start - 90.4274) < 0.01);
    assert.ok(Math.abs(analysis.cues.energyPeak.end - 93.5764) < 0.01);

    // Final chord group 35 (index 34) attacks ~111.06s and sustains to ~115.80s
    assert.equal(analysis.cues.sustainedCoda.detected, true);
    assert.ok(Math.abs(analysis.cues.sustainedCoda.start - 111.0622) < 0.01);
    assert.ok(Math.abs(analysis.cues.sustainedCoda.end - 115.8038) < 0.01);

    // Compact JSON round-trip (< 150 KB)
    const serialized = serializeAnalysis(analysis);
    const json = JSON.stringify(serialized);
    assert.ok(json.length < 150_000, `Serialized BWV 846 size too large: ${json.length} bytes`);
    assert.ok(!/NaN|Infinity/.test(json));
    const roundTripped = deserializeAnalysis(json);
    assert.deepEqual(roundTripped, serialized);
});

test('1,200-placement event benchmark recovers all 1,200 placements blindly within +-50 ms and yields 1,200 distinct JSON hashes', () => {
    const traceHashes = new Set();
    let maxErrMs = 0;
    for (let i = 0; i < 1200; i++) {
        const start = (i + 0.25) / 10;
        const end = start + 0.04;
        const analysis = analyzeEvents([{ hz: 347, start, end, power: 1 }], 120);
        const restored = deserializeAnalysis(JSON.stringify(serializeAnalysis(analysis)));
        traceHashes.add(hash(restored.trace.onsets));
        const recovered = recoverPlacementsFromTrace(restored);
        assert.equal(recovered.length, 1);
        const errMs = Math.abs(recovered[0] - start) * 1000;
        if (errMs > maxErrMs) maxErrMs = errMs;
        assert.ok(errMs <= 50, `Placement ${i} error ${errMs} ms > 50 ms`);
    }
    assert.equal(traceHashes.size, 1200);
    assert.ok(maxErrMs < 1, `Expected sub-ms event recovery, got ${maxErrMs} ms`);
});

test('3-offset PCM WAV benchmark (1.024s, 8.192s, 16.384s) clearly distinguishes all three offsets', () => {
    const N = 2949120;
    const rate = 24000;
    const packet = makeLcgPacket(1024, 756881);
    const offsets = [24576, 196608, 393216];
    const hashes = new Set();
    for (const off of offsets) {
        const expectedSec = off / rate;
        const buf = new Float32Array(N);
        buf.set(packet, off);
        const analysis = analyzeAudio([buf], rate);
        const restored = deserializeAnalysis(JSON.stringify(serializeAnalysis(analysis)));
        hashes.add(hash(restored.trace.onsets));
        const recovered = recoverPlacementsFromTrace(restored);
        assert.ok(recovered.length >= 1, `No onset recovered at offset ${off}`);
        const nearestErrMs = Math.min(...recovered.map((t) => Math.abs(t - expectedSec) * 1000));
        assert.ok(
            nearestErrMs < 50,
            `Offset ${off} (${expectedSec}s) recovered ${recovered[0]}s (err ${nearestErrMs.toFixed(2)}ms)`,
        );
    }
    assert.equal(hashes.size, 3);
});

test('Held-out 108 off-grid noise bursts across 120s audio achieve >=95% detection within 100ms with low spurious rate', () => {
    const rate = 24000;
    const duration = 120;
    const totalSamples = rate * duration;
    const buf = new Float32Array(totalSamples);

    // Independent deterministic LCG (different seed from RC10 packet) placing 108 off-grid bursts.
    let rng = 987654321 >>> 0;
    const nextRand = () => {
        rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0;
        return rng / 4294967296;
    };

    const truthSec = [];
    for (let i = 0; i < 108; i++) {
        // Place one burst in each ~1.08s slot at an arbitrary off-grid offset.
        const tSec = 0.4 + i * 1.09 + nextRand() * 0.55;
        const startSample = Math.floor(tSec * rate);
        const burstLen = 768 + Math.floor(nextRand() * 768); // 32–64 ms
        const amp = 0.25 + nextRand() * 0.75;
        for (let k = 0; k < burstLen && startSample + k < totalSamples; k++) {
            const env = Math.sin((Math.PI * k) / burstLen);
            buf[startSample + k] += amp * env * (nextRand() * 2 - 1);
        }
        truthSec.push(startSample / rate);
    }

    const analysis = analyzeAudio([buf], rate);
    const restored = deserializeAnalysis(JSON.stringify(serializeAnalysis(analysis)));
    const detected = recoverPlacementsFromTrace(restored);

    // Match each ground-truth burst to nearest unused detection within 100 ms.
    const used = new Set();
    const errorsMs = [];
    for (const t of truthSec) {
        let bestIdx = -1;
        let bestErr = Infinity;
        for (let j = 0; j < detected.length; j++) {
            if (used.has(j)) continue;
            const err = Math.abs(detected[j] - t) * 1000;
            if (err < bestErr) {
                bestErr = err;
                bestIdx = j;
            }
        }
        if (bestIdx >= 0 && bestErr <= 100) {
            used.add(bestIdx);
            errorsMs.push(bestErr);
        }
    }
    const recall = errorsMs.length / truthSec.length;
    const spurious = detected.length - used.size;
    errorsMs.sort((a, b) => a - b);
    const medianErrMs = errorsMs[Math.floor(errorsMs.length / 2)];
    const p95ErrMs = errorsMs[Math.floor(errorsMs.length * 0.95)];

    assert.ok(recall >= 0.95, `Recall ${(recall * 100).toFixed(1)}% < 95%`);
    assert.ok(medianErrMs < 100, `Median error ${medianErrMs.toFixed(2)}ms >= 100ms`);
    assert.ok(p95ErrMs < 100, `P95 error ${p95ErrMs.toFixed(2)}ms >= 100ms`);
    assert.ok(spurious <= 3, `Spurious detections ${spurious} > 3`);
});

test('Controls: A-B-A vs A-A-B with identical pitch histogram and duration discriminate cleanly', () => {
    const abaInput = makeTripartiteEvents(['A', 'B', 'A']);
    const aabInput = makeTripartiteEvents(['A', 'A', 'B']);
    assert.equal(abaInput.duration, aabInput.duration);

    const aba = analyzeEvents(abaInput.events, abaInput.duration);
    const aab = analyzeEvents(aabInput.events, aabInput.duration);

    assert.equal(aba.topology.form, 'A-B-A');
    assert.equal(aab.topology.form, 'A-A-B');
    assert.ok(
        aba.topology.returnStrength > aab.topology.returnStrength + 0.15,
        `Expected higher returnStrength for A-B-A (${aba.topology.returnStrength}) vs A-A-B (${aab.topology.returnStrength})`,
    );
});

test('Controls: gain invariance, channel inversion, out-of-phase stereo, and filename invariance', () => {
    const rate = 24000;
    const len = rate * 6;
    const base = new Float32Array(len);
    for (let i = 0; i < len; i++) {
        const t = i / rate;
        const env = (t % 1.0) < 0.25 ? Math.sin((Math.PI * (t % 1.0)) / 0.25) : 0;
        const hz = t < 3 ? 220 : 440;
        base[i] = env * Math.sin(2 * Math.PI * hz * t);
    }
    const quiet = base.map((v) => v * 0.22);
    const loud = base.map((v) => v * 0.88);
    const inverted = base.map((v) => -v);

    const aQuiet = analyzeAudio([quiet], rate, { info: 'file_alpha.wav' });
    const aLoud = analyzeAudio([loud], rate, { info: 'file_beta_renamed.wav' });
    const aInv = analyzeAudio([inverted], rate);
    const aStereoOutOfPhase = analyzeAudio([base, inverted], rate);

    assert.deepEqual(aQuiet.trace, aLoud.trace);
    assert.deepEqual(aQuiet.groups, aLoud.groups);
    assert.deepEqual(aQuiet.topology, aLoud.topology);
    assert.deepEqual(aQuiet.trace, aInv.trace);
    assert.deepEqual(aQuiet.groups, aInv.groups);
    assert.deepEqual(aQuiet.groups, aStereoOutOfPhase.groups);

    // Event gain invariance
    const evs = demonstrationForces();
    const dur = Math.max(...evs.map((e) => e.end));
    const evA = analyzeEvents(evs, dur);
    const evB = analyzeEvents(
        evs.map((e) => ({ ...e, power: e.power * 3.5 })),
        dur,
    );
    assert.deepEqual(evA.trace, evB.trace);
    assert.deepEqual(evA.topology, evB.topology);
    assert.equal(evA.cues.energyPeak.groupIndex, evB.cues.energyPeak.groupIndex);
});

test('Controls: reversal sensitivity, silence, unpitched noise, density change, timbre change, and 0% sourceInfluence neutrality', () => {
    // 1. Reversal sensitivity (events)
    const aab = makeTripartiteEvents(['A', 'A', 'B']);
    const revEvents = aab.events.map((e) => ({
        ...e,
        start: aab.duration - e.end,
        end: aab.duration - e.start,
    }));
    const fwd = analyzeEvents(aab.events, aab.duration);
    const rev = analyzeEvents(revEvents, aab.duration);
    assert.equal(fwd.topology.form, 'A-A-B');
    assert.equal(rev.topology.form, 'A-B-B');
    assert.notDeepEqual(fwd.trace.onsets, rev.trace.onsets);

    // 2. Reversal sensitivity (audio: crescendo bursts)
    const rate = 24000;
    const len = rate * 8;
    const audioFwd = new Float32Array(len);
    for (let b = 0; b < 8; b++) {
        const amp = 0.15 + 0.1 * b;
        const start = Math.floor((b + 0.2) * rate);
        for (let k = 0; k < 2400; k++) {
            audioFwd[start + k] = amp * Math.sin((2 * Math.PI * 330 * k) / rate);
        }
    }
    const audioRev = audioFwd.slice().reverse();
    const af = analyzeAudio([audioFwd], rate);
    const ar = analyzeAudio([audioRev], rate);
    assert.ok(af.cues.energyPeak.time > 5.0, `Expected late peak in fwd, got ${af.cues.energyPeak.time}`);
    assert.ok(ar.cues.energyPeak.time < 3.0, `Expected early peak in rev, got ${ar.cues.energyPeak.time}`);

    // 3. Silence (events + audio)
    const silEv = analyzeEvents([], 10);
    const silAu = analyzeAudio([new Float32Array(rate * 4)], rate);
    assert.equal(silEv.source.classification, 'silent');
    assert.equal(silEv.topology.form, 'silent');
    assert.equal(silEv.cues.silenceCuts.length, 1);
    assert.equal(silAu.source.classification, 'silent');
    assert.equal(silAu.topology.form, 'silent');

    // 4. Unpitched noise
    const noise = makeLcgPacket(rate * 4, 12345);
    const noiseRes = analyzeAudio([noise], rate);
    assert.equal(noiseRes.source.classification, 'unpitched');
    assert.ok(noiseRes.groups[0].sharpness > 0.6);

    // 5. Density change at fixed level
    const sparse = Array.from({ length: 12 }, (_, i) => ({
        hz: 261.63,
        start: i * 1.0,
        end: i * 1.0 + 0.9,
        power: 1,
    }));
    const dense = Array.from({ length: 48 }, (_, i) => ({
        hz: 261.63,
        start: i * 0.25,
        end: i * 0.25 + 0.225,
        power: 1,
    }));
    const aSparse = analyzeEvents(sparse, 12);
    const aDense = analyzeEvents(dense, 12);
    assert.ok(aDense.groups[0].onsetsPerSec > aSparse.groups[0].onsetsPerSec * 3);

    // 6. Timbre change at fixed rhythm (pure sine vs bright harmonic wave)
    const sine = new Float32Array(rate * 4);
    const bright = new Float32Array(rate * 4);
    for (let i = 0; i < sine.length; i++) {
        const t = i / rate;
        const env = (t % 0.5) < 0.2 ? Math.sin((Math.PI * (t % 0.5)) / 0.2) : 0;
        sine[i] = env * Math.sin(2 * Math.PI * 220 * t);
        let h = 0;
        for (let k = 1; k <= 12; k++) h += (1 / Math.sqrt(k)) * Math.sin(2 * Math.PI * 220 * k * t);
        bright[i] = env * h * 0.25;
    }
    const aSine = analyzeAudio([sine], rate);
    const aBright = analyzeAudio([bright], rate);
    assert.ok(
        aBright.groups[0].hzCentroid > aSine.groups[0].hzCentroid * 2,
        `Expected brighter centroid (${aBright.groups[0].hzCentroid} vs ${aSine.groups[0].hzCentroid})`,
    );
    assert.ok(aBright.groups[0].sharpness > aSine.groups[0].sharpness + 0.1);

    // 7. 0% sourceInfluence neutrality
    const n1 = analyzeEvents(demonstrationForces(), 116, { sourceInfluence: 0, plateInfluence: 0.4 });
    const n2 = analyzeAudio([noise], rate, { sourceInfluence: 0, plateInfluence: 0.4 });
    const n3 = analyzeEvents([], 10, { sourceInfluence: 0, plateInfluence: 0.4 });
    assert.deepEqual(n1, n2);
    assert.deepEqual(n2, n3);
    assert.equal(n1.topology.form, 'neutral');
});

test('Creator-editable section overrides (lock, split, join, rename, reject) preserve unrelated locks', () => {
    const events = demonstrationForces();
    const dur = Math.max(...events.map((e) => e.end));
    const base = analyzeEvents(events, dur);
    assert.ok(base.sections.length >= 3);

    const firstId = base.sections[0].id;
    const secondId = base.sections[1].id;
    const midSecond = 0.5 * (base.sections[1].start + base.sections[1].end);

    // Lock first section, attempt to rename it (should be ignored), split second section, rename split part
    const edited = applySectionEdits(base, [
        { op: 'lock', sectionId: firstId, payload: { locked: true } },
        { op: 'rename', sectionId: firstId, payload: { label: 'SHOULD_NOT_CHANGE' } },
        { op: 'split', sectionId: secondId, payload: { at: midSecond } },
        { op: 'rename', sectionId: `${secondId}a`, payload: { label: 'Gallery North' } },
        { op: 'reject', sectionId: `${secondId}b`, payload: { rejected: true } },
    ]);

    assert.equal(edited.sections[0].id, firstId);
    assert.equal(edited.sections[0].locked, true);
    assert.equal(edited.sections[0].label, base.sections[0].label);
    const partA = edited.sections.find((s) => s.id === `${secondId}a`);
    const partB = edited.sections.find((s) => s.id === `${secondId}b`);
    assert.ok(partA && partB);
    assert.equal(partA.label, 'Gallery North');
    assert.equal(partB.rejected, true);

    // Join the split halves back together without touching locked first section
    const joined = applySectionEdits(edited, [
        { op: 'join', payload: { sectionIds: [`${secondId}a`, `${secondId}b`] } },
    ]);
    assert.equal(joined.sections[0].locked, true);
    assert.equal(joined.sections.length, base.sections.length);
});
