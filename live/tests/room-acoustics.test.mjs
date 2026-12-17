import test from 'node:test';
import assert from 'node:assert/strict';

import { demonstrationForces } from '../audio.mjs';
import { analyzeEvents } from '../maker/analysis.mjs';
import { generateBuildingModel, returningCourtExampleRecipe } from '../maker/proposals.mjs';
import {
    OCTAVE_BANDS,
    MAX_IR_PEAK,
    MODEL_DISCLAIMER,
    airProperties,
    evaluateRoomAcoustics,
    synthesizeRoomIR,
    createTestImpulseBuffer,
    createSpatialAudioController,
} from '../maker/acoustics.mjs';

const bwvAnalysis = analyzeEvents(demonstrationForces(), { kind: 'BWV 846', title: 'BWV 846' });
const returningCourt = generateBuildingModel(bwvAnalysis, returningCourtExampleRecipe());
const branchingHall = generateBuildingModel(bwvAnalysis, { proposalId: 'branching-hall' });
const excavatedTerrace = generateBuildingModel(bwvAnalysis, { proposalId: 'excavated-terrace' });

function assertCleanIR(ir, label) {
    assert.ok(ir.left instanceof Float32Array && ir.right instanceof Float32Array, `${label}: stereo Float32Arrays`);
    assert.equal(ir.left.length, ir.right.length, `${label}: equal channel lengths`);
    assert.ok(ir.left.length > 1000, `${label}: non-trivial IR length`);
    assert.ok(ir.peakAbs <= MAX_IR_PEAK + 1e-6, `${label}: peakAbs ${ir.peakAbs} <= ${MAX_IR_PEAK}`);
    for (let i = 0; i < ir.left.length; i++) {
        assert.ok(Number.isFinite(ir.left[i]), `${label}: finite left[${i}]`);
        assert.ok(Number.isFinite(ir.right[i]), `${label}: finite right[${i}]`);
        assert.ok(Math.abs(ir.left[i]) <= MAX_IR_PEAK + 1e-5, `${label}: zero clipping left[${i}]`);
        assert.ok(Math.abs(ir.right[i]) <= MAX_IR_PEAK + 1e-5, `${label}: zero clipping right[${i}]`);
    }
}

test('ISO 9613-1 air properties & all 3 proposals produce passive, honest, finite acoustics', () => {
    const air = airProperties({ tempC: 20, rh: 50 });
    assert.equal(air.dbPerMeter.length, 6);
    assert.ok(air.speed > 340 && air.speed < 346, `sound speed ~343 m/s (got ${air.speed})`);
    for (let i = 1; i < air.dbPerMeter.length; i++) {
        assert.ok(
            air.dbPerMeter[i] > air.dbPerMeter[i - 1],
            `air absorption strictly increases with frequency (${OCTAVE_BANDS[i]} Hz)`,
        );
    }

    for (const [name, model] of [
        ['returning-court', returningCourt],
        ['branching-hall', branchingHall],
        ['excavated-terrace', excavatedTerrace],
    ]) {
        const res = evaluateRoomAcoustics(model);
        assert.equal(res.bandsHz.length, 6, `${name}: 6 octave bands`);
        assert.equal(res.passiveEnergyConserved, true, `${name}: coupled-cell solver is strictly passive`);
        assert.ok(Number.isFinite(res.dryLevelDb), `${name}: finite dryLevelDb`);
        assert.ok(Number.isFinite(res.wetLevelDb), `${name}: finite wetLevelDb`);
        assert.ok(Number.isFinite(res.earlyArrivalMs), `${name}: finite earlyArrivalMs`);
        assert.ok(res.t30Sec === null || (res.t30Sec > 0.05 && res.t30Sec < 12), `${name}: plausible T30 (${res.t30Sec})`);
        assert.equal(res.modelDisclaimer, MODEL_DISCLAIMER, `${name}: explicit simplified-model disclaimer`);
        assert.ok(!/york/i.test(res.modelDisclaimer), `${name}: never claims York Minster calibration`);

        const ir = synthesizeRoomIR(res, 48000, { mode: 'level-matched' });
        assertCleanIR(ir, name);
    }
});

