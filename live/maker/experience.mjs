// @ts-check
// Modular UI & Interactive Spatial-Exploration Shell for Cantus (cantus/architecture/2).
// Pure ESM: all state controllers, explanation/delta engines, and HTML/SVG renderers
// run cleanly in Node.js (for unit tests) and in the browser (via ExperienceShell).
// Zero composer/piece hardcoding; reads MusicalAnalysis, Recipe, and BuildingModel directly.

import { removeCuratorOverride, WATER_MODES } from './schema.mjs';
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
    resolveCymaticModeFromHz,
    PRINTER_PRESETS,
    PRINT_SCALE_OPTIONS,
    DEFAULT_PRINT3D_STATE,
    ENVIRONMENT_PRESETS,
    DEFAULT_ENVIRONMENT_ID,
    REPRESENTATION_PALETTES,
    DEFAULT_REPRESENTATION_ID,
    ACOUSTIC_DISCLAIMER,
    PROPOSAL_CATALOG,
    RULE_META,
    MISSING_ITEM_LABELS,
    KEYBOARD_SHORTCUTS,
    escapeHtml,
    shortRevisionId,
    formatTimeSec,
    formatIntervalSec,
    formatConfidence,
    parseRuleKeyFromOffSwitch,
    formatCoords,
    defaultEntrancePose,
    findRoomAtPoint,
} from './experience/shared.mjs';
import {
    createExperienceState,
    reduceExperienceState,
    handleKeyCommand,
    formatProvenanceBanner,
    formatErrorBanner,
} from './experience/shortcuts.mjs';
import {
    resolveEntity,
    findEarlierOccurrence,
    explainEntity,
    computeRuleDelta,
    compareWithoutRule,
    toggleCuratorPin,
    dispatchSectionEdit,
} from './experience/inspector.mjs';
import {
    renderTimeRulerSVG,
    computePlanProjection,
    planSvgPointToWorld,
    renderMiniPlanSVG,
    renderDevelopedSectionSVG,
} from './experience/mini-plan.mjs';
import {
    renderBannerHTML,
    renderAutosaveBannerHTML,
    renderNewcomerEntryHTML,
    renderHudHTML,
    renderInspectorPanelHTML,
    renderViewLightingPanelHTML,
    renderStillCaptureOverlayHTML,
    renderAcousticsDrawerHTML,
    renderSectionEditorHTML,
    renderCymaticsDrawerHTML,
    renderPrint3dDrawerHTML,
} from './experience/drawers.mjs';
import {
    detectLocalStorage,
    buildAutosaveSnapshot,
    readAutosaveEnabled,
    writeAutosaveEnabled,
    loadAutosave,
    saveAutosave,
    deleteAutosave,
    createAutosaveState,
} from './experience/autosave.mjs';
import {
    WALKTHROUGH_STEPS,
    buildStopStory,
    renderControlHintPillHTML,
    renderWalkthroughCardHTML,
    renderStoryCardHTML,
} from './experience/walkthrough.mjs';
import { formatRoomNarration, createAriaNarrator } from './experience/aria-narrator.mjs';

export {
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
    resolveCymaticModeFromHz,
    PRINTER_PRESETS,
    PRINT_SCALE_OPTIONS,
    DEFAULT_PRINT3D_STATE,
    ENVIRONMENT_PRESETS,
    DEFAULT_ENVIRONMENT_ID,
    REPRESENTATION_PALETTES,
    DEFAULT_REPRESENTATION_ID,
    ACOUSTIC_DISCLAIMER,
    PROPOSAL_CATALOG,
    RULE_META,
    MISSING_ITEM_LABELS,
    KEYBOARD_SHORTCUTS,
    escapeHtml,
    shortRevisionId,
    formatTimeSec,
    formatIntervalSec,
    formatConfidence,
    parseRuleKeyFromOffSwitch,
    formatCoords,
    defaultEntrancePose,
    findRoomAtPoint,
    createExperienceState,
    reduceExperienceState,
    handleKeyCommand,
    formatProvenanceBanner,
    formatErrorBanner,
    resolveEntity,
    findEarlierOccurrence,
    explainEntity,
    computeRuleDelta,
    compareWithoutRule,
    toggleCuratorPin,
    dispatchSectionEdit,
    renderTimeRulerSVG,
    computePlanProjection,
    planSvgPointToWorld,
    renderMiniPlanSVG,
    renderDevelopedSectionSVG,
    renderBannerHTML,
    renderAutosaveBannerHTML,
    renderNewcomerEntryHTML,
    renderHudHTML,
    renderInspectorPanelHTML,
    renderViewLightingPanelHTML,
    renderStillCaptureOverlayHTML,
    renderAcousticsDrawerHTML,
    renderSectionEditorHTML,
    renderCymaticsDrawerHTML,
    renderPrint3dDrawerHTML,
    WALKTHROUGH_STEPS,
    buildStopStory,
    renderControlHintPillHTML,
    renderWalkthroughCardHTML,
    renderStoryCardHTML,
    formatRoomNarration,
    createAriaNarrator,
};

// ============================================================================
// BROWSER DOM SHELL CONTROLLER (FOR @integrate)
// ============================================================================

