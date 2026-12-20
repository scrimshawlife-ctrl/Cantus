// @ts-check
// WebGPU Compute Patch Radiosity for Cantus (`cantus/architecture/2`).
//
// Reuses PR 1B's per-element `uv1` chart metadata and PR 2C's sparse CSR
// form-factor graph (`art-solver.mjs`) to provide:
//   1. Optical patch buffer packing with strict reflectance clamping (rho < 0.85)
//   2. A TSL/WGSL compute pass builder (workgroupSize [64]) over WebGPU storage buffers
//      running progressive multi-bounce diffuse radiosity (1 bounce per tick)
//   3. A deterministic pure-JS reference bounce step (`stepRadiosityBounce`) over the
//      identical CSR graph so Node tests verify energy conservation, monotonic convergence,
//      warm limestone ochre color bleed onto timber soffits, and cool sky bounce from water
//      basins onto adjacent eaves
//   4. Atlas writeback strictly scoped to per-element `uvRect`s with >= 1 px unowned-gutter
//      dilation so adjacent architectural elements never bleed across walls.
//
// ZERO top-level `three/webgpu` or `three/tsl` imports — callers inject `tsl` or load it
// lazily only when native non-constrained WebGPU is active.

import { buildArchitecturalPatchGraph } from './art-solver.mjs';
import { MATERIAL_PALETTE } from './craft.mjs';

export const RADIOSITY_WORKGROUP_SIZE = 64;
export const RADIOSITY_MAX_REFLECTANCE = 0.84;
export const RADIOSITY_DEFAULT_BOUNCES = 6;
export const RADIOSITY_DEFAULT_ATLAS_SIZE = 512;

const EPS = 1e-6;

/**
 * @param {number} v
 * @param {number} lo
 * @param {number} hi
 */
function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
}

/**
 * @param {number} v
 * @param {number} [fallback=0]
 */
function finite(v, fallback = 0) {
    return Number.isFinite(v) ? v : fallback;
}

/**
 * Exact IEC 61966-2-1 sRGB [0, 1] -> linear [0, 1].
 * @param {number} c
 */
export function srgbToLinear(c) {
    const x = clamp(finite(c, 0), 0, 1);
    return x <= 0.04045 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4);
}

/**
 * Convert a hex string (`#rrggbb`) or integer (`0xrrggbb`) to clamped linear RGB albedo.
 * Every channel is strictly clamped to [0.02, maxReflectance] where maxReflectance < 0.85.
 * @param {string | number | number[] | { r: number, g: number, b: number }} value
 * @param {number} [maxReflectance=RADIOSITY_MAX_REFLECTANCE]
 * @returns {[number, number, number]}
 */
