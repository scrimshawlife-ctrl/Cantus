// @ts-check
// HTML renderers for banners, newcomer entry, walk HUD, inspector, view/light, acoustics, and section editor drawers.

import { strataPlate } from '../../strata.mjs';
import { BOOLEAN_RULE_KEYS, SCALAR_RULE_KEYS, WATER_MODES } from '../schema.mjs';
import { renderTimeRulerSVG } from './mini-plan.mjs';
import { AUTOSAVE_UNAVAILABLE_NOTICE, formatAutosaveTime } from './autosave.mjs';
import {
    EXPERIENCE_MODES,
    LIGHTING_MODES,
    DIAGNOSTIC_MODES,
    QUALITY_PRESETS,
    EYE_HEIGHT_PRESETS,
    ACOUSTIC_SOURCES,
    SPATIAL_AUDIO_MODES,
    ACOUSTIC_TARGET_PRESETS,
    CUSTOM_T30_BOUNDS,
    DEFAULT_SOLAR_CLOCK,
    SOLAR_CLOCK_BOUNDS,
    formatSolarHour,
    formatDayOfYear,
    computeSolarPosition,
    DEFAULT_CYMATIC_STATE,
    CYMATIC_SITE_PRESETS,
    PRINTER_PRESETS,
    PRINT_SCALE_OPTIONS,
    DEFAULT_PRINT3D_STATE,
    ENVIRONMENT_PRESETS,
    REPRESENTATION_PALETTES,
    ACOUSTIC_DISCLAIMER,
    PROPOSAL_CATALOG,
    RULE_META,
    KEYBOARD_SHORTCUTS,
    clamp,
    escapeHtml,
    shortRevisionId,
    formatTimeSec,
    formatIntervalSec,
    formatConfidence,
    formatCoords,
} from './shared.mjs';

// ============================================================================
// HTML COMPONENT RENDERERS (WCAG AA / AXE-CORE LABEL-IN-NAME CLEAN)
// ============================================================================

export function renderBannerHTML(banner) {
    if (!banner || banner.dismissed) return '';
    const role = banner.kind === 'error' ? 'alert' : 'status';
    const missingList = banner.missing?.length
        ? `<ul class="cx-banner-missing">${banner.missing
              .map((m) => `<li data-missing-key="${escapeHtml(m.key)}">${escapeHtml(m.text)}</li>`)
              .join('')}</ul>`
        : '';
    return `<div class="cx-banner cx-banner-${escapeHtml(banner.kind)}" role="${role}" aria-live="${banner.kind === 'error' ? 'assertive' : 'polite'}">
  <div class="cx-banner-copy">
    <strong>${escapeHtml(banner.title)}</strong>
    <p>${escapeHtml(banner.message)}</p>
    ${missingList}
  </div>
  <button type="button" class="cx-btn-ghost" data-cx="dismiss-banner">Dismiss</button>
</div>`;
}

export function renderAutosaveBannerHTML(autosave) {
    if (!autosave) return '';
    if (!autosave.available) {
        return `<div class="cx-banner cx-banner-storage-unavailable" role="status" aria-live="polite" data-cx-autosave-unavailable>
  <div class="cx-banner-copy">
    <strong>Local autosave unavailable</strong>
    <p>${escapeHtml(AUTOSAVE_UNAVAILABLE_NOTICE)}</p>
  </div>
</div>`;
    }
    if (autosave.hasSaved && !autosave.recoveryDismissed) {
        const when = formatAutosaveTime(autosave.savedAt);
        const proposalMeta = PROPOSAL_CATALOG.find((p) => p.id === autosave.savedProposalId);
        const label = proposalMeta?.title || autosave.savedProposalId || 'saved study';
        const titleText = autosave.savedTitle ? `${autosave.savedTitle} · ${label}` : label;
        return `<div class="cx-banner cx-banner-autosave-recovery" role="status" aria-live="polite" data-cx-autosave-banner>
  <div class="cx-banner-copy">
    <strong>Saved session found</strong>
    <p>Local autosave${when ? ` from ${escapeHtml(when)}` : ''} · ${escapeHtml(titleText)}.</p>
  </div>
  <div class="cx-banner-actions">
    <button type="button" class="cx-btn-primary" data-cx="autosave:recover">Recover session</button>
    <button type="button" class="cx-btn-ghost" data-cx="autosave:delete">Delete saved</button>
    <button type="button" class="cx-btn-ghost" data-cx="autosave:dismiss">Dismiss</button>
  </div>
</div>`;
    }
    return '';
}

export function renderNewcomerEntryHTML(state) {
    const resumeBtn = state.canResume
        ? `<button type="button" class="cx-btn-secondary" data-cx="resume-project">Resume current building</button>`
        : '';
    const reviewBtn = state.hasReviewableScore
        ? `<button type="button" class="cx-btn-secondary" data-cx="review-score">Review detected notes</button>`
        : '';
    return `<section class="cx-entry" aria-label="Start with Cantus" ${state.entryVisible ? '' : 'hidden'}>
  ${state.entryVisible ? renderBannerHTML(state.banner) : ''}
  ${state.entryVisible ? renderAutosaveBannerHTML(state.autosave) : ''}
  <p class="cx-first-minute">Open music → Enter → Hear it → See why it looks this way</p>
  <div class="cx-entry-grid">
    <article class="cx-entry-card cx-entry-primary" data-priority="top">
      <span class="cx-kicker">01 · Your Source</span>
      <h2>Create from sound</h2>
      <p>Open a recording, MIDI, ABC, MusicXML, printed score, or saved Cantus project. Files stay on this device.</p>
      <div class="cx-entry-actions">
        <label class="cx-file-label" for="cx-entry-file">Choose score, audio, or project
          <input id="cx-entry-file" type="file" multiple accept=".pdf,.jpg,.jpeg,.png,.webp,.xml,.musicxml,.mxl,.mid,.midi,.abc,.json,.zip,audio/*,.wav,.flac,.mp3,.m4a,.ogg" data-cx-file="true" />
        </label>
        ${reviewBtn}
        ${resumeBtn}
      </div>
    </article>
    <article class="cx-entry-card cx-entry-example" data-priority="secondary">
      <span class="cx-kicker">02 · Guided Study</span>
      <h2>Try the example</h2>
      <p>Walk the Returning Court built directly from Bach’s BWV 846, with live explanation and room acoustics.</p>
      <div class="cx-entry-actions">
        <button type="button" class="cx-btn-primary" data-cx="try-example">Try the example</button>
      </div>
    </article>
    <article class="cx-entry-card cx-entry-library" data-priority="secondary">
      <span class="cx-kicker">03 · Library</span>
      <h2>Explore buildings</h2>
      <p>Compare Returning Court, Branching Hall, Excavated Terrace, Adaptive Grammar, Cymatic Hall, and 12 adapted historical precedents.</p>
      <div class="cx-entry-actions">
        <button type="button" class="cx-btn-secondary" data-cx="explore-buildings">Explore buildings</button>
      </div>
    </article>
  </div>
</section>`;
}

