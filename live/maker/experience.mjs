import { strataPlate } from '../strata.mjs';

// Modular UI & Interactive Spatial-Exploration Shell for Cantus (cantus/architecture/2).
// Pure ESM: all state controllers, explanation/delta engines, and HTML/SVG renderers
// run cleanly in Node.js (for unit tests) and in the browser (via ExperienceShell).
// Zero composer/piece hardcoding; reads MusicalAnalysis, Recipe, and BuildingModel directly.

import { places } from '../atlas/catalog.mjs';
import {
    ARCHITECTURAL_PROPOSAL_IDS,
    BOOLEAN_RULE_KEYS,
    SCALAR_RULE_KEYS,
    SECTION_EDIT_OPS,
    addCuratorOverride,
    normalizeProposalId,
    removeCuratorOverride,
} from './schema.mjs';
import { applySectionEdits } from './analysis.mjs';
import { generateBuildingModel } from './proposals.mjs';

// ============================================================================
// CONSTANTS & CATALOGS
// ============================================================================

export const EXPERIENCE_MODES = Object.freeze([
    { id: 'free-walk', label: 'Free Walk', description: 'Explore every room and corner at your own pace.' },
    { id: 'follow-piece', label: 'Follow the Piece', description: 'Move along the architectural sequence in time with the music.' },
    { id: 'inspect', label: 'Inspect', description: 'Select any wall, pier, opening, room, or joint to see why it is there.' },
]);

export const LIGHTING_MODES = Object.freeze([
    { id: 'morning-sun', label: 'Morning Sun', azimuthDeg: 102, altitudeDeg: 32 },
    { id: 'overcast-sky', label: 'Overcast Sky', azimuthDeg: 180, altitudeDeg: 58 },
]);

export const DIAGNOSTIC_MODES = Object.freeze([
    { id: 'architectural', label: 'Architectural Finish' },
    { id: 'plain-plaster', label: 'Plain Plaster Clay' },
]);

export const QUALITY_PRESETS = Object.freeze([
    { id: 'low', label: 'Low' },
    { id: 'default', label: 'Default' },
    { id: 'high', label: 'High' },
]);

export const EYE_HEIGHT_PRESETS = Object.freeze([
    { id: 'standing', value: 1.6, label: '1.60 m Standing' },
    { id: 'lowered', value: 1.2, label: '1.20 m Lowered' },
]);

export const ACOUSTIC_SOURCES = Object.freeze([
    { id: 'silence', label: 'Silence' },
    { id: 'bwv-846', label: 'BWV 846 Example' },
    { id: 'local-recording', label: 'Authorized Local Recording' },
    { id: 'test-impulse', label: 'Nonmusical Test Impulse' },
]);

export const ACOUSTIC_DISCLAIMER =
    'Acoustic figures (EDT, T30, C80, and early arrival) are geometric room-model approximations based on surface absorption and portal coupling, not site measurements.';

const PROPOSAL_META = Object.freeze({
    'returning-court': {
        title: 'Returning Court',
        subtitle: 'Cloister ambulatory around a planted court',
        group: 'proposals',
    },
    'branching-hall': {
        title: 'Branching Hall',
        subtitle: 'Twin timber frames diverging around voice splits',
        group: 'proposals',
    },
    'excavated-terrace': {
        title: 'Excavated Terrace',
        subtitle: 'Stepped earth-cut chambers with transverse sky courts',
        group: 'proposals',
    },
    'cymatic-hall': {
        title: 'Cymatic Hall',
        subtitle: 'Legacy vibrating-plate column hall',
        group: 'legacy',
    },
});

export const PROPOSAL_CATALOG = Object.freeze([
    ...ARCHITECTURAL_PROPOSAL_IDS.map((id) => ({
        id,
        title: PROPOSAL_META[id]?.title ?? id,
        subtitle: PROPOSAL_META[id]?.subtitle ?? '',
        group: PROPOSAL_META[id]?.group ?? 'proposals',
    })),
    ...places.map((p) => ({
        id: p.id,
        title: p.title,
        subtitle: `${p.type} · ${p.site}`,
        group: 'precedents',
    })),
]);

export const RULE_META = Object.freeze({
    topology: {
        key: 'topology',
        label: 'Form & Return',
        plain: 'Closes or opens the overall path based on whether the piece returns to its opening material.',
    },
    phrasing: {
        key: 'phrasing',
        label: 'Voice Split & Phrasing',
        plain: 'Splits the gallery into twin branches when independent registers diverge.',
    },
    motifs: {
        key: 'motifs',
        label: 'Paired Motifs & Breaks',
        plain: 'Pairs deep court reveals for repeating motifs and seals one reveal where the pattern breaks.',
    },
    register: {
        key: 'register',
        label: 'Register & Contour',
        plain: 'Modulates soffit heights, eave contrast, or terrace steps with pitch register.',
    },
    rhythm: {
        key: 'rhythm',
        label: 'Within-Bay Rhythm',
        plain: 'Shifts clerestory daylight slits and timber batten spacing to match onset timing.',
    },
    tonal: {
        key: 'tonal',
        label: 'Harmonic Shifts & Coda',
        plain: 'Places limestone threshold bands at harmonic turns and extends the resting chamber for a sustained coda.',
    },
    energy: {
        key: 'energy',
        label: 'Energy Climax',
        plain: 'Raises at most one asymmetric lantern volume at the strongest energy peak.',
    },
    timbre: {
        key: 'timbre',
        label: 'Timbre & Silence',
        plain: 'Adjusts acoustic slat openness with brightness and opens sky cuts during sustained silence.',
    },
    plateInfluence: {
        key: 'plateInfluence',
        label: 'Plate Modulation',
        plain: 'Optional secondary vibrating-plate displacement of stepping stones, piers, and soffit camber.',
    },
    sourceInfluence: {
        key: 'sourceInfluence',
        label: 'Overall Musical Influence',
        plain: 'Blends every music-driven dimension against the neutral architectural baseline (0% = neutral).',
    },
});

export const MISSING_ITEM_LABELS = Object.freeze({
    'high-res-analysis': 'High-resolution musical analysis (not stored in v1; not fabricated)',
    'source-recording': 'Original audio recording (stays on your device; re-open to hear)',
    'semantic-model': 'Full semantic building model (rebuilt from preserved recipe settings)',
    'printed-score-pages': 'Original printed score pages (re-open pages to review notation)',
    'musical-analysis': 'Musical analysis (precedent snapshot had no musical source attached)',
    plate: 'Vibrating plate parameters (using neutral default)',
    'room-fit': 'Measured room-fit calibration (not present in snapshot; not fabricated)',
});

export const KEYBOARD_SHORTCUTS = Object.freeze([
    { keys: 'W A S D', action: 'Walk forward, left, back, right' },
    { keys: 'Arrow Keys', action: 'Turn and look around' },
    { keys: 'H', action: 'Toggle Quiet View (hide all controls)' },
    { keys: 'Esc', action: 'Restore controls or close active drawer' },
    { keys: '1 – 6', action: 'Jump to spatial beats along the route' },
    { keys: 'Tab / Enter / Space', action: 'Navigate and activate controls by keyboard' },
]);

// ============================================================================
// UTILITY HELPERS
// ============================================================================

const clamp = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));

export function escapeHtml(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

export function shortRevisionId(revisionId) {
    if (typeof revisionId !== 'string' || !revisionId.trim()) return 'unbuilt';
    return revisionId.trim().slice(0, 8);
}

export function formatTimeSec(sec) {
    if (!Number.isFinite(sec) || sec < 0) return '0:00';
    const whole = Math.floor(sec);
    const mins = Math.floor(whole / 60);
    const rem = (sec - mins * 60).toFixed(1).padStart(4, '0');
    return `${mins}:${rem}`;
}

export function formatIntervalSec(interval) {
    if (!Array.isArray(interval) || interval.length !== 2) return 'Whole building / neutral baseline';
    if (!Number.isFinite(interval[0]) || !Number.isFinite(interval[1])) return 'Whole building / neutral baseline';
    return `${formatTimeSec(interval[0])} – ${formatTimeSec(interval[1])}`;
}

export function formatConfidence(confidence) {
    const pct = Math.round(clamp(Number.isFinite(confidence) ? confidence : 0, 0, 1) * 100);
    const tier = pct >= 75 ? 'High' : pct >= 45 ? 'Moderate' : 'Low';
    return { percent: pct, label: `${pct}%`, tier };
}

export function parseRuleKeyFromOffSwitch(offSwitch) {
    if (typeof offSwitch !== 'string' || !offSwitch.trim()) return null;
    const cleaned = offSwitch.replace(/^recipe\.rules\./, '').replace(/^rules\./, '').trim();
    if (BOOLEAN_RULE_KEYS.includes(cleaned) || SCALAR_RULE_KEYS.includes(cleaned)) return cleaned;
    return null;
}

export function formatCoords(coords) {
    if (!Array.isArray(coords) || coords.length < 3) return '—';
    const [x, y, z] = coords;
    if (![x, y, z].every(Number.isFinite)) return '—';
    return `X ${x.toFixed(2)} m, Y ${y.toFixed(2)} m, Z ${z.toFixed(2)} m`;
}

// ============================================================================
// STATE CONTROLLER (PURE REDUCER + STORE)
// ============================================================================

export function defaultEntrancePose(model) {
    const wp = model?.circulation?.waypoints?.[0];
    if (wp && Number.isFinite(wp.x) && Number.isFinite(wp.z)) {
        return {
            x: wp.x,
            y: Number.isFinite(wp.y) ? wp.y : 1.6,
            z: wp.z,
            yaw: Number.isFinite(wp.yaw) ? wp.yaw : 0,
            pitch: Number.isFinite(wp.pitch) ? wp.pitch : 0,
        };
    }
    return { x: -9.0, y: 1.6, z: 16.8, yaw: 0, pitch: -0.05 };
}

function polygonAreaXZ(poly) {
    if (!Array.isArray(poly) || poly.length < 3) return Infinity;
    let sum = 0;
    for (let i = 0; i < poly.length; i++) {
        const [x0, z0] = poly[i];
        const [x1, z1] = poly[(i + 1) % poly.length];
        sum += x0 * z1 - x1 * z0;
    }
    return Math.abs(sum) * 0.5;
}

function pointNearPolyEdge2D(x, z, poly, eps = 1e-3) {
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
        const [xi, zi] = poly[i];
        const [xj, zj] = poly[j];
        const dx = xj - xi;
        const dz = zj - zi;
        const len2 = dx * dx + dz * dz;
        if (len2 > 1e-12) {
            const t = clamp(((x - xi) * dx + (z - zi) * dz) / len2, 0, 1);
            if (Math.hypot(x - (xi + t * dx), z - (zi + t * dz)) <= eps) return true;
        }
    }
    return false;
}

