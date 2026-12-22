// @ts-check
// Guided 4-step newcomer walkthrough, first-load control hint pill, and live
// "Follow the Piece" stop narration card for Cantus (cantus/architecture/2).
// Pure ESM: runs identically in Node.js (unit tests) and the browser.

import { escapeHtml } from './shared.mjs';
import { explainEntity } from './inspector.mjs';
import { formatRoomNarration } from './aria-narrator.mjs';

export const WALKTHROUGH_STEPS = Object.freeze([
    {
        id: 'walk-listen',
        title: 'Walk & Listen',
        body: 'Press Play to hear the music while the camera moves through each architectural section at its own pace.',
        actionLabel: 'Play & Follow',
        actionCmd: 'tour:play-follow',
    },
    {
        id: 'move-jump',
        title: 'Move & Jump',
        body: 'Drag to look around, use WASD or arrow keys to walk, or click the floor plan or stop list to jump straight into a room.',
        actionLabel: 'Jump to next stop',
        actionCmd: 'tour:next-stop',
    },
    {
        id: 'why-here',
        title: 'Ask "Why here?"',
        body: 'Open Why here to see the musical rule shaping your current room, or switch to Inspect mode and click any wall, pier, or opening.',
        actionLabel: 'Show why here',
        actionCmd: 'tour:open-why',
    },
    {
        id: 'make-yours',
        title: 'Make It Yours',
        body: 'Open Create to load your own MIDI, score, or recording, adjust daylight and materials in Light, or export watertight models in 3D Print.',
        actionLabel: 'Open Create',
        actionCmd: 'create',
    },
]);

/**
 * Builds a plain-language story card payload for the active room / stop during "Follow the Piece".
 * Prefers non-baseline provenance reasons from explainEntity, falling back to a matching camera
 * purpose or formatRoomNarration.
 */
export function buildStopStory({
    model = null,
    analysis = null,
    recipe = null,
    stops = [],
    stopIndex = 0,
    roomId = null,
    roomName = '',
    metrics = null,
    lighting = 'morning-sun',
} = {}) {
    if (!model) return null;
    const stopList = Array.isArray(stops) ? stops : [];
    const safeIdx = stopList.length
        ? Math.max(0, Math.min(stopList.length - 1, Math.round(Number(stopIndex) || 0)))
        : 0;
    const activeStop = stopList[safeIdx] || null;
    const room =
        (roomId && model.rooms?.find((r) => r.id === roomId)) ||
        (activeStop?.roomId && model.rooms?.find((r) => r.id === activeStop.roomId)) ||
        (activeStop?.name && model.rooms?.find((r) => r.name === activeStop.name)) ||
        model.rooms?.[0] ||
        null;
    const resolvedRoomId = room?.id ?? roomId ?? null;
    const resolvedRoomName = activeStop?.name || roomName || room?.name || model.title || 'Current Stop';

    let narrative = '';
    if (resolvedRoomId) {
        const exp = explainEntity(model, analysis, recipe, { kind: 'room', id: resolvedRoomId });
        const hasRealProv =
            exp &&
            Array.isArray(exp.provenanceEntries) &&
            exp.provenanceEntries.length > 0 &&
            exp.whyHere &&
            !/architectural baseline/i.test(exp.whyHere);
        if (hasRealProv) {
            narrative = exp.whyHere;
        }
    }

    if (!narrative && Array.isArray(model.cameras) && model.cameras.length) {
        const camMatch = model.cameras.find(
            (c) =>
                (room?.beat && c.beat === room.beat && c.lens === 'walk') ||
                (resolvedRoomName && c.label && resolvedRoomName.toLowerCase().includes(c.label.toLowerCase())),
        );
        if (camMatch?.purpose) {
            narrative = camMatch.purpose;
        }
    }

    if (!narrative && resolvedRoomId) {
        narrative = formatRoomNarration(model, resolvedRoomId, {
            metrics,
            daylight: model.daylight,
            lighting,
        });
    }

    if (!narrative) {
        narrative = `Listening inside ${resolvedRoomName}. Open Why here to explore the musical rule behind this space.`;
    }

    const stopNumber = stopList.length ? safeIdx + 1 : 1;
    const stopCount = stopList.length || 1;
    return {
        stopNumber,
        stopCount,
        stopIndex: safeIdx,
        roomId: resolvedRoomId,
        roomName: resolvedRoomName,
        kicker: `Stop ${stopNumber} / ${stopCount} · ${resolvedRoomName}`,
        narrative,
        hasPrev: safeIdx > 0,
        hasNext: safeIdx < stopCount - 1,
    };
}

