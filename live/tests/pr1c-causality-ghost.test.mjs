import assert from 'node:assert/strict';
import test from 'node:test';

import { demonstrationForces } from '../audio.mjs';
import {
    createClapTransientBuffer,
    evaluateClapAtPose,
    resolveBayAuditionTarget,
    synthesizeScoreExcerptBuffer,
} from '../maker/acoustics.mjs';
import { analyzeEvents } from '../maker/analysis.mjs';
import { tessellateBuildingModel } from '../maker/craft.mjs';
import {
    createExperienceState,
    handleKeyCommand,
    reduceExperienceState,
    renderHudHTML,
    renderInspectorPanelHTML,
    renderMiniPlanSVG,
} from '../maker/experience.mjs';
import { abcDrive } from '../maker/abc.mjs';
import { generateBuildingModel, returningCourtExampleRecipe } from '../maker/proposals.mjs';
import { createDesignRevision, defaultRecipe } from '../maker/schema.mjs';
import { WorldView } from '../maker/world-view.mjs';

const bwvEvents = demonstrationForces();
const bwvDuration = Math.max(...bwvEvents.map((e) => e.end));
const bwvAnalysis = analyzeEvents(bwvEvents, bwvDuration, { kind: 'BWV 846' });
const bwvRecipe = returningCourtExampleRecipe();
const bwvModel = generateBuildingModel(bwvAnalysis, bwvRecipe);
const bwvTess = tessellateBuildingModel(bwvModel);

function assertLabelInNameClean(html, label) {
    const buttonRegex = /<button\b([^>]*)>([\s\S]*?)<\/button>/gi;
    let m;
    let count = 0;
    while ((m = buttonRegex.exec(html)) !== null) {
        count++;
        const attrs = m[1];
        const visibleText = m[2].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
        const aria = attrs.match(/\baria-label\s*=\s*"([^"]*)"/i);
        if (aria && visibleText) {
            assert.ok(
                aria[1].trim().toLowerCase().includes(visibleText),
                `${label} button failed label-in-name: "${aria[1]}" missing "${visibleText}"`,
            );
        }
    }
    return count;
}

