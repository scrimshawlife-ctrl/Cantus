import assert from 'node:assert/strict';
import test from 'node:test';
import { demonstrationForces } from '../audio.mjs';
import {
    analyzeAudio,
    analyzeEvents,
    deserializeAnalysis,
    separateHarmonicPercussive,
    serializeAnalysis,
} from '../maker/analysis.mjs';
import {
    SPIRAL_HEIGHT,
    SPIRAL_RADIUS,
    analyzeSpiralArray,
    chromaToSpiralPoints,
    computeCenterOfEffect,
    computeCloudDiameter,
    pitchClassToFifth,
    pitchClassToSpiral,
} from '../maker/spiral-array.mjs';
import {
    generateBuildingModel,
    returningCourtExampleRecipe,
} from '../maker/proposals.mjs';
import { defaultRecipe, validateBuildingModel } from '../maker/schema.mjs';
import { verifyModelSightlines } from '../maker/walker.mjs';

function chromaFromPcs(pcs) {
    const c = Array(12).fill(0);
    for (const pc of pcs) c[((pc % 12) + 12) % 12] += 1;
    return c;
}

function makeSine(hz, durationSec, sampleRate, amp = 0.5) {
    const n = Math.round(durationSec * sampleRate);
    const out = new Float32Array(n);
    for (let i = 0; i < n; i++) {
        out[i] = amp * Math.sin((2 * Math.PI * hz * i) / sampleRate);
    }
    return out;
}

function makeClicks(timesSec, durationSec, sampleRate, amp = 0.9) {
    const n = Math.round(durationSec * sampleRate);
    const out = new Float32Array(n);
    const clickLen = Math.max(8, Math.round(0.008 * sampleRate));
    let seed = 424242;
    for (const t of timesSec) {
        const s0 = Math.round(t * sampleRate);
        for (let i = 0; i < clickLen && s0 + i < n; i++) {
            seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
            const noise = ((seed >>> 16) - 32768) / 32768;
            const env = Math.sin((Math.PI * i) / clickLen);
            out[s0 + i] += amp * env * noise;
        }
    }
    return out;
}

test('Spiral Array helix embedding matches r=1, h=sqrt(2/15) and tonic triad has lower tensileStrain than G7 and diminished', () => {
    assert.equal(SPIRAL_RADIUS, 1);
    assert.ok(Math.abs(SPIRAL_HEIGHT - Math.sqrt(2 / 15)) < 1e-12);

    const pC = pitchClassToSpiral(0);
    assert.deepEqual(pC, [0, 1, 0]);
    const pG = pitchClassToSpiral(1);
    assert.ok(Math.abs(pG[0] - 1) < 1e-6 && Math.abs(pG[1]) < 1e-6 && Math.abs(pG[2] - SPIRAL_HEIGHT) < 1e-6);

    // Line-of-fifths mapping keeps C major diatonic pitches close around C (0)
    assert.equal(pitchClassToFifth(0, 0), 0); // C
    assert.equal(pitchClassToFifth(7, 0), 1); // G
    assert.equal(pitchClassToFifth(5, 0), -1); // F
    assert.equal(pitchClassToFifth(11, 0), 5); // B

    // Pure weighted Center of Effect helper accepts both chroma vectors and weighted points
    const ceFromPoints = computeCenterOfEffect([
        { position: [0, 0, 0], weight: 1 },
        { position: [2, 0, 4], weight: 3 },
    ]);
    assert.deepEqual(ceFromPoints, [1.5, 0, 3]);

    // Progression in C major: I -> V7 -> I -> vii° -> I
    const cMaj = chromaFromPcs([0, 4, 7]); // C-E-G
    const gDom7 = chromaFromPcs([7, 11, 2, 5]); // G-B-D-F
    const bDim = chromaFromPcs([11, 2, 5]); // B-D-F

    const res = analyzeSpiralArray([cMaj, gDom7, cMaj, bDim, cMaj], { keyFifth: 0, mode: 'major' });
    assert.equal(res.key.name, 'C major');
    assert.ok(
        res.tensileStrain[0] < res.tensileStrain[1],
        `Expected C-E-G strain (${res.tensileStrain[0]}) < G7 strain (${res.tensileStrain[1]})`,
    );
    assert.ok(
        res.tensileStrain[0] < res.tensileStrain[3],
        `Expected C-E-G strain (${res.tensileStrain[0]}) < B-D-F strain (${res.tensileStrain[3]})`,
    );
});