export class ExperienceShell {
    constructor(container, callbacks = {}) {
        this.container = container;
        this.callbacks = callbacks;
        this.model = null;
        this.ghostModel = null;
        this.analysis = null;
        this.recipe = null;
        this.plate = null;
        this.stops = [];
        this.hasRecording = false;
        this.lastDrawer = null;
        this._nearestStopIdx = 0;
        this._entranceOrigin = null;
        const reducedMotion =
            typeof window !== 'undefined' &&
            typeof window.matchMedia === 'function' &&
            window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        this._storageProbe =
            typeof window !== 'undefined' ? detectLocalStorage(window) : { available: false, storage: null, reason: null };
        this._savedAutosave = this._storageProbe.available ? loadAutosave(this._storageProbe.storage) : null;
        const autosaveEnabled = this._storageProbe.available ? readAutosaveEnabled(this._storageProbe.storage) : false;
        this.state = createExperienceState({
            reducedMotion,
            autosave: createAutosaveState(this._storageProbe, this._savedAutosave, autosaveEnabled),
        });
        this.narrator = createAriaNarrator({ muted: this.state.view.ariaNarrationMuted });
        if (typeof document !== 'undefined' && document.body) {
            this.narrator.attach(document.body);
        }
        this._boundClick = (e) => this._onClick(e);
        this._boundChange = (e) => this._onChange(e);
        this._boundInput = (e) => {
            if (e.target.dataset?.cxSeek) this.callbacks.onPreview?.(e.target.valueAsNumber / Number(e.target.max));
            else if (e.target.dataset?.cxAcousticT30) {
                const val = Number(e.target.value);
                if (Number.isFinite(val)) {
                    this.state = reduceExperienceState(this.state, { type: 'SET_ACOUSTICS', patch: { customT30Sec: val } }, { model: this.model });
                    const label = e.target.closest('label')?.querySelector('span');
                    if (label) label.textContent = `Custom T30 (${this.state.acoustics.customT30Sec.toFixed(2)} s)`;
                }
            } else if (e.target.dataset?.cxSolar) {
                const field = e.target.dataset.cxSolar;
                const val = Number(e.target.value);
                if (Number.isFinite(val)) {
                    const nextSc = { ...(this.state.view.solarClock || DEFAULT_SOLAR_CLOCK), [field]: val, enabled: true };
                    this.state = reduceExperienceState(
                        this.state,
                        { type: 'SET_VIEW', patch: { solarClock: nextSc, solarClockExpanded: true } },
                        { model: this.model },
                    );
                    const sc = this.state.view.solarClock;
                    const label = e.target.closest('label')?.querySelector('span');
                    if (label) {
                        if (field === 'latitudeDeg') label.textContent = `Latitude (${sc.latitudeDeg >= 0 ? '+' : ''}${Math.round(sc.latitudeDeg)}°)`;
                        else if (field === 'dayOfYear') label.textContent = `Day (${Math.round(sc.dayOfYear)} · ${formatDayOfYear(sc.dayOfYear)})`;
                        else if (field === 'solarHour') label.textContent = `Solar Hour (${formatSolarHour(sc.solarHour)})`;
                    }
                    const toggleEl = this.container?.querySelector('[data-cx-solar-toggle]');
                    if (toggleEl) /** @type {HTMLInputElement} */ (toggleEl).checked = true;
                    const readout = this.container?.querySelector('[data-cx-solar-readout]');
                    if (readout) {
                        const pos = computeSolarPosition(sc.latitudeDeg, sc.dayOfYear, sc.solarHour);
                        readout.textContent = `Azimuth ${pos.azimuthDeg.toFixed(1)}° · Altitude ${pos.altitudeDeg.toFixed(1)}° · Sunrise ${formatSolarHour(pos.sunriseHour)} · Sunset ${formatSolarHour(pos.sunsetHour)}`;
                    }
                    this.callbacks.onViewChange?.(this.state.view);
                }
            } else if (e.target.dataset?.cxCymatic === 'hz') {
                const val = Number(e.target.value);
                if (Number.isFinite(val)) {
                    const resolved = resolveCymaticModeFromHz(val, {
                        geometry: this.state.cymatics.geometry,
                        parity: this.state.cymatics.parity,
                    });
                    this.state = reduceExperienceState(
                        this.state,
                        {
                            type: 'SET_CYMATICS',
                            patch: {
                                hz: val,
                                m: resolved.m,
                                n: resolved.n,
                                enabled: true,
                                syncAudio: false,
                                presetId: null,
                            },
                        },
                        { model: this.model },
                    );
                    const c = this.state.cymatics;
                    const readout = this.container?.querySelector('[data-cx-cymatic-hz-readout]');
                    if (readout) readout.textContent = `${Math.round(c.hz)} Hz · mode (${c.m}, ${c.n})`;
                    const mEl = this.container?.querySelector('[data-cx-cymatic-m]');
                    if (mEl) mEl.textContent = String(c.m);
                    const nEl = this.container?.querySelector('[data-cx-cymatic-n]');
                    if (nEl) nEl.textContent = String(c.n);
                    const toneBtn = this.container?.querySelector('[data-cx="cymatics:tone-toggle"]');
                    if (toneBtn && !c.toneAudition) toneBtn.textContent = `Audition ${Math.round(c.hz)} Hz`;
                    const toggleBtn = this.container?.querySelector('[data-cx="cymatics:toggle"]');
                    if (toggleBtn) {
                        toggleBtn.setAttribute('aria-pressed', 'true');
                        toggleBtn.textContent = 'Disable Cymatics';
                    }
                    const syncEl = /** @type {HTMLInputElement | null} */ (this.container?.querySelector('[data-cx-cymatic-check="syncAudio"]'));
                    if (syncEl) syncEl.checked = false;
                    this.callbacks.onCymaticsChange?.(this.state.cymatics);
                }
            } else if (e.target.dataset?.cxCymatic === 'reliefDepth') {
                const val = Number(e.target.value);
                if (Number.isFinite(val)) {
                    this.state = reduceExperienceState(
                        this.state,
                        { type: 'SET_CYMATICS', patch: { reliefDepth: val } },
                        { model: this.model },
                    );
                    const readout = this.container?.querySelector('[data-cx-cymatic-relief-readout]');
                    if (readout) readout.textContent = `Relief Depth (${this.state.cymatics.reliefDepth.toFixed(1)}×)`;
                    this.callbacks.onCymaticsChange?.(this.state.cymatics);
                }
            } else if (e.target.dataset?.cxRule === 'plateInfluence') {
                const val = Number(e.target.value);
                if (Number.isFinite(val)) {
                    const readout = this.container?.querySelector('[data-cx-plate-influence-readout]');
                    if (readout) readout.textContent = `Architectural Carving (${Math.round(Math.min(1, Math.max(0, val)) * 100)}%)`;
                }
            }
        };
        this._boundKeyDown = (e) => this._onKeyDown(e);
        this._boundToggle = (e) => this._onMenuToggle(e);
        this._boundDocClick = (e) => this._onDocumentClick(e);
        if (this.container) {
            this.container.addEventListener('click', this._boundClick);
            this.container.addEventListener('change', this._boundChange);
            this.container.addEventListener('input', this._boundInput);
            this.container.addEventListener('toggle', this._boundToggle, true);
        }
        if (typeof window !== 'undefined') {
            window.addEventListener('keydown', this._boundKeyDown);
        }
        if (typeof document !== 'undefined') {
            document.addEventListener('click', this._boundDocClick);
        }
    }

    destroy() {
        if (this.container) {
            this.container.removeEventListener('click', this._boundClick);
            this.container.removeEventListener('change', this._boundChange);
            this.container.removeEventListener('input', this._boundInput);
            this.container.removeEventListener('toggle', this._boundToggle, true);
        }
        if (typeof window !== 'undefined') {
            window.removeEventListener('keydown', this._boundKeyDown);
        }
        if (typeof document !== 'undefined') {
            document.removeEventListener('click', this._boundDocClick);
        }
        this.narrator?.destroy();
    }

    _hudMenus() {
        if (!this.container) return [];
        return Array.from(
            this.container.querySelectorAll('details.cx-move-menu, details.cx-export-menu, details.cx-autosave-menu'),
        );
    }

    _closeHudMenus(except = null) {
        for (const menu of this._hudMenus()) {
            if (menu !== except && menu.open) menu.removeAttribute('open');
        }
    }

    _onMenuToggle(e) {
        const target = e.target;
        if (!target || typeof target.matches !== 'function') return;
        if (!target.matches('details.cx-move-menu, details.cx-export-menu, details.cx-autosave-menu')) return;
        if (!target.open) return;
        this._closeHudMenus(target);
        if (this.state.activeDrawer) {
            const cls = target.classList.contains('cx-move-menu')
                ? '.cx-move-menu'
                : target.classList.contains('cx-export-menu')
                  ? '.cx-export-menu'
                  : '.cx-autosave-menu';
            this.dispatch({ type: 'CLOSE_DRAWER' });
            const reopened = this.container?.querySelector(`details${cls}`);
            if (reopened) reopened.setAttribute('open', '');
        }
    }

    _onDocumentClick(e) {
        if (!this.container) return;
        const target = e.target;
        const openMenus = this._hudMenus().filter((m) => m.open);
        if (!openMenus.length) return;
        const insideOpenMenu = openMenus.some((m) => target && m.contains(target));
        if (!insideOpenMenu) {
            this._closeHudMenus();
        }
    }

    sync({ model, ghostModel, analysis, recipe, plate, sourceTitle, revisionId, provenance, project, hasPreviousRevision, previousRevisionId }) {
        this.model = model ?? this.model;
        if (ghostModel !== undefined) this.ghostModel = ghostModel;
        this.analysis = analysis ?? this.analysis;
        this.recipe = recipe ?? this.recipe;
        this.plate = plate ?? this.plate;
        this._entranceOrigin = null;
        this._nearestStopIdx = 0;
        this.dispatch({
            type: 'SYNC_PROJECT',
            model: this.model,
            analysis: this.analysis,
            sourceTitle,
            revisionId,
            provenance,
            project,
            hasPreviousRevision,
            previousRevisionId,
        });
    }

    setGhostModel(ghostModel) {
        this.ghostModel = ghostModel || null;
        if (!this.container) return;
        const svgs = this.container.querySelector('.cx-minimap-svgs');
        if (svgs && this.model) {
            svgs.innerHTML =
                renderMiniPlanSVG(this.model, this.state.pose, {
                    selectedEntityId: this.state.selectedEntity?.id,
                    highlightedIds: this.state.highlightedFamily?.familyIds,
                    walkTarget: this.state.walkTarget,
                    ghostModel: this.ghostModel,
                    ghostMode: this.state.ghostCompare?.mode,
                }) + renderDevelopedSectionSVG(this.model, this.state.pose);
        }
    }

