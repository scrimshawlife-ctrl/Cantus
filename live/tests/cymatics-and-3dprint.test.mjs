// @ts-check
import test from 'node:test';
import assert from 'node:assert/strict';
import { unzipSync, strFromU8 } from 'three/addons/libs/fflate.module.js';

import { demonstrationForces } from '../audio.mjs';
import { analyzeEvents } from '../maker/analysis.mjs';
import { defaults as plateDefaults } from '../maker/plate.mjs';
import { defaultRecipe, PROPOSAL_IDS } from '../maker/schema.mjs';
import { generateBuildingModel, returningCourtExampleRecipe } from '../maker/proposals.mjs';
import { tessellateBuildingModel } from '../maker/craft.mjs';

import {
    DEFAULT_CYMATIC_STATE,
    CYMATIC_SITE_PRESETS,
    BESSEL_ZEROS,
    besselJ,
    evalCymaticField,
    resolveCymaticModeFromHz,
    computeBuildingCymaticBounds,
    analyzeNodalAlignment,
    sampleNodalContours,
} from '../maker/cymatics-engine.mjs';
import { createCymaticSandSystem, CYMATIC_SAND_COUNTS } from '../maker/cymatic-sand.mjs';
import { createSurfaceFields } from '../maker/surface-fields.mjs';
import { computeShorelineCausticsFactor } from '../maker/water-surface.mjs';
import {
    buildStudyModel,
    parseBinarySTL,
    computeSignedVolume,
    PRINTER_PRESETS,
    PRINT_SCALE_OPTIONS,
    resolvePrintScale,
    computePrintPreflight,
    buildCymaticPlateModel,
    writeWavefrontOBJ,
} from '../maker/exchange.mjs';
import {
    createExperienceState,
    reduceExperienceState,
    renderHudHTML,
    renderCymaticsDrawerHTML,
    renderPrint3dDrawerHTML,
} from '../maker/experience.mjs';
import { WorldView } from '../maker/world-view.mjs';

function makeAnalysis() {
    const events = demonstrationForces();
    const duration = Math.max(...events.map((e) => e.end));
    return analyzeEvents(events, duration, { kind: 'BWV 846', info: 'Test' });
}

const sharedAnalysis = makeAnalysis();
const returningCourtModel = generateBuildingModel(
    sharedAnalysis,
    returningCourtExampleRecipe(),
    plateDefaults,
);
const returningCourtTess = tessellateBuildingModel(returningCourtModel);

const pantheonModel = generateBuildingModel(
    sharedAnalysis,
    defaultRecipe('rome'),
    plateDefaults,
);

const gothicModel = generateBuildingModel(
    sharedAnalysis,
    defaultRecipe('paris'),
    plateDefaults,
);

test('Cymatics Engine: Bessel J_m(alpha_{m,k}) boundary zeros & field gradients', () => {
    assert.equal(BESSEL_ZEROS.length, 9);
    let maxErr = 0;
    for (let m = 0; m < BESSEL_ZEROS.length; m++) {
        assert.equal(BESSEL_ZEROS[m].length, 5);
        for (const alpha of BESSEL_ZEROS[m]) {
            const err = Math.abs(besselJ(m, alpha));
            if (err > maxErr) maxErr = err;
            assert.ok(err < 1e-4, `Expected |J_${m}(${alpha})| < 1e-4, got ${err}`);
        }
    }
    assert.ok(maxErr < 1e-4);

    // Rectangular Chladni anti-degeneracy (m === n, parity -1 must not collapse to 0)
    const rectDeg = evalCymaticField(0.27, -0.41, { geometry: 'rectangular', m: 3, n: 3, parity: -1 });
    assert.ok(Number.isFinite(rectDeg.value) && Math.abs(rectDeg.value) > 1e-3);

    // Analytical vs finite-difference gradient check for rectangular mode
    const eps = 1e-5;
    const p = { geometry: 'rectangular', m: 4, n: 2, parity: -1 };
    const f0 = evalCymaticField(0.31, -0.22, p);
    const fdu = (evalCymaticField(0.31 + eps, -0.22, p).value - evalCymaticField(0.31 - eps, -0.22, p).value) / (2 * eps);
    const fdv = (evalCymaticField(0.31, -0.22 + eps, p).value - evalCymaticField(0.31, -0.22 - eps, p).value) / (2 * eps);
    assert.ok(Math.abs(f0.dWdu - fdu) < 1e-5);
    assert.ok(Math.abs(f0.dWdv - fdv) < 1e-5);

    // Polar origin finite check
    const polarOrigin = evalCymaticField(0, 0, { geometry: 'polar', m: 0, n: 3, parity: 1 });
    assert.ok(Number.isFinite(polarOrigin.value) && Number.isFinite(polarOrigin.dWdu) && Number.isFinite(polarOrigin.dWdv));
});