test('Spiral Array cloudMomentum spikes cleanly on V7 -> I cadence and cloudDiameter increases with dissonance', () => {
    const cMaj = chromaFromPcs([0, 4, 7]);
    const gDom7 = chromaFromPcs([7, 11, 2, 5]);
    const fifth = chromaFromPcs([0, 7]);
    const tritone = chromaFromPcs([0, 6]);

    // Steady I -> I -> V7 -> I -> I
    const seq = [cMaj, cMaj, gDom7, cMaj, cMaj];
    const res = analyzeSpiralArray(seq);
    assert.equal(res.cloudMomentum[0], 0);
    assert.equal(res.cloudMomentum[1], 0);
    assert.ok(res.cloudMomentum[3] > 0.6, `Expected V7->I momentum spike > 0.6, got ${res.cloudMomentum[3]}`);
    assert.ok(res.cloudMomentum[3] > res.cloudMomentum[1] + 0.5);
    assert.ok(res.cloudMomentum[3] > res.cloudMomentum[4] + 0.5);

    // Cloud Diameter: consonant fifth < consonant triad < dominant seventh / tritone
    const dFifth = computeCloudDiameter(chromaToSpiralPoints(fifth, 0));
    const dTriad = computeCloudDiameter(chromaToSpiralPoints(cMaj, 0));
    const dG7 = computeCloudDiameter(chromaToSpiralPoints(gDom7, 0));
    const dTritone = computeCloudDiameter(chromaToSpiralPoints(tritone, 0));
    assert.ok(dFifth < dTriad, `Expected fifth (${dFifth}) < triad (${dTriad})`);
    assert.ok(dTriad < dG7, `Expected triad (${dTriad}) < G7 (${dG7})`);
    assert.ok(dTriad < dTritone, `Expected triad (${dTriad}) < tritone (${dTritone})`);
});

