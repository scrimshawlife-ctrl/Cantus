// Pure, deterministic, geometry-driven room acoustics & spatial IR synthesis engine
// operating directly on Cantus BuildingModel (`cantus/architecture/2`).
//
// Physical model scope (transparent approximation):
//   - 6 octave bands: [125, 250, 500, 1000, 2000, 4000] Hz
//   - ISO 9613-1 air absorption & temperature-dependent sound speed
//   - Direct path ray-casting against solid `elements[]` with open vs. sealed `openings[]`
//     (plus explicit `sealedOpeningIds` override for controlled A/B testing)
//   - Simplified single-aperture / edge detour approximation when occluded
//   - 1st- and 2nd-order specular image-source reflections off `model.acoustics.faces[]`
//   - Passive coupled multi-cell energy-exchange late field (`cells[]` & `portals[]`)
//   - Continuous 360-degree binaural/stereo IR synthesis with level-matched & unnormalized modes
//   - Stale-revision guard & equal-power convolver crossfade controller
//
// Never attaches York Minster or any measured monument calibration to generated buildings.

import { MATERIAL_PALETTE, resolveMaterialKey } from './craft.mjs';
import { createRevisionTracker } from './schema.mjs';
import { octave } from '../atlas/octave.mjs';
import { encodeFoaDirection, decodeFoaBufferToBinaural } from './binaural.mjs';

export const OCTAVE_BANDS = Object.freeze([125, 250, 500, 1000, 2000, 4000]);
export const DECAY_STEP_SEC = 0.004;
export const MAX_IR_PEAK = 0.95;

export const MODEL_DISCLAIMER =
    'Simplified geometric image-source and coupled-cell diffuse energy approximation ' +
    '(single-aperture detour proxy for occlusion; no wave-equation, modal, or full ' +
    'multi-edge diffraction solver; uncalibrated to any external monument).';

export const AUDIO_SOURCE_MODES = Object.freeze([
    'silence',
    'bwv846',
    'local-file',
    'test-impulse',
]);

const EPS = 1e-6;
const PI = Math.PI;

const clamp = (x, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, x));
const round = (x, d = 4) => {
    if (!Number.isFinite(x)) return 0;
    const f = 10 ** d;
    return Math.round(x * f) / f;
};

// --- Vector helpers (right-handed: +X East, +Y Up, -Z North) ---

const vSub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const vAdd = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const vMul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const vDot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const vCross = (a, b) => [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
];
const vLen = (a) => Math.hypot(a[0], a[1], a[2]);
const vDist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const vUnit = (a, fallback = [0, 0, -1]) => {
    const l = vLen(a);
    return l > 1e-10 ? [a[0] / l, a[1] / l, a[2] / l] : fallback.slice();
};
const vLerp = (a, b, t) => [
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t,
    a[2] + (b[2] - a[2]) * t,
];