    dispatch(action) {
        const old = this.state;
        this.state = reduceExperienceState(old, action, { model: this.model });
        if (
            this.narrator &&
            this.model &&
            (action.type === 'SET_POSE' ||
                action.type === 'MOVE_POSE' ||
                action.type === 'UNDO_MOVE' ||
                action.type === 'RETURN_TO_ENTRANCE' ||
                action.type === 'SYNC_PROJECT')
        ) {
            if (action.type === 'SYNC_PROJECT' && old.revisionId !== this.state.revisionId) {
                this.narrator.reset();
            }
            this.narrator.update({
                model: this.model,
                roomId: this.state.currentRoomId,
                metrics: this.state.acoustics?.metrics,
                daylight: this.model.daylight,
                lighting: this.state.view?.lighting,
            });
        }
        if (!this.container) return this.state;
        // A moving listener must not tear down a slider, a focused button or a
        // scrolled drawer. Only the plan, room and numerical fields change.
        if (action.type === 'SET_POSE') {
            const p = old.pose, q = this.state.pose;
            if (!this._entranceOrigin && Number.isFinite(q?.x) && Number.isFinite(q?.z)) {
                this._entranceOrigin = { x: q.x, z: q.z };
            } else if (
                this._entranceOrigin &&
                !this.state.walkthrough?.hintDismissed &&
                Math.hypot(q.x - this._entranceOrigin.x, q.z - this._entranceOrigin.z) > 0.35
            ) {
                this.state = reduceExperienceState(this.state, { type: 'TOUR_DISMISS_HINT' }, { model: this.model });
                this.container.querySelector('[data-cx-hint-pill]')?.remove();
            }
            const room = this.container.querySelector('[data-cx-field="room-name"]');
            if (room && room.textContent !== this.state.currentRoomName) room.title = room.textContent = this.state.currentRoomName;
            if (old.currentRoomId !== this.state.currentRoomId && this.state.visitMode === 'follow-piece') {
                this._syncStoryCardInPlace();
            }
            const svgs = this.container.querySelector('.cx-minimap-svgs');
            if (svgs && [p.x-q.x,p.y-q.y,p.z-q.z,p.yaw-q.yaw].some(d => Math.abs(d) > 0.00001)) {
                svgs.innerHTML = renderMiniPlanSVG(this.model, q, {
                    selectedEntityId: this.state.selectedEntity?.id,
                    highlightedIds: this.state.highlightedFamily?.familyIds,
                    walkTarget: this.state.walkTarget,
                    ghostModel: this.ghostModel,
                    ghostMode: this.state.ghostCompare?.mode,
                }) + renderDevelopedSectionSVG(this.model, q);
            }
        } else if (action.type === 'SET_ACOUSTICS' && (action.patch?.metrics || action.patch?.clapMetrics || action.patch?.auditionBay)) {
            const metrics = this.container.querySelector('.cx-metrics-grid');
            if (metrics && action.patch?.metrics && old.acoustics.metrics !== action.patch.metrics) {
                const copy = document.createElement('template');
                copy.innerHTML = renderAcousticsDrawerHTML(this.state);
                metrics.replaceChildren(...copy.content.querySelector('.cx-metrics-grid').children);
            }
            const clapEl = this.container.querySelector('[data-cx-clap-readout]');
            const clap = this.state.acoustics?.clapMetrics;
            if (clapEl) {
                if (clap) {
                    clapEl.hidden = false;
                    clapEl.textContent = `Clap EDT ${Number.isFinite(clap.edtSec) ? clap.edtSec.toFixed(2) + ' s' : '—'} · T30 ${Number.isFinite(clap.t30Sec) ? clap.t30Sec.toFixed(2) + ' s' : '—'} · C80 ${Number.isFinite(clap.c80Db) ? clap.c80Db.toFixed(1) + ' dB' : '—'}`;
                } else {
                    clapEl.hidden = true;
                    clapEl.textContent = '';
                }
            }
            const audEl = this.container.querySelector('[data-cx-audition-status]');
            const aud = this.state.acoustics?.auditionBay;
            if (audEl) {
                if (aud) {
                    audEl.hidden = false;
                    audEl.textContent = `${aud.roomName} · ${aud.sectionLabel}`;
                } else {
                    audEl.hidden = true;
                    audEl.textContent = '';
                }
            }
        } else if (
            action.type === 'SET_CYMATICS' &&
            action.patch &&
            Object.keys(action.patch).length === 1 &&
            'alignment' in action.patch &&
            this.state.cymatics.alignment &&
            this.container.querySelector('[data-cx-cymatic-alignment]')
        ) {
            const alignEl = this.container.querySelector('[data-cx-cymatic-alignment]');
            const al = this.state.cymatics.alignment;
            if (alignEl) {
                alignEl.innerHTML = `<strong>${Number(al.alignmentPct || 0).toFixed(0)}% structural node alignment</strong><span> (${al.alignedCount ?? 0}/${al.totalEvaluated ?? 0} piers &amp; walls sit on standing-wave nodes)</span>`;
            }
        } else this.render();
        if (
            action.type === 'SET_PROPOSAL' ||
            action.type === 'SET_VIEW' ||
            action.type === 'SET_CYMATICS' ||
            action.type === 'SET_VISIT_MODE'
        ) {
            this._persistAutosave();
        }
        return this.state;
    }

    _persistAutosave() {
        if (!this.state.autosave?.available || !this.state.autosave?.enabled) return false;
        if (this.state.entryVisible) return false;
        // Never overwrite a saved session before the user has recovered or dismissed it on reload.
        if (this.state.autosave.hasSaved && !this.state.autosave.recoveryDismissed) return false;
        const snap = buildAutosaveSnapshot({
            state: this.state,
            recipe: this.recipe,
            plate: this.plate,
        });
        const res = saveAutosave(this._storageProbe.storage, snap);
        if (!res.ok) {
            this._storageProbe = { available: false, storage: null, reason: res.error };
            this.state = reduceExperienceState(this.state, {
                type: 'SET_AUTOSAVE',
                patch: { available: false, enabled: false, reason: res.error, notice: res.error || 'Could not save locally.' },
            });
            this.render();
            return false;
        }
        this._savedAutosave = snap;
        this.state = reduceExperienceState(this.state, {
            type: 'SET_AUTOSAVE',
            patch: {
                hasSaved: true,
                savedAt: snap.savedAt,
                savedTitle: snap.sourceTitle,
                savedProposalId: snap.proposalId,
                notice: '',
            },
        });
        const statusEl = this.container?.querySelector('[data-cx-autosave-status]');
        if (statusEl) statusEl.textContent = 'Autosave on · Saved locally.';
        const delBtn = /** @type {HTMLButtonElement | null} */ (this.container?.querySelector('.cx-autosave-panel [data-cx="autosave:delete"]'));
        if (delBtn) delBtn.disabled = false;
        return true;
    }

