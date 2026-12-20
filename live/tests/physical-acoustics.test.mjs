import test from 'node:test';
import assert from 'node:assert/strict';
import { runInNewContext } from 'node:vm';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

import { demonstrationForces } from '../audio.mjs';
import { analyzeEvents } from '../maker/analysis.mjs';
import { generateBuildingModel, returningCourtExampleRecipe } from '../maker/proposals.mjs';
import { createDesignRevision, validateBuildingModel, validateRecipe } from '../maker/schema.mjs';
import { packLightmapUVs } from '../maker/hybrid-light.mjs';
import { createWorldView } from '../maker/world-view.mjs';
import {
    OCTAVE_BANDS,
    maekawaAttenuationDb,
    extractDiffractingEdges,
    evaluateRoomAcoustics,
    synthesizeRoomIR,
    createSpatialAudioController,
} from '../maker/acoustics.mjs';
import {
    encodeFoaDirection,
    encodeFoaAngles,
    rotateFoa,
    woodworthItdSec,
    woodworthEarDelaysSec,
    brownDudaShadowCoeffs,
    pinnaShelfCoeffs,
    decodeFoaBufferToBinaural,
} from '../maker/binaural.mjs';
import { createGroupedFDN, workletSource } from '../maker/grouped-fdn.mjs';
import { roomNetwork, listenerPose } from '../maker/listener.mjs';
import {
    ART_MAX_PATCHES,
    buildArchitecturalPatchGraph,
    solveAcousticRadiance,
    bakeArtFieldData,
} from '../maker/art-solver.mjs';
import { createSurfaceFields } from '../maker/surface-fields.mjs';
import {
    ACOUSTIC_TARGET_PRESETS,
    INVERSE_PARAM_BOUNDS,
    optimizeAcousticParameters,
} from '../maker/inverse-acoustics.mjs';
import {
    createExperienceState,
    reduceExperienceState,
    renderAcousticsDrawerHTML,
    renderViewLightingPanelHTML,
} from '../maker/experience.mjs';

const bwvAnalysis = analyzeEvents(demonstrationForces(), { kind: 'BWV 846', title: 'BWV 846' });
const returningCourt = generateBuildingModel(bwvAnalysis, returningCourtExampleRecipe());
const branchingHall = generateBuildingModel(bwvAnalysis, { proposalId: 'branching-hall' });
const excavatedTerrace = generateBuildingModel(bwvAnalysis, { proposalId: 'excavated-terrace' });