test('Single-viewport ghost trace: Compare vs. Neutral & Compare Previous Revision keep triangle invariant, clayMode, and dispose GPU buffers without leaking', () => {
    const view = new WorldView(null, { useTextures: false });
    view.setModel(bwvModel, { tess: bwvTess });
    assert.equal(view.getMetrics().triangles, bwvTess.stats.totalTriangles);

    // Build Neutral reference (same typology, sourceInfluence = 0, all rules off)
    const neutralRecipe = defaultRecipe('returning-court', {
        parameters: { ...bwvRecipe.parameters },
        rules: {
            motifs: false,
            register: false,
            rhythm: false,
            tonal: false,
            energy: false,
            timbre: false,
            plateInfluence: 0,
            sourceInfluence: 0,
        },
    });
    const neutralModel = generateBuildingModel(bwvAnalysis, neutralRecipe);

    // Build Previous Revision (e.g. timbre off)
    const prevRecipe = structuredClone(bwvRecipe);
    prevRecipe.rules.timbre = false;
    const prevModel = generateBuildingModel(bwvAnalysis, prevRecipe);

    // 1. Toggle ON Compare vs. Neutral
    const st1 = view.setGhostModel(neutralModel, { mode: 'neutral' });
    assert.equal(st1.active, true);
    assert.equal(st1.mode, 'neutral');
    assert.ok(st1.meshCount > 0);
    assert.ok(view.ghostGroup.children.length === st1.meshCount);

    // Ghost meshes stay strictly outside _buildingMeshes -> getMetrics().triangles & clayMode intact!
    assert.equal(view.getMetrics().triangles, bwvTess.stats.totalTriangles);
    view.setClayMode(true);
    for (const m of view._buildingMeshes) {
        if (m.userData?.materialKey === 'glazing_clear') continue;
        assert.equal(m.material.name, 'plain_plaster');
    }
    for (const g of view.ghostGroup.children) {
        assert.equal(g.material.depthWrite, false);
        assert.ok(g.material.transparent);
    }

    // Spy on .dispose() of every geometry and material currently in ghostGroup
    let disposedCount = 0;
    const spyGhostChildren = () => {
        for (const child of view.ghostGroup.children) {
            if (child.geometry) {
                const origGeo = child.geometry.dispose.bind(child.geometry);
                child.geometry.dispose = () => {
                    disposedCount++;
                    origGeo();
                };
            }
            if (child.material) {
                const origMat = child.material.dispose.bind(child.material);
                child.material.dispose = () => {
                    disposedCount++;
                    origMat();
                };
            }
        }
    };
    spyGhostChildren();
    const expectedFirstClearDisposals = view.ghostGroup.children.length * 2;

    // 2. Replace with Compare Previous Revision -> must dispose all neutral ghost resources first
    const st2 = view.setGhostModel(prevModel, { mode: 'previous' });
    assert.equal(disposedCount, expectedFirstClearDisposals);
    assert.equal(st2.active, true);
    assert.equal(st2.mode, 'previous');
    assert.equal(st2.revisionId, prevModel.revisionId);

    // Spy on second set of ghost resources and toggle OFF
    disposedCount = 0;
    spyGhostChildren();
    const expectedSecondClearDisposals = view.ghostGroup.children.length * 2;

    const st3 = view.clearGhostTrace();
    assert.equal(disposedCount, expectedSecondClearDisposals);
    assert.equal(st3.active, false);
    assert.equal(st3.mode, 'none');
    assert.equal(view.ghostGroup.children.length, 0);

    // Verify mini-plan SVG renders dashed .cx-plan-ghost outline when ghostModel is provided
    const svgWithGhost = renderMiniPlanSVG(bwvModel, { x: 0, y: 1.6, z: 0, yaw: 0 }, { ghostModel: neutralModel });
    const svgWithoutGhost = renderMiniPlanSVG(bwvModel, { x: 0, y: 1.6, z: 0, yaw: 0 });
    assert.match(svgWithGhost, /class="cx-plan-ghost"/);
    assert.doesNotMatch(svgWithoutGhost, /class="cx-plan-ghost"/);

    // Verify Inspector Compare toggles UI state & accessibility
    let uiState = createExperienceState({
        model: bwvModel,
        analysis: bwvAnalysis,
        entryVisible: false,
        hasPreviousRevision: true,
        previousRevisionId: prevModel.revisionId,
    });
    uiState = reduceExperienceState(uiState, { type: 'SET_GHOST_COMPARE', mode: 'neutral' });
    assert.equal(uiState.ghostCompare.mode, 'neutral');
    const inspHtml = renderInspectorPanelHTML(null, null, bwvRecipe, uiState);
    assert.match(inspHtml, /Compare vs\. Neutral/);
    assert.match(inspHtml, /Compare Previous Revision/);
    assert.match(inspHtml, /data-cx="ghost-compare:neutral" aria-pressed="true"/);
    assertLabelInNameClean(inspHtml, 'inspector-ghost');

    view.dispose();
});