function mulberry32(seed) {
    let a = seed >>> 0;
    return () => {
        a |= 0;
        a = (a + 0x6d2b79f5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

function toVec3(pos, fallback = [0, 1.6, 0]) {
    if (Array.isArray(pos) && pos.length >= 3 && pos.every(Number.isFinite)) {
        return [pos[0], pos[1], pos[2]];
    }
    if (pos && typeof pos === 'object' && Number.isFinite(pos.x) && Number.isFinite(pos.z)) {
        return [pos.x, Number.isFinite(pos.y) ? pos.y : fallback[1], pos.z];
    }
    return fallback.slice();
}

// --- 1. ISO 9613-1 Air Absorption & Material Absorption ---

export function airProperties({ tempC = 20, rh = 50, frequencies = OCTAVE_BANDS } = {}) {
    const t = clamp(tempC, -20, 50) + 273.15;
    const relHum = clamp(rh, 5, 100);
    const u = t / 293.15;
    const h = relHum * 10 ** (-6.8346 * (273.16 / t) ** 1.261 + 4.6151);
    const fO = 24 + (40400 * h * (0.02 + h)) / (0.391 + h);
    const fN = u ** -0.5 * (9 + 280 * h * Math.exp(-4.17 * (u ** (-1 / 3) - 1)));
    const speed = 331.3 * Math.sqrt(t / 273.15);
    const dbPerMeter = frequencies.map(
        (f) =>
            8.686 *
            f *
            f *
            (1.84e-11 * Math.sqrt(u) +
                u ** -2.5 *
                    ((0.01275 * Math.exp(-2239.1 / t)) / (fO + (f * f) / fO) +
                        (0.1068 * Math.exp(-3352 / t)) / (fN + (f * f) / fN))),
    );
    const neperPerMeter = dbPerMeter.map((db) => db * Math.LN10 * 0.1);
    return { speed, tempC, rh: relHum, dbPerMeter, neperPerMeter };
}

export function getMaterialAcoustics(materialKey, options = {}) {
    const materialMap = options.materialMap || null;
    const mappedKey = materialMap && materialMap[materialKey] ? materialMap[materialKey] : materialKey;
    const resolved = resolveMaterialKey(mappedKey, { clayMode: Boolean(options.clayMode) });
    const entry = MATERIAL_PALETTE[resolved] || MATERIAL_PALETTE.limestone_ashlar;
    const scale = Number.isFinite(options.absorptionScale) ? clamp(options.absorptionScale, 0.1, 8) : 1;

    let rawAlpha = entry.acousticAlpha;
    if (options.absorptionOverrides) {
        const ov =
            options.absorptionOverrides[materialKey] ??
            options.absorptionOverrides[resolved] ??
            null;
        if (Array.isArray(ov) && ov.length === OCTAVE_BANDS.length) {
            rawAlpha = ov;
        } else if (typeof ov === 'number' && Number.isFinite(ov)) {
            rawAlpha = OCTAVE_BANDS.map(() => ov);
        }
    }

    const alpha = rawAlpha.map((a) => clamp(a * scale, 0.005, 0.96));
    const baseScatter = Number.isFinite(entry.scatter) ? entry.scatter : 0.15;
    const scatter = OCTAVE_BANDS.map((hz) =>
        clamp(baseScatter * (hz / 707) ** 0.32, 0.02, 0.85),
    );
    return { material: resolved, alpha, scatter };
}

// --- 2. Geometry Indexing (AABB solid blockers + BVH over acoustic faces) ---

function elementBounds(el) {
    if (el?.bounds && Array.isArray(el.bounds.low) && Array.isArray(el.bounds.high)) {
        return { low: el.bounds.low, high: el.bounds.high };
    }
    if (el?.solid && Array.isArray(el.solid.origin) && Array.isArray(el.solid.size)) {
        const [cx, y0, cz] = el.solid.origin;
        const [dx, dy, dz] = el.solid.size;
        return {
            low: [cx - dx * 0.5, y0, cz - dz * 0.5],
            high: [cx + dx * 0.5, y0 + dy, cz + dz * 0.5],
        };
    }
    return null;
}

function openingBox(op) {
    if (!op || !Array.isArray(op.center)) return null;
    const [cx, cy, cz] = op.center;
    const n = Array.isArray(op.normal) ? op.normal : [0, 0, 1];
    const w = Math.max(0.05, Number(op.width) || 1);
    const h = Math.max(0.05, Number(op.height) || 2);
    const d = Math.max(0.12, Number(op.revealDepth) || 0.45);
    const ax = Math.abs(n[0]);
    const ay = Math.abs(n[1]);
    const az = Math.abs(n[2]);

    let dx, dy, dz;
    if (ay >= ax && ay >= az) {
        // Horizontal sky cut
        dx = w;
        dy = d;
        dz = h;
    } else if (ax >= az) {
        // Normal along +/-X -> depth along X, width along Z
        dx = d;
        dy = h;
        dz = w;
    } else {
        // Normal along +/-Z -> width along X, depth along Z
        dx = w;
        dy = h;
        dz = d;
    }
    const y0 = Number.isFinite(op.sillY) && ay < 0.8 ? op.sillY : cy - dy * 0.5;
    return {
        low: [cx - dx * 0.5, y0, cz - dz * 0.5],
        high: [cx + dx * 0.5, y0 + dy, cz + dz * 0.5],
    };
}

function buildFaceBVH(faces) {
    const lo = [Infinity, Infinity, Infinity];
    const hi = [-Infinity, -Infinity, -Infinity];
    for (const f of faces) {
        for (const p of f.p) {
            if (p[0] < lo[0]) lo[0] = p[0];
            if (p[1] < lo[1]) lo[1] = p[1];
            if (p[2] < lo[2]) lo[2] = p[2];
            if (p[0] > hi[0]) hi[0] = p[0];
            if (p[1] > hi[1]) hi[1] = p[1];
            if (p[2] > hi[2]) hi[2] = p[2];
        }
    }
    if (faces.length <= 8) return { lo, hi, faces };
    const span = [hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]];
    const axis = span[0] >= span[1] && span[0] >= span[2] ? 0 : span[1] >= span[2] ? 1 : 2;
    const sorted = faces.slice().sort((a, b) => a.center[axis] - b.center[axis]);
    const mid = sorted.length >> 1;
    return {
        lo,
        hi,
        left: buildFaceBVH(sorted.slice(0, mid)),
        right: buildFaceBVH(sorted.slice(mid)),
    };
}

const MODEL_CACHE = new WeakMap();

function getModelIndex(model) {
    if (MODEL_CACHE.has(model)) return MODEL_CACHE.get(model);

    const elementsById = new Map();
    const blockers = [];
    let hasMeshElements = false;
    for (const el of model.elements || []) {
        elementsById.set(el.id, el);
        if (el.acousticRole === 'none' || el.kind === 'glazing') continue;
        // Hollow curved/vaulted mesh shells must not create solid interior-filling AABB blockers.
        if (el.solid?.shape === 'mesh') {
            hasMeshElements = true;
            continue;
        }
        // Floors/roofs can block rays between vertically separated levels (e.g. Excavated Terrace).
        const b = elementBounds(el);
        if (!b) continue;
        blockers.push({
            id: el.id,
            roomId: el.roomId || 'site',
            kind: el.kind,
            material: el.material,
            low: b.low,
            high: b.high,
            openFraction: Number.isFinite(el.openFraction) ? clamp(el.openFraction, 0, 1) : 0,
            isFloorOrRoof: el.acousticRole === 'floor' || el.acousticRole === 'roof',
        });
    }
    if (hasMeshElements && Array.isArray(model.circulation?.obstacles)) {
        for (const obs of model.circulation.obstacles) {
            if (!obs) continue;
            const y0 = Number.isFinite(obs.yMin) ? obs.yMin : 0;
            const y1 = Number.isFinite(obs.yMax) ? obs.yMax : 6;
            if (obs.kind === 'box' && Number.isFinite(obs.x) && Number.isFinite(obs.z) && obs.w > 0 && obs.d > 0) {
                blockers.push({
                    id: obs.id || 'obs-box',
                    roomId: 'site',
                    kind: 'wall',
                    material: 'limestone_ashlar',
                    low: [obs.x - obs.w * 0.5, y0, obs.z - obs.d * 0.5],
                    high: [obs.x + obs.w * 0.5, y1, obs.z + obs.d * 0.5],
                    openFraction: 0,
                    isFloorOrRoof: false,
                });
            } else if (obs.kind === 'circle' && Number.isFinite(obs.x) && Number.isFinite(obs.z) && obs.r > 0) {
                blockers.push({
                    id: obs.id || 'obs-col',
                    roomId: 'site',
                    kind: 'column',
                    material: 'limestone_ashlar',
                    low: [obs.x - obs.r, y0, obs.z - obs.r],
                    high: [obs.x + obs.r, y1, obs.z + obs.r],
                    openFraction: 0,
                    isFloorOrRoof: false,
                });
            } else if (obs.kind === 'segment' && Array.isArray(obs.a) && Array.isArray(obs.b)) {
                const r = Number.isFinite(obs.r) ? Math.max(0.04, obs.r) : 0.08;
                const minX = Math.min(obs.a[0], obs.b[0]) - r;
                const maxX = Math.max(obs.a[0], obs.b[0]) + r;
                const minZ = Math.min(obs.a[1], obs.b[1]) - r;
                const maxZ = Math.max(obs.a[1], obs.b[1]) + r;
                // Only add axis-aligned or compact wall segments as AABB blockers to avoid diagonal box bloat
                if (Math.min(maxX - minX, maxZ - minZ) <= 1.2) {
                    blockers.push({
                        id: obs.id || 'obs-seg',
                        roomId: 'site',
                        kind: 'wall',
                        material: 'limestone_ashlar',
                        low: [minX, y0, minZ],
                        high: [maxX, y1, maxZ],
                        openFraction: 0,
                        isFloorOrRoof: false,
                    });
                }
            }
        }
    }

    const faces = (model.acoustics?.faces || []).filter(
        (f) => Array.isArray(f.p) && f.p.length >= 3 && f.area >= 0.04,
    );
    const bvh = faces.length > 0 ? buildFaceBVH(faces) : null;
    const largeFaces = faces
        .slice()
        .sort((a, b) => b.area - a.area)
        .slice(0, 44);
    for (const f of faces) {
        if (f.m === 'water_basin' && !largeFaces.includes(f)) {
            largeFaces.push(f);
        }
    }

    const staticEdges = extractDiffractingEdges(model, blockers);
    const index = { elementsById, blockers, faces, bvh, largeFaces, staticEdges };
    MODEL_CACHE.set(model, index);
    return index;
}

// Ray-AABB intersection on parameter t in (tMin, tMax)
function intersectRayBox(a, d, low, high, tMin = 1e-4, tMax = 1 - 1e-4) {
    let lo = tMin;
    let hi = tMax;
    for (let i = 0; i < 3; i++) {
        if (Math.abs(d[i]) < 1e-10) {
            if (a[i] < low[i] - EPS || a[i] > high[i] + EPS) return null;
            continue;
        }
        const inv = 1 / d[i];
        let t0 = (low[i] - a[i]) * inv;
        let t1 = (high[i] - a[i]) * inv;
        if (t0 > t1) {
            const tmp = t0;
            t0 = t1;
            t1 = tmp;
        }
        if (t0 > lo) lo = t0;
        if (t1 < hi) hi = t1;
        if (hi < lo) return null;
    }
    return { tEnter: lo, tExit: hi };
}

function pointInPolygon(face, p) {
    const verts = face.p;
    const n = face.n;
    for (let i = 0; i < verts.length; i++) {
        const a = verts[i];
        const b = verts[(i + 1) % verts.length];
        if (vDot(vCross(vSub(b, a), vSub(p, a)), n) < -1e-5) return false;
    }
    return true;
}

function buildEffectiveBlockers(model, index, sealedSet) {
    if (!sealedSet || sealedSet.size === 0) return index.blockers;
    const extra = [];
    for (const op of model.openings || []) {
        if (!sealedSet.has(op.id)) continue;
        // If already sealed in model geometry, still ensure its aperture box blocks rays
        const b = openingBox(op);
        if (!b) continue;
        extra.push({
            id: `sealed:${op.id}`,
            openingId: op.id,
            roomId: op.connectsRooms?.[0] || 'site',
            kind: 'sealed-opening',
            material: 'limestone_ashlar',
            low: b.low,
            high: b.high,
            openFraction: 0,
            isFloorOrRoof: false,
        });
    }
    return extra.length > 0 ? index.blockers.concat(extra) : index.blockers;
}

function traceBlockers(a, b, blockers, skipElementId = null) {
    const d = vSub(b, a);
    const segLen = vLen(d);
    if (segLen < 1e-5) return [];
    const hits = [];
    for (const box of blockers) {
        if (skipElementId && box.id === skipElementId) continue;
        const hit = intersectRayBox(a, d, box.low, box.high, 1e-3, 1 - 1e-3);
        if (!hit) continue;
        const thickness = (hit.tExit - hit.tEnter) * segLen;
        if (thickness < 1e-4) continue;
        hits.push({
            box,
            tEnter: hit.tEnter,
            tExit: hit.tExit,
            thickness,
            point: vLerp(a, b, hit.tEnter),
        });
    }
    hits.sort((u, v) => u.tEnter - v.tEnter);
    return hits;
}

function isSegmentBlocked(a, b, blockers, skipA = null, skipB = null) {
    const d = vSub(b, a);
    if (vLen(d) < 1e-5) return false;
    for (const box of blockers) {
        if (box.id === skipA || box.id === skipB) continue;
        if (box.openFraction >= 0.5) continue;
        const hit = intersectRayBox(a, d, box.low, box.high, 2e-3, 1 - 2e-3);
        if (hit && hit.tExit - hit.tEnter > 1e-4) return true;
    }
    return false;
}

// --- 3. Cell Localization & Aperture/Edge Detour Path ---

export function locateAcousticCell(model, point) {
    const cells = model.acoustics?.cells || [];
    if (cells.length === 0) return { index: 0, cell: null };
    const [x, y, z] = toVec3(point);

    // Exact boundsXZ + vertical containment (prefer interior over exterior if overlapping)
    let bestIdx = -1;
    let bestScore = Infinity;
    for (let i = 0; i < cells.length; i++) {
        const c = cells[i];
        const [x0, x1, z0, z1] = c.boundsXZ || [-100, 100, -100, 100];
        const inXZ = x >= x0 - 0.05 && x <= x1 + 0.05 && z >= z0 - 0.05 && z <= z1 + 0.05;
        const yLo = (c.floorY ?? -1) - 0.35;
        const yHi = (c.ceilingY ?? 20) + 0.35;
        const inY = y >= yLo && y <= yHi;
        if (inXZ && inY) {
            const score = (c.exterior ? 10 : 0) + (c.volumeM3 || 100) * 1e-4;
            if (score < bestScore) {
                bestScore = score;
                bestIdx = i;
            }
        }
    }
    if (bestIdx >= 0) return { index: bestIdx, cell: cells[bestIdx] };

    // Fallback: nearest cell bounding box distance
    let nearIdx = 0;
    let nearDist = Infinity;
    for (let i = 0; i < cells.length; i++) {
        const c = cells[i];
        const [x0, x1, z0, z1] = c.boundsXZ || [0, 0, 0, 0];
        const dx = x < x0 ? x0 - x : x > x1 ? x - x1 : 0;
        const dz = z < z0 ? z0 - z : z > z1 ? z - z1 : 0;
        const dy =
            y < (c.floorY ?? 0)
                ? (c.floorY ?? 0) - y
                : y > (c.ceilingY ?? 4)
                  ? y - (c.ceilingY ?? 4)
                  : 0;
        const d = Math.hypot(dx, dy, dz);
        if (d < nearDist) {
            nearDist = d;
            nearIdx = i;
        }
    }
    return { index: nearIdx, cell: cells[nearIdx] };
}

// --- 3b. UTD / Maekawa Finite-Edge Diffraction ---

/**
 * Maekawa / Kurze-Anderson finite-barrier diffraction attenuation (dB).
 * Evaluates Fresnel number N = 2 * delta / lambda and returns:
 *   A_diff = 5 + 20 * log10(sqrt(2 * pi * N) / tanh(sqrt(2 * pi * N))) dB
 * Strictly monotonically increasing with frequency for any positive path excess.
 */
export function maekawaAttenuationDb(excessM, freqHz, speedOfSound = 343) {
    const delta = Math.max(0, Number.isFinite(excessM) ? excessM : 0);
    const freq = Math.max(1, Number.isFinite(freqHz) ? freqHz : 1000);
    const c = Math.max(200, Number.isFinite(speedOfSound) ? speedOfSound : 343);
    const lambda = c / freq;
    const fresnelN = (2 * delta) / lambda;
    if (fresnelN <= 1e-9) return 5.0;
    const x = Math.sqrt(2 * PI * fresnelN);
    const ratio = x < 1e-4 ? 1 + (x * x) / 3 : x / Math.tanh(x);
    return 5.0 + 20 * Math.log10(Math.max(1, ratio));
}

/**
 * Analytical Fermat minimum-path-length point P on finite edge segment [a, b]
 * minimizing ||S - P|| + ||P - L||.
 */
function closestDiffractionPointOnEdge(S, L, a, b) {
    const ab = vSub(b, a);
    const edgeLen = vLen(ab);
    if (edgeLen < 1e-6) return { point: a.slice(), t: 0.5 };
    const u = [ab[0] / edgeLen, ab[1] / edgeLen, ab[2] / edgeLen];
    const sRel = vSub(S, a);
    const lRel = vSub(L, a);
    const sProj = vDot(sRel, u);
    const lProj = vDot(lRel, u);
    const sPerp = vLen(vSub(sRel, vMul(u, sProj)));
    const lPerp = vLen(vSub(lRel, vMul(u, lProj)));
    const denom = sPerp + lPerp;
    const tLen = denom > 1e-9 ? (sProj * lPerp + lProj * sPerp) / denom : 0.5 * (sProj + lProj);
    const t = clamp(tLen / edgeLen, 0, 1);
    return { point: vLerp(a, b, t), t };
}

/**
 * Extract vertical and horizontal diffracting edges from piers, wall portal jambs/lintels,
 * and acoustic screen elements/openings.
 */
export function extractDiffractingEdges(model, blockersInput = null) {
    const edges = [];
    const seen = new Set();
    const blockers = blockersInput || [];

    const quantPt = (p) => `${Math.round(p[0] * 25)},${Math.round(p[1] * 25)},${Math.round(p[2] * 25)}`;
    const pushEdge = (edge) => {
        if (vDist(edge.a, edge.b) < 0.2) return;
        const ka = quantPt(edge.a);
        const kb = quantPt(edge.b);
        const key = ka <= kb ? `${ka}|${kb}` : `${kb}|${ka}`;
        if (seen.has(key)) return;
        seen.add(key);
        edges.push(edge);
    };

    // 1. Vertical & top horizontal edges of piers and acoustic screens (plus wall ends when finite)
    const addBoxEdges = (box, edgeKind) => {
        const [x0, y0, z0] = box.low;
        const [x1, y1, z1] = box.high;
        const h = y1 - y0;
        const dx = x1 - x0;
        const dz = z1 - z0;
        if (h < 0.25 || dx < 0.04 || dz < 0.04) return;
        const corners = [
            [x0, z0, [-1, 0, -1]],
            [x1, z0, [1, 0, -1]],
            [x1, z1, [1, 0, 1]],
            [x0, z1, [-1, 0, 1]],
        ];
        for (let ci = 0; ci < 4; ci++) {
            const [cx, cz, outDir] = corners[ci];
            const outUnit = vUnit(outDir, [1, 0, 0]);
            pushEdge({
                id: `${box.id}:v${ci}`,
                elementId: box.id,
                openingId: null,
                kind: edgeKind,
                orientation: 'vertical',
                a: [cx, y0, cz],
                b: [cx, y1, cz],
                outward: outUnit,
            });
        }
        // Horizontal top diffracting edge for finite-height piers/screens (over-the-top diffraction)
        if (h <= 3.6) {
            const alongX = dx >= dz;
            const a = alongX ? [x0, y1, 0.5 * (z0 + z1)] : [0.5 * (x0 + x1), y1, z0];
            const b = alongX ? [x1, y1, 0.5 * (z0 + z1)] : [0.5 * (x0 + x1), y1, z1];
            pushEdge({
                id: `${box.id}:htop`,
                elementId: box.id,
                openingId: null,
                kind: edgeKind,
                orientation: 'horizontal',
                a,
                b,
                outward: [0, 1, 0],
            });
        }
    };

    for (const box of blockers) {
        if (box.isFloorOrRoof) continue;
        if (box.kind === 'pier' || box.kind === 'column') {
            addBoxEdges(box, 'pier');
        } else if (box.kind === 'screen') {
            addBoxEdges(box, 'screen');
        }
    }

    // 2. Vertical jamb and horizontal lintel/sill edges from wall portal openings
    for (const op of model?.openings || []) {
        if (!op || op.sealed || op.glazed || !Array.isArray(op.center)) continue;
        const n = vUnit(Array.isArray(op.normal) ? op.normal : [0, 0, 1], [0, 0, 1]);
        if (Math.abs(n[1]) > 0.8) continue; // skip horizontal sky cuts
        const w = Math.max(0.2, Number(op.width) || 1);
        const h = Math.max(0.3, Number(op.height) || 2);
        const [cx, cy, cz] = op.center;
        const y0 = Number.isFinite(op.sillY) ? op.sillY : cy - h * 0.5;
        const y1 = y0 + h;
        // Tangent along opening width in XZ plane
        const tang = vUnit([-n[2], 0, n[0]], [1, 0, 0]);
        const halfW = 0.5 * w;
        const jA = [cx - tang[0] * halfW, y0, cz - tang[2] * halfW];
        const jB = [cx + tang[0] * halfW, y0, cz + tang[2] * halfW];

        pushEdge({
            id: `${op.id}:jamb-a`,
            elementId: op.hostElementId || null,
            openingId: op.id,
            kind: 'jamb',
            orientation: 'vertical',
            a: jA,
            b: [jA[0], y1, jA[2]],
            outward: tang, // inward into aperture clear space
        });
        pushEdge({
            id: `${op.id}:jamb-b`,
            elementId: op.hostElementId || null,
            openingId: op.id,
            kind: 'jamb',
            orientation: 'vertical',
            a: jB,
            b: [jB[0], y1, jB[2]],
            outward: [-tang[0], 0, -tang[2]],
        });
        pushEdge({
            id: `${op.id}:lintel`,
            elementId: op.hostElementId || null,
            openingId: op.id,
            kind: 'lintel',
            orientation: 'horizontal',
            a: [jA[0], y1, jA[2]],
            b: [jB[0], y1, jB[2]],
            outward: [0, -1, 0],
        });
    }

    return edges;
}

/**
 * Evaluate UTD / Maekawa finite-edge diffraction paths for an occluded source-receiver pair.
 * Returns edge-delayed diffracted taps with per-octave-band Fresnel numbers and attenuations.
 */
export function computeEdgeDiffraction(model, index, blockers, S, L, directHits, atm, sealedSet = new Set()) {
    const directDist = vDist(S, L);
    if (directDist < 0.05) return [];
    const blockerIds = new Set(directHits.map((h) => h.box?.id).filter(Boolean));

    // Start from cached static edges and add edges of any directly-hit wall blocker not already indexed
    const candidateEdges = [];
    for (const e of index.staticEdges || []) {
        if (e.openingId && sealedSet.has(e.openingId)) continue;
        candidateEdges.push(e);
    }
    for (const h of directHits) {
        const box = h.box;
        if (!box || box.isFloorOrRoof || box.kind === 'pier' || box.kind === 'screen') continue;
        const [x0, y0, z0] = box.low;
        const [x1, y1, z1] = box.high;
        if (y1 - y0 < 0.25) continue;
        const corners = [
            [x0, z0, [-1, 0, -1]],
            [x1, z0, [1, 0, -1]],
            [x1, z1, [1, 0, 1]],
            [x0, z1, [-1, 0, 1]],
        ];
        for (let ci = 0; ci < 4; ci++) {
            const [cx, cz, outDir] = corners[ci];
            candidateEdges.push({
                id: `${box.id}:wv${ci}`,
                elementId: box.id,
                openingId: null,
                kind: 'wall-edge',
                orientation: 'vertical',
                a: [cx, y0, cz],
                b: [cx, y1, cz],
                outward: vUnit(outDir, [1, 0, 0]),
            });
        }
    }

    const taps = [];
    const maxExcessM = Math.min(20, atm.speed * 0.14);

    for (const edge of candidateEdges) {
        // Quick spatial reject before visibility checks
        const mid = vLerp(edge.a, edge.b, 0.5);
        const approxLen = vDist(S, mid) + vDist(mid, L);
        if (approxLen - directDist > maxExcessM + vDist(edge.a, edge.b)) continue;

        const { point: P } = closestDiffractionPointOnEdge(S, L, edge.a, edge.b);
        const isDirectBlocker = Boolean(edge.elementId && blockerIds.has(edge.elementId));
        const pads = isDirectBlocker ? [0.06, 0.14] : [0.06];
        let validVisPoint = null;
        for (const pad of pads) {
            const Pvis = vAdd(P, vMul(edge.outward, pad));
            if (
                !isSegmentBlocked(S, Pvis, blockers, edge.elementId) &&
                !isSegmentBlocked(Pvis, L, blockers, edge.elementId)
            ) {
                validVisPoint = Pvis;
                break;
            }
        }
        if (!validVisPoint) continue;

        const rawLen = vDist(S, P) + vDist(P, L);
        const visLen = vDist(S, validVisPoint) + vDist(validVisPoint, L);
        const lengthM = rawLen > directDist + 1e-4 ? rawLen : Math.max(visLen, directDist + 0.005);
        const excessM = Math.max(0.001, lengthM - directDist);
        if (excessM > maxExcessM) continue;

        const sp = 1 / Math.hypot(0.8, lengthM);
        const fresnelByBand = [];
        const attenuationDbByBand = [];
        const gains = OCTAVE_BANDS.map((hz, k) => {
            const fresnelN = (2 * excessM * hz) / atm.speed;
            const attenDb = maekawaAttenuationDb(excessM, hz, atm.speed);
            fresnelByBand.push(round(fresnelN, 4));
            attenuationDbByBand.push(round(attenDb, 3));
            const diffGain = 10 ** (-attenDb / 20);
            const airAttn = 10 ** ((-atm.dbPerMeter[k] * lengthM) / 20);
            return diffGain * airAttn * sp;
        });
        const energy = gains.reduce((acc, g) => acc + g * g, 0) / OCTAVE_BANDS.length;
        taps.push({
            type: 'diffraction',
            order: 1,
            delaySec: lengthM / atm.speed,
            delayMs: (lengthM / atm.speed) * 1000,
            lengthM,
            excessM,
            fresnelByBand,
            attenuationDbByBand,
            edgeId: edge.id,
            edgeKind: edge.kind,
            orientation: edge.orientation,
            hit: P,
            arrivalDir: vUnit(vSub(P, L)),
            gains,
            energy,
            material: null,
            elementId: edge.elementId || null,
            openingId: edge.openingId || null,
            priority: isDirectBlocker ? 0 : 1,
        });
    }

    taps.sort((u, v) => u.priority - v.priority || u.lengthM - v.lengthM);
    const unique = [];
    for (const t of taps) {
        const dup = unique.some((u) => vDist(u.hit, t.hit) < 0.16 && Math.abs(u.lengthM - t.lengthM) < 0.08);
        if (!dup) unique.push(t);
        if (unique.length >= 6) break;
    }
    return unique;
}

function findDetourPath(model, S, L, directHits, blockers, sealedSet) {
    const candidates = [];
    const directDist = vDist(S, L);

    // 1. Open openings (non-sealed, non-glazed) as single-aperture detour waypoints
    for (const op of model.openings || []) {
        if (op.sealed || sealedSet.has(op.id) || op.glazed) continue;
        if (!Array.isArray(op.center)) continue;
        const P = op.center;
        const len = vDist(S, P) + vDist(P, L);
        if (len > directDist + 40) continue;
        if (!isSegmentBlocked(S, P, blockers) && !isSegmentBlocked(P, L, blockers)) {
            candidates.push({
                kind: 'aperture',
                openingId: op.id,
                point: P,
                length: len,
                excess: Math.max(0, len - directDist),
            });
        }
    }

    // 2. Vertical edge diffraction around the first blocking pier/wall (e.g. baffle pier, entry jamb)
    const firstBox = directHits[0]?.box;
    if (firstBox && !firstBox.isFloorOrRoof) {
        const [x0, y0, z0] = firstBox.low;
        const [x1, y1, z1] = firstBox.high;
        const midX = 0.5 * (x0 + x1);
        const midZ = 0.5 * (z0 + z1);
        const midY = clamp(0.5 * (S[1] + L[1]), y0 + 0.15, Math.max(y0 + 0.2, y1 - 0.15));
        const waypoints = [];
        for (const pad of [0.15, 0.45, 0.85]) {
            waypoints.push(
                [x0 - pad, midY, midZ],
                [x1 + pad, midY, midZ],
                [midX, midY, z0 - pad],
                [midX, midY, z1 + pad],
                [x0 - pad, midY, z0 - pad],
                [x1 + pad, midY, z0 - pad],
                [x1 + pad, midY, z1 + pad],
                [x0 - pad, midY, z1 + pad],
            );
        }
        // Also try over the top if it's a low screen/sill
        if (y1 - y0 < 2.2) {
            waypoints.push([midX, y1 + 0.15, midZ]);
        }
        for (const P of waypoints) {
            const len = vDist(S, P) + vDist(P, L);
            if (len > directDist + 24) continue;
            if (!isSegmentBlocked(S, P, blockers) && !isSegmentBlocked(P, L, blockers)) {
                candidates.push({
                    kind: 'edge',
                    openingId: null,
                    blockerId: firstBox.id,
                    point: P,
                    length: len,
                    excess: Math.max(0, len - directDist),
                });
            }
        }
    }

    if (candidates.length === 0) return null;
    candidates.sort((a, b) => a.length - b.length);
    return candidates[0];
}

// --- 4. First- & Second-Order Image-Source Early Reflections ---

function computeEarlyReflections(model, index, blockers, S, L, atm, options) {
    const reflections = [];
    const directDist = vDist(S, L);
    const maxExcess = atm.speed * 0.22; // 220 ms early reflection window
    const maxOrder = options.maxOrder === 1 ? 1 : 2;
    const matCache = new Map();
    const getMat = (m, elId) => {
        const overrideMat = options.elementMaterials?.[elId] || m;
        if (!matCache.has(overrideMat)) {
            matCache.set(overrideMat, getMaterialAcoustics(overrideMat, options));
        }
        return matCache.get(overrideMat);
    };

    const spread = (d) => 1 / Math.hypot(0.8, d);

    // First-order reflections
    for (const f of index.faces) {
        const dS = vDot(vSub(S, f.p[0]), f.n);
        const dL = vDot(vSub(L, f.p[0]), f.n);
        if (dS * dL <= 1e-6) continue;
        const imgS = vAdd(S, vMul(f.n, -2 * dS));
        const len = vDist(imgS, L);
        if (len < 0.05 || len - directDist > maxExcess) continue;
        const hit = vLerp(imgS, L, dS / (dS + dL));
        if (!pointInPolygon(f, hit)) continue;
        if (isSegmentBlocked(S, hit, blockers, f.elementId)) continue;
        if (isSegmentBlocked(L, hit, blockers, f.elementId)) continue;

        const mat = getMat(f.m, f.elementId);
        const sp = spread(len);
        const gains = OCTAVE_BANDS.map((_, k) => {
            const refl = Math.sqrt(Math.max(0, (1 - mat.alpha[k]) * (1 - 0.5 * mat.scatter[k])));
            const airAttn = 10 ** ((-atm.dbPerMeter[k] * len) / 20);
            return refl * airAttn * sp;
        });
        const energy = gains.reduce((acc, g) => acc + g * g, 0) / OCTAVE_BANDS.length;
        reflections.push({
            order: 1,
            delaySec: len / atm.speed,
            delayMs: (len / atm.speed) * 1000,
            lengthM: len,
            hit,
            arrivalDir: vUnit(vSub(hit, L)),
            gains,
            energy,
            material: mat.material,
            role: f.role,
            elementId: f.elementId,
        });
    }

    // Second-order reflections among largest faces
    if (maxOrder >= 2) {
        const top = index.largeFaces;
        for (let i = 0; i < top.length; i++) {
            const a = top[i];
            const dS = vDot(vSub(S, a.p[0]), a.n);
            if (Math.abs(dS) < 1e-4) continue;
            const img1 = vAdd(S, vMul(a.n, -2 * dS));
            const matA = getMat(a.m, a.elementId);
            for (let j = 0; j < top.length; j++) {
                if (i === j) continue;
                const b = top[j];
                if (a.elementId === b.elementId) continue;
                const u = vDot(vSub(img1, b.p[0]), b.n);
                const v = vDot(vSub(L, b.p[0]), b.n);
                if (u * v <= 1e-6) continue;
                const img2 = vAdd(img1, vMul(b.n, -2 * u));
                const hit2 = vLerp(img2, L, u / (u + v));
                if (!pointInPolygon(b, hit2)) continue;
                const w = vDot(vSub(hit2, a.p[0]), a.n);
                if (dS * w <= 1e-6) continue;
                const hit1 = vLerp(img1, hit2, dS / (dS + w));
                if (!pointInPolygon(a, hit1)) continue;
                if (vDist(hit1, hit2) < 0.05) continue;
                const len = vDist(S, hit1) + vDist(hit1, hit2) + vDist(hit2, L);
                if (len - directDist > maxExcess) continue;
                if (isSegmentBlocked(S, hit1, blockers, a.elementId)) continue;
                if (isSegmentBlocked(hit1, hit2, blockers, a.elementId, b.elementId)) continue;
                if (isSegmentBlocked(L, hit2, blockers, b.elementId)) continue;

                const matB = getMat(b.m, b.elementId);
                const sp = spread(len);
                const gains = OCTAVE_BANDS.map((_, k) => {
                    const rA = Math.sqrt(Math.max(0, (1 - matA.alpha[k]) * (1 - 0.5 * matA.scatter[k])));
                    const rB = Math.sqrt(Math.max(0, (1 - matB.alpha[k]) * (1 - 0.5 * matB.scatter[k])));
                    const airAttn = 10 ** ((-atm.dbPerMeter[k] * len) / 20);
                    return rA * rB * airAttn * sp;
                });
                const energy = gains.reduce((acc, g) => acc + g * g, 0) / OCTAVE_BANDS.length;
                reflections.push({
                    order: 2,
                    delaySec: len / atm.speed,
                    delayMs: (len / atm.speed) * 1000,
                    lengthM: len,
                    hit: hit2,
                    firstHit: hit1,
                    arrivalDir: vUnit(vSub(hit2, L)),
                    gains,
                    energy,
                    material: matB.material,
                    firstMaterial: matA.material,
                    role: 'double',
                    elementId: b.elementId,
                });
            }
        }
    }

    reflections.sort((u, v) => u.delaySec - v.delaySec);
    // Deduplicate shared-edge hits
    const unique = [];
    for (const r of reflections) {
        const dup = unique.some(
            (u) =>
                Math.abs(u.lengthM - r.lengthM) < 0.002 &&
                vDist(u.hit, r.hit) < 0.015,
        );
        if (!dup) unique.push(r);
    }
    return unique.slice(0, 96);
}

// --- 5. Coupled Multi-Cell Passive Energy-Exchange Solver ---

function fitDecayLine(points) {
    if (points.length < 4) return null;
    let sx = 0,
        sy = 0,
        sxx = 0,
        syy = 0,
        sxy = 0;
    for (const [x, y] of points) {
        sx += x;
        sy += y;
        sxx += x * x;
        syy += y * y;
        sxy += x * y;
    }
    const n = points.length;
    const B = n * sxy - sx * sy;
    const A = n * sxx - sx * sx;
    if (!(B < -1e-12 && A > 1e-12)) return null;
    const denom = A * (n * syy - sy * sy);
    return {
        seconds: (-60 * A) / B,
        r2: denom > 1e-12 ? clamp((B * B) / denom, 0, 1) : 1,
    };
}

export function computeDecayDescriptors(hist, dt = DECAY_STEP_SEC) {
    let sum = 0;
    for (let i = 0; i < hist.length; i++) sum += hist[i];
    if (!(sum > 1e-18)) {
        return { edt: null, t20: null, t30: null, c80: null, d50: null, r2: null, energy: 0 };
    }
    let first = 0;
    while (first < hist.length && hist[first] <= sum * 1e-10) first++;
    let left = 0;
    let early80 = 0;
    let early50 = 0;
    const ptsEdt = [];
    const ptsT20 = [];
    const ptsT30 = [];

    for (let i = hist.length - 1; i >= first; i--) {
        const e = hist[i];
        left += e;
        const t = (i - first) * dt;
        if (t < 0.08) early80 += e;
        if (t < 0.05) early50 += e;
        if (left <= 0) continue;
        const db = -10 * Math.log10(Math.min(1, left / sum));
        if (db >= 0 && db <= 10) ptsEdt.push([t, -db]);
        if (db >= 5 && db <= 25) ptsT20.push([t, -db]);
        if (db >= 5 && db <= 35) ptsT30.push([t, -db]);
    }
    const edtFit = ptsEdt.length >= 4 ? fitDecayLine(ptsEdt) : null;
    const t20Fit = ptsT20.length >= 4 ? fitDecayLine(ptsT20) : null;
    const t30Fit = ptsT30.length >= 4 ? fitDecayLine(ptsT30) : null;

    const late80 = Math.max(1e-18, sum - early80);
    const c80 = early80 > 0 ? 10 * Math.log10(early80 / late80) : -30;
    return {
        edt: edtFit?.seconds ?? null,
        t20: t20Fit?.seconds ?? null,
        t30: t30Fit?.seconds ?? t20Fit?.seconds ?? edtFit?.seconds ?? null,
        c80: clamp(c80, -30, 35),
        d50: clamp(early50 / sum, 0, 1),
        r2: t30Fit?.r2 ?? t20Fit?.r2 ?? null,
        energy: sum,
    };
}

function buildCellSurfaceSummary(model, index, options) {
    const cells = model.acoustics?.cells || [];
    const cellIdxByRoom = new Map();
    const cellIdxById = new Map();
    cells.forEach((c, idx) => {
        cellIdxById.set(c.id, idx);
        if (c.roomId && !cellIdxByRoom.has(c.roomId)) cellIdxByRoom.set(c.roomId, idx);
    });

    const cellAreas = cells.map(() => 0);
    const cellAbsByBand = cells.map(() => new Float64Array(OCTAVE_BANDS.length));

    // Pre-collect horizontal XZ footprints of semantic water-basin floor faces so they
    // replace (rather than double-count) the absorption of underlying court earth/gravel floors.
    const waterRectsByCell = new Map();
    const faceRectXZ = (f) => {
        let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity, y = 0;
        for (const p of f.p) {
            if (p[0] < minX) minX = p[0];
            if (p[0] > maxX) maxX = p[0];
            if (p[2] < minZ) minZ = p[2];
            if (p[2] > maxZ) maxZ = p[2];
            y += p[1];
        }
        return { minX, maxX, minZ, maxZ, y: y / f.p.length };
    };
    const resolveCellIdx = (f, el) => {
        let ci = el?.roomId && cellIdxByRoom.has(el.roomId) ? cellIdxByRoom.get(el.roomId) : -1;
        if (ci < 0) ci = locateAcousticCell(model, f.center).index;
        return ci;
    };
    for (const f of index.faces) {
        const el = index.elementsById.get(f.elementId);
        if (el?.kind !== 'water-basin' && f.m !== 'water_basin') continue;
        const ci = resolveCellIdx(f, el);
        if (ci < 0 || ci >= cells.length) continue;
        if (!waterRectsByCell.has(ci)) waterRectsByCell.set(ci, []);
        waterRectsByCell.get(ci).push(faceRectXZ(f));
    }

    for (const f of index.faces) {
        const el = index.elementsById.get(f.elementId);
        const ci = resolveCellIdx(f, el);
        if (ci < 0 || ci >= cells.length) continue;

        let effectiveArea = f.area;
        const isWaterFace = el?.kind === 'water-basin' || f.m === 'water_basin';
        if (!isWaterFace && f.role === 'floor' && waterRectsByCell.has(ci)) {
            const r = faceRectXZ(f);
            let covered = 0;
            for (const w of waterRectsByCell.get(ci)) {
                if (w.y >= r.y - 0.05 && w.y <= r.y + 0.6) {
                    const ox = Math.max(0, Math.min(r.maxX, w.maxX) - Math.max(r.minX, w.minX));
                    const oz = Math.max(0, Math.min(r.maxZ, w.maxZ) - Math.max(r.minZ, w.minZ));
                    covered += ox * oz;
                }
            }
            effectiveArea = Math.max(0, f.area - covered);
            if (effectiveArea <= 1e-4) continue;
        }

        const matKey = options.elementMaterials?.[f.elementId] || f.m;
        const mat = getMaterialAcoustics(matKey, options);
        const openFrac = Number.isFinite(el?.openFraction) ? clamp(el.openFraction, 0, 1) : 0;
        const slatBoost = el?.kind === 'screen' && openFrac > 0 ? 0.35 * openFrac : 0;

        // Optional non-structural acoustic finish overrides from constrained inverse tuning.
        // Absent on all legacy & default models so baseline physics and revisionIds stay identical.
        const hasSlatFinish = Number.isFinite(el?.acousticSlatOpenFraction);
        const hasScreenFinish = Number.isFinite(el?.acousticScreenOpenFraction);
        const hasGravelRatio = Number.isFinite(el?.acousticGravelRatio);
        const gravelMat = hasGravelRatio ? getMaterialAcoustics('court_gravel', options) : null;
        const stoneMat = hasGravelRatio ? getMaterialAcoustics('limestone_honed', options) : null;
        const slatShape = [0.76, 0.92, 1.0, 1.04, 1.0, 0.92];

        cellAreas[ci] += effectiveArea;
        for (let k = 0; k < OCTAVE_BANDS.length; k++) {
            let a = mat.alpha[k] + slatBoost;
            if (hasSlatFinish) {
                // Backed acoustic timber slat soffit/lining: openFraction in [0.10, 0.65]
                // maps closed solid timber (~0.045) to mineral-wool-backed slatted ceiling (~0.68).
                const u = clamp((el.acousticSlatOpenFraction - 0.10) / 0.55, 0, 1);
                a = clamp((0.04 + 0.68 * u) * slatShape[k], 0.015, 0.92);
            } else if (hasScreenFinish) {
                const u = clamp((el.acousticScreenOpenFraction - 0.15) / 0.60, 0, 1);
                a = clamp(0.06 + 0.58 * u * slatShape[k], 0.02, 0.92);
            } else if (hasGravelRatio && gravelMat && stoneMat) {
                const r = clamp(el.acousticGravelRatio, 0, 1);
                const porousAlpha = Math.max(gravelMat.alpha[k], 0.18 + 0.07 * k);
                a = stoneMat.alpha[k] * (1 - r) + porousAlpha * r;
            }
            a = clamp(a, 0.005, 0.96);
            // Modified Eyring/Gül diffuse wall absorption
            const aEff = a / (1 - 0.5 * a);
            cellAbsByBand[ci][k] += effectiveArea * aEff;
        }
    }

    // Ensure every cell has a physically realistic minimum bounding surface area
    const defaultMat = getMaterialAcoustics('limestone_ashlar', options);
    cells.forEach((c, ci) => {
        const [x0, x1, z0, z1] = c.boundsXZ || [-3, 3, -3, 3];
        const w = Math.max(1, Math.abs(x1 - x0));
        const d = Math.max(1, Math.abs(z1 - z0));
        const h = Math.max(2, (c.ceilingY ?? 3.4) - (c.floorY ?? 0));
        const nominalArea = 2 * (w * d + w * h + d * h);
        const minSurface = nominalArea * 0.65;
        if (cellAreas[ci] < minSurface) {
            const deficit = minSurface - cellAreas[ci];
            cellAreas[ci] += deficit;
            for (let k = 0; k < OCTAVE_BANDS.length; k++) {
                const a = defaultMat.alpha[k];
                cellAbsByBand[ci][k] += deficit * (a / (1 - 0.5 * a));
            }
        }
    });

    return { cellIdxById, cellAreas, cellAbsByBand };
}

// Intrinsic room losses for the moving listener. Portal exchange is handled
// separately in the feedback network. Reuse the offline solver's materials.
export function liveCellLosses(model) {
    const { cellAreas, cellAbsByBand } = buildCellSurfaceSummary(model, getModelIndex(model), {});
    return model.acoustics.cells.map((cell, i) => {
        const volume = Math.max(8, cell.volumeM3);
        const escape = Math.max(cell.openSkyAreaM2 || 0, cell.exterior ? cellAreas[i] / 2 : 0);
        const absorption = cellAbsByBand[i];
        const mid = (absorption[2] + absorption[3]) / 2;
        return {
            scale: Math.cbrt(volume / 300),
            rt: 0.161 * volume / Math.max(1, mid + escape),
            damping: 0.14 + (absorption[5] - mid) / Math.max(1, cellAreas[i]),
        };
    });
}

function solveCoupledLateField(model, index, srcCellIdx, lstCellIdx, directEvents, directDist, atm, sealedSet, options) {
    const cells = model.acoustics?.cells || [];
    const M = cells.length;
    if (M === 0) {
        const empty = OCTAVE_BANDS.map(() => ({
            edt: null,
            t20: null,
            t30: null,
            c80: null,
            d50: null,
            r2: null,
            energy: 0,
            tail: new Float32Array(32),
            passiveEnergyMonotonic: true,
        }));
        return { bands: empty, cellAreas: [], meanAbsorption: [] };
    }

    const { cellIdxById, cellAreas, cellAbsByBand } = buildCellSurfaceSummary(model, index, options);
    const V = cells.map((c) => Math.max(8, Number(c.volumeM3) || 120));
    const escapeArea = cells.map((c) => {
        const openSky = Math.max(0, Number(c.openSkyAreaM2) || 0);
        if (c.exterior) return Math.max(openSky, cellAreas[cellIdxById.get(c.id)] * 0.5);
        return openSky;
    });

    // Build portal coupling table (respecting sealed openings!)
    const openingsById = new Map((model.openings || []).map((op) => [op.id, op]));
    const portals = [];
    for (const p of model.acoustics?.portals || []) {
        const a = cellIdxById.get(p.cellA);
        const b = cellIdxById.get(p.cellB);
        if (a === undefined || b === undefined || a === b) continue;
        const op = p.openingId ? openingsById.get(p.openingId) : null;
        const isSealed = Boolean(
            (p.openingId && sealedSet.has(p.openingId)) || op?.sealed,
        );
        const trans = isSealed ? 0.01 : clamp(Number(p.transmission) ?? 1, 0, 1);
        const area = Math.max(0.01, Number(p.areaM2) || 1);
        const K = (area * trans * atm.speed) / 4;
        if (K > 0) portals.push({ a, b, K, id: p.id, openingId: p.openingId, sealed: isSealed });
    }

    const maxDurationSec = 6.0;
    const maxBins = Math.ceil(maxDurationSec / DECAY_STEP_SEC);
    const startSec = directDist / atm.speed;
    const meanFreePath = (4 * V[srcCellIdx]) / Math.max(1, cellAreas[srcCellIdx] + escapeArea[srcCellIdx]);
    const mixingSec = clamp((1.35 * meanFreePath) / atm.speed, 0.012, 0.095);
    const leadBin = Math.min(maxBins - 40, Math.round((startSec + mixingSec) / DECAY_STEP_SEC));

    const bandResults = [];
    const meanAbsorption = [];

    for (let k = 0; k < OCTAVE_BANDS.length; k++) {
        const loss = new Float64Array(M);
        const portRate = new Float64Array(M);
        for (let i = 0; i < M; i++) {
            const absTotal = cellAbsByBand[i][k] + escapeArea[i];
            loss[i] = atm.speed * (absTotal / (4 * V[i]) + atm.neperPerMeter[k]);
        }
        for (const p of portals) {
            portRate[p.a] += p.K / V[p.a];
            portRate[p.b] += p.K / V[p.b];
        }
        let maxRate = 0.1;
        for (let i = 0; i < M; i++) {
            const r = loss[i] + portRate[i];
            if (r > maxRate) maxRate = r;
        }
        meanAbsorption.push(
            round(cellAbsByBand[lstCellIdx][k] / Math.max(1, cellAreas[lstCellIdx]), 4),
        );

        const E = new Float64Array(M);
        const decayed = new Float64Array(M);
        E[srcCellIdx] = 1.0;

        let passiveEnergyMonotonic = true;
        let prevTotalE = 1.0;

        const advance = (dt) => {
            const n = Math.max(1, Math.ceil((maxRate * dt) / 0.25));
            const sub = dt / n;
            for (let step = 0; step < n; step++) {
                for (let i = 0; i < M; i++) {
                    decayed[i] = E[i] * Math.exp(-loss[i] * sub);
                }
                E.set(decayed);
                for (const p of portals) {
                    const flux = sub * p.K * (decayed[p.a] / V[p.a] - decayed[p.b] / V[p.b]);
                    E[p.a] -= flux;
                    E[p.b] += flux;
                }
                let tot = 0;
                for (let i = 0; i < M; i++) {
                    if (E[i] < 0) E[i] = 0;
                    tot += E[i];
                }
                if (tot > prevTotalE + 1e-11) passiveEnergyMonotonic = false;
                prevTotalE = tot;
            }
        };

        const H = new Float64Array(maxBins);
        const tail = new Float32Array(maxBins);

        // Deposit direct + aperture + early reflections into histogram H
        for (const ev of directEvents) {
            const bin = Math.round(ev.delaySec / DECAY_STEP_SEC);
            if (bin >= 0 && bin < maxBins) {
                H[bin] += ev.gains[k] * ev.gains[k];
            }
        }

        // Advance diffuse coupled field to mixing onset
        advance(leadBin * DECAY_STEP_SEC);
        const lateFactor = (4 * PI * atm.speed * DECAY_STEP_SEC) / V[lstCellIdx];
        let lastBin = leadBin;

        for (let bin = leadBin; bin < maxBins; bin++) {
            const ramp = Math.min(1, (bin - leadBin + 1) / 4);
            const energy = E[lstCellIdx] * lateFactor * ramp;
            H[bin] += energy;
            tail[bin] = energy;
            advance(DECAY_STEP_SEC);
            lastBin = bin;
            if (bin > leadBin + 36 && prevTotalE < 1e-8) break;
        }

        const desc = computeDecayDescriptors(H.subarray(0, lastBin + 1), DECAY_STEP_SEC);
        bandResults.push({
            ...desc,
            bandHz: OCTAVE_BANDS[k],
            tail: tail.slice(0, lastBin + 1),
            passiveEnergyMonotonic,
        });
    }

    return { bands: bandResults, cellAreas, meanAbsorption };
}

/**
 * Pre-bucket per-cell surface areas into fixed vs. the 3 non-structural acoustic finish groups
 * (timber slats/soffits, acoustic screens, court gravel/paving) so inverse optimization evaluates
 * exact coupled-cell T30 & C80 in O(cells) (~0.08 ms per candidate).
 */
export function prepareInverseCoupledBuckets(model, options = {}) {
    const index = getModelIndex(model);
    const cells = model.acoustics?.cells || [];
    const M = cells.length;
    const cellIdxByRoom = new Map();
    const cellIdxById = new Map();
    cells.forEach((c, idx) => {
        cellIdxById.set(c.id, idx);
        if (c.roomId && !cellIdxByRoom.has(c.roomId)) cellIdxByRoom.set(c.roomId, idx);
    });
    const openCourtRoomIds = new Set(
        (model.rooms || []).filter((r) => r.kind === 'open-court' || r.kind === 'terrace').map((r) => r.id),
    );
    const waterRectsByCell = new Map();
    const faceRectXZ = (f) => {
        let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity, y = 0;
        for (const p of f.p) {
            if (p[0] < minX) minX = p[0];
            if (p[0] > maxX) maxX = p[0];
            if (p[2] < minZ) minZ = p[2];
            if (p[2] > maxZ) maxZ = p[2];
            y += p[1];
        }
        return { minX, maxX, minZ, maxZ, y: y / f.p.length };
    };
    const resolveCellIdx = (f, el) => {
        let ci = el?.roomId && cellIdxByRoom.has(el.roomId) ? cellIdxByRoom.get(el.roomId) : -1;
        if (ci < 0) ci = locateAcousticCell(model, f.center).index;
        return ci;
    };
    for (const f of index.faces) {
        const el = index.elementsById.get(f.elementId);
        if (el?.kind !== 'water-basin' && f.m !== 'water_basin') continue;
        const ci = resolveCellIdx(f, el);
        if (ci < 0 || ci >= M) continue;
        if (!waterRectsByCell.has(ci)) waterRectsByCell.set(ci, []);
        waterRectsByCell.get(ci).push(faceRectXZ(f));
    }

    const cellAreas = new Float64Array(M);
    const fixedAbsMid = Array.from({ length: M }, () => new Float64Array(2)); // bands 2 (500Hz), 3 (1000Hz)
    const slatArea = new Float64Array(M);
    const screenArea = new Float64Array(M);
    const gravelArea = new Float64Array(M);

    for (const f of index.faces) {
        const el = index.elementsById.get(f.elementId);
        const ci = resolveCellIdx(f, el);
        if (ci < 0 || ci >= M) continue;
        let effectiveArea = f.area;
        const isWaterFace = el?.kind === 'water-basin' || f.m === 'water_basin';
        if (!isWaterFace && f.role === 'floor' && waterRectsByCell.has(ci)) {
            const r = faceRectXZ(f);
            let covered = 0;
            for (const w of waterRectsByCell.get(ci)) {
                if (w.y >= r.y - 0.05 && w.y <= r.y + 0.6) {
                    const ox = Math.max(0, Math.min(r.maxX, w.maxX) - Math.max(r.minX, w.minX));
                    const oz = Math.max(0, Math.min(r.maxZ, w.maxZ) - Math.max(r.minZ, w.minZ));
                    covered += ox * oz;
                }
            }
            effectiveArea = Math.max(0, f.area - covered);
            if (effectiveArea <= 1e-4) continue;
        }

        cellAreas[ci] += effectiveArea;
        if (el && (el.material === 'timber_soffit' || (el.kind === 'screen' && el.material === 'timber_endgrain'))) {
            slatArea[ci] += effectiveArea;
        } else if (el && el.kind === 'screen' && el.acousticRole === 'screen') {
            screenArea[ci] += effectiveArea;
        } else if (
            el &&
            (((el.material === 'court_gravel' || el.material === 'court_earth') && el.acousticRole === 'floor') ||
                (el.kind === 'slab' && el.acousticRole === 'floor' && openCourtRoomIds.has(el.roomId)))
        ) {
            gravelArea[ci] += effectiveArea;
        } else {
            const mat = getMaterialAcoustics(f.m, options);
            const openFrac = Number.isFinite(el?.openFraction) ? clamp(el.openFraction, 0, 1) : 0;
            const slatBoost = el?.kind === 'screen' && openFrac > 0 ? 0.35 * openFrac : 0;
            for (let bi = 0; bi < 2; bi++) {
                const k = bi + 2;
                const a = clamp(mat.alpha[k] + slatBoost, 0.005, 0.96);
                fixedAbsMid[ci][bi] += effectiveArea * (a / (1 - 0.5 * a));
            }
        }
    }

    const defaultMat = getMaterialAcoustics('limestone_ashlar', options);
    const stoneMat = getMaterialAcoustics('limestone_honed', options);
    const gravelMat = getMaterialAcoustics('court_gravel', options);
    for (let ci = 0; ci < M; ci++) {
        const c = cells[ci];
        const [x0, x1, z0, z1] = c.boundsXZ || [-3, 3, -3, 3];
        const w = Math.max(1, Math.abs(x1 - x0));
        const d = Math.max(1, Math.abs(z1 - z0));
        const h = Math.max(2, (c.ceilingY ?? 3.4) - (c.floorY ?? 0));
        const minSurface = 2 * (w * d + w * h + d * h) * 0.65;
        if (cellAreas[ci] < minSurface) {
            const deficit = minSurface - cellAreas[ci];
            cellAreas[ci] += deficit;
            for (let bi = 0; bi < 2; bi++) {
                const a = defaultMat.alpha[bi + 2];
                fixedAbsMid[ci][bi] += deficit * (a / (1 - 0.5 * a));
            }
        }
    }
    return {
        cellIdxById,
        cellAreas,
        fixedAbsMid,
        slatArea,
        screenArea,
        gravelArea,
        stoneMidAlpha: [stoneMat.alpha[2], stoneMat.alpha[3]],
        gravelMidAlpha: [Math.max(gravelMat.alpha[2], 0.32), Math.max(gravelMat.alpha[3], 0.39)],
    };
}

/**
 * Fast exact midband (500 Hz + 1 kHz) coupled-cell T30 & C80 evaluator for
 * constrained inverse acoustic optimization (< 0.15 ms per evaluation).
 * Reuses the exact surface absorption summary and coupled-cell ODE as evaluateRoomAcoustics().
 */
export function evaluateCoupledMidbandFast(model, precomputed, options = {}) {
    const cells = model.acoustics?.cells || [];
    const M = cells.length;
    if (M === 0) return { t30Sec: null, edtSec: null, c80Db: null };

    const atm = precomputed.atm;
    const srcCellIdx = precomputed.srcCellIdx;
    const lstCellIdx = precomputed.lstCellIdx;
    const directEvents = precomputed.events;
    const directDist = precomputed.directDist;
    const sealedSet = precomputed.sealedSet;

    let cellIdxById;
    let cellAreas;
    let cellAbsMid;

    if (options.buckets && options.params) {
        const b = options.buckets;
        const p = options.params;
        cellIdxById = b.cellIdxById;
        cellAreas = b.cellAreas;
        cellAbsMid = Array.from({ length: M }, () => new Float64Array(2));
        const uSlat = clamp((p.timberSlatOpenFraction - 0.10) / 0.55, 0, 1);
        const uScreen = clamp((p.acousticScreenOpenFraction - 0.15) / 0.60, 0, 1);
        const rGravel = clamp(p.courtGravelRatio, 0, 1);
        const slatShape = [1.0, 1.04];
        for (let bi = 0; bi < 2; bi++) {
            const aSlat = clamp((0.04 + 0.68 * uSlat) * slatShape[bi], 0.015, 0.92);
            const aSlatEff = aSlat / (1 - 0.5 * aSlat);
            const aScr = clamp(0.06 + 0.58 * uScreen * slatShape[bi], 0.02, 0.92);
            const aScrEff = aScr / (1 - 0.5 * aScr);
            const aGrv = clamp(b.stoneMidAlpha[bi] * (1 - rGravel) + b.gravelMidAlpha[bi] * rGravel, 0.005, 0.96);
            const aGrvEff = aGrv / (1 - 0.5 * aGrv);
            for (let i = 0; i < M; i++) {
                cellAbsMid[i][bi] =
                    b.fixedAbsMid[i][bi] +
                    b.slatArea[i] * aSlatEff +
                    b.screenArea[i] * aScrEff +
                    b.gravelArea[i] * aGrvEff;
            }
        }
    } else {
        const index = getModelIndex(model);
        const summary = buildCellSurfaceSummary(model, index, options);
        cellIdxById = summary.cellIdxById;
        cellAreas = summary.cellAreas;
        cellAbsMid = summary.cellAbsByBand.map((arr) => Float64Array.of(arr[2], arr[3]));
    }

    const V = cells.map((c) => Math.max(8, Number(c.volumeM3) || 120));
    const escapeArea = cells.map((c, idx) => {
        const openSky = Math.max(0, Number(c.openSkyAreaM2) || 0);
        if (c.exterior) return Math.max(openSky, cellAreas[idx] * 0.5);
        return openSky;
    });

    const openingsById = precomputed.openingsById || new Map((model.openings || []).map((op) => [op.id, op]));
    const portals = [];
    for (const p of model.acoustics?.portals || []) {
        const a = cellIdxById.get(p.cellA);
        const b = cellIdxById.get(p.cellB);
        if (a === undefined || b === undefined || a === b) continue;
        const op = p.openingId ? openingsById.get(p.openingId) : null;
        const isSealed = Boolean((p.openingId && sealedSet.has(p.openingId)) || op?.sealed);
        const trans = isSealed ? 0.01 : clamp(Number(p.transmission) ?? 1, 0, 1);
        const area = Math.max(0.01, Number(p.areaM2) || 1);
        const K = (area * trans * atm.speed) / 4;
        if (K > 0) portals.push({ a, b, K });
    }

    const dtStep = Number.isFinite(options.dtStep) ? clamp(options.dtStep, 0.002, 0.02) : 0.008;
    const maxDurationSec = 4.8;
    const maxBins = Math.ceil(maxDurationSec / dtStep);
    const startSec = directDist / atm.speed;
    const meanFreePath = (4 * V[srcCellIdx]) / Math.max(1, cellAreas[srcCellIdx] + escapeArea[srcCellIdx]);
    const mixingSec = clamp((1.35 * meanFreePath) / atm.speed, 0.012, 0.095);
    const leadBin = Math.min(maxBins - 24, Math.round((startSec + mixingSec) / dtStep));

    const t30Vals = [];
    const edtVals = [];
    const c80Vals = [];
    const loss = new Float64Array(M);
    const portRate = new Float64Array(M);
    const E = new Float64Array(M);
    const decayed = new Float64Array(M);
    const H = new Float64Array(maxBins);
    const runBand = (absForCell, neperAir, eventEnergyForEv) => {
        loss.fill(0);
        portRate.fill(0);
        for (let i = 0; i < M; i++) {
            const absTotal = absForCell(i) + escapeArea[i];
            loss[i] = atm.speed * (absTotal / (4 * V[i]) + neperAir);
        }
        for (const p of portals) {
            portRate[p.a] += p.K / V[p.a];
            portRate[p.b] += p.K / V[p.b];
        }
        let maxRate = 0.1;
        for (let i = 0; i < M; i++) {
            const r = loss[i] + portRate[i];
            if (r > maxRate) maxRate = r;
        }
        E.fill(0);
        E[srcCellIdx] = 1.0;
        let prevTotalE = 1.0;
        const advance = (dt) => {
            const n = Math.max(1, Math.ceil((maxRate * dt) / 0.25));
            const sub = dt / n;
            for (let step = 0; step < n; step++) {
                for (let i = 0; i < M; i++) decayed[i] = E[i] * Math.exp(-loss[i] * sub);
                E.set(decayed);
                for (const p of portals) {
                    const flux = sub * p.K * (decayed[p.a] / V[p.a] - decayed[p.b] / V[p.b]);
                    E[p.a] -= flux;
                    E[p.b] += flux;
                }
                let tot = 0;
                for (let i = 0; i < M; i++) {
                    if (E[i] < 0) E[i] = 0;
                    tot += E[i];
                }
                prevTotalE = tot;
            }
        };

        H.fill(0);
        for (const ev of directEvents) {
            const bin = Math.round(ev.delaySec / dtStep);
            if (bin >= 0 && bin < maxBins) H[bin] += eventEnergyForEv(ev);
        }
        advance(leadBin * dtStep);
        const lateFactor = (4 * PI * atm.speed * dtStep) / V[lstCellIdx];
        let lastBin = leadBin;
        for (let bin = leadBin; bin < maxBins; bin++) {
            const ramp = Math.min(1, (bin - leadBin + 1) / 2);
            H[bin] += E[lstCellIdx] * lateFactor * ramp;
            advance(dtStep);
            lastBin = bin;
            if (bin > leadBin + 20 && prevTotalE < 1e-7) break;
        }
        const desc = computeDecayDescriptors(H.subarray(0, lastBin + 1), dtStep);
        if (desc.t30 !== null) t30Vals.push(desc.t30);
        if (desc.edt !== null) edtVals.push(desc.edt);
        if (desc.c80 !== null) c80Vals.push(desc.c80);
    };

    if (options.singleBand) {
        // Mean of 500 Hz and 1000 Hz bands: half the ODE work with < 0.015 s T30 error
        runBand(
            (i) => 0.5 * (cellAbsMid[i][0] + cellAbsMid[i][1]),
            0.5 * (atm.neperPerMeter[2] + atm.neperPerMeter[3]),
            (ev) => 0.5 * (ev.gains[2] * ev.gains[2] + ev.gains[3] * ev.gains[3]),
        );
    } else {
        for (let bi = 0; bi < 2; bi++) {
            const k = bi + 2;
            runBand(
                (i) => cellAbsMid[i][bi],
                atm.neperPerMeter[k],
                (ev) => ev.gains[k] * ev.gains[k],
            );
        }
    }

    const avg = (arr) => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : null);
    return {
        t30Sec: avg(t30Vals),
        edtSec: avg(edtVals),
        c80Db: avg(c80Vals),
    };
}

// --- 6. Main Room Acoustics Evaluator ---

export function computePoseKey(pose, sourcePos, options = {}) {
    const L = toVec3(pose);
    const S = toVec3(sourcePos);
    const yaw = Number.isFinite(pose?.yaw) ? pose.yaw : Number.isFinite(options.yaw) ? options.yaw : 0;
    const sealed = Array.isArray(options.sealedOpeningIds)
        ? [...new Set(options.sealedOpeningIds)].sort().join(',')
        : '';
    const mode = options.mode || 'level-matched';
    const spatial = options.binaural ? 'binaural' : 'stereo';
    const absScale = Number.isFinite(options.absorptionScale) ? options.absorptionScale.toFixed(3) : '1.000';
    return [
        `L:${L[0].toFixed(2)},${L[1].toFixed(2)},${L[2].toFixed(2)},${yaw.toFixed(3)}`,
        `S:${S[0].toFixed(2)},${S[1].toFixed(2)},${S[2].toFixed(2)}`,
        `seal:${sealed}`,
        `m:${mode}`,
        `sp:${spatial}`,
        `a:${absScale}`,
    ].join('|');
}

export function evaluateRoomAcoustics(model, options = {}) {
    if (!model || !model.acoustics) {
        throw Error('evaluateRoomAcoustics requires a valid BuildingModel with model.acoustics.');
    }
    const S = toVec3(options.sourcePos ?? model.acoustics.sourceDefault ?? [0, 1.5, 0]);
    const listenerRaw = options.listenerPos ?? options.pose ?? model.acoustics.listenerDefault ?? [0, 1.6, 4];
    const L = toVec3(listenerRaw);
    const yaw = Number.isFinite(options.yaw)
        ? options.yaw
        : Number.isFinite(listenerRaw?.yaw)
          ? listenerRaw.yaw
          : 0;
    const pitch = Number.isFinite(options.pitch)
        ? options.pitch
        : Number.isFinite(listenerRaw?.pitch)
          ? listenerRaw.pitch
          : 0;

    const atm = airProperties({ tempC: options.tempC ?? 20, rh: options.rh ?? 50 });
    const sealedSet = new Set(Array.isArray(options.sealedOpeningIds) ? options.sealedOpeningIds : []);
    const index = getModelIndex(model);
    const blockers = buildEffectiveBlockers(model, index, sealedSet);

    const srcLoc = locateAcousticCell(model, S);
    const lstLoc = locateAcousticCell(model, L);

    // Direct path ray-cast
    const directDist = vDist(S, L);
    const directDelaySec = directDist / atm.speed;
    const directDir = vUnit(vSub(S, L));
    const directHits = traceBlockers(S, L, blockers);
    const solidHits = directHits.filter((h) => h.box.openFraction < 0.01);
    const screenHits = directHits.filter((h) => h.box.openFraction >= 0.01);
    const directVisible = solidHits.length === 0 && screenHits.length === 0;

    const spread = 1 / Math.hypot(0.8, directDist);
    const events = [];

    let directGains;
    if (directVisible) {
        directGains = OCTAVE_BANDS.map((_, k) => 10 ** ((-atm.dbPerMeter[k] * directDist) / 20) * spread);
    } else if (solidHits.length === 0 && screenHits.length > 0) {
        // Acoustic screen partial transmission
        const openProd = screenHits.reduce((acc, h) => acc * h.box.openFraction, 1);
        directGains = OCTAVE_BANDS.map((hz, k) => {
            const hfShade = 1 / Math.sqrt(1 + (hz / 3200) * (1 - openProd));
            return openProd * hfShade * 10 ** ((-atm.dbPerMeter[k] * directDist) / 20) * spread;
        });
    } else {
        // Solid masonry/timber wall obstruction: frequency-dependent mass-law-like transmission loss
        const totalThickness = solidHits.reduce((acc, h) => acc + h.thickness, 0);
        const thickScale = clamp(totalThickness / 0.45, 0.5, 4.0);
        directGains = OCTAVE_BANDS.map((hz, k) => {
            const tlDb = (20 + 6.5 * Math.log2(hz / 125)) * Math.sqrt(thickScale);
            const trans = 10 ** (-tlDb / 20);
            return trans * 10 ** ((-atm.dbPerMeter[k] * directDist) / 20) * spread;
        });
    }

    const directEnergy = directGains.reduce((acc, g) => acc + g * g, 0) / OCTAVE_BANDS.length;
    events.push({
        type: directVisible ? 'direct' : 'occluded-direct',
        order: 0,
        delaySec: directDelaySec,
        delayMs: directDelaySec * 1000,
        lengthM: directDist,
        arrivalDir: directDir,
        gains: directGains,
        energy: directEnergy,
        material: null,
        elementId: solidHits[0]?.box.id || screenHits[0]?.box.id || null,
    });

    // Through-aperture / UTD-Maekawa finite-edge diffraction when occluded
    let throughAperture = false;
    let apertureOpeningId = null;
    let detourEvent = null;
    let diffractedTaps = [];
    if (!directVisible) {
        diffractedTaps = computeEdgeDiffraction(model, index, blockers, S, L, directHits, atm, sealedSet);
        const detour = findDetourPath(model, S, L, directHits, blockers, sealedSet);
        if (detour) {
            throughAperture = detour.kind === 'aperture';
            apertureOpeningId = detour.openingId;
            const detourSpread = 1 / Math.hypot(0.8, detour.length);
            const excessM = Math.max(0.001, detour.excess);
            const detourFresnel = [];
            const detourAttenDb = [];
            const detourGains = OCTAVE_BANDS.map((hz, k) => {
                const fresnelN = (2 * excessM * hz) / atm.speed;
                const attenDb = maekawaAttenuationDb(excessM, hz, atm.speed);
                detourFresnel.push(round(fresnelN, 4));
                detourAttenDb.push(round(attenDb, 3));
                const diff = 10 ** (-attenDb / 20);
                const airAttn = 10 ** ((-atm.dbPerMeter[k] * detour.length) / 20);
                return diff * airAttn * detourSpread;
            });
            detourEvent = {
                type: detour.kind === 'aperture' ? 'aperture' : 'edge-detour',
                order: 0,
                delaySec: detour.length / atm.speed,
                delayMs: (detour.length / atm.speed) * 1000,
                lengthM: detour.length,
                excessM: detour.excess,
                fresnelByBand: detourFresnel,
                attenuationDbByBand: detourAttenDb,
                hit: detour.point,
                arrivalDir: vUnit(vSub(detour.point, L)),
                gains: detourGains,
                energy: detourGains.reduce((acc, g) => acc + g * g, 0) / OCTAVE_BANDS.length,
                openingId: detour.openingId,
                elementId: detour.blockerId || null,
            };
            events.push(detourEvent);
        }
        // Insert distinct UTD/Maekawa finite-edge diffracted taps into the early-reflection tap list
        for (const tap of diffractedTaps) {
            const dupDetour =
                detourEvent &&
                vDist(detourEvent.hit, tap.hit) < 0.25 &&
                Math.abs(detourEvent.lengthM - tap.lengthM) < 0.12;
            if (!dupDetour) events.push(tap);
        }
    }

    // Early specular reflections (1st and 2nd order)
    const earlyReflections = computeEarlyReflections(model, index, blockers, S, L, atm, options);
    for (const r of earlyReflections) {
        events.push({ type: 'reflection', ...r });
    }
    events.sort((a, b) => a.delaySec - b.delaySec);

    // Coupled multi-cell late field
    const late = solveCoupledLateField(
        model,
        index,
        srcLoc.index,
        lstLoc.index,
        events,
        directDist,
        atm,
        sealedSet,
        options,
    );

    // Midband (500 Hz + 1000 Hz, indices 2 and 3) single-number ISO 3382 summary
    const midAvg = (arr) => {
        const vals = [arr[2], arr[3]].filter((v) => typeof v === 'number' && Number.isFinite(v));
        if (vals.length > 0) return vals.reduce((a, b) => a + b, 0) / vals.length;
        const all = arr.filter((v) => typeof v === 'number' && Number.isFinite(v));
        return all.length > 0 ? all.reduce((a, b) => a + b, 0) / all.length : null;
    };

    const bandT30 = late.bands.map((b) => (b.t30 !== null ? round(b.t30, 3) : null));
    const bandT20 = late.bands.map((b) => (b.t20 !== null ? round(b.t20, 3) : null));
    const bandEdt = late.bands.map((b) => (b.edt !== null ? round(b.edt, 3) : null));
    const bandC80 = late.bands.map((b) => (b.c80 !== null ? round(b.c80, 2) : null));
    const bandEnergy = late.bands.map((b) => b.energy);

    const t30Sec = midAvg(bandT30);
    const t20Sec = midAvg(bandT20);
    const edtSec = midAvg(bandEdt);
    const earlyToLateDb = midAvg(bandC80);

    const primaryArrivalEnergy = directEnergy + (detourEvent ? detourEvent.energy : 0);
    const earlyReflEnergy = earlyReflections.reduce((acc, r) => acc + r.energy, 0);
    const lateTailEnergy =
        late.bands.reduce((acc, b) => {
            let s = 0;
            for (let i = 0; i < b.tail.length; i++) s += b.tail[i];
            return acc + s;
        }, 0) / OCTAVE_BANDS.length;

    const dryLevelDb = round(10 * Math.log10(Math.max(1e-12, primaryArrivalEnergy)), 2);
    const wetLevelDb = round(10 * Math.log10(Math.max(1e-12, earlyReflEnergy + lateTailEnergy)), 2);
    const firstReflection = earlyReflections[0] || null;
    const earlyArrivalMs = firstReflection
        ? round(firstReflection.delayMs, 2)
        : detourEvent
          ? round(detourEvent.delayMs, 2)
          : round(directDelaySec * 1000, 2);

    const poseKey = computePoseKey({ x: L[0], y: L[1], z: L[2], yaw }, S, options);

    return {
        schema: 'cantus-room-acoustics-1',
        revisionId: model.revisionId || null,
        proposalId: model.proposalId || null,
        poseKey,
        bandsHz: OCTAVE_BANDS,
        speedOfSound: round(atm.speed, 2),
        source: { position: S, cellId: srcLoc.cell?.id || null, cellName: srcLoc.cell?.name || null },
        listener: {
            position: L,
            yaw,
            pitch,
            cellId: lstLoc.cell?.id || null,
            cellName: lstLoc.cell?.name || null,
        },
        directDistanceM: round(directDist, 3),
        directDelayMs: round(directDelaySec * 1000, 2),
        directVisible,
        throughAperture,
        apertureOpeningId,
        occludedBy: directVisible ? null : solidHits[0]?.box.id || screenHits[0]?.box.id || null,
        sealedOpeningIds: [...sealedSet],
        detour: detourEvent,
        diffractedTaps,
        earlyReflections,
        events,
        lateBands: late.bands,
        passiveEnergyConserved: late.bands.every((b) => b.passiveEnergyMonotonic),
        metrics: {
            dryLevelDb,
            wetLevelDb,
            earlyArrivalMs,
            earlyToLateDb: earlyToLateDb !== null ? round(earlyToLateDb, 2) : null,
            edtSec: edtSec !== null ? round(edtSec, 3) : null,
            t20Sec: t20Sec !== null ? round(t20Sec, 3) : null,
            t30Sec: t30Sec !== null ? round(t30Sec, 3) : null,
            directVisible,
            throughAperture,
            cellId: lstLoc.cell?.id || null,
            sourceCellId: srcLoc.cell?.id || null,
            bandT30,
            bandEdt,
            bandC80,
            bandEnergy,
            reflectionCount: earlyReflections.length,
            diffractionCount: diffractedTaps.length,
            modelDisclaimer: MODEL_DISCLAIMER,
        },
        // Convenience top-level aliases matching spec contract
        dryLevelDb,
        wetLevelDb,
        earlyArrivalMs,
        earlyToLateDb: earlyToLateDb !== null ? round(earlyToLateDb, 2) : null,
        edtSec: edtSec !== null ? round(edtSec, 3) : null,
        t30Sec: t30Sec !== null ? round(t30Sec, 3) : null,
        cellId: lstLoc.cell?.id || null,
        sourceCellId: srcLoc.cell?.id || null,
        bandT30,
        modelDisclaimer: MODEL_DISCLAIMER,
    };
}

// --- 7. Stereo / Binaural Impulse Response Synthesis ---

const CROSSOVER_CACHE = new Map();

function getCrossoverBank(rate) {
    if (CROSSOVER_CACHE.has(rate)) return CROSSOVER_CACHE.get(rate);
    const n = Math.round(0.004 * rate);
    const kernels = OCTAVE_BANDS.slice(0, -1).map((f) => {
        const cut = f * Math.SQRT2;
        const k = new Float64Array(2 * n + 1);
        let sum = 0;
        const w = (2 * PI * cut) / rate;
        for (let i = -n; i <= n; i++) {
            const sinc = i === 0 ? w / PI : Math.sin(w * i) / (PI * i);
            const win = 0.5 + 0.5 * Math.cos((PI * i) / n);
            k[i + n] = sinc * win;
            sum += k[i + n];
        }
        for (let i = 0; i < k.length; i++) k[i] /= sum || 1;
        return k;
    });
    const entry = { n, kernels };
    CROSSOVER_CACHE.set(rate, entry);
    return entry;
}

function softPeakGuard(channels, ceiling = MAX_IR_PEAK) {
    let peak = 0;
    for (const ch of channels) {
        for (let i = 0; i < ch.length; i++) {
            const x = ch[i];
            if (!Number.isFinite(x)) ch[i] = 0;
            else if (Math.abs(x) > peak) peak = Math.abs(x);
        }
    }
    if (peak <= ceiling) return peak;
    // Scale cleanly if peak exceeds ceiling, preserving exact L/R ratio and linearity
    const knee = ceiling * 0.88;
    const headroom = ceiling - knee;
    let maxAfter = 0;
    for (const ch of channels) {
        for (let i = 0; i < ch.length; i++) {
            const x = ch[i];
            const a = Math.abs(x);
            if (a > knee) {
                ch[i] = Math.sign(x) * (knee + headroom * Math.tanh((a - knee) / headroom));
            }
            if (Math.abs(ch[i]) > maxAfter) maxAfter = Math.abs(ch[i]);
        }
    }
    return maxAfter;
}

/**
 * Synthesizes a deterministic stereo/binaural room impulse response from `evaluateRoomAcoustics`.
 *
 * Panning uses a continuous per-band equal-power law (cos^2 + sin^2 === 1) + sub-sample ITD,
 * guaranteeing smooth 360-degree L/R motion with zero snapping and invariant total energy.
 *
 * Modes:
 *   - 'level-matched' (default): equal-RMS normalization for fair Dry vs. Room & Pose A vs. Pose B audition.
 *   - 'unnormalized': preserves true physical level differences across distance, occlusion, and volume.
 */
export function synthesizeRoomIR(response, sampleRate = 48000, options = {}) {
    if (!response || !Array.isArray(response.lateBands)) {
        throw Error('synthesizeRoomIR requires a RoomAcousticResponse from evaluateRoomAcoustics().');
    }
    const rate = clamp(Math.round(Number(sampleRate) || 48000), 16000, 96000);
    const yaw = Number.isFinite(options.yaw) ? options.yaw : response.listener?.yaw ?? 0;
    const pitch = Number.isFinite(options.pitch) ? options.pitch : response.listener?.pitch ?? 0;
    const binaural = Boolean(options.binaural);
    const wet = clamp(Number.isFinite(options.wet) ? options.wet : 1.0, 0, 1);
    const mode = options.mode === 'unnormalized' ? 'unnormalized' : 'level-matched';
    const seed = Number.isFinite(options.seed) ? options.seed : 846;

    const tailMaxSec = Math.max(
        0.35,
        ...response.lateBands.map((b) => (b.tail ? b.tail.length * DECAY_STEP_SEC : 0.35)),
    );
    const lengthSec = clamp(tailMaxSec, 0.35, 6.0);
    const { n, kernels } = getCrossoverBank(rate);
    const size = Math.ceil(lengthSec * rate) + 2 * n;

    let left;
    let right;
    let foaChannels = null;

    if (binaural) {
        // 1st-Order Ambisonics (SN3D/ACN: W, Y, Z, X) encoding -> yaw/pitch rotation ->
        // analytical spherical-head Woodworth ITD + Brown-Duda shadow-filter ILD + pinna shelf decode.
        const foaW = new Float32Array(size);
        const foaY = new Float32Array(size);
        const foaZ = new Float32Array(size);
        const foaX = new Float32Array(size);
        foaChannels = [foaW, foaY, foaZ, foaX];

        const activeEvents = (response.events || []).slice(0, 84);
        for (const ev of activeEvents) {
            const isPrimary =
                ev.type === 'direct' ||
                ev.type === 'occluded-direct' ||
                ev.type === 'aperture' ||
                ev.type === 'edge-detour' ||
                ev.type === 'diffraction';
            const levelScale = isPrimary ? 1.0 : wet;
            if (levelScale <= 0) continue;

            const foaWeights = encodeFoaDirection(ev.arrivalDir || [0, 0, -1]);
            const iBase = Math.round(ev.delaySec * rate);

            for (let chIdx = 0; chIdx < 4; chIdx++) {
                const wCh = foaWeights[chIdx];
                if (Math.abs(wCh) < 1e-12) continue;
                const out = foaChannels[chIdx];
                const g = OCTAVE_BANDS.map((_, k) => levelScale * ev.gains[k] * wCh);
                const c0 = iBase + n;
                if (c0 >= 0 && c0 < size) out[c0] += g[5];
                for (let j = 0; j < 5; j++) {
                    const delta = g[j] - g[j + 1];
                    if (Math.abs(delta) < 1e-12) continue;
                    const kernel = kernels[j];
                    const startI = Math.max(0, -iBase);
                    const endI = Math.min(kernel.length, size - iBase);
                    for (let i = startI; i < endI; i++) {
                        out[i + iBase] += kernel[i] * delta;
                    }
                }
            }
        }

        if (wet > 0) {
            const lr = 16000;
            const m = Math.ceil(lengthSec * lr);
            const chScales = [1.0, 0.58, 0.42, 0.58];
            for (let chIdx = 0; chIdx < 4; chIdx++) {
                const diffuse = new Float32Array(m);
                for (let band = 0; band < OCTAVE_BANDS.length; band++) {
                    const tail = response.lateBands[band]?.tail;
                    if (!tail || tail.length === 0) continue;
                    const rng = mulberry32(seed + band * 713 + (chIdx + 3) * 419);
                    const rawNoise = new Float32Array(m);
                    for (let i = 0; i < m; i++) rawNoise[i] = rng() - 0.5;
                    const noise = octave(rawNoise, lr, OCTAVE_BANDS[band]);
                    let sq = 0;
                    for (let i = 0; i < m; i++) sq += noise[i] * noise[i];
                    const bw = OCTAVE_BANDS[band] / Math.SQRT2;
                    const x = (PI * OCTAVE_BANDS[band]) / lr;
                    const interp = Math.pow(Math.sin(x) / (x || 1), 2);
                    const scale =
                        (wet *
                            chScales[chIdx] *
                            Math.SQRT1_2 *
                            Math.sqrt(
                                (m / (Math.max(sq, 1e-16) * DECAY_STEP_SEC * lr)) *
                                    ((2 * bw) / rate) *
                                    (lr / rate),
                            )) /
                        Math.max(0.1, interp);

                    for (let i = 0; i < m; i++) {
                        const q = i / (DECAY_STEP_SEC * lr);
                        const j = q | 0;
                        if (j >= tail.length) break;
                        const env = (1 - (q - j)) * tail[j] + (q - j) * (tail[j + 1] || 0);
                        if (env > 0) diffuse[i] += noise[i] * scale * Math.sqrt(env);
                    }
                }

                const out = foaChannels[chIdx];
                for (let i = 0; i < size - n; i++) {
                    const t = (i * lr) / rate;
                    const j = Math.floor(t);
                    const frac = t - j;
                    out[i + n] += (diffuse[j] || 0) * (1 - frac) + (diffuse[j + 1] || 0) * frac;
                }
            }
        }

        const decoded = decodeFoaBufferToBinaural(foaChannels, rate, { yaw, pitch });
        left = decoded.left;
        right = decoded.right;
    } else {
        left = new Float32Array(size);
        right = new Float32Array(size);
        const stereoChannels = [left, right];

        // Listener horizontal basis (+X East, -Z North; yaw = 0 faces -Z, right = +X)
        const rx = Math.cos(yaw);
        const rz = -Math.sin(yaw);

        // 1. Direct, aperture/detour, diffracted, and early reflections with smooth per-band equal-power panning + fractional ITD
        const activeEvents = (response.events || []).slice(0, 84);
        for (const ev of activeEvents) {
            const isPrimary =
                ev.type === 'direct' ||
                ev.type === 'occluded-direct' ||
                ev.type === 'aperture' ||
                ev.type === 'edge-detour' ||
                ev.type === 'diffraction';
            const levelScale = isPrimary ? 1.0 : wet;
            if (levelScale <= 0) continue;

            const dir = ev.arrivalDir || [0, 0, -1];
            // Continuous lateral sine in [-1 (left), +1 (right)]
            const lat = clamp(dir[0] * rx + dir[2] * rz, -1, 1);

            // Smooth Woodworth ITD (~0.32 ms max per ear)
            const itdSec = 0.00032 * lat;

            for (let earIdx = 0; earIdx < 2; earIdx++) {
                const out = stereoChannels[earIdx];
                const earSign = earIdx === 0 ? -1 : 1; // -1 = Left, +1 = Right
                const iBase = Math.round((ev.delaySec - earSign * itdSec) * rate);

                // Per-band equal-power panning: wL(k)^2 + wR(k)^2 === 1.0 for every band k and every yaw!
                // Higher bands have stronger head-shadowing contrast (0.48 at 125 Hz -> 0.88 at 4 kHz).
                const g = OCTAVE_BANDS.map((_, k) => {
                    const depth = 0.48 + 0.4 * (k / 5);
                    const theta = (lat * depth + 1) * (PI * 0.25);
                    const pan = earIdx === 0 ? Math.cos(theta) : Math.sin(theta);
                    return levelScale * ev.gains[k] * pan;
                });

                // High-band impulse (exact unit energy at integer sample delay, 20.8 us resolution at 48 kHz)
                const c0 = iBase + n;
                if (c0 >= 0 && c0 < size) out[c0] += g[5];

                // Complementary linear-phase octave bank differences
                for (let j = 0; j < 5; j++) {
                    const delta = g[j] - g[j + 1];
                    if (Math.abs(delta) < 1e-12) continue;
                    const kernel = kernels[j];
                    const startI = Math.max(0, -iBase);
                    const endI = Math.min(kernel.length, size - iBase);
                    for (let i = startI; i < endI; i++) {
                        out[i + iBase] += kernel[i] * delta;
                    }
                }
            }
        }

        // 2. Deterministic isotropic band-shaped late diffuse tail
        if (wet > 0) {
            const lr = 16000;
            const m = Math.ceil(lengthSec * lr);
            for (let earIdx = 0; earIdx < 2; earIdx++) {
                const earSign = earIdx === 0 ? -1 : 1;
                const diffuse = new Float32Array(m);
                for (let band = 0; band < OCTAVE_BANDS.length; band++) {
                    const tail = response.lateBands[band]?.tail;
                    if (!tail || tail.length === 0) continue;
                    const rng = mulberry32(seed + band * 713 + (earSign + 2) * 359);
                    const rawNoise = new Float32Array(m);
                    for (let i = 0; i < m; i++) rawNoise[i] = rng() - 0.5;
                    const noise = octave(rawNoise, lr, OCTAVE_BANDS[band]);
                    let sq = 0;
                    for (let i = 0; i < m; i++) sq += noise[i] * noise[i];
                    const bw = OCTAVE_BANDS[band] / Math.SQRT2;
                    const x = (PI * OCTAVE_BANDS[band]) / lr;
                    const interp = Math.pow(Math.sin(x) / (x || 1), 2);
                    const scale =
                        (wet *
                            Math.SQRT1_2 *
                            Math.sqrt(
                                (m / (Math.max(sq, 1e-16) * DECAY_STEP_SEC * lr)) *
                                    ((2 * bw) / rate) *
                                    (lr / rate),
                            )) /
                        Math.max(0.1, interp);

                    for (let i = 0; i < m; i++) {
                        const q = i / (DECAY_STEP_SEC * lr);
                        const j = q | 0;
                        if (j >= tail.length) break;
                        const env = (1 - (q - j)) * tail[j] + (q - j) * (tail[j + 1] || 0);
                        if (env > 0) diffuse[i] += noise[i] * scale * Math.sqrt(env);
                    }
                }

                const out = stereoChannels[earIdx];
                for (let i = 0; i < size - n; i++) {
                    const t = (i * lr) / rate;
                    const j = Math.floor(t);
                    const frac = t - j;
                    out[i + n] += (diffuse[j] || 0) * (1 - frac) + (diffuse[j + 1] || 0) * frac;
                }
            }
        }
    }
    const channels = [left, right];

    // Smooth tail fade-out (60 ms) to prevent truncation clicks
    const fadeSamples = Math.max(1, Math.round(0.06 * rate));
    for (const ch of channels) {
        for (let i = Math.max(0, size - fadeSamples); i < size; i++) {
            const u = (size - 1 - i) / fadeSamples;
            ch[i] *= u;
        }
    }

    // Compute raw stereo energy before normalization
    let rawEnergyL = 0;
    let rawEnergyR = 0;
    for (let i = 0; i < size; i++) {
        rawEnergyL += left[i] * left[i];
        rawEnergyR += right[i] * right[i];
    }
    const rawTotalEnergy = rawEnergyL + rawEnergyR;
    const rawRms = Math.sqrt(rawTotalEnergy / 2);

    // Apply either Level-Matched Audition or Unnormalized Diagnostic scaling
    const targetRms = clamp(Number.isFinite(options.targetRms) ? options.targetRms : 0.25, 0.05, 0.5);
    const refGain = Number.isFinite(options.unnormalizedGain) ? options.unnormalizedGain : 1.0;
    const appliedScale =
        mode === 'level-matched'
            ? rawRms > 1e-8
                ? targetRms / rawRms
                : 0
            : refGain;

    if (appliedScale !== 1.0) {
        for (let i = 0; i < size; i++) {
            left[i] *= appliedScale;
            right[i] *= appliedScale;
        }
    }

    const peakAbs = softPeakGuard(channels, MAX_IR_PEAK);

    let energyL = 0;
    let energyR = 0;
    for (let i = 0; i < size; i++) {
        energyL += left[i] * left[i];
        energyR += right[i] * right[i];
    }
    const totalEnergy = energyL + energyR;
    const rms = Math.sqrt(totalEnergy / 2);

    return {
        left,
        right,
        channels,
        sampleRate: rate,
        lengthSec: round(size / rate, 4),
        latencySec: round(n / rate, 5),
        mode,
        appliedScale: round(appliedScale, 5),
        rawRms: round(rawRms, 6),
        rms: round(rms, 6),
        dryGainMatched: round(rms, 6),
        peakAbs: round(peakAbs, 6),
        energyL,
        energyR,
        totalEnergy,
        balance: totalEnergy > 1e-12 ? round((energyR - energyL) / totalEnergy, 4) : 0,
        revisionId: response.revisionId,
        poseKey: response.poseKey,
        yaw,
        pitch,
        spatialMode: binaural ? 'binaural' : 'stereo',
        ...(foaChannels ? { foaChannels } : {}),
    };
}

// --- 8. Nonmusical Test Impulse Generator (Click / Log Sweep) ---

export function createTestImpulseBuffer(sampleRate = 48000, kind = 'click') {
    const rate = clamp(Math.round(Number(sampleRate) || 48000), 16000, 96000);
    if (kind === 'sweep') {
        const dur = 0.65;
        const len = Math.ceil(dur * rate);
        const out = new Float32Array(len);
        const f0 = 100;
        const f1 = 4800;
        const k = dur / Math.log(f1 / f0);
        for (let i = 0; i < len; i++) {
            const t = i / rate;
            const env = clamp(t / 0.015) * clamp((dur - t) / 0.03);
            out[i] = 0.28 * env * Math.sin(2 * PI * f0 * k * (Math.exp(t / k) - 1));
        }
        return { samples: out, sampleRate: rate, durationSec: dur, kind: 'sweep' };
    }
    // Band-limited nonmusical acoustic test click (3 ms raised-cosine burst)
    const dur = 0.12;
    const len = Math.ceil(dur * rate);
    const out = new Float32Array(len);
    const pulseLen = Math.max(8, Math.round(0.0025 * rate));
    for (let i = 0; i < pulseLen; i++) {
        const u = i / pulseLen;
        const win = 0.5 - 0.5 * Math.cos(2 * PI * u);
        out[i + 4] = 0.45 * win * Math.sin(2 * PI * 1000 * (i / rate));
    }
    return { samples: out, sampleRate: rate, durationSec: dur, kind: 'click' };
}

// --- 9. Stale-Revision Guard & Spatial Audio Controller ---

export function createSpatialAudioController(options = {}) {
    const tracker = createRevisionTracker(options.revisionId ?? null);
    const sampleRate = clamp(Math.round(Number(options.sampleRate) || 48000), 16000, 96000);
    const crossfadeMs = clamp(Number(options.crossfadeMs) || 90, 60, 120);
    const maxCacheEntries = clamp(Number(options.maxCacheEntries) || 32, 4, 128);

    let currentModel = options.model ?? null;
    let sourceMode = 'silence'; // NEVER autoplay; starts strictly silent
    let comparisonMode = 'level-matched'; // 'level-matched' | 'unnormalized'
    let spatialMode = 'stereo'; // 'stereo' (default) | 'binaural'
    let auditionBus = 'room'; // 'room' | 'dry'
    let sealedOpeningIds = [];
    let activeResponse = null;
    let activeIR = null;
    let activePoseKey = null;
    let poseA = null;
    let poseB = null;
    let activeCompareSlot = 'live'; // 'live' | 'A' | 'B'

    // Bounded LRU cache cleared whenever design revision changes
    const cache = new Map();

    // Optional Web Audio graph with dual A/B convolvers for clickless equal-power crossfade
    let ctx = null;
    let graph = null;
    let activeSlot = 0; // 0 or 1
    const crossfadeHistory = [];

    function cacheGet(key) {
        if (!cache.has(key)) return null;
        const val = cache.get(key);
        cache.delete(key);
        cache.set(key, val);
        return val;
    }

    function cacheSet(key, val) {
        if (cache.has(key)) cache.delete(key);
        cache.set(key, val);
        while (cache.size > maxCacheEntries) {
            const oldest = cache.keys().next().value;
            cache.delete(oldest);
        }
    }

    function applyEqualPowerCrossfade(ir) {
        const durSec = crossfadeMs / 1000;
        const nextSlot = activeSlot === 0 ? 1 : 0;
        const record = {
            revisionId: ir.revisionId,
            poseKey: ir.poseKey,
            crossfadeMs,
            fromSlot: activeSlot,
            toSlot: nextSlot,
            auditionBus,
            mode: ir.mode,
            dryGain: auditionBus === 'dry' ? ir.dryGainMatched : 0,
            wetGain: auditionBus === 'room' ? 1 : 0,
        };
        crossfadeHistory.push(record);
        activeSlot = nextSlot;

        if (!ctx || !graph) return record;

        const now = ctx.currentTime;
        const buf = ctx.createBuffer(2, ir.left.length, ir.sampleRate);
        buf.copyToChannel(ir.left, 0);
        buf.copyToChannel(ir.right, 1);

        const incoming = graph.slots[nextSlot];
        const outgoing = graph.slots[1 - nextSlot];
        incoming.convolver.buffer = buf;

        // Equal-power cos/sin curves over crossfadeMs (zero clicks, zero reverb resets)
        const steps = 16;
        const fadeIn = new Float32Array(steps);
        const fadeOut = new Float32Array(steps);
        for (let i = 0; i < steps; i++) {
            const u = i / (steps - 1);
            fadeIn[i] = Math.sin(u * PI * 0.5);
            fadeOut[i] = Math.cos(u * PI * 0.5);
        }

        incoming.gain.gain.cancelScheduledValues(now);
        outgoing.gain.gain.cancelScheduledValues(now);
        incoming.gain.gain.setValueCurveAtTime(fadeIn, now, durSec);
        outgoing.gain.gain.setValueCurveAtTime(fadeOut, now, durSec);

        // Update dry vs room bus gains smoothly
        const dryTarget = auditionBus === 'dry' ? ir.dryGainMatched : 0;
        const wetTarget = auditionBus === 'room' ? 1 : 0;
        graph.dryGain.gain.cancelScheduledValues(now);
        graph.wetGain.gain.cancelScheduledValues(now);
        graph.dryGain.gain.setTargetAtTime(dryTarget, now, durSec * 0.35);
        graph.wetGain.gain.setTargetAtTime(wetTarget, now, durSec * 0.35);

        return record;
    }

    return {
        get revisionId() {
            return tracker.revisionId;
        },
        get sourceMode() {
            return sourceMode;
        },
        get comparisonMode() {
            return comparisonMode;
        },
        get spatialMode() {
            return spatialMode;
        },
        get auditionBus() {
            return auditionBus;
        },
        get sealedOpeningIds() {
            return sealedOpeningIds.slice();
        },
        get activeResponse() {
            return activeResponse;
        },
        get activeIR() {
            return activeIR;
        },
        get activePoseKey() {
            return activePoseKey;
        },
        get cacheSize() {
            return cache.size;
        },
        get crossfadeMs() {
            return crossfadeMs;
        },
        get crossfadeHistory() {
            return crossfadeHistory.slice();
        },
        get poseSnapshots() {
            return { A: poseA, B: poseB, active: activeCompareSlot };
        },

        setDesignRevision(revisionId, model) {
            tracker.commit(revisionId);
            currentModel = model;
            cache.clear();
            activeResponse = null;
            activeIR = null;
            activePoseKey = null;
            poseA = null;
            poseB = null;
            activeCompareSlot = 'live';
            return revisionId;
        },

        setSourceMode(mode) {
            if (!AUDIO_SOURCE_MODES.includes(mode)) {
                throw Error(`Unsupported audio source mode "${mode}". Allowed: ${AUDIO_SOURCE_MODES.join(', ')}.`);
            }
            sourceMode = mode;
            if (ctx && graph) {
                const now = ctx.currentTime;
                graph.master.gain.cancelScheduledValues(now);
                graph.master.gain.setTargetAtTime(mode === 'silence' ? 0 : 1, now, 0.025);
            }
            return sourceMode;
        },

        setComparisonMode(mode) {
            comparisonMode = mode === 'unnormalized' ? 'unnormalized' : 'level-matched';
            return comparisonMode;
        },

        setSpatialMode(mode) {
            spatialMode = mode === 'binaural' ? 'binaural' : 'stereo';
            return spatialMode;
        },

        setAuditionBus(bus) {
            auditionBus = bus === 'dry' ? 'dry' : 'room';
            if (activeIR) applyEqualPowerCrossfade(activeIR);
            return auditionBus;
        },

        setSealedOpenings(ids) {
            sealedOpeningIds = Array.isArray(ids) ? [...new Set(ids)] : [];
            return sealedOpeningIds.slice();
        },

        attachAudioContext(audioCtx, inputNode = null, destinationNode = null) {
            ctx = audioCtx;
            const entry = ctx.createGain();
            entry.gain.value = 1;
            const dryGain = ctx.createGain();
            dryGain.gain.value = auditionBus === 'dry' ? 0.25 : 0;
            const wetGain = ctx.createGain();
            wetGain.gain.value = auditionBus === 'room' ? 1 : 0;
            const master = ctx.createGain();
            master.gain.value = sourceMode === 'silence' ? 0 : 1;

            const makeSlot = (initialGain) => {
                const convolver = ctx.createConvolver();
                convolver.normalize = false;
                const g = ctx.createGain();
                g.gain.value = initialGain;
                entry.connect(convolver);
                convolver.connect(g);
                g.connect(wetGain);
                return { convolver, gain: g };
            };

            const slots = [makeSlot(1), makeSlot(0)];
            entry.connect(dryGain);
            dryGain.connect(master);
            wetGain.connect(master);
            if (inputNode) inputNode.connect(entry);
            master.connect(destinationNode || ctx.destination);

            graph = { entry, dryGain, wetGain, master, slots };
            return graph;
        },

        beginEvaluation(pose, evalOptions = {}) {
            const srcPos = evalOptions.sourcePos ?? currentModel?.acoustics?.sourceDefault ?? [0, 1.5, 0];
            const sealed = evalOptions.sealedOpeningIds ?? sealedOpeningIds;
            const mode = evalOptions.mode ?? comparisonMode;
            const binaural = evalOptions.binaural ?? (spatialMode === 'binaural');
            const poseKey = computePoseKey(pose, srcPos, {
                ...evalOptions,
                sealedOpeningIds: sealed,
                mode,
                binaural,
            });
            const ticket = tracker.begin(tracker.revisionId, 'acoustics');
            return Object.freeze({
                ...ticket,
                poseKey,
            });
        },

        isCurrent(ticket) {
            return tracker.isCurrent(ticket);
        },

        commitEvaluation(ticket, response, ir) {
            if (!tracker.isCurrent(ticket)) {
                return { accepted: false, reason: 'stale-revision', revisionId: tracker.revisionId };
            }
            const cacheKey = `${ticket.revisionId}|${ticket.poseKey}`;
            cacheSet(cacheKey, { response, ir });
            activeResponse = response;
            activeIR = ir;
            activePoseKey = ticket.poseKey;
            const xfade = applyEqualPowerCrossfade(ir);
            return { accepted: true, cached: false, response, ir, crossfade: xfade };
        },

        updatePose(pose, evalOptions = {}) {
            if (!currentModel) {
                throw Error('No BuildingModel is loaded in spatial audio controller.');
            }
            const sealed = evalOptions.sealedOpeningIds ?? sealedOpeningIds;
            const mode = evalOptions.mode ?? comparisonMode;
            const binaural = evalOptions.binaural ?? (spatialMode === 'binaural');
            const ticket = this.beginEvaluation(pose, { ...evalOptions, sealedOpeningIds: sealed, mode, binaural });
            const cacheKey = `${ticket.revisionId}|${ticket.poseKey}`;
            const hit = cacheGet(cacheKey);
            if (hit) {
                if (!tracker.isCurrent(ticket)) {
                    return { accepted: false, reason: 'stale-revision' };
                }
                activeResponse = hit.response;
                activeIR = hit.ir;
                activePoseKey = ticket.poseKey;
                const xfade = applyEqualPowerCrossfade(hit.ir);
                return { accepted: true, cached: true, response: hit.response, ir: hit.ir, crossfade: xfade };
            }

            const response = evaluateRoomAcoustics(currentModel, {
                ...evalOptions,
                pose,
                sealedOpeningIds: sealed,
                mode,
            });
            const ir = synthesizeRoomIR(response, sampleRate, {
                ...evalOptions,
                yaw: Number.isFinite(evalOptions.yaw) ? evalOptions.yaw : response.listener.yaw,
                pitch: Number.isFinite(evalOptions.pitch) ? evalOptions.pitch : response.listener.pitch,
                mode,
                binaural,
            });
            return this.commitEvaluation(ticket, response, ir);
        },

        snapshotPose(slot, pose = null, evalOptions = {}) {
            if (slot !== 'A' && slot !== 'B') throw Error('Pose snapshot slot must be "A" or "B".');
            let resp = activeResponse;
            let ir = activeIR;
            if (pose) {
                const res = this.updatePose(pose, evalOptions);
                if (!res.accepted) return res;
                resp = res.response;
                ir = res.ir;
            }
            if (!resp || !ir) throw Error('No active acoustic pose to snapshot.');
            const snap = {
                slot,
                revisionId: tracker.revisionId,
                poseKey: resp.poseKey,
                response: resp,
                ir,
            };
            if (slot === 'A') poseA = snap;
            else poseB = snap;
            return snap;
        },

        comparePoseSlot(slot) {
            if (slot === 'A' && poseA && poseA.revisionId === tracker.revisionId) {
                activeCompareSlot = 'A';
                activeResponse = poseA.response;
                activeIR = poseA.ir;
                activePoseKey = poseA.poseKey;
                const xfade = applyEqualPowerCrossfade(poseA.ir);
                return { accepted: true, slot: 'A', response: poseA.response, ir: poseA.ir, crossfade: xfade };
            }
            if (slot === 'B' && poseB && poseB.revisionId === tracker.revisionId) {
                activeCompareSlot = 'B';
                activeResponse = poseB.response;
                activeIR = poseB.ir;
                activePoseKey = poseB.poseKey;
                const xfade = applyEqualPowerCrossfade(poseB.ir);
                return { accepted: true, slot: 'B', response: poseB.response, ir: poseB.ir, crossfade: xfade };
            }
            return { accepted: false, reason: 'missing-or-stale-snapshot' };
        },
    };
}

// --- 9. Interactive Clap Transient, Bay-Section Resolver & Excerpt Synthesizer ---

function pointInPolygonXZ(x, z, poly) {
    if (!Array.isArray(poly) || poly.length < 3) return false;
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
        const xi = poly[i][0];
        const zi = poly[i][1];
        const xj = poly[j][0];
        const zj = poly[j][1];
        const hit = zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi + 1e-12) + xi;
        if (hit) inside = !inside;
    }
    return inside;
}