test('UTD / Maekawa finite-edge diffraction is monotonic with frequency and inserts edge-delayed taps around an occluding pier', () => {
    // 1. Exact analytical Maekawa / Kurze-Anderson formula monotonicity
    const atten = OCTAVE_BANDS.map((hz) => maekawaAttenuationDb(0.25, hz, 343));
    assert.ok(atten[0] >= 5.0, `125 Hz attenuation ${atten[0]} dB >= 5 dB`);
    for (let i = 1; i < atten.length; i++) {
        assert.ok(
            atten[i] > atten[i - 1],
            `Maekawa attenuation must increase monotonically: ${OCTAVE_BANDS[i]} Hz (${atten[i].toFixed(2)} dB) > ${OCTAVE_BANDS[i - 1]} Hz (${atten[i - 1].toFixed(2)} dB)`,
        );
    }
    assert.ok(atten[5] - atten[0] > 8.0, `4 kHz exceeds 125 Hz attenuation by > 8 dB (${atten[0].toFixed(2)} -> ${atten[5].toFixed(2)} dB)`);

    // 2. Edge extraction from piers, wall portal jambs, and screens
    const edges = extractDiffractingEdges(returningCourt, returningCourt.elements
        .filter((e) => e.acousticRole !== 'none' && e.kind !== 'glazing' && e.bounds?.low)
        .map((e) => ({
            id: e.id,
            kind: e.kind,
            low: e.bounds.low,
            high: e.bounds.high,
            isFloorOrRoof: e.acousticRole === 'floor' || e.acousticRole === 'roof',
        })));
    assert.ok(edges.some((e) => e.kind === 'pier' && e.orientation === 'vertical'), 'Extracts vertical pier edges');
    assert.ok(edges.some((e) => e.kind === 'jamb' && e.orientation === 'vertical'), 'Extracts wall portal jamb edges');
    assert.ok(edges.some((e) => e.kind === 'lintel' && e.orientation === 'horizontal'), 'Extracts horizontal portal lintel edges');
    assert.ok(edges.some((e) => e.kind === 'screen'), 'Extracts acoustic screen edges');

    // 3. Behind Lantern baffle pier: diffracted taps arrive after direct delay & 125 Hz wraps with strictly less attenuation than 4 kHz
    const behindPier = evaluateRoomAcoustics(returningCourt, {
        sourcePos: [-13.0, 1.5, -4.0],
        listenerPos: [-13.0, 1.6, -9.5],
    });
    assert.equal(behindPier.directVisible, false);
    assert.equal(behindPier.occludedBy, 'el-lantern-baffle-pier');
    assert.ok(behindPier.diffractedTaps.length >= 1, 'Produces finite-edge diffracted taps behind pier');

    const firstDiff = behindPier.diffractedTaps[0];
    assert.ok(
        firstDiff.delayMs > behindPier.directDelayMs,
        `Diffracted tap delay (${firstDiff.delayMs.toFixed(2)} ms) > direct delay (${behindPier.directDelayMs.toFixed(2)} ms)`,
    );
    assert.equal(firstDiff.attenuationDbByBand.length, 6);
    assert.ok(
        firstDiff.attenuationDbByBand[0] < firstDiff.attenuationDbByBand[5],
        `125 Hz attenuation (${firstDiff.attenuationDbByBand[0]} dB) < 4 kHz (${firstDiff.attenuationDbByBand[5]} dB)`,
    );
    for (let k = 1; k < 6; k++) {
        assert.ok(
            firstDiff.attenuationDbByBand[k] > firstDiff.attenuationDbByBand[k - 1],
            `Per-band attenuation strictly increases at ${OCTAVE_BANDS[k]} Hz`,
        );
        assert.ok(
            firstDiff.gains[k] < firstDiff.gains[k - 1],
            `Per-band diffracted gain strictly decreases with frequency at ${OCTAVE_BANDS[k]} Hz`,
        );
    }
    assert.ok(
        behindPier.events.some((ev) => ev.type === 'diffraction'),
        'Diffracted taps are inserted into early-reflection event list',
    );
});