test('Fixed source + moving listener: Entry -> Gallery -> Lantern -> Return Room differs measurably', () => {
    const sourcePos = [-8.5, 1.5, 12.0]; // Fixed source in Entry/South gallery
    const entryPose = evaluateRoomAcoustics(returningCourt, { sourcePos, listenerPos: [-4.0, 1.6, 12.0] });
    const eastPose = evaluateRoomAcoustics(returningCourt, { sourcePos, listenerPos: [15.0, 1.6, 2.0] });
    const lanternPose = evaluateRoomAcoustics(returningCourt, { sourcePos, listenerPos: [-15.0, 1.6, -3.5] });
    const returnPose = evaluateRoomAcoustics(returningCourt, { sourcePos, listenerPos: [-15.0, 1.6, 12.4] });

    assert.equal(entryPose.cellId, 'cell-entry-south');
    assert.equal(eastPose.cellId, 'cell-east');
    assert.equal(lanternPose.cellId, 'cell-lantern');
    assert.equal(returnPose.cellId, 'cell-return');

    // Moving away from fixed source increases delay and reduces direct level
    assert.ok(
        eastPose.directDelayMs > entryPose.directDelayMs + 30,
        `East gallery delay (${eastPose.directDelayMs} ms) > Entry (${entryPose.directDelayMs} ms)`,
    );
    assert.ok(
        entryPose.dryLevelDb > eastPose.dryLevelDb + 6,
        `Entry dry level (${entryPose.dryLevelDb} dB) > East gallery (${eastPose.dryLevelDb} dB)`,
    );

    // Local room acoustics contrast: Lantern (11.5m tall limestone) vs Entry Gallery (3.1m timber) vs North Dark vs Open Court
    const inEntry = evaluateRoomAcoustics(returningCourt, {
        sourcePos: [-6.0, 1.5, 12.0],
        listenerPos: [-2.0, 1.6, 12.0],
    });
    const inLantern = evaluateRoomAcoustics(returningCourt, {
        sourcePos: [-15.0, 1.5, -5.5],
        listenerPos: [-15.0, 1.6, -1.5],
    });
    const inNorthDark = evaluateRoomAcoustics(returningCourt, {
        sourcePos: [-3.0, 1.5, -15.1],
        listenerPos: [1.0, 1.6, -15.1],
    });
    const inOpenCourt = evaluateRoomAcoustics(returningCourt, {
        sourcePos: [-2.0, 1.5, 0.0],
        listenerPos: [2.0, 1.6, 0.0],
    });

    assert.ok(
        inLantern.t30Sec > inEntry.t30Sec + 0.15,
        `Tall limestone Lantern T30 (${inLantern.t30Sec}s) > timber Entry Gallery (${inEntry.t30Sec}s)`,
    );
    assert.ok(
        inLantern.t30Sec > inNorthDark.t30Sec + 0.2,
        `Lantern T30 (${inLantern.t30Sec}s) > damped North Dark passage (${inNorthDark.t30Sec}s)`,
    );
    assert.ok(
        inOpenCourt.t30Sec < inLantern.t30Sec - 0.3,
        `Open Court T30 (${inOpenCourt.t30Sec}s) decays much faster than enclosed Lantern (${inLantern.t30Sec}s)`,
    );
});

test('Fixed listener + moving source alters direct arrival delay, dry level, and early-to-late balance', () => {
    const listenerPos = [-9.0, 1.6, 12.0];
    const nearSrc = evaluateRoomAcoustics(returningCourt, { sourcePos: [-6.0, 1.5, 12.0], listenerPos });
    const midSrc = evaluateRoomAcoustics(returningCourt, { sourcePos: [3.0, 1.5, 12.0], listenerPos });
    const farSrc = evaluateRoomAcoustics(returningCourt, { sourcePos: [15.0, 1.5, 12.0], listenerPos });

    assert.ok(nearSrc.directDelayMs < midSrc.directDelayMs && midSrc.directDelayMs < farSrc.directDelayMs);
    assert.ok(nearSrc.dryLevelDb > midSrc.dryLevelDb + 4, 'Near source louder than mid source');
    assert.ok(midSrc.dryLevelDb > farSrc.dryLevelDb + 3, 'Mid source louder than far source');
    assert.ok(
        nearSrc.earlyToLateDb > farSrc.earlyToLateDb + 2,
        `Near source C80 (${nearSrc.earlyToLateDb} dB) > far source C80 (${farSrc.earlyToLateDb} dB)`,
    );
});

