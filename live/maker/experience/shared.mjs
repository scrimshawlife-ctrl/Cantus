// @ts-check
// Shared constants, proposal catalogs, formatters, and spatial pose/room lookup helpers.

import { places } from '../../atlas/catalog.mjs';
import {
    ARCHITECTURAL_PROPOSAL_IDS,
    BOOLEAN_RULE_KEYS,
    SCALAR_RULE_KEYS,
    OPTIONAL_RULE_KEYS,
} from '../schema.mjs';
import { ACOUSTIC_TARGET_PRESETS, CUSTOM_T30_BOUNDS } from '../inverse-acoustics.mjs';
import {
    DEFAULT_SOLAR_CLOCK,
    SOLAR_CLOCK_BOUNDS,
    formatSolarHour,
    formatDayOfYear,
    computeSolarPosition,
} from '../daylight.mjs';
import {
    DEFAULT_CYMATIC_STATE,
    CYMATIC_SITE_PRESETS,
    resolveCymaticModeFromHz,
} from '../cymatics-engine.mjs';
import {
    PRINTER_PRESETS,
    PRINT_SCALE_OPTIONS,
} from '../exchange/study-model.mjs';
import {
    ENVIRONMENT_PRESETS,
    DEFAULT_ENVIRONMENT_ID,
    resolveEnvironmentId,
} from '../environments.mjs';
import {
    REPRESENTATION_PALETTES,
    DEFAULT_REPRESENTATION_ID,
    getRepresentationPalette,
} from '../material-palettes.mjs';

export {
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
    ENVIRONMENT_PRESETS,
    DEFAULT_ENVIRONMENT_ID,
    resolveEnvironmentId,
    REPRESENTATION_PALETTES,
    DEFAULT_REPRESENTATION_ID,
    getRepresentationPalette,
};

export const DEFAULT_PRINT3D_STATE = Object.freeze({
    printerId: 'bambu-p1s',
    scale: /** @type {'auto' | number} */ ('auto'),
    mode: /** @type {'sectional' | 'single-piece'} */ ('sectional'),
    carveOpenings: true,
    registrationPins: true,
    embossCymaticRelief: false,
    minWallMm: 1.2,
    preflight: /** @type {any} */ (null),
    lastExportNote: '',
});

export const SPATIAL_AUDIO_MODES = Object.freeze([
    { id: 'stereo', label: 'Stereo' },
    { id: 'binaural', label: 'Headphones (Binaural)' },
]);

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
    { id: 'golden', label: 'Golden Hour', azimuthDeg: 118, altitudeDeg: 14 },
    { id: 'chiaroscuro', label: 'Cathedral Chiaroscuro', azimuthDeg: 124, altitudeDeg: 22 },
    { id: 'twilight', label: 'Twilight', azimuthDeg: 134, altitudeDeg: 4.5 },
    { id: 'nocturne', label: 'Celestial Nocturne', azimuthDeg: 148, altitudeDeg: 20 },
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
    'adaptive-grammar': {
        title: 'Adaptive Grammar',
        subtitle: 'Topology-first spatial program compiled directly from musical form',
        group: 'proposals',
    },
    'cymatic-hall': {
        title: 'Cymatic Hall',
        subtitle: 'Vibrating-plate vaulted column hall',
        group: 'proposals',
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
    water: {
        key: 'water',
        label: 'Reflecting Water',
        plain: 'Controls whether recessed still reflecting water basins appear in suitable courts (Auto, On, or Off).',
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
    { keys: 'C', action: 'Clap at your current position (live EDT / T30 / C80)' },
    { keys: 'B', action: 'Audition the musical excerpt for this bay' },
    { keys: 'H', action: 'Toggle Quiet View (hide all controls)' },
    { keys: 'Esc', action: 'Restore controls or close active drawer' },
    { keys: '1 – 6', action: 'Jump to spatial beats along the route' },
    { keys: 'Tab / Enter / Space', action: 'Navigate and activate controls by keyboard' },
]);

// ============================================================================
// UTILITY HELPERS
// ============================================================================

export const clamp = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));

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
    if (
        BOOLEAN_RULE_KEYS.includes(cleaned) ||
        SCALAR_RULE_KEYS.includes(cleaned) ||
        OPTIONAL_RULE_KEYS.includes(cleaned)
    ) {
        return cleaned;
    }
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

export function pointInPoly2D(x, z, poly) {
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
        const [xi, zi] = poly[i];
        const [xj, zj] = poly[j];
        const intersect = zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi;
        if (intersect) inside = !inside;
    }
    return inside;
}
