import { unzipSync, strFromU8 } from 'three/addons/libs/fflate.module.js';
import { places } from '../atlas/catalog.mjs';

export const SCHEMA_V2 = 'cantus/architecture/2';
export const ANALYSIS_SCHEMA = 'cantus-analysis-1';
export const LEGACY_SCHEMAS = Object.freeze({
    PLATE_V1: 'cantus-plate-1',
    ARCHITECTURE_V1: 'cantus/architecture/1',
    SESSION_V1: 'cantus/1',
});

export const PRECEDENT_IDS = Object.freeze(places.map((p) => p.id));
export const ARCHITECTURAL_PROPOSAL_IDS = Object.freeze([
    'returning-court',
    'branching-hall',
    'excavated-terrace',
    'adaptive-grammar',
    'cymatic-hall',
]);
export const PROPOSAL_IDS = Object.freeze([...ARCHITECTURAL_PROPOSAL_IDS, ...PRECEDENT_IDS]);

export const BOOLEAN_RULE_KEYS = Object.freeze([
    'topology',
    'phrasing',
    'motifs',
    'register',
    'rhythm',
    'tonal',
    'energy',
    'timbre',
]);
export const SCALAR_RULE_KEYS = Object.freeze(['plateInfluence', 'sourceInfluence']);
export const WATER_MODES = Object.freeze(['auto', 'on', 'off']);
export const OPTIONAL_RULE_KEYS = Object.freeze(['water']);
export const RULE_KEYS = Object.freeze([...BOOLEAN_RULE_KEYS, ...SCALAR_RULE_KEYS, ...OPTIONAL_RULE_KEYS]);

export const SECTION_EDIT_OPS = Object.freeze(['split', 'join', 'rename', 'lock', 'reject']);
export const LEGACY_DRIVE_KINDS = Object.freeze([
    'Recording',
    'MusicXML',
    'MIDI',
    'ABC',
    'Laboratory force',
    'BWV 846',
    'Printed score',
]);

export const CANONICAL_UNITS = Object.freeze({
    length: 'm',
    axes: Object.freeze({ east: '+X', up: '+Y', north: '-Z' }),
    handedness: 'right',
});

export const ZIP_LIMITS = Object.freeze({
    maxArchiveBytes: 48 * 1024 * 1024,
    maxEntries: 64,
    maxJsonBytes: 10 * 1024 * 1024,
    maxUncompressedBytes: 96 * 1024 * 1024,
});

const STRUCTURAL_ELEMENT_KINDS = new Set([
    'wall',
    'pier',
    'beam',
    'slab',
    'roof',
    'lantern',
    'screen',
    'stair',
    'ramp',
    'retaining-wall',
    'truss',
    'column',
    'sill',
]);

// --- Pure-JS synchronous SHA-256 for deterministic content-addressed revisions ---

const SHA256_K = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function sha256Hex(str) {
    const utf8 = new TextEncoder().encode(str);
    const bitLen = utf8.length * 8;
    const paddedLen = (((utf8.length + 9 + 63) >> 6) << 6);
    const buf = new Uint8Array(paddedLen);
    buf.set(utf8);
    buf[utf8.length] = 0x80;
    const view = new DataView(buf.buffer);
    view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
    view.setUint32(paddedLen - 4, bitLen >>> 0, false);

    let h0 = 0x6a09e667;
    let h1 = 0xbb67ae85;
    let h2 = 0x3c6ef372;
    let h3 = 0xa54ff53a;
    let h4 = 0x510e527f;
    let h5 = 0x9b05688c;
    let h6 = 0x1f83d9ab;
    let h7 = 0x5be0cd19;

    const w = new Uint32Array(64);
    const rotr = (x, n) => (x >>> n) | (x << (32 - n));

    for (let offset = 0; offset < paddedLen; offset += 64) {
        for (let i = 0; i < 16; i++) w[i] = view.getUint32(offset + i * 4, false);
        for (let i = 16; i < 64; i++) {
            const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
            const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
            w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
        }
        let a = h0,
            b = h1,
            c = h2,
            d = h3,
            e = h4,
            f = h5,
            g = h6,
            h = h7;
        for (let i = 0; i < 64; i++) {
            const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
            const ch = (e & f) ^ (~e & g);
            const t1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
            const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
            const maj = (a & b) ^ (a & c) ^ (b & c);
            const t2 = (S0 + maj) >>> 0;
            h = g;
            g = f;
            f = e;
            e = (d + t1) >>> 0;
            d = c;
            c = b;
            b = a;
            a = (t1 + t2) >>> 0;
        }
        h0 = (h0 + a) >>> 0;
        h1 = (h1 + b) >>> 0;
        h2 = (h2 + c) >>> 0;
        h3 = (h3 + d) >>> 0;
        h4 = (h4 + e) >>> 0;
        h5 = (h5 + f) >>> 0;
        h6 = (h6 + g) >>> 0;
        h7 = (h7 + h) >>> 0;
    }

    return [h0, h1, h2, h3, h4, h5, h6, h7]
        .map((x) => x.toString(16).padStart(8, '0'))
        .join('');
}

function isPlainObject(v) {
    return v !== null && typeof v === 'object' && !Array.isArray(v) && !ArrayBuffer.isView(v);
}

export function canonicalStringify(value, seen = new WeakSet()) {
    if (value === null) return 'null';
    const t = typeof value;
    if (t === 'boolean') return value ? 'true' : 'false';
    if (t === 'number') {
        if (!Number.isFinite(value)) throw Error('Cannot hash non-finite number.');
        return Object.is(value, -0) ? '0' : String(value);
    }
    if (t === 'string') return JSON.stringify(value);
    if (t === 'undefined') return 'null';
    if (ArrayBuffer.isView(value)) {
        const parts = [];
        for (let i = 0; i < value.length; i++) {
            const n = value[i];
            if (typeof n === 'number' && !Number.isFinite(n))
                throw Error('Cannot hash non-finite typed array entry.');
            parts.push(Object.is(n, -0) ? '0' : String(n));
        }
        return '[' + parts.join(',') + ']';
    }
    if (Array.isArray(value)) {
        if (seen.has(value)) throw Error('Circular reference in project data.');
        // Fast path for flat numeric arrays (e.g. mesh positions/normals/indices)
        let allNums = value.length > 0;
        for (let i = 0; i < value.length; i++) {
            if (typeof value[i] !== 'number') {
                allNums = false;
                break;
            }
        }
        if (allNums) {
            const parts = new Array(value.length);
            for (let i = 0; i < value.length; i++) {
                const n = value[i];
                if (!Number.isFinite(n)) throw Error('Cannot hash non-finite number.');
                parts[i] = Object.is(n, -0) ? '0' : String(n);
            }
            return '[' + parts.join(',') + ']';
        }
        seen.add(value);
        const out = '[' + value.map((v) => canonicalStringify(v, seen)).join(',') + ']';
        seen.delete(value);
        return out;
    }
    if (t === 'object') {
        if (seen.has(value)) throw Error('Circular reference in project data.');
        seen.add(value);
        const keys = Object.keys(value)
            .filter((k) => value[k] !== undefined)
            .sort();
        const out =
            '{' +
            keys
                .map((k) => JSON.stringify(k) + ':' + canonicalStringify(value[k], seen))
                .join(',') +
            '}';
        seen.delete(value);
        return out;
    }
    throw Error('Unsupported value type in project data: ' + t);
}

export function contentHash(value) {
    return sha256Hex(canonicalStringify(value));
}

function deepFreeze(obj, seen = new WeakSet()) {
    if (obj === null || typeof obj !== 'object' || seen.has(obj)) return obj;
    if (ArrayBuffer.isView(obj)) return obj;
    seen.add(obj);
    if (Array.isArray(obj)) {
        for (let i = 0; i < obj.length; i++) {
            const v = obj[i];
            if (v !== null && typeof v === 'object') deepFreeze(v, seen);
        }
    } else {
        for (const v of Object.values(obj)) {
            if (v !== null && typeof v === 'object') deepFreeze(v, seen);
        }
    }
    return Object.freeze(obj);
}