export function renderHudHTML(state, stops = []) {
    const proposalGroups = [
        { label: 'Architectural Proposals', items: PROPOSAL_CATALOG.filter((p) => p.group === 'proposals') },
        { label: 'Adapted Precedents', items: PROPOSAL_CATALOG.filter((p) => p.group === 'precedents') },
    ].filter((g) => g.items.length > 0);

    const proposalOptions = proposalGroups
        .map(
            (g) =>
                `<optgroup label="${escapeHtml(g.label)}">${g.items
                    .map(
                        (p) =>
                            `<option value="${escapeHtml(p.id)}" ${p.id === state.proposalId ? 'selected' : ''}>${escapeHtml(p.title)}</option>`,
                    )
                    .join('')}</optgroup>`,
        )
        .join('');

    const modeButtons = EXPERIENCE_MODES.map(
        (m) =>
            `<button type="button" class="cx-mode-btn" data-cx="mode:${m.id}" aria-pressed="${state.visitMode === m.id}" title="${escapeHtml(m.description)}">${escapeHtml(m.label)}</button>`,
    ).join('');

    const clap = state.acoustics?.clapMetrics;
    const clapSummary = clap
        ? `Clap EDT ${Number.isFinite(clap.edtSec) ? clap.edtSec.toFixed(2) + ' s' : '—'} · T30 ${Number.isFinite(clap.t30Sec) ? clap.t30Sec.toFixed(2) + ' s' : '—'} · C80 ${Number.isFinite(clap.c80Db) ? clap.c80Db.toFixed(1) + ' dB' : '—'}`
        : '';

    const as = state.autosave || { available: false, enabled: false, hasSaved: false, savedAt: null, notice: '' };
    const asWhen = formatAutosaveTime(as.savedAt);
    const asStatusText = !as.available
        ? AUTOSAVE_UNAVAILABLE_NOTICE
        : as.notice
          ? as.notice
          : as.enabled
            ? as.hasSaved
                ? `Autosave on · Saved locally${asWhen ? ` at ${asWhen}` : ''}.`
                : 'Autosave on · Changes will be saved on this device.'
            : as.hasSaved
              ? `Autosave off · Previous save${asWhen ? ` (${asWhen})` : ''} stored locally.`
              : 'Off — nothing is stored locally.';

    const topBanner = state.quietView
        ? ''
        : `${renderBannerHTML(state.banner)}${state.entryVisible ? '' : renderAutosaveBannerHTML(state.autosave)}`;

    return `<div class="cx-hud" data-quiet-view="${state.quietView ? 'true' : 'false'}">
  <div class="cx-hud-top" role="region" aria-label="Architecture controls" ${state.quietView ? 'hidden' : ''}>
    <div class="cx-hud-meta">
      <button type="button" data-cx="explore-buildings" class="cx-btn-ghost cx-home" title="Browse the 12 historical precedents library">Library</button>
      <span class="cx-source-title" data-cx-field="source-title">${escapeHtml(state.sourceTitle)}</span>
      <span class="cx-sep" aria-hidden="true">·</span>
      <span class="cx-room-name" data-cx-field="room-name" title="${escapeHtml(state.currentRoomName)}">${escapeHtml(state.currentRoomName)}</span>
      <span class="cx-rev-badge" data-cx-field="revision-id" title="Revision ${escapeHtml(state.revisionId)}">rev ${escapeHtml(state.shortRevisionId)}</span>
    </div>
    <div class="cx-hud-controls">
      <label class="cx-select-wrap">
        <span class="cx-sr-only">Architectural proposal</span>
        <select class="cx-proposal-select" data-cx-select="proposal" aria-label="Architectural proposal">${proposalOptions}</select>
      </label>
      <div class="cx-mode-group" role="group" aria-label="Walk mode">${modeButtons}</div>
      <button type="button" class="cx-btn-ghost cx-btn-subtle" data-cx="tour:toggle" aria-pressed="${Boolean(state.walkthrough?.active)}" title="Guided walkthrough and controls (?)">Tour</button>
      <button type="button" class="cx-btn-ghost" data-cx="toggle-quiet" aria-pressed="${state.quietView}" title="Quiet View (H)">Quiet</button>
    </div>
  </div>
  ${topBanner}
  <nav class="cx-hud-bottom" aria-label="Spatial navigation and tools" ${state.quietView ? 'hidden' : ''}>
    <div class="cx-score cx-group-listen-bar" role="group" aria-label="Listen transport">
      <button type="button" class="cx-btn-primary" data-cx="audio-toggle" title="Play or pause the selected source">${state.playback.playing ? 'Pause' : state.playback.source === 'test-impulse' ? 'Test sound' : state.playback.source === 'silence' ? 'Silent' : 'Play'}</button>
      <select data-cx-stop aria-label="Jump to a bay or listening position">${stops.map((stop,i) => `<option value="${i}">${escapeHtml(stop.name)}</option>`).join('')}</select>
      <div class="cx-seek-row">
        <input type="range" data-cx-seek="true" aria-label="Score position in seconds" min="0" step="0.01" max="${state.playback.durationSec}" value="${state.playback.timeSec}">
        <span class="cx-time-readout">${formatTimeSec(state.playback.timeSec)} / ${formatTimeSec(state.playback.durationSec)}</span>
      </div>
      <div class="cx-score-extras">
        <button type="button" class="cx-btn-ghost cx-btn-subtle" data-cx="here" title="Seek the score to your nearest position on the route">Sync here</button>
        <button type="button" class="cx-btn-ghost" data-cx="clap-here" title="Clap Here (C) · Measure local EDT, T30 & C80">Clap Here</button>
      </div>
      <span class="cx-clap-readout" data-cx-clap-readout role="status" ${clap ? '' : 'hidden'}>${escapeHtml(clapSummary)}</span>
    </div>
    <div class="cx-drawer-triggers cx-groups-row">
      <div class="cx-group" role="group" aria-label="Walk">
        <span class="cx-group-label" aria-hidden="true">Walk</span>
        <details class="cx-move-menu"><summary title="Return to entrance, undo move, or pin camera">Move</summary><div class="cx-nav-actions">
          <button type="button" class="cx-btn-ghost" data-cx="return-entrance">Return to entrance</button>
          <button type="button" class="cx-btn-ghost" data-cx="undo-move" ${state.poseHistory.length ? '' : 'disabled'}>Undo move</button>
          <button type="button" class="cx-btn-ghost" data-cx="pin-camera" aria-pressed="${Boolean(state.pinnedCamera)}">Pin camera</button>
        </div></details>
      </div>
      <div class="cx-group" role="group" aria-label="Listen">
        <span class="cx-group-label" aria-hidden="true">Listen</span>
        <button type="button" class="cx-btn-ghost cx-btn-subtle" data-cx="drawer:sections" aria-expanded="${state.activeDrawer === 'sections'}" title="Jump across or edit musical sections">Score</button>
        <button type="button" class="cx-btn-ghost" data-cx="drawer:acoustics" aria-expanded="${state.activeDrawer === 'acoustics'}" title="Room acoustics, audition source, and tuning">Sound</button>
      </div>
      <div class="cx-group" role="group" aria-label="Look">
        <span class="cx-group-label" aria-hidden="true">Look</span>
        <button type="button" class="cx-btn-ghost" data-cx="drawer:inspect" aria-expanded="${state.activeDrawer === 'inspect'}" title="See why this part looks the way it does">Why here</button>
        <button type="button" class="cx-btn-ghost" data-cx="drawer:view" aria-expanded="${state.activeDrawer === 'view'}" title="Lighting moods, materials, environment, and quality">Light</button>
      </div>
      <div class="cx-group" role="group" aria-label="Make">
        <span class="cx-group-label" aria-hidden="true">Make</span>
        <button type="button" class="cx-btn-ghost" data-cx="create" title="Open a score, MIDI, ABC, or audio recording">Create</button>
        <button type="button" class="cx-btn-ghost" data-cx="drawer:cymatics" aria-expanded="${state.activeDrawer === 'cymatics'}" title="Standing-wave Chladni and Bessel patterns">Cymatics</button>
        <button type="button" class="cx-btn-ghost" data-cx="drawer:print3d" aria-expanded="${state.activeDrawer === 'print3d'}" title="Watertight 3MF/STL study models and plaques">3D Print</button>
        <details class="cx-export-menu"><summary title="Configure optional IFC 4.3 and study-model exports">Export</summary><div class="cx-nav-actions">
          <label class="cx-check-row"><input type="checkbox" data-cx-export="includeIfc" ${state.exportOpts?.includeIfc ? 'checked' : ''} /><span>Include IFC 4.3 (.ifc)</span></label>
          <label class="cx-check-row"><input type="checkbox" data-cx-export="includeStudyModel" ${state.exportOpts?.includeStudyModel ? 'checked' : ''} /><span>Include Study Model (1:100 / 1:200)</span></label>
          <label class="cx-tech-row"><span>Scale</span><select data-cx-export="studyModelScale" ${state.exportOpts?.includeStudyModel ? '' : 'disabled'}><option value="100" ${state.exportOpts?.studyModelScale === 200 ? '' : 'selected'}>1:100</option><option value="200" ${state.exportOpts?.studyModelScale === 200 ? 'selected' : ''}>1:200</option></select></label>
        </div></details>
        <details class="cx-autosave-menu"><summary data-cx="autosave-menu" title="Opt-in local autosave and session recovery">Autosave</summary><div class="cx-nav-actions cx-autosave-panel">
          <label class="cx-check-row"><input type="checkbox" data-cx-autosave-toggle="true" ${as.enabled ? 'checked' : ''} ${as.available ? '' : 'disabled'} /><span>Local autosave (opt-in)</span></label>
          <p class="cx-panel-note" data-cx-autosave-status>${escapeHtml(asStatusText)}</p>
          <button type="button" class="cx-btn-ghost" data-cx="autosave:delete" ${as.available && (as.hasSaved || as.enabled) ? '' : 'disabled'}>Delete saved data</button>
        </div></details>
        <button type="button" class="cx-btn-ghost cx-btn-subtle" data-cx="save-project" title="Download project ZIP with GLB, SVG, DXF, and Design.json">Save ZIP</button>
      </div>
    </div>
  </nav>
  <button type="button" class="cx-quiet-restore" data-cx="restore-ui" ${state.quietView ? '' : 'hidden'}>Show controls (Esc)</button>
</div>`;
}