test('Proposal bindings respond to rules.tonal with explicit provenance, drop to neutral when off, and pass all certifiers', () => {
    // Construct a high-tension C -> G7 -> Bdim -> C progression with distinct energy peak
    const makeChordEvents = (pcs, t0, dur, power = 0.8) =>
        pcs.map((pc, i) => ({
            hz: 261.63 * 2 ** (pc / 12),
            start: t0,
            end: t0 + dur,
            power: power * (i === 0 ? 1 : 0.9),
        }));
    const events = [
        ...makeChordEvents([0, 4, 7], 0, 4, 0.6),
        ...makeChordEvents([7, 11, 2, 5], 4, 4, 0.7),
        ...makeChordEvents([11, 2, 5], 8, 4, 1.0),
        ...makeChordEvents([7, 11, 2, 5], 12, 4, 0.8),
        ...makeChordEvents([0, 4, 7], 16, 4, 0.6),
        ...makeChordEvents([7, 11, 2, 5], 20, 4, 0.75),
        ...makeChordEvents([0, 4, 7], 24, 4, 0.6),
    ];
    const analysis = analyzeEvents(events, 28, { kind: 'Cadence Study' });
    assert.ok(analysis.tonal && analysis.tonal.tensileStrain.length === analysis.groups.length);
    const restored = deserializeAnalysis(JSON.stringify(serializeAnalysis(analysis)));
    assert.deepEqual(restored.tonal, analysis.tonal);

    for (const pid of ['returning-court', 'branching-hall', 'excavated-terrace']) {
        const base = pid === 'returning-court'
            ? returningCourtExampleRecipe({ rules: { plateInfluence: 0 } })
            : defaultRecipe(pid, { rules: { plateInfluence: 0 } });
        const recOn = { ...base, rules: { ...base.rules, tonal: true } };
        const recOff = { ...base, rules: { ...base.rules, tonal: false } };
        const recNeutral = { ...base, rules: { ...base.rules, tonal: true, sourceInfluence: 0 } };

        const mOn = generateBuildingModel(analysis, recOn, null);
        const mOff = generateBuildingModel(analysis, recOff, null);
        const mNeutral = generateBuildingModel(analysis, recNeutral, null);

        assert.equal(validateBuildingModel(mOn).ok, true, `${pid} tonal=true failed validation`);
        assert.equal(validateBuildingModel(mOff).ok, true, `${pid} tonal=false failed validation`);

        // Bearing walls remain >= 0.45 m thick (cheek wall thickness is its reveal depth; check non-cheek bearing walls directly)
        for (const el of mOn.elements) {
            if (el.kind === 'wall' && el.structuralRole === 'primary-bearing' && !el.id.includes('-cheek-')) {
                const thick = Math.min(el.size[0], el.size[2]);
                assert.ok(thick >= 0.449, `${pid} bearing wall ${el.id} too thin: ${thick}`);
            }
        }
        if (pid === 'returning-court') {
            for (const op of mOn.openings.filter((o) => o.kind === 'single-aperture' || o.kind === 'paired-aperture')) {
                assert.ok(op.revealDepth >= 0.449, `Opening ${op.id} revealDepth < 0.45 m: ${op.revealDepth}`);
            }
        }

        // Physical sightlines remain intact
        const sl = verifyModelSightlines(mOn);
        const slList = Array.isArray(sl) ? sl : sl.results || [];
        for (const s of slList) {
            assert.equal(s.ok, true, `${pid} sightline ${s.id} violated under tonal modulation`);
        }

        // Explicit tonal provenance with exact numeric values when active, zero when off or sourceInfluence === 0
        const provOn = mOn.provenance.filter((p) => p.rule === 'tonal' && p.offSwitch === 'tonal');
        assert.ok(provOn.length >= 1, `${pid} must emit tonal provenance when rules.tonal is on`);
        assert.ok(
            provOn.some((p) => /tensile strain|cloud momentum/i.test(p.reason) && /\d+\.\d{2}/.test(p.reason)),
            `${pid} tonal provenance must record exact numeric values`,
        );
        assert.equal(mOff.provenance.filter((p) => p.rule === 'tonal').length, 0);
        assert.equal(mNeutral.provenance.filter((p) => p.rule === 'tonal').length, 0);
        assert.notEqual(mOn.revisionId, mOff.revisionId, `${pid} tonal toggle must measurably change model`);
    }

    // Legacy analysis without tonal field loads and generates cleanly with zero tonal modulation
    const legacy = structuredClone(analysis);
    delete legacy.tonal;
    const mLegacyOn = generateBuildingModel(legacy, returningCourtExampleRecipe({ rules: { tonal: true } }), null);
    const mLegacyOff = generateBuildingModel(legacy, returningCourtExampleRecipe({ rules: { tonal: false } }), null);
    assert.equal(validateBuildingModel(mLegacyOn).ok, true);
    assert.equal(mLegacyOn.provenance.filter((p) => p.musicalFeature?.startsWith('tonal.')).length, 0);
    assert.deepEqual(mLegacyOn.elements, mLegacyOff.elements);
    assert.deepEqual(mLegacyOn.openings, mLegacyOff.openings);
});

test('BWV 846 includes compact Spiral Array analysis and passes full validation', () => {
    const events = demonstrationForces();
    const duration = Math.max(...events.map((e) => e.end));
    const bwv = analyzeEvents(events, duration, { kind: 'BWV 846' });
    assert.ok(bwv.tonal);
    assert.equal(bwv.tonal.tensileStrain.length, bwv.groups.length);
    assert.equal(bwv.tonal.cloudMomentum.length, bwv.groups.length);
    assert.equal(bwv.tonal.cloudDiameter.length, bwv.groups.length);
    assert.ok(bwv.tonal.summary.maxStrain > 0);
    assert.ok(bwv.tonal.summary.maxMomentum > 0);
    assert.ok(bwv.tonal.summary.maxDiameter > 0);
    const json = JSON.stringify(serializeAnalysis(bwv));
    assert.ok(json.length < 150_000, `BWV 846 serialized size ${json.length} >= 150 KB`);

    const model = generateBuildingModel(bwv, returningCourtExampleRecipe(), null);
    assert.equal(validateBuildingModel(model).ok, true);
});

