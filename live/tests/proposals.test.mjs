import assert from 'node:assert/strict';
import test from 'node:test';
import { demonstrationForces } from '../audio.mjs';
import { analyzeAudio, analyzeEvents } from '../maker/analysis.mjs';
import { defaultRecipe, validateBuildingModel, contentHash } from '../maker/schema.mjs';
import {
    PROPOSAL_IDS,
    returningCourtExampleRecipe,
    generateBuildingModel,
} from '../maker/proposals.mjs';
import { tessellateBuildingModel, verifyTessellation } from '../maker/craft.mjs';
import { verifyModelSightlines } from '../maker/walker.mjs';

function makeTripartiteEvents(pattern) {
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
                events.push({ hz: pitches[step % pitches.length], start: t, end: t + 0.34, power: 0.72 });
                t += 0.375;
            }
        }
    }
    return { events, duration: t };
}

function makeBurstPcm(burstSec, durationSec = 10.24, sampleRate = 8000) {
    const len = Math.round(durationSec * sampleRate);
    const samples = new Float32Array(len);
    const startIdx = Math.round(burstSec * sampleRate);
    const burstLen = Math.round(0.18 * sampleRate);
    for (let i = 0; i < burstLen && startIdx + i < len; i++) {
        const env = Math.sin((Math.PI * i) / burstLen);
        samples[startIdx + i] = env * 0.85 * Math.sin((2 * Math.PI * 440 * i) / sampleRate);
    }
    return { samples, sampleRate };
}

function makeNoisePcm(durationSec = 8.0, sampleRate = 8000) {
    const len = Math.round(durationSec * sampleRate);
    const samples = new Float32Array(len);
    let seed = 1337;
    for (let i = 0; i < len; i++) {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        samples[i] = (((seed >>> 16) - 32768) / 32768) * 0.5;
    }
    return { samples, sampleRate };
}

function getBwv846Analysis() {
    const events = demonstrationForces();
    const duration = Math.max(...events.map((e) => e.end));
    return analyzeEvents(events, duration, { kind: 'Recording' });
}

function getReversedBwv846Analysis() {
    const events = demonstrationForces();
    const duration = Math.max(...events.map((e) => e.end));
    const rev = events
        .map((e) => ({
            ...e,
            start: Math.max(0, duration - e.end),
            end: Math.max(0.01, duration - e.start),
        }))
        .sort((a, b) => a.start - b.start);
    return analyzeEvents(rev, duration, { kind: 'Recording' });
}

test('All 3 proposals validate with 0 errors across BWV 846, silence, unpitched noise, A-B-A, A-A-B, single-event, and reversed inputs', () => {
    const bwv = getBwv846Analysis();
    const reversed = getReversedBwv846Analysis();
    const silent = analyzeAudio(new Float32Array(8000 * 4), 8000, { kind: 'Recording' });
    const noisePcm = makeNoisePcm(6, 8000);
    const unpitched = analyzeAudio(noisePcm.samples, noisePcm.sampleRate, { kind: 'Recording' });
    const abaRaw = makeTripartiteEvents(['A', 'B', 'A']);
    const aba = analyzeEvents(abaRaw.events, abaRaw.duration, { kind: 'Recording' });
    const aabRaw = makeTripartiteEvents(['A', 'A', 'B']);
    const aab = analyzeEvents(aabRaw.events, aabRaw.duration, { kind: 'Recording' });
    const singleRaw = makeBurstPcm(2.5, 8.0, 8000);
    const single = analyzeAudio(singleRaw.samples, singleRaw.sampleRate, { kind: 'Recording' });

    const inputs = [
        ['bwv846', bwv],
        ['silence', silent],
        ['unpitched', unpitched],
        ['aba', aba],
        ['aab', aab],
        ['single-event', single],
        ['reversed', reversed],
    ];

    for (const pid of PROPOSAL_IDS) {
        const recipe = pid === 'returning-court' ? returningCourtExampleRecipe() : defaultRecipe(pid, { rules: { plateInfluence: 0 } });
        for (const [label, analysis] of inputs) {
            const model = generateBuildingModel(analysis, recipe, null);
            const v = validateBuildingModel(model);
            assert.equal(
                v.ok,
                true,
                `Proposal ${pid} on ${label} failed validation: ${JSON.stringify(v.errors)}`,
            );
            assert.equal(v.errors.length, 0);
            assert.equal(v.stats.floorComponents, 1, `Proposal ${pid} on ${label} should have 1 connected walkable floor component`);
        }
    }
});