export function renderInspectorPanelHTML(explanation, deltaResult, recipe, state, opts = {}) {
    const waterMode = recipe?.rules?.water ?? 'auto';
    const waterOptions = WATER_MODES.map(
        (m) => `<option value="${m}" ${waterMode === m ? 'selected' : ''}>${m[0].toUpperCase() + m.slice(1)}</option>`,
    ).join('');
    const waterControl = `<label class="cx-tech-row"><span>${escapeHtml(RULE_META.water.label)}</span><select data-cx-rule="water">${waterOptions}</select></label>`;

    const technicalRules =
        [...BOOLEAN_RULE_KEYS, ...SCALAR_RULE_KEYS]
            .map((key) => {
                const meta = RULE_META[key];
                const val = recipe?.rules?.[key];
                if (typeof val === 'boolean') {
                    return `<label class="cx-tech-row"><span>${escapeHtml(meta.label)}</span><input type="checkbox" data-cx-rule="${key}" ${val ? 'checked' : ''} /></label>`;
                }
                const pct = Math.round(clamp(Number(val) || 0, 0, 1) * 100);
                return `<label class="cx-tech-row"><span>${escapeHtml(meta.label)} (${pct}%)</span><input type="range" min="0" max="1" step="0.05" value="${Number(val) || 0}" data-cx-rule="${key}" /></label>`;
            })
            .join('') + waterControl;

    const overridesList = (recipe?.curatorOverrides || []).length
        ? `<div class="cx-overrides">
  <h4>Active Curator Overrides</h4>
  <ul>${recipe.curatorOverrides
      .map(
          (ov) =>
              `<li><span>${escapeHtml(ov.targetId)} · ${escapeHtml(ov.reason)}</span><button type="button" class="cx-btn-ghost" data-cx="remove-override:${escapeHtml(ov.id)}">Remove override</button></li>`,
      )
      .join('')}</ul>
</div>`
        : '';

    const body = explanation
        ? `<div class="cx-explain-card">
    <div class="cx-explain-head">
      <h3>${escapeHtml(explanation.entity.name)}</h3>
      <span class="cx-confidence-badge" data-tier="${explanation.confidence.tier.toLowerCase()}">${escapeHtml(explanation.confidence.label)} confidence</span>
    </div>
    <dl class="cx-why-list">
      <div><dt>Why here?</dt><dd>${escapeHtml(explanation.whyHere)}</dd></div>
      <div><dt>Room &amp; Material</dt><dd>${escapeHtml(explanation.entity.roomName)}${explanation.entity.raw?.material ? ` · ${escapeHtml(String(explanation.entity.raw.material).replace(/_/g, ' '))}` : ''}</dd></div>
      <div><dt>Musical rule</dt><dd>${escapeHtml(explanation.ruleMeta.label)} (${escapeHtml(explanation.musicalInterval)})</dd></div>
      <div><dt>Structural role</dt><dd>${escapeHtml(explanation.structuralRole)}</dd></div>
      <div><dt>Acoustic role</dt><dd>${escapeHtml(explanation.acousticRole)}</dd></div>
      <div><dt>Coordinates</dt><dd>${escapeHtml(explanation.coordinatesText)}</dd></div>
      <div><dt>Dimensions</dt><dd>${escapeHtml(explanation.dimensions)}</dd></div>
    </dl>
    <div class="cx-explain-actions">
      <button type="button" class="cx-btn-secondary" data-cx="show-earlier" ${explanation.earlier?.available ? '' : 'disabled'}>Show the earlier occurrence</button>
      <button type="button" class="cx-btn-secondary" data-cx="compare-without:${escapeHtml(explanation.ruleKey)}" aria-pressed="${state?.ruleComparison?.ruleKey === explanation.ruleKey}">Compare without this influence</button>
      <button type="button" class="cx-btn-secondary" data-cx="keep-override:${escapeHtml(explanation.entity.id)}" aria-pressed="${explanation.curatorPin.pinned}">${explanation.curatorPin.pinned ? 'Remove curator override' : 'Keep this while regenerating'}</button>
    </div>
    ${explanation.earlier?.available ? `<p class="cx-earlier-note">${escapeHtml(explanation.earlier.summary)}</p>` : ''}
    ${
        deltaResult
            ? `<div class="cx-delta-box" role="status">
      <strong>${escapeHtml(deltaResult.summary)}</strong>
      <div class="cx-delta-grid">
        <span>Height: ${deltaResult.heightDeltaM >= 0 ? '+' : ''}${deltaResult.heightDeltaM.toFixed(2)} m</span>
        <span>Openings: ${deltaResult.openingCountDelta >= 0 ? '+' : ''}${deltaResult.openingCountDelta}</span>
        <span>Route: ${deltaResult.routeLengthDeltaM >= 0 ? '+' : ''}${deltaResult.routeLengthDeltaM.toFixed(2)} m</span>
      </div>
    </div>`
            : ''
    }
  </div>`
        : `<p class="cx-empty-note">Select any room, wall, pier, opening, or joint in the building or mini-plan to see why it is there.</p>`;

    const ghostCompare = state?.ghostCompare || { mode: 'none', hasPrevious: false, previousRevisionId: null };
    const compareStrip = `<div class="cx-compare-strip" role="group" aria-label="Single-viewport ghost comparison">
  <span class="cx-compare-label">Ghost Trace Overlay</span>
  <div class="cx-chip-row">
    <button type="button" class="cx-chip" data-cx="ghost-compare:neutral" aria-pressed="${ghostCompare.mode === 'neutral'}">Compare vs. Neutral</button>
    <button type="button" class="cx-chip" data-cx="ghost-compare:previous" aria-pressed="${ghostCompare.mode === 'previous'}" ${ghostCompare.hasPrevious ? '' : 'disabled'}>Compare Previous Revision</button>
  </div>
</div>`;

    const roomFallbackNote = opts?.isRoomFallback && explanation
        ? `<p class="cx-panel-note" data-cx-room-fallback>Showing your current room — switch to Inspect mode and click any wall, pier, or opening to inspect an element.</p>`
        : '';

    return `<aside class="cx-drawer cx-inspector" aria-label="Inspect and Understand">
  <div class="cx-drawer-head">
    <h2>Inspect &amp; Understand</h2>
    <button type="button" class="cx-btn-ghost" data-cx="close-drawer">Close</button>
  </div>
  ${roomFallbackNote}
  ${body}
  ${compareStrip}
  <figure class="cx-register"><figcaption>Voices in section · Concept study</figcaption>${strataPlate}</figure>
  ${overridesList}
  <details class="cx-technical" ${state?.technicalExpanded ? 'open' : ''}>
    <summary>Technical &amp; Plate Controls</summary>
    <p class="cx-tech-note">Rule channels and optional vibrating-plate modulation. Plain-language spatial choices stay primary above.</p>
    <div class="cx-tech-grid">${technicalRules}</div>
  </details>
</aside>`;
}