test('FOA SN3D/ACN encoding, yaw/pitch SO(3) rotation, and spherical-head Woodworth ITD / Brown-Duda ILD decode cleanly', () => {
    // 1. SN3D/ACN channel conventions & exact rotation orthogonality
    const front = encodeFoaDirection([0, 0, -1]); // North = front
    assert.deepEqual(front, [1, 0, 0, 1]);
    const west = encodeFoaDirection([-1, 0, 0]); // West = left at yaw=0
    assert.deepEqual(west, [1, 1, 0, 0]);

    // Turning left by yaw = +PI/2 puts West directly in front (X = +1, Y = 0)
    const turnedWest = rotateFoa(west, Math.PI / 2, 0);
    assert.ok(Math.abs(turnedWest[0] - 1) < 1e-12);
    assert.ok(Math.abs(turnedWest[1]) < 1e-12);
    assert.ok(Math.abs(turnedWest[2]) < 1e-12);
    assert.ok(Math.abs(turnedWest[3] - 1) < 1e-12);

    // Pitching up by +PI/2 puts overhead (+Y world -> Z_a = +1) directly in front (X = +1)
    const overhead = encodeFoaDirection([0, 1, 0]);
    const pitchedUp = rotateFoa(overhead, 0.37, Math.PI / 2);
    assert.ok(Math.abs(pitchedUp[3] - 1) < 1e-12);
    assert.ok(Math.abs(pitchedUp[2]) < 1e-12);

    // Arbitrary yaw/pitch preserves FOA dipole L2 norm
    const diag = encodeFoaDirection([0.4, 0.3, -0.866]);
    const rot = rotateFoa(diag, 1.23, -0.41);
    const normBefore = Math.hypot(diag[1], diag[2], diag[3]);
    const normAfter = Math.hypot(rot[1], rot[2], rot[3]);
    assert.ok(Math.abs(normBefore - normAfter) < 1e-12);

    // 2. Woodworth ITD sign flips cleanly with azimuth
    const itdLeft = woodworthItdSec(Math.PI / 3);
    const itdCenter = woodworthItdSec(0);
    const itdRight = woodworthItdSec(-Math.PI / 3);
    assert.ok(itdLeft > 0.0004, `Left azimuth ITD (${itdLeft * 1e6} us) > 400 us`);
    assert.equal(itdCenter, 0);
    assert.ok(Math.abs(itdLeft + itdRight) < 1e-12, 'Exact anti-symmetry between left and right ITD');

    const earDelaysLeft = woodworthEarDelaysSec([0, 1, 0]);
    const earDelaysRight = woodworthEarDelaysSec([0, -1, 0]);
    assert.ok(earDelaysLeft.delayLeftSec < earDelaysLeft.delayRightSec);
    assert.ok(earDelaysRight.delayRightSec < earDelaysRight.delayLeftSec);

    // 3. Brown-Duda shadow filter: unity DC gain, stable pole, HF shadow on contralateral ear
    const ipsi = brownDudaShadowCoeffs(0, 48000);
    const contra = brownDudaShadowCoeffs(Math.PI, 48000);
    assert.ok(Math.abs(ipsi.a1) < 1 && Math.abs(contra.a1) < 1);
    const dcIpsi = (ipsi.b0 + ipsi.b1) / (1 + ipsi.a1);
    const dcContra = (contra.b0 + contra.b1) / (1 + contra.a1);
    assert.ok(Math.abs(dcIpsi - 1) < 1e-12 && Math.abs(dcContra - 1) < 1e-12);
    assert.ok(ipsi.alphaInf > 1.2 && contra.alphaInf < 0.25);

    const pinnaFront = pinnaShelfCoeffs(1, 0, 48000);
    const pinnaBack = pinnaShelfCoeffs(-1, 0, 48000);
    assert.ok(pinnaFront.hfGain > pinnaBack.hfGain);

    // 4. End-to-end FOA -> Binaural impulse decode: ITD centroid & ILD flip cleanly with azimuth
    const measureAz = (azRad) => {
        const foa = encodeFoaAngles(azRad, 0);
        const N = 256;
        const ch = foa.map((g) => {
            const a = new Float32Array(N);
            a[32] = g;
            return a;
        });
        const { left, right } = decodeFoaBufferToBinaural(ch, 48000);
        let eL = 0, eR = 0, tL = 0, tR = 0;
        for (let i = 0; i < N; i++) {
            const l2 = left[i] * left[i];
            const r2 = right[i] * right[i];
            eL += l2; eR += r2; tL += i * l2; tR += i * r2;
        }
        return {
            itdSec: (tR / eR - tL / eL) / 48000,
            ildDb: 10 * Math.log10(eL / eR),
        };
    };
    const mLeft = measureAz(Math.PI / 2);
    const mCenter = measureAz(0);
    const mRight = measureAz(-Math.PI / 2);
    assert.ok(mLeft.itdSec > 0.0001 && mLeft.ildDb > 3.0, 'Left source leads and is louder at left ear');
    assert.ok(Math.abs(mCenter.itdSec) < 1e-9 && Math.abs(mCenter.ildDb) < 1e-9, 'Front source is symmetric');
    assert.ok(mRight.itdSec < -0.0001 && mRight.ildDb < -3.0, 'Right source leads and is louder at right ear');
    assert.ok(Math.abs(mLeft.itdSec + mRight.itdSec) < 1e-9);
    assert.ok(Math.abs(mLeft.ildDb + mRight.ildDb) < 1e-9);
});