test('Cymatics Engine: ancient site presets, Hz resolver, contours, and nodal alignment', () => {
    assert.equal(CYMATIC_SITE_PRESETS.length, 7);
    for (const preset of CYMATIC_SITE_PRESETS) {
        assert.ok(PROPOSAL_IDS.includes(preset.proposalId), `Preset ${preset.id} proposalId ${preset.proposalId} must exist`);
        assert.ok(preset.hz >= 60 && preset.hz <= 880);
    }

    // Frequency sweep monotonic progression
    const lowR = resolveCymaticModeFromHz(65, { geometry: 'rectangular', parity: -1 });
    const midR = resolveCymaticModeFromHz(220, { geometry: 'rectangular', parity: -1 });
    const highR = resolveCymaticModeFromHz(840, { geometry: 'rectangular', parity: -1 });
    assert.ok(lowR.m + lowR.n < highR.m + highR.n);
    assert.notEqual(midR.m, midR.n);

    const lowP = resolveCymaticModeFromHz(70, { geometry: 'polar' });
    const highP = resolveCymaticModeFromHz(820, { geometry: 'polar' });
    assert.ok(lowP.m + lowP.n < highP.m + highP.n);

    // Marching-squares nodal contours
    const rectContours = sampleNodalContours({ geometry: 'rectangular', m: 3, n: 2, parity: -1 }, 32);
    const polarContours = sampleNodalContours({ geometry: 'polar', m: 6, n: 2, parity: 1 }, 32);
    assert.ok(rectContours.length > 40, 'Rectangular contours should have segments');
    assert.ok(polarContours.length > 40, 'Polar contours should have segments');
    for (const [u0, v0, u1, v1] of polarContours) {
        const um = (u0 + u1) * 0.5;
        const vm = (v0 + v1) * 0.5;
        assert.ok(um * um + vm * vm <= 1.05, 'Polar contour midpoint should stay within unit disc');
    }

    // Real architectural alignment across Returning Court, Pantheon, and Gothic cathedral
    for (const [model, params] of [
        [returningCourtModel, { geometry: 'rectangular', m: 3, n: 2, parity: -1 }],
        [pantheonModel, { geometry: 'polar', m: 0, n: 3, parity: 1 }],
        [gothicModel, { geometry: 'polar', m: 6, n: 2, parity: 1 }],
    ]) {
        const align = analyzeNodalAlignment(model, params);
        assert.ok(align.totalEvaluated > 0);
        assert.ok(align.alignmentPct >= 0 && align.alignmentPct <= 100);
        assert.ok(Number.isFinite(align.meanNodalResidual));
    }
});

test('Cymatic GPU Sand, Surface Fields, Faraday Water & Headless WorldView integration', () => {
    const sand = createCymaticSandSystem({ quality: 'low', reducedMotion: false });
    const bounds = computeBuildingCymaticBounds(returningCourtModel);
    assert.ok(bounds.spanX > 4 && bounds.spanZ > 4);

    sand.setModel(returningCourtModel, []);
    sand.setState({ ...DEFAULT_CYMATIC_STATE, enabled: true, sandEnabled: true, alignmentEnabled: true });
    for (let i = 0; i < 12; i++) sand.update(0.033, 0.7);
    const stats = sand.getStats();
    assert.equal(stats.grainCount, CYMATIC_SAND_COUNTS.low);
    assert.equal(stats.visible, true);

    const fields = createSurfaceFields();
    fields.setCymaticState({ ...DEFAULT_CYMATIC_STATE, enabled: true, geometry: 'polar', m: 6, n: 2 }, bounds);
    fields.dispose();

    // Faraday water caustics mirror increases/modulates cleanly when enabled vs disabled
    const basins = [{ minX: -4, maxX: 4, minZ: -4, maxZ: 4, floorY: 0 }];
    const baseC = computeShorelineCausticsFactor([1.2, 0.05, -0.8], [0, 1, 0], basins, [0.83, 0.53, 0.176], { timeSec: 1.5 });
    const cymC = computeShorelineCausticsFactor([1.2, 0.05, -0.8], [0, 1, 0], basins, [0.83, 0.53, 0.176], {
        timeSec: 1.5,
        cymatic: { enabled: true, m: 4, n: 2, polarMix: 0, drive: 1 },
    });
    assert.ok(cymC[0] >= 0 && cymC[1] >= 0 && cymC[2] >= 0);
    assert.notDeepEqual(baseC, cymC);

    // Headless WorldView keeps canonical triangle counts untouched by cymaticsGroup
    const wv = new WorldView(null, { quality: 'low' });
    wv.setModel(returningCourtModel, { tess: returningCourtTess });
    const trisBefore = wv.getMetrics().triangles;
    const res = wv.setCymaticState({ enabled: true, geometry: 'polar', m: 0, n: 3, sandEnabled: true, alignmentEnabled: true });
    wv.tick(0.016);
    const metricsAfter = wv.getMetrics();
    assert.equal(metricsAfter.triangles, trisBefore, 'Cymatic sand must stay out of canonical building triangles');
    assert.equal(metricsAfter.cymaticsEnabled, true);
    assert.equal(metricsAfter.cymaticSandGrains, CYMATIC_SAND_COUNTS.low);
    assert.ok(res.alignment && res.alignment.totalEvaluated > 0);
    wv.dispose();
    sand.dispose();
});