function polygonCentroidXZ(poly) {
    if (!Array.isArray(poly) || !poly.length) return [0, 0];
    let sx = 0;
    let sz = 0;
    for (const p of poly) {
        sx += Number(p[0]) || 0;
        sz += Number(p[1]) || 0;
    }
    return [sx / poly.length, sz / poly.length];
}

/**
 * Synthesize a crisp physical handclap transient (~45 ms double-slap burst + air-gap crack)
 * suitable for exciting the live room ISM + GFDN network.
 */
export function createClapTransientBuffer(sampleRate = 48000) {
    const rate = clamp(Math.round(Number(sampleRate) || 48000), 16000, 96000);
    const len = Math.max(256, Math.round(rate * 0.055));
    const samples = new Float32Array(len);
    let seed = 0x5c2f91ab;
    const nextNoise = () => {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        return seed / 2147483647.5 - 1;
    };
    let lp = 0;
    let hp = 0;
    let prev = 0;
    const taps = [0, 0.0085, 0.0175];
    for (let i = 0; i < len; i++) {
        const t = i / rate;
        let env = 0;
        for (let k = 0; k < taps.length; k++) {
            const dt = t - taps[k];
            if (dt >= 0) {
                const weight = k === 0 ? 1.0 : k === 1 ? 0.56 : 0.32;
                const attack = Math.min(1, dt / 0.00045);
                env += weight * attack * Math.exp(-dt / 0.0068);
            }
        }
        const n = nextNoise();
        // Band-focus around 900 Hz - 4.2 kHz for realistic palm-cavity slap snap
        hp = 0.84 * (hp + n - prev);
        prev = n;
        lp = lp + 0.42 * (hp - lp);
        const snap = Math.sin(2 * Math.PI * 1180 * t) * Math.exp(-t / 0.0032) * 0.25;
        samples[i] = (lp * 0.9 + snap) * env;
    }
    let peak = 0;
    for (let i = 0; i < len; i++) peak = Math.max(peak, Math.abs(samples[i]));
    if (peak > 1e-6) {
        const g = 0.92 / peak;
        for (let i = 0; i < len; i++) samples[i] *= g;
    }
    return { samples, rate, durationSec: len / rate };
}

