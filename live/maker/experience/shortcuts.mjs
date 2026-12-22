// @ts-check
// Experience state machine, keyboard command dispatcher, and provenance/error banners.

import {
    BOOLEAN_RULE_KEYS,
    SCALAR_RULE_KEYS,
    normalizeProposalId,
} from '../schema.mjs';
import {
    EXPERIENCE_MODES,
    LIGHTING_MODES,
    DIAGNOSTIC_MODES,
    QUALITY_PRESETS,
    EYE_HEIGHT_PRESETS,
    ACOUSTIC_SOURCES,
    SPATIAL_AUDIO_MODES,
    CUSTOM_T30_BOUNDS,
    DEFAULT_SOLAR_CLOCK,
    SOLAR_CLOCK_BOUNDS,
    DEFAULT_CYMATIC_STATE,
    DEFAULT_PRINT3D_STATE,
    PRINTER_PRESETS,
    ENVIRONMENT_PRESETS,
    DEFAULT_ENVIRONMENT_ID,
    REPRESENTATION_PALETTES,
    DEFAULT_REPRESENTATION_ID,
    PROPOSAL_CATALOG,
    MISSING_ITEM_LABELS,
    clamp,
    shortRevisionId,
    defaultEntrancePose,
    findRoomAtPoint,
} from './shared.mjs';

export function createExperienceState(initial = {}) {
    const model = initial.model ?? null;
    const analysis = initial.analysis ?? null;
    const entrance = defaultEntrancePose(model);
    const pose = initial.pose ? { ...entrance, ...initial.pose } : entrance;
    const room = findRoomAtPoint(model, pose.x, pose.z) || model?.rooms?.[0] || null;
    const revisionId = initial.revisionId || model?.revisionId || '';

    return {
        entryVisible: initial.entryVisible ?? true,
        activeWorkspace: initial.activeWorkspace ?? 'entry',
        sourceTitle: initial.sourceTitle ?? 'Bach · BWV 846',
        revisionId,
        shortRevisionId: shortRevisionId(revisionId),
        proposalId: normalizeProposalId(initial.proposalId || model?.proposalId || 'returning-court'),
        visitMode: initial.visitMode ?? 'free-walk',
        quietView: Boolean(initial.quietView ?? false),
        currentRoomId: room?.id ?? null,
        currentRoomName: room?.name ?? 'Approach Forecourt',
        currentBeat: room?.beat ?? '01-entry',
        pose,
        poseHistory: [],
        pinnedCamera: null,
        walkTarget: null,
        selectedEntity: null,
        selectedSectionId: analysis?.sections?.[0]?.id ?? null,
        highlightedFamily: null,
        activeDrawer: initial.activeDrawer ?? null,
        technicalExpanded: false,
        walkthrough: {
            active: false,
            step: 0,
            hintDismissed: false,
            storyHidden: false,
            ...(initial.walkthrough || {}),
        },
        playback: {
            playing: false, // NEVER autoplay
            autoplay: false,
            timeSec: 0,
            durationSec: Number(analysis?.source?.duration) || 0,
            source: 'bwv-846',
            authorizedLocalName: null,
        },
        view: {
            lighting: 'morning-sun',
            overlay: 'none',
            diagnostic: initial.materialMode === 'plain-plaster' ? 'plain-plaster' : 'architectural',
            representation: initial.materialMode === 'plain-plaster' ? 'plaster-clay' : (initial.representation || DEFAULT_REPRESENTATION_ID),
            environment: initial.environment || DEFAULT_ENVIRONMENT_ID,
            quality: 'default',
            eyeHeight: 1.6,
            levelVerticals: true,
            reducedMotion: Boolean(initial.reducedMotion ?? false),
            ariaNarrationMuted: Boolean(initial.ariaNarrationMuted ?? false),
            solarClock: { ...DEFAULT_SOLAR_CLOCK },
            solarClockExpanded: false,
            daylightAuditExpanded: false,
            daylightAudit: null,
        },
        exportOpts: {
            includeIfc: Boolean(initial.exportOpts?.includeIfc ?? false),
            includeStudyModel: Boolean(initial.exportOpts?.includeStudyModel ?? false),
            studyModelScale: initial.exportOpts?.studyModelScale === 200 ? 200 : 100,
        },
        stillCapture: {
            active: false,
            mode: 'raster',
            sample: 0,
            maxSamples: 128,
            canSaveNow: false,
        },
        acoustics: {
            dryWet: 'room',
            spatialMode: 'stereo',
            levelMatched: true,
            poseSlot: 'A',
            poseA: null,
            poseB: null,
            returnCutSealed: false,
            targetPreset: null,
            customT30Sec: 1.25,
            tuningResult: null,
            metrics: initial.acousticMetrics ?? null,
            clapMetrics: null,
            auditionBay: null,
        },
        cymatics: {
            ...DEFAULT_CYMATIC_STATE,
            jumpToSite: true,
            toneAudition: false,
            alignment: null,
            ...(initial.cymatics || {}),
        },
        print3d: {
            ...DEFAULT_PRINT3D_STATE,
            ...(initial.print3d || {}),
        },
        ghostCompare: {
            mode: 'none',
            hasPrevious: Boolean(initial.hasPreviousRevision ?? false),
            previousRevisionId: initial.previousRevisionId ?? null,
        },
        ruleComparison: {
            ruleKey: null,
            delta: null,
        },
        banner: initial.banner ?? null,
        autosave: initial.autosave ?? {
            available: false,
            reason: null,
            enabled: false,
            hasSaved: false,
            savedAt: null,
            savedTitle: '',
            savedProposalId: '',
            recoveryDismissed: false,
            notice: '',
        },
        retainedProject: initial.project ?? null,
        canResume: Boolean(initial.canResume ?? false),
        hasReviewableScore: Boolean(initial.hasReviewableScore ?? false),
    };
}

