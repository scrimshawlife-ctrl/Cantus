import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';

import { demonstrationForces } from '../audio.mjs';
import { analyzeEvents } from '../maker/analysis.mjs';
import {
    PROPOSAL_IDS,
    generateBuildingModel,
    returningCourtExampleRecipe,
} from '../maker/proposals.mjs';
import { defaultRecipe } from '../maker/schema.mjs';
import {
    WALKTHROUGH_STEPS,
    buildStopStory,
    createExperienceState,
    explainEntity,
    handleKeyCommand,
    reduceExperienceState,
    renderControlHintPillHTML,
    renderHudHTML,
    renderInspectorPanelHTML,
    renderStoryCardHTML,
    renderWalkthroughCardHTML,
} from '../maker/experience.mjs';
import { shell as atlasShell } from '../atlas/interface.mjs';
import { landingPage } from '../web-page.mjs';

const bwvEvents = demonstrationForces();
const bwvDuration = Math.max(...bwvEvents.map((e) => e.end));
const bwvAnalysis = analyzeEvents(bwvEvents, bwvDuration, { kind: 'BWV 846' });
const bwvRecipe = returningCourtExampleRecipe();
const bwvModel = generateBuildingModel(bwvAnalysis, bwvRecipe);

function assertLabelInName(html, label) {
    const re = /<button\b([^>]*)>([\s\S]*?)<\/button>/gi;
    let m;
    while ((m = re.exec(html)) !== null) {
        const attrs = m[1];
        const visible = m[2]
            .replace(/<[^>]+aria-hidden="true"[^>]*>[\s\S]*?<\/[^>]+>/gi, ' ')
            .replace(/<[^>]+>/g, ' ')
            .replace(/&amp;/g, '&')
            .replace(/\s+/g, ' ')
            .trim()
            .toLowerCase();
        const aria = attrs.match(/aria-label="([^"]*)"/i)?.[1]?.replace(/\s+/g, ' ')?.trim()?.toLowerCase();
        if (aria && visible) {
            assert.ok(
                aria.includes(visible),
                `${label}: aria-label "${aria}" must include visible text "${visible}"`,
            );
        }
        assert.ok(visible.length > 0 || (aria && aria.length > 0), `${label}: button missing accessible name`);
    }
}

test('walkthrough exposes 4 steps with working reducer state machine and ?/Escape shortcuts', () => {
    assert.equal(WALKTHROUGH_STEPS.length, 4);
    let state = createExperienceState({ model: bwvModel, analysis: bwvAnalysis, entryVisible: false });
    assert.equal(state.walkthrough.active, false);
    assert.equal(state.walkthrough.hintDismissed, false);

    // Hint pill shows on initial entry only
    const hintHtml = renderControlHintPillHTML(state);
    assert.match(hintHtml, /Drag to look/);
    assert.match(hintHtml, /data-cx="tour:start"/);
    assertLabelInName(hintHtml, 'hint-pill');

    // ? toggles walkthrough open and closes any open drawer
    state = reduceExperienceState(state, { type: 'SET_DRAWER', drawer: 'view' });
    const open = handleKeyCommand(state, '?');
    assert.equal(open.handled, true);
    assert.equal(open.state.walkthrough.active, true);
    assert.equal(open.state.walkthrough.hintDismissed, true);
    assert.equal(open.state.activeDrawer, null);
    assert.equal(renderControlHintPillHTML(open.state), '');

    const card0 = renderWalkthroughCardHTML(open.state, [{ name: 'Entry', progress: 0 }, { name: 'Court', progress: 0.5 }]);
    assert.match(card0, /Step 1 \/ 4/);
    assert.match(card0, /Walk &amp; Listen/);
    assertLabelInName(card0, 'tour-step-0');

    // Step forward clamped to [0, 3]
    const s3 = reduceExperienceState(open.state, { type: 'TOUR_STEP', step: 9 });
    assert.equal(s3.walkthrough.step, 3);
    const card3 = renderWalkthroughCardHTML(s3, []);
    assert.match(card3, /Step 4 \/ 4/);
    assert.match(card3, />Done</);
    assertLabelInName(card3, 'tour-step-3');

    // Escape closes walkthrough cleanly
    const closed = handleKeyCommand(s3, 'Escape');
    assert.equal(closed.handled, true);
    assert.equal(closed.state.walkthrough.active, false);
    assert.equal(renderWalkthroughCardHTML(closed.state, []), '');

    // Switching to follow-piece unhides story narration and dismisses hint
    const hiddenStory = reduceExperienceState(closed.state, { type: 'TOUR_TOGGLE_STORY', hidden: true });
    assert.equal(hiddenStory.walkthrough.storyHidden, true);
    const following = reduceExperienceState(hiddenStory, { type: 'SET_VISIT_MODE', mode: 'follow-piece' });
    assert.equal(following.walkthrough.storyHidden, false);
    assert.equal(following.walkthrough.hintDismissed, true);
});