    _recoverAutosave() {
        const snap = this._savedAutosave || (this._storageProbe.available ? loadAutosave(this._storageProbe.storage) : null);
        if (!snap) return false;
        this._savedAutosave = snap;
        // Freeze autosave during callback fanout so defaults cannot overwrite snap mid-restore.
        this.state = reduceExperienceState(this.state, {
            type: 'SET_AUTOSAVE',
            patch: { recoveryDismissed: true, notice: 'Recovered saved session.' },
        });
        const prevEnabled = this.state.autosave.enabled;
        if (prevEnabled) {
            this.state = reduceExperienceState(this.state, {
                type: 'SET_AUTOSAVE',
                patch: { enabled: false },
            });
        }
        try {
            if (this.callbacks.onRestoreAutosave) {
                this.callbacks.onRestoreAutosave(snap);
            } else {
                if (snap.proposalId && snap.proposalId !== this.state.proposalId) {
                    this.dispatch({ type: 'SET_PROPOSAL', proposalId: snap.proposalId });
                    this.callbacks.onProposalChange?.(snap.proposalId);
                }
                if (snap.recipe) {
                    this.recipe = structuredClone(snap.recipe);
                    this.callbacks.onRecipeChange?.(this.recipe);
                }
                if (snap.view) {
                    this.dispatch({ type: 'SET_VIEW', patch: snap.view });
                    this.callbacks.onViewChange?.(this.state.view);
                }
                if (snap.cymatics) {
                    this.dispatch({ type: 'SET_CYMATICS', patch: snap.cymatics });
                    this.callbacks.onCymaticsChange?.(this.state.cymatics);
                }
                if (snap.visitMode) {
                    this.dispatch({ type: 'SET_VISIT_MODE', mode: snap.visitMode });
                    this.callbacks.onVisitModeChange?.(snap.visitMode);
                }
                if (snap.pose) {
                    this.dispatch({ type: 'MOVE_POSE', pose: snap.pose, recordHistory: false });
                    this.callbacks.onCameraAction?.('return-entrance', snap.pose);
                }
            }
        } finally {
            if (prevEnabled && this._storageProbe.available) {
                this.state = reduceExperienceState(this.state, {
                    type: 'SET_AUTOSAVE',
                    patch: { enabled: true },
                });
            }
        }
        this.render();
        return true;
    }

    _deleteAutosave() {
        if (this._storageProbe.available) {
            deleteAutosave(this._storageProbe.storage);
        }
        this._savedAutosave = null;
        this.state = reduceExperienceState(this.state, {
            type: 'SET_AUTOSAVE',
            patch: {
                enabled: false,
                hasSaved: false,
                savedAt: null,
                savedTitle: '',
                savedProposalId: '',
                recoveryDismissed: true,
                notice: 'Saved session deleted from this device.',
            },
        });
        this.render();
    }

    _currentStory() {
        if (!this.model) return null;
        return buildStopStory({
            model: this.model,
            analysis: this.analysis,
            recipe: this.recipe,
            stops: this.stops,
            stopIndex: this._nearestStopIdx,
            roomId: this.state.currentRoomId,
            roomName: this.state.currentRoomName,
            metrics: this.state.acoustics?.metrics,
            lighting: this.state.view?.lighting,
        });
    }

    _syncStoryCardInPlace() {
        const card = this.container?.querySelector('[data-cx-story-card]');
        if (!card) return;
        const story = this._currentStory();
        if (!story) return;
        const kicker = card.querySelector('[data-cx-story-kicker]');
        if (kicker && kicker.textContent !== story.kicker) kicker.textContent = story.kicker;
        const text = card.querySelector('[data-cx-story-text]');
        if (text && text.textContent !== story.narrative) text.textContent = story.narrative;
        const prevBtn = /** @type {HTMLButtonElement | null} */ (card.querySelector('[data-cx="tour:prev-stop"]'));
        if (prevBtn) prevBtn.disabled = !story.hasPrev;
        const nextBtn = /** @type {HTMLButtonElement | null} */ (card.querySelector('[data-cx="tour:next-stop"]'));
        if (nextBtn) nextBtn.disabled = !story.hasNext;
    }

    updateClock(p, nearest) {
        if (!this.container || this.state.quietView) return;
        const prevStop = this._nearestStopIdx;
        if (Number.isFinite(nearest) && nearest >= 0) this._nearestStopIdx = nearest;
        for (const slider of this.container.querySelectorAll('[data-cx-seek]')) {
            if (!slider.matches(':active')) slider.value = p.timeSec;
        }
        const select = this.container.querySelector('[data-cx-stop]');
        if (select && select !== document.activeElement && select.selectedIndex !== nearest) select.selectedIndex = nearest;
        if (prevStop !== this._nearestStopIdx && this.state.visitMode === 'follow-piece') {
            this._syncStoryCardInPlace();
        }
        for (const clock of this.container.querySelectorAll('.cx-time-readout')) {
            const label = formatTimeSec(p.timeSec) + ' / ' + formatTimeSec(p.durationSec);
            if (clock.textContent !== label) clock.textContent = label;
        }
        const cursor = this.container.querySelector('.cx-ruler-cursor');
        if (cursor && p.durationSec > 0) {
            const x = 16 + 728 * p.timeSec / p.durationSec;
            cursor.querySelector('line').setAttribute('x1', x);
            cursor.querySelector('line').setAttribute('x2', x);
            cursor.querySelector('circle').setAttribute('cx', x);
            cursor.dataset.cursorTime = p.timeSec.toFixed(2);
        }
    }

    updateStillProgress(progress = {}) {
        const wasActive = Boolean(this.state.stillCapture?.active);
        const nextActive = progress.active !== undefined ? Boolean(progress.active) : true;
        this.state = reduceExperienceState(
            this.state,
            {
                type: 'SET_STILL_CAPTURE',
                patch: {
                    active: nextActive,
                    mode: progress.mode || this.state.stillCapture?.mode || 'path-tracer',
                    sample: Number.isFinite(progress.sample) ? progress.sample : this.state.stillCapture?.sample ?? 0,
                    maxSamples: Number.isFinite(progress.maxSamples) ? progress.maxSamples : this.state.stillCapture?.maxSamples ?? 128,
                    canSaveNow: progress.canSaveNow !== undefined ? Boolean(progress.canSaveNow) : progress.mode === 'path-tracer',
                },
            },
            { model: this.model },
        );
        if (!this.container) return;
        const overlay = this.container.querySelector('[data-cx-still-overlay]');
        if (!wasActive || !nextActive || !overlay) {
            this.render();
            return;
        }
        const sc = this.state.stillCapture;
        const label = overlay.querySelector('[data-cx-still-label]');
        if (label) {
            label.textContent = sc.mode === 'path-tracer' ? `Sample ${sc.sample} / ${sc.maxSamples}` : 'Rendering Studio Still…';
        }
        const prog = /** @type {HTMLProgressElement | null} */ (overlay.querySelector('[data-cx-still-progress]'));
        if (prog) {
            prog.max = Math.max(1, sc.maxSamples);
            prog.value = Math.max(0, sc.sample);
        }
    }