test('Proposals A, B, C produce genuinely distinct spatial adjacency graphs, room sets, and silhouettes from the same source', () => {
    const bwv = getBwv846Analysis();
    const modelA = generateBuildingModel(bwv, returningCourtExampleRecipe(), null);
    const modelB = generateBuildingModel(bwv, defaultRecipe('branching-hall', { rules: { plateInfluence: 0 } }), null);
    const modelC = generateBuildingModel(bwv, defaultRecipe('excavated-terrace', { rules: { plateInfluence: 0 } }), null);

    // Distinct room sets
    const roomsA = new Set(modelA.rooms.map((r) => r.id));
    const roomsB = new Set(modelB.rooms.map((r) => r.id));
    const roomsC = new Set(modelC.rooms.map((r) => r.id));
    assert.ok([...roomsA].every((id) => !roomsB.has(id) && !roomsC.has(id)));
    assert.ok([...roomsB].every((id) => !roomsC.has(id)));

    // Distinct acoustic cell graphs & silhouettes (height / ground profile)
    assert.equal(modelA.site.groundProfile.kind, 'plinth-level');
    assert.equal(modelC.site.groundProfile.kind, 'sloped-terrace');
    assert.ok(modelA.rooms.some((r) => r.kind === 'open-court' && r.id === 'rm-court'));
    assert.ok(modelB.joints.some((j) => j.code === 'J-08'), 'Branching Hall must include J-08 truss knife-plate joints');
    assert.ok(modelC.joints.some((j) => j.code === 'J-07'), 'Excavated Terrace must include J-07 step nosing joints');
    assert.ok(modelC.circulation.floors.some((f) => f.elevationFn.kind === 'ramp' && Math.abs(f.elevationFn.y0 - f.elevationFn.y1) > 3.0));

    // Verify full 6-beat realization on Returning Court for BWV 846
    assert.equal(modelA.rules.summary.pairedActive, true);
    assert.equal(modelA.rules.summary.breakActive, true);
    assert.equal(modelA.rules.summary.lanternActive, true);
    assert.equal(modelA.rules.summary.lanternWing, 'west');
    assert.equal(modelA.rules.summary.closedReturn, true);
    assert.ok(modelA.openings.some((o) => o.sealed === true && o.kind === 'sealed-reveal'));
    assert.ok(modelA.openings.some((o) => o.id === 'op-return-cut'));
});

test('Controlled intervention: restoring recurrence in a modified trace restores the missing opening', () => {
    const bwv = getBwv846Analysis();
    const recipe = returningCourtExampleRecipe();
    const withBreak = generateBuildingModel(bwv, recipe, null);
    assert.equal(withBreak.rules.summary.breakActive, true);
    assert.ok(withBreak.openings.some((o) => o.sealed === true), 'Original trace with break must seal reveal b');

    // Restore recurrence on the trace (remove recurrenceBreak & restore halfMatch = 1.0)
    const restored = structuredClone(bwv);
    restored.cues.recurrenceBreak = {
        detected: false,
        time: null,
        groupIndex: null,
        beforeMatch: 1,
        afterMatch: 1,
        confidence: 0,
        reason: 'Restored recurrence.',
    };
    for (const g of restored.groups) g.halfMatch = 1;

    const withoutBreak = generateBuildingModel(restored, recipe, null);
    assert.equal(withoutBreak.rules.summary.breakActive, false);
    assert.equal(
        withoutBreak.openings.filter((o) => o.sealed === true).length,
        0,
        'Restoring recurrence must restore the missing opening (0 sealed reveals)',
    );
});

test('Controlled intervention: A-B-A vs A-A-B alters Returning Court topology and return closure', () => {
    const abaRaw = makeTripartiteEvents(['A', 'B', 'A']);
    const aabRaw = makeTripartiteEvents(['A', 'A', 'B']);
    const aba = analyzeEvents(abaRaw.events, abaRaw.duration, { kind: 'Recording' });
    const aab = analyzeEvents(aabRaw.events, aabRaw.duration, { kind: 'Recording' });
    const recipe = returningCourtExampleRecipe();

    const modelABA = generateBuildingModel(aba, recipe, null);
    const modelAAB = generateBuildingModel(aab, recipe, null);

    assert.equal(modelABA.rules.summary.closedReturn, true, 'A-B-A must close the returning court loop');
    assert.equal(modelAAB.rules.summary.closedReturn, false, 'A-A-B must open the SW corner instead of closing the return loop');
    assert.ok(modelABA.openings.some((o) => o.id === 'op-return-cut'));
    assert.ok(!modelAAB.openings.some((o) => o.id === 'op-return-cut'));
});