function assertFiniteDeep(value, path = '$', seen = new WeakSet()) {
    if (typeof value === 'number') {
        if (!Number.isFinite(value)) throw Error(`Non-finite number at ${path}.`);
        return;
    }
    if (value === null || typeof value !== 'object') return;
    if (ArrayBuffer.isView(value)) {
        for (let i = 0; i < value.length; i++) {
            if (typeof value[i] === 'number' && !Number.isFinite(value[i]))
                throw Error(`Non-finite typed array value at ${path}[${i}].`);
        }
        return;
    }
    if (seen.has(value)) throw Error(`Circular reference at ${path}.`);
    seen.add(value);
    if (Array.isArray(value)) {
        for (let i = 0; i < value.length; i++) {
            const v = value[i];
            if (typeof v === 'number') {
                if (!Number.isFinite(v)) throw Error(`Non-finite number at ${path}[${i}].`);
            } else if (v !== null && typeof v === 'object') {
                assertFiniteDeep(v, `${path}[${i}]`, seen);
            }
        }
    } else {
        for (const [k, v] of Object.entries(value)) {
            if (typeof v === 'number') {
                if (!Number.isFinite(v)) throw Error(`Non-finite number at ${path}.${k}.`);
            } else if (v !== null && typeof v === 'object') {
                assertFiniteDeep(v, `${path}.${k}`, seen);
            }
        }
    }
    seen.delete(value);
}

// --- Recipe contract ---

export function normalizeProposalId(id) {
    if (id === 'hall') return 'cymatic-hall';
    return typeof id === 'string' ? id : '';
}

export function defaultRecipe(proposalId = 'returning-court', overrides = {}) {
    const normalized = normalizeProposalId(proposalId);
    if (!PROPOSAL_IDS.includes(normalized)) {
        throw Error(`Unknown architectural proposal "${proposalId}".`);
    }
    const base = {
        proposalId: normalized,
        rules: {
            topology: true,
            phrasing: true,
            motifs: true,
            register: true,
            rhythm: true,
            tonal: true,
            energy: true,
            timbre: true,
            plateInfluence: normalized === 'cymatic-hall' ? 0.85 : 0.35,
            sourceInfluence: 1,
        },
        parameters: {
            span: normalized === 'returning-court' ? 36 : 24,
            bays: 7,
            target: 'quiet',
            eyeHeight: 1.6,
        },
        curatorOverrides: [],
        sectionEdits: [],
    };
    const merged = {
        ...base,
        ...overrides,
        proposalId: normalized,
        rules: { ...base.rules, ...(overrides.rules || {}) },
        parameters: { ...base.parameters, ...(overrides.parameters || {}) },
        curatorOverrides: Array.isArray(overrides.curatorOverrides)
            ? structuredClone(overrides.curatorOverrides)
            : [],
        sectionEdits: Array.isArray(overrides.sectionEdits)
            ? structuredClone(overrides.sectionEdits)
            : [],
    };
    const check = validateRecipe(merged);
    if (!check.ok) throw Error('Invalid recipe: ' + check.errors.map((e) => e.message).join(' '));
    return merged;
}

export function validateRecipe(recipe) {
    const errors = [];
    const warnings = [];
    const addErr = (code, path, message) => errors.push({ code, path, message });
    const addWarn = (code, path, message) => warnings.push({ code, path, message });

    if (!isPlainObject(recipe)) {
        addErr('INVALID_RECIPE', 'recipe', 'Recipe must be a plain object.');
        return { ok: false, errors, warnings };
    }

    const pid = normalizeProposalId(recipe.proposalId);
    if (!PROPOSAL_IDS.includes(pid)) {
        addErr('UNKNOWN_PROPOSAL', 'recipe.proposalId', `Unsupported proposalId "${recipe.proposalId}".`);
    }

    if (!isPlainObject(recipe.rules)) {
        addErr('MISSING_RULES', 'recipe.rules', 'Recipe rules object is required.');
    } else {
        for (const k of BOOLEAN_RULE_KEYS) {
            if (typeof recipe.rules[k] !== 'boolean') {
                addErr('INVALID_RULE_TOGGLE', `recipe.rules.${k}`, `Rule "${k}" must be a boolean.`);
            }
        }
        for (const k of SCALAR_RULE_KEYS) {
            const v = recipe.rules[k];
            if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > 1) {
                addErr(
                    'INVALID_RULE_WEIGHT',
                    `recipe.rules.${k}`,
                    `Rule "${k}" must be a finite number in [0, 1].`,
                );
            }
        }
        if (recipe.rules.water !== undefined) {
            if (typeof recipe.rules.water !== 'string' || !WATER_MODES.includes(recipe.rules.water)) {
                addErr(
                    'INVALID_WATER_MODE',
                    'recipe.rules.water',
                    `Rule "water" must be one of ${WATER_MODES.join(', ')}.`,
                );
            }
        }
    }

    if (!isPlainObject(recipe.parameters)) {
        addErr('MISSING_PARAMETERS', 'recipe.parameters', 'Recipe parameters object is required.');
    } else {
        const p = recipe.parameters;
        if (typeof p.span !== 'number' || !Number.isFinite(p.span) || p.span < 8 || p.span > 120) {
            addErr('INVALID_SPAN', 'recipe.parameters.span', 'Span must be in [8, 120] metres.');
        }
        if (!Number.isInteger(p.bays) || p.bays < 4 || p.bays > 12) {
            addErr('INVALID_BAYS', 'recipe.parameters.bays', 'Bays must be an integer in [4, 12].');
        }
        if (!['quiet', 'active'].includes(p.target)) {
            addErr('INVALID_TARGET', 'recipe.parameters.target', 'Target must be "quiet" or "active".');
        }
        if (p.eyeHeight !== undefined) {
            if (typeof p.eyeHeight !== 'number' || !Number.isFinite(p.eyeHeight)) {
                addErr('INVALID_EYE_HEIGHT', 'recipe.parameters.eyeHeight', 'Eye height must be finite.');
            } else if (p.eyeHeight < 1.0 || p.eyeHeight > 2.2) {
                addWarn(
                    'EYE_HEIGHT_RANGE',
                    'recipe.parameters.eyeHeight',
                    `Eye height ${p.eyeHeight} m is outside typical [1.0, 2.2] m range.`,
                );
            }
        }
        if (p.acousticTuning !== undefined) {
            const at = p.acousticTuning;
            if (!isPlainObject(at)) {
                addErr('INVALID_ACOUSTIC_TUNING', 'recipe.parameters.acousticTuning', 'acousticTuning must be a plain object.');
            } else {
                const bounds = [
                    ['timberSlatOpenFraction', 0.10, 0.65],
                    ['acousticScreenOpenFraction', 0.15, 0.75],
                    ['courtGravelRatio', 0.00, 1.00],
                    ['lanternHeightDelta', -0.15, 0.15],
                ];
                for (const [key, lo, hi] of bounds) {
                    if (at[key] !== undefined) {
                        if (typeof at[key] !== 'number' || !Number.isFinite(at[key]) || at[key] < lo - 1e-6 || at[key] > hi + 1e-6) {
                            addErr(
                                'INVALID_ACOUSTIC_TUNING_PARAM',
                                `recipe.parameters.acousticTuning.${key}`,
                                `Acoustic tuning parameter "${key}" must be in [${lo}, ${hi}].`,
                            );
                        }
                    }
                }
            }
        }
    }

    if (!Array.isArray(recipe.curatorOverrides)) {
        addErr('INVALID_OVERRIDES', 'recipe.curatorOverrides', 'curatorOverrides must be an array.');
    } else {
        const seen = new Set();
        recipe.curatorOverrides.forEach((ov, idx) => {
            const path = `recipe.curatorOverrides[${idx}]`;
            if (!isPlainObject(ov)) return addErr('INVALID_OVERRIDE', path, 'Override must be an object.');
            if (typeof ov.id !== 'string' || !ov.id.trim())
                addErr('MISSING_OVERRIDE_ID', `${path}.id`, 'Curator override requires a non-empty id.');
            else if (seen.has(ov.id))
                addErr('DUPLICATE_OVERRIDE_ID', `${path}.id`, `Duplicate curator override id "${ov.id}".`);
            else seen.add(ov.id);
            if (typeof ov.targetId !== 'string' || !ov.targetId.trim())
                addErr('MISSING_TARGET_ID', `${path}.targetId`, 'Curator override requires targetId.');
            if (typeof ov.property !== 'string' || !ov.property.trim())
                addErr('MISSING_PROPERTY', `${path}.property`, 'Curator override requires property.');
            if (typeof ov.reason !== 'string' || !ov.reason.trim())
                addErr('MISSING_REASON', `${path}.reason`, 'Curator override must state a plain-language reason.');
            if (ov.removable !== true)
                addErr('NON_REMOVABLE_OVERRIDE', `${path}.removable`, 'Curator overrides must be explicitly removable (removable: true).');
            if (typeof ov.enabled !== 'boolean')
                addErr('INVALID_ENABLED', `${path}.enabled`, 'Curator override requires boolean enabled.');
        });
    }

    if (!Array.isArray(recipe.sectionEdits)) {
        addErr('INVALID_SECTION_EDITS', 'recipe.sectionEdits', 'sectionEdits must be an array.');
    } else {
        const seen = new Set();
        recipe.sectionEdits.forEach((ed, idx) => {
            const path = `recipe.sectionEdits[${idx}]`;
            if (!isPlainObject(ed)) return addErr('INVALID_SECTION_EDIT', path, 'Section edit must be an object.');
            if (typeof ed.id !== 'string' || !ed.id.trim())
                addErr('MISSING_EDIT_ID', `${path}.id`, 'Section edit requires a non-empty id.');
            else if (seen.has(ed.id))
                addErr('DUPLICATE_EDIT_ID', `${path}.id`, `Duplicate section edit id "${ed.id}".`);
            else seen.add(ed.id);
            if (!SECTION_EDIT_OPS.includes(ed.op))
                addErr('INVALID_EDIT_OP', `${path}.op`, `Unsupported section edit op "${ed.op}".`);
            if (typeof ed.sectionId !== 'string' || !ed.sectionId.trim())
                addErr('MISSING_SECTION_ID', `${path}.sectionId`, 'Section edit requires sectionId.');
            if (typeof ed.enabled !== 'boolean')
                addErr('INVALID_ENABLED', `${path}.enabled`, 'Section edit requires boolean enabled.');
        });
    }

    return { ok: errors.length === 0, errors, warnings };
}