export function renderControlHintPillHTML(state) {
    const wt = state?.walkthrough || {};
    if (
        state?.entryVisible ||
        state?.quietView ||
        state?.activeDrawer ||
        wt.active ||
        wt.hintDismissed ||
        state?.visitMode === 'follow-piece'
    ) {
        return '';
    }
    return `<div class="cx-hint-pill" role="status" aria-label="Navigation hint" data-cx-hint-pill>
  <span class="cx-hint-text">Drag to look · WASD to walk</span>
  <button type="button" class="cx-btn-primary cx-hint-btn" data-cx="tour:start">Start tour</button>
  <button type="button" class="cx-btn-ghost cx-hint-dismiss" data-cx="tour:dismiss-hint" aria-label="Dismiss navigation hint" title="Dismiss hint"><span aria-hidden="true">×</span></button>
</div>`;
}

export function renderWalkthroughCardHTML(state, stops = []) {
    const wt = state?.walkthrough || {};
    if (state?.entryVisible || state?.quietView || !wt.active) return '';
    const idx = Math.max(0, Math.min(WALKTHROUGH_STEPS.length - 1, Math.round(Number(wt.step) || 0)));
    const step = WALKTHROUGH_STEPS[idx];
    const isFirst = idx === 0;
    const isLast = idx === WALKTHROUGH_STEPS.length - 1;
    const disableNextStop = step.actionCmd === 'tour:next-stop' && (!Array.isArray(stops) || stops.length < 2);
    return `<aside class="cx-tour-card" role="region" aria-label="Guided walkthrough" data-cx-tour-card data-step="${idx}">
  <div class="cx-tour-head">
    <span class="cx-tour-kicker">Step ${idx + 1} / ${WALKTHROUGH_STEPS.length}</span>
    <button type="button" class="cx-btn-ghost cx-tour-close" data-cx="tour:close" aria-label="Close walkthrough">Close</button>
  </div>
  <h3>${escapeHtml(step.title)}</h3>
  <p>${escapeHtml(step.body)}</p>
  <div class="cx-tour-actions">
    <button type="button" class="cx-btn-primary" data-cx="${escapeHtml(step.actionCmd)}" ${disableNextStop ? 'disabled' : ''}>${escapeHtml(step.actionLabel)}</button>
    <div class="cx-tour-nav">
      <button type="button" class="cx-btn-ghost" data-cx="tour:step:prev" ${isFirst ? 'disabled' : ''}>Back</button>
      <button type="button" class="cx-btn-secondary" data-cx="tour:step:next">${isLast ? 'Done' : 'Next'}</button>
    </div>
  </div>
</aside>`;
}

export function renderStoryCardHTML(state, story) {
    const wt = state?.walkthrough || {};
    if (
        state?.entryVisible ||
        state?.quietView ||
        wt.active ||
        state?.visitMode !== 'follow-piece' ||
        wt.storyHidden ||
        !story
    ) {
        return '';
    }
    return `<aside class="cx-story-card" role="region" aria-label="Tour stop narration" data-cx-story-card>
  <div class="cx-story-head">
    <span class="cx-story-kicker" data-cx-story-kicker>${escapeHtml(story.kicker)}</span>
    <button type="button" class="cx-btn-ghost cx-story-hide" data-cx="tour:hide-story" title="Hide stop narration">Hide</button>
  </div>
  <p class="cx-story-text" data-cx-story-text>${escapeHtml(story.narrative)}</p>
  <div class="cx-story-actions">
    <button type="button" class="cx-btn-ghost" data-cx="tour:prev-stop" ${story.hasPrev ? '' : 'disabled'}>Prev</button>
    <button type="button" class="cx-btn-ghost" data-cx="tour:next-stop" ${story.hasNext ? '' : 'disabled'}>Next</button>
    <button type="button" class="cx-btn-secondary" data-cx="drawer:inspect">Why here?</button>
  </div>
</aside>`;
}