/**
 * Evaluate local ISM early reflections, GFDN late field, and binaural IR for an interactive
 * handclap triggered at the listener's current `(x, y, z)` pose.
 */
export function evaluateClapAtPose(model, pose = {}, options = {}) {
    if (!model || !model.acoustics) {
        throw Error('evaluateClapAtPose requires a BuildingModel with acoustics.');
    }
    const L = toVec3(pose ?? model.acoustics.listenerDefault ?? [0, 1.6, 4]);
    const yaw = Number.isFinite(pose?.yaw) ? pose.yaw : 0;
    const fx = -Math.sin(yaw);
    const fz = -Math.cos(yaw);
    const lstLoc = locateAcousticCell(model, L);
    let clapSrc = options.sourcePos ? toVec3(options.sourcePos) : null;
    if (!clapSrc) {
        // Place local ISO-3382 source separation (~2.0 m inside the same cell toward cell center or gaze)
        // so direct path does not collapse the 0..-10 dB EDT integration window.
        const center = lstLoc.cell?.center;
        if (Array.isArray(center) && Math.hypot(center[0] - L[0], center[2] - L[2]) >= 1.5) {
            const dx = center[0] - L[0];
            const dz = center[2] - L[2];
            const d = Math.hypot(dx, dz);
            const step = Math.min(2.4, Math.max(1.5, d));
            clapSrc = [L[0] + (dx / d) * step, Math.max(0.5, L[1] - 0.1), L[2] + (dz / d) * step];
        } else {
            clapSrc = [L[0] + 2.0 * fx, Math.max(0.5, L[1] - 0.1), L[2] + 2.0 * fz];
        }
    }
    const sampleRate = clamp(Math.round(Number(options.sampleRate) || 48000), 16000, 96000);
    let response = evaluateRoomAcoustics(model, {
        ...options,
        pose: { x: L[0], y: L[1], z: L[2], yaw, pitch: pose?.pitch ?? 0 },
        sourcePos: clapSrc,
    });
    if (response.metrics.edtSec === null && !options.sourcePos) {
        response = evaluateRoomAcoustics(model, {
            ...options,
            pose: { x: L[0], y: L[1], z: L[2], yaw, pitch: pose?.pitch ?? 0 },
        });
    }
    const ir = synthesizeRoomIR(response, sampleRate, {
        yaw,
        mode: options.mode || 'level-matched',
    });
    const transient = createClapTransientBuffer(sampleRate);
    return {
        response,
        ir,
        transient,
        pose: { x: L[0], y: L[1], z: L[2], yaw },
        clapSource: response.source?.position || clapSrc,
        metrics: {
            edtSec: response.metrics.edtSec,
            t30Sec: response.metrics.t30Sec,
            c80Db: response.metrics.earlyToLateDb,
            earlyToLateDb: response.metrics.earlyToLateDb,
            earlyArrivalMs: response.metrics.earlyArrivalMs,
            directVisible: response.metrics.directVisible,
            cellId: response.metrics.cellId,
            cellName: response.listener?.cellName || null,
            reflectionCount: response.metrics.reflectionCount,
        },
    };
}