export function addCuratorOverride(recipe, override) {
    const next = structuredClone(recipe);
    const entry = {
        id: override.id,
        targetId: override.targetId,
        property: override.property,
        value: override.value,
        reason: override.reason,
        removable: true,
        enabled: override.enabled ?? true,
    };
    next.curatorOverrides = next.curatorOverrides.filter((o) => o.id !== entry.id);
    next.curatorOverrides.push(entry);
    const check = validateRecipe(next);
    if (!check.ok) throw Error('Invalid curator override: ' + check.errors.map((e) => e.message).join(' '));
    return next;
}

export function removeCuratorOverride(recipe, id) {
    const next = structuredClone(recipe);
    next.curatorOverrides = next.curatorOverrides.filter((o) => o.id !== id);
    return next;
}

// --- MusicalAnalysis validator (matches live/maker/analysis.mjs cantus-analysis-1) ---

export function validateMusicalAnalysis(analysis) {
    const errors = [];
    const warnings = [];
    const addErr = (code, path, message) => errors.push({ code, path, message });

    if (!isPlainObject(analysis)) {
        addErr('INVALID_ANALYSIS', 'analysis', 'MusicalAnalysis must be an object.');
        return { ok: false, errors, warnings };
    }
    try {
        assertFiniteDeep(analysis, 'analysis');
    } catch (e) {
        addErr('NON_FINITE', 'analysis', e.message);
        return { ok: false, errors, warnings };
    }
    if (analysis.schema !== ANALYSIS_SCHEMA) {
        addErr(
            'INVALID_ANALYSIS_SCHEMA',
            'analysis.schema',
            `Expected analysis schema "${ANALYSIS_SCHEMA}", got "${analysis.schema}".`,
        );
    }
    if (!isPlainObject(analysis.source) || typeof analysis.source.duration !== 'number' || analysis.source.duration < 0) {
        addErr('INVALID_ANALYSIS_SOURCE', 'analysis.source', 'Analysis source must include a non-negative finite duration.');
    }
    if (!isPlainObject(analysis.trace) || !Array.isArray(analysis.trace.onsets) || !Array.isArray(analysis.trace.envelope)) {
        addErr('INVALID_ANALYSIS_TRACE', 'analysis.trace', 'Analysis trace must include onsets[] and envelope[].');
    }
    if (!Array.isArray(analysis.groups)) {
        addErr('INVALID_ANALYSIS_GROUPS', 'analysis.groups', 'Analysis must include groups[].');
    }
    if (!Array.isArray(analysis.sections)) {
        addErr('INVALID_ANALYSIS_SECTIONS', 'analysis.sections', 'Analysis must include sections[].');
    }
    if (!isPlainObject(analysis.topology) || typeof analysis.topology.form !== 'string') {
        addErr('INVALID_ANALYSIS_TOPOLOGY', 'analysis.topology', 'Analysis must include topology.form.');
    }
    if (!isPlainObject(analysis.cues)) {
        addErr('INVALID_ANALYSIS_CUES', 'analysis.cues', 'Analysis must include cues.');
    }
    return { ok: errors.length === 0, errors, warnings };
}

// --- Geometry helpers for BuildingModel validation ---

function isVec3(v) {
    return Array.isArray(v) && v.length === 3 && v.every((n) => typeof n === 'number' && Number.isFinite(n));
}

function pointFromObjOrVec(p) {
    if (isVec3(p)) return p;
    if (isPlainObject(p) && Number.isFinite(p.x) && Number.isFinite(p.z)) {
        return [p.x, Number.isFinite(p.y) ? p.y : 0, p.z];
    }
    return null;
}

function floorBBox2D(floor) {
    if (Array.isArray(floor.polygon) && floor.polygon.length >= 3) {
        let minX = Infinity,
            maxX = -Infinity,
            minZ = Infinity,
            maxZ = -Infinity;
        for (const pt of floor.polygon) {
            const x = Array.isArray(pt) ? pt[0] : pt?.x;
            const z = Array.isArray(pt) ? (pt.length === 3 ? pt[2] : pt[1]) : pt?.z;
            if (!Number.isFinite(x) || !Number.isFinite(z)) return null;
            minX = Math.min(minX, x);
            maxX = Math.max(maxX, x);
            minZ = Math.min(minZ, z);
            maxZ = Math.max(maxZ, z);
        }
        return [minX, maxX, minZ, maxZ];
    }
    if (isPlainObject(floor.bounds) && isVec3(floor.bounds.low) && isVec3(floor.bounds.high)) {
        return [floor.bounds.low[0], floor.bounds.high[0], floor.bounds.low[2], floor.bounds.high[2]];
    }
    if (Array.isArray(floor.bounds) && floor.bounds.length === 4 && floor.bounds.every(Number.isFinite)) {
        return floor.bounds;
    }
    return null;
}

function pointInPolygon2D(x, z, polygon) {
    let inside = false;
    for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
        const pi = polygon[i],
            pj = polygon[j];
        const xi = Array.isArray(pi) ? pi[0] : pi.x;
        const zi = Array.isArray(pi) ? (pi.length === 3 ? pi[2] : pi[1]) : pi.z;
        const xj = Array.isArray(pj) ? pj[0] : pj.x;
        const zj = Array.isArray(pj) ? (pj.length === 3 ? pj[2] : pj[1]) : pj.z;
        // Boundary tolerance
        const dx = xj - xi,
            dz = zj - zi;
        const len2 = dx * dx + dz * dz;
        if (len2 > 0) {
            const t = Math.max(0, Math.min(1, ((x - xi) * dx + (z - zi) * dz) / len2));
            if (Math.hypot(x - (xi + t * dx), z - (zi + t * dz)) <= 1e-4) return true;
        }
        const intersect = zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi;
        if (intersect) inside = !inside;
    }
    return inside;
}

function pointOnFloor(x, z, floor) {
    if (Array.isArray(floor.polygon) && floor.polygon.length >= 3) {
        return pointInPolygon2D(x, z, floor.polygon);
    }
    const box = floorBBox2D(floor);
    if (!box) return false;
    const eps = 1e-4;
    return x >= box[0] - eps && x <= box[1] + eps && z >= box[2] - eps && z <= box[3] + eps;
}

function pointInObstacle(x, z, obs, margin = 0.05) {
    if (isPlainObject(obs.bounds) && isVec3(obs.bounds.low) && isVec3(obs.bounds.high)) {
        return (
            x > obs.bounds.low[0] + margin &&
            x < obs.bounds.high[0] - margin &&
            z > obs.bounds.low[2] + margin &&
            z < obs.bounds.high[2] - margin
        );
    }
    if (Number.isFinite(obs.x) && Number.isFinite(obs.z) && Number.isFinite(obs.r)) {
        return Math.hypot(x - obs.x, z - obs.z) < Math.max(0, obs.r - margin);
    }
    if (
        Number.isFinite(obs.x) &&
        Number.isFinite(obs.z) &&
        Number.isFinite(obs.w) &&
        Number.isFinite(obs.d)
    ) {
        return (
            Math.abs(x - obs.x) < Math.max(0, obs.w / 2 - margin) &&
            Math.abs(z - obs.z) < Math.max(0, obs.d / 2 - margin)
        );
    }
    return false;
}

// --- Strict BuildingModel validator ---