export function renderViewLightingPanelHTML(state) {
    const v = state.view;
    const sc = v.solarClock || DEFAULT_SOLAR_CLOCK;
    const solarPos = computeSolarPosition(sc.latitudeDeg, sc.dayOfYear, sc.solarHour);
    const lightingBtns = LIGHTING_MODES.map(
        (m) => `<button type="button" class="cx-chip" data-cx="lighting:${m.id}" aria-pressed="${v.lighting === m.id && !sc.enabled}">${escapeHtml(m.label)}</button>`,
    ).join('');
    const repBtns = REPRESENTATION_PALETTES.map(
        (p) => `<button type="button" class="cx-chip cx-swatch-chip" data-cx="representation:${p.id}" aria-pressed="${v.representation === p.id}" title="${escapeHtml(p.description)}"><span class="cx-swatch-dot" style="background:${escapeHtml(p.swatchHex)};border-color:${escapeHtml(p.accentHex)}" aria-hidden="true"></span>${escapeHtml(p.label)}</button>`,
    ).join('');
    const envBtns = ENVIRONMENT_PRESETS.map(
        (env) => `<button type="button" class="cx-chip" data-cx="environment:${env.id}" aria-pressed="${v.environment === env.id}" title="${escapeHtml(env.subtitle)}">${escapeHtml(env.label)}</button>`,
    ).join('');
    const diagBtns = DIAGNOSTIC_MODES.map(
        (m) => `<button type="button" class="cx-chip" data-cx="diagnostic:${m.id}" aria-pressed="${v.diagnostic === m.id}">${escapeHtml(m.label)}</button>`,
    ).join('');
    const qualBtns = QUALITY_PRESETS.map(
        (q) => `<button type="button" class="cx-chip" data-cx="quality:${q.id}" aria-pressed="${v.quality === q.id}">${escapeHtml(q.label)}</button>`,
    ).join('');
    const eyeBtns = EYE_HEIGHT_PRESETS.map(
        (e) => `<button type="button" class="cx-chip" data-cx="eye:${e.value}" aria-pressed="${Math.abs(v.eyeHeight - e.value) < 0.05}">${escapeHtml(e.label)}</button>`,
    ).join('');

    const audit = v.daylightAudit;
    const auditTable = audit
        ? `<div class="cx-daylight-summary" role="status">
      <div class="cx-delta-grid">
        <span>Mean DF ${audit.meanDfPct.toFixed(1)}%</span>
        <span>${audit.minLux}–${audit.maxLux} lux</span>
        <span>Uniformity ${audit.uniformityRatio.toFixed(2)}</span>
      </div>
      ${
          Array.isArray(audit.rooms) && audit.rooms.length
              ? `<table class="cx-daylight-table">
        <thead><tr><th>Room</th><th>Mean DF%</th><th>Lux (min–max)</th><th>U₀</th></tr></thead>
        <tbody>${audit.rooms
            .map(
                (r) =>
                    `<tr><td>${escapeHtml(r.roomName)}</td><td>${r.meanDfPct.toFixed(1)}%</td><td>${r.minLux}–${r.maxLux}</td><td>${r.uniformityRatio.toFixed(2)}</td></tr>`,
            )
            .join('')}</tbody>
      </table>`
              : ''
      }
    </div>`
        : `<p class="cx-panel-note">CIE Standard Overcast Sky at 0.85 m AFF on a 1.0 m grid (10,000 lux exterior design sky).</p>`;

    return `<aside class="cx-drawer cx-view-panel" aria-label="Lighting, Materials and Setting">
  <div class="cx-drawer-head">
    <h2>Lighting, Materials &amp; Setting</h2>
    <button type="button" class="cx-btn-ghost" data-cx="close-drawer">Close</button>
  </div>
  <p class="cx-panel-note" data-cx-renderer>Checking the graphics device…</p>
  <fieldset><legend>Lighting</legend><div class="cx-chip-row">${lightingBtns}</div></fieldset>
  <fieldset><legend>Architectural Representation</legend><div class="cx-chip-row">${repBtns}</div></fieldset>
  <fieldset><legend>Surrounding Environment</legend>
    <div class="cx-chip-row">${envBtns}</div>
    <p class="cx-panel-note">Visual landscape setting only — automatically excluded from 3D print and CAD exports.</p>
  </fieldset>
  <details class="cx-disclosure cx-solar-clock" ${v.solarClockExpanded ? 'open' : ''}>
    <summary>Solar Clock (Nishita Sky)</summary>
    <div class="cx-tech-grid">
      <label class="cx-check-row"><input type="checkbox" data-cx-solar-toggle="true" ${sc.enabled ? 'checked' : ''} /><span>Use physical Nishita Solar Clock</span></label>
      <label class="cx-tech-row"><span>Latitude (${sc.latitudeDeg >= 0 ? '+' : ''}${Math.round(sc.latitudeDeg)}°)</span><input type="range" min="${SOLAR_CLOCK_BOUNDS.latitudeMin}" max="${SOLAR_CLOCK_BOUNDS.latitudeMax}" step="1" value="${Math.round(sc.latitudeDeg)}" data-cx-solar="latitudeDeg" aria-label="Solar Clock latitude in degrees" /></label>
      <label class="cx-tech-row"><span>Day (${Math.round(sc.dayOfYear)} · ${escapeHtml(formatDayOfYear(sc.dayOfYear))})</span><input type="range" min="${SOLAR_CLOCK_BOUNDS.dayMin}" max="${SOLAR_CLOCK_BOUNDS.dayMax}" step="1" value="${Math.round(sc.dayOfYear)}" data-cx-solar="dayOfYear" aria-label="Solar Clock day of year" /></label>
      <label class="cx-tech-row"><span>Solar Hour (${escapeHtml(formatSolarHour(sc.solarHour))})</span><input type="range" min="${SOLAR_CLOCK_BOUNDS.hourMin}" max="${SOLAR_CLOCK_BOUNDS.hourMax}" step="0.25" value="${sc.solarHour}" data-cx-solar="solarHour" aria-label="Solar Clock hour" /></label>
      <p class="cx-solar-readout" data-cx-solar-readout>Azimuth ${solarPos.azimuthDeg.toFixed(1)}° · Altitude ${solarPos.altitudeDeg.toFixed(1)}° · Sunrise ${escapeHtml(formatSolarHour(solarPos.sunriseHour))} · Sunset ${escapeHtml(formatSolarHour(solarPos.sunsetHour))}</p>
      <button type="button" class="cx-btn-ghost" data-cx="solar-clock:reset" ${sc.enabled ? '' : 'disabled'}>Reset to Preset</button>
    </div>
  </details>
  <details class="cx-disclosure cx-daylight-audit" ${v.daylightAuditExpanded ? 'open' : ''}>
    <summary>Daylight Audit (DF% / lux)</summary>
    <div class="cx-tech-grid">
      <div class="cx-chip-row">
        <button type="button" class="cx-btn-secondary" data-cx="daylight-audit:run">Run Daylight Audit</button>
        <button type="button" class="cx-chip" data-cx="overlay:${v.overlay === 'daylight' ? 'none' : 'daylight'}" aria-pressed="${v.overlay === 'daylight'}">Floor DF% Overlay</button>
      </div>
      ${auditTable}
    </div>
  </details>
  <fieldset><legend>Playback overlays</legend>
    <div class="cx-chip-row">${[['none','Off'],['radiance','Acoustic Radiance'],['clarity','Acoustic Clarity (C80)'],['chladni','Chladni Eigenmode'],['daylight','Daylight DF%']].map(([id,label]) =>
        `<button type="button" class="cx-chip" data-cx="overlay:${id}" aria-pressed="${(v.overlay || 'none') === id}">${label}</button>`).join('')}</div>
    <p class="cx-panel-note">Acoustic Radiance (SPL) and Clarity (C80) are driven by the steady-state Acoustic Radiance Transfer (ART) surface patch solver.</p>
  </fieldset>
  <button type="button" class="cx-btn-primary" data-cx="studio-still">Save Studio Still</button>
  <label class="cx-check-row"><input type="checkbox" data-cx-check="refine-on-idle" ${v.refineOnIdle ? 'checked' : ''} /><span>Refine on Idle (Path Trace)</span></label>
  <fieldset><legend>Diagnostic Finish</legend><div class="cx-chip-row">${diagBtns}</div></fieldset>
  <fieldset><legend>Quality</legend><div class="cx-chip-row">${qualBtns}</div></fieldset>
  <fieldset><legend>Camera &amp; Comfort</legend>
    <div class="cx-chip-row">${eyeBtns}</div>
    <label class="cx-check-row"><input type="checkbox" data-cx-check="level-verticals" ${v.levelVerticals ? 'checked' : ''} /><span>Level Verticals</span></label>
    <label class="cx-check-row"><input type="checkbox" data-cx-check="reduced-motion" ${v.reducedMotion ? 'checked' : ''} /><span>Reduced Motion</span></label>
    <label class="cx-check-row"><input type="checkbox" data-cx-check="aria-narration" ${v.ariaNarrationMuted ? '' : 'checked'} /><span>Room Narration (ARIA)</span></label>
  </fieldset>
</aside>`;
}