export function findRoomAtPoint(model, x, z, y = null) {
    if (!model?.rooms?.length || !Number.isFinite(x) || !Number.isFinite(z)) return null;
    const candidates = [];
    for (const room of model.rooms) {
        if (!Array.isArray(room.polygonXZ) || room.polygonXZ.length < 3) continue;
        if (!pointInPoly2D(x, z, room.polygonXZ) && !pointNearPolyEdge2D(x, z, room.polygonXZ, 0.05)) {
            continue;
        }
        // Check vertical containment when y is supplied (allow generous margin for eye height)
        if (Number.isFinite(y)) {
            const fY = Number.isFinite(room.floorY) ? room.floorY : -2;
            const cY = Number.isFinite(room.ceilingY) ? room.ceilingY : fY + 24;
            if (y < fY - 0.5 || y > cY + 1.0) continue;
        }
        const isInterior = room.kind === 'interior';
        const isCovered = room.kind === 'covered-exterior' || room.kind === 'service';
        const priority = isInterior ? 0 : isCovered ? 1 : 2;
        const volume = Number.isFinite(room.clearVolumeM3) && room.clearVolumeM3 > 0
            ? room.clearVolumeM3
            : polygonAreaXZ(room.polygonXZ) * Math.max(1, (room.ceilingY ?? 6) - (room.floorY ?? 0));
        candidates.push({ room, priority, volume });
    }
    if (!candidates.length) return null;
    candidates.sort((a, b) => a.priority - b.priority || a.volume - b.volume);
    return candidates[0].room;
}