export function validateBuildingModel(model) {
    const errors = [];
    const warnings = [];
    const addErr = (code, path, message) => errors.push({ code, path, message });
    const addWarn = (code, path, message) => warnings.push({ code, path, message });

    if (!isPlainObject(model)) {
        addErr('INVALID_MODEL', 'model', 'BuildingModel must be a plain object.');
        return { ok: false, errors, warnings, stats: null };
    }

    try {
        assertFiniteDeep(model, 'model');
    } catch (e) {
        addErr('NON_FINITE_COORDINATE', 'model', e.message);
        return { ok: false, errors, warnings, stats: null };
    }

    if (model.schema !== SCHEMA_V2) {
        addErr('INVALID_SCHEMA', 'model.schema', `Expected schema "${SCHEMA_V2}", got "${model.schema}".`);
    }

    const pid = normalizeProposalId(model.proposalId);
    if (!PROPOSAL_IDS.includes(pid)) {
        addErr('UNKNOWN_PROPOSAL', 'model.proposalId', `Unsupported proposalId "${model.proposalId}".`);
    }

    // Units & coordinate system: metres, right-handed +X East, +Y Up, -Z North
    if (!isPlainObject(model.units)) {
        addErr('MISSING_UNITS', 'model.units', 'BuildingModel must declare canonical units.');
    } else {
        if (model.units.length !== 'm') {
            addErr('INVALID_UNITS', 'model.units.length', `Expected length unit "m", got "${model.units.length}".`);
        }
        const ax = model.units.axes;
        if (!isPlainObject(ax) || ax.east !== '+X' || ax.up !== '+Y' || ax.north !== '-Z') {
            addErr(
                'INVALID_AXES',
                'model.units.axes',
                'Axes must be { east: "+X", up: "+Y", north: "-Z" }.',
            );
        }
        if (model.units.handedness !== 'right') {
            addErr('INVALID_HANDEDNESS', 'model.units.handedness', 'Coordinate system must be right-handed.');
        }
    }

    // Bounds
    if (!isPlainObject(model.bounds) || !isVec3(model.bounds.low) || !isVec3(model.bounds.high)) {
        addErr('INVALID_BOUNDS', 'model.bounds', 'Bounds must specify finite 3D low and high vectors.');
    } else {
        for (let i = 0; i < 3; i++) {
            if (model.bounds.high[i] < model.bounds.low[i]) {
                addErr('INVERTED_BOUNDS', `model.bounds[${i}]`, 'Bounds high must be >= low on all axes.');
            }
            if (isVec3(model.bounds.size)) {
                const expected = model.bounds.high[i] - model.bounds.low[i];
                if (Math.abs(model.bounds.size[i] - expected) > 1e-3) {
                    addErr(
                        'BOUNDS_SIZE_MISMATCH',
                        `model.bounds.size[${i}]`,
                        `Bounds size[${i}] (${model.bounds.size[i]}) does not match high - low (${expected}).`,
                    );
                }
            }
        }
    }

    // Stable unique IDs across semantic collections
    const roomIds = new Set();
    const elementIds = new Set();
    const openingIds = new Set();
    const jointIds = new Set();
    const floorIds = new Set();
    const waypointIds = new Set();
    const routeIds = new Set();
    const sightlineIds = new Set();
    const cameraIds = new Set();
    const globalIds = new Set();

    const registerId = (id, bucket, path) => {
        if (typeof id !== 'string' || !id.trim()) {
            addErr('EMPTY_ID', path, 'Semantic entity requires a non-empty string id.');
            return false;
        }
        if (bucket.has(id) || globalIds.has(id)) {
            addErr('DUPLICATE_ID', path, `Duplicate semantic id "${id}".`);
            return false;
        }
        bucket.add(id);
        globalIds.add(id);
        return true;
    };

    // Rooms
    if (!Array.isArray(model.rooms) || model.rooms.length === 0) {
        addErr('MISSING_ROOMS', 'model.rooms', 'BuildingModel must contain at least one room.');
    } else {
        model.rooms.forEach((r, i) => {
            const path = `model.rooms[${i}]`;
            if (!isPlainObject(r)) return addErr('INVALID_ROOM', path, 'Room must be an object.');
            registerId(r.id, roomIds, `${path}.id`);
            if (typeof r.name !== 'string' || !r.name.trim()) {
                addErr('MISSING_ROOM_NAME', `${path}.name`, 'Room requires a non-empty name.');
            }
        });
    }

    // Elements
    if (!Array.isArray(model.elements) || model.elements.length === 0) {
        addErr('MISSING_ELEMENTS', 'model.elements', 'BuildingModel must contain at least one element.');
    } else {
        model.elements.forEach((el, i) => {
            const path = `model.elements[${i}]`;
            if (!isPlainObject(el)) return addErr('INVALID_ELEMENT', path, 'Element must be an object.');
            registerId(el.id, elementIds, `${path}.id`);
            if (typeof el.kind !== 'string' || !el.kind.trim()) {
                addErr('MISSING_ELEMENT_KIND', `${path}.kind`, 'Element requires a kind.');
            }
            // Check dimensions / bounds for negative or zero-thickness geometry
            const dims = isVec3(el.size)
                ? el.size
                : isVec3(el.dimensions)
                  ? el.dimensions
                  : isPlainObject(el.bounds) && isVec3(el.bounds.low) && isVec3(el.bounds.high)
                    ? [
                          el.bounds.high[0] - el.bounds.low[0],
                          el.bounds.high[1] - el.bounds.low[1],
                          el.bounds.high[2] - el.bounds.low[2],
                      ]
                    : null;
            if (dims) {
                if (dims.some((d) => d < 0)) {
                    addErr('NEGATIVE_DIMENSION', path, `Element "${el.id}" has a negative dimension.`);
                } else if (STRUCTURAL_ELEMENT_KINDS.has(el.kind) && dims.some((d) => d < 1e-4)) {
                    addWarn(
                        'DEGENERATE_GEOMETRY',
                        path,
                        `Structural element "${el.id}" (${el.kind}) has zero or near-zero thickness (< 0.1 mm).`,
                    );
                }
            }
            if (typeof el.thickness === 'number') {
                if (el.thickness < 0) {
                    addErr('NEGATIVE_THICKNESS', `${path}.thickness`, `Element "${el.id}" has negative thickness.`);
                } else if (el.thickness < 1e-4) {
                    addWarn(
                        'DEGENERATE_GEOMETRY',
                        `${path}.thickness`,
                        `Element "${el.id}" has near-zero thickness (${el.thickness} m).`,
                    );
                }
            }
            if (isPlainObject(el.solid) && el.solid.shape === 'mesh') {
                const pos = el.solid.positions;
                const isSeq = (arr) => Array.isArray(arr) || ArrayBuffer.isView(arr);
                const hasIndices = el.solid.indices !== undefined;
                if (!isSeq(pos) || pos.length < 9 || pos.length % 3 !== 0) {
                    addErr(
                        'INVALID_MESH_POSITIONS',
                        `${path}.solid.positions`,
                        `Mesh element "${el.id}" requires positions with at least 9 finite numbers (multiple of 3).`,
                    );
                } else {
                    if (!hasIndices && pos.length % 9 !== 0) {
                        addErr(
                            'INVALID_MESH_POSITIONS',
                            `${path}.solid.positions`,
                            `Non-indexed mesh element "${el.id}" positions length (${pos.length}) must be a multiple of 9.`,
                        );
                    }
                    for (let k = 0; k < pos.length; k++) {
                        if (typeof pos[k] !== 'number' || !Number.isFinite(pos[k])) {
                            addErr(
                                'INVALID_MESH_POSITIONS',
                                `${path}.solid.positions[${k}]`,
                                `Mesh element "${el.id}" has non-finite position coordinate.`,
                            );
                            break;
                        }
                    }
                }
                if (el.solid.normals !== undefined) {
                    const nor = el.solid.normals;
                    if (!isSeq(nor) || !isSeq(pos) || nor.length !== pos.length) {
                        addErr(
                            'INVALID_MESH_NORMALS',
                            `${path}.solid.normals`,
                            `Mesh element "${el.id}" normals must match positions length.`,
                        );
                    } else {
                        for (let k = 0; k < nor.length; k++) {
                            if (typeof nor[k] !== 'number' || !Number.isFinite(nor[k])) {
                                addErr(
                                    'INVALID_MESH_NORMALS',
                                    `${path}.solid.normals[${k}]`,
                                    `Mesh element "${el.id}" has non-finite normal component.`,
                                );
                                break;
                            }
                        }
                    }
                }
                if (hasIndices) {
                    const idx = el.solid.indices;
                    const vertCount = isSeq(pos) ? Math.floor(pos.length / 3) : 0;
                    if (!isSeq(idx) || idx.length < 3 || idx.length % 3 !== 0) {
                        addErr(
                            'INVALID_MESH_INDICES',
                            `${path}.solid.indices`,
                            `Mesh element "${el.id}" indices must be a non-empty triangle multiple of 3.`,
                        );
                    } else {
                        for (let k = 0; k < idx.length; k++) {
                            const vi = idx[k];
                            if (typeof vi !== 'number' || !Number.isInteger(vi) || vi < 0 || vi >= vertCount) {
                                addErr(
                                    'INVALID_MESH_INDICES',
                                    `${path}.solid.indices[${k}]`,
                                    `Mesh element "${el.id}" index ${vi} out of range [0, ${vertCount - 1}].`,
                                );
                                break;
                            }
                        }
                    }
                }
            }
            if (el.kind === 'water-basin') {
                if (dims) {
                    if (dims[0] <= 0 || dims[2] <= 0) {
                        addErr(
                            'INVALID_WATER_BASIN',
                            path,
                            `Water basin "${el.id}" must have positive horizontal extent.`,
                        );
                    }
                    if (dims[1] <= 0) {
                        addErr(
                            'INVALID_WATER_BASIN_DEPTH',
                            path,
                            `Water basin "${el.id}" must have positive vertical depth.`,
                        );
                    } else if (dims[1] > 3.0) {
                        addWarn(
                            'WATER_BASIN_DEPTH_RANGE',
                            path,
                            `Water basin "${el.id}" depth ${dims[1]} m exceeds typical reflecting basin depth (<= 3.0 m).`,
                        );
                    }
                }
                if (el.basinDepth !== undefined) {
                    if (typeof el.basinDepth !== 'number' || !Number.isFinite(el.basinDepth) || el.basinDepth <= 0) {
                        addErr(
                            'INVALID_WATER_BASIN_DEPTH',
                            `${path}.basinDepth`,
                            `Water basin "${el.id}" basinDepth must be a positive finite number.`,
                        );
                    }
                }
                if (el.acousticRole !== undefined && !['floor', 'water', 'none'].includes(el.acousticRole)) {
                    addWarn(
                        'WATER_BASIN_ACOUSTIC_ROLE',
                        `${path}.acousticRole`,
                        `Water basin "${el.id}" has unusual acousticRole "${el.acousticRole}".`,
                    );
                }
            }
        });
    }

    // Openings
    if (model.openings !== undefined) {
        if (!Array.isArray(model.openings)) {
            addErr('INVALID_OPENINGS', 'model.openings', 'openings must be an array.');
        } else {
            model.openings.forEach((op, i) => {
                const path = `model.openings[${i}]`;
                if (!isPlainObject(op)) return addErr('INVALID_OPENING', path, 'Opening must be an object.');
                registerId(op.id, openingIds, `${path}.id`);
                if (op.elementId !== undefined && !elementIds.has(op.elementId) && !roomIds.has(op.elementId)) {
                    addErr(
                        'DANGLING_REF',
                        `${path}.elementId`,
                        `Opening "${op.id}" references unknown element/room "${op.elementId}".`,
                    );
                }
                if (typeof op.width === 'number') {
                    if (op.width <= 0)
                        addErr('INVALID_OPENING_SIZE', `${path}.width`, `Opening "${op.id}" width must be > 0.`);
                    else if (op.width < 0.05)
                        addWarn('DEGENERATE_GEOMETRY', `${path}.width`, `Opening "${op.id}" width < 5 cm.`);
                    else if (op.kind === 'doorway' && op.width < 0.9)
                        addWarn(
                            'INSUFFICIENT_CLEARANCE',
                            `${path}.width`,
                            `Doorway "${op.id}" clear width ${op.width} m is below 0.90 m.`,
                        );
                }
                if (typeof op.height === 'number') {
                    if (op.height <= 0)
                        addErr('INVALID_OPENING_SIZE', `${path}.height`, `Opening "${op.id}" height must be > 0.`);
                    else if (op.height < 0.05)
                        addWarn('DEGENERATE_GEOMETRY', `${path}.height`, `Opening "${op.id}" height < 5 cm.`);
                    else if (op.kind === 'doorway' && op.height < 2.1)
                        addWarn(
                            'INSUFFICIENT_CLEARANCE',
                            `${path}.height`,
                            `Doorway "${op.id}" clear height ${op.height} m is below 2.10 m.`,
                        );
                }
            });
        }
    }

    // Joints
    if (model.joints !== undefined) {
        if (!Array.isArray(model.joints)) {
            addErr('INVALID_JOINTS', 'model.joints', 'joints must be an array.');
        } else {
            model.joints.forEach((jt, i) => {
                const path = `model.joints[${i}]`;
                if (!isPlainObject(jt)) return addErr('INVALID_JOINT', path, 'Joint must be an object.');
                registerId(jt.id, jointIds, `${path}.id`);
                if (Array.isArray(jt.elementIds)) {
                    for (const eid of jt.elementIds) {
                        if (!elementIds.has(eid)) {
                            addErr(
                                'DANGLING_REF',
                                `${path}.elementIds`,
                                `Joint "${jt.id}" references unknown element "${eid}".`,
                            );
                        }
                    }
                }
            });
        }
    }

    // Circulation, floors, obstacles, reachability, clearance
    let floorComponents = 0;
    if (!isPlainObject(model.circulation)) {
        addErr('MISSING_CIRCULATION', 'model.circulation', 'BuildingModel must include a circulation object.');
    } else {
        const circ = model.circulation;
        const floors = Array.isArray(circ.floors) ? circ.floors : [];
        const obstacles = Array.isArray(circ.obstacles) ? circ.obstacles : [];
        const waypoints = Array.isArray(circ.waypoints) ? circ.waypoints : [];
        const routes = Array.isArray(circ.routes) ? circ.routes : [];

        if (floors.length === 0) {
            addErr('MISSING_FLOORS', 'model.circulation.floors', 'Circulation must declare at least one walkable floor.');
        }

        const floorBoxes = [];
        floors.forEach((fl, i) => {
            const path = `model.circulation.floors[${i}]`;
            if (!isPlainObject(fl)) return addErr('INVALID_FLOOR', path, 'Floor must be an object.');
            registerId(fl.id, floorIds, `${path}.id`);
            const box = floorBBox2D(fl);
            if (!box) {
                addErr('INVALID_FLOOR_FOOTPRINT', path, `Floor "${fl.id}" must define a valid polygon or bounds.`);
            }
            floorBoxes.push(box);
            if (typeof fl.clearHeight === 'number' && fl.clearHeight < 2.1) {
                addWarn(
                    'INSUFFICIENT_CLEARANCE',
                    `${path}.clearHeight`,
                    `Floor "${fl.id}" headroom ${fl.clearHeight} m is below 2.10 m.`,
                );
            }
            if (typeof fl.width === 'number' && fl.width < 0.9) {
                addWarn(
                    'INSUFFICIENT_CLEARANCE',
                    `${path}.width`,
                    `Floor "${fl.id}" width ${fl.width} m is below 0.90 m.`,
                );
            }
        });

        // Connected floor reachability via BFS
        if (floors.length > 0) {
            const adj = Array.from({ length: floors.length }, () => new Set());
            const idToIdx = new Map(floors.map((f, idx) => [f.id, idx]));
            for (let i = 0; i < floors.length; i++) {
                if (Array.isArray(floors[i].connects)) {
                    for (const target of floors[i].connects) {
                        const j = idToIdx.get(target);
                        if (j !== undefined && j !== i) {
                            adj[i].add(j);
                            adj[j].add(i);
                        }
                    }
                }
                const bi = floorBoxes[i];
                if (!bi) continue;
                const ei = Number.isFinite(floors[i].elevation) ? floors[i].elevation : 0;
                for (let j = i + 1; j < floors.length; j++) {
                    const bj = floorBoxes[j];
                    if (!bj) continue;
                    const ej = Number.isFinite(floors[j].elevation) ? floors[j].elevation : 0;
                    const tol = 0.15;
                    const overlapX = bi[0] <= bj[1] + tol && bj[0] <= bi[1] + tol;
                    const overlapZ = bi[2] <= bj[3] + tol && bj[2] <= bi[3] + tol;
                    if (overlapX && overlapZ && Math.abs(ei - ej) <= 0.35) {
                        adj[i].add(j);
                        adj[j].add(i);
                    }
                }
            }
            const visited = new Set();
            for (let i = 0; i < floors.length; i++) {
                if (visited.has(i)) continue;
                floorComponents++;
                const queue = [i];
                visited.add(i);
                while (queue.length) {
                    const cur = queue.shift();
                    for (const nxt of adj[cur]) {
                        if (!visited.has(nxt)) {
                            visited.add(nxt);
                            queue.push(nxt);
                        }
                    }
                }
            }
            if (floorComponents > 1) {
                addWarn(
                    'DISCONNECTED_FLOORS',
                    'model.circulation.floors',
                    `Walkable floors form ${floorComponents} disconnected components.`,
                );
            }
        }

        // Waypoints
        waypoints.forEach((wp, i) => {
            const path = `model.circulation.waypoints[${i}]`;
            if (!isPlainObject(wp)) return addErr('INVALID_WAYPOINT', path, 'Waypoint must be an object.');
            registerId(wp.id, waypointIds, `${path}.id`);
            const pt = pointFromObjOrVec(wp.position ?? wp);
            if (!pt) {
                addErr('INVALID_WAYPOINT_POS', path, `Waypoint "${wp.id}" requires finite coordinates.`);
                return;
            }
            if (typeof wp.eyeHeight === 'number' && (wp.eyeHeight < 1.0 || wp.eyeHeight > 2.2)) {
                addWarn(
                    'EYE_HEIGHT_RANGE',
                    `${path}.eyeHeight`,
                    `Waypoint "${wp.id}" eyeHeight ${wp.eyeHeight} m is outside [1.0, 2.2] m.`,
                );
            }
            if (floors.length > 0 && !floors.some((fl) => pointOnFloor(pt[0], pt[2], fl))) {
                addErr(
                    'WAYPOINT_OFF_FLOOR',
                    path,
                    `Waypoint "${wp.id}" at (${pt[0].toFixed(2)}, ${pt[2].toFixed(2)}) is outside all walkable floors.`,
                );
            }
            for (const obs of obstacles) {
                if (pointInObstacle(pt[0], pt[2], obs)) {
                    addErr(
                        'WAYPOINT_IN_OBSTACLE',
                        path,
                        `Waypoint "${wp.id}" collides with obstacle "${obs.id || 'unnamed'}".`,
                    );
                    break;
                }
            }
        });

        // Routes
        routes.forEach((rt, i) => {
            const path = `model.circulation.routes[${i}]`;
            if (!isPlainObject(rt)) return addErr('INVALID_ROUTE', path, 'Route must be an object.');
            registerId(rt.id, routeIds, `${path}.id`);
            if (Array.isArray(rt.waypointIds)) {
                for (const wid of rt.waypointIds) {
                    if (!waypointIds.has(wid)) {
                        addErr(
                            'DANGLING_REF',
                            `${path}.waypointIds`,
                            `Route "${rt.id}" references unknown waypoint "${wid}".`,
                        );
                    }
                }
            }
        });
    }

    // Sightlines
    if (Array.isArray(model.sightlines)) {
        model.sightlines.forEach((sl, i) => {
            const path = `model.sightlines[${i}]`;
            if (!isPlainObject(sl)) return addErr('INVALID_SIGHTLINE', path, 'Sightline must be an object.');
            registerId(sl.id, sightlineIds, `${path}.id`);
            if (!isVec3(sl.from) || !isVec3(sl.to)) {
                addErr('INVALID_SIGHTLINE_RAY', path, `Sightline "${sl.id}" requires finite from/to 3D vectors.`);
            }
        });
    }

    // Cameras
    if (Array.isArray(model.cameras)) {
        model.cameras.forEach((cam, i) => {
            const path = `model.cameras[${i}]`;
            if (!isPlainObject(cam)) return addErr('INVALID_CAMERA', path, 'Camera must be an object.');
            registerId(cam.id, cameraIds, `${path}.id`);
            if (!isVec3(cam.position)) {
                addErr('INVALID_CAMERA_POS', `${path}.position`, `Camera "${cam.id}" requires finite 3D position.`);
            }
        });
    }

    // Provenance integrity
    if (model.provenance !== undefined) {
        if (!Array.isArray(model.provenance)) {
            addErr('INVALID_PROVENANCE', 'model.provenance', 'provenance must be an array.');
        } else {
            model.provenance.forEach((pr, i) => {
                const path = `model.provenance[${i}]`;
                if (!isPlainObject(pr)) return addErr('INVALID_PROVENANCE_ENTRY', path, 'Provenance entry must be an object.');
                if (typeof pr.rule !== 'string' || !pr.rule.trim()) {
                    addErr('MISSING_PROVENANCE_RULE', `${path}.rule`, 'Provenance entry requires a rule name.');
                }
                if (pr.offSwitch !== undefined && !RULE_KEYS.includes(pr.offSwitch)) {
                    addErr(
                        'INVALID_OFF_SWITCH',
                        `${path}.offSwitch`,
                        `Provenance offSwitch "${pr.offSwitch}" is not a valid recipe rule key.`,
                    );
                }
                if (
                    pr.confidence !== undefined &&
                    (typeof pr.confidence !== 'number' || pr.confidence < 0 || pr.confidence > 1)
                ) {
                    addErr(
                        'INVALID_CONFIDENCE',
                        `${path}.confidence`,
                        'Provenance confidence must be a number in [0, 1].',
                    );
                }
                if (!Array.isArray(pr.elementIds) || pr.elementIds.length === 0) {
                    addErr('MISSING_PROVENANCE_TARGETS', `${path}.elementIds`, 'Provenance entry must name target elementIds.');
                } else {
                    for (const eid of pr.elementIds) {
                        if (!elementIds.has(eid) && !roomIds.has(eid) && !openingIds.has(eid) && !jointIds.has(eid)) {
                            addErr(
                                'DANGLING_REF',
                                `${path}.elementIds`,
                                `Provenance entry references unknown id "${eid}".`,
                            );
                        }
                    }
                }
            });
        }
    }

    if (!isPlainObject(model.acoustics) || !Array.isArray(model.acoustics.cells) || model.acoustics.cells.length === 0) {
        addWarn('MISSING_ACOUSTICS', 'model.acoustics', 'BuildingModel has no acoustic cells declared.');
    }

    return {
        ok: errors.length === 0,
        errors,
        warnings,
        stats: {
            rooms: roomIds.size,
            elements: elementIds.size,
            openings: openingIds.size,
            joints: jointIds.size,
            floors: floorIds.size,
            floorComponents,
            waypoints: waypointIds.size,
            routes: routeIds.size,
            sightlines: sightlineIds.size,
            cameras: cameraIds.size,
            provenanceEntries: Array.isArray(model.provenance) ? model.provenance.length : 0,
        },
    };
}

