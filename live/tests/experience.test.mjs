import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { demonstrationForces } from '../audio.mjs';
import { analyzeEvents } from '../maker/analysis.mjs';
import { generateBuildingModel, returningCourtExampleRecipe } from '../maker/proposals.mjs';
import {
    ACOUSTIC_DISCLAIMER,
    ACOUSTIC_SOURCES,
    DIAGNOSTIC_MODES,
    EXPERIENCE_MODES,
    EYE_HEIGHT_PRESETS,
    LIGHTING_MODES,
    PROPOSAL_CATALOG,
    QUALITY_PRESETS,
    compareWithoutRule,
    computeRuleDelta,
    createExperienceState,
    dispatchSectionEdit,
    explainEntity,
    formatErrorBanner,
    formatProvenanceBanner,
    handleKeyCommand,
    planSvgPointToWorld,
    reduceExperienceState,
    renderAcousticsDrawerHTML,
    renderDevelopedSectionSVG,
    renderHudHTML,
    renderInspectorPanelHTML,
    renderMiniPlanSVG,
    renderNewcomerEntryHTML,
    renderSectionEditorHTML,
    renderTimeRulerSVG,
    renderViewLightingPanelHTML,
    shortRevisionId,
    toggleCuratorPin,
} from '../maker/experience.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const cssPath = path.resolve(__dirname, '../maker/experience.css');

// Shared real BWV 846 analysis & Returning Court BuildingModel fixture
const bwvEvents = demonstrationForces();
const bwvDuration = Math.max(...bwvEvents.map((e) => e.end));
const bwvAnalysis = analyzeEvents(bwvEvents, bwvDuration, { kind: 'BWV 846' });
const bwvRecipe = returningCourtExampleRecipe();
const bwvModel = generateBuildingModel(bwvAnalysis, bwvRecipe);

// Helper: assert axe-core `label-in-name` on every rendered <button>
function assertLabelInNameClean(html, contextLabel) {
    const buttonRegex = /<button\b([^>]*)>([\s\S]*?)<\/button>/gi;
    let match;
    let count = 0;
    while ((match = buttonRegex.exec(html)) !== null) {
        count++;
        const attrs = match[1];
        const visibleText = match[2]
            .replace(/<[^>]+>/g, ' ')
            .replace(/&amp;/g, '&')
            .replace(/\s+/g, ' ')
            .trim()
            .toLowerCase();
        const ariaMatch = attrs.match(/aria-label="([^"]*)"/i);
        if (ariaMatch && visibleText) {
            const accessibleName = ariaMatch[1].replace(/\s+/g, ' ').trim().toLowerCase();
            assert.ok(
                accessibleName.includes(visibleText),
                `${contextLabel}: button aria-label "${accessibleName}" must contain visible text "${visibleText}" (axe-core label-in-name)`,
            );
        }
        assert.ok(
            visibleText.length > 0 || (ariaMatch && ariaMatch[1].trim().length > 0),
            `${contextLabel}: button must have non-empty accessible name`,
        );
    }
    return count;
}

test('newcomer entry cards keep Create from sound (file/review/resume) above Try the example and Explore buildings', () => {
    const state = createExperienceState({
        model: bwvModel,
        analysis: bwvAnalysis,
        canResume: true,
        hasReviewableScore: true,
    });
    const html = renderNewcomerEntryHTML(state);
    const idxCreate = html.indexOf('Create from sound');
    const idxFile = html.indexOf('type="file"');
    const idxReview = html.indexOf('Review detected notes');
    const idxResume = html.indexOf('Resume current building');
    const idxExample = html.indexOf('Try the example');
    const idxExplore = html.indexOf('Explore buildings');

    assert.ok(idxCreate > 0 && idxFile > idxCreate);
    assert.ok(idxReview > idxFile && idxResume > idxFile);
    assert.ok(idxExample > idxResume, 'File selection, review, and resume must stay above Try the example');
    assert.ok(idxExplore > idxExample);
    assert.ok(assertLabelInNameClean(html, 'newcomer-entry') >= 4);
});