test('Camera-only 360-degree yaw rotation: smooth L/R energy transition, zero snapping, invariant total energy', () => {
    // Source directly East (+X) of listener in South gallery
    const baseRes = evaluateRoomAcoustics(returningCourt, {
        sourcePos: [2.0, 1.5, 12.0],
        listenerPos: [-3.0, 1.6, 12.0],
        yaw: 0,
    });

    const steps = 36;
    const balances = [];
    const energies = [];
    for (let i = 0; i <= steps; i++) {
        const yaw = (i / steps) * Math.PI * 2;
        const ir = synthesizeRoomIR(baseRes, 48000, { yaw, mode: 'unnormalized', wet: 0.25 });
        assertCleanIR(ir, `yaw=${yaw.toFixed(2)}`);
        balances.push(ir.balance);
        energies.push(ir.totalEnergy);
    }

    // At yaw = 0 (facing North -Z), East (+X) is to the listener's RIGHT -> positive balance
    assert.ok(balances[0] > 0.35, `yaw=0 (East on right) balance ${balances[0]} > 0.35`);
    // At yaw = PI (facing South +Z), East (+X) is to the listener's LEFT -> negative balance
    assert.ok(balances[steps / 2] < -0.35, `yaw=PI (East on left) balance ${balances[steps / 2]} < -0.35`);
    // At yaw = PI/2 (facing West -X) and 3*PI/2 (facing East +X), source is behind/ahead -> near 0
    assert.ok(Math.abs(balances[steps / 4]) < 0.12, `yaw=PI/2 near-center balance ${balances[steps / 4]}`);
    assert.ok(Math.abs(balances[(3 * steps) / 4]) < 0.12, `yaw=3PI/2 near-center balance ${balances[(3 * steps) / 4]}`);

    // Continuity & monotonicity: smooth cosine-like transition with zero snapping across 10-degree steps
    let maxStepJump = 0;
    for (let i = 1; i < balances.length; i++) {
        const jump = Math.abs(balances[i] - balances[i - 1]);
        if (jump > maxStepJump) maxStepJump = jump;
    }
    assert.ok(maxStepJump < 0.26, `smooth 360-degree L/R panning (max 10-deg step jump = ${maxStepJump.toFixed(3)})`);
    // Monotonically decreasing from yaw=0 to yaw=PI, monotonically increasing from yaw=PI to yaw=2*PI
    for (let i = 1; i <= steps / 2; i++) {
        assert.ok(balances[i] <= balances[i - 1] + 0.02, `smoothly decreases 0..PI at step ${i}`);
    }
    for (let i = steps / 2 + 1; i <= steps; i++) {
        assert.ok(balances[i] >= balances[i - 1] - 0.02, `smoothly increases PI..2PI at step ${i}`);
    }

    // Wrap-around continuity (0 === 2*PI)
    assert.ok(Math.abs(balances[0] - balances[steps]) < 1e-3, '0 and 2*PI wrap smoothly');

    // Total energy invariance across 360-degree yaw sweep
    const meanE = energies.reduce((a, b) => a + b, 0) / energies.length;
    const maxRelDev = Math.max(...energies.map((e) => Math.abs(e - meanE) / meanE));
    assert.ok(
        maxRelDev < 0.06,
        `total L+R energy invariant across 360-deg yaw (max rel dev = ${(maxRelDev * 100).toFixed(2)}%)`,
    );
});

test('Changed surface absorption (timber vs limestone) measurably shifts T30 and octave-band decay', () => {
    const pose = { sourcePos: [-15.0, 1.5, -5.5], listenerPos: [-15.0, 1.6, -1.5] };
    const defaultRes = evaluateRoomAcoustics(returningCourt, pose);
    const allLimestone = evaluateRoomAcoustics(returningCourt, {
        ...pose,
        materialMap: { timber_soffit: 'limestone_ashlar', timber_endgrain: 'limestone_ashlar' },
    });
    const allTimber = evaluateRoomAcoustics(returningCourt, {
        ...pose,
        materialMap: { limestone_ashlar: 'timber_endgrain', limestone_honed: 'timber_endgrain' },
    });

    assert.ok(
        allLimestone.t30Sec > defaultRes.t30Sec,
        `More reflective limestone (${allLimestone.t30Sec}s) > default (${defaultRes.t30Sec}s)`,
    );
    assert.ok(
        allTimber.t30Sec < defaultRes.t30Sec - 0.15,
        `More absorptive timber (${allTimber.t30Sec}s) < default (${defaultRes.t30Sec}s)`,
    );
    // High-frequency (4000 Hz, band 5) shifts strongly when limestone becomes end-grain timber
    assert.ok(
        allTimber.bandT30[5] < allLimestone.bandT30[5] - 0.25,
        `4 kHz T30 timber (${allTimber.bandT30[5]}s) < limestone (${allLimestone.bandT30[5]}s)`,
    );
});