    render() {
        if (!this.container) return;
        let explanation = this.state.selectedEntity
            ? explainEntity(this.model, this.analysis, this.recipe, this.state.selectedEntity)
            : null;
        let isRoomFallback = false;
        if (!explanation && this.state.activeDrawer === 'inspect' && this.model) {
            const fallbackRoomId = this.state.currentRoomId || this.model.rooms?.[0]?.id || null;
            if (fallbackRoomId) {
                explanation = explainEntity(this.model, this.analysis, this.recipe, { kind: 'room', id: fallbackRoomId });
                isRoomFallback = Boolean(explanation);
            }
        }
        let drawerHtml = '';
        if (!this.state.quietView) {
            if (this.state.activeDrawer === 'inspect') {
                drawerHtml = renderInspectorPanelHTML(
                    explanation,
                    this.state.ruleComparison.delta,
                    this.recipe,
                    this.state,
                    { isRoomFallback },
                );
            } else if (this.state.activeDrawer === 'view') {
                drawerHtml = renderViewLightingPanelHTML(this.state);
            } else if (this.state.activeDrawer === 'acoustics') {
                drawerHtml = renderAcousticsDrawerHTML(this.state);
            } else if (this.state.activeDrawer === 'sections') {
                drawerHtml = renderSectionEditorHTML(this.analysis, this.state.selectedSectionId, {
                    currentTimeSec: this.state.playback.timeSec,
                });
            } else if (this.state.activeDrawer === 'cymatics') {
                drawerHtml = renderCymaticsDrawerHTML(this.state, this.recipe);
            } else if (this.state.activeDrawer === 'print3d') {
                drawerHtml = renderPrint3dDrawerHTML(this.state);
            }
        }
        const aud = this.state.acoustics?.auditionBay;
        const audLabel = aud ? `${aud.roomName} · ${aud.sectionLabel}` : '';
        const mapHtml =
            !this.state.quietView && !this.state.entryVisible && this.model
                ? `<aside class="cx-minimap-dock" aria-label="Live Plan and Section">
  <div class="cx-minimap-svgs">
  ${renderMiniPlanSVG(this.model, this.state.pose, {
      selectedEntityId: this.state.selectedEntity?.id,
      highlightedIds: this.state.highlightedFamily?.familyIds,
      walkTarget: this.state.walkTarget,
      ghostModel: this.ghostModel,
      ghostMode: this.state.ghostCompare?.mode,
  })}
  ${renderDevelopedSectionSVG(this.model, this.state.pose)}
  </div>
  <div class="cx-minimap-actions">
    <button type="button" class="cx-btn-ghost cx-audition-btn" data-cx="audition-bay" title="Audition This Bay (B)">Audition This Bay</button>
    <span class="cx-audition-status" data-cx-audition-status ${aud ? '' : 'hidden'}>${escapeHtml(audLabel)}</span>
  </div>
</aside>`
                : '';

        const active = this.container.contains(document.activeElement)
            ? /** @type {HTMLElement} */ (document.activeElement)
            : null;
        const prior = this.container.querySelector('.cx-drawer');
        const scroll = prior?.scrollTop ?? 0;
        const story =
            !this.state.quietView && !this.state.entryVisible && this.state.visitMode === 'follow-piece'
                ? this._currentStory()
                : null;
        const guideHtml = `${renderControlHintPillHTML(this.state)}${renderWalkthroughCardHTML(this.state, this.stops)}${renderStoryCardHTML(this.state, story)}`;
        this.container.innerHTML = `${renderNewcomerEntryHTML(this.state)}${renderHudHTML(this.state, this.stops)}${guideHtml}${mapHtml}${drawerHtml}${renderStillCaptureOverlayHTML(this.state.stillCapture)}`;
        const drawer = this.container.querySelector('.cx-drawer');
        if (drawer && prior?.className === drawer.className) drawer.scrollTop = scroll;
        const device = this.container.querySelector('[data-cx-renderer]');
        if (device) device.textContent = this.callbacks.onRendererInfo?.() || 'Local renderer';
        const backend = this.container.querySelector('[data-cx-backend]');
        const audio = backend && this.callbacks.onAudioInfo?.();
        if (audio && this.state.playback.playing) backend.textContent = audio;
        const local = this.container.querySelector('[data-cx="audio-source:local-recording"]');
        if (local) local.disabled = !this.hasRecording;
        if (this.state.playback.source === 'silence') {
            for (const play of this.container.querySelectorAll('[data-cx="audio-toggle"]')) play.disabled = true;
        }
        if (this.analysis?.strata && this.state.activeDrawer === 'inspect') {
            const values = this.analysis.strata;
            const caption = this.container.querySelector('.cx-register figcaption');
            if (caption) caption.textContent = ['plinth', 'arcade', 'lantern'].map(k =>
                k + ' ' + Math.round(100 * values[k]) + '%').join(' · ');
        }
        if (active) {
            const previousDrawer = active.closest('.cx-drawer');
            const scope = previousDrawer && drawer ? drawer : this.container;
            let key = active.dataset.cx;
            if (key === 'close-drawer') key = 'drawer:' + this.lastDrawer;
            const target = key ? Array.from(scope.querySelectorAll('[data-cx]')).find(b => /** @type {HTMLElement} */ (b).dataset.cx === key)
                : active.dataset.cxSeek ? scope.querySelector('[data-cx-seek]') :
                  active.dataset.cxPrint3d ? scope.querySelector(`[data-cx-print3d="${active.dataset.cxPrint3d}"]`) :
                  active.dataset.cxPrint3dCheck ? scope.querySelector(`[data-cx-print3d-check="${active.dataset.cxPrint3dCheck}"]`) :
                  active.dataset.cxCymaticCheck ? scope.querySelector(`[data-cx-cymatic-check="${active.dataset.cxCymaticCheck}"]`) :
                  active.hasAttribute('data-cx-stop') ? scope.querySelector('[data-cx-stop]') : null;
            target?.focus({ preventScroll: true });
        }
        if (drawer && this.lastDrawer !== this.state.activeDrawer) drawer.querySelector('button')?.focus({ preventScroll: true });
        this.lastDrawer = this.state.activeDrawer;
    }

    _onKeyDown(e) {
        if (this.container?.closest('[hidden]') || document.querySelector('dialog[open]')) return;
        if (e.key === 'Escape' && this.container) {
            const openMenus = Array.from(this.container.querySelectorAll('details[open]'));
            if (openMenus.length && !this.state.activeDrawer && !this.state.stillCapture?.active && !this.state.quietView) {
                e.preventDefault();
                for (const m of openMenus) m.removeAttribute('open');
                openMenus[0].querySelector('summary')?.focus({ preventScroll: true });
                return;
            }
        }
        if (e.target?.dataset?.cxSeek && (e.key === 'Home' || e.key === 'End')) {
            e.preventDefault();
            this.callbacks.onSeek?.(e.key === 'Home' ? 0 : 1);
            return;
        }
        const tag = e.target?.tagName;
        const inTextInput = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.target?.isContentEditable;
        const { state, command, handled } = handleKeyCommand(this.state, e.key, { inTextInput });
        if (!handled) return;
        e.preventDefault();
        this.state = state;
        this.render();
        if (command?.type === 'jump-beat') this.callbacks.onJumpBeat?.(command.beatIndex);
        if (command?.type === 'quiet-view') this.callbacks.onQuietView?.(command.enabled);
        if (command?.type === 'clap-here') this.callbacks.onClapHere?.();
        if (command?.type === 'audition-bay') this.callbacks.onAuditionBay?.(null);
        if (command?.type === 'cancel-still') this.callbacks.onStillCancel?.();
    }