test('minimal HUD includes source title, room name, revision short-ID, all proposals + 12 precedents, visit modes, Quiet View, and nav actions', () => {
    assert.equal(PROPOSAL_CATALOG.length, 17); // 4 new + 1 legacy Cymatic Hall + 12 historical precedents
    assert.ok(PROPOSAL_CATALOG.some((p) => p.id === 'returning-court' && p.title === 'Returning Court'));
    assert.ok(PROPOSAL_CATALOG.some((p) => p.id === 'branching-hall' && p.title === 'Branching Hall'));
    assert.ok(PROPOSAL_CATALOG.some((p) => p.id === 'excavated-terrace' && p.title === 'Excavated Terrace'));
    assert.ok(PROPOSAL_CATALOG.some((p) => p.id === 'adaptive-grammar' && p.title === 'Adaptive Grammar'));
    assert.ok(PROPOSAL_CATALOG.some((p) => p.id === 'cymatic-hall' && p.title === 'Cymatic Hall'));

    const state = createExperienceState({
        model: bwvModel,
        analysis: bwvAnalysis,
        sourceTitle: 'Bach · BWV 846',
        entryVisible: false,
    });
    const html = renderHudHTML(state);

    assert.match(html, /Bach · BWV 846/);
    assert.ok(html.includes(state.currentRoomName));
    assert.ok(html.includes(`rev ${shortRevisionId(bwvModel.revisionId)}`));
    for (const m of EXPERIENCE_MODES) {
        assert.ok(html.includes(m.label), `HUD missing visit mode ${m.label}`);
    }
    assert.ok(html.includes('Quiet View (H)'));
    assert.ok(html.includes('Return to entrance'));
    assert.ok(html.includes('Undo move'));
    assert.ok(html.includes('Pin camera'));
    assert.match(html, /class="cx-hud-top" role="region" aria-label="Architecture controls"/);
    assert.doesNotMatch(html, /<header\b/, 'Must not nest <header> inside #world-experience (axe-core landmark-banner-is-top-level)');
    assert.match(html, /<nav\b/);
    assert.ok(assertLabelInNameClean(html, 'hud') >= 10);
});

test('Quiet View (H hides all UI, Esc restores) and 1-6 beat shortcuts respect text inputs', () => {
    let state = createExperienceState({ model: bwvModel, analysis: bwvAnalysis, entryVisible: false });
    assert.equal(state.quietView, false);

    // Press H -> Quiet View enabled
    const r1 = handleKeyCommand(state, 'H');
    assert.equal(r1.handled, true);
    assert.equal(r1.state.quietView, true);
    assert.deepEqual(r1.command, { type: 'quiet-view', enabled: true });

    const quietHtml = renderHudHTML(r1.state);
    assert.match(quietHtml, /data-quiet-view="true"/);
    assert.match(quietHtml, /class="cx-hud-top"[^>]*hidden/);
    assert.match(quietHtml, /class="cx-hud-bottom"[^>]*hidden/);
    assert.doesNotMatch(quietHtml, /class="cx-quiet-restore"[^>]*hidden/);

    // Press Escape -> Restores UI
    const r2 = handleKeyCommand(r1.state, 'Escape');
    assert.equal(r2.handled, true);
    assert.equal(r2.state.quietView, false);
    assert.deepEqual(r2.command, { type: 'quiet-view', enabled: false });

    // Keys 1-6 jump to beats 0..5
    const rBeat = handleKeyCommand(r2.state, '4');
    assert.equal(rBeat.handled, true);
    assert.deepEqual(rBeat.command, { type: 'jump-beat', beatIndex: 3 });

    // Typing inside an input must NOT trigger Quiet View or beat jump
    const rTyping = handleKeyCommand(r2.state, 'h', { inTextInput: true });
    assert.equal(rTyping.handled, false);
    assert.equal(rTyping.state.quietView, false);
});

test('navigation actions: Move, Undo move, Return to entrance, and Pin camera', () => {
    let state = createExperienceState({ model: bwvModel, analysis: bwvAnalysis, entryVisible: false });
    const startPose = { ...state.pose };

    state = reduceExperienceState(
        state,
        { type: 'MOVE_POSE', pose: { x: 15.0, y: 1.6, z: 0.0, yaw: 0 } },
        { model: bwvModel },
    );
    assert.equal(state.pose.x, 15.0);
    assert.equal(state.poseHistory.length, 1);

    state = reduceExperienceState(state, { type: 'PIN_CAMERA' }, { model: bwvModel });
    assert.equal(state.pinnedCamera.x, 15.0);

    state = reduceExperienceState(state, { type: 'RETURN_TO_ENTRANCE' }, { model: bwvModel });
    assert.equal(state.pose.x, startPose.x);
    assert.equal(state.pose.z, startPose.z);

    state = reduceExperienceState(state, { type: 'UNDO_MOVE' }, { model: bwvModel });
    assert.equal(state.pose.x, 15.0);
});