test('Controlled intervention: 1.024 s vs 8.192 s PCM WAV bursts move named clerestory fin by >= 0.25 m in expected direction without distorting bounds', () => {
    const earlyPcm = makeBurstPcm(1.024, 10.24, 8000);
    const latePcm = makeBurstPcm(8.192, 10.24, 8000);
    const earlyAn = analyzeAudio(earlyPcm.samples, earlyPcm.sampleRate, { kind: 'Recording' });
    const lateAn = analyzeAudio(latePcm.samples, latePcm.sampleRate, { kind: 'Recording' });

    // Proposal A (Returning Court): X shifts East (+X) as onset moves later
    const recA = returningCourtExampleRecipe();
    const mA1 = generateBuildingModel(earlyAn, recA, null);
    const mA2 = generateBuildingModel(lateAn, recA, null);
    const finA1 = mA1.elements.find((e) => e.id === 'el-clerestory-fin-primary');
    const finA2 = mA2.elements.find((e) => e.id === 'el-clerestory-fin-primary');
    const opA1 = mA1.openings.find((o) => o.id === 'op-clerestory-timing-primary');
    const opA2 = mA2.openings.find((o) => o.id === 'op-clerestory-timing-primary');
    assert.ok(finA1 && finA2 && opA1 && opA2);
    const deltaA = finA2.solid.origin[0] - finA1.solid.origin[0];
    assert.ok(deltaA >= 0.25, `Expected Returning Court timing fin shift >= 0.25 m, got ${deltaA}`);
    assert.ok(opA2.center[0] - opA1.center[0] >= 0.25, 'Opening center must also shift >= 0.25 m');
    assert.deepEqual(mA1.bounds, mA2.bounds, 'Overall building bounds must not distort');

    // Proposal B (Branching Hall): Z shifts as onset moves later
    const recB = defaultRecipe('branching-hall', { rules: { plateInfluence: 0 } });
    const mB1 = generateBuildingModel(earlyAn, recB, null);
    const mB2 = generateBuildingModel(lateAn, recB, null);
    const finB1 = mB1.elements.find((e) => e.id === 'el-b-clerestory-fin-primary');
    const finB2 = mB2.elements.find((e) => e.id === 'el-b-clerestory-fin-primary');
    assert.ok(finB2.solid.origin[2] - finB1.solid.origin[2] >= 0.25);

    // Proposal C (Excavated Terrace): Z shifts as onset moves later
    const recC = defaultRecipe('excavated-terrace', { rules: { plateInfluence: 0 } });
    const mC1 = generateBuildingModel(earlyAn, recC, null);
    const mC2 = generateBuildingModel(lateAn, recC, null);
    const finC1 = mC1.elements.find((e) => e.id === 'el-c-lightslot-fin-primary');
    const finC2 = mC2.elements.find((e) => e.id === 'el-c-lightslot-fin-primary');
    assert.ok(finC2.solid.origin[2] - finC1.solid.origin[2] >= 0.25);
});

test('sourceInfluence = 0 produces identical deterministic neutral model across completely different sources', () => {
    const bwv = getBwv846Analysis();
    const noisePcm = makeNoisePcm(5, 8000);
    const noise = analyzeAudio(noisePcm.samples, noisePcm.sampleRate, { kind: 'Recording' });

    for (const pid of PROPOSAL_IDS) {
        const neutralRecipe = defaultRecipe(pid, { rules: { sourceInfluence: 0, plateInfluence: 0 } });
        const m1 = generateBuildingModel(bwv, neutralRecipe, null);
        const m2 = generateBuildingModel(noise, neutralRecipe, null);
        assert.equal(m1.revisionId, m2.revisionId, `${pid} neutral revisionId must be identical across sources`);
        assert.equal(contentHash(m1), contentHash(m2), `${pid} neutral model must be bit-for-bit identical across sources`);
    }
});