export function reduceExperienceState(state, action, context = {}) {
    const model = context.model ?? null;
    switch (action.type) {
        case 'ENTER_EXPERIENCE':
            return {
                ...state,
                entryVisible: false,
                activeWorkspace: action.workspace ?? 'explore',
                quietView: false,
            };
        case 'SHOW_ENTRY':
            return {
                ...state,
                entryVisible: true,
                activeWorkspace: 'entry',
                quietView: false,
            };
        case 'SET_VISIT_MODE': {
            const valid = EXPERIENCE_MODES.some((m) => m.id === action.mode);
            if (!valid) return state;
            return {
                ...state,
                visitMode: action.mode,
                activeDrawer: action.mode === 'inspect' ? 'inspect' : state.activeDrawer,
                walkthrough:
                    action.mode === 'follow-piece'
                        ? { ...state.walkthrough, hintDismissed: true, storyHidden: false }
                        : state.walkthrough,
            };
        }
        case 'TOGGLE_QUIET_VIEW': {
            const nextQuiet = action.value !== undefined ? Boolean(action.value) : !state.quietView;
            return {
                ...state,
                quietView: nextQuiet,
                activeDrawer: nextQuiet ? null : state.activeDrawer,
            };
        }
        case 'SET_DRAWER': {
            const nextDrawer =
                action.toggle && state.activeDrawer === action.drawer
                    ? null
                    : (action.drawer ?? null);
            return {
                ...state,
                quietView: false,
                activeDrawer: nextDrawer,
                walkthrough:
                    nextDrawer !== null
                        ? { ...state.walkthrough, active: false, hintDismissed: true }
                        : state.walkthrough,
            };
        }
        case 'TOUR_START':
            return {
                ...state,
                quietView: false,
                activeDrawer: null,
                walkthrough: {
                    ...state.walkthrough,
                    active: true,
                    step: clamp(Math.round(Number(action.step ?? 0) || 0), 0, 3),
                    hintDismissed: true,
                },
            };
        case 'TOUR_STEP':
            return {
                ...state,
                walkthrough: {
                    ...state.walkthrough,
                    active: true,
                    step: clamp(Math.round(Number(action.step ?? 0) || 0), 0, 3),
                },
            };
        case 'TOUR_CLOSE':
            return {
                ...state,
                walkthrough: {
                    ...state.walkthrough,
                    active: false,
                    hintDismissed: true,
                },
            };
        case 'TOUR_DISMISS_HINT':
            return {
                ...state,
                walkthrough: {
                    ...state.walkthrough,
                    hintDismissed: true,
                },
            };
        case 'TOUR_TOGGLE_STORY':
            return {
                ...state,
                walkthrough: {
                    ...state.walkthrough,
                    storyHidden:
                        action.hidden !== undefined
                            ? Boolean(action.hidden)
                            : !state.walkthrough?.storyHidden,
                },
            };
        case 'CLOSE_DRAWER':
            return { ...state, activeDrawer: null };
        case 'SET_TECHNICAL_EXPANDED':
            return { ...state, technicalExpanded: Boolean(action.expanded) };
        case 'SET_PROPOSAL': {
            const pid = normalizeProposalId(action.proposalId);
            return {
                ...state,
                proposalId: pid,
                entryVisible: false,
                activeWorkspace: 'explore',
                selectedEntity: null,
                highlightedFamily: null,
                poseHistory: [],
                pinnedCamera: null,
                acoustics: { ...state.acoustics, poseA: null, poseB: null, poseSlot: 'A', clapMetrics: null, auditionBay: null, targetPreset: null, tuningResult: null },
                cymatics: { ...(state.cymatics || DEFAULT_CYMATIC_STATE), alignment: null },
                print3d: { ...(state.print3d || DEFAULT_PRINT3D_STATE), preflight: null },
                view: { ...state.view, daylightAudit: null },
                ghostCompare: { ...state.ghostCompare, mode: 'none' },
                ruleComparison: { ruleKey: null, delta: null },
            };
        }
        case 'SYNC_PROJECT': {
            const nextModel = action.model ?? model;
            const rev = action.revisionId || nextModel?.revisionId || state.revisionId;
            const revChanged = rev !== state.revisionId;
            const nextPose = action.pose ?? state.pose;
            const hasPolys =
                Array.isArray(nextModel?.rooms) &&
                nextModel.rooms.some((r) => Array.isArray(r?.polygonXZ) && r.polygonXZ.length >= 3);
            const room =
                findRoomAtPoint(nextModel, nextPose.x, nextPose.z, nextPose.y) ||
                (hasPolys ? null : nextModel?.rooms?.[0] || null);
            return {
                ...state,
                selectedSectionId: action.analysis?.sections?.some(s=>s.id===state.selectedSectionId)
                    ? state.selectedSectionId : action.analysis?.sections?.[0]?.id ?? null,
                sourceTitle: action.sourceTitle ?? state.sourceTitle,
                revisionId: rev,
                shortRevisionId: shortRevisionId(rev),
                proposalId: normalizeProposalId(action.proposalId || nextModel?.proposalId || state.proposalId),
                currentRoomId: room?.id ?? (hasPolys ? null : state.currentRoomId),
                currentRoomName: room?.name ?? (hasPolys ? 'Exterior' : state.currentRoomName),
                currentBeat: room?.beat ?? (hasPolys ? '00-exterior' : state.currentBeat),
                pose: nextPose,
                retainedProject: action.project ?? state.retainedProject,
                canResume: Boolean(action.project ?? state.retainedProject),
                cymatics: revChanged
                    ? { ...(state.cymatics || DEFAULT_CYMATIC_STATE), alignment: null }
                    : state.cymatics,
                print3d: revChanged
                    ? { ...(state.print3d || DEFAULT_PRINT3D_STATE), preflight: null }
                    : state.print3d,
                ghostCompare: {
                    ...state.ghostCompare,
                    hasPrevious: action.hasPreviousRevision !== undefined
                        ? Boolean(action.hasPreviousRevision)
                        : state.ghostCompare.hasPrevious,
                    previousRevisionId: action.previousRevisionId !== undefined
                        ? action.previousRevisionId
                        : state.ghostCompare.previousRevisionId,
                },
                playback: {
                    ...state.playback,
                    durationSec: Number(action.analysis?.source?.duration) || state.playback.durationSec,
                },
                banner: action.provenance?.partial
                    ? formatProvenanceBanner(action.provenance)
                    : state.banner,
            };
        }
        case 'SET_POSE':
        case 'MOVE_POSE': {
            const nextPose = { ...state.pose, ...action.pose };
            const recordHistory =
                action.type === 'SET_POSE'
                    ? Boolean(action.recordHistory)
                    : action.recordHistory !== false;
            const history = !recordHistory
                ? state.poseHistory
                : [...state.poseHistory.slice(-24), { ...state.pose }];
            const hasPolys =
                Array.isArray(model?.rooms) &&
                model.rooms.some((r) => Array.isArray(r?.polygonXZ) && r.polygonXZ.length >= 3);
            const room = findRoomAtPoint(model, nextPose.x, nextPose.z, nextPose.y);
            return {
                ...state,
                pose: nextPose,
                poseHistory: history,
                walkTarget: action.clearTarget ? null : state.walkTarget,
                currentRoomId: room?.id ?? (hasPolys ? null : state.currentRoomId),
                currentRoomName: room?.name ?? (hasPolys ? 'Exterior' : state.currentRoomName),
                currentBeat: room?.beat ?? (hasPolys ? '00-exterior' : state.currentBeat),
            };
        }
        case 'UNDO_MOVE': {
            if (!state.poseHistory.length) return state;
            const prev = state.poseHistory[state.poseHistory.length - 1];
            const hasPolys =
                Array.isArray(model?.rooms) &&
                model.rooms.some((r) => Array.isArray(r?.polygonXZ) && r.polygonXZ.length >= 3);
            const room = findRoomAtPoint(model, prev.x, prev.z, prev.y);
            return {
                ...state,
                pose: prev,
                poseHistory: state.poseHistory.slice(0, -1),
                walkTarget: null,
                currentRoomId: room?.id ?? (hasPolys ? null : state.currentRoomId),
                currentRoomName: room?.name ?? (hasPolys ? 'Exterior' : state.currentRoomName),
                currentBeat: room?.beat ?? (hasPolys ? '00-exterior' : state.currentBeat),
            };
        }
        case 'RETURN_TO_ENTRANCE': {
            const entrance = defaultEntrancePose(model);
            const room = findRoomAtPoint(model, entrance.x, entrance.z) || model?.rooms?.[0] || null;
            return {
                ...state,
                poseHistory: [...state.poseHistory.slice(-24), { ...state.pose }],
                pose: entrance,
                walkTarget: null,
                currentRoomId: room?.id ?? state.currentRoomId,
                currentRoomName: room?.name ?? 'Approach Forecourt',
                currentBeat: room?.beat ?? '01-entry',
            };
        }
        case 'PIN_CAMERA':
            return {
                ...state,
                pinnedCamera: action.clear ? null : { ...state.pose, roomName: state.currentRoomName },
            };
        case 'SET_WALK_TARGET':
            return {
                ...state,
                walkTarget: action.target ? { x: action.target.x, z: action.target.z } : null,
            };
        case 'SELECT_ENTITY': {
            const rawSel =
                action.selection !== undefined
                    ? action.selection
                    : action.entityId
                      ? { kind: action.kind ?? null, id: action.entityId }
                      : action.id
                        ? { kind: action.kind ?? null, id: action.id }
                        : null;
            const selection = typeof rawSel === 'string' ? { kind: null, id: rawSel } : rawSel;
            return {
                ...state,
                selectedEntity: selection,
                highlightedFamily: null,
                activeDrawer: selection ? 'inspect' : state.activeDrawer,
                quietView: false,
            };
        }
        case 'HIGHLIGHT_EARLIER_FAMILY':
            return {
                ...state,
                highlightedFamily: action.family ?? null,
            };
        case 'SELECT_SECTION':
            return {
                ...state,
                selectedSectionId: action.sectionId ?? null,
            };
        case 'SET_RULE_COMPARISON':
            return {
                ...state,
                ruleComparison: {
                    ruleKey: action.ruleKey ?? null,
                    delta: action.delta ?? null,
                },
            };
        case 'SET_GHOST_COMPARE': {
            const nextMode = action.mode ?? action.patch?.mode ?? state.ghostCompare.mode;
            const validMode = nextMode === 'neutral' || nextMode === 'previous' ? nextMode : 'none';
            return {
                ...state,
                ghostCompare: {
                    ...state.ghostCompare,
                    ...(action.patch || {}),
                    mode: validMode,
                },
            };
        }
        case 'SET_VIEW': {
            const patch = action.patch || {};
            const nextView = { ...state.view, ...patch };
            if (!LIGHTING_MODES.some((m) => m.id === nextView.lighting)) nextView.lighting = state.view.lighting;
            if (!DIAGNOSTIC_MODES.some((m) => m.id === nextView.diagnostic)) nextView.diagnostic = state.view.diagnostic;
            if (!QUALITY_PRESETS.some((q) => q.id === nextView.quality)) nextView.quality = state.view.quality;
            if (!REPRESENTATION_PALETTES.some((p) => p.id === nextView.representation)) nextView.representation = state.view.representation;
            if (!ENVIRONMENT_PRESETS.some((e) => e.id === nextView.environment)) nextView.environment = state.view.environment;
            if (patch.representation !== undefined) {
                nextView.diagnostic = nextView.representation === 'plaster-clay' ? 'plain-plaster' : 'architectural';
            } else if (patch.diagnostic !== undefined) {
                if (patch.diagnostic === 'plain-plaster') nextView.representation = 'plaster-clay';
                else if (patch.diagnostic === 'architectural' && state.view.representation === 'plaster-clay') {
                    nextView.representation = DEFAULT_REPRESENTATION_ID;
                }
            }
            if (patch.solarClock) {
                const sc = { ...(state.view.solarClock || DEFAULT_SOLAR_CLOCK), ...patch.solarClock };
                sc.enabled = Boolean(sc.enabled);
                sc.latitudeDeg = clamp(
                    Number.isFinite(Number(sc.latitudeDeg)) ? Number(sc.latitudeDeg) : DEFAULT_SOLAR_CLOCK.latitudeDeg,
                    SOLAR_CLOCK_BOUNDS.latitudeMin,
                    SOLAR_CLOCK_BOUNDS.latitudeMax,
                );
                sc.dayOfYear = Math.round(clamp(
                    Number.isFinite(Number(sc.dayOfYear)) ? Number(sc.dayOfYear) : DEFAULT_SOLAR_CLOCK.dayOfYear,
                    SOLAR_CLOCK_BOUNDS.dayMin,
                    SOLAR_CLOCK_BOUNDS.dayMax,
                ));
                sc.solarHour = clamp(
                    Number.isFinite(Number(sc.solarHour)) ? Number(sc.solarHour) : DEFAULT_SOLAR_CLOCK.solarHour,
                    SOLAR_CLOCK_BOUNDS.hourMin,
                    SOLAR_CLOCK_BOUNDS.hourMax,
                );
                nextView.solarClock = sc;
            } else if (patch.lighting) {
                // Clicking canonical Morning Sun / Overcast Sky returns cleanly to preset lighting
                nextView.solarClock = { ...(state.view.solarClock || DEFAULT_SOLAR_CLOCK), enabled: false };
            }
            return { ...state, view: nextView };
        }
        case 'SET_EXPORT_OPTS': {
            const nextOpts = { ...state.exportOpts, ...action.patch };
            nextOpts.includeIfc = Boolean(nextOpts.includeIfc);
            nextOpts.includeStudyModel = Boolean(nextOpts.includeStudyModel);
            nextOpts.studyModelScale = nextOpts.studyModelScale === 200 ? 200 : 100;
            return { ...state, exportOpts: nextOpts };
        }
        case 'SET_DAYLIGHT_AUDIT':
            return {
                ...state,
                view: {
                    ...state.view,
                    daylightAudit: action.audit ?? null,
                    daylightAuditExpanded:
                        action.expanded !== undefined ? Boolean(action.expanded) : state.view.daylightAuditExpanded,
                },
            };
        case 'SET_STILL_CAPTURE': {
            const p = action.patch || {};
            return {
                ...state,
                stillCapture: {
                    ...state.stillCapture,
                    ...p,
                    active: p.active !== undefined ? Boolean(p.active) : state.stillCapture.active,
                },
            };
        }
        case 'CLEAR_STILL_CAPTURE':
            return {
                ...state,
                stillCapture: {
                    active: false,
                    mode: 'raster',
                    sample: 0,
                    maxSamples: 128,
                    canSaveNow: false,
                },
            };
        case 'SET_PLAYBACK': {
            const patch = { ...action.patch };
            // Enforce never-autoplay invariant
            patch.autoplay = false;
            return {
                ...state,
                playback: {
                    ...state.playback,
                    ...patch,
                    timeSec: clamp(
                        Number.isFinite(patch.timeSec) ? patch.timeSec : state.playback.timeSec,
                        0,
                        Math.max(0, Number.isFinite(patch.durationSec) ? patch.durationSec : state.playback.durationSec),
                    ),
                },
            };
        }
        case 'SET_ACOUSTICS': {
            const nextAc = { ...state.acoustics, ...action.patch };
            if (!SPATIAL_AUDIO_MODES.some((m) => m.id === nextAc.spatialMode)) {
                nextAc.spatialMode = state.acoustics.spatialMode || 'stereo';
            }
            if (nextAc.customT30Sec !== undefined) {
                nextAc.customT30Sec = clamp(
                    Number.isFinite(Number(nextAc.customT30Sec)) ? Number(nextAc.customT30Sec) : 1.25,
                    CUSTOM_T30_BOUNDS.min,
                    CUSTOM_T30_BOUNDS.max,
                );
            }
            if (action.capturePose === 'A') nextAc.poseA = { ...state.pose, roomName: state.currentRoomName };
            if (action.capturePose === 'B') nextAc.poseB = { ...state.pose, roomName: state.currentRoomName };
            return { ...state, acoustics: nextAc };
        }
        case 'SET_CYMATICS': {
            const patch = action.patch || {};
            const base = state.cymatics || { ...DEFAULT_CYMATIC_STATE, jumpToSite: true, toneAudition: false, alignment: null };
            const nextCym = { ...base, ...patch };
            const rawHz = Number(nextCym.hz);
            nextCym.hz = clamp(Number.isFinite(rawHz) ? rawHz : DEFAULT_CYMATIC_STATE.hz, 60, 880);
            const rawM = Number(nextCym.m);
            nextCym.m = Math.round(clamp(Number.isFinite(rawM) ? rawM : DEFAULT_CYMATIC_STATE.m, 0, 8));
            const rawN = Number(nextCym.n);
            nextCym.n = Math.round(clamp(Number.isFinite(rawN) ? rawN : DEFAULT_CYMATIC_STATE.n, 1, 8));
            const rawRelief = Number(nextCym.reliefDepth);
            nextCym.reliefDepth = clamp(Number.isFinite(rawRelief) ? rawRelief : DEFAULT_CYMATIC_STATE.reliefDepth, 0.2, 2.2);
            nextCym.parity = (Number.isFinite(Number(nextCym.parity)) ? Number(nextCym.parity) : -1) >= 0 ? 1 : -1;
            nextCym.geometry = nextCym.geometry === 'polar' ? 'polar' : 'rectangular';
            nextCym.enabled = Boolean(nextCym.enabled);
            nextCym.syncAudio = Boolean(nextCym.syncAudio);
            nextCym.sandEnabled = Boolean(nextCym.sandEnabled);
            nextCym.reliefEnabled = Boolean(nextCym.reliefEnabled);
            nextCym.alignmentEnabled = Boolean(nextCym.alignmentEnabled);
            nextCym.faradayWater = Boolean(nextCym.faradayWater);
            nextCym.jumpToSite = Boolean(nextCym.jumpToSite);
            nextCym.toneAudition = Boolean(nextCym.toneAudition);
            return { ...state, cymatics: nextCym };
        }
        case 'SET_PRINT3D': {
            const patch = action.patch || {};
            const base = state.print3d || { ...DEFAULT_PRINT3D_STATE };
            const nextP3 = { ...base, ...patch };
            const matchedPrinter = PRINTER_PRESETS.find((p) => p.id === nextP3.printerId);
            if (matchedPrinter) {
                nextP3.printerId = matchedPrinter.id;
                if (patch.printerId !== undefined && patch.printerId !== base.printerId && patch.minWallMm === undefined) {
                    nextP3.minWallMm = matchedPrinter.minWallMm;
                }
            } else {
                nextP3.printerId = base.printerId || DEFAULT_PRINT3D_STATE.printerId;
            }
            if (patch.minWallMm !== undefined) {
                const rawWall = Number(patch.minWallMm);
                nextP3.minWallMm = Number.isFinite(rawWall) && rawWall > 0 ? clamp(rawWall, 0.4, 5.0) : base.minWallMm;
            }
            nextP3.mode = nextP3.mode === 'single-piece' ? 'single-piece' : 'sectional';
            if (patch.scale !== undefined) {
                if (patch.scale === 'auto') {
                    nextP3.scale = 'auto';
                } else {
                    const numScale = Number(patch.scale);
                    nextP3.scale = Number.isFinite(numScale) && numScale > 0 ? numScale : base.scale;
                }
            }
            nextP3.carveOpenings = Boolean(nextP3.carveOpenings);
            nextP3.registrationPins = Boolean(nextP3.registrationPins);
            nextP3.embossCymaticRelief = Boolean(nextP3.embossCymaticRelief);
            nextP3.lastExportNote = String(nextP3.lastExportNote ?? '');
            return { ...state, print3d: nextP3 };
        }
        case 'REPORT_SAFE_ERROR':
            // Never discard retainedProject or current pose/model on cancel or corrupt input!
            return {
                ...state,
                banner: formatErrorBanner(action.error, {
                    cancelled: Boolean(action.cancelled),
                    retained: Boolean(state.retainedProject || state.revisionId),
                }),
            };
        case 'SHOW_BANNER':
            return { ...state, banner: action.banner ?? null };
        case 'DISMISS_BANNER':
            return { ...state, banner: null };
        case 'SET_AUTOSAVE':
            return {
                ...state,
                autosave: {
                    ...state.autosave,
                    ...(action.patch || {}),
                },
            };
        default:
            return state;
    }
}