test('Sealed opening test: sealing Return Room low cut (op-return-cut) alters direct visibility, detour arrival, and C80', () => {
    // Source in Entry Vestibule, listener in Return Room directly aligned through op-return-cut (Y=0.65..1.85, Z=11.4..14.0)
    const pair = {
        sourcePos: [-9.0, 1.3, 12.7],
        listenerPos: [-15.0, 1.3, 12.7],
    };
    const openRes = evaluateRoomAcoustics(returningCourt, pair);
    const sealedRes = evaluateRoomAcoustics(returningCourt, {
        ...pair,
        sealedOpeningIds: ['op-return-cut'],
    });

    assert.equal(openRes.directVisible, true, 'Open return cut has unobstructed direct path');
    assert.equal(sealedRes.directVisible, false, 'Sealed return cut blocks direct path');
    assert.equal(sealedRes.occludedBy, 'sealed:op-return-cut');
    assert.equal(sealedRes.throughAperture, true, 'Sound detours through remaining open return gate');
    assert.equal(sealedRes.apertureOpeningId, 'op-return-gate');
    assert.ok(
        sealedRes.detour.delayMs > openRes.directDelayMs + 2.0,
        `Aperture detour (${sealedRes.detour.delayMs} ms) delayed vs direct (${openRes.directDelayMs} ms)`,
    );
    assert.ok(
        openRes.dryLevelDb > sealedRes.dryLevelDb + 4.0,
        `Open cut dry level (${openRes.dryLevelDb} dB) > sealed (${sealedRes.dryLevelDb} dB)`,
    );
    assert.ok(
        Math.abs(openRes.earlyToLateDb - sealedRes.earlyToLateDb) > 1.5,
        `C80 shifts measurably when return cut is sealed (open=${openRes.earlyToLateDb} dB vs sealed=${sealedRes.earlyToLateDb} dB)`,
    );
});

test('Behind-pier occlusion test: crossing behind Lantern baffle pier shifts direct visibility and direct/early balance', () => {
    const sourcePos = [-13.0, 1.5, -4.0]; // Inside Lantern near East side
    const clearPose = evaluateRoomAcoustics(returningCourt, {
        sourcePos,
        listenerPos: [-15.0, 1.6, -9.5], // Clear of baffle pier (X in [-13.65, -12.45])
    });
    const behindPierPose = evaluateRoomAcoustics(returningCourt, {
        sourcePos,
        listenerPos: [-13.0, 1.6, -9.5], // Directly behind el-lantern-baffle-pier (Z in [-7.5, -6.6])
    });

    assert.equal(clearPose.directVisible, true, 'Clear of baffle pier has direct line of sight');
    assert.equal(behindPierPose.directVisible, false, 'Behind baffle pier occludes direct ray');
    assert.equal(behindPierPose.occludedBy, 'el-lantern-baffle-pier');
    assert.ok(behindPierPose.detour !== null, 'Edge detour path around baffle pier computed');
    assert.ok(
        clearPose.dryLevelDb > behindPierPose.dryLevelDb + 3.0,
        `Direct level drops behind baffle pier (${clearPose.dryLevelDb} dB -> ${behindPierPose.dryLevelDb} dB)`,
    );
});