test('plateInfluence = 0 removes plate displacement cleanly; plateInfluence > 0 modulates geometry with provenance', () => {
    const bwv = getBwv846Analysis();
    const mockPlate = { at: (u, v) => 0.85 * Math.sin(Math.PI * u) * Math.sin(Math.PI * v) + 0.1 };

    const recZero = returningCourtExampleRecipe({ rules: { plateInfluence: 0 } });
    const mNoPlate = generateBuildingModel(bwv, recZero, null);
    const mZeroPlate = generateBuildingModel(bwv, recZero, mockPlate);
    assert.equal(mNoPlate.revisionId, mZeroPlate.revisionId);
    assert.equal(contentHash(mNoPlate), contentHash(mZeroPlate), 'plateInfluence = 0 must ignore plate completely');

    const recActive = returningCourtExampleRecipe({ rules: { plateInfluence: 0.8 } });
    const mWithPlate = generateBuildingModel(bwv, recActive, mockPlate);
    assert.notEqual(mZeroPlate.revisionId, mWithPlate.revisionId);
    assert.ok(mWithPlate.provenance.some((p) => p.rule === 'plate' && p.offSwitch === 'plateInfluence'));
});

test('Filename / metadata change produces 0 geometric change; exact determinism on repeat', () => {
    const bwv1 = getBwv846Analysis();
    const bwv2 = structuredClone(bwv1);
    bwv2.source.kind = 'CompletelyDifferentFilename.wav';
    bwv2.source.info = 'Renamed file with different metadata';

    const recipe = returningCourtExampleRecipe();
    const m1 = generateBuildingModel(bwv1, recipe, null);
    const m2 = generateBuildingModel(bwv2, recipe, null);
    const m3 = generateBuildingModel(bwv1, recipe, null);

    assert.equal(m1.revisionId, m2.revisionId, 'Metadata/filename change must produce 0 change');
    assert.equal(contentHash(m1), contentHash(m2));
    assert.equal(contentHash(m1), contentHash(m3), 'Repeat generation must be bit-for-bit deterministic');
});

test('Reversing the piece visibly relocates the Returning Court energy-peak lantern from West to East', () => {
    const bwv = getBwv846Analysis();
    const rev = getReversedBwv846Analysis();
    const recipe = returningCourtExampleRecipe();

    const mFwd = generateBuildingModel(bwv, recipe, null);
    const mRev = generateBuildingModel(rev, recipe, null);

    assert.equal(mFwd.rules.summary.lanternWing, 'west');
    assert.equal(mRev.rules.summary.lanternWing, 'east');
});

test('Cross-module composition: craft.mjs tessellation and walker.mjs physical sightlines pass on all 3 proposals', () => {
    const bwv = getBwv846Analysis();
    for (const pid of PROPOSAL_IDS) {
        const recipe = pid === 'returning-court' ? returningCourtExampleRecipe() : defaultRecipe(pid, { rules: { plateInfluence: 0 } });
        const model = generateBuildingModel(bwv, recipe, null);

        const tess = tessellateBuildingModel(model, { quality: 'default' });
        const tv = verifyTessellation(tess);
        assert.equal(tv.ok, true, `${pid} craft tessellation failed: ${JSON.stringify(tv.errors)}`);

        const slCheck = verifyModelSightlines(model);
        const list = Array.isArray(slCheck) ? slCheck : slCheck.results || [];
        assert.ok(list.length > 0, `${pid} must declare physical sightlines`);
        for (const sl of list) {
            assert.equal(sl.ok, true, `${pid} sightline ${sl.id} failed: ${JSON.stringify(sl)}`);
        }
    }
});