export function handleKeyCommand(state, key, opts = {}) {
    if (opts.inTextInput) return { state, command: null, handled: false };
    if (key === 'h' || key === 'H') {
        const next = reduceExperienceState(state, { type: 'TOGGLE_QUIET_VIEW' });
        return { state: next, command: { type: 'quiet-view', enabled: next.quietView }, handled: true };
    }
    if (key === 'c' || key === 'C') {
        return { state, command: { type: 'clap-here' }, handled: true };
    }
    if (key === 'b' || key === 'B') {
        return { state, command: { type: 'audition-bay' }, handled: true };
    }
    if (key === '?') {
        const next = reduceExperienceState(state, {
            type: state.walkthrough?.active ? 'TOUR_CLOSE' : 'TOUR_START',
        });
        return { state: next, command: { type: 'tour-toggle', active: next.walkthrough.active }, handled: true };
    }
    if (key === 'Escape') {
        if (state.stillCapture?.active) {
            const next = reduceExperienceState(state, { type: 'CLEAR_STILL_CAPTURE' });
            return { state: next, command: { type: 'cancel-still' }, handled: true };
        }
        if (state.quietView) {
            const next = reduceExperienceState(state, { type: 'TOGGLE_QUIET_VIEW', value: false });
            return { state: next, command: { type: 'quiet-view', enabled: false }, handled: true };
        }
        if (state.walkthrough?.active) {
            const next = reduceExperienceState(state, { type: 'TOUR_CLOSE' });
            return { state: next, command: { type: 'tour-close' }, handled: true };
        }
        if (state.activeDrawer) {
            const next = reduceExperienceState(state, { type: 'CLOSE_DRAWER' });
            return { state: next, command: { type: 'close-drawer' }, handled: true };
        }
        if (state.selectedEntity) {
            const next = reduceExperienceState(state, { type: 'SELECT_ENTITY', selection: null });
            return { state: next, command: { type: 'clear-selection' }, handled: true };
        }
        return { state, command: null, handled: false };
    }
    if (/^[1-6]$/.test(key)) {
        const beatIndex = Number(key) - 1;
        return { state, command: { type: 'jump-beat', beatIndex }, handled: true };
    }
    return { state, command: null, handled: false };
}