function pointInPoly2D(x, z, poly) {
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
        const [xi, zi] = poly[i];
        const [xj, zj] = poly[j];
        const intersect = zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi;
        if (intersect) inside = !inside;
    }
    return inside;
}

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
            diagnostic: initial.materialMode === 'plain-plaster' ? 'plain-plaster' : 'architectural',
            quality: 'default',
            eyeHeight: 1.6,
            levelVerticals: true,
            reducedMotion: Boolean(initial.reducedMotion ?? false),
        },
        acoustics: {
            dryWet: 'room',
            levelMatched: true,
            poseSlot: 'A',
            poseA: null,
            poseB: null,
            returnCutSealed: false,
            metrics: initial.acousticMetrics ?? null,
        },
        ruleComparison: {
            ruleKey: null,
            delta: null,
        },
        banner: initial.banner ?? null,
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
        case 'SET_DRAWER':
            return {
                ...state,
                quietView: false,
                activeDrawer:
                    action.toggle && state.activeDrawer === action.drawer
                        ? null
                        : (action.drawer ?? null),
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
                acoustics: { ...state.acoustics, poseA:null, poseB:null, poseSlot:'A' },
                ruleComparison: { ruleKey: null, delta: null },
            };
        }
        case 'SYNC_PROJECT': {
            const nextModel = action.model ?? model;
            const rev = action.revisionId || nextModel?.revisionId || state.revisionId;
            const nextPose = action.pose ?? state.pose;
            const room = findRoomAtPoint(nextModel, nextPose.x, nextPose.z) || nextModel?.rooms?.[0] || null;
            return {
                ...state,
                selectedSectionId: action.analysis?.sections?.some(s=>s.id===state.selectedSectionId)
                    ? state.selectedSectionId : action.analysis?.sections?.[0]?.id ?? null,
                sourceTitle: action.sourceTitle ?? state.sourceTitle,
                revisionId: rev,
                shortRevisionId: shortRevisionId(rev),
                proposalId: normalizeProposalId(action.proposalId || nextModel?.proposalId || state.proposalId),
                currentRoomId: room?.id ?? state.currentRoomId,
                currentRoomName: room?.name ?? state.currentRoomName,
                currentBeat: room?.beat ?? state.currentBeat,
                pose: nextPose,
                retainedProject: action.project ?? state.retainedProject,
                canResume: Boolean(action.project ?? state.retainedProject),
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
            const room = findRoomAtPoint(model, nextPose.x, nextPose.z, nextPose.y);
            return {
                ...state,
                pose: nextPose,
                poseHistory: history,
                walkTarget: action.clearTarget ? null : state.walkTarget,
                currentRoomId: room?.id ?? state.currentRoomId,
                currentRoomName: room?.name ?? state.currentRoomName,
                currentBeat: room?.beat ?? state.currentBeat,
            };
        }
        case 'UNDO_MOVE': {
            if (!state.poseHistory.length) return state;
            const prev = state.poseHistory[state.poseHistory.length - 1];
            const room = findRoomAtPoint(model, prev.x, prev.z);
            return {
                ...state,
                pose: prev,
                poseHistory: state.poseHistory.slice(0, -1),
                walkTarget: null,
                currentRoomId: room?.id ?? state.currentRoomId,
                currentRoomName: room?.name ?? state.currentRoomName,
                currentBeat: room?.beat ?? state.currentBeat,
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
        case 'SET_VIEW': {
            const nextView = { ...state.view, ...action.patch };
            if (!LIGHTING_MODES.some((m) => m.id === nextView.lighting)) nextView.lighting = state.view.lighting;
            if (!DIAGNOSTIC_MODES.some((m) => m.id === nextView.diagnostic)) nextView.diagnostic = state.view.diagnostic;
            if (!QUALITY_PRESETS.some((q) => q.id === nextView.quality)) nextView.quality = state.view.quality;
            return { ...state, view: nextView };
        }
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
            if (action.capturePose === 'A') nextAc.poseA = { ...state.pose, roomName: state.currentRoomName };
            if (action.capturePose === 'B') nextAc.poseB = { ...state.pose, roomName: state.currentRoomName };
            return { ...state, acoustics: nextAc };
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
    if (key === 'Escape') {
        if (state.quietView) {
            const next = reduceExperienceState(state, { type: 'TOGGLE_QUIET_VIEW', value: false });
            return { state: next, command: { type: 'quiet-view', enabled: false }, handled: true };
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

// ============================================================================
// SOURCE-TO-ARCHITECTURE EXPLANATION & INTERVENTION ENGINE
// ============================================================================

export function resolveEntity(model, selection) {
    if (!model || !selection) return null;
    const id = typeof selection === 'string' ? selection : selection.id;
    const kindHint = typeof selection === 'string' ? null : selection.kind;
    if (!id) return null;

    if (!kindHint || kindHint === 'room') {
        const room = model.rooms?.find((r) => r.id === id);
        if (room) {
            const poly = room.polygonXZ || [];
            const cx = poly.length ? poly.reduce((s, p) => s + p[0], 0) / poly.length : 0;
            const cz = poly.length ? poly.reduce((s, p) => s + p[1], 0) / poly.length : 0;
            return {
                kind: 'room',
                id: room.id,
                name: room.name,
                roomId: room.id,
                roomName: room.name,
                beat: room.beat ?? null,
                coordinates: [cx, room.floorY ?? 0, cz],
                structuralRole: room.kind === 'open-court' ? 'open courtyard' : 'spatial chamber',
                acousticRole: room.kind === 'open-court' ? 'open-sky acoustic sink' : 'coupled acoustic cell',
                dimensions: room.ceilingY != null
                    ? `Clear height ${(room.ceilingY - (room.floorY ?? 0)).toFixed(2)} m · Volume ${room.clearVolumeM3 ?? '—'} m³`
                    : `Open sky · Nominal volume ${room.clearVolumeM3 ?? '—'} m³`,
                raw: room,
            };
        }
    }

    if (!kindHint || kindHint === 'opening') {
        const op = model.openings?.find((o) => o.id === id);
        if (op) {
            const host = model.elements?.find((e) => e.id === (op.hostElementId || op.elementId));
            const room = model.rooms?.find((r) => r.id === host?.roomId || op.connectsRooms?.includes(r.id));
            return {
                kind: 'opening',
                id: op.id,
                name: op.sealed
                    ? `Sealed Reveal (${op.id})`
                    : `${op.kind.replace(/-/g, ' ')} (${op.id})`,
                roomId: room?.id ?? host?.roomId ?? 'site',
                roomName: room?.name ?? 'Exterior / Court',
                beat: room?.beat ?? null,
                coordinates: op.center || [0, op.sillY ?? 0, 0],
                structuralRole: op.sealed ? 'recessed masonry infill' : 'wall aperture / portal',
                acousticRole: op.sealed
                    ? 'reflective sealed reveal'
                    : op.glazed
                      ? 'glazed daylight aperture'
                      : 'open acoustic portal',
                dimensions: `${(op.width ?? 0).toFixed(2)} m W × ${(op.height ?? 0).toFixed(2)} m H · Reveal ${(op.revealDepth ?? 0).toFixed(2)} m`,
                raw: op,
            };
        }
    }

    if (!kindHint || kindHint === 'joint') {
        const jt = model.joints?.find((j) => j.id === id);
        if (jt) {
            const firstEl = model.elements?.find((e) => jt.elementIds?.includes(e.id));
            const room = model.rooms?.find((r) => r.id === firstEl?.roomId);
            return {
                kind: 'joint',
                id: jt.id,
                name: `${jt.code} · ${jt.name}`,
                roomId: room?.id ?? firstEl?.roomId ?? 'site',
                roomName: room?.name ?? 'Building envelope',
                beat: room?.beat ?? null,
                coordinates: jt.position || [0, 0, 0],
                structuralRole: 'architectural construction joint',
                acousticRole: 'material seam / junction',
                dimensions: jt.materials ? jt.materials.join(' → ') : 'Detail joint',
                raw: jt,
            };
        }
    }

    if (!kindHint || kindHint === 'element') {
        const el = model.elements?.find((e) => e.id === id);
        if (el) {
            const room = model.rooms?.find((r) => r.id === el.roomId);
            const coords = el.solid?.origin || (el.bounds
                ? [
                      0.5 * (el.bounds.low[0] + el.bounds.high[0]),
                      el.bounds.low[1],
                      0.5 * (el.bounds.low[2] + el.bounds.high[2]),
                  ]
                : [0, 0, 0]);
            const sz = el.size || el.solid?.size;
            return {
                kind: 'element',
                id: el.id,
                name: `${el.kind.replace(/-/g, ' ')} (${el.id})`,
                roomId: room?.id ?? el.roomId ?? 'site',
                roomName: room?.name ?? 'Site / Envelope',
                beat: room?.beat ?? null,
                coordinates: coords,
                structuralRole: el.structuralRole || 'enclosure',
                acousticRole: el.acousticRole || 'wall',
                dimensions: Array.isArray(sz)
                    ? `${sz[0].toFixed(2)} × ${sz[1].toFixed(2)} × ${sz[2].toFixed(2)} m`
                    : 'Parametric solid',
                raw: el,
            };
        }
    }

    return null;
}

export function findEarlierOccurrence(model, analysis, entity) {
    if (!model || !entity) {
        return { available: false, summary: 'No recurring earlier occurrence for this element.' };
    }

    // 1. Opening with bayIndex (e.g. paired aperture or sealed reveal in bay 33 -> earlier paired bay)
    if (entity.kind === 'opening' && Number.isFinite(entity.raw?.bayIndex)) {
        const curBay = entity.raw.bayIndex;
        const family = (model.openings || []).filter(
            (o) =>
                Number.isFinite(o.bayIndex) &&
                ['paired-aperture', 'sealed-reveal', 'single-aperture'].includes(o.kind),
        );
        const earlier = family
            .filter((o) => o.bayIndex < curBay && !o.sealed)
            .sort((a, b) => a.bayIndex - b.bayIndex)[0];
        if (earlier) {
            const familyIds = family.map((o) => o.id);
            return {
                available: true,
                earlierId: earlier.id,
                earlierLabel: `Bay ${earlier.bayIndex + 1} paired reveal (${earlier.id})`,
                familyIds,
                lookAt: earlier.center,
                summary: entity.raw.sealed
                    ? `This sealed reveal breaks the paired opening pattern established earlier at Bay ${earlier.bayIndex + 1}.`
                    : `Repeats the paired reveal family first established at Bay ${earlier.bayIndex + 1}.`,
            };
        }
    }

    // 2. Opening of same kind earlier in sequence
    if (entity.kind === 'opening') {
        const sameKind = (model.openings || []).filter((o) => o.kind === entity.raw?.kind);
        const idx = sameKind.findIndex((o) => o.id === entity.id);
        if (idx > 0) {
            const earlier = sameKind[0];
            return {
                available: true,
                earlierId: earlier.id,
                earlierLabel: `${earlier.kind.replace(/-/g, ' ')} (${earlier.id})`,
                familyIds: sameKind.map((o) => o.id),
                lookAt: earlier.center,
                summary: `Part of a recurring family of ${sameKind.length} ${entity.raw.kind.replace(/-/g, ' ')} openings; first occurs at ${earlier.id}.`,
            };
        }
    }

    // 3. Room linked to returning section or earlier beat
    if (entity.kind === 'room') {
        const secIds = entity.raw?.sectionIds || [];
        if (analysis?.sections?.length && secIds.length) {
            const curSec = analysis.sections.find((s) => secIds.includes(s.id));
            if (curSec) {
                const baseLetter = curSec.label.replace(/'$/, '');
                const earlierSec = analysis.sections.find(
                    (s) => s.id !== curSec.id && s.start < curSec.start && s.label.replace(/'$/, '') === baseLetter,
                );
                if (earlierSec) {
                    const earlierRoom = model.rooms?.find(
                        (r) => r.id !== entity.id && r.sectionIds?.includes(earlierSec.id),
                    );
                    if (earlierRoom) {
                        const resolved = resolveEntity(model, { kind: 'room', id: earlierRoom.id });
                        return {
                            available: true,
                            earlierId: earlierRoom.id,
                            earlierLabel: `${earlierRoom.name} (${earlierSec.label})`,
                            familyIds: [earlierRoom.id, entity.id],
                            lookAt: resolved?.coordinates || [0, 1.6, 0],
                            summary: `Echoes earlier section "${earlierSec.label}" (${formatIntervalSec([earlierSec.start, earlierSec.end])}) in ${earlierRoom.name}.`,
                        };
                    }
                }
            }
        }
        // Return room -> Entry vestibule sightline pair
        if (entity.beat === '06-return' || /return/i.test(entity.id)) {
            const entryRoom = model.rooms?.find((r) => r.beat === '01-entry' || /entry/i.test(r.id));
            if (entryRoom && entryRoom.id !== entity.id) {
                const resolved = resolveEntity(model, { kind: 'room', id: entryRoom.id });
                return {
                    available: true,
                    earlierId: entryRoom.id,
                    earlierLabel: entryRoom.name,
                    familyIds: [entryRoom.id, entity.id],
                    lookAt: resolved?.coordinates || [-9, 1.6, 12],
                    summary: `Closes the architectural loop back toward ${entryRoom.name}, 6.0 m across the return screen.`,
                };
            }
        }
    }

    // 4. Element of same kind/material earlier in the model
    if (entity.kind === 'element') {
        const sameFamily = (model.elements || []).filter(
            (e) => e.kind === entity.raw?.kind && e.structuralRole === entity.raw?.structuralRole,
        );
        const idx = sameFamily.findIndex((e) => e.id === entity.id);
        if (idx > 0) {
            const earlier = sameFamily[0];
            const resolved = resolveEntity(model, { kind: 'element', id: earlier.id });
            return {
                available: true,
                earlierId: earlier.id,
                earlierLabel: `${earlier.kind} (${earlier.id})`,
                familyIds: sameFamily.slice(0, 12).map((e) => e.id),
                lookAt: resolved?.coordinates || [0, 1.6, 0],
                summary: `Shares structural family with ${sameFamily.length} ${entity.raw.kind} elements; first instance is ${earlier.id}.`,
            };
        }
    }

    return { available: false, summary: 'This is the first or sole occurrence of its architectural family.' };
}

export function explainEntity(model, analysis, recipe, selection) {
    const entity = resolveEntity(model, selection);
    if (!entity) return null;

    const allProv = Array.isArray(model?.provenance) ? model.provenance : [];
    let matchedProv = allProv.filter((p) => {
        if (entity.kind === 'opening' && p.openingIds?.includes(entity.id)) return true;
        if (entity.kind === 'element' && p.elementIds?.includes(entity.id)) return true;
        if (entity.kind === 'joint' && entity.raw?.elementIds?.some((eid) => p.elementIds?.includes(eid))) return true;
        if (entity.kind === 'room') {
            const roomElIds = new Set((model.elements || []).filter((e) => e.roomId === entity.id).map((e) => e.id));
            if (p.elementIds?.some((eid) => roomElIds.has(eid))) return true;
        }
        return false;
    });

    // Fallback: if an element/opening/joint has no direct provenance ID match, inherit its owning room's provenance
    if (matchedProv.length === 0 && entity.roomId && entity.roomId !== 'site') {
        const roomElIds = new Set((model.elements || []).filter((e) => e.roomId === entity.roomId).map((e) => e.id));
        const roomOpIds = new Set(
            (model.openings || [])
                .filter((o) => roomElIds.has(o.hostElementId || o.elementId) || o.connectsRooms?.includes(entity.roomId))
                .map((o) => o.id),
        );
        matchedProv = allProv.filter(
            (p) => p.elementIds?.some((eid) => roomElIds.has(eid)) || p.openingIds?.some((oid) => roomOpIds.has(oid)),
        );
    }

    const primary = matchedProv[0] || null;
    const ruleKey = primary
        ? parseRuleKeyFromOffSwitch(primary.offSwitch) ||
          (primary.rule === 'plate' ? 'plateInfluence' : BOOLEAN_RULE_KEYS.includes(primary.rule) ? primary.rule : 'sourceInfluence')
        : 'sourceInfluence';

    const confidence = formatConfidence(primary?.confidence ?? (analysis?.topology?.confidence ?? 0));
    const interval = primary?.timeIntervalSec ?? null;
    const whyHere = primary?.reason ||
        `Part of the ${model.title || model.proposalId} architectural baseline (${entity.structuralRole}).`;

    const earlier = findEarlierOccurrence(model, analysis, entity);

    const existingOverride = (recipe?.curatorOverrides || []).find(
        (o) => o.targetId === entity.id && o.enabled !== false,
    );

    return {
        entity,
        whyHere,
        musicalInterval: formatIntervalSec(interval),
        timeIntervalSec: interval,
        musicalFeature: primary?.musicalFeature || 'baseline.architecture',
        confidence,
        structuralRole: entity.structuralRole,
        acousticRole: entity.acousticRole,
        coordinatesText: formatCoords(entity.coordinates),
        dimensions: entity.dimensions,
        ruleKey,
        ruleMeta: RULE_META[ruleKey] || RULE_META.sourceInfluence,
        provenanceEntries: matchedProv,
        earlier,
        curatorPin: {
            pinned: Boolean(existingOverride),
            overrideId: existingOverride?.id ?? `pin-${entity.id}`,
            removable: true,
            targetId: entity.id,
            property: primary?.parameter || (entity.kind === 'opening' ? 'sealed' : 'position'),
            value: primary?.computedValue ?? entity.coordinates,
            reason: existingOverride?.reason || `Curator kept ${entity.name} during regeneration.`,
        },
    };
}

// ============================================================================
// RULE OFF-SWITCH DELTA COMPARISON ("Compare without this influence")
// ============================================================================

function modelSummaryMetrics(model) {
    const bounds = model?.bounds;
    const maxHeightM = bounds?.high && bounds?.low ? bounds.high[1] - bounds.low[1] : 0;
    const openingCount = Array.isArray(model?.openings) ? model.openings.length : 0;
    const sealedCount = Array.isArray(model?.openings)
        ? model.openings.filter((o) => o.sealed).length
        : 0;
    const primaryRoute = model?.circulation?.routes?.find((r) => r.kind === 'primary') || model?.circulation?.routes?.[0];
    const routeLengthM = Number(primaryRoute?.totalLengthM) || 0;
    const roomCount = Array.isArray(model?.rooms) ? model.rooms.length : 0;
    const totalVolumeM3 = (model?.rooms || []).reduce((s, r) => s + (Number(r.clearVolumeM3) || 0), 0);
    const elementCount = Array.isArray(model?.elements) ? model.elements.length : 0;
    return {
        maxHeightM: Number(maxHeightM.toFixed(3)),
        openingCount,
        sealedCount,
        routeLengthM: Number(routeLengthM.toFixed(3)),
        roomCount,
        totalVolumeM3: Number(totalVolumeM3.toFixed(1)),
        elementCount,
    };
}

export function computeRuleDelta(baseModel, offModel, ruleKey) {
    const base = modelSummaryMetrics(baseModel);
    const off = modelSummaryMetrics(offModel);

    const heightDeltaM = Number((off.maxHeightM - base.maxHeightM).toFixed(3));
    const openingCountDelta = off.openingCount - base.openingCount;
    const sealedCountDelta = off.sealedCount - base.sealedCount;
    const routeLengthDeltaM = Number((off.routeLengthM - base.routeLengthM).toFixed(3));
    const volumeDeltaM3 = Number((off.totalVolumeM3 - base.totalVolumeM3).toFixed(1));
    const elementCountDelta = off.elementCount - base.elementCount;

    // Also check if any opening positions/sizes shifted even when counts match
    let maxOpeningShiftM = 0;
    if (Array.isArray(baseModel?.openings) && Array.isArray(offModel?.openings)) {
        const offById = new Map(offModel.openings.map((o) => [o.id, o]));
        for (const o of baseModel.openings) {
            const other = offById.get(o.id);
            if (!other || !o.center || !other.center) continue;
            const d = Math.hypot(
                other.center[0] - o.center[0],
                other.center[1] - o.center[1],
                other.center[2] - o.center[2],
            );
            if (d > maxOpeningShiftM) maxOpeningShiftM = d;
        }
    }
    maxOpeningShiftM = Number(maxOpeningShiftM.toFixed(3));

    const changed =
        Math.abs(heightDeltaM) >= 0.01 ||
        openingCountDelta !== 0 ||
        sealedCountDelta !== 0 ||
        Math.abs(routeLengthDeltaM) >= 0.01 ||
        Math.abs(volumeDeltaM3) >= 0.5 ||
        elementCountDelta !== 0 ||
        maxOpeningShiftM >= 0.01;

    const ruleLabel = RULE_META[ruleKey]?.label || ruleKey;
    const parts = [];
    if (Math.abs(heightDeltaM) >= 0.01) {
        parts.push(`height ${heightDeltaM > 0 ? '+' : ''}${heightDeltaM.toFixed(2)} m`);
    }
    if (openingCountDelta !== 0) {
        parts.push(`openings ${openingCountDelta > 0 ? '+' : ''}${openingCountDelta}`);
    }
    if (sealedCountDelta !== 0) {
        parts.push(`sealed reveals ${sealedCountDelta > 0 ? '+' : ''}${sealedCountDelta}`);
    }
    if (Math.abs(routeLengthDeltaM) >= 0.01) {
        parts.push(`route ${routeLengthDeltaM > 0 ? '+' : ''}${routeLengthDeltaM.toFixed(2)} m`);
    }
    if (maxOpeningShiftM >= 0.01 && parts.length === 0) {
        parts.push(`aperture shift up to ${maxOpeningShiftM.toFixed(2)} m`);
    }
    if (Math.abs(volumeDeltaM3) >= 0.5 && parts.length === 0) {
        parts.push(`volume ${volumeDeltaM3 > 0 ? '+' : ''}${volumeDeltaM3.toFixed(1)} m³`);
    }

    const summary = changed
        ? `Without ${ruleLabel}: ${parts.join(', ')}.`
        : `No change — turning off ${ruleLabel} produces no measurable architectural change for this source.`;

    return {
        ruleKey,
        ruleLabel,
        changed,
        base,
        off,
        heightDeltaM,
        openingCountDelta,
        sealedCountDelta,
        routeLengthDeltaM,
        volumeDeltaM3,
        elementCountDelta,
        maxOpeningShiftM,
        summary,
    };
}

export function compareWithoutRule(analysis, recipe, plate, ruleKey, generatorFn = generateBuildingModel) {
    if (!recipe || !ruleKey) {
        throw Error('compareWithoutRule requires a valid recipe and ruleKey.');
    }
    const offRecipe = structuredClone(recipe);
    if (BOOLEAN_RULE_KEYS.includes(ruleKey)) {
        offRecipe.rules[ruleKey] = false;
    } else if (SCALAR_RULE_KEYS.includes(ruleKey)) {
        offRecipe.rules[ruleKey] = 0;
    } else {
        throw Error(`Unknown rule key "${ruleKey}".`);
    }

    const baseModel = generatorFn(analysis, recipe, plate);
    const offModel = generatorFn(analysis, offRecipe, plate);
    const delta = computeRuleDelta(baseModel, offModel, ruleKey);
    return { ruleKey, offRecipe, baseModel, offModel, delta };
}

export function toggleCuratorPin(recipe, pinSpec) {
    const id = pinSpec.overrideId || `pin-${pinSpec.targetId}`;
    const exists = (recipe.curatorOverrides || []).some((o) => o.id === id);
    if (exists) {
        return {
            pinned: false,
            recipe: removeCuratorOverride(recipe, id),
        };
    }
    return {
        pinned: true,
        recipe: addCuratorOverride(recipe, {
            id,
            targetId: pinSpec.targetId,
            property: pinSpec.property || 'position',
            value: pinSpec.value ?? true,
            reason: pinSpec.reason || `Curator pinned ${pinSpec.targetId} during regeneration.`,
            enabled: true,
        }),
    };
}

// ============================================================================
// SECTION EDIT DISPATCH (PRESERVING UNRELATED LOCKS)
// ============================================================================

export function dispatchSectionEdit(analysis, recipe, edit) {
    if (!analysis || !recipe || !edit) {
        throw Error('dispatchSectionEdit requires analysis, recipe, and edit.');
    }
    if (!SECTION_EDIT_OPS.includes(edit.op)) {
        throw Error(`Unsupported section edit op "${edit.op}".`);
    }
    if (typeof edit.sectionId !== 'string' || !edit.sectionId.trim()) {
        throw Error('Section edit requires a non-empty sectionId.');
    }

    const nextRecipe = structuredClone(recipe);
    const entry = {
        id: edit.id || `se-${Date.now()}-${(nextRecipe.sectionEdits?.length ?? 0) + 1}`,
        op: edit.op,
        sectionId: edit.sectionId,
        payload: edit.payload ? structuredClone(edit.payload) : {},
        enabled: edit.enabled ?? true,
    };
    nextRecipe.sectionEdits = [...(nextRecipe.sectionEdits || []), entry];

    // Apply only the new edit to the current analysis (preserving all existing unrelated locks)
    const updatedAnalysis = applySectionEdits(analysis, [entry]);
    return {
        analysis: updatedAnalysis,
        recipe: nextRecipe,
        appliedEdit: entry,
    };
}

// ============================================================================
// INTERACTIVE SVG: LINKED MUSICAL TIME RULER
// ============================================================================

export function renderTimeRulerSVG(analysis, options = {}) {
    const width = options.width ?? 760;
    const height = options.height ?? 118;
    const padX = 16;
    const innerW = width - padX * 2;
    const duration = Math.max(0.1, Number(analysis?.source?.duration) || 60);
    const groups = Array.isArray(analysis?.groups) ? analysis.groups : [];
    const sections = Array.isArray(analysis?.sections) ? analysis.sections : [];
    const cues = analysis?.cues || {};
    const currentTimeSec = clamp(Number(options.currentTimeSec) || 0, 0, duration);
    const selectedSectionId = options.selectedSectionId ?? null;

    const tx = (t) => padX + clamp(t / duration, 0, 1) * innerW;

    // Section bands (top strip: y = 8..34)
    const sectionMarkup = sections
        .map((sec) => {
            const x0 = tx(sec.start);
            const x1 = tx(sec.end);
            const w = Math.max(4, x1 - x0);
            const isSelected = sec.id === selectedSectionId;
            const cls = [
                'cx-ruler-sec',
                isSelected ? 'is-selected' : '',
                sec.locked ? 'is-locked' : '',
                sec.rejected ? 'is-rejected' : '',
            ]
                .filter(Boolean)
                .join(' ');
            const label = sec.locked ? `${sec.label} [Locked]` : sec.rejected ? `${sec.label} [Off]` : sec.label;
            return `<g class="${cls}" data-section-id="${escapeHtml(sec.id)}">
  <rect x="${x0.toFixed(1)}" y="8" width="${w.toFixed(1)}" height="24" rx="4" />
  <text x="${(x0 + 6).toFixed(1)}" y="24">${escapeHtml(label)}</text>
</g>`;
        })
        .join('\n');

    // Voice split span (y = 36..42)
    let voiceSplitMarkup = '';
    if (cues.voiceSplit?.detected && Number.isFinite(cues.voiceSplit.start) && Number.isFinite(cues.voiceSplit.end)) {
        const vx0 = tx(cues.voiceSplit.start);
        const vx1 = tx(cues.voiceSplit.end);
        voiceSplitMarkup = `<rect class="cx-ruler-split" x="${vx0.toFixed(1)}" y="36" width="${Math.max(4, vx1 - vx0).toFixed(1)}" height="5" rx="2" data-cue="voice-split"><title>Voice split (${formatIntervalSec([cues.voiceSplit.start, cues.voiceSplit.end])})</title></rect>`;
    }

    // Onset-group drive bars + paired-motif ticks (y = 44..94)
    const barBaseY = 92;
    const barMaxH = 44;
    const groupMarkup = groups
        .map((g, idx) => {
            const x0 = tx(g.start);
            const x1 = tx(g.end);
            const bw = Math.max(2, x1 - x0 - 1.5);
            const h = Math.max(2, clamp(g.drive ?? 0, 0, 1) * barMaxH);
            const y = barBaseY - h;
            const isPaired = g.halfMatch !== null && g.halfMatch !== undefined && g.halfMatch >= 0.65;
            const tick = isPaired
                ? `<line class="cx-ruler-motif-tick" x1="${(x0 + bw * 0.5).toFixed(1)}" y1="95" x2="${(x0 + bw * 0.5).toFixed(1)}" y2="103" data-paired-motif="${idx}" />`
                : '';
            return `<rect class="cx-ruler-bar" x="${x0.toFixed(1)}" y="${y.toFixed(1)}" width="${bw.toFixed(1)}" height="${h.toFixed(1)}" rx="1.5" data-group-index="${idx}" data-time="${g.start}" />${tick}`;
        })
        .join('\n');

    // Recurrence break marker
    let breakMarkup = '';
    if (cues.recurrenceBreak?.detected) {
        const bt = Number.isFinite(cues.recurrenceBreak.time)
            ? cues.recurrenceBreak.time
            : groups[cues.recurrenceBreak.groupIndex]?.start;
        if (Number.isFinite(bt)) {
            const bx = tx(bt);
            breakMarkup = `<g class="cx-ruler-break" data-cue="recurrence-break" data-time="${bt}">
  <line x1="${bx.toFixed(1)}" y1="36" x2="${bx.toFixed(1)}" y2="106" stroke-dasharray="3 2" />
  <circle cx="${bx.toFixed(1)}" cy="42" r="4" />
  <title>Recurrence break at ${formatTimeSec(bt)}</title>
</g>`;
        }
    }

    // Energy peak marker
    let peakMarkup = '';
    if (cues.energyPeak?.detected) {
        const pt = Number.isFinite(cues.energyPeak.time)
            ? cues.energyPeak.time
            : groups[cues.energyPeak.groupIndex]?.start;
        if (Number.isFinite(pt)) {
            const px = tx(pt);
            peakMarkup = `<g class="cx-ruler-peak" data-cue="energy-peak" data-time="${pt}">
  <polygon points="${px.toFixed(1)},37 ${(px - 5).toFixed(1)},46 ${(px + 5).toFixed(1)},46" />
  <title>Energy peak at ${formatTimeSec(pt)}</title>
</g>`;
        }
    }

    // Playback / guide cursor
    const cx = tx(currentTimeSec);
    const cursorMarkup = `<g class="cx-ruler-cursor" data-cursor-time="${currentTimeSec.toFixed(2)}">
  <line x1="${cx.toFixed(1)}" y1="4" x2="${cx.toFixed(1)}" y2="110" />
  <circle cx="${cx.toFixed(1)}" cy="6" r="3.5" />
</g>`;

    const ariaLabel = `Musical time ruler, ${formatTimeSec(duration)} total, ${sections.length} sections, ${groups.length} onset groups`;
    return `<svg class="cx-time-ruler" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="${escapeHtml(ariaLabel)}" data-duration="${duration}">
  <rect class="cx-ruler-bg" x="0" y="0" width="${width}" height="${height}" rx="8" />
  ${sectionMarkup}
  ${voiceSplitMarkup}
  ${groupMarkup}
  ${breakMarkup}
  ${peakMarkup}
  ${cursorMarkup}
  <text class="cx-ruler-axis" x="${padX}" y="${height - 4}">0:00</text>
  <text class="cx-ruler-axis" x="${width - padX}" y="${height - 4}" text-anchor="end">${formatTimeSec(duration)}</text>
</svg>`;
}

// ============================================================================
// INTERACTIVE SVG: LIVE MINI-PLAN WITH VISITOR POSITION & FACING CONE
// ============================================================================

export function computePlanProjection(model, width = 260, height = 220, pad = 16) {
    const low = model?.bounds?.low || [-20, 0, -18];
    const high = model?.bounds?.high || [20, 12, 18];
    const minX = low[0];
    const maxX = high[0];
    const minZ = low[2];
    const maxZ = high[2];
    const spanX = Math.max(1, maxX - minX);
    const spanZ = Math.max(1, maxZ - minZ);
    const scale = Math.min((width - pad * 2) / spanX, (height - pad * 2) / spanZ);
    const offsetX = (width - spanX * scale) * 0.5;
    const offsetY = (height - spanZ * scale) * 0.5;

    // +X East -> right; -Z North -> up (smaller Y in SVG); +Z South -> down (larger Y in SVG)
    const toSvg = (x, z) => [
        offsetX + (x - minX) * scale,
        offsetY + (z - minZ) * scale,
    ];
    const toWorld = (sx, sy) => [
        minX + (sx - offsetX) / scale,
        minZ + (sy - offsetY) / scale,
    ];
    return { minX, maxX, minZ, maxZ, scale, offsetX, offsetY, toSvg, toWorld };
}

export function planSvgPointToWorld(model, svgX, svgY, width = 260, height = 220) {
    const proj = computePlanProjection(model, width, height);
    const [x, z] = proj.toWorld(svgX, svgY);
    const floors = model?.circulation?.floors || [];
    const onFloor = floors.some((f) => {
        if (f.walkable === false) return false;
        const poly = f.polygonXZ || f.polygon;
        if (Array.isArray(poly) && poly.length >= 3) return pointInPoly2D(x, z, poly);
        if (Array.isArray(f.bounds) && f.bounds.length === 4) {
            return x >= f.bounds[0] && x <= f.bounds[1] && z >= f.bounds[2] && z <= f.bounds[3];
        }
        return false;
    });
    const obstacles = model?.circulation?.obstacles || [];
    const blocked = obstacles.some((o) => {
        if (Number.isFinite(o.x) && Number.isFinite(o.z) && Number.isFinite(o.w) && Number.isFinite(o.d)) {
            return Math.abs(x - o.x) < o.w * 0.5 + 0.24 && Math.abs(z - o.z) < o.d * 0.5 + 0.24;
        }
        if (Number.isFinite(o.x) && Number.isFinite(o.z) && Number.isFinite(o.r)) {
            return Math.hypot(x - o.x, z - o.z) < o.r + 0.24;
        }
        return false;
    });
    return {
        x: Number(x.toFixed(3)),
        z: Number(z.toFixed(3)),
        walkable: onFloor && !blocked,
        blocked,
    };
}

export function renderMiniPlanSVG(model, pose = { x: 0, y: 1.6, z: 0, yaw: 0 }, options = {}) {
    const width = options.width ?? 260;
    const height = options.height ?? 220;
    const proj = computePlanProjection(model, width, height);
    const selectedId = options.selectedEntityId ?? null;
    const highlighted = new Set(options.highlightedIds || []);

    // Rooms
    const roomsMarkup = (model?.rooms || [])
        .filter((r) => Array.isArray(r.polygonXZ) && r.polygonXZ.length >= 3)
        .map((r) => {
            const pts = r.polygonXZ
                .map(([x, z]) => proj.toSvg(x, z).map((n) => n.toFixed(1)).join(','))
                .join(' ');
            const cls = [
                'cx-plan-room',
                `is-${r.kind}`,
                r.id === selectedId ? 'is-selected' : '',
                highlighted.has(r.id) ? 'is-highlighted' : '',
            ]
                .filter(Boolean)
                .join(' ');
            return `<polygon class="${cls}" points="${pts}" data-room-id="${escapeHtml(r.id)}"><title>${escapeHtml(r.name)}</title></polygon>`;
        })
        .join('\n');

    // Primary route polyline
    const primaryRoute = model?.circulation?.routes?.find((r) => r.kind === 'primary') || model?.circulation?.routes?.[0];
    let routeMarkup = '';
    if (primaryRoute?.waypointIds?.length) {
        const wpMap = new Map((model.circulation.waypoints || []).map((w) => [w.id, w]));
        const pts = primaryRoute.waypointIds
            .map((id) => wpMap.get(id))
            .filter(Boolean)
            .map((w) => proj.toSvg(w.x, w.z).map((n) => n.toFixed(1)).join(','))
            .join(' ');
        if (pts) routeMarkup = `<polyline class="cx-plan-route" points="${pts}" fill="none" />`;
    }

    // Openings (with sealed reveals distinct)
    const openingsMarkup = (model?.openings || [])
        .filter((o) => Array.isArray(o.center) && o.center.length >= 3)
        .map((o) => {
            const [ox, oy] = proj.toSvg(o.center[0], o.center[2]);
            const cls = [
                'cx-plan-opening',
                o.sealed ? 'is-sealed' : '',
                o.id === selectedId ? 'is-selected' : '',
                highlighted.has(o.id) ? 'is-highlighted' : '',
            ]
                .filter(Boolean)
                .join(' ');
            return `<circle class="${cls}" cx="${ox.toFixed(1)}" cy="${oy.toFixed(1)}" r="${o.sealed ? 3.5 : 2.2}" data-opening-id="${escapeHtml(o.id)}" />`;
        })
        .join('\n');

    // Visitor position & facing cone (Three.js 'YXZ': yaw=0 -> -Z North, dirX = -sin(yaw), dirZ = -cos(yaw))
    const vx = Number.isFinite(pose?.x) ? pose.x : 0;
    const vz = Number.isFinite(pose?.z) ? pose.z : 0;
    const yaw = Number.isFinite(pose?.yaw) ? pose.yaw : 0;
    const [pvx, pvy] = proj.toSvg(vx, vz);
    const coneLen = 22;
    const halfFov = (28 * Math.PI) / 180;
    const leftYaw = yaw + halfFov;
    const rightYaw = yaw - halfFov;
    // In SVG, +X is +right, +Z is +down; forward vector is (-sin(yaw), -cos(yaw)) in (X, Z)
    const lx = pvx + -Math.sin(leftYaw) * coneLen;
    const ly = pvy + -Math.cos(leftYaw) * coneLen;
    const rx = pvx + -Math.sin(rightYaw) * coneLen;
    const ry = pvy + -Math.cos(rightYaw) * coneLen;
    const conePoints = `${pvx.toFixed(1)},${pvy.toFixed(1)} ${lx.toFixed(1)},${ly.toFixed(1)} ${rx.toFixed(1)},${ry.toFixed(1)}`;

    // Optional click-to-walk target
    let targetMarkup = '';
    if (options.walkTarget && Number.isFinite(options.walkTarget.x) && Number.isFinite(options.walkTarget.z)) {
        const [tx, ty] = proj.toSvg(options.walkTarget.x, options.walkTarget.z);
        targetMarkup = `<circle class="cx-plan-target" cx="${tx.toFixed(1)}" cy="${ty.toFixed(1)}" r="4.5" data-walk-target="true" />`;
    }

    const label = `Interactive floor plan of ${model?.title || 'building'}. Click a floor area to walk there. North is up.`;
    return `<svg class="cx-mini-plan" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="${escapeHtml(label)}" data-plan-width="${width}" data-plan-height="${height}">
  <rect class="cx-plan-bg" x="0" y="0" width="${width}" height="${height}" rx="8" />
  ${roomsMarkup}
  ${routeMarkup}
  ${openingsMarkup}
  ${targetMarkup}
  <g class="cx-plan-visitor" data-visitor-x="${vx.toFixed(2)}" data-visitor-z="${vz.toFixed(2)}" data-visitor-yaw="${yaw.toFixed(3)}">
    <polygon class="cx-plan-cone" points="${conePoints}" />
    <circle class="cx-plan-dot" cx="${pvx.toFixed(1)}" cy="${pvy.toFixed(1)}" r="4" />
  </g>
  <text class="cx-plan-north" x="${width - 14}" y="18" text-anchor="end">N ↑</text>
</svg>`;
}

// ============================================================================
// INTERACTIVE SVG: LINKED DEVELOPED SECTION STRIP
// ============================================================================

export function renderDevelopedSectionSVG(model, pose = { x: 0, y: 1.6, z: 0 }, options = {}) {
    const width = options.width ?? 260;
    const height = options.height ?? 78;
    const padX = 12;
    const padY = 10;
    const innerW = width - padX * 2;
    const innerH = height - padY * 2 - 12;

    const primaryRoute = model?.circulation?.routes?.find((r) => r.kind === 'primary') || model?.circulation?.routes?.[0];
    const wpMap = new Map((model?.circulation?.waypoints || []).map((w) => [w.id, w]));
    const wps = (primaryRoute?.waypointIds || []).map((id) => wpMap.get(id)).filter(Boolean);
    const totalS = Math.max(1, Number(primaryRoute?.totalLengthM) || wps.at(-1)?.sMetres || 100);
    const roomById = new Map((model?.rooms || []).map((r) => [r.id, r]));

    const maxH = Math.max(
        5,
        ...(model?.rooms || []).map((r) => (r.ceilingY != null ? r.ceilingY : 6)),
        model?.bounds?.high?.[1] || 6,
    );
    const minY = Math.min(0, ...(model?.rooms || []).map((r) => r.floorY ?? 0));
    const spanY = Math.max(1, maxH - minY);

    const sx = (s) => padX + clamp(s / totalS, 0, 1) * innerW;
    const sy = (y) => padY + innerH - clamp((y - minY) / spanY, 0, 1) * innerH;

    const floorPts = [];
    const ceilPts = [];
    let bestWp = wps[0] || null;
    let bestDist = Infinity;

    for (const w of wps) {
        const room = roomById.get(w.roomId);
        const fY = room?.floorY ?? Math.max(0, (w.y ?? 1.6) - 1.6);
        const cY = room?.ceilingY ?? (fY + 4.0);
        const px = sx(w.sMetres);
        floorPts.push(`${px.toFixed(1)},${sy(fY).toFixed(1)}`);
        ceilPts.push(`${px.toFixed(1)},${sy(cY).toFixed(1)}`);
        if (Number.isFinite(pose?.x) && Number.isFinite(pose?.z)) {
            const d = Math.hypot(w.x - pose.x, w.z - pose.z);
            if (d < bestDist) {
                bestDist = d;
                bestWp = w;
            }
        }
    }

    const visitorS = bestWp?.sMetres ?? 0;
    const vx = sx(visitorS);
    const vy = sy(Number.isFinite(pose?.y) ? pose.y : 1.6);

    const areaPoints =
        floorPts.length >= 2 ? `${floorPts.join(' ')} ${ceilPts.slice().reverse().join(' ')}` : '';

    return `<svg class="cx-section-strip" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="Developed architectural section along route, ${totalS.toFixed(0)} metres">
  <rect class="cx-section-bg" x="0" y="0" width="${width}" height="${height}" rx="6" />
  ${areaPoints ? `<polygon class="cx-section-profile" points="${areaPoints}" />` : ''}
  ${ceilPts.length >= 2 ? `<polyline class="cx-section-ceil" points="${ceilPts.join(' ')}" fill="none" />` : ''}
  ${floorPts.length >= 2 ? `<polyline class="cx-section-floor" points="${floorPts.join(' ')}" fill="none" />` : ''}
  <line class="cx-section-marker" x1="${vx.toFixed(1)}" y1="${padY}" x2="${vx.toFixed(1)}" y2="${height - 14}" />
  <circle class="cx-section-dot" cx="${vx.toFixed(1)}" cy="${vy.toFixed(1)}" r="3.2" />
  <text class="cx-section-axis" x="${padX}" y="${height - 3}">0 m</text>
  <text class="cx-section-axis" x="${width - padX}" y="${height - 3}" text-anchor="end">${totalS.toFixed(0)} m</text>
</svg>`;
}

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

export function renderNewcomerEntryHTML(state) {
    const resumeBtn = state.canResume
        ? `<button type="button" class="cx-btn-secondary" data-cx="resume-project">Resume current building</button>`
        : '';
    const reviewBtn = state.hasReviewableScore
        ? `<button type="button" class="cx-btn-secondary" data-cx="review-score">Review detected notes</button>`
        : '';
    return `<section class="cx-entry" aria-label="Start with Cantus" ${state.entryVisible ? '' : 'hidden'}>
  ${renderBannerHTML(state.banner)}
  <div class="cx-entry-grid">
    <article class="cx-entry-card cx-entry-primary" data-priority="top">
      <span class="cx-kicker">01 · Your Source</span>
      <h2>Create from sound</h2>
      <p>Open a recording, MusicXML, printed score, or saved Cantus project. Files stay on this device.</p>
      <div class="cx-entry-actions">
        <label class="cx-file-label" for="cx-entry-file">Choose score, audio, or project
          <input id="cx-entry-file" type="file" multiple accept=".pdf,.jpg,.jpeg,.png,.webp,.xml,.musicxml,.mxl,.json,.zip,audio/*,.wav,.flac,.mp3,.m4a,.ogg" data-cx-file="true" />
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
      <p>Compare Returning Court, Branching Hall, Excavated Terrace, legacy Cymatic Hall, and 12 historical precedents.</p>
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
        { label: 'Legacy', items: PROPOSAL_CATALOG.filter((p) => p.group === 'legacy') },
        { label: 'Historical Precedents', items: PROPOSAL_CATALOG.filter((p) => p.group === 'precedents') },
    ];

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
            `<button type="button" class="cx-mode-btn" data-cx="mode:${m.id}" aria-pressed="${state.visitMode === m.id}">${escapeHtml(m.label)}</button>`,
    ).join('');

    return `<div class="cx-hud" data-quiet-view="${state.quietView ? 'true' : 'false'}">
  <div class="cx-hud-top" role="region" aria-label="Architecture controls" ${state.quietView ? 'hidden' : ''}>
    <div class="cx-hud-meta">
      <button type="button" data-cx="explore-buildings" class="cx-btn-ghost cx-home">Library</button>
      <button type="button" data-cx="create" class="cx-btn-ghost">Create</button>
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
      <div class="cx-mode-group" role="group" aria-label="Visit mode">${modeButtons}</div>
      <button type="button" class="cx-btn-ghost" data-cx="toggle-quiet" aria-pressed="${state.quietView}" title="Quiet View (H)">Quiet</button>
    </div>
  </div>
  ${state.quietView ? '' : renderBannerHTML(state.banner)}
  <nav class="cx-hud-bottom" aria-label="Spatial navigation and tools" ${state.quietView ? 'hidden' : ''}>
    <div class="cx-score">
      <button type="button" class="cx-btn-primary" data-cx="audio-toggle" title="Play or pause the selected source">${state.playback.playing ? 'Pause' : state.playback.source === 'test-impulse' ? 'Test sound' : state.playback.source === 'silence' ? 'Silent' : 'Play'}</button>
      <select data-cx-stop aria-label="Jump to a bay or listening position">${stops.map((stop,i) => `<option value="${i}">${escapeHtml(stop.name)}</option>`).join('')}</select>
      <input type="range" data-cx-seek="true" aria-label="Score position in seconds" min="0" step="0.01" max="${state.playback.durationSec}" value="${state.playback.timeSec}">
      <span class="cx-time-readout">${formatTimeSec(state.playback.timeSec)} / ${formatTimeSec(state.playback.durationSec)}</span>
      <button type="button" class="cx-btn-ghost" data-cx="here" title="Seek the score to your nearest position on the route">Sync here</button>
    </div>
    <details class="cx-move-menu"><summary>Move</summary><div class="cx-nav-actions">
      <button type="button" class="cx-btn-ghost" data-cx="return-entrance">Return to entrance</button>
      <button type="button" class="cx-btn-ghost" data-cx="undo-move" ${state.poseHistory.length ? '' : 'disabled'}>Undo move</button>
      <button type="button" class="cx-btn-ghost" data-cx="pin-camera" aria-pressed="${Boolean(state.pinnedCamera)}">Pin camera</button>
    </div></details>
    <div class="cx-drawer-triggers">
      <button type="button" class="cx-btn-ghost" data-cx="drawer:inspect" aria-expanded="${state.activeDrawer === 'inspect'}">Inspect</button>
      <button type="button" class="cx-btn-ghost" data-cx="drawer:sections" aria-expanded="${state.activeDrawer === 'sections'}">Score</button>
      <button type="button" class="cx-btn-ghost" data-cx="drawer:view" aria-expanded="${state.activeDrawer === 'view'}">Light</button>
      <button type="button" class="cx-btn-ghost" data-cx="drawer:acoustics" aria-expanded="${state.activeDrawer === 'acoustics'}">Sound</button>
      <button type="button" class="cx-btn-ghost" data-cx="save-project">Save ZIP</button>
    </div>
  </nav>
  <button type="button" class="cx-quiet-restore" data-cx="restore-ui" ${state.quietView ? '' : 'hidden'}>Show controls (Esc)</button>
</div>`;
}

export function renderInspectorPanelHTML(explanation, deltaResult, recipe, state) {
    const technicalRules = [...BOOLEAN_RULE_KEYS, ...SCALAR_RULE_KEYS]
        .map((key) => {
            const meta = RULE_META[key];
            const val = recipe?.rules?.[key];
            if (typeof val === 'boolean') {
                return `<label class="cx-tech-row"><span>${escapeHtml(meta.label)}</span><input type="checkbox" data-cx-rule="${key}" ${val ? 'checked' : ''} /></label>`;
            }
            const pct = Math.round(clamp(Number(val) || 0, 0, 1) * 100);
            return `<label class="cx-tech-row"><span>${escapeHtml(meta.label)} (${pct}%)</span><input type="range" min="0" max="1" step="0.05" value="${Number(val) || 0}" data-cx-rule="${key}" /></label>`;
        })
        .join('');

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

    return `<aside class="cx-drawer cx-inspector" aria-label="Inspect and Understand">
  <div class="cx-drawer-head">
    <h2>Inspect &amp; Understand</h2>
    <button type="button" class="cx-btn-ghost" data-cx="close-drawer">Close</button>
  </div>
  <figure class="cx-register"><figcaption>Voices in section · Concept study</figcaption>${strataPlate}</figure>
  ${body}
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
    const lightingBtns = LIGHTING_MODES.map(
        (m) => `<button type="button" class="cx-chip" data-cx="lighting:${m.id}" aria-pressed="${v.lighting === m.id}">${escapeHtml(m.label)}</button>`,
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

    return `<aside class="cx-drawer cx-view-panel" aria-label="Lighting and View">
  <div class="cx-drawer-head">
    <h2>Lighting &amp; View</h2>
    <button type="button" class="cx-btn-ghost" data-cx="close-drawer">Close</button>
  </div>
  <p class="cx-panel-note" data-cx-renderer>Checking the graphics device…</p>
  <fieldset><legend>Lighting</legend><div class="cx-chip-row">${lightingBtns}</div></fieldset>
  <fieldset><legend>Playback overlays</legend>
    <div class="cx-chip-row">${[['none','Off'],['radiance','Acoustic Radiance'],['chladni','Chladni Eigenmode']].map(([id,label]) =>
        `<button type="button" class="cx-chip" data-cx="overlay:${id}" aria-pressed="${(v.overlay || 'none') === id}">${label}</button>`).join('')}</div>
    <p class="cx-panel-note">Surface energy and stone relief illustrate the playing sound. These are visual estimates.</p>
  </fieldset>
  <button type="button" class="cx-btn-primary" data-cx="studio-still">Save Studio Still</button>
  <fieldset><legend>Diagnostic Finish</legend><div class="cx-chip-row">${diagBtns}</div></fieldset>
  <fieldset><legend>Quality</legend><div class="cx-chip-row">${qualBtns}</div></fieldset>
  <fieldset><legend>Camera &amp; Comfort</legend>
    <div class="cx-chip-row">${eyeBtns}</div>
    <label class="cx-check-row"><input type="checkbox" data-cx-check="level-verticals" ${v.levelVerticals ? 'checked' : ''} /><span>Level Verticals</span></label>
    <label class="cx-check-row"><input type="checkbox" data-cx-check="reduced-motion" ${v.reducedMotion ? 'checked' : ''} /><span>Reduced Motion</span></label>
  </fieldset>
</aside>`;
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
  <fieldset><legend>Level-Matched Comparison</legend>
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
  </fieldset>
  <dl class="cx-metrics-grid">
    <div><dt>Acoustic Cell</dt><dd>${escapeHtml(cellLabel)}</dd></div>
    <div><dt>EDT</dt><dd>${fmt(edt, ' s')}</dd></div>
    <div><dt>T30</dt><dd>${fmt(t30, ' s')}</dd></div>
    <div><dt>C80</dt><dd>${fmt(c80, ' dB')}</dd></div>
    <div><dt>Early Arrival</dt><dd>${fmt(earlyMs, ' ms')}</dd></div>
    <div><dt>Direct Visibility</dt><dd>${m.directVisible === true ? 'Clear' : m.directVisible === false ? 'Occluded' : '—'}</dd></div>
  </dl>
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
    <button type="button" class="cx-chip" data-cx="section-op:split" ${current.locked ? 'disabled' : ''}>Split</button>
    <button type="button" class="cx-chip" data-cx="section-op:join" ${canJoinNext ? '' : 'disabled'}>Join next</button>
    <button type="button" class="cx-chip" data-cx="section-op:rename" ${current.locked ? 'disabled' : ''}>Rename</button>
    <button type="button" class="cx-chip" data-cx="section-op:lock" aria-pressed="${Boolean(current.locked)}">${current.locked ? 'Unlock' : 'Lock'}</button>
    <button type="button" class="cx-chip" data-cx="section-op:reject" aria-pressed="${Boolean(current.rejected)}" ${current.locked ? 'disabled' : ''}>${current.rejected ? 'Restore' : 'Reject'}</button>
  </div>
</div>`
        : '<p class="cx-empty-note">No musical sections detected for this input.</p>';

    return `<aside class="cx-drawer cx-sections-panel" aria-label="Time Ruler and Sections">
  <div class="cx-drawer-head">
    <h2>Time &amp; Sections</h2>
    <button type="button" class="cx-btn-ghost" data-cx="close-drawer">Close</button>
  </div>
  ${rulerSvg}
  ${current ? `<label class="cx-section-jump">Jump to a section
    <select data-cx-section>${sections.map(s =>
        `<option value="${escapeHtml(s.id)}" ${s === current ? 'selected' : ''}>${escapeHtml(s.label)} · ${formatTimeSec(s.start)}</option>`).join('')}</select>
  </label>` : ''}
  ${controls}
</aside>`;
}

// ============================================================================
// BROWSER DOM SHELL CONTROLLER (FOR @integrate)
// ============================================================================

export class ExperienceShell {
    constructor(container, callbacks = {}) {
        this.container = container;
        this.callbacks = callbacks;
        this.model = null;
        this.analysis = null;
        this.recipe = null;
        this.plate = null;
        const reducedMotion =
            typeof window !== 'undefined' &&
            typeof window.matchMedia === 'function' &&
            window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        this.state = createExperienceState({ reducedMotion });
        this._boundClick = (e) => this._onClick(e);
        this._boundChange = (e) => this._onChange(e);
        this._boundInput = (e) => {
            if (e.target.dataset?.cxSeek) this.callbacks.onPreview?.(e.target.valueAsNumber / Number(e.target.max));
        };
        this._boundKeyDown = (e) => this._onKeyDown(e);
        if (this.container) {
            this.container.addEventListener('click', this._boundClick);
            this.container.addEventListener('change', this._boundChange);
            this.container.addEventListener('input', this._boundInput);
        }
        if (typeof window !== 'undefined') {
            window.addEventListener('keydown', this._boundKeyDown);
        }
    }

    destroy() {
        if (this.container) {
            this.container.removeEventListener('click', this._boundClick);
            this.container.removeEventListener('change', this._boundChange);
            this.container.removeEventListener('input', this._boundInput);
        }
        if (typeof window !== 'undefined') {
            window.removeEventListener('keydown', this._boundKeyDown);
        }
    }

    sync({ model, analysis, recipe, plate, sourceTitle, revisionId, provenance, project }) {
        this.model = model ?? this.model;
        this.analysis = analysis ?? this.analysis;
        this.recipe = recipe ?? this.recipe;
        this.plate = plate ?? this.plate;
        this.dispatch({
            type: 'SYNC_PROJECT',
            model: this.model,
            analysis: this.analysis,
            sourceTitle,
            revisionId,
            provenance,
            project,
        });
    }

    dispatch(action) {
        const old = this.state;
        this.state = reduceExperienceState(old, action, { model: this.model });
        if (!this.container) return this.state;
        // A moving listener must not tear down a slider, a focused button or a
        // scrolled drawer. Only the plan, room and numerical fields change.
        if (action.type === 'SET_POSE') {
            const p = old.pose, q = this.state.pose;
            const room = this.container.querySelector('[data-cx-field="room-name"]');
            if (room && room.textContent !== this.state.currentRoomName) room.title = room.textContent = this.state.currentRoomName;
            const dock = this.container.querySelector('.cx-minimap-dock');
            if (dock && [p.x-q.x,p.y-q.y,p.z-q.z,p.yaw-q.yaw].some(d => Math.abs(d) > 0.00001)) {
                dock.innerHTML = renderMiniPlanSVG(this.model, q, {
                    selectedEntityId: this.state.selectedEntity?.id,
                    highlightedIds: this.state.highlightedFamily?.familyIds,
                    walkTarget: this.state.walkTarget,
                }) + renderDevelopedSectionSVG(this.model, q);
            }
        } else if (action.type === 'SET_ACOUSTICS' && action.patch?.metrics) {
            const metrics = this.container.querySelector('.cx-metrics-grid');
            if (metrics && old.acoustics.metrics !== action.patch.metrics) {
                const copy = document.createElement('template');
                copy.innerHTML = renderAcousticsDrawerHTML(this.state);
                metrics.replaceChildren(...copy.content.querySelector('.cx-metrics-grid').children);
            }
        } else this.render();
        return this.state;
    }

    updateClock(p, nearest) {
        if (!this.container || this.state.quietView) return;
        for (const slider of this.container.querySelectorAll('[data-cx-seek]')) {
            if (!slider.matches(':active')) slider.value = p.timeSec;
        }
        const select = this.container.querySelector('[data-cx-stop]');
        if (select && select !== document.activeElement && select.selectedIndex !== nearest) select.selectedIndex = nearest;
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

    render() {
        if (!this.container) return;
        const explanation = this.state.selectedEntity
            ? explainEntity(this.model, this.analysis, this.recipe, this.state.selectedEntity)
            : null;
        let drawerHtml = '';
        if (!this.state.quietView) {
            if (this.state.activeDrawer === 'inspect') {
                drawerHtml = renderInspectorPanelHTML(
                    explanation,
                    this.state.ruleComparison.delta,
                    this.recipe,
                    this.state,
                );
            } else if (this.state.activeDrawer === 'view') {
                drawerHtml = renderViewLightingPanelHTML(this.state);
            } else if (this.state.activeDrawer === 'acoustics') {
                drawerHtml = renderAcousticsDrawerHTML(this.state);
            } else if (this.state.activeDrawer === 'sections') {
                drawerHtml = renderSectionEditorHTML(this.analysis, this.state.selectedSectionId, {
                    currentTimeSec: this.state.playback.timeSec,
                });
            }
        }
        const mapHtml =
            !this.state.quietView && !this.state.entryVisible && this.model
                ? `<aside class="cx-minimap-dock" aria-label="Live Plan and Section">
  ${renderMiniPlanSVG(this.model, this.state.pose, {
      selectedEntityId: this.state.selectedEntity?.id,
      highlightedIds: this.state.highlightedFamily?.familyIds,
      walkTarget: this.state.walkTarget,
  })}
  ${renderDevelopedSectionSVG(this.model, this.state.pose)}
</aside>`
                : '';

        const active = this.container.contains(document.activeElement) ? document.activeElement : null;
        const prior = this.container.querySelector('.cx-drawer');
        const scroll = prior?.scrollTop ?? 0;
        this.container.innerHTML = `${renderNewcomerEntryHTML(this.state)}${renderHudHTML(this.state, this.stops)}${mapHtml}${drawerHtml}`;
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
            const target = key ? Array.from(scope.querySelectorAll('[data-cx]')).find(b => b.dataset.cx === key)
                : active.dataset.cxSeek ? scope.querySelector('[data-cx-seek]') :
                  active.hasAttribute('data-cx-stop') ? scope.querySelector('[data-cx-stop]') : null;
            target?.focus({ preventScroll: true });
        }
        if (drawer && this.lastDrawer !== this.state.activeDrawer) drawer.querySelector('button')?.focus({ preventScroll: true });
        this.lastDrawer = this.state.activeDrawer;
    }

    _onKeyDown(e) {
        if (this.container?.closest('[hidden]') || document.querySelector('dialog[open]')) return;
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

        if (cmd === 'create') this.callbacks.onOpenMaker?.();
        else if (cmd === 'save-project') {
            try { this.callbacks.onSaveProject?.(); }
            catch (error) { this.dispatch({type:'REPORT_SAFE_ERROR', error}); }
        } else if (cmd === 'studio-still') {
            btn.disabled = true;
            btn.textContent = 'Rendering still…';
            this.callbacks.onStill?.().catch(error => this.dispatch({ type: 'REPORT_SAFE_ERROR', error }))
                .finally(() => { btn.disabled = false; btn.textContent = 'Save Studio Still'; });
        } else if (cmd.startsWith('overlay:')) {
            this.dispatch({ type: 'SET_VIEW', patch: { overlay: cmd.slice(8) } });
            this.callbacks.onViewChange?.(this.state.view);
        } else if (cmd === 'here') {
            this.callbacks.onAcousticsChange?.({cmd, acoustics: this.state.acoustics});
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
        } else if (cmd.startsWith('lighting:')) {
            this.dispatch({ type: 'SET_VIEW', patch: { lighting: cmd.slice(9) } });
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
        } else if (t.dataset?.cxRule && this.recipe) {
            const key = t.dataset.cxRule;
            const next = structuredClone(this.recipe);
            next.rules[key] = t.type === 'checkbox' ? t.checked : Number(t.value);
            this.recipe = next;
            this.callbacks.onRecipeChange?.(this.recipe);
        }
    }
}