test('linked SVG time ruler renders onset bars, paired-motif ticks, recurrence break, energy peak, and playback cursor', () => {
    const svg = renderTimeRulerSVG(bwvAnalysis, {
        currentTimeSec: 42.5,
        selectedSectionId: bwvAnalysis.sections[0]?.id,
    });
    assert.match(svg, /<svg\b[^>]*class="cx-time-ruler"/);
    assert.match(svg, /role="img"/);
    assert.match(svg, /data-group-index="0"/);
    assert.match(svg, /data-paired-motif=/);
    assert.match(svg, /data-cue="recurrence-break"/);
    assert.match(svg, /data-cue="energy-peak"/);
    assert.match(svg, /data-cursor-time="42\.50"/);
    assert.match(svg, /data-section-id="sec-1"/);

    const editorHtml = renderSectionEditorHTML(bwvAnalysis, bwvAnalysis.sections[0]?.id, {
        currentTimeSec: 42.5,
    });
    assert.ok(editorHtml.includes('Split'));
    assert.ok(editorHtml.includes('Join next'));
    assert.ok(editorHtml.includes('Rename'));
    assert.ok(editorHtml.includes('Lock'));
    assert.ok(editorHtml.includes('Reject'));
    assert.ok(assertLabelInNameClean(editorHtml, 'section-editor') >= 6);
});

test('dispatchSectionEdit supports lock, rename, split, join, and reject without erasing unrelated locks', () => {
    assert.ok(bwvAnalysis.sections.length >= 3, 'BWV 846 should yield >= 3 sections');
    const sec1 = bwvAnalysis.sections[0];
    const sec2 = bwvAnalysis.sections[1];

    // 1. Lock section 1
    let res = dispatchSectionEdit(bwvAnalysis, bwvRecipe, {
        op: 'lock',
        sectionId: sec1.id,
        payload: { locked: true },
    });
    assert.equal(res.analysis.sections[0].locked, true);

    // 2. Rename section 2 -> unrelated lock on section 1 MUST remain intact
    res = dispatchSectionEdit(res.analysis, res.recipe, {
        op: 'rename',
        sectionId: sec2.id,
        payload: { label: 'Gallery Sequence' },
    });
    assert.equal(res.analysis.sections[0].locked, true, 'Unrelated lock must survive rename');
    assert.equal(res.analysis.sections[1].label, 'Gallery Sequence');

    // 3. Split section 2 at its midpoint -> unrelated lock on section 1 MUST remain intact
    const mid = 0.5 * (res.analysis.sections[1].start + res.analysis.sections[1].end);
    res = dispatchSectionEdit(res.analysis, res.recipe, {
        op: 'split',
        sectionId: sec2.id,
        payload: { at: mid },
    });
    assert.equal(res.analysis.sections[0].locked, true, 'Unrelated lock must survive split');
    assert.ok(res.analysis.sections.some((s) => s.id === `${sec2.id}a`));
    assert.ok(res.analysis.sections.some((s) => s.id === `${sec2.id}b`));

    // 4. Reject split right half
    res = dispatchSectionEdit(res.analysis, res.recipe, {
        op: 'reject',
        sectionId: `${sec2.id}b`,
        payload: { rejected: true },
    });
    assert.equal(res.analysis.sections.find((s) => s.id === `${sec2.id}b`).rejected, true);
    assert.equal(res.analysis.sections[0].locked, true);
});