test('Level-matched audition vs unnormalized diagnostic IR comparison modes', () => {
    const nearRes = evaluateRoomAcoustics(returningCourt, {
        sourcePos: [-8.0, 1.5, 12.0],
        listenerPos: [-5.0, 1.6, 12.0],
    });
    const farRes = evaluateRoomAcoustics(returningCourt, {
        sourcePos: [-8.0, 1.5, 12.0],
        listenerPos: [10.0, 1.6, 12.0],
    });

    const nearUnnorm = synthesizeRoomIR(nearRes, 48000, { mode: 'unnormalized' });
    const farUnnorm = synthesizeRoomIR(farRes, 48000, { mode: 'unnormalized' });
    assert.ok(
        nearUnnorm.rms > farUnnorm.rms * 1.4,
        `Unnormalized mode preserves physical distance drop (near RMS ${nearUnnorm.rms} > far RMS ${farUnnorm.rms})`,
    );

    const nearMatched = synthesizeRoomIR(nearRes, 48000, { mode: 'level-matched', targetRms: 0.25 });
    const farMatched = synthesizeRoomIR(farRes, 48000, { mode: 'level-matched', targetRms: 0.25 });
    assert.ok(
        Math.abs(nearMatched.rms - farMatched.rms) / Math.max(nearMatched.rms, 1e-6) < 0.03,
        `Level-matched mode normalizes Pose A/B to equal RMS (${nearMatched.rms} vs ${farMatched.rms})`,
    );
    assert.equal(nearMatched.dryGainMatched, nearMatched.rms, 'Dry vs Room level-match gain equals room RMS');
});

test('Spatial audio controller: silence default, test impulse, cache, equal-power crossfade & stale revision rejection', () => {
    const ctrl = createSpatialAudioController({ sampleRate: 48000, crossfadeMs: 90 });
    // Strict no-autoplay silence default
    assert.equal(ctrl.sourceMode, 'silence');
    assert.equal(ctrl.crossfadeMs, 90);
    assert.throws(() => ctrl.setSourceMode('autoplay-music'), /Unsupported audio source mode/);

    // Nonmusical test impulses (click & sweep)
    const click = createTestImpulseBuffer(48000, 'click');
    const sweep = createTestImpulseBuffer(48000, 'sweep');
    assert.ok(click.samples.length > 0 && click.samples.every(Number.isFinite));
    assert.ok(sweep.samples.length > 0 && sweep.samples.every(Number.isFinite));

    // Commit revision A
    ctrl.setDesignRevision('rev-rc-A', returningCourt);
    const first = ctrl.updatePose({ x: -9.0, y: 1.6, z: 12.0, yaw: 0 });
    assert.equal(first.accepted, true);
    assert.equal(first.cached, false);
    assertCleanIR(first.ir, 'controller-first');

    // Second call at same pose hits cache
    const second = ctrl.updatePose({ x: -9.0, y: 1.6, z: 12.0, yaw: 0 });
    assert.equal(second.accepted, true);
    assert.equal(second.cached, true);
    assert.equal(ctrl.crossfadeHistory.length, 2);
    assert.notEqual(ctrl.crossfadeHistory[0].toSlot, ctrl.crossfadeHistory[1].toSlot, 'Alternates A/B convolver slots');

    // Pose A / Pose B level-matched snapshot & toggle
    ctrl.snapshotPose('A', { x: -9.0, y: 1.6, z: 12.0, yaw: 0 });
    ctrl.snapshotPose('B', { x: -15.0, y: 1.6, z: -3.5, yaw: -1.5 });
    const cmpA = ctrl.comparePoseSlot('A');
    const cmpB = ctrl.comparePoseSlot('B');
    assert.equal(cmpA.accepted, true);
    assert.equal(cmpB.accepted, true);
    assert.equal(cmpA.response.cellId, 'cell-entry-south');
    assert.equal(cmpB.response.cellId, 'cell-lantern');

    // Stale revision guard: begin evaluation on rev-rc-A, then switch to rev-bh-B before committing
    const staleTicket = ctrl.beginEvaluation({ x: 0, y: 1.6, z: 12.0, yaw: 0 });
    ctrl.setDesignRevision('rev-bh-B', branchingHall);
    assert.equal(ctrl.cacheSize, 0, 'Revision switch clears stale pose cache');
    assert.equal(ctrl.isCurrent(staleTicket), false, 'Ticket from previous revision is marked stale');
    const rejected = ctrl.commitEvaluation(staleTicket, first.response, first.ir);
    assert.equal(rejected.accepted, false);
    assert.equal(rejected.reason, 'stale-revision');
    assert.equal(ctrl.activeResponse, null, 'Stale commit must not overwrite active state');
});