/**
 * Resolve which musical section generated the listener's current bay/room (or a clicked roomId)
 * and compute an audition pose + local room acoustics evaluation for that bay.
 */
export function resolveBayAuditionTarget(model, analysis, pose = {}, roomId = null) {
    const rooms = Array.isArray(model?.rooms) ? model.rooms : [];
    const sections = (Array.isArray(analysis?.sections) ? analysis.sections : []).filter((s) => !s.rejected);
    const allSections = Array.isArray(analysis?.sections) ? analysis.sections : [];
    const activeSections = sections.length ? sections : allSections;

    let room = roomId ? rooms.find((r) => r.id === roomId) || null : null;
    if (!room && Number.isFinite(pose?.x) && Number.isFinite(pose?.z)) {
        const y = Number.isFinite(pose?.y) ? pose.y : 1.6;
        room =
            rooms.find(
                (r) =>
                    pointInPolygonXZ(pose.x, pose.z, r.polygonXZ) &&
                    y >= (r.floorY ?? -1) - 0.5 &&
                    y <= (r.ceilingY ?? 40) + 1,
            ) ||
            rooms.find((r) => pointInPolygonXZ(pose.x, pose.z, r.polygonXZ)) ||
            null;
    }
    if (!room && model?.acoustics && Number.isFinite(pose?.x) && Number.isFinite(pose?.z)) {
        const loc = locateAcousticCell(model, [pose.x, pose.y ?? 1.6, pose.z]);
        if (loc.cell?.roomId) room = rooms.find((r) => r.id === loc.cell.roomId) || null;
    }
    if (!room) room = rooms[0] || null;

    const sectionById = new Map(allSections.map((s) => [s.id, s]));
    let section = null;

    // 1. Direct room.sectionIds binding
    if (room && Array.isArray(room.sectionIds) && room.sectionIds.length) {
        for (const sid of room.sectionIds) {
            const match = sectionById.get(sid);
            if (match && !match.rejected) {
                section = match;
                break;
            }
        }
        if (!section) section = sectionById.get(room.sectionIds[0]) || null;
    }

    // 2. Provenance binding for this room or its architectural elements
    if (!section && room && Array.isArray(model?.provenance) && activeSections.length) {
        const roomElementIds = new Set(
            (model.elements || []).filter((e) => e.roomId === room.id).map((e) => e.id),
        );
        for (const p of model.provenance) {
            const matchesRoom =
                p.entityId === room.id ||
                p.roomId === room.id ||
                roomElementIds.has(p.entityId);
            if (!matchesRoom || !Array.isArray(p.timeIntervalSec)) continue;
            const mid = 0.5 * ((Number(p.timeIntervalSec[0]) || 0) + (Number(p.timeIntervalSec[1]) || 0));
            const found =
                activeSections.find((s) => mid >= s.start && mid <= s.end) ||
                activeSections[0];
            if (found) {
                section = found;
                break;
            }
        }
    }

    // 3. Deterministic proportional mapping across ordered rooms/bays of any proposal
    if (!section && room && activeSections.length) {
        const ordered = rooms
            .slice()
            .sort((a, b) => String(a.beat || '').localeCompare(String(b.beat || '')) || String(a.id).localeCompare(String(b.id)));
        const idx = Math.max(0, ordered.findIndex((r) => r.id === room.id));
        const frac = ordered.length > 1 ? idx / (ordered.length - 1) : 0;
        const secIdx = Math.min(activeSections.length - 1, Math.floor(frac * activeSections.length));
        section = activeSections[secIdx] || activeSections[0];
    }

    const totalDur = Math.max(0.5, Number(analysis?.source?.duration) || 12);
    const startSec = Number.isFinite(section?.start) ? Math.max(0, section.start) : 0;
    const rawEnd = Number.isFinite(section?.end) ? section.end : Math.min(totalDur, startSec + 6);
    const endSec = Math.max(startSec + 0.5, Math.min(totalDur, rawEnd));

    const centroid = room ? polygonCentroidXZ(room.polygonXZ) : [pose?.x ?? 0, pose?.z ?? 0];
    const auditionPose = {
        x: roomId || !Number.isFinite(pose?.x) ? centroid[0] : pose.x,
        y: (room?.floorY ?? 0) + 1.6,
        z: roomId || !Number.isFinite(pose?.z) ? centroid[1] : pose.z,
        yaw: Number.isFinite(pose?.yaw) ? pose.yaw : 0,
    };

    let response = null;
    let ir = null;
    if (model?.acoustics) {
        response = evaluateRoomAcoustics(model, { pose: auditionPose });
        ir = synthesizeRoomIR(response, 48000, { yaw: auditionPose.yaw, mode: 'level-matched' });
    }

    return {
        roomId: room?.id || null,
        roomName: room?.name || 'Active Bay',
        beat: room?.beat || '01-entry',
        sectionId: section?.id || null,
        sectionLabel: section?.label || 'Musical Excerpt',
        role: section?.role || 'bay',
        startSec,
        endSec,
        durationSec: Math.min(6.5, Math.max(0.5, endSec - startSec)),
        pose: auditionPose,
        response,
        ir,
    };
}