test('live SVG mini-plan shows visitor position, facing cone, rooms, sealed reveal, click-to-walk, and linked section strip', () => {
    const pose = { x: -9.0, y: 1.6, z: 12.0, yaw: -Math.PI / 2, pitch: 0 };
    const planSvg = renderMiniPlanSVG(bwvModel, pose, {
        walkTarget: { x: 0, z: 12.0 },
    });
    assert.match(planSvg, /class="cx-mini-plan"/);
    assert.match(planSvg, /class="cx-plan-visitor"/);
    assert.match(planSvg, /data-visitor-x="-9\.00"/);
    assert.match(planSvg, /data-visitor-z="12\.00"/);
    assert.match(planSvg, /class="cx-plan-cone"/);
    assert.match(planSvg, /class="cx-plan-opening is-sealed"/);
    assert.match(planSvg, /data-walk-target="true"/);

    // Click-to-walk coordinate conversion back to world
    const hit = planSvgPointToWorld(bwvModel, 130, 110, 260, 220);
    assert.ok(Number.isFinite(hit.x) && Number.isFinite(hit.z));
    assert.equal(typeof hit.walkable, 'boolean');

    // Linked developed section strip
    const sectionSvg = renderDevelopedSectionSVG(bwvModel, pose);
    assert.match(sectionSvg, /class="cx-section-strip"/);
    assert.match(sectionSvg, /class="cx-section-ceil"/);
    assert.match(sectionSvg, /class="cx-section-floor"/);
    assert.match(sectionSvg, /class="cx-section-dot"/);
});

test('Inspect & Understand: Why here?, Show earlier occurrence, Keep removable curator override, and expandable Technical controls', () => {
    const sealedOpening = bwvModel.openings.find((o) => o.sealed);
    assert.ok(sealedOpening, 'Returning Court + BWV 846 must have a sealed reveal');

    const exp = explainEntity(bwvModel, bwvAnalysis, bwvRecipe, { kind: 'opening', id: sealedOpening.id });
    assert.ok(exp);
    assert.ok(exp.whyHere.length > 10);
    assert.ok(exp.confidence.percent >= 0 && exp.confidence.percent <= 100);
    assert.match(exp.coordinatesText, /X .* m, Y .* m, Z .* m/);
    assert.equal(exp.earlier.available, true, 'Sealed reveal must link back to earlier paired bay');
    assert.ok(exp.earlier.familyIds.length >= 2);
    assert.equal(exp.curatorPin.removable, true);

    // Pin & unpin curator override via schema.mjs validator
    const pinned = toggleCuratorPin(bwvRecipe, exp.curatorPin);
    assert.equal(pinned.pinned, true);
    assert.equal(pinned.recipe.curatorOverrides.length, 1);
    assert.equal(pinned.recipe.curatorOverrides[0].removable, true);

    const unpinned = toggleCuratorPin(pinned.recipe, exp.curatorPin);
    assert.equal(unpinned.pinned, false);
    assert.equal(unpinned.recipe.curatorOverrides.length, 0);

    // Render inspector: plain-language FIRST, Technical & Plate Controls collapsed by default
    const state = createExperienceState({ model: bwvModel, analysis: bwvAnalysis, entryVisible: false });
    const html = renderInspectorPanelHTML(exp, null, pinned.recipe, state);
    assert.ok(html.includes('Why here?'));
    assert.ok(html.includes('Show the earlier occurrence'));
    assert.ok(html.includes('Compare without this influence'));
    assert.ok(html.includes('Technical &amp; Plate Controls'));
    assert.ok(html.indexOf('Why here?') < html.indexOf('Technical &amp; Plate Controls'));
    assert.doesNotMatch(html, /<details class="cx-technical" open>/);
    assert.ok(assertLabelInNameClean(html, 'inspector') >= 4);
});

test('Compare without this influence reports measured architectural delta AND honest "No change" when a rule has zero effect', () => {
    // Disabling energy on Returning Court + BWV 846 removes the 11.5m lantern -> measurable height delta!
    const energyCmp = compareWithoutRule(bwvAnalysis, bwvRecipe, null, 'energy');
    assert.equal(energyCmp.delta.changed, true);
    assert.ok(energyCmp.delta.heightDeltaM < -2.0, `Expected significant lantern height drop, got ${energyCmp.delta.heightDeltaM}`);
    assert.doesNotMatch(energyCmp.delta.summary, /^No change/);

    // Disabling plateInfluence when already 0 -> honest "No change"
    const plateCmp = compareWithoutRule(bwvAnalysis, bwvRecipe, null, 'plateInfluence');
    assert.equal(plateCmp.delta.changed, false);
    assert.match(plateCmp.delta.summary, /^No change/);

    // Direct computeRuleDelta on identical models -> honest "No change"
    const sameDelta = computeRuleDelta(bwvModel, bwvModel, 'motifs');
    assert.equal(sameDelta.changed, false);
    assert.match(sameDelta.summary, /^No change/);
});