test('Stereo default preserved, opt-in Binaural IR & GFDN maintain passive contraction and worklet parity', async () => {
    const res = evaluateRoomAcoustics(returningCourt, {
        sourcePos: [2.0, 1.5, 12.0],
        listenerPos: [-3.0, 1.6, 12.0],
        yaw: 0,
    });
    const stereoIR = synthesizeRoomIR(res, 48000);
    assert.equal(stereoIR.spatialMode, 'stereo', 'Default IR spatialMode remains stereo');

    const binRight = synthesizeRoomIR(res, 48000, { binaural: true, yaw: 0, mode: 'unnormalized', wet: 0.25 });
    const binLeft = synthesizeRoomIR(res, 48000, { binaural: true, yaw: Math.PI, mode: 'unnormalized', wet: 0.25 });
    assert.equal(binRight.spatialMode, 'binaural');
    assert.equal(binRight.foaChannels.length, 4);
    assert.ok(binRight.balance > 0.2, `Source on right yields positive R-L balance (${binRight.balance})`);
    assert.ok(binLeft.balance < -0.2, `Yaw +PI flips source to left (${binLeft.balance})`);

    const ctrl = createSpatialAudioController({ sampleRate: 48000 });
    assert.equal(ctrl.spatialMode, 'stereo', 'Spatial audio controller defaults to stereo');
    ctrl.setSpatialMode('binaural');
    assert.equal(ctrl.spatialMode, 'binaural');

    // GFDN passive contraction proof & minified worklet parity with binaural enabled
    const net = roomNetwork(returningCourt);
    const poseStereo = listenerPose(returningCourt, net, { x: -3, y: 1.6, z: 12, yaw: 0 }, res);
    assert.equal(poseStereo.binaural, false, 'listenerPose defaults to stereo');
    const poseBin = listenerPose(returningCourt, net, { x: -3, y: 1.6, z: 12, yaw: 0.4, pitch: 0.1 }, res, { binaural: true });
    assert.equal(poseBin.binaural, true);
    assert.ok(poseBin.earlyTaps.length > 0, 'Binaural pose carries early specular/diffracted taps');

    const { outputFiles } = await build({
        entryPoints: [fileURLToPath(new URL('../maker/grouped-fdn.mjs', import.meta.url))],
        bundle: true,
        minify: true,
        target: 'es2022',
        write: false,
        format: 'iife',
        globalName: 'fdn',
    });
    let Processor;
    const code = runInNewContext(outputFiles[0].text + '\nfdn.workletSource()', {});
    runInNewContext(code, {
        sampleRate: 48000,
        AudioWorkletProcessor: class { port = {}; },
        registerProcessor(_name, fn) { Processor = fn; },
    });

    const live = new Processor({ processorOptions: { config: net, pose: poseBin } });
    const local = createGroupedFDN(48000, net, poseBin);
    const input = new Float32Array(128);
    input[0] = 0.8;
    const a = [new Float32Array(128), new Float32Array(128)];
    const b = [new Float32Array(128), new Float32Array(128)];
    for (let blk = 0; blk < 20; blk++) {
        live.process([[input]], [a]);
        local.process(input, b[0], b[1]);
        assert.deepEqual(a, b, `Binaural minified worklet matches local DSP on block ${blk}`);
        for (const ch of b) {
            for (let i = 0; i < ch.length; i++) {
                assert.ok(Number.isFinite(ch[i]) && Math.abs(ch[i]) <= 1, 'Strictly finite & bounded output');
            }
        }
        input.fill(0);
    }

    // Strict passive energy decay under zero input even while rotating yaw/pitch in binaural mode
    const e0 = local.energy();
    assert.ok(e0 > 0);
    let prev = e0;
    for (let i = 0; i < 25; i++) {
        local.update({ ...poseBin, yaw: i * 0.25, pitch: Math.sin(i) * 0.2 });
        for (let k = 0; k < 16; k++) local.process(null, b[0], b[1]);
        const next = local.energy();
        assert.ok(next <= prev * (1 + 1e-6), `Passive FDN energy monotonic decay (${next} <= ${prev})`);
        prev = next;
    }
    assert.ok(prev < e0 * 0.2, 'GFDN energy decays cleanly in binaural mode');
});