export function renderStillCaptureOverlayHTML(stillCapture) {
    if (!stillCapture || !stillCapture.active) return '';
    const sample = Math.max(0, Math.round(Number(stillCapture.sample) || 0));
    const maxSamples = Math.max(1, Math.round(Number(stillCapture.maxSamples) || 128));
    const pct = Math.round(clamp(sample / maxSamples, 0, 1) * 100);
    const label =
        stillCapture.mode === 'path-tracer'
            ? `Sample ${sample} / ${maxSamples}`
            : 'Rendering Studio Still…';
    return `<div class="cx-still-overlay" role="status" aria-live="polite" data-cx-still-overlay="true">
  <div class="cx-still-meta">
    <strong data-cx-still-label>${escapeHtml(label)}</strong>
    <progress class="cx-still-progress" max="${maxSamples}" value="${sample}" data-cx-still-progress aria-label="Studio Still progress">${pct}%</progress>
  </div>
  <div class="cx-still-actions">
    ${stillCapture.canSaveNow ? `<button type="button" class="cx-btn-primary" data-cx="still-save-now">Save Now</button>` : ''}
    <button type="button" class="cx-btn-ghost" data-cx="still-cancel">Cancel (Esc)</button>
  </div>
</div>`;
}

export function renderAcousticsDrawerHTML(state) {
    const p = state.playback;
    const ac = state.acoustics;
    const m = ac.metrics || {};
    const edt = Number.isFinite(m.edt) ? m.edt : m.edtSec;
    const t30 = Number.isFinite(m.t30) ? m.t30 : m.t30Sec;
    const c80 = Number.isFinite(m.c80) ? m.c80 : m.earlyToLateDb;
    const earlyMs = Number.isFinite(m.earlyArrivalMs) ? m.earlyArrivalMs : null;
    const cellLabel = m.cellName || m.cellId || state.currentRoomName || '—';
    const fmt = (v, unit = '') => (Number.isFinite(v) ? `${v.toFixed(2)}${unit}` : '—');
    const sourceBtns = ACOUSTIC_SOURCES.map(
        (s) => `<button type="button" class="cx-chip" data-cx="audio-source:${s.id}" aria-pressed="${p.source === s.id}">${escapeHtml(s.label)}</button>`,
    ).join('');
    const spatialMode = ac.spatialMode === 'binaural' ? 'binaural' : 'stereo';
    const spatialBtns = SPATIAL_AUDIO_MODES.map(
        (sm) => `<button type="button" class="cx-chip" data-cx="spatial-mode:${sm.id}" aria-pressed="${spatialMode === sm.id}">${escapeHtml(sm.label)}</button>`,
    ).join('');
    const customT30 = Number.isFinite(ac.customT30Sec) ? ac.customT30Sec : 1.25;
    const presetBtns = ACOUSTIC_TARGET_PRESETS.map(
        (pr) => `<button type="button" class="cx-chip" data-cx="acoustic-target:${pr.id}" aria-pressed="${ac.targetPreset === pr.id}" title="${escapeHtml(pr.description)}">${escapeHtml(pr.label)}</button>`,
    ).join('');
    const tr = ac.tuningResult;
    const tuningSummary = tr
        ? `<div class="cx-delta-box" role="status">
      <strong>${escapeHtml(tr.label || 'Acoustic Target')} (${fmt(tr.before?.t30Sec, ' s')} → ${fmt(tr.after?.t30Sec, ' s')})</strong>
      <div class="cx-delta-grid">
        <span>Slats: ${fmt(tr.parameters?.timberSlatOpenFraction)}</span>
        <span>Screens: ${fmt(tr.parameters?.acousticScreenOpenFraction)}</span>
        <span>Gravel: ${fmt(tr.parameters?.courtGravelRatio)}</span>
        <span>Lantern: ${Number.isFinite(tr.parameters?.lanternHeightDelta) ? `${tr.parameters.lanternHeightDelta >= 0 ? '+' : ''}${(tr.parameters.lanternHeightDelta * 100).toFixed(1)}%` : '—'}</span>
      </div>
    </div>`
        : '';

    return `<aside class="cx-drawer cx-acoustics-panel" aria-label="Acoustics Audition">
  <div class="cx-drawer-head">
    <h2>Acoustics</h2>
    <button type="button" class="cx-btn-ghost" data-cx="close-drawer">Close</button>
  </div>
  <div class="cx-transport-row">
    <button type="button" class="cx-btn-primary" data-cx="audio-toggle" aria-pressed="${p.playing}">${p.playing ? 'Pause' : 'Play'}</button>
    <label class="cx-seek-wrap">
      <span class="cx-sr-only">Playback position in seconds</span>
      <input type="range" min="0" max="${Math.max(1, p.durationSec)}" step="0.1" value="${p.timeSec}" data-cx-seek="true" />
    </label>
    <span class="cx-time-readout">${formatTimeSec(p.timeSec)} / ${formatTimeSec(p.durationSec)}</span>
  </div>
  <p class="cx-panel-note" data-cx-backend>Select a source and press Play. Score imports shape the hall. The Bach reference is a separate audition.</p>
  <fieldset><legend>Audition Source (manual start only)</legend><div class="cx-chip-row">${sourceBtns}</div></fieldset>
  <dl class="cx-metrics-grid">
    <div><dt>Acoustic Cell</dt><dd>${escapeHtml(cellLabel)}</dd></div>
    <div><dt>EDT</dt><dd>${fmt(edt, ' s')}</dd></div>
    <div><dt>T30</dt><dd>${fmt(t30, ' s')}</dd></div>
    <div><dt>C80</dt><dd>${fmt(c80, ' dB')}</dd></div>
    <div><dt>Early Arrival</dt><dd>${fmt(earlyMs, ' ms')}</dd></div>
    <div><dt>Direct Visibility</dt><dd>${m.directVisible === true ? 'Clear' : m.directVisible === false ? 'Occluded' : '—'}</dd></div>
  </dl>
  <details class="cx-disclosure" ${spatialMode === 'binaural' ? 'open' : ''}>
    <summary>Spatial Output (Headphones / Binaural)</summary>
    <div class="cx-tech-grid">
      <div class="cx-chip-row">${spatialBtns}</div>
      <p class="cx-panel-note">Stereo is the default. Headphones (Binaural) encodes early taps and room returns into 1st-Order Ambisonics (W, Y, Z, X) rotated with your view via Woodworth ITD and Brown-Duda ILD.</p>
    </div>
  </details>
  <details class="cx-disclosure" ${ac.targetPreset || ac.tuningResult ? 'open' : ''}>
    <summary>Acoustic Target (Advanced Tuning)</summary>
    <div class="cx-tech-grid">
      <p class="cx-panel-note">Tunes 4 non-structural acoustic finishes (timber slats, screens, court gravel, ±15% lantern height) while preserving footprints and clearances.</p>
      <div class="cx-chip-row">${presetBtns}</div>
      <label class="cx-tech-row"><span>Custom T30 (${customT30.toFixed(2)} s)</span><input type="range" min="${CUSTOM_T30_BOUNDS.min}" max="${CUSTOM_T30_BOUNDS.max}" step="${CUSTOM_T30_BOUNDS.step}" value="${customT30.toFixed(2)}" data-cx-acoustic-t30="true" aria-label="Custom target T30 in seconds" /></label>
      <div class="cx-chip-row">
        <button type="button" class="cx-btn-secondary" data-cx="acoustic-target:custom" aria-pressed="${ac.targetPreset === 'custom'}">Apply Custom T30</button>
        <button type="button" class="cx-btn-ghost" data-cx="acoustic-target:reset" ${ac.targetPreset ? '' : 'disabled'}>Reset Tuning</button>
      </div>
      ${tuningSummary}
    </div>
  </details>
  <details class="cx-disclosure" ${ac.dryWet === 'dry' || ac.returnCutSealed || ac.poseA || ac.poseB ? 'open' : ''}>
    <summary>Level-Matched Comparison (A/B)</summary>
    <div class="cx-tech-grid">
      <p class="cx-panel-note">Dry and room levels track average power within ±12 dB. Short sounds can differ.</p>
      <div class="cx-chip-row">
        <button type="button" class="cx-chip" data-cx="dry-wet:dry" aria-pressed="${ac.dryWet === 'dry'}">Dry (Level-Matched)</button>
        <button type="button" class="cx-chip" data-cx="dry-wet:room" aria-pressed="${ac.dryWet === 'room'}">Room (Level-Matched)</button>
      </div>
      <div class="cx-chip-row">
        <button type="button" class="cx-chip" data-cx="pose-slot:A" aria-pressed="${ac.poseSlot === 'A'}">Pose A${ac.poseA ? ` (${escapeHtml(ac.poseA.roomName)})` : ''}</button>
        <button type="button" class="cx-chip" data-cx="pose-slot:B" aria-pressed="${ac.poseSlot === 'B'}">Pose B${ac.poseB ? ` (${escapeHtml(ac.poseB.roomName)})` : ''}</button>
        <button type="button" class="cx-btn-ghost" data-cx="capture-pose">Store current pose</button>
      </div>
      <div class="cx-chip-row">
        <button type="button" class="cx-chip" data-cx="toggle-return-cut" aria-pressed="${ac.returnCutSealed}">${ac.returnCutSealed ? 'Open Return Cut' : 'Seal Return Cut'}</button>
      </div>
    </div>
  </details>
  <p class="cx-disclaimer">${escapeHtml(ACOUSTIC_DISCLAIMER)}</p>
</aside>`;
}