test('Lighting, View & Acoustics controls are cleanly separated, never autoplay, and show honest metrics + disclaimer', () => {
    let state = createExperienceState({
        model: bwvModel,
        analysis: bwvAnalysis,
        acousticMetrics: { edt: 1.42, t30: 1.85, c80: 2.1, earlyArrivalMs: 18.4, directVisible: true },
    });

    // Never autoplay!
    assert.equal(state.playback.playing, false);
    assert.equal(state.playback.autoplay, false);

    // View & Lighting drawer
    const viewHtml = renderViewLightingPanelHTML(state);
    for (const m of LIGHTING_MODES) assert.ok(viewHtml.includes(m.label));
    for (const d of DIAGNOSTIC_MODES) assert.ok(viewHtml.includes(d.label));
    for (const q of QUALITY_PRESETS) assert.ok(viewHtml.includes(q.label));
    for (const e of EYE_HEIGHT_PRESETS) assert.ok(viewHtml.includes(e.label));
    assert.ok(viewHtml.includes('Level Verticals'));
    assert.ok(viewHtml.includes('Reduced Motion'));
    assert.ok(assertLabelInNameClean(viewHtml, 'view-lighting') >= 10);

    // Acoustics drawer
    state = reduceExperienceState(state, { type: 'SET_ACOUSTICS', capturePose: 'A' }, { model: bwvModel });
    state = reduceExperienceState(state, { type: 'SET_ACOUSTICS', patch: { returnCutSealed: true } }, { model: bwvModel });
    const acHtml = renderAcousticsDrawerHTML(state);
    for (const s of ACOUSTIC_SOURCES) assert.ok(acHtml.includes(s.label));
    assert.ok(acHtml.includes('Dry (Level-Matched)'));
    assert.ok(acHtml.includes('Room (Level-Matched)'));
    assert.ok(acHtml.includes('Pose A'));
    assert.ok(acHtml.includes('Pose B'));
    assert.ok(acHtml.includes('Open Return Cut'));
    assert.ok(acHtml.includes('1.42 s'));
    assert.ok(acHtml.includes('1.85 s'));
    assert.ok(acHtml.includes('2.10 dB'));
    assert.ok(acHtml.includes('18.40 ms'));
    assert.ok(acHtml.includes('Clear'));
    assert.ok(acHtml.includes(ACOUSTIC_DISCLAIMER));
    assert.ok(assertLabelInNameClean(acHtml, 'acoustics') >= 11);
});

test('safe partial-restore and error banners honestly display provenance.missing[] and never discard retained project', () => {
    const partialProv = {
        restoredFrom: 'cantus-plate-1',
        partial: true,
        missing: ['high-res-analysis', 'source-recording', 'printed-score-pages'],
        notes: ['Partial restore from legacy cantus-plate-1 Design.json.'],
    };
    const banner = formatProvenanceBanner(partialProv);
    assert.equal(banner.kind, 'partial-restore');
    assert.equal(banner.missing.length, 3);
    assert.ok(banner.missing.some((m) => m.key === 'high-res-analysis' && /not fabricated/i.test(m.text)));

    // Corrupt import / cancel retains previous project
    const retained = { revisionId: bwvModel.revisionId };
    let state = createExperienceState({ model: bwvModel, analysis: bwvAnalysis, project: retained });
    state = reduceExperienceState(state, {
        type: 'REPORT_SAFE_ERROR',
        error: new Error('Malformed JSON in project file.'),
        cancelled: false,
    });
    assert.strictEqual(state.retainedProject, retained, 'Previous project must never be discarded on error');
    assert.match(state.banner.message, /Previous project retained\./);

    const cancelBanner = formatErrorBanner('User cancelled', { cancelled: true, retained: true });
    assert.equal(cancelBanner.kind, 'info');
    assert.match(cancelBanner.message, /Previous project retained\./);
});