    _onClick(e) {
        const planSvg = e.target.closest?.('.cx-mini-plan');
        if (planSvg && this.model) {
            const rect = planSvg.getBoundingClientRect();
            const w = Number(planSvg.dataset.planWidth) || 260;
            const h = Number(planSvg.dataset.planHeight) || 220;
            const sx = ((e.clientX - rect.left) / Math.max(1, rect.width)) * w;
            const sy = ((e.clientY - rect.top) / Math.max(1, rect.height)) * h;
            const hit = planSvgPointToWorld(this.model, sx, sy, w, h);
            if (hit.walkable) {
                this.dispatch({ type: 'SET_WALK_TARGET', target: { x: hit.x, z: hit.z } });
                this.callbacks.onWalkTo?.(hit);
            }
            return;
        }

        const group = e.target.closest?.('[data-time]');
        if (group) {
            this.callbacks.onSeek?.(Number(group.dataset.time) / this.analysis.source.duration);
            return;
        }
        const secNode = e.target.closest?.('[data-section-id]');
        if (secNode) {
            const sec = this.analysis.sections.find(s => s.id === secNode.dataset.sectionId);
            this.dispatch({ type: 'SELECT_SECTION', sectionId: secNode.dataset.sectionId });
            if (sec) this.callbacks.onSeek?.(sec.start / this.analysis.source.duration);
            return;
        }

        const btn = e.target.closest?.('[data-cx]');
        if (!btn) return;
        const cmd = btn.dataset.cx;

        if (cmd === 'create') {
            this.dispatch({ type: 'TOUR_CLOSE' });
            this.callbacks.onOpenMaker?.();
        } else if (cmd === 'tour:toggle') {
            this.dispatch({ type: this.state.walkthrough?.active ? 'TOUR_CLOSE' : 'TOUR_START' });
        } else if (cmd === 'tour:start') {
            this.dispatch({ type: 'TOUR_START', step: 0 });
        } else if (cmd === 'tour:close') {
            this.dispatch({ type: 'TOUR_CLOSE' });
        } else if (cmd === 'tour:dismiss-hint') {
            this.dispatch({ type: 'TOUR_DISMISS_HINT' });
        } else if (cmd === 'tour:hide-story') {
            this.dispatch({ type: 'TOUR_TOGGLE_STORY', hidden: true });
        } else if (cmd === 'tour:step:prev') {
            this.dispatch({ type: 'TOUR_STEP', step: (this.state.walkthrough?.step || 0) - 1 });
        } else if (cmd === 'tour:step:next') {
            const cur = this.state.walkthrough?.step || 0;
            if (cur >= WALKTHROUGH_STEPS.length - 1) this.dispatch({ type: 'TOUR_CLOSE' });
            else this.dispatch({ type: 'TOUR_STEP', step: cur + 1 });
        } else if (cmd === 'tour:play-follow') {
            this.dispatch({ type: 'TOUR_CLOSE' });
            this.dispatch({ type: 'SET_VISIT_MODE', mode: 'follow-piece' });
            this.callbacks.onVisitModeChange?.('follow-piece');
            if (!this.state.playback.playing && this.state.playback.source !== 'silence') {
                this.dispatch({ type: 'SET_PLAYBACK', patch: { playing: true } });
                this.callbacks.onAcousticsChange?.({ cmd: 'audio-toggle', acoustics: this.state.acoustics });
            }
        } else if (cmd === 'tour:prev-stop' || cmd === 'tour:next-stop') {
            const count = this.stops.length;
            if (count > 0) {
                const delta = cmd === 'tour:next-stop' ? 1 : -1;
                const nextIdx = Math.max(0, Math.min(count - 1, this._nearestStopIdx + delta));
                this._nearestStopIdx = nextIdx;
                const target = this.stops[nextIdx];
                if (target) this.callbacks.onSeek?.(target.progress);
                this._syncStoryCardInPlace();
            }
        } else if (cmd === 'tour:open-why') {
            this.dispatch({ type: 'TOUR_CLOSE' });
            this.dispatch({ type: 'SET_DRAWER', drawer: 'inspect', toggle: false });
        } else if (cmd === 'save-project') {
            try { this.callbacks.onSaveProject?.(this.state.exportOpts); }
            catch (error) { this.dispatch({type:'REPORT_SAFE_ERROR', error}); }
        } else if (cmd === 'studio-still') {
            btn.disabled = true;
            btn.textContent = 'Rendering still…';
            this.callbacks.onStill?.({
                onProgress: (p) => this.updateStillProgress(p),
            })
                ?.catch((error) => this.dispatch({ type: 'REPORT_SAFE_ERROR', error }))
                .finally(() => {
                    this.dispatch({ type: 'CLEAR_STILL_CAPTURE' });
                    btn.disabled = false;
                    btn.textContent = 'Save Studio Still';
                });
        } else if (cmd === 'still-save-now') {
            this.callbacks.onStillSaveNow?.();
        } else if (cmd === 'still-cancel') {
            this.dispatch({ type: 'CLEAR_STILL_CAPTURE' });
            this.callbacks.onStillCancel?.();
        } else if (cmd === 'solar-clock:reset') {
            this.dispatch({
                type: 'SET_VIEW',
                patch: { solarClock: { ...DEFAULT_SOLAR_CLOCK, enabled: false }, solarClockExpanded: true },
            });
            this.callbacks.onViewChange?.(this.state.view);
        } else if (cmd === 'daylight-audit:run') {
            const audit = this.callbacks.onDaylightAudit?.();
            if (audit) {
                this.dispatch({ type: 'SET_DAYLIGHT_AUDIT', audit, expanded: true });
            }
        } else if (cmd.startsWith('overlay:')) {
            this.dispatch({ type: 'SET_VIEW', patch: { overlay: cmd.slice(8) } });
            this.callbacks.onViewChange?.(this.state.view);
        } else if (cmd === 'here') {
            this.callbacks.onAcousticsChange?.({cmd, acoustics: this.state.acoustics});
        } else if (cmd === 'clap-here') {
            this.callbacks.onClapHere?.();
        } else if (cmd === 'audition-bay') {
            this.callbacks.onAuditionBay?.(btn.dataset.auditionRoom || null);
        } else if (cmd.startsWith('ghost-compare:')) {
            const requested = cmd.slice(14);
            const nextMode = this.state.ghostCompare?.mode === requested ? 'none' : requested;
            this.dispatch({ type: 'SET_GHOST_COMPARE', mode: nextMode });
            this.callbacks.onGhostCompare?.(this.state.ghostCompare.mode);
        } else if (cmd.startsWith('section-op:')) {
            const sections = this.analysis.sections;
            const sectionId = this.state.selectedSectionId;
            const index = Math.max(0, sections.findIndex(s => s.id === sectionId));
            const current = sections[index], op = cmd.slice(11);
            const t = this.state.playback.timeSec;
            const payload = {at: t > current.start && t < current.end ? t : (current.start + current.end) / 2,
                otherSectionId: sections[index + 1]?.id};
            if (op === 'rename') {
                payload.label = window.prompt('Name this section', current.label)?.trim();
                if (!payload.label) return;
            }
            try {
                const changed = dispatchSectionEdit(this.analysis, this.recipe, { op, sectionId: current.id, payload });
                this.callbacks.onSectionChange?.(changed.recipe, changed.analysis);
            } catch (error) { this.dispatch({ type:'REPORT_SAFE_ERROR', error }); }
        } else if (cmd === 'try-example') {
            this.dispatch({ type: 'ENTER_EXPERIENCE', workspace: 'explore' });
            this.callbacks.onTryExample?.();
        } else if (cmd === 'explore-buildings') {
            this.dispatch({ type: 'ENTER_EXPERIENCE', workspace: 'library' });
            this.callbacks.onExploreLibrary?.();
        } else if (cmd === 'resume-project') {
            this.dispatch({ type: 'ENTER_EXPERIENCE', workspace: 'explore' });
        } else if (cmd === 'dismiss-banner') {
            this.dispatch({ type: 'DISMISS_BANNER' });
        } else if (cmd === 'autosave:recover') {
            this._recoverAutosave();
        } else if (cmd === 'autosave:delete') {
            this._deleteAutosave();
        } else if (cmd === 'autosave:dismiss') {
            this.dispatch({ type: 'SET_AUTOSAVE', patch: { recoveryDismissed: true } });
        } else if (cmd === 'toggle-quiet') {
            this.dispatch({ type: 'TOGGLE_QUIET_VIEW' });
            this.callbacks.onQuietView?.(this.state.quietView);
        } else if (cmd === 'restore-ui') {
            this.dispatch({ type: 'TOGGLE_QUIET_VIEW', value: false });
            this.callbacks.onQuietView?.(false);
        } else if (cmd === 'close-drawer') {
            this.dispatch({ type: 'CLOSE_DRAWER' });
        } else if (cmd === 'return-entrance') {
            this.dispatch({ type: 'RETURN_TO_ENTRANCE' });
            this.callbacks.onCameraAction?.('return-entrance', this.state.pose);
        } else if (cmd === 'undo-move') {
            this.dispatch({ type: 'UNDO_MOVE' });
            this.callbacks.onCameraAction?.('undo-move', this.state.pose);
        } else if (cmd === 'pin-camera') {
            this.dispatch({ type: 'PIN_CAMERA', clear: Boolean(this.state.pinnedCamera) });
            this.callbacks.onCameraAction?.('pin-camera', this.state.pinnedCamera);
        } else if (cmd.startsWith('mode:')) {
            const mode = cmd.slice(5);
            this.dispatch({ type: 'SET_VISIT_MODE', mode });
            this.callbacks.onVisitModeChange?.(mode);
        } else if (cmd.startsWith('drawer:')) {
            this.dispatch({ type: 'SET_DRAWER', drawer: cmd.slice(7), toggle: true });
            if (this.state.activeDrawer === 'print3d') {
                this.callbacks.onPrint3dPreflight?.(this.state.print3d);
            }
        } else if (cmd === 'cymatics:toggle') {
            this.dispatch({ type: 'SET_CYMATICS', patch: { enabled: !this.state.cymatics.enabled } });
            this.callbacks.onCymaticsChange?.(this.state.cymatics);
        } else if (cmd === 'cymatics:tone-toggle') {
            this.dispatch({ type: 'SET_CYMATICS', patch: { toneAudition: !this.state.cymatics.toneAudition } });
            this.callbacks.onCymaticsToneToggle?.(this.state.cymatics);
        } else if (cmd.startsWith('cymatics-preset:')) {
            const presetId = cmd.slice(16);
            const preset = CYMATIC_SITE_PRESETS.find((p) => p.id === presetId);
            if (preset) {
                this.dispatch({
                    type: 'SET_CYMATICS',
                    patch: {
                        enabled: true,
                        presetId: preset.id,
                        geometry: preset.geometry,
                        m: preset.m,
                        n: preset.n,
                        parity: preset.parity,
                        hz: preset.hz,
                        reliefDepth: preset.reliefDepth,
                        syncAudio: false,
                    },
                });
                this.callbacks.onCymaticsPreset?.(preset, this.state.cymatics);
            }
        } else if (cmd.startsWith('cymatics:geom:')) {
            const geometry = cmd.slice(14) === 'polar' ? 'polar' : 'rectangular';
            this.dispatch({ type: 'SET_CYMATICS', patch: { geometry, enabled: true, presetId: null } });
            this.callbacks.onCymaticsChange?.(this.state.cymatics);
        } else if (
            cmd === 'cymatics:m-dec' ||
            cmd === 'cymatics:m-inc' ||
            cmd === 'cymatics:n-dec' ||
            cmd === 'cymatics:n-inc' ||
            cmd === 'cymatics:parity'
        ) {
            const c = this.state.cymatics;
            const patch = {
                enabled: true,
                syncAudio: false,
                presetId: null,
                ...(cmd === 'cymatics:m-dec' ? { m: c.m - 1 } : {}),
                ...(cmd === 'cymatics:m-inc' ? { m: c.m + 1 } : {}),
                ...(cmd === 'cymatics:n-dec' ? { n: c.n - 1 } : {}),
                ...(cmd === 'cymatics:n-inc' ? { n: c.n + 1 } : {}),
                ...(cmd === 'cymatics:parity' ? { parity: c.parity >= 0 ? -1 : 1 } : {}),
            };
            this.dispatch({ type: 'SET_CYMATICS', patch });
            this.callbacks.onCymaticsChange?.(this.state.cymatics);
        } else if (cmd.startsWith('print3d:mode:')) {
            const mode = cmd.slice(13) === 'single-piece' ? 'single-piece' : 'sectional';
            this.dispatch({ type: 'SET_PRINT3D', patch: { mode } });
            this.callbacks.onPrint3dChange?.(this.state.print3d);
            this.callbacks.onPrint3dPreflight?.(this.state.print3d);
        } else if (cmd === 'print3d:refresh') {
            this.callbacks.onPrint3dPreflight?.(this.state.print3d);
        } else if (cmd.startsWith('print3d-export:')) {
            const format = cmd.slice(15);
            try {
                const res = this.callbacks.onPrint3dExport?.(format, this.state.print3d, this.state.cymatics);
                if (res && typeof res.catch === 'function') {
                    res.catch((error) => this.dispatch({ type: 'REPORT_SAFE_ERROR', error }));
                }
            } catch (error) {
                this.dispatch({ type: 'REPORT_SAFE_ERROR', error });
            }
        } else if (cmd.startsWith('lighting:')) {
            this.dispatch({ type: 'SET_VIEW', patch: { lighting: cmd.slice(9) } });
            this.callbacks.onViewChange?.(this.state.view);
        } else if (cmd.startsWith('representation:')) {
            this.dispatch({ type: 'SET_VIEW', patch: { representation: cmd.slice(15) } });
            this.callbacks.onViewChange?.(this.state.view);
        } else if (cmd.startsWith('environment:')) {
            this.dispatch({ type: 'SET_VIEW', patch: { environment: cmd.slice(12) } });
            this.callbacks.onViewChange?.(this.state.view);
        } else if (cmd.startsWith('diagnostic:')) {
            this.dispatch({ type: 'SET_VIEW', patch: { diagnostic: cmd.slice(11) } });
            this.callbacks.onViewChange?.(this.state.view);
        } else if (cmd.startsWith('quality:')) {
            this.dispatch({ type: 'SET_VIEW', patch: { quality: cmd.slice(8) } });
            this.callbacks.onViewChange?.(this.state.view);
        } else if (cmd.startsWith('eye:')) {
            this.dispatch({ type: 'SET_VIEW', patch: { eyeHeight: Number(cmd.slice(4)) } });
            this.callbacks.onViewChange?.(this.state.view);
        } else if (cmd === 'audio-toggle') {
            this.dispatch({ type: 'SET_PLAYBACK', patch: { playing: !this.state.playback.playing } });
            this.callbacks.onAcousticsChange?.({ cmd, acoustics: this.state.acoustics });
        } else if (cmd.startsWith('audio-source:')) {
            this.dispatch({ type: 'SET_PLAYBACK', patch: { source: cmd.slice(13), playing: false } });
            this.callbacks.onAcousticsChange?.({ cmd, acoustics: this.state.acoustics });
        } else if (cmd.startsWith('dry-wet:')) {
            this.dispatch({ type: 'SET_ACOUSTICS', patch: { dryWet: cmd.slice(8) } });
            this.callbacks.onAcousticsChange?.({ cmd, acoustics: this.state.acoustics });
        } else if (cmd.startsWith('spatial-mode:')) {
            this.dispatch({ type: 'SET_ACOUSTICS', patch: { spatialMode: cmd.slice(13) } });
            this.callbacks.onAcousticsChange?.({ cmd, acoustics: this.state.acoustics });
        } else if (cmd.startsWith('acoustic-target:')) {
            const targetId = cmd.slice(16);
            if (targetId === 'reset') {
                this.dispatch({ type: 'SET_ACOUSTICS', patch: { targetPreset: null, tuningResult: null } });
                this.callbacks.onAcousticTarget?.({ reset: true });
            } else if (targetId === 'custom') {
                const targetT30Sec = this.state.acoustics.customT30Sec ?? 1.25;
                this.callbacks.onAcousticTarget?.({ presetId: 'custom', targetT30Sec });
            } else {
                this.callbacks.onAcousticTarget?.({ presetId: targetId });
            }
        } else if (cmd.startsWith('pose-slot:')) {
            this.dispatch({ type: 'SET_ACOUSTICS', patch: { poseSlot: cmd.slice(10) } });
            this.callbacks.onAcousticsChange?.({ cmd, acoustics: this.state.acoustics });
        } else if (cmd === 'capture-pose') {
            this.dispatch({ type: 'SET_ACOUSTICS', capturePose: this.state.acoustics.poseSlot });
            this.callbacks.onAcousticsChange?.({ cmd, acoustics: this.state.acoustics });
        } else if (cmd === 'toggle-return-cut') {
            this.dispatch({ type: 'SET_ACOUSTICS', patch: { returnCutSealed: !this.state.acoustics.returnCutSealed } });
            this.callbacks.onAcousticsChange?.({ cmd, acoustics: this.state.acoustics });
        } else if (cmd.startsWith('compare-without:') && this.analysis && this.recipe) {
            const ruleKey = cmd.slice(16);
            if (this.state.ruleComparison.ruleKey === ruleKey) {
                this.dispatch({ type: 'SET_RULE_COMPARISON', ruleKey: null, delta: null });
            } else {
                const res = compareWithoutRule(this.analysis, this.recipe, this.plate, ruleKey);
                this.dispatch({ type: 'SET_RULE_COMPARISON', ruleKey, delta: res.delta });
            }
        } else if (cmd.startsWith('keep-override:') && this.recipe && this.state.selectedEntity) {
            const exp = explainEntity(this.model, this.analysis, this.recipe, this.state.selectedEntity);
            if (exp) {
                const res = toggleCuratorPin(this.recipe, exp.curatorPin);
                this.recipe = res.recipe;
                this.callbacks.onRecipeChange?.(this.recipe);
                this.render();
            }
        } else if (cmd.startsWith('remove-override:') && this.recipe) {
            this.recipe = removeCuratorOverride(this.recipe, cmd.slice(16));
            this.callbacks.onRecipeChange?.(this.recipe);
            this.render();
        } else if (cmd === 'show-earlier' && this.model && this.state.selectedEntity) {
            const exp = explainEntity(this.model, this.analysis, this.recipe, this.state.selectedEntity);
            if (exp?.earlier?.available) {
                this.dispatch({ type: 'HIGHLIGHT_EARLIER_FAMILY', family: exp.earlier });
                this.callbacks.onShowEarlier?.(exp.earlier);
            }
        }
    }