test('HPSS cleanly separates bass (110 Hz), treble (1320 Hz), percussive clicks, and combined mixture', () => {
    const sr = 16000;
    const dur = 3.0;
    const bass = makeSine(110, dur, sr, 0.5);
    const mid = makeSine(440, dur, sr, 0.5);
    const treble = makeSine(1320, dur, sr, 0.5);
    const clickTimes = [0.4, 0.9, 1.4, 1.9, 2.4];
    const clicks = makeClicks(clickTimes, dur, sr, 0.95);

    // Pure bass -> plinth stratum
    const sBass = separateHarmonicPercussive(bass, sr);
    assert.ok(sBass.bass > 0.9, `Expected pure 110 Hz bass > 0.9, got ${sBass.bass}`);
    assert.ok(sBass.plinth === sBass.bass && sBass.treble < 0.05);
    assert.ok(sBass.harmonicRatio > 0.85);
    assert.equal(sBass.percussiveOnsets.length, 0);

    // Pure treble -> lantern stratum
    const sTreble = separateHarmonicPercussive(treble, sr);
    assert.ok(sTreble.treble > 0.9, `Expected pure 1320 Hz treble > 0.9, got ${sTreble.treble}`);
    assert.ok(sTreble.lantern === sTreble.treble && sTreble.bass < 0.05);
    assert.ok(sTreble.harmonicRatio > 0.85);

    // Pure mid -> arcade stratum
    const sMid = separateHarmonicPercussive(mid, sr);
    assert.ok(sMid.mid > 0.9, `Expected pure 440 Hz mid > 0.9, got ${sMid.mid}`);
    assert.ok(sMid.arcade === sMid.mid && sMid.bass < 0.05 && sMid.treble < 0.05);

    // Pure percussive clicks -> high percussive ratio + recovered onset lattice
    const sClicks = separateHarmonicPercussive(clicks, sr);
    assert.ok(sClicks.percussiveRatio > 0.7, `Expected percussiveRatio > 0.7, got ${sClicks.percussiveRatio}`);
    assert.ok(
        sClicks.percussiveOnsets.length >= clickTimes.length - 1,
        `Expected >= ${clickTimes.length - 1} click onsets, got ${sClicks.percussiveOnsets.length}`,
    );

    // Combined mixture: bass + treble + percussive clicks
    const mixBuf = new Float32Array(bass.length);
    for (let i = 0; i < mixBuf.length; i++) {
        mixBuf[i] = 0.35 * bass[i] + 0.35 * treble[i] + 0.9 * clicks[i];
    }
    const analysis = analyzeAudio(mixBuf, sr, { kind: 'HPSS Mixture' });
    assert.ok(analysis.strata, 'analyzeAudio must expose strata');
    assert.ok(analysis.strata.bass > 0.25, `Expected mixture bass > 0.25, got ${analysis.strata.bass}`);
    assert.ok(analysis.strata.treble > 0.25, `Expected mixture treble > 0.25, got ${analysis.strata.treble}`);
    assert.ok(analysis.strata.mid < 0.15, `Expected mixture mid < 0.15, got ${analysis.strata.mid}`);
    assert.ok(
        analysis.strata.percussiveOnsets.length >= clickTimes.length - 1,
        `Expected mixture percussive onsets >= ${clickTimes.length - 1}, got ${analysis.strata.percussiveOnsets.length}`,
    );
    assert.ok(analysis.strata.cadence.some((v) => v > 0), 'Expected non-zero cadence vector');

    // Gain and inversion invariance
    const quiet = mixBuf.map((v) => v * 0.2);
    const inv = mixBuf.map((v) => -v);
    assert.deepEqual(separateHarmonicPercussive(quiet, sr), separateHarmonicPercussive(mixBuf, sr));
    assert.deepEqual(separateHarmonicPercussive(inv, sr), separateHarmonicPercussive(mixBuf, sr));
    assert.deepEqual(separateHarmonicPercussive([mixBuf, inv], sr), separateHarmonicPercussive(mixBuf, sr));
});