test('experience.css enforces compact breakpoints (320, 390, 768, 1280), compact entry priority, Quiet View zero-chrome, focus rings, and reduced motion', () => {
    const css = fs.readFileSync(cssPath, 'utf8');
    assert.match(css, /@media\s*\(max-width:\s*1320px\)/);
    assert.match(css, /@media\s*\(max-width:\s*820px\)/);
    assert.match(css, /@media\s*\(max-width:\s*540px\)/);
    assert.match(css, /@media\s*\(max-width:\s*390px\)/);
    assert.match(css, /\.cx-entry-primary\s*\{\s*order:\s*-1;/);
    assert.match(css, /\[data-quiet-view='true'\]/);
    assert.match(css, /\.cx-quiet-restore\s*\{[\s\S]*opacity:\s*0;/);
    assert.match(css, /\.cx-quiet-restore:hover,\s*\.cx-quiet-restore:focus-visible\s*\{\s*opacity:\s*1;/);
    assert.match(css, /:focus-visible/);
    assert.match(css, /@media\s*\(prefers-reduced-motion:\s*reduce\)/);
});

test('T-08: SET_POSE tracks smallest interior room, SELECT_ENTITY({ entityId }) populates Inspect drawer, and Acoustics drawer renders acoustics.mjs field names', () => {
    let state = createExperienceState({ model: bwvModel, analysis: bwvAnalysis, entryVisible: false });

    // Moving into the West Lantern Chamber via SET_POSE (dispatched by main.mjs syncTick)
    state = reduceExperienceState(
        state,
        { type: 'SET_POSE', pose: { x: -15.0, y: 1.6, z: -3.0, yaw: 0, pitch: 0.4 } },
        { model: bwvModel },
    );
    assert.match(state.currentRoomName, /Lantern/i, `Expected Lantern room, got "${state.currentRoomName}"`);
    assert.equal(state.poseHistory.length, 0, 'SET_POSE must not spam undo history');

    // Selecting a lantern element via { entityId } followed by SET_DRAWER({ drawer: 'inspect' })
    // (exact sequence in main.mjs:selectEntity) must keep the Inspect drawer OPEN and populated!
    const lanternEl = bwvModel.elements.find((e) => e.id.includes('lantern'));
    assert.ok(lanternEl, 'Returning Court must have a lantern element');
    state = reduceExperienceState(
        state,
        { type: 'SELECT_ENTITY', entityId: lanternEl.id },
        { model: bwvModel },
    );
    state = reduceExperienceState(
        state,
        { type: 'SET_DRAWER', drawer: 'inspect' },
        { model: bwvModel },
    );
    assert.equal(state.activeDrawer, 'inspect', 'SET_DRAWER without toggle:true must keep inspect open');
    assert.equal(state.selectedEntity?.id, lanternEl.id);

    // Explicit toggle: true closes an already-open drawer
    const toggledClosed = reduceExperienceState(
        state,
        { type: 'SET_DRAWER', drawer: 'inspect', toggle: true },
        { model: bwvModel },
    );
    assert.equal(toggledClosed.activeDrawer, null);

    const exp = explainEntity(bwvModel, bwvAnalysis, bwvRecipe, state.selectedEntity);
    assert.ok(exp, 'explainEntity must resolve entityId selection');
    const inspectHtml = renderInspectorPanelHTML(exp, null, bwvRecipe, state);
    assert.doesNotMatch(inspectHtml, /Select any room, wall, pier/);
    assert.ok(inspectHtml.includes(lanternEl.id));
    assert.ok(inspectHtml.includes('Why here?'));
    assert.ok(inspectHtml.includes('Musical rule'));

    // Acoustics drawer must render acoustics.mjs native metric fields (edtSec, t30Sec, earlyToLateDb, cellId)
    state = reduceExperienceState(
        state,
        {
            type: 'SET_ACOUSTICS',
            patch: {
                metrics: {
                    edtSec: 1.94,
                    t30Sec: 2.38,
                    earlyToLateDb: -1.45,
                    earlyArrivalMs: 14.2,
                    directVisible: false,
                    cellId: 'cell-lantern',
                },
            },
        },
        { model: bwvModel },
    );
    const acHtml = renderAcousticsDrawerHTML(state);
    assert.ok(acHtml.includes('cell-lantern'));
    assert.ok(acHtml.includes('1.94 s'));
    assert.ok(acHtml.includes('2.38 s'));
    assert.ok(acHtml.includes('-1.45 dB'));
    assert.ok(acHtml.includes('14.20 ms'));
    assert.ok(acHtml.includes('Occluded'));
});