// --- Immutable Revision & Request Tracker ---

/** @param {any} [opts] */
export function createDesignRevision({
    analysis = null,
    recipe,
    plate = null,
    model = null,
    parentRevisionId = null,
    requestId = null,
    pose = null,
    provenance = null,
    legacyConfig = null,
    legacyFit = null,
    legacyDrive = null,
} = {}) {
    const recipeCheck = validateRecipe(recipe);
    if (!recipeCheck.ok) {
        throw Error('Invalid recipe: ' + recipeCheck.errors.map((e) => e.message).join(' '));
    }
    if (analysis !== null) {
        const analysisCheck = validateMusicalAnalysis(analysis);
        if (!analysisCheck.ok) {
            throw Error('Invalid analysis: ' + analysisCheck.errors.map((e) => e.message).join(' '));
        }
    }
    if (model !== null) {
        const modelCheck = validateBuildingModel(model);
        if (!modelCheck.ok) {
            throw Error('Invalid building model: ' + modelCheck.errors.map((e) => e.message).join(' '));
        }
    }
    if (plate !== null) assertFiniteDeep(plate, 'plate');
    if (pose !== null) assertFiniteDeep(pose, 'pose');

    const normalizedRecipe = {
        ...structuredClone(recipe),
        proposalId: normalizeProposalId(recipe.proposalId),
    };
    const clonedAnalysis = analysis ? structuredClone(analysis) : null;
    const clonedPlate = plate ? structuredClone(plate) : null;
    const clonedModel = model ? structuredClone(model) : null;

    const digest = contentHash({
        schema: SCHEMA_V2,
        recipe: normalizedRecipe,
        analysis: clonedAnalysis,
        plate: clonedPlate,
        model: clonedModel,
    });
    const revisionId = 'rev-' + digest.slice(0, 16);

    const envelope = {
        schema: SCHEMA_V2,
        revisionId,
        parentRevisionId: parentRevisionId ?? null,
        requestId: requestId ?? null,
        units: CANONICAL_UNITS,
        recipe: normalizedRecipe,
        analysis: clonedAnalysis,
        plate: clonedPlate,
        model: clonedModel,
        pose: pose ? structuredClone(pose) : null,
        provenance: provenance ? structuredClone(provenance) : { partial: false, missing: [], notes: [] },
    };
    if (legacyConfig) envelope.legacyConfig = structuredClone(legacyConfig);
    if (legacyFit) envelope.legacyFit = structuredClone(legacyFit);
    if (legacyDrive) envelope.legacyDrive = structuredClone(legacyDrive);

    return deepFreeze(envelope);
}