export function renderSectionEditorHTML(analysis, selectedSectionId, options = {}) {
    const sections = Array.isArray(analysis?.sections) ? analysis.sections : [];
    const current = sections.find((s) => s.id === selectedSectionId) || sections[0] || null;
    const currentIdx = current ? sections.indexOf(current) : -1;
    const canJoinNext = current && !current.locked && currentIdx >= 0 && currentIdx < sections.length - 1 && !sections[currentIdx + 1]?.locked;
    const rulerSvg = renderTimeRulerSVG(analysis, {
        currentTimeSec: options.currentTimeSec ?? 0,
        selectedSectionId: current?.id ?? null,
    });

    const controls = current
        ? `<div class="cx-section-controls" data-active-section="${escapeHtml(current.id)}">
  <div class="cx-section-summary">
    <strong>${escapeHtml(current.label)}</strong>
    <span>${formatIntervalSec([current.start, current.end])} · ${escapeHtml(current.role)}</span>
  </div>
  <div class="cx-chip-row">
    <button type="button" class="cx-chip" data-cx="section-op:split" title="Split this section at the playhead (or midpoint)" ${current.locked ? 'disabled' : ''}>Split</button>
    <button type="button" class="cx-chip" data-cx="section-op:join" title="Merge this section with the following section" ${canJoinNext ? '' : 'disabled'}>Join next</button>
    <button type="button" class="cx-chip" data-cx="section-op:rename" title="Rename this musical section" ${current.locked ? 'disabled' : ''}>Rename</button>
    <button type="button" class="cx-chip" data-cx="section-op:lock" title="Lock or unlock this section against editing" aria-pressed="${Boolean(current.locked)}">${current.locked ? 'Unlock' : 'Lock'}</button>
    <button type="button" class="cx-chip" data-cx="section-op:reject" title="Exclude or restore this section in the building" aria-pressed="${Boolean(current.rejected)}" ${current.locked ? 'disabled' : ''}>${current.rejected ? 'Restore' : 'Reject'}</button>
  </div>
</div>`
        : '<p class="cx-empty-note">No musical sections detected for this input.</p>';

    return `<aside class="cx-drawer cx-sections-panel" aria-label="Time Ruler and Sections">
  <div class="cx-drawer-head">
    <h2>Time &amp; Sections</h2>
    <button type="button" class="cx-btn-ghost" data-cx="close-drawer">Close</button>
  </div>
  <p class="cx-panel-note">Click a bar on the ruler to jump, or adjust musical section boundaries to reshape the hall.</p>
  ${rulerSvg}
  ${current ? `<label class="cx-section-jump">Jump to a section
    <select data-cx-section>${sections.map(s =>
        `<option value="${escapeHtml(s.id)}" ${s === current ? 'selected' : ''}>${escapeHtml(s.label)} · ${formatTimeSec(s.start)}</option>`).join('')}</select>
  </label>` : ''}
  ${controls}
</aside>`;
}