// ============================================================================
// SAFE PARTIAL-RESTORE & ERROR BANNERS
// ============================================================================

export function formatProvenanceBanner(provenance) {
    if (!provenance || !provenance.partial) return null;
    const missing = Array.isArray(provenance.missing) ? provenance.missing : [];
    const missingDescriptions = missing.map((key) => ({
        key,
        text: MISSING_ITEM_LABELS[key] || `${key} (not present in saved file; not fabricated)`,
    }));
    const sourceLabel = provenance.restoredFrom || 'previous format';
    const note = Array.isArray(provenance.notes) && provenance.notes.length
        ? provenance.notes[0]
        : `Restored available settings from ${sourceLabel}. Missing items were not fabricated.`;
    return {
        kind: 'partial-restore',
        title: `Partial restore from ${sourceLabel}`,
        message: note,
        missing: missingDescriptions,
        dismissed: false,
    };
}

export function formatErrorBanner(error, { cancelled = false, retained = true } = {}) {
    const raw = typeof error === 'string' ? error : error?.message || 'Could not open that file.';
    const prefix = retained ? 'Previous project retained. ' : '';
    return {
        kind: cancelled ? 'info' : 'error',
        title: cancelled ? 'Import cancelled' : 'Could not load input',
        message: cancelled
            ? `${prefix}No changes were applied.`
            : `${prefix}${raw}`,
        missing: [],
        dismissed: false,
    };
}