test('Clap Here (C) synthesizes transient, resolves local EDT/T30/C80, animates 1.8s floor ripple, and disposes cleanly', () => {
    const view = new WorldView(null, { useTextures: false });
    view.setModel(bwvModel, { tess: bwvTess });

    const buf = createClapTransientBuffer(48000);
    assert.ok(buf.samples instanceof Float32Array);
    assert.ok(buf.samples.length > 500);
    const maxSample = buf.samples.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
    assert.ok(maxSample > 0.2 && maxSample <= 0.95);

    const pose = { x: 0, y: 1.6, z: 6, yaw: 0 };
    const clap = evaluateClapAtPose(bwvModel, pose, { sampleRate: 48000 });
    assert.ok(Number.isFinite(clap.metrics.edtSec) && clap.metrics.edtSec > 0);
    assert.ok(Number.isFinite(clap.metrics.t30Sec) && clap.metrics.t30Sec > 0);
    assert.ok(Number.isFinite(clap.metrics.c80Db));
    assert.ok(clap.ir.left instanceof Float32Array && clap.ir.right instanceof Float32Array);

    // Trigger floor ripple -> verify 1.8 s expansion + automatic GPU disposal
    const r0 = view.triggerClapRipple(pose);
    assert.equal(r0.activeCount, 1);
    assert.equal(view.rippleGroup.children.length, 1);
    const rippleMesh = view.rippleGroup.children[0];
    let geoDisposed = false;
    let matDisposed = false;
    const origG = rippleMesh.geometry.dispose.bind(rippleMesh.geometry);
    const origM = rippleMesh.material.dispose.bind(rippleMesh.material);
    rippleMesh.geometry.dispose = () => {
        geoDisposed = true;
        origG();
    };
    rippleMesh.material.dispose = () => {
        matDisposed = true;
        origM();
    };

    view.tick(0.9);
    const mid = view.getClapRippleState();
    assert.equal(mid.activeCount, 1);
    assert.ok(mid.ripples[0].scale > 4);
    assert.ok(mid.ripples[0].opacity < 0.5);

    view.tick(1.0); // total 1.9 s >= 1.8 s
    const end = view.getClapRippleState();
    assert.equal(end.activeCount, 0);
    assert.equal(end.disposalCount, 1);
    assert.equal(view.rippleGroup.children.length, 0);
    assert.equal(geoDisposed, true);
    assert.equal(matDisposed, true);
    // Active building triangle count unchanged throughout
    assert.equal(view.getMetrics().triangles, bwvTess.stats.totalTriangles);

    // HUD renders Clap Here button & live EDT/T30/C80 readout, hidden in Quiet View
    let state = createExperienceState({ model: bwvModel, analysis: bwvAnalysis, entryVisible: false });
    state = reduceExperienceState(state, {
        type: 'SET_ACOUSTICS',
        patch: { metrics: clap.response.metrics, clapMetrics: clap.metrics },
    });
    const hudHtml = renderHudHTML(state);
    assert.match(hudHtml, /Clap Here/);
    assert.match(hudHtml, /Clap EDT/);
    assert.match(hudHtml, /T30/);
    assert.match(hudHtml, /C80/);
    assertLabelInNameClean(hudHtml, 'hud-clap');

    const keyC = handleKeyCommand(state, 'c');
    assert.equal(keyC.handled, true);
    assert.deepEqual(keyC.command, { type: 'clap-here' });
    assert.equal(handleKeyCommand(state, 'c', { inTextInput: true }).handled, false);

    view.dispose();
});

test('Audition This Bay (B) resolves bay-to-section mapping across proposals and synthesizes MIDI/ABC excerpts', () => {
    const drive = abcDrive([
        'X:1',
        'T:Bay Excerpt',
        'M:4/4',
        'L:1/4',
        'Q:1/4=120',
        'K:C',
        'CDEF | GABc | cBAG | FEDC |]',
    ].join('\n'));
    const analysis = analyzeEvents(drive.events, drive.seconds, { kind: drive.kind, info: drive.info });

    for (const pid of ['returning-court', 'branching-hall', 'excavated-terrace']) {
        const model = generateBuildingModel(analysis, defaultRecipe(pid));
        const rooms = model.rooms || [];
        assert.ok(rooms.length >= 2);
        const firstTarget = resolveBayAuditionTarget(model, analysis, {}, rooms[0].id);
        const lastTarget = resolveBayAuditionTarget(model, analysis, {}, rooms[rooms.length - 1].id);
        assert.ok(firstTarget.endSec > firstTarget.startSec);
        assert.ok(lastTarget.endSec > lastTarget.startSec);
        assert.ok(lastTarget.startSec >= firstTarget.startSec);
        assert.ok(firstTarget.ir && firstTarget.response);

        const pcm = synthesizeScoreExcerptBuffer(drive.events, firstTarget.startSec, firstTarget.endSec, 24000);
        assert.ok(pcm.samples instanceof Float32Array);
        assert.ok(pcm.samples.length >= 12000);
    }

    const state = createExperienceState({ model: bwvModel, analysis: bwvAnalysis, entryVisible: false });
    const keyB = handleKeyCommand(state, 'B');
    assert.equal(keyB.handled, true);
    assert.deepEqual(keyB.command, { type: 'audition-bay' });
    assert.equal(handleKeyCommand(state, 'b', { inTextInput: true }).handled, false);
});

test('Backward compatibility: Design revision hashing remains deterministic and unchanged for existing recipes', () => {
    const revA = createDesignRevision({
        analysis: bwvAnalysis,
        recipe: bwvRecipe,
        model: bwvModel,
    });
    const revB = createDesignRevision({
        analysis: bwvAnalysis,
        recipe: bwvRecipe,
        model: bwvModel,
    });
    assert.equal(revA.revisionId, revB.revisionId);
    assert.ok(revA.revisionId.length >= 16);
});