test('buildStopStory produces non-empty plain-language narration across native proposals and precedents', () => {
    for (const id of ['returning-court', 'branching-hall', 'rome', 'paris', 'cymatic-hall']) {
        assert.ok(PROPOSAL_IDS.includes(id));
        const recipe = id === 'returning-court' ? returningCourtExampleRecipe() : defaultRecipe(id);
        const model = generateBuildingModel(id === 'returning-court' ? bwvAnalysis : null, recipe);
        const room = model.rooms[0];
        const stops = [
            { name: room.name, roomId: room.id, progress: 0 },
            { name: model.rooms[1]?.name || 'Gallery', roomId: model.rooms[1]?.id || room.id, progress: 1 },
        ];
        const story = buildStopStory({
            model,
            analysis: bwvAnalysis,
            recipe,
            stops,
            stopIndex: 0,
            roomId: room.id,
            roomName: room.name,
        });
        assert.ok(story && story.narrative.length > 10, `${id}: expected narrative`);
        assert.match(story.kicker, /^Stop 1 \/ 2 · /);
        assert.equal(story.hasPrev, false);
        assert.equal(story.hasNext, true);
        const state = createExperienceState({
            model,
            analysis: bwvAnalysis,
            entryVisible: false,
            visitMode: 'follow-piece',
        });
        const html = renderStoryCardHTML(state, story);
        assert.match(html, /data-cx-story-card/);
        assertLabelInName(html, `story-${id}`);
    }
});

test('HUD removes duplicate visible LISTEN label, adds Tour button, and Why here shows room explanation above Ghost Trace', () => {
    const state = createExperienceState({ model: bwvModel, analysis: bwvAnalysis, entryVisible: false });
    const hud = renderHudHTML(state, [{ name: 'South Approach', progress: 0 }]);
    assert.match(hud, /data-cx="tour:toggle"/);
    const listenLabels = (hud.match(/class="cx-group-label"[^>]*>Listen</g) || []).length;
    assert.equal(listenLabels, 1, 'Visible "Listen" group label should appear only once');

    const room = bwvModel.rooms[0];
    const exp = explainEntity(bwvModel, bwvAnalysis, bwvRecipe, { kind: 'room', id: room.id });
    const insp = renderInspectorPanelHTML(exp, null, bwvRecipe, state, { isRoomFallback: true });
    assert.match(insp, /data-cx-room-fallback/);
    assert.ok(
        insp.indexOf('cx-explain-card') < insp.indexOf('Ghost Trace Overlay'),
        'Explanation card must appear above Ghost Trace Overlay',
    );
});

test('Atlas includes Walk button, Create sidebar has Walk CTA, and landing page exposes Library nav and accurate counts', async () => {
    assert.match(atlasShell, /data-do="walkthrough"[^>]*>Walk</);
    const designerSrc = await readFile(new URL('../maker/designer.mjs', import.meta.url), 'utf8');
    assert.match(designerSrc, /class="cm-primary cm-aside-walk">Walk this building/);

    const dummyFile = { path: 'sample', name: 'Sample', bytes: 120, sha256: 'a'.repeat(64) };
    const html = landingPage({ version: '2.0.0 RC 16', commit: 'abc1234', mac: dummyFile, page: dummyFile });
    assert.match(html, /<nav aria-label="Site"><a class="nav-link" href="\/live\/">Library<\/a><a href="#download">Download<\/a><\/nav>/);
    assert.match(html, /Five generative halls and twelve historical precedents/);
    assert.doesNotMatch(html, /Cathedral of Harmonics study/);
});