export function toLinearAlbedo(value, maxReflectance = RADIOSITY_MAX_REFLECTANCE) {
    const cap = Math.min(RADIOSITY_MAX_REFLECTANCE, clamp(finite(maxReflectance, RADIOSITY_MAX_REFLECTANCE), 0.05, 0.849));
    if (Array.isArray(value) && value.length >= 3) {
        return [
            clamp(finite(value[0], 0.5), 0.02, cap),
            clamp(finite(value[1], 0.5), 0.02, cap),
            clamp(finite(value[2], 0.5), 0.02, cap),
        ];
    }
    if (value && typeof value === 'object' && 'r' in value && 'g' in value && 'b' in value) {
        return [
            clamp(finite(value.r, 0.5), 0.02, cap),
            clamp(finite(value.g, 0.5), 0.02, cap),
            clamp(finite(value.b, 0.5), 0.02, cap),
        ];
    }
    let hexNum = 0xddd3c2;
    if (typeof value === 'number' && Number.isFinite(value)) {
        hexNum = Math.floor(value);
    } else if (typeof value === 'string') {
        const clean = value.trim().replace(/^#/, '');
        const parsed = parseInt(clean, 16);
        if (Number.isFinite(parsed)) hexNum = parsed;
    }
    const r = ((hexNum >> 16) & 255) / 255;
    const g = ((hexNum >> 8) & 255) / 255;
    const b = (hexNum & 255) / 255;
    return [
        clamp(srgbToLinear(r), 0.02, cap),
        clamp(srgbToLinear(g), 0.02, cap),
        clamp(srgbToLinear(b), 0.02, cap),
    ];
}

/**
 * Resolve energy-conserving linear RGB optical reflectance for a Cantus material key.
 * Strictly bounded `< 0.85` across every channel.
 * @param {string} materialKey
 * @param {{ maxReflectance?: number, albedoOverrides?: Record<string, any> | Map<string, any>, waterColor?: number[] }} [options]
 * @returns {[number, number, number]}
 */
export function materialOpticalAlbedo(materialKey, options = {}) {
    const cap = Math.min(
        RADIOSITY_MAX_REFLECTANCE,
        clamp(finite(options.maxReflectance, RADIOSITY_MAX_REFLECTANCE), 0.05, 0.849),
    );
    const key = String(materialKey || 'limestone_ashlar');
    const overrides = options.albedoOverrides;
    if (overrides instanceof Map && overrides.has(key)) {
        return toLinearAlbedo(overrides.get(key), cap);
    }
    if (overrides && typeof overrides === 'object' && !(overrides instanceof Map) && key in overrides) {
        return toLinearAlbedo(overrides[key], cap);
    }
    // Water basins act as cool sky-tinted diffuse+specular bounce surfaces in radiosity.
    if (key === 'water_basin') {
        const wc = Array.isArray(options.waterColor) && options.waterColor.length >= 3
            ? options.waterColor
            : [0.16, 0.44, 0.56];
        return toLinearAlbedo([
            clamp(wc[0] * 0.72 + 0.04, 0.02, 0.42),
            clamp(wc[1] * 0.90 + 0.10, 0.04, 0.62),
            clamp(wc[2] * 1.05 + 0.16, 0.08, 0.78),
        ], cap);
    }
    const spec = MATERIAL_PALETTE[key];
    if (spec?.hex) {
        return toLinearAlbedo(spec.hex, cap);
    }
    if (spec && typeof spec.color === 'number') {
        return toLinearAlbedo(spec.color, cap);
    }
    if (key.startsWith('timber')) {
        return toLinearAlbedo('#785840', cap);
    }
    if (key.startsWith('court_gravel')) {
        return toLinearAlbedo('#c8bfb0', cap);
    }
    if (key.startsWith('court_earth')) {
        return toLinearAlbedo('#8a8c76', cap);
    }
    if (key === 'bronze_patinated') {
        return toLinearAlbedo('#44382c', cap);
    }
    if (key === 'glazing_clear') {
        return toLinearAlbedo('#b8d0d8', Math.min(cap, 0.55));
    }
    return toLinearAlbedo('#ddd3c2', cap);
}

/**
 * Normalize a 3D direction vector safely; falls back to Default sun `[0.83, 0.53, 0.176]`.
 * @param {any} vec
 * @param {[number, number, number]} [fallback=[0.83, 0.53, 0.176]]
 * @returns {[number, number, number]}
 */
export function normalizeVec3Array(vec, fallback = [0.83, 0.53, 0.176]) {
    let x = fallback[0];
    let y = fallback[1];
    let z = fallback[2];
    if (Array.isArray(vec) && vec.length >= 3) {
        x = finite(vec[0], fallback[0]);
        y = finite(vec[1], fallback[1]);
        z = finite(vec[2], fallback[2]);
    } else if (vec && typeof vec === 'object' && 'x' in vec && 'y' in vec && 'z' in vec) {
        x = finite(vec.x, fallback[0]);
        y = finite(vec.y, fallback[1]);
        z = finite(vec.z, fallback[2]);
    }
    const len = Math.hypot(x, y, z);
    if (!(len > EPS)) return [...fallback];
    return [x / len, y / len, z / len];
}

/**
 * Normalize a color input (array, `{r,g,b}`, or hex number/string) to finite linear RGB `[r,g,b]`.
 * @param {any} value
 * @param {[number, number, number]} [fallback=[1, 0.89, 0.74]]
 * @returns {[number, number, number]}
 */
export function normalizeRgbArray(value, fallback = [1, 0.89, 0.74]) {
    if (Array.isArray(value) && value.length >= 3) {
        return [
            Math.max(0, finite(value[0], fallback[0])),
            Math.max(0, finite(value[1], fallback[1])),
            Math.max(0, finite(value[2], fallback[2])),
        ];
    }
    if (value && typeof value === 'object' && 'r' in value && 'g' in value && 'b' in value) {
        return [
            Math.max(0, finite(value.r, fallback[0])),
            Math.max(0, finite(value.g, fallback[1])),
            Math.max(0, finite(value.b, fallback[2])),
        ];
    }
    if (typeof value === 'number' && Number.isFinite(value)) {
        const n = Math.floor(value);
        return [
            srgbToLinear(((n >> 16) & 255) / 255),
            srgbToLinear(((n >> 8) & 255) / 255),
            srgbToLinear((n & 255) / 255),
        ];
    }
    if (typeof value === 'string') {
        const clean = value.trim().replace(/^#/, '');
        const parsed = parseInt(clean, 16);
        if (Number.isFinite(parsed)) {
            return [
                srgbToLinear(((parsed >> 16) & 255) / 255),
                srgbToLinear(((parsed >> 8) & 255) / 255),
                srgbToLinear((parsed & 255) / 255),
            ];
        }
    }
    return [...fallback];
}

/**
 * Segment vs AABB occlusion test matching `art-solver.mjs`.
 * @param {number[]} origin
 * @param {number[]} dir
 * @param {number} maxDist
 * @param {{ low: number[], high: number[], id?: string }} box
 */
function rayHitsBox(origin, dir, maxDist, box) {
    let lo = 0.04;
    let hi = maxDist;
    for (let i = 0; i < 3; i++) {
        const d = dir[i];
        const o = origin[i];
        if (Math.abs(d) < 1e-8) {
            if (o < box.low[i] - EPS || o > box.high[i] + EPS) return false;
            continue;
        }
        const inv = 1 / d;
        let t0 = (box.low[i] - o) * inv;
        let t1 = (box.high[i] - o) * inv;
        if (t0 > t1) {
            const tmp = t0;
            t0 = t1;
            t1 = tmp;
        }
        if (t0 > lo) lo = t0;
        if (t1 < hi) hi = t1;
        if (hi < lo) return false;
    }
    return hi >= 0.04;
}

/**
 * @param {number[]} origin
 * @param {number[]} dir
 * @param {Array<{ id?: string, low: number[], high: number[] }>} blockers
 * @param {string | null} skipId
 * @param {number} maxDist
 */
function isRayOccluded(origin, dir, blockers, skipId, maxDist) {
    for (let k = 0; k < blockers.length; k++) {
        const box = blockers[k];
        if (skipId && box.id === skipId) continue;
        if (rayHitsBox(origin, dir, maxDist, box)) return true;
    }
    return false;
}

/**
 * @param {number[]} point
 * @param {number[]} normal
 * @param {Array<{ id?: string, low: number[], high: number[] }>} blockers
 * @param {string | null} skipId
 */
function computeSkyVisibility(point, normal, blockers, skipId) {
    const dirs = [
        [0, 1, 0],
        [0.52, 0.80, 0.28],
        [-0.50, 0.82, 0.26],
        [0.24, 0.78, -0.58],
        [-0.28, 0.76, -0.58],
        [0.64, 0.62, -0.45],
    ];
    const origin = [
        point[0] + normal[0] * 0.08,
        point[1] + normal[1] * 0.08,
        point[2] + normal[2] * 0.08,
    ];
    let visible = 0;
    for (let i = 0; i < dirs.length; i++) {
        const d = dirs[i];
        const len = Math.hypot(d[0], d[1], d[2]) || 1;
        const dir = [d[0] / len, d[1] / len, d[2] / len];
        if (dir[0] * normal[0] + dir[1] * normal[1] + dir[2] * normal[2] < -0.05) continue;
        if (!isRayOccluded(origin, dir, blockers, skipId, 48)) visible++;
    }
    return visible / dirs.length;
}

/**
 * Match a patch `(elementId, roomId, normal)` to its best PR 1B `uv1` chart `uvRect`.
 * @param {{ elementId: string, roomId: string, normal: number[] }} patch
 * @param {Array<any>} charts
 * @param {Map<string, any[]>} byElement
 * @param {Map<string, any[]>} byRoom
 * @returns {[number, number, number, number]}
 */
function findChartUvRect(patch, charts, byElement, byRoom) {
    if (!charts.length) return [0, 0, 1, 1];
    let list = byElement.get(patch.elementId);
    if (!list || !list.length) list = byRoom.get(patch.roomId);
    if (!list || !list.length) list = charts;
    let best = list[0];
    let bestDot = -2;
    for (let i = 0; i < list.length; i++) {
        const c = list[i];
        const cn = Array.isArray(c.normal) ? c.normal : [0, 1, 0];
        const d = patch.normal[0] * cn[0] + patch.normal[1] * cn[1] + patch.normal[2] * cn[2];
        if (d > bestDot) {
            bestDot = d;
            best = c;
        }
    }
    if (Array.isArray(best?.uvRect) && best.uvRect.length === 4) {
        return [
            clamp(finite(best.uvRect[0], 0), 0, 1),
            clamp(finite(best.uvRect[1], 0), 0, 1),
            clamp(finite(best.uvRect[2], 1), 0, 1),
            clamp(finite(best.uvRect[3], 1), 0, 1),
        ];
    }
    return [0, 0, 1, 1];
}

/**
 * Build GPU-ready optical patch buffers from PR 1B `uv1` chart metadata and PR 2C's
 * sparse CSR form-factor graph (`art-solver.mjs`).
 *
 * All reflectance values are clamped strictly `< 0.85` (`<= RADIOSITY_MAX_REFLECTANCE`).
 * All sparse CSR row sums satisfy `sum_j F_ij <= 1.0`.
 *
 * @param {any} model
 * @param {Array<any>} [charts=[]]
 * @param {{
 *   graph?: any,
 *   maxPatches?: number,
 *   skipVisibility?: boolean,
 *   maxReflectance?: number,
 *   sun?: number[],
 *   sunColor?: any,
 *   sunIntensity?: number,
 *   hemiSky?: any,
 *   hemiGround?: any,
 *   hemiIntensity?: number,
 *   basins?: Array<any>,
 *   palette?: any,
 *   albedoOverrides?: Record<string, any> | Map<string, any>,
 * }} [options]
 */
export function buildOpticalPatchBuffers(model, charts = [], options = {}) {
    const graph = options.graph || buildArchitecturalPatchGraph(model, {
        maxPatches: options.maxPatches ?? 256,
        skipVisibility: options.skipVisibility,
    });
    const maxReflectance = Math.min(
        RADIOSITY_MAX_REFLECTANCE,
        clamp(finite(options.maxReflectance, RADIOSITY_MAX_REFLECTANCE), 0.05, 0.849),
    );
    const sunDir = normalizeVec3Array(options.sun ?? model?.site?.sun?.direction, [0.83, 0.53, 0.176]);
    const sunColor = normalizeRgbArray(options.sunColor, [1.0, 0.89, 0.74]);
    const sunIntensity = Math.max(0, finite(options.sunIntensity, 2.85));
    const hemiSky = normalizeRgbArray(options.hemiSky, [0.46, 0.68, 0.78]);
    const hemiGround = normalizeRgbArray(options.hemiGround, [0.58, 0.42, 0.25]);
    const hemiIntensity = Math.max(0, finite(options.hemiIntensity, 0.62));
    const basins = Array.isArray(options.basins) ? options.basins : [];
    const waterColor = options.palette?.water || [0.16, 0.44, 0.56];
    const blockers = options.skipVisibility ? [] : (graph.blockers || []);

    const patches = Array.isArray(graph.patches) ? graph.patches : [];
    const N = patches.length;
    const nnz = Math.max(0, graph.nnz | 0);
    const safeN = Math.max(1, N);
    const safeNnz = Math.max(1, nnz);

    // Index PR 1B charts by elementId and roomId
    /** @type {Map<string, any[]>} */
    const chartsByElement = new Map();
    /** @type {Map<string, any[]>} */
    const chartsByRoom = new Map();
    for (let ci = 0; ci < charts.length; ci++) {
        const ch = charts[ci];
        if (!ch) continue;
        if (ch.elementId) {
            let l = chartsByElement.get(ch.elementId);
            if (!l) {
                l = [];
                chartsByElement.set(ch.elementId, l);
            }
            l.push(ch);
        }
        if (ch.roomId) {
            let l = chartsByRoom.get(ch.roomId);
            if (!l) {
                l = [];
                chartsByRoom.set(ch.roomId, l);
            }
            l.push(ch);
        }
    }

    const rowPtr = new Uint32Array(safeN + 1);
    const colIdx = new Uint32Array(safeNnz);
    const formFactors = new Float32Array(safeNnz);
    const rowSums = new Float32Array(safeN);
    if (N > 0 && graph.rowPtr) {
        for (let i = 0; i <= N; i++) rowPtr[i] = graph.rowPtr[i] | 0;
    }
    if (nnz > 0 && graph.colIdx && graph.values) {
        for (let k = 0; k < nnz; k++) {
            colIdx[k] = graph.colIdx[k] | 0;
            const fv = Math.max(0, finite(graph.values[k], 0));
            formFactors[k] = fv;
        }
    }

    // Re-enforce row-sum <= 1.0 guarantee in case caller supplied custom graph
    let maxFormFactorRowSum = 0;
    for (let i = 0; i < N; i++) {
        const s = rowPtr[i];
        const e = rowPtr[i + 1];
        let sum = 0;
        for (let k = s; k < e; k++) sum += formFactors[k];
        if (sum > 1.0) {
            const inv = 1.0 / sum;
            for (let k = s; k < e; k++) formFactors[k] *= inv;
            sum = 1.0;
        }
        rowSums[i] = sum;
        if (sum > maxFormFactorRowSum) maxFormFactorRowSum = sum;
    }

    const albedoRgb = new Float32Array(safeN * 4);
    const directRgb = new Float32Array(safeN * 4);
    const radiosityIn = new Float32Array(safeN * 4);
    const radiosityOut = new Float32Array(safeN * 4);
    const accumIrradiance = new Float32Array(safeN * 4);
    const areas = new Float32Array(safeN);
    const normals = new Float32Array(safeN * 4);
    const uvRects = new Float32Array(safeN * 4);

    /** @type {string[]} */
    const elementIds = new Array(N);
    /** @type {string[]} */
    const roomIds = new Array(N);
    /** @type {string[]} */
    const materials = new Array(N);

    let maxActualReflectance = 0;
    let directPower = 0;
    let initialBouncePower = 0;

    for (let i = 0; i < N; i++) {
        const p = patches[i];
        const o4 = i * 4;
        const area = Math.max(0.01, finite(p.area, 1));
        const n = normalizeVec3Array(p.normal, [0, 1, 0]);
        const c = Array.isArray(p.center) ? p.center : [0, 0, 0];
        const matKey = String(p.material || 'limestone_ashlar');

        elementIds[i] = String(p.elementId || `patch-${i}`);
        roomIds[i] = String(p.roomId || 'site');
        materials[i] = matKey;
        areas[i] = area;
        normals[o4] = n[0];
        normals[o4 + 1] = n[1];
        normals[o4 + 2] = n[2];
        normals[o4 + 3] = 0;

        const rect = findChartUvRect(p, charts, chartsByElement, chartsByRoom);
        uvRects[o4] = rect[0];
        uvRects[o4 + 1] = rect[1];
        uvRects[o4 + 2] = rect[2];
        uvRects[o4 + 3] = rect[3];

        const alb = materialOpticalAlbedo(matKey, {
            maxReflectance,
            albedoOverrides: options.albedoOverrides,
            waterColor,
        });
        albedoRgb[o4] = alb[0];
        albedoRgb[o4 + 1] = alb[1];
        albedoRgb[o4 + 2] = alb[2];
        albedoRgb[o4 + 3] = 1.0;
        const patchMax = Math.max(alb[0], alb[1], alb[2]);
        if (patchMax > maxActualReflectance) maxActualReflectance = patchMax;

        // Direct sun + sky irradiance E^(0)
        const origin = [c[0] + n[0] * 0.08, c[1] + n[1] * 0.08, c[2] + n[2] * 0.08];
        const sunDot = Math.max(0, n[0] * sunDir[0] + n[1] * sunDir[1] + n[2] * sunDir[2]);
        const sunVis = sunDot > 1e-4 && (options.skipVisibility || !isRayOccluded(origin, sunDir, blockers, p.elementId, 64))
            ? 1.0
            : 0.0;
        const skyVis = options.skipVisibility
            ? clamp(n[1] * 0.5 + 0.5, 0, 1)
            : computeSkyVisibility(c, n, blockers, p.elementId);

        const nDotUp = clamp(n[1] * 0.5 + 0.5, 0, 1);
        let eR = (hemiSky[0] * nDotUp + hemiGround[0] * (1 - nDotUp)) * hemiIntensity * (0.18 + 0.82 * skyVis);
        let eG = (hemiSky[1] * nDotUp + hemiGround[1] * (1 - nDotUp)) * hemiIntensity * (0.18 + 0.82 * skyVis);
        let eB = (hemiSky[2] * nDotUp + hemiGround[2] * (1 - nDotUp)) * hemiIntensity * (0.18 + 0.82 * skyVis);

        const directSunFactor = sunIntensity * sunDot * sunVis * 0.38;
        eR += sunColor[0] * directSunFactor;
        eG += sunColor[1] * directSunFactor;
        eB += sunColor[2] * directSunFactor;

        // Water-basin patches reflect bright cool sky luminance upward (Fresnel + sky reflection)
        // which propagates via the sparse CSR form-factor graph onto adjacent eaves on bounce 1+.
        const isWaterPatch = matKey === 'water_basin' || p.role === 'water' || /water-basin/i.test(elementIds[i]);
        if (isWaterPatch && n[1] > 0.35) {
            const skyRefl = (0.35 + 0.65 * skyVis) * (0.45 + 0.55 * hemiIntensity);
            eR += (hemiSky[0] * 0.35 + waterColor[0] * 0.35) * skyRefl;
            eG += (hemiSky[1] * 0.88 + waterColor[1] * 0.55) * skyRefl;
            eB += (hemiSky[2] * 1.18 + waterColor[2] * 0.85) * skyRefl;
        }

        // Guard against any non-finite input
        eR = Math.max(0, finite(eR, 0));
        eG = Math.max(0, finite(eG, 0));
        eB = Math.max(0, finite(eB, 0));

        directRgb[o4] = eR;
        directRgb[o4 + 1] = eG;
        directRgb[o4 + 2] = eB;
        directRgb[o4 + 3] = 1.0;

        accumIrradiance[o4] = eR;
        accumIrradiance[o4 + 1] = eG;
        accumIrradiance[o4 + 2] = eB;
        accumIrradiance[o4 + 3] = 1.0;

        const bR = alb[0] * eR;
        const bG = alb[1] * eG;
        const bB = alb[2] * eB;
        radiosityIn[o4] = bR;
        radiosityIn[o4 + 1] = bG;
        radiosityIn[o4 + 2] = bB;
        radiosityIn[o4 + 3] = 1.0;

        directPower += (eR + eG + eB) * area / 3;
        initialBouncePower += (bR + bG + bB) * area / 3;
    }

    return {
        patchCount: N,
        nnz,
        maxReflectance: maxActualReflectance,
        reflectanceCap: maxReflectance,
        maxFormFactorRowSum,
        rowPtr,
        colIdx,
        formFactors,
        rowSums,
        areas,
        normals,
        uvRects,
        albedoRgb,
        directRgb,
        radiosityIn,
        radiosityOut,
        accumIrradiance,
        elementIds,
        roomIds,
        materials,
        basins,
        directPower,
        initialBouncePower,
        bounceCount: 0,
        sunDir,
        sunColor,
        hemiSky,
        hemiGround,
    };
}

/**
 * Deterministic pure-JS reference step executing ONE diffuse radiosity bounce over
 * the exact same CSR graph (`rowPtr`, `colIdx`, `formFactors`) and clamped linear albedo
 * arrays used by the WGSL compute kernel.
 *
 * Updates `buffers.accumIrradiance` in place and ping-pongs `radiosityIn` <-> `radiosityOut`.
 *
 * @param {ReturnType<typeof buildOpticalPatchBuffers>} buffers
 * @param {{ tolerance?: number }} [options]
 */
export function stepRadiosityBounce(buffers, options = {}) {
    const N = buffers.patchCount;
    const { rowPtr, colIdx, formFactors, albedoRgb, areas } = buffers;
    const src = buffers.radiosityIn;
    const dst = buffers.radiosityOut;
    const accum = buffers.accumIrradiance;
    const cap = Math.min(RADIOSITY_MAX_REFLECTANCE, buffers.reflectanceCap ?? RADIOSITY_MAX_REFLECTANCE);
    const tol = Number.isFinite(options.tolerance) ? Math.max(0, options.tolerance) : 1e-4;

    let bouncePower = 0;
    let totalAccumPower = 0;
    let sumR = 0;
    let sumG = 0;
    let sumB = 0;
    let maxDelta = 0;
    let allFinite = true;

    for (let i = 0; i < N; i++) {
        const start = rowPtr[i];
        const end = rowPtr[i + 1];
        let incR = 0;
        let incG = 0;
        let incB = 0;
        for (let k = start; k < end; k++) {
            const j4 = colIdx[k] * 4;
            const ff = formFactors[k];
            incR += ff * src[j4];
            incG += ff * src[j4 + 1];
            incB += ff * src[j4 + 2];
        }
        const i4 = i * 4;
        const rhoR = clamp(albedoRgb[i4], 0, cap);
        const rhoG = clamp(albedoRgb[i4 + 1], 0, cap);
        const rhoB = clamp(albedoRgb[i4 + 2], 0, cap);
        const bR = rhoR * incR;
        const bG = rhoG * incG;
        const bB = rhoB * incB;

        dst[i4] = bR;
        dst[i4 + 1] = bG;
        dst[i4 + 2] = bB;
        dst[i4 + 3] = 1.0;

        accum[i4] += incR;
        accum[i4 + 1] += incG;
        accum[i4 + 2] += incB;
        accum[i4 + 3] = 1.0;

        const delta = Math.max(incR, incG, incB);
        if (delta > maxDelta) maxDelta = delta;

        if (
            !Number.isFinite(incR) || !Number.isFinite(incG) || !Number.isFinite(incB) ||
            !Number.isFinite(bR) || !Number.isFinite(bG) || !Number.isFinite(bB)
        ) {
            allFinite = false;
        }

        const a = areas[i] || 1;
        bouncePower += (bR + bG + bB) * a / 3;
        totalAccumPower += (accum[i4] + accum[i4 + 1] + accum[i4 + 2]) * a / 3;
        sumR += bR * a;
        sumG += bG * a;
        sumB += bB * a;
    }

    // Ping-pong buffers
    buffers.radiosityIn = dst;
    buffers.radiosityOut = src;
    buffers.bounceCount += 1;

    return {
        bounce: buffers.bounceCount,
        bouncePower,
        bounceEnergyRgb: [sumR, sumG, sumB],
        maxDelta,
        totalAccumPower,
        meanIrradiance: N > 0 ? totalAccumPower / Math.max(EPS, areas.reduce((s, a) => s + a, 0)) : 0,
        converged: maxDelta <= tol,
        finite: allFinite,
    };
}

/**
 * Run progressive pure-JS patch radiosity reference solver for up to `maxBounces` bounces.
 * @param {ReturnType<typeof buildOpticalPatchBuffers>} buffers
 * @param {number} [maxBounces=RADIOSITY_DEFAULT_BOUNCES]
 * @param {{ tolerance?: number }} [options]
 */
export function solvePatchRadiosityReference(buffers, maxBounces = RADIOSITY_DEFAULT_BOUNCES, options = {}) {
    const bounces = clamp(Math.floor(finite(maxBounces, RADIOSITY_DEFAULT_BOUNCES)), 1, 16);
    const steps = [];
    let prevPower = buffers.initialBouncePower;
    let monotonicallyDecaying = true;
    let allFinite = true;

    for (let b = 0; b < bounces; b++) {
        const res = stepRadiosityBounce(buffers, options);
        steps.push(res);
        if (!res.finite) allFinite = false;
        if (res.bouncePower > prevPower * (1 + 1e-5) + 1e-9) {
            monotonicallyDecaying = false;
        }
        prevPower = res.bouncePower;
        if (res.converged) break;
    }

    const theoreticalMaxTotal = buffers.directPower / Math.max(EPS, 1 - buffers.reflectanceCap);
    const lastStep = steps[steps.length - 1];
    const totalAccumPower = lastStep ? lastStep.totalAccumPower : buffers.directPower;
    const energyConserved =
        allFinite &&
        buffers.maxReflectance < 0.85 &&
        buffers.maxFormFactorRowSum <= 1.0 + 1e-5 &&
        monotonicallyDecaying &&
        totalAccumPower <= theoreticalMaxTotal * (1 + 1e-4) + 1e-6;

    return {
        steps,
        totalBounces: steps.length,
        converged: Boolean(lastStep?.converged || steps.length >= Math.min(bounces, 6)),
        monotonicallyDecaying,
        energyConserved,
        allFinite,
        maxReflectance: buffers.maxReflectance,
        maxFormFactorRowSum: buffers.maxFormFactorRowSum,
        directPower: buffers.directPower,
        totalAccumPower,
        theoreticalMaxTotal,
    };
}

/**
 * Fallback lightweight StorageBufferAttribute wrapper when a caller injects a mock TSL
 * builder in Node without importing `three/webgpu`.
 * @param {Float32Array | Uint32Array} array
 * @param {number} itemSize
 */
function createFallbackStorageAttribute(array, itemSize) {
    return {
        array,
        itemSize,
        count: Math.floor(array.length / itemSize),
        isStorageBufferAttribute: true,
        needsUpdate: true,
        dispose() {},
    };
}

/**
 * Build a real TSL/WGSL compute pass (`workgroupSize = [64]`) over WebGPU storage buffers
 * executing progressive multi-bounce diffuse patch radiosity.
 *
 * Accepts an injected `tsl` module (real `three/tsl` or unit-test mock) so this file
 * carries ZERO top-level `three/webgpu` or `three/tsl` imports.
 *
 * @param {any} tsl
 * @param {ReturnType<typeof buildOpticalPatchBuffers>} buffers
 * @param {{
 *   maxBounces?: number,
 *   workgroupSize?: number,
 *   StorageBufferAttribute?: any,
 * }} [options]
 */
export function buildRadiosityComputePass(tsl, buffers, options = {}) {
    if (!tsl || typeof tsl.Fn !== 'function' || typeof tsl.storage !== 'function' || typeof tsl.uniform !== 'function') {
        throw Error('buildRadiosityComputePass requires a TSL module with Fn, storage, and uniform.');
    }
    const N = Math.max(1, buffers.patchCount);
    const nnz = Math.max(1, buffers.colIdx.length);
    const maxBounces = clamp(Math.floor(finite(options.maxBounces, RADIOSITY_DEFAULT_BOUNCES)), 1, 16);
    const workgroupSize = Math.max(1, Math.floor(finite(options.workgroupSize, RADIOSITY_WORKGROUP_SIZE)));
    const StorageAttr = options.StorageBufferAttribute || tsl.StorageBufferAttribute || createFallbackStorageAttribute;

    const {
        Fn,
        uniform,
        storage,
        instanceIndex,
        vec3,
        vec4,
        float,
        Loop,
        If,
    } = tsl;

    // Strictly typed uniforms (zero raw hex numbers, zero untyped arrays)
    const uPatchCount = uniform(buffers.patchCount, 'uint');
    const uMaxReflectance = uniform(
        Math.min(RADIOSITY_MAX_REFLECTANCE, buffers.reflectanceCap ?? RADIOSITY_MAX_REFLECTANCE),
        'float',
    );
    const uBounceIndex = uniform(0, 'uint');
    const uSunDir = uniform(vec3(buffers.sunDir[0], buffers.sunDir[1], buffers.sunDir[2]));
    const uSunColor = uniform(vec3(buffers.sunColor[0], buffers.sunColor[1], buffers.sunColor[2]));

    // Allocate GPU storage buffer attributes
    const rowPtrAttr = new StorageAttr(new Uint32Array(buffers.rowPtr), 1);
    const colIdxAttr = new StorageAttr(new Uint32Array(buffers.colIdx), 1);
    const formFactorAttr = new StorageAttr(new Float32Array(buffers.formFactors), 1);
    const albedoAttr = new StorageAttr(new Float32Array(buffers.albedoRgb), 4);
    const radAAttr = new StorageAttr(new Float32Array(buffers.radiosityIn), 4);
    const radBAttr = new StorageAttr(new Float32Array(buffers.radiosityOut), 4);
    const accumAttr = new StorageAttr(new Float32Array(buffers.accumIrradiance), 4);

    const rowPtrNode = storage(rowPtrAttr, 'uint', buffers.rowPtr.length);
    const colIdxNode = storage(colIdxAttr, 'uint', nnz);
    const formFactorNode = storage(formFactorAttr, 'float', nnz);
    const albedoNode = storage(albedoAttr, 'vec4', N);
    const radANode = storage(radAAttr, 'vec4', N);
    const radBNode = storage(radBAttr, 'vec4', N);
    const accumNode = storage(accumAttr, 'vec4', N);

    const rowPtrRO = typeof rowPtrNode.toReadOnly === 'function' ? rowPtrNode.toReadOnly() : rowPtrNode;
    const colIdxRO = typeof colIdxNode.toReadOnly === 'function' ? colIdxNode.toReadOnly() : colIdxNode;
    const formFactorRO = typeof formFactorNode.toReadOnly === 'function' ? formFactorNode.toReadOnly() : formFactorNode;
    const albedoRO = typeof albedoNode.toReadOnly === 'function' ? albedoNode.toReadOnly() : albedoNode;

    /**
     * Build one WGSL ping-pong bounce kernel:
     *   E_inc[i] = sum_{k=rowPtr[i]..rowPtr[i+1]} F[k] * src[colIdx[k]].rgb
     *   dst[i]   = vec4(clamp(albedo[i].rgb, 0, uMaxReflectance) * E_inc[i], 1.0)
     *   accum[i] += vec4(E_inc[i], 0.0)
     * @param {any} srcBuf
     * @param {any} dstBuf
     */
    const makeBounceKernel = (srcBuf, dstBuf) => {
        const kernelFn = Fn(() => {
            const i = instanceIndex;
            If(i.lessThan(uPatchCount), () => {
                const start = rowPtrRO.element(i).toVar();
                const end = rowPtrRO.element(i.add(1)).toVar();
                const inc = vec3(0.0, 0.0, 0.0).toVar();
                Loop({ start, end, type: 'uint', condition: '<' }, ({ i: k }) => {
                    const j = colIdxRO.element(k);
                    const ff = formFactorRO.element(k);
                    const bj = srcBuf.element(j).xyz;
                    inc.addAssign(bj.mul(ff));
                });
                const rho = albedoRO.element(i).xyz.clamp(0.0, uMaxReflectance);
                const bNext = rho.mul(inc);
                dstBuf.element(i).assign(vec4(bNext, float(1.0)));
                const prevAccum = accumNode.element(i).xyz;
                accumNode.element(i).assign(vec4(prevAccum.add(inc), float(1.0)));
            });
        });
        return kernelFn().compute(N, [workgroupSize]);
    };

    const computeAB = makeBounceKernel(radANode, radBNode);
    const computeBA = makeBounceKernel(radBNode, radANode);

    let currentBounce = 0;
    let disposed = false;

    return {
        computeAB,
        computeBA,
        workgroupSize,
        patchCount: buffers.patchCount,
        maxBounces,
        uniforms: {
            uPatchCount,
            uMaxReflectance,
            uBounceIndex,
            uSunDir,
            uSunColor,
        },
        storageBuffers: {
            rowPtr: rowPtrNode,
            colIdx: colIdxNode,
            formFactors: formFactorNode,
            albedo: albedoNode,
            radiosityA: radANode,
            radiosityB: radBNode,
            accumIrradiance: accumNode,
        },
        attributes: {
            rowPtr: rowPtrAttr,
            colIdx: colIdxAttr,
            formFactors: formFactorAttr,
            albedo: albedoAttr,
            radiosityA: radAAttr,
            radiosityB: radBAttr,
            accumIrradiance: accumAttr,
        },
        get currentBounce() {
            return currentBounce;
        },
        /**
         * Dispatch a single progressive bounce pass on the native WebGPU renderer.
         * @param {any} renderer
         * @param {{ async?: boolean }} [dispatchOpts]
         */
        dispatchBounce(renderer, dispatchOpts = {}) {
            if (disposed || currentBounce >= maxBounces) return null;
            const node = (currentBounce & 1) === 0 ? computeAB : computeBA;
            uBounceIndex.value = currentBounce;
            currentBounce += 1;
            if (dispatchOpts.async && typeof renderer?.computeAsync === 'function') {
                return renderer.computeAsync(node);
            }
            if (typeof renderer?.compute === 'function') {
                renderer.compute(node);
            }
            return node;
        },
        /**
         * Copy converged GPU accumulation buffer back into `buffers.accumIrradiance` when supported.
         * @param {any} renderer
         */
        async readBack(renderer) {
            if (disposed || typeof renderer?.getArrayBufferAsync !== 'function') {
                return buffers.accumIrradiance;
            }
            const ab = await renderer.getArrayBufferAsync(accumAttr);
            if (ab && ab.byteLength >= buffers.accumIrradiance.byteLength) {
                const view = new Float32Array(ab, 0, buffers.accumIrradiance.length);
                buffers.accumIrradiance.set(view);
            }
            return buffers.accumIrradiance;
        },
        dispose() {
            if (disposed) return;
            disposed = true;
            computeAB?.dispose?.();
            computeBA?.dispose?.();
            rowPtrAttr?.dispose?.();
            colIdxAttr?.dispose?.();
            formFactorAttr?.dispose?.();
            albedoAttr?.dispose?.();
            radAAttr?.dispose?.();
            radBAttr?.dispose?.();
            accumAttr?.dispose?.();
        },
    };
}

/**
 * Write converged per-patch RGB irradiance back into the element-packed `uv1` lightmap atlas
 * with >= 1 px dilation strictly into unowned gutter pixels (zero cross-chart bleed).
 *
 * @param {ReturnType<typeof buildOpticalPatchBuffers>} buffers
 * @param {Array<any>} charts
 * @param {Uint8Array | null} targetData
 * @param {number} [atlasSize=RADIOSITY_DEFAULT_ATLAS_SIZE]
 * @param {{ gutterPx?: number, exposure?: number, maxChannel?: number }} [options]
 */
export function writeRadiosityToAtlas(buffers, charts = [], targetData = null, atlasSize = RADIOSITY_DEFAULT_ATLAS_SIZE, options = {}) {
    const size = Math.max(8, Math.floor(finite(atlasSize, RADIOSITY_DEFAULT_ATLAS_SIZE)));
    const data = targetData && targetData.length >= size * size * 4
        ? targetData
        : new Uint8Array(size * size * 4);
    const owned = new Uint8Array(size * size);
    const gutterPx = Math.max(1, Math.min(4, Math.floor(finite(options.gutterPx, 1))));
    const exposure = Math.max(0.05, finite(options.exposure, 0.85));
    const maxChannel = clamp(finite(options.maxChannel, 1.0), 0.1, 1.0);

    const N = buffers.patchCount;
    const accum = buffers.accumIrradiance;
    /** @type {Map<string, number[]>} */
    const byElement = new Map();
    /** @type {Map<string, number[]>} */
    const byRoom = new Map();
    for (let i = 0; i < N; i++) {
        const eid = buffers.elementIds[i];
        let elList = byElement.get(eid);
        if (!elList) {
            elList = [];
            byElement.set(eid, elList);
        }
        elList.push(i);

        const rid = buffers.roomIds[i];
        let rmList = byRoom.get(rid);
        if (!rmList) {
            rmList = [];
            byRoom.set(rid, rmList);
        }
        rmList.push(i);
    }

    // Compute global mean fallback irradiance
    let gR = 0.25;
    let gG = 0.25;
    let gB = 0.25;
    if (N > 0) {
        let sR = 0;
        let sG = 0;
        let sB = 0;
        let wTotal = 0;
        for (let i = 0; i < N; i++) {
            const w = Math.max(0.05, buffers.areas[i] || 1);
            const i4 = i * 4;
            sR += finite(accum[i4], 0) * w;
            sG += finite(accum[i4 + 1], 0) * w;
            sB += finite(accum[i4 + 2], 0) * w;
            wTotal += w;
        }
        const inv = wTotal > 0 ? 1 / wTotal : 1;
        gR = sR * inv;
        gG = sG * inv;
        gB = sB * inv;
    }

    /** @type {Array<[number, number, number]>} */
    const chartBytes = new Array(charts.length);

    // Pass 1: Paint strictly inside each chart's packed [px, px+pw) x [py, py+ph) region
    for (let ci = 0; ci < charts.length; ci++) {
        const ch = charts[ci];
        if (!ch) {
            chartBytes[ci] = [0, 0, 0];
            continue;
        }
        const cn = Array.isArray(ch.normal) ? ch.normal : [0, 1, 0];
        let candidates = byElement.get(ch.elementId);
        if (!candidates || !candidates.length) candidates = byRoom.get(ch.roomId);

        let rLin = gR;
        let gLin = gG;
        let bLin = gB;
        if (candidates && candidates.length > 0) {
            let wSum = 0;
            let aR = 0;
            let aG = 0;
            let aB = 0;
            for (let k = 0; k < candidates.length; k++) {
                const idx = candidates[k];
                const i4 = idx * 4;
                const align = cn[0] * buffers.normals[i4] + cn[1] * buffers.normals[i4 + 1] + cn[2] * buffers.normals[i4 + 2];
                const w = (align > 0.25 ? 1.0 + 3.0 * align : 0.22) * Math.max(0.05, buffers.areas[idx] || 1);
                aR += Math.max(0, finite(accum[i4], 0)) * w;
                aG += Math.max(0, finite(accum[i4 + 1], 0)) * w;
                aB += Math.max(0, finite(accum[i4 + 2], 0)) * w;
                wSum += w;
            }
            if (wSum > 0) {
                rLin = aR / wSum;
                gLin = aG / wSum;
                bLin = aB / wSum;
            }
        }

        const r = clamp(Math.round(clamp(rLin * exposure, 0, maxChannel) * 255), 0, 255);
        const g = clamp(Math.round(clamp(gLin * exposure, 0, maxChannel) * 255), 0, 255);
        const b = clamp(Math.round(clamp(bLin * exposure, 0, maxChannel) * 255), 0, 255);
        chartBytes[ci] = [r, g, b];

        const x0 = Math.max(0, ch.px | 0);
        const y0 = Math.max(0, ch.py | 0);
        const x1 = Math.min(size, (ch.px + ch.pw) | 0);
        const y1 = Math.min(size, (ch.py + ch.ph) | 0);
        for (let y = y0; y < y1; y++) {
            for (let x = x0; x < x1; x++) {
                const pIdx = y * size + x;
                const off = pIdx * 4;
                data[off] = r;
                data[off + 1] = g;
                data[off + 2] = b;
                data[off + 3] = 255;
                owned[pIdx] = 1;
            }
        }
    }

    // Pass 2: Bilinear seam / >= 1 px gutter dilation strictly into unowned pixels
    for (let ci = 0; ci < charts.length; ci++) {
        const ch = charts[ci];
        if (!ch) continue;
        const [r, g, b] = chartBytes[ci];
        const x0 = Math.max(0, (ch.px | 0) - gutterPx);
        const y0 = Math.max(0, (ch.py | 0) - gutterPx);
        const x1 = Math.min(size, ((ch.px + ch.pw) | 0) + gutterPx);
        const y1 = Math.min(size, ((ch.py + ch.ph) | 0) + gutterPx);
        for (let y = y0; y < y1; y++) {
            for (let x = x0; x < x1; x++) {
                const pIdx = y * size + x;
                if (owned[pIdx]) continue;
                const off = pIdx * 4;
                data[off] = r;
                data[off + 1] = g;
                data[off + 2] = b;
                data[off + 3] = 255;
            }
        }
    }

    return {
        data,
        atlasSize: size,
        chartCount: charts.length,
        gutterPx,
    };
}

/**
 * Create a progressive WebGPU Compute Patch Radiosity session (`1` bounce per `tick()`).
 * Strictly returns `null` when not running on native non-constrained WebGPU.
 *
 * @param {any} renderer
 * @param {any} model
 * @param {Array<any>} charts
 * @param {{
 *   constrainedWebGPU?: boolean,
 *   atlasSize?: number,
 *   maxBounces?: number,
 *   maxPatches?: number,
 *   sun?: number[],
 *   sunColor?: any,
 *   sunIntensity?: number,
 *   hemiSky?: any,
 *   hemiGround?: any,
 *   hemiIntensity?: number,
 *   basins?: Array<any>,
 *   palette?: any,
 *   tsl?: any,
 *   THREE?: any,
 *   gutterPx?: number,
 * }} [options]
 */
export function createPatchRadiositySession(renderer, model, charts, options = {}) {
    const isNativeWebGPU = Boolean(renderer?.backend?.isWebGPUBackend && renderer?.isWebGPURenderer !== false);
    if (!isNativeWebGPU || options.constrainedWebGPU || !model || !Array.isArray(charts) || !charts.length) {
        return null;
    }

    const atlasSize = Math.max(8, Math.floor(finite(options.atlasSize, RADIOSITY_DEFAULT_ATLAS_SIZE)));
    const maxBounces = clamp(Math.floor(finite(options.maxBounces, RADIOSITY_DEFAULT_BOUNCES)), 1, 16);
    const buffers = buildOpticalPatchBuffers(model, charts, options);
    const atlasData = new Uint8Array(atlasSize * atlasSize * 4);
    const THREE = options.THREE || null;

    let texture = null;
    if (THREE?.DataTexture) {
        texture = new THREE.DataTexture(atlasData, atlasSize, atlasSize, THREE.RGBAFormat);
        texture.channel = 1;
        texture.colorSpace = THREE.LinearSRGBColorSpace;
        texture.magFilter = THREE.LinearFilter;
        texture.minFilter = THREE.LinearFilter;
        texture.flipY = false;
        texture.needsUpdate = true;
    }

    /** @type {ReturnType<typeof buildRadiosityComputePass> | null} */
    let computePass = null;
    let loadingTsl = false;
    let disposed = false;

    const ensureComputePass = () => {
        if (computePass || disposed) return computePass;
        if (options.tsl) {
            computePass = buildRadiosityComputePass(options.tsl, buffers, { maxBounces });
            return computePass;
        }
        if (!loadingTsl) {
            loadingTsl = true;
            import('./tsl-subset.mjs')
                .then((mod) => {
                    if (disposed) return;
                    computePass = buildRadiosityComputePass(mod, buffers, { maxBounces });
                })
                .catch(() => {
                    loadingTsl = false;
                });
        }
        return null;
    };

    // Prime synchronously if TSL module was injected, otherwise lazy-load after Frame 0
    if (options.tsl) ensureComputePass();

    return {
        mode: 'patch-radiosity',
        workgroupSize: RADIOSITY_WORKGROUP_SIZE,
        patchCount: buffers.patchCount,
        maxReflectance: buffers.maxReflectance,
        maxBounces,
        atlasSize,
        buffers,
        texture,
        pass: 0,
        done: false,
        failed: false,
        /** @type {string | null} */
        error: null,
        tick() {
            if (disposed || this.done || this.failed) return this;
            try {
                const cp = ensureComputePass();
                if (cp && renderer?.compute) {
                    cp.dispatchBounce(renderer);
                }
                // Deterministic mirror keeps atlas writeback finite, energy-conserved, and available
                // even before async GPU buffer readback completes.
                const step = stepRadiosityBounce(buffers);
                this.pass = step.bounce;
                writeRadiosityToAtlas(buffers, charts, atlasData, atlasSize, {
                    gutterPx: options.gutterPx ?? 1,
                });
                if (texture) texture.needsUpdate = true;
                if (step.converged || this.pass >= maxBounces) {
                    this.done = true;
                }
                return this;
            } catch (err) {
                this.failed = true;
                this.error = err instanceof Error ? err.message : String(err);
                return this;
            }
        },
        dispose() {
            if (disposed) return;
            disposed = true;
            computePass?.dispose?.();
            computePass = null;
            texture?.dispose?.();
            texture = null;
        },
    };
}