test('ART steady-state solver enforces form-factor reciprocity, row-sum <= 1, energy conservation, and uv1 surface fields', () => {
    for (const [name, model] of [
        ['returning-court', returningCourt],
        ['branching-hall', branchingHall],
        ['excavated-terrace', excavatedTerrace],
    ]) {
        const graph = buildArchitecturalPatchGraph(model);
        assert.ok(graph.patchCount > 0 && graph.patchCount <= ART_MAX_PATCHES, `${name}: patch count ${graph.patchCount} <= 256`);
        assert.ok(graph.maxRowSum <= 1 + 1e-6, `${name}: max form-factor row sum ${graph.maxRowSum} <= 1`);

        // Verify sparse CSR & reciprocity A_i * F_ij === A_j * F_ji
        const linkMap = new Map();
        for (const lk of graph.links) linkMap.set(`${lk.from}:${lk.to}`, lk.formFactor);
        let maxRecipErr = 0;
        for (const lk of graph.links) {
            const fji = linkMap.get(`${lk.to}:${lk.from}`) || 0;
            const err = Math.abs(graph.patches[lk.from].area * lk.formFactor - graph.patches[lk.to].area * fji);
            if (err > maxRecipErr) maxRecipErr = err;
        }
        assert.ok(maxRecipErr < 1e-11, `${name}: exact area reciprocity (err = ${maxRecipErr})`);

        const art = solveAcousticRadiance(model, { graph });
        assert.equal(art.energyConserved, true, `${name}: steady-state ART energy conserved`);
        assert.ok(art.absorbedPower <= art.injectedPower * (1 + 1e-5), `${name}: absorbed <= injected power`);
        assert.ok(art.maxSplDb > art.minSplDb + 6, `${name}: meaningful SPL contrast across architectural patches`);
        assert.ok(art.c80Db.every(Number.isFinite) && art.splDb.every(Number.isFinite));
    }

    // Verify uv1 atlas baking + surface-fields.mjs + WorldView ART integration
    const view = createWorldView(null, { quality: 'low', useTextures: false });
    try {
        view.setModel(returningCourt);
        const packed = packLightmapUVs(view._buildingMeshes, 256);
        const art = solveAcousticRadiance(returningCourt);
        const baked = bakeArtFieldData(art, packed.charts, 256);
        assert.equal(baked.data.length, 256 * 256 * 4);
        let nonZeroSpl = 0;
        for (let i = 0; i < baked.data.length; i += 4) {
            if (baked.data[i] > 0) nonZeroSpl++;
        }
        assert.ok(nonZeroSpl > 500, 'ART uv1 atlas populates non-zero steady-state SPL pixels');

        const metrics = view.getMetrics();
        assert.equal(metrics.artPatches, art.patchCount, 'WorldView populates ART patch field on setModel');
        view.setOverlay('radiance');
        view.setOverlay('clarity');
        view.setOverlay('none');

        const fields = createSurfaceFields();
        const summary = fields.setArtField(art, packed.charts, 256);
        assert.equal(summary.energyConserved, true);
        assert.equal(fields.artSummary().patchCount, art.patchCount);
        fields.overlay('radiance');
        fields.overlay('clarity');
        fields.overlay('none');
        fields.dispose();
    } finally {
        view.dispose();
    }
});