export function createRevisionTracker(initialRevisionId = null) {
    let currentRevisionId = initialRevisionId;
    let counter = 0;
    const activeByLane = new Map();

    return {
        get revisionId() {
            return currentRevisionId;
        },
        commit(revisionId) {
            currentRevisionId = revisionId;
            activeByLane.clear();
            return currentRevisionId;
        },
        begin(revisionId = currentRevisionId, lane = 'default') {
            const requestId = `${lane}-${++counter}`;
            activeByLane.set(lane, { revisionId, requestId });
            return Object.freeze({ revisionId, requestId, lane });
        },
        isCurrent(ticket) {
            if (!ticket) return false;
            if (ticket.revisionId !== currentRevisionId) return false;
            const latest = activeByLane.get(ticket.lane);
            return !!latest && latest.requestId === ticket.requestId && latest.revisionId === currentRevisionId;
        },
        cancel(lane) {
            if (lane) activeByLane.delete(lane);
            else activeByLane.clear();
        },
    };
}

// --- Bounded ZIP inspection ---

function isZipBytes(bytes) {
    return (
        bytes instanceof Uint8Array &&
        bytes.length >= 4 &&
        bytes[0] === 0x50 &&
        bytes[1] === 0x4b &&
        bytes[2] === 0x03 &&
        bytes[3] === 0x04
    );
}