export function renderCymaticsDrawerHTML(state, recipe = null) {
    const cym = {
        ...DEFAULT_CYMATIC_STATE,
        jumpToSite: true,
        toneAudition: false,
        alignment: null,
        ...(state?.cymatics || {}),
    };
    const isPolar = cym.geometry === 'polar';
    const activePreset = cym.presetId ? CYMATIC_SITE_PRESETS.find((p) => p.id === cym.presetId) || null : null;
    const presetChips = CYMATIC_SITE_PRESETS.map(
        (p) =>
            `<button type="button" class="cx-chip" data-cx="cymatics-preset:${escapeHtml(p.id)}" aria-pressed="${cym.presetId === p.id}" title="${escapeHtml(p.description)}">${escapeHtml(p.title)}</button>`,
    ).join('');
    const plateInf = clamp(Number(recipe?.rules?.plateInfluence) || 0, 0, 1);
    const platePct = Math.round(plateInf * 100);
    const alignmentHtml = cym.alignment
        ? `<div class="cx-delta-box" role="status" data-cx-cymatic-alignment>
      <strong>${Number(cym.alignment.alignmentPct || 0).toFixed(0)}% structural node alignment</strong>
      <span> (${cym.alignment.alignedCount ?? 0}/${cym.alignment.totalEvaluated ?? 0} piers &amp; walls sit on standing-wave nodes)</span>
    </div>`
        : '';

    return `<aside class="cx-drawer cx-cymatics-panel" aria-label="Cymatics Laboratory">
  <div class="cx-drawer-head">
    <h2>Cymatics Lab</h2>
    <button type="button" class="cx-btn-ghost" data-cx="close-drawer">Close</button>
  </div>
  <div class="cx-chip-row">
    <button type="button" class="cx-btn-primary" data-cx="cymatics:toggle" aria-pressed="${Boolean(cym.enabled)}">${cym.enabled ? 'Disable Cymatics' : 'Enable Living Cymatics'}</button>
    <button type="button" class="cx-btn-secondary" data-cx="cymatics:tone-toggle" aria-pressed="${Boolean(cym.toneAudition)}">${cym.toneAudition ? 'Stop Tone' : `Audition ${Math.round(cym.hz)} Hz`}</button>
  </div>
  <fieldset><legend>Ancient Site &amp; Cathedral Demonstrations</legend>
    <label class="cx-check-row"><input type="checkbox" data-cx-cymatic-check="jumpToSite" ${cym.jumpToSite ? 'checked' : ''} /><span>Switch building to historical site on preset click</span></label>
    <div class="cx-chip-row">${presetChips}</div>
    ${activePreset ? `<p class="cx-panel-note" data-cx-cymatic-preset-note>${escapeHtml(activePreset.description)}</p>` : ''}
  </fieldset>
  <fieldset><legend>Standing-Wave Eigenmode</legend>
    <div class="cx-chip-row">
      <button type="button" class="cx-chip" data-cx="cymatics:geom:rectangular" aria-pressed="${!isPolar}">Rectangular (Chladni Hall)</button>
      <button type="button" class="cx-chip" data-cx="cymatics:geom:polar" aria-pressed="${isPolar}">Polar (Dome / Rose Bessel)</button>
    </div>
    <label class="cx-tech-row">
      <span data-cx-cymatic-hz-readout>${Math.round(cym.hz)} Hz · mode (${cym.m}, ${cym.n})</span>
      <input type="range" min="60" max="880" step="1" value="${Math.round(cym.hz)}" data-cx-cymatic="hz" aria-label="Cymatic drive frequency in hertz" />
    </label>
    <div class="cx-mode-steppers">
      <div class="cx-stepper-group" role="group" aria-label="Mode index m">
        <span class="cx-stepper-label">m</span>
        <button type="button" class="cx-chip cx-step-btn" data-cx="cymatics:m-dec" aria-label="Decrease m (-)" ${cym.m <= 0 ? 'disabled' : ''}>-</button>
        <span class="cx-stepper-val" data-cx-cymatic-m>${cym.m}</span>
        <button type="button" class="cx-chip cx-step-btn" data-cx="cymatics:m-inc" aria-label="Increase m (+)" ${cym.m >= 8 ? 'disabled' : ''}>+</button>
      </div>
      <div class="cx-stepper-group" role="group" aria-label="Mode index n or k">
        <span class="cx-stepper-label">${isPolar ? 'k' : 'n'}</span>
        <button type="button" class="cx-chip cx-step-btn" data-cx="cymatics:n-dec" aria-label="Decrease ${isPolar ? 'k' : 'n'} (-)" ${cym.n <= 1 ? 'disabled' : ''}>-</button>
        <span class="cx-stepper-val" data-cx-cymatic-n>${cym.n}</span>
        <button type="button" class="cx-chip cx-step-btn" data-cx="cymatics:n-inc" aria-label="Increase ${isPolar ? 'k' : 'n'} (+)" ${cym.n >= 8 ? 'disabled' : ''}>+</button>
      </div>
      <button type="button" class="cx-chip" data-cx="cymatics:parity" aria-pressed="${cym.parity >= 0}" ${isPolar ? 'disabled' : ''}>${cym.parity >= 0 ? 'Symmetric' : 'Antisymmetric'}</button>
    </div>
    <label class="cx-check-row"><input type="checkbox" data-cx-cymatic-check="syncAudio" ${cym.syncAudio ? 'checked' : ''} /><span>Lock mode to playing music</span></label>
  </fieldset>
  <fieldset><legend>Architectural Demonstrations</legend>
    <label class="cx-check-row"><input type="checkbox" data-cx-cymatic-check="sandEnabled" ${cym.sandEnabled ? 'checked' : ''} /><span>Cymatic Sand Grains (Floor Nodal Ridges)</span></label>
    <label class="cx-check-row"><input type="checkbox" data-cx-cymatic-check="reliefEnabled" ${cym.reliefEnabled ? 'checked' : ''} /><span>Stone Nodal Relief &amp; Gilded Nodes</span></label>
    <label class="cx-check-row"><input type="checkbox" data-cx-cymatic-check="alignmentEnabled" ${cym.alignmentEnabled ? 'checked' : ''} /><span>Nodal-to-Architecture Alignment Overlay</span></label>
    <label class="cx-check-row"><input type="checkbox" data-cx-cymatic-check="faradayWater" ${cym.faradayWater ? 'checked' : ''} /><span>Faraday Water Basin Caustics</span></label>
    <label class="cx-tech-row">
      <span data-cx-cymatic-relief-readout>Relief Depth (${Number(cym.reliefDepth).toFixed(1)}×)</span>
      <input type="range" min="0.2" max="2.2" step="0.1" value="${Number(cym.reliefDepth).toFixed(1)}" data-cx-cymatic="reliefDepth" aria-label="Cymatic stone relief depth" />
    </label>
    <label class="cx-tech-row">
      <span data-cx-plate-influence-readout>Architectural Carving (${platePct}%)</span>
      <input type="range" min="0" max="1" step="0.05" value="${plateInf}" data-cx-rule="plateInfluence" aria-label="Architectural plate carving influence" />
    </label>
    ${alignmentHtml}
  </fieldset>
</aside>`;
}