    _onChange(e) {
        const t = e.target;
        if (t.dataset?.cxFile && t.files?.length) {
            this.callbacks.onFileLoad?.(Array.from(t.files));
            t.value = '';
        } else if (t.dataset?.cxSelect === 'proposal') {
            this.dispatch({ type: 'SET_PROPOSAL', proposalId: t.value });
            this.callbacks.onProposalChange?.(t.value);
        } else if (t.dataset?.cxCheck === 'level-verticals') {
            this.dispatch({ type: 'SET_VIEW', patch: { levelVerticals: t.checked } });
            this.callbacks.onViewChange?.(this.state.view);
        } else if (t.dataset?.cxCheck === 'reduced-motion') {
            this.dispatch({ type: 'SET_VIEW', patch: { reducedMotion: t.checked } });
            this.callbacks.onViewChange?.(this.state.view);
        } else if (t.dataset?.cxCheck === 'refine-on-idle') {
            this.dispatch({ type: 'SET_VIEW', patch: { refineOnIdle: t.checked } });
            this.callbacks.onViewChange?.(this.state.view);
        } else if (t.dataset?.cxCheck === 'aria-narration') {
            const muted = !t.checked;
            this.narrator?.setMuted(muted);
            this.dispatch({ type: 'SET_VIEW', patch: { ariaNarrationMuted: muted } });
        } else if (t.dataset?.cxAutosaveToggle) {
            const nextEnabled = Boolean(t.checked);
            if (!this._storageProbe.available) {
                this.dispatch({ type: 'SET_AUTOSAVE', patch: { enabled: false, notice: 'Local autosave is unavailable in this browser context.' } });
                return;
            }
            const res = writeAutosaveEnabled(this._storageProbe.storage, nextEnabled);
            if (!res.ok) {
                this._storageProbe = { available: false, storage: null, reason: res.error };
                this.dispatch({ type: 'SET_AUTOSAVE', patch: { available: false, enabled: false, reason: res.error } });
                return;
            }
            this.dispatch({
                type: 'SET_AUTOSAVE',
                patch: { enabled: nextEnabled, recoveryDismissed: nextEnabled ? true : this.state.autosave.recoveryDismissed, notice: nextEnabled ? '' : 'Autosave turned off.' },
            });
            if (nextEnabled) {
                this._persistAutosave();
            }
        } else if (t.dataset?.cxExport) {
            const key = t.dataset.cxExport;
            const patch =
                key === 'studyModelScale'
                    ? { studyModelScale: Number(t.value) === 200 ? 200 : 100 }
                    : { [key]: Boolean(t.checked) };
            this.dispatch({ type: 'SET_EXPORT_OPTS', patch });
        } else if (t.dataset?.cxSolarToggle) {
            const nextSc = { ...(this.state.view.solarClock || DEFAULT_SOLAR_CLOCK), enabled: Boolean(t.checked) };
            this.dispatch({ type: 'SET_VIEW', patch: { solarClock: nextSc, solarClockExpanded: true } });
            this.callbacks.onViewChange?.(this.state.view);
        } else if (t.dataset?.cxSolar) {
            const field = t.dataset.cxSolar;
            const val = Number(t.value);
            if (Number.isFinite(val)) {
                const nextSc = { ...(this.state.view.solarClock || DEFAULT_SOLAR_CLOCK), [field]: val, enabled: true };
                this.dispatch({ type: 'SET_VIEW', patch: { solarClock: nextSc, solarClockExpanded: true } });
                this.callbacks.onViewChange?.(this.state.view);
            }
        } else if (t.hasAttribute('data-cx-section')) {
            const sec = this.analysis.sections.find(s => s.id === t.value);
            if (sec) {
                this.dispatch({type:'SELECT_SECTION', sectionId:sec.id});
                this.callbacks.onSeek?.(sec.start / this.analysis.source.duration);
                this.container.querySelector('[data-cx-section]')?.focus({preventScroll:true});
            }
        } else if (t.hasAttribute('data-cx-stop')) {
            const stop = this.stops[Number(t.value)];
            if (stop) this.callbacks.onSeek?.(stop.progress);
        } else if (t.dataset?.cxSeek) {
            this.callbacks.onSeek?.(t.valueAsNumber / Number(t.max));
        } else if (t.dataset?.cxAcousticT30) {
            const val = Number(t.value);
            if (Number.isFinite(val)) this.dispatch({ type: 'SET_ACOUSTICS', patch: { customT30Sec: val } });
        } else if (t.dataset?.cxCymatic === 'hz') {
            const val = Number(t.value);
            if (Number.isFinite(val)) {
                const resolved = resolveCymaticModeFromHz(val, {
                    geometry: this.state.cymatics.geometry,
                    parity: this.state.cymatics.parity,
                });
                this.dispatch({
                    type: 'SET_CYMATICS',
                    patch: {
                        hz: val,
                        m: resolved.m,
                        n: resolved.n,
                        enabled: true,
                        syncAudio: false,
                        presetId: null,
                    },
                });
                this.callbacks.onCymaticsChange?.(this.state.cymatics);
            }
        } else if (t.dataset?.cxCymatic === 'reliefDepth') {
            const val = Number(t.value);
            if (Number.isFinite(val)) {
                this.dispatch({ type: 'SET_CYMATICS', patch: { reliefDepth: val } });
                this.callbacks.onCymaticsChange?.(this.state.cymatics);
            }
        } else if (t.dataset?.cxCymaticCheck) {
            const key = t.dataset.cxCymaticCheck;
            this.dispatch({ type: 'SET_CYMATICS', patch: { [key]: Boolean(t.checked) } });
            this.callbacks.onCymaticsChange?.(this.state.cymatics);
        } else if (t.dataset?.cxPrint3d) {
            const key = t.dataset.cxPrint3d;
            const patch =
                key === 'scale'
                    ? { scale: t.value === 'auto' ? 'auto' : Number(t.value) }
                    : { [key]: t.value };
            this.dispatch({ type: 'SET_PRINT3D', patch });
            this.callbacks.onPrint3dChange?.(this.state.print3d);
        } else if (t.dataset?.cxPrint3dCheck) {
            const key = t.dataset.cxPrint3dCheck;
            this.dispatch({ type: 'SET_PRINT3D', patch: { [key]: Boolean(t.checked) } });
            this.callbacks.onPrint3dChange?.(this.state.print3d);
        } else if (t.dataset?.cxRule && this.recipe) {
            const key = t.dataset.cxRule;
            const next = structuredClone(this.recipe);
            if (key === 'water' && WATER_MODES.includes(t.value)) {
                next.rules.water = t.value;
            } else {
                next.rules[key] = t.type === 'checkbox' ? t.checked : Number(t.value);
            }
            this.recipe = next;
            this.callbacks.onRecipeChange?.(this.recipe);
            this._persistAutosave();
        }
    }
}