function isSafeZipPath(name) {
    if (!name || name.startsWith('/') || name.startsWith('\\') || name.includes('\0')) return false;
    const parts = name.replaceAll('\\', '/').split('/');
    return !parts.some((p) => p === '..');
}

export function inspectProjectZip(input, filename = 'project.zip') {
    const bytes = input instanceof ArrayBuffer ? new Uint8Array(input) : input;
    if (!(bytes instanceof Uint8Array) || !isZipBytes(bytes)) {
        throw Error(`"${filename}" is not a valid ZIP archive.`);
    }
    if (bytes.byteLength > ZIP_LIMITS.maxArchiveBytes) {
        throw Error(`ZIP archive "${filename}" exceeds the ${Math.round(ZIP_LIMITS.maxArchiveBytes / 1048576)} MiB limit.`);
    }

    let entries = 0;
    let totalUncompressed = 0;
    let files;
    try {
        files = unzipSync(bytes, {
            filter(file) {
                entries++;
                if (entries > ZIP_LIMITS.maxEntries) {
                    throw Error(`ZIP archive exceeds maximum of ${ZIP_LIMITS.maxEntries} entries.`);
                }
                if (!isSafeZipPath(file.name)) {
                    throw Error(`Unsafe path "${file.name}" inside ZIP archive.`);
                }
                totalUncompressed += file.originalSize || 0;
                if (totalUncompressed > ZIP_LIMITS.maxUncompressedBytes) {
                    throw Error('ZIP archive uncompressed size exceeds safety limit.');
                }
                return /(^|\/)Design\.json$/i.test(file.name);
            },
        });
    } catch (err) {
        throw Error('Corrupt or unsupported ZIP archive: ' + err.message);
    }

    const designKeys = Object.keys(files).filter((k) => /(^|\/)Design\.json$/i.test(k));
    if (designKeys.length === 0) {
        throw Error('ZIP archive does not contain Design.json.');
    }
    const designKey = designKeys.sort((a, b) => a.length - b.length)[0];
    const jsonBytes = files[designKey];
    if (jsonBytes.byteLength > ZIP_LIMITS.maxJsonBytes) {
        throw Error('Design.json inside ZIP archive exceeds 10 MiB limit.');
    }
    let parsed;
    try {
        parsed = JSON.parse(strFromU8(jsonBytes));
    } catch {
        throw Error('Design.json inside ZIP archive contains malformed JSON.');
    }
    return { designKey, data: parsed, entryCount: entries };
}

// --- Unified Opener Router & Migration ---

export function classifyProjectInput(input, filename = '') {
    if (input === null || input === undefined) {
        throw Error('Empty project input.');
    }

    // Binary / ZIP / UTF-8 JSON bytes
    if (input instanceof ArrayBuffer || input instanceof Uint8Array) {
        const bytes = input instanceof ArrayBuffer ? new Uint8Array(input) : input;
        if (bytes.byteLength === 0) throw Error('Empty project file.');
        if (isZipBytes(bytes) || /\.zip$/i.test(filename)) {
            const zipInfo = inspectProjectZip(bytes, filename || 'project.zip');
            const inner = classifyProjectInput(zipInfo.data, zipInfo.designKey);
            if (!['architecture-v2', 'plate-v1'].includes(inner.kind)) {
                throw Error(`ZIP Design.json has unsupported schema "${inner.schema}".`);
            }
            return {
                kind: 'zip-project',
                innerKind: inner.kind,
                schema: inner.schema,
                targetWorkspace: inner.targetWorkspace,
                partial: inner.partial,
                designKey: zipInfo.designKey,
                entryCount: zipInfo.entryCount,
                data: inner.data,
            };
        }
        if (bytes.byteLength > ZIP_LIMITS.maxJsonBytes) {
            throw Error('Project JSON exceeds 10 MiB limit.');
        }
        let text;
        try {
            text = strFromU8(bytes);
        } catch {
            throw Error('Project file is not valid UTF-8 text or ZIP.');
        }
        return classifyProjectInput(text, filename);
    }

    // Raw JSON string
    if (typeof input === 'string') {
        if (!input.trim()) throw Error('Empty project file.');
        if (input.length > ZIP_LIMITS.maxJsonBytes) throw Error('Project JSON exceeds 10 MiB limit.');
        let parsed;
        try {
            parsed = JSON.parse(input);
        } catch {
            throw Error('Malformed JSON in project file.');
        }
        return classifyProjectInput(parsed, filename);
    }

    if (!isPlainObject(input)) {
        throw Error('Project data must be a JSON object.');
    }

    assertFiniteDeep(input, 'project');

    const schemaTag = input.schema || input.format;
    if (schemaTag === SCHEMA_V2) {
        return {
            kind: 'architecture-v2',
            schema: SCHEMA_V2,
            targetWorkspace: 'creator',
            partial: Boolean(input.provenance?.partial),
            data: input,
        };
    }
    if (input.schema === LEGACY_SCHEMAS.PLATE_V1) {
        return {
            kind: 'plate-v1',
            schema: LEGACY_SCHEMAS.PLATE_V1,
            targetWorkspace: 'creator',
            partial: true,
            data: input,
        };
    }
    if (input.format === LEGACY_SCHEMAS.ARCHITECTURE_V1) {
        return {
            kind: 'architecture-v1',
            schema: LEGACY_SCHEMAS.ARCHITECTURE_V1,
            targetWorkspace: 'world',
            partial: true,
            data: input,
        };
    }
    if (input.format === LEGACY_SCHEMAS.SESSION_V1) {
        return {
            kind: 'session-v1',
            schema: LEGACY_SCHEMAS.SESSION_V1,
            targetWorkspace: 'studies',
            partial: false,
            data: input,
        };
    }

    throw Error(
        schemaTag
            ? `Unsupported Cantus project schema "${schemaTag}".`
            : 'Unrecognized project file: missing Cantus schema or format identifier.',
    );
}

function validateLegacyPlateV1(q) {
    if (!isPlainObject(q.plate) || !isPlainObject(q.design) || !isPlainObject(q.drive)) {
        throw Error('Legacy cantus-plate-1 project is missing plate, design, or drive.');
    }
    if (!LEGACY_DRIVE_KINDS.includes(q.drive.kind)) {
        throw Error(`Unknown legacy drive kind "${q.drive.kind}".`);
    }
    const pid = normalizeProposalId(q.design.id);
    if (!PROPOSAL_IDS.includes(pid)) {
        throw Error(`Unknown legacy building family "${q.design.id}".`);
    }
    const { span, strength, bays, target } = q.design;
    if (
        !(
            Number.isFinite(span) &&
            span >= 8 &&
            span <= 120 &&
            Number.isFinite(strength) &&
            strength >= 0 &&
            strength <= 1 &&
            Number.isInteger(bays) &&
            bays >= 4 &&
            bays <= 12 &&
            ['quiet', 'active'].includes(target)
        )
    ) {
        throw Error('Invalid legacy design parameters in cantus-plate-1.');
    }
    const p = q.plate;
    if (
        !(
            typeof p.metal === 'string' &&
            Number.isFinite(p.mm) &&
            p.mm > 0 &&
            Number.isFinite(p.a) &&
            p.a > 0 &&
            Number.isFinite(p.b) &&
            p.b > 0 &&
            Number.isFinite(p.eta) &&
            p.eta > 0 &&
            Number.isFinite(p.u) &&
            p.u >= 0 &&
            p.u <= 1 &&
            Number.isFinite(p.v) &&
            p.v >= 0 &&
            p.v <= 1
        )
    ) {
        throw Error('Invalid plate parameters in cantus-plate-1.');
    }
    return pid;
}