test('3D Print Studio: carved watertight openings reduce solid volume and stay manifold', () => {
    const carved = buildStudyModel(returningCourtModel, returningCourtTess, {
        scale: 100,
        carveOpenings: true,
        registrationPins: true,
    });
    const uncarved = buildStudyModel(returningCourtModel, returningCourtTess, {
        scale: 100,
        carveOpenings: false,
        registrationPins: false,
    });

    assert.ok(carved.carvedOpenings > 0, `Expected carved openings > 0, got ${carved.carvedOpenings}`);
    assert.equal(uncarved.carvedOpenings, 0);
    assert.ok(
        carved.stats.signedVolumeBodyMm3 < uncarved.stats.signedVolumeBodyMm3,
        `Carved body volume (${carved.stats.signedVolumeBodyMm3}) should be strictly less than uncarved (${uncarved.stats.signedVolumeBodyMm3})`,
    );

    // Verify Body STL, Roof STL (with pins/collars), Single-Piece STL, 3MF, and OBJ
    for (const [label, bytes] of [
        ['bodyStl', carved.bodyStl],
        ['roofLidStl', carved.roofLidStl],
        ['singlePieceStl', carved.singlePieceStl],
    ]) {
        const parsed = parseBinarySTL(bytes);
        assert.ok(parsed.triangleCount > 24, `${label} should have triangles`);
        assert.equal(parsed.nanCount, 0, `${label} must have 0 NaNs`);
        assert.equal(parsed.degenerateCount, 0, `${label} must have 0 degenerate triangles`);
        assert.ok(parsed.signedVolumeMm3 > 0, `${label} must have positive manifold volume`);
    }

    // Verify 3MF OPC ZIP archive
    const unzipped = unzipSync(carved.threeMfBytes);
    assert.ok(unzipped['[Content_Types].xml']);
    assert.ok(unzipped['_rels/.rels']);
    assert.ok(unzipped['3D/3dmodel.model']);
    const modelXml = strFromU8(unzipped['3D/3dmodel.model']);
    assert.ok(modelXml.includes('unit="millimeter"'));

    // Verify Wavefront OBJ
    assert.ok(carved.objText.includes('# Cantus 3D Print OBJ (millimeters)'));
    assert.ok(carved.objText.includes('o body-and-baseplate'));
    assert.ok(/\nf \d+ \d+ \d+/.test(carved.objText));
});