test('Cycle 2 P0 regressions (T-01, T-03, T-05): anchored handrail, unglazed doorways, grounded roofs/bridges, solid non-paired cheeks, sculptural trees, and plinth steps', () => {
    const bwv = getBwv846Analysis();

    // T-01 & T-05: Returning Court
    const rc = generateBuildingModel(bwv, returningCourtExampleRecipe(), null);
    const handrail = rc.elements.find((e) => e.id === 'el-entry-handrail');
    assert.ok(handrail, 'Returning Court must include el-entry-handrail');
    assert.ok(handrail.bounds.high[2] <= 14.56, `Handrail must not protrude outside South wall, got zMax=${handrail.bounds.high[2]}`);
    assert.ok(handrail.bounds.low[0] >= -8.0, `Handrail must sit East of entry doorway (-9.9..-8.1), got xMin=${handrail.bounds.low[0]}`);
    const jtHandrail = rc.joints.find((j) => j.id === 'jt-entry-handrail');
    assert.equal(jtHandrail.dimensionsMm.length, undefined, 'J-05 joint must not pass redundant length override');
    // F-03: Lantern clerestory side cheeks & sealed settling transom
    assert.ok(rc.elements.some((e) => e.id === 'el-lantern-east-cheek-n') && rc.elements.some((e) => e.id === 'el-lantern-east-cheek-s'));
    const lanWallS = rc.elements.find((e) => e.id === 'el-lantern-wall-s');
    assert.ok(lanWallS.bounds.low[1] <= 3.15, `Lantern south wall must close settling transom down to 3.10 m, got ${lanWallS.bounds.low[1]}`);
    for (const op of rc.openings.filter((o) => o.kind === 'doorway')) {
        assert.equal(op.glazed, false, `Doorway ${op.id} must have glazed: false`);
    }
    assert.equal(rc.elements.filter((e) => e.id.startsWith('el-approach-step-')).length, 4, 'Must include 4 South plinth approach steps');
    assert.equal(rc.elements.filter((e) => e.id.startsWith('el-court-planter-curb-')).length, 4, 'Must include 4 courtyard planter curbs');
    assert.equal(rc.elements.filter((e) => e.id.startsWith('el-court-tree-canopy-')).length, 0, 'Must NOT emit raw cube tree canopies in elements[]');
    assert.equal(rc.site.horizonFeatures.filter((f) => f.kind === 'tree').length, 4, 'Must declare 4 sculptural trees in site.horizonFeatures');
    assert.ok(rc.elements.some((e) => e.id === 'el-lantern-pier-nw') && rc.elements.some((e) => e.id === 'el-lantern-pier-se'));

    // T-03: Returning Court motifs=false & sourceInfluence=0 solid cheeks and weather-tight SW loggia
    const rcNoMotifs = generateBuildingModel(bwv, returningCourtExampleRecipe({ rules: { motifs: false } }), null);
    const cheeks = rcNoMotifs.elements.filter((e) => e.id.includes('-cheek-'));
    assert.ok(cheeks.length >= 20, 'Non-paired bays must emit solid cheek walls instead of paper-thin fins');
    for (const c of cheeks) {
        assert.ok(Math.min(c.size[0], c.size[2]) >= 0.35, `Cheek ${c.id} must be >= 0.35 m thick`);
    }
    const rcNeutral = generateBuildingModel(bwv, returningCourtExampleRecipe({ rules: { sourceInfluence: 0 } }), null);
    assert.ok(rcNeutral.elements.some((e) => e.id === 'el-wall-s-sw-lintel'), 'Neutral SW loggia must retain continuous overhead fascia');
    assert.ok(rcNeutral.elements.some((e) => e.id === 'el-pier-sw-loggia-w'), 'Neutral SW loggia must have grounded bearing piers');

    // T-03: Branching Hall grounded piers, framed clerestory, non-coplanar gap bed
    const bh = generateBuildingModel(bwv, defaultRecipe('branching-hall', { rules: { plateInfluence: 0 } }), null);
    assert.equal(bh.elements.filter((e) => e.id.startsWith('el-b-bridge-pier-')).length, 4, 'Elevated bridge must rest on 4 grounded piers');
    assert.ok(bh.elements.some((e) => e.id === 'el-b-e-clerestory-sill') && bh.elements.some((e) => e.id === 'el-b-e-clerestory-head'));
    assert.ok(bh.elements.some((e) => e.id === 'el-b-w-ridge-post-s') && bh.elements.some((e) => e.id === 'el-b-e-ridge-post-n'));
    const gapBed = bh.elements.find((e) => e.id === 'el-b-gap-bed');
    assert.ok(gapBed.bounds.high[1] <= -0.02, 'Gap bed must sit recessed below Y=0 floor slabs to prevent z-fighting');

    // T-03: Excavated Terrace full-height retaining walls carrying every roof slab
    const et = generateBuildingModel(bwv, defaultRecipe('excavated-terrace', { rules: { plateInfluence: 0 } }), null);
    const retE = et.elements.find((e) => e.id === 'el-c-retaining-e');
    const roof3 = et.elements.find((e) => e.id === 'el-c-roof-ch3');
    assert.ok(retE.bounds.high[1] >= roof3.bounds.low[1], 'East retaining wall must reach underside of deepest chamber roof');
    assert.ok(et.elements.some((e) => e.id === 'el-c-ramp-divider-3'), 'Deep chamber must have grounded West bearing wall');
    assert.ok(et.elements.some((e) => e.id === 'el-c-terrace-earth-base'), 'Walkable East roof terrace must sit on grounded earth base');
});