export function renderPrint3dDrawerHTML(state) {
    const p3 = { ...DEFAULT_PRINT3D_STATE, ...(state?.print3d || {}) };
    const cym = { ...DEFAULT_CYMATIC_STATE, ...(state?.cymatics || {}) };
    const printerOptions = PRINTER_PRESETS.map(
        (pr) =>
            `<option value="${escapeHtml(pr.id)}" ${p3.printerId === pr.id ? 'selected' : ''}>${escapeHtml(pr.name)} · ${pr.bedXMm} × ${pr.bedYMm} × ${pr.bedZMm} mm</option>`,
    ).join('');
    const scaleOptions = PRINT_SCALE_OPTIONS.map((opt) => {
        const isAuto = opt === 'auto';
        const selected = isAuto ? p3.scale === 'auto' : Number(p3.scale) === opt;
        return `<option value="${escapeHtml(String(opt))}" ${selected ? 'selected' : ''}>${isAuto ? 'Auto-Fit to Bed' : `1:${opt}`}</option>`;
    }).join('');
    const isSectional = p3.mode !== 'single-piece';
    const pf = p3.preflight;
    const preflightHtml = pf
        ? `<div class="cx-preflight-card" data-cx-print3d-preflight role="status">
      <div class="cx-preflight-head">
        <strong>Printability Preflight</strong>
        <span class="cx-fit-badge" data-fits="${pf.fitsBed ? 'true' : 'false'}">${pf.fitsBed ? 'Fits build plate' : 'Exceeds bed — use Auto-Fit'}</span>
      </div>
      <dl class="cx-metrics-grid">
        <div><dt>Footprint</dt><dd>${Number(pf.widthMm || 0).toFixed(1)} × ${Number(pf.depthMm || 0).toFixed(1)} × ${Number(pf.heightMm || 0).toFixed(1)} mm</dd></div>
        <div><dt>Scale</dt><dd>1:${Math.round(Number(pf.effectiveScale) || 100)}</dd></div>
        <div><dt>Openings</dt><dd>${pf.carvedOpenings ?? 0}</dd></div>
        <div><dt>Min Wall</dt><dd>&gt;= ${Number(pf.minWallMm ?? p3.minWallMm ?? 1.2).toFixed(1)} mm</dd></div>
        <div><dt>Volume</dt><dd>${Number(pf.signedVolumeCm3 || 0).toFixed(1)} cm³</dd></div>
        <div><dt>${pf.printer?.process === 'SLA' ? 'Est. Resin' : 'Est. Filament'}</dt><dd>${Number(pf.estimatedGrams || 0).toFixed(1)} g</dd></div>
      </dl>
    </div>`
        : `<div class="cx-preflight-card" data-cx-print3d-preflight role="status">
      <p class="cx-panel-note">Calculating build-plate fit…</p>
      <button type="button" class="cx-btn-ghost" data-cx="print3d:refresh">Refresh</button>
    </div>`;

    return `<aside class="cx-drawer cx-print3d-panel" aria-label="3D Print Studio">
  <div class="cx-drawer-head">
    <h2>3D Print Studio</h2>
    <button type="button" class="cx-btn-ghost" data-cx="close-drawer">Close</button>
  </div>
  <fieldset><legend>Printer &amp; Scale</legend>
    <label class="cx-tech-row"><span>Build Plate</span><select data-cx-print3d="printerId" aria-label="3D printer build plate">${printerOptions}</select></label>
    <label class="cx-tech-row"><span>Print Scale</span><select data-cx-print3d="scale" aria-label="3D print architectural scale">${scaleOptions}</select></label>
    <div class="cx-chip-row">
      <button type="button" class="cx-chip" data-cx="print3d:mode:sectional" aria-pressed="${isSectional}">Sectional (Lift-Off Roof)</button>
      <button type="button" class="cx-chip" data-cx="print3d:mode:single-piece" aria-pressed="${!isSectional}">Single-Piece Unified</button>
    </div>
  </fieldset>
  <fieldset><legend>Print Geometry Options</legend>
    <label class="cx-check-row"><input type="checkbox" data-cx-print3d-check="carveOpenings" ${p3.carveOpenings ? 'checked' : ''} /><span>Carve Watertight Openings (Colonnades, Doors, Windows)</span></label>
    <label class="cx-check-row"><input type="checkbox" data-cx-print3d-check="registrationPins" ${p3.registrationPins ? 'checked' : ''} ${isSectional ? '' : 'disabled'} /><span>Snap-Fit Roof Alignment Pins</span></label>
    <label class="cx-check-row"><input type="checkbox" data-cx-print3d-check="embossCymaticRelief" ${p3.embossCymaticRelief ? 'checked' : ''} /><span>Emboss Active Cymatic Pattern onto Floor</span></label>
  </fieldset>
  ${preflightHtml}
  <fieldset><legend>Download Building Files</legend>
    <button type="button" class="cx-btn-primary" data-cx="print3d-export:3mf">Download .3MF (Multi-Part Slicer Ready)</button>
    <div class="cx-export-grid">
      ${isSectional ? `<button type="button" class="cx-btn-secondary" data-cx="print3d-export:stl-body">Body .STL</button><button type="button" class="cx-btn-secondary" data-cx="print3d-export:stl-roof">Roof Lid .STL</button>` : ''}
      <button type="button" class="cx-btn-secondary" data-cx="print3d-export:stl-single">Single-Piece .STL</button>
      <button type="button" class="cx-btn-secondary" data-cx="print3d-export:obj">Wavefront .OBJ (mm)</button>
      <button type="button" class="cx-btn-secondary" data-cx="print3d-export:svg">Laser-Cut .SVG</button>
    </div>
  </fieldset>
  <fieldset><legend>Standalone Cymatic Plaque</legend>
    <p class="cx-panel-note">120 mm tactile standing-wave plaque matching the active ${cym.geometry === 'polar' ? 'Polar Bessel' : 'Chladni'} mode (${cym.m}, ${cym.n}) at ${Math.round(cym.hz)} Hz.</p>
    <div class="cx-chip-row">
      <button type="button" class="cx-btn-secondary" data-cx="print3d-export:plaque-stl">Cymatic Plaque .STL</button>
      <button type="button" class="cx-btn-secondary" data-cx="print3d-export:plaque-3mf">Cymatic Plaque .3MF</button>
    </div>
  </fieldset>
  ${p3.lastExportNote ? `<p class="cx-panel-note cx-print3d-status" role="status" data-cx-print3d-status>${escapeHtml(p3.lastExportNote)}</p>` : ''}
</aside>`;
}