test('3D Print Studio: printer build-plate auto-fit, embossed cymatic relief, and standalone plaque', () => {
    assert.equal(PRINTER_PRESETS.length, 4);
    assert.ok(PRINT_SCALE_OPTIONS.includes('auto'));

    // Auto-fit fits inside every printer preset bed
    for (const printer of PRINTER_PRESETS) {
        const scale = resolvePrintScale(returningCourtModel, { scale: 'auto', printerId: printer.id });
        assert.ok(Number.isFinite(scale) && scale > 0);
        const preflight = computePrintPreflight(returningCourtModel, returningCourtTess, {
            scale: 'auto',
            printerId: printer.id,
            mode: 'sectional',
        });
        assert.equal(preflight.fitsBed, true, `Auto-fit must fit ${printer.id} bed`);
        assert.ok(preflight.widthMm > 10 && preflight.depthMm > 10 && preflight.heightMm > 5);
        assert.ok(preflight.estimatedGrams > 0);
        assert.ok(preflight.signedVolumeCm3 > 0);
    }

    // Embossed cymatic floor relief produces strictly larger positive volume & watertight STL
    const plain = buildStudyModel(returningCourtModel, returningCourtTess, {
        scale: 'auto',
        printerId: 'bambu-p1s',
        embossCymaticRelief: false,
    });
    const embossed = buildStudyModel(returningCourtModel, returningCourtTess, {
        scale: 'auto',
        printerId: 'bambu-p1s',
        embossCymaticRelief: true,
        cymaticState: { geometry: 'rectangular', m: 3, n: 2, parity: -1, hz: 147 },
    });
    const parsedEmbossed = parseBinarySTL(embossed.bodyStl);
    assert.equal(parsedEmbossed.nanCount, 0);
    assert.equal(parsedEmbossed.degenerateCount, 0);
    assert.ok(parsedEmbossed.signedVolumeMm3 > parseBinarySTL(plain.bodyStl).signedVolumeMm3);

    // Standalone Cymatic Plaques (both circular polar dome & rectangular Chladni)
    const polarPlaque = buildCymaticPlateModel(
        { geometry: 'polar', m: 6, n: 2, parity: 1, hz: 220 },
        { title: 'Gothic Rose' },
    );
    const rectPlaque = buildCymaticPlateModel(
        { geometry: 'rectangular', m: 4, n: 2, parity: -1, hz: 98 },
        { title: 'Karnak Hall' },
    );
    for (const [name, plaque] of [['polarPlaque', polarPlaque], ['rectPlaque', rectPlaque]]) {
        const stlInfo = parseBinarySTL(plaque.stl);
        assert.equal(stlInfo.nanCount, 0, `${name} STL must have 0 NaNs`);
        assert.equal(stlInfo.degenerateCount, 0, `${name} STL must have 0 degenerate triangles`);
        assert.ok(stlInfo.signedVolumeMm3 > 1000, `${name} STL must have substantial positive volume`);
        assert.ok(unzipSync(plaque.threeMfBytes)['3D/3dmodel.model']);
        assert.ok(plaque.objText.includes('o '));
    }

    // Direct writeWavefrontOBJ check
    const obj = writeWavefrontOBJ([{ name: 'test_part', tris: new Float32Array([0, 0, 0, 10, 0, 0, 0, 10, 0]) }], { title: 'Test' });
    assert.ok(obj.includes('o test_part') && obj.includes('f 1 2 3'));
});

test('Experience Shell: Cymatics Lab and 3D Print Studio state transitions & drawer HTML', () => {
    let state = createExperienceState({ model: returningCourtModel });
    const hud = renderHudHTML(state, []);
    assert.ok(hud.includes('data-cx="drawer:cymatics"'));
    assert.ok(hud.includes('data-cx="drawer:print3d"'));

    // Toggle cymatics and clamp out-of-range frequency
    state = reduceExperienceState(state, { type: 'SET_DRAWER', drawer: 'cymatics' });
    state = reduceExperienceState(state, {
        type: 'SET_CYMATICS',
        patch: { enabled: true, geometry: 'polar', m: 6, n: 2, hz: 2000, alignment: { alignmentPct: 68.5, alignedCount: 24, totalEvaluated: 35 } },
    });
    assert.equal(state.cymatics.hz, 880);
    assert.equal(state.cymatics.geometry, 'polar');

    const cymHtml = renderCymaticsDrawerHTML(state, returningCourtExampleRecipe());
    assert.ok(cymHtml.includes('Cymatics Lab'));
    assert.ok(cymHtml.includes('Pantheon Oculus Radial'));
    assert.ok(cymHtml.includes('69% structural node alignment'));

    // Switch to 3D Print Studio & verify resin SLA auto-min-wall update
    state = reduceExperienceState(state, { type: 'SET_DRAWER', drawer: 'print3d' });
    state = reduceExperienceState(state, {
        type: 'SET_PRINT3D',
        patch: { printerId: 'resin-sla', mode: 'single-piece', embossCymaticRelief: true },
    });
    assert.equal(state.print3d.minWallMm, 0.8);
    assert.equal(state.print3d.mode, 'single-piece');

    const preflight = computePrintPreflight(returningCourtModel, returningCourtTess, state.print3d);
    state = reduceExperienceState(state, { type: 'SET_PRINT3D', patch: { preflight } });
    const printHtml = renderPrint3dDrawerHTML(state);
    assert.ok(printHtml.includes('3D Print Studio'));
    assert.ok(printHtml.includes('Download .3MF'));
    assert.ok(printHtml.includes('Cymatic Plaque .STL'));
    assert.ok(printHtml.includes('Fits build plate'));
});