test('Constrained inverse acoustic tuning converges <= 0.12 s in < 60 ms, respects 4 bounds, preserves footprints/clearances, and logs provenance', () => {
    // Warm up JIT once (evaluateRoomAcoustics, validateBuildingModel, optimizer) before timing assertions
    const baseResp = evaluateRoomAcoustics(returningCourt);
    validateBuildingModel(returningCourt);
    optimizeAcousticParameters(returningCourt, 'recital-court', { baselineResponse: baseResp });

    const wallFootprints = (model) =>
        model.elements
            .filter((e) => e.kind === 'wall' || e.kind === 'pier' || e.kind === 'slab')
            .map((e) => ({
                id: e.id,
                x0: e.bounds?.low?.[0],
                x1: e.bounds?.high?.[0],
                z0: e.bounds?.low?.[2],
                z1: e.bounds?.high?.[2],
            }));
    const baselineWalls = wallFootprints(returningCourt);
    const baselineFloors = structuredClone(returningCourt.circulation.floors);
    const baselineWaypoints = structuredClone(returningCourt.circulation.waypoints);

    for (const preset of ACOUSTIC_TARGET_PRESETS) {
        const res = optimizeAcousticParameters(returningCourt, preset.id);
        assert.equal(res.ok, true, `${preset.id}: passes building certifier`);
        assert.equal(res.certification.ok, true, `${preset.id}: 0 certifier errors`);
        assert.equal(res.converged, true, `${preset.id}: converged within ±0.12 s (err=${res.errorT30Sec} s)`);
        assert.ok(res.errorT30Sec <= 0.12, `${preset.id}: error ${res.errorT30Sec} s <= 0.12 s`);
        assert.ok(res.elapsedMs < 60, `${preset.id}: runtime ${res.elapsedMs} ms < 60 ms`);

        // Independent full room-acoustics verification
        const verified = evaluateRoomAcoustics(res.model);
        assert.ok(
            Math.abs(verified.t30Sec - preset.targetT30Sec) <= 0.12,
            `${preset.id}: full evaluateRoomAcoustics T30 (${verified.t30Sec} s) within ±0.12 s of ${preset.targetT30Sec} s`,
        );
        if (preset.id === 'intimate-chamber') {
            assert.ok(verified.earlyToLateDb >= 4.0, `Intimate Chamber C80 (${verified.earlyToLateDb} dB) >= +4 dB`);
        }

        // Strict 4-parameter bounds
        for (const [key, b] of Object.entries(INVERSE_PARAM_BOUNDS)) {
            const v = res.parameters[key];
            assert.ok(v >= b.min - 1e-9 && v <= b.max + 1e-9, `${preset.id}: ${key}=${v} inside [${b.min}, ${b.max}]`);
        }

        // Wall footprints, thicknesses, and circulation clearances untouched
        assert.deepEqual(wallFootprints(res.model), baselineWalls, `${preset.id}: wall/pier/slab XZ footprints & thicknesses unchanged`);
        assert.deepEqual(res.model.circulation.floors, baselineFloors, `${preset.id}: walkable floors & clearances unchanged`);
        assert.deepEqual(res.model.circulation.waypoints, baselineWaypoints, `${preset.id}: circulation waypoints unchanged`);

        // Explicit before/after provenance entry
        const prov = res.model.provenance.find((p) => p.id === 'prov-inverse-acoustic-tuning');
        assert.ok(prov, `${preset.id}: provenance entry emitted`);
        assert.equal(prov.targetT30Sec, preset.targetT30Sec);
        assert.ok(Number.isFinite(prov.beforeT30Sec) && Number.isFinite(prov.afterT30Sec));
        assert.ok(Number.isFinite(prov.beforeC80Db) && Number.isFinite(prov.afterC80Db));
        assert.ok(prov.parameterDeltas && Number.isFinite(prov.parameterDeltas.timberSlatOpenFraction));
    }

    // Custom T30 target test + recipe schema validation
    const customRes = optimizeAcousticParameters(returningCourt, { targetT30Sec: 0.95 });
    assert.equal(customRes.ok, true);
    assert.ok(customRes.errorT30Sec <= 0.12);
    assert.ok(customRes.elapsedMs < 60, `Custom T30 converged in ${customRes.elapsedMs} ms < 60 ms`);

    const badRecipe = returningCourtExampleRecipe();
    badRecipe.parameters.acousticTuning = { timberSlatOpenFraction: 0.95 }; // out of bounds
    assert.equal(validateRecipe(badRecipe).ok, false, 'Out-of-bounds acousticTuning rejected by schema validator');

    // Legacy Design.json revisionId hash remains 100% unchanged when acousticTuning is absent
    const legacyRevA = createDesignRevision({
        analysis: bwvAnalysis,
        recipe: returningCourtExampleRecipe(),
        model: returningCourt,
    });
    const legacyRevB = createDesignRevision({
        analysis: bwvAnalysis,
        recipe: returningCourtExampleRecipe(),
        model: generateBuildingModel(bwvAnalysis, returningCourtExampleRecipe()),
    });
    assert.equal(legacyRevA.revisionId, legacyRevB.revisionId, 'Untuned legacy revisionId stays bit-identical');
    assert.equal(legacyRevA.recipe.parameters.acousticTuning, undefined, 'Default recipe does not inject acousticTuning');
});

test('Sound drawer renders Stereo default, opt-in Headphones (Binaural), and Acoustic Target presets/slider', () => {
    let state = createExperienceState({ model: returningCourt, analysis: bwvAnalysis, entryVisible: false });
    assert.equal(state.acoustics.spatialMode, 'stereo');

    const htmlDefault = renderAcousticsDrawerHTML(state);
    assert.match(htmlDefault, /data-cx="spatial-mode:stereo" aria-pressed="true"/);
    assert.match(htmlDefault, /data-cx="spatial-mode:binaural" aria-pressed="false"/);
    assert.ok(htmlDefault.includes('Headphones (Binaural)'));
    assert.ok(htmlDefault.includes('Acoustic Target'));
    assert.ok(htmlDefault.includes('Intimate Chamber'));
    assert.ok(htmlDefault.includes('Recital Court'));
    assert.ok(htmlDefault.includes('Resonant Lantern'));
    assert.match(htmlDefault, /data-cx-acoustic-t30="true"/);

    state = reduceExperienceState(state, { type: 'SET_ACOUSTICS', patch: { spatialMode: 'binaural', targetPreset: 'intimate-chamber' } }, { model: returningCourt });
    const htmlBin = renderAcousticsDrawerHTML(state);
    assert.match(htmlBin, /data-cx="spatial-mode:binaural" aria-pressed="true"/);
    assert.match(htmlBin, /data-cx="acoustic-target:intimate-chamber" aria-pressed="true"/);

    const viewHtml = renderViewLightingPanelHTML(state);
    assert.ok(viewHtml.includes('Acoustic Clarity (C80)'));
    assert.ok(viewHtml.includes('Acoustic Radiance Transfer (ART)'));
});