function validateLegacyArchitectureV1(data) {
    if (!isPlainObject(data.c) || !PRECEDENT_IDS.includes(data.c.id)) {
        throw Error('Invalid cantus/architecture/1 project: unknown building id.');
    }
    if (data.pose !== undefined && data.pose !== null) {
        const p = data.pose;
        if (!isPlainObject(p) || ![p.x, p.z, p.yaw, p.pitch].every(Number.isFinite)) {
            throw Error('Invalid camera pose in cantus/architecture/1 project.');
        }
    }
    if (data.fit !== undefined && data.fit !== null) {
        const f = data.fit;
        if (!isPlainObject(f)) throw Error('Invalid room fit in cantus/architecture/1 project.');
        if (f.scales !== undefined) {
            if (
                !Array.isArray(f.scales) ||
                f.scales.length !== 6 ||
                !f.scales.every((v) => Number.isFinite(v) && v >= 0.15 && v <= 6)
            ) {
                throw Error('Invalid room fit loss coefficients in cantus/architecture/1 project.');
            }
        }
    }
}

function validateLegacySessionV1(data) {
    if (!Number.isInteger(data.demo) || data.demo < 0 || data.demo > 7) {
        throw Error('Invalid cantus/1 session: demo must be an integer 0..7.');
    }
    if (!Number.isInteger(data.ticks) || data.ticks < 0 || data.ticks > 54000) {
        throw Error('Invalid cantus/1 session: ticks out of range.');
    }
    if (!Array.isArray(data.changes) || data.changes.length > 2000) {
        throw Error('Invalid cantus/1 session: changes must be an array of at most 2000 entries.');
    }
    if (!isPlainObject(data.initial)) {
        throw Error('Invalid cantus/1 session: missing initial config.');
    }
    if (!Array.isArray(data.frames)) {
        throw Error('Invalid cantus/1 session: frames must be an array.');
    }
    const measuredSource = ['file', 'mic', 'spectrum'].includes(data.initial.source);
    if (measuredSource && !data.initial.quiet && data.frames.length < data.ticks) {
        throw Error('Invalid cantus/1 session: missing recorded timeline frames (will not fabricate).');
    }
}

export function migrateProject(input, filename = '') {
    const classified = classifyProjectInput(input, filename);
    const kind = classified.kind === 'zip-project' ? classified.innerKind : classified.kind;
    const data = classified.data;
    const fromZip = classified.kind === 'zip-project';

    if (kind === 'architecture-v2') {
        const warnings = [];
        const recipeCheck = validateRecipe(data.recipe);
        if (!recipeCheck.ok) {
            throw Error('Invalid cantus/architecture/2 recipe: ' + recipeCheck.errors.map((e) => e.message).join(' '));
        }
        warnings.push(...recipeCheck.warnings);
        if (data.analysis) {
            const aCheck = validateMusicalAnalysis(data.analysis);
            if (!aCheck.ok) {
                throw Error('Invalid cantus/architecture/2 analysis: ' + aCheck.errors.map((e) => e.message).join(' '));
            }
            warnings.push(...aCheck.warnings);
        }
        if (data.model) {
            const mCheck = validateBuildingModel(data.model);
            if (!mCheck.ok) {
                throw Error('Invalid cantus/architecture/2 model: ' + mCheck.errors.map((e) => e.message).join(' '));
            }
            warnings.push(...mCheck.warnings);
        }
        const project = createDesignRevision({
            analysis: data.analysis ?? null,
            recipe: data.recipe,
            plate: data.plate ?? null,
            model: data.model ?? null,
            parentRevisionId: data.parentRevisionId ?? null,
            requestId: data.requestId ?? null,
            pose: data.pose ?? null,
            provenance: data.provenance ?? {
                restoredFrom: SCHEMA_V2,
                partial: false,
                missing: [],
                notes: [],
            },
            legacyConfig: data.legacyConfig ?? null,
            legacyFit: data.legacyFit ?? null,
            legacyDrive: data.legacyDrive ?? null,
        });
        if (data.revisionId && data.revisionId !== project.revisionId) {
            warnings.push({
                code: 'REVISION_ID_RECOMPUTED',
                path: 'revisionId',
                message: `Stored revisionId "${data.revisionId}" did not match content hash; recomputed "${project.revisionId}".`,
            });
        }
        return {
            ok: true,
            workspace: 'creator',
            restoredFrom: SCHEMA_V2,
            fromZip,
            partial: Boolean(project.provenance?.partial),
            warnings,
            project,
        };
    }

    if (kind === 'plate-v1') {
        const proposalId = validateLegacyPlateV1(data);
        const recipe = defaultRecipe(proposalId, {
            rules: {
                plateInfluence: data.design.strength,
                sourceInfluence: 1,
            },
            parameters: {
                span: data.design.span,
                bays: data.design.bays,
                target: data.design.target,
                eyeHeight: 1.6,
            },
        });
        const missing = ['high-res-analysis', 'source-recording', 'semantic-model'];
        if (data.drive.kind === 'Printed score') missing.push('printed-score-pages');
        const provenance = {
            restoredFrom: LEGACY_SCHEMAS.PLATE_V1,
            partial: true,
            missing,
            notes: [
                'Partial restore from legacy cantus-plate-1 Design.json. Vibrating plate settings and aggregate drive were preserved; high-resolution musical analysis and original source files were not present in v1 and were not fabricated.',
            ],
        };
        const project = createDesignRevision({
            analysis: null,
            recipe,
            plate: data.plate,
            model: null,
            provenance,
            legacyDrive: data.drive,
        });
        return {
            ok: true,
            workspace: 'creator',
            restoredFrom: LEGACY_SCHEMAS.PLATE_V1,
            fromZip,
            partial: true,
            warnings: [
                {
                    code: 'PARTIAL_RESTORE',
                    path: 'provenance',
                    message: provenance.notes[0],
                },
            ],
            project,
        };
    }

    if (kind === 'architecture-v1') {
        validateLegacyArchitectureV1(data);
        const recipe = defaultRecipe(data.c.id, {
            rules: { plateInfluence: 0, sourceInfluence: 0 },
        });
        const missing = ['musical-analysis', 'plate', 'semantic-model'];
        if (!data.fit) missing.push('room-fit');
        const provenance = {
            restoredFrom: LEGACY_SCHEMAS.ARCHITECTURE_V1,
            partial: true,
            missing,
            notes: [
                'Partial restore from legacy cantus/architecture/1 Library snapshot. Precedent configuration, camera pose, and any stored room fit were preserved; missing musical analysis and room fits were not fabricated.',
            ],
        };
        const project = createDesignRevision({
            analysis: null,
            recipe,
            plate: null,
            model: null,
            pose: data.pose
                ? {
                      x: data.pose.x,
                      y: data.pose.y ?? 1.6,
                      z: data.pose.z,
                      yaw: data.pose.yaw,
                      pitch: data.pose.pitch,
                      lens: ['walk', 'orbit', 'section'].includes(data.mode) ? data.mode : 'walk',
                  }
                : null,
            provenance,
            legacyConfig: data.c,
            legacyFit: data.fit ?? null,
        });
        return {
            ok: true,
            workspace: 'world',
            restoredFrom: LEGACY_SCHEMAS.ARCHITECTURE_V1,
            fromZip,
            partial: true,
            warnings: [
                {
                    code: 'PARTIAL_RESTORE',
                    path: 'provenance',
                    message: provenance.notes[0],
                },
            ],
            project,
        };
    }

    if (kind === 'session-v1') {
        validateLegacySessionV1(data);
        return {
            ok: true,
            workspace: 'studies',
            restoredFrom: LEGACY_SCHEMAS.SESSION_V1,
            fromZip: false,
            partial: false,
            warnings: [],
            session: deepFreeze(structuredClone(data)),
        };
    }

    throw Error(`Unhandled project kind "${kind}".`);
}