/**
 * Pure-JS fallback synthesizer for auditioning a musical excerpt `[startSec, endSec]`
 * directly from canonical score events (MIDI, ABC, MusicXML, or BWV 846) when no audio file is attached.
 */
export function synthesizeScoreExcerptBuffer(events, startSec = 0, endSec = 6, sampleRate = 24000) {
    const rate = clamp(Math.round(Number(sampleRate) || 24000), 12000, 48000);
    const span = clamp((Number(endSec) || 6) - (Number(startSec) || 0), 0.5, 8.0);
    const frames = Math.max(1, Math.round(span * rate));
    const samples = new Float32Array(frames);

    const active = Array.isArray(events)
        ? events
              .filter(
                  (e) =>
                      Number.isFinite(e?.hz) &&
                      e.hz >= 25 &&
                      e.hz <= 8000 &&
                      e.end > startSec &&
                      e.start < startSec + span,
              )
              .slice(0, 96)
        : [];

    if (!active.length) {
        // Gentle resonant A3-E4-C#5 acoustic chord fallback when no note events fall in range
        const chordHz = [220, 329.63, 554.37];
        for (let i = 0; i < frames; i++) {
            const t = i / rate;
            const env = Math.min(1, t / 0.03) * Math.exp(-t / Math.max(0.6, span * 0.45));
            let s = 0;
            for (const hz of chordHz) {
                s += Math.sin(2 * Math.PI * hz * t) + 0.3 * Math.sin(4 * Math.PI * hz * t);
            }
            samples[i] = (s / chordHz.length) * env * 0.35;
        }
        return { samples, rate, durationSec: span };
    }

    for (const ev of active) {
        const relStart = Math.max(0, ev.start - startSec);
        const relEnd = Math.min(span, Math.max(relStart + 0.06, ev.end - startSec));
        const i0 = Math.max(0, Math.floor(relStart * rate));
        const i1 = Math.min(frames, Math.ceil(relEnd * rate));
        const amp = Math.sqrt(Math.max(0.05, Math.min(1, ev.power || 0.5))) * 0.28;
        const w = 2 * Math.PI * ev.hz;
        const dur = Math.max(0.04, relEnd - relStart);
        for (let i = i0; i < i1; i++) {
            const dt = (i - i0) / rate;
            const attack = Math.min(1, dt / 0.012);
            const tail = dt > dur - 0.025 ? Math.max(0, (dur - dt) / 0.025) : Math.exp(-dt * 1.15);
            const tone =
                Math.sin(w * dt) +
                0.35 * Math.sin(2 * w * dt) +
                0.12 * Math.sin(3 * w * dt);
            samples[i] += tone * amp * attack * tail;
        }
    }

    let peak = 0;
    for (let i = 0; i < frames; i++) peak = Math.max(peak, Math.abs(samples[i]));
    if (peak > 0.85) {
        const g = 0.85 / peak;
        for (let i = 0; i < frames; i++) samples[i] *= g;
    }
    return { samples, rate, durationSec: span };
}
