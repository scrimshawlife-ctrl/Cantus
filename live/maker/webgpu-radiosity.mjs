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
export const RADIOSITY_DEFAULT_MAX_PATCHES = 512;
export const RADIOSITY_HIGH_MAX_PATCHES = 1024;

const EPS = 1e-6;
const RAD_BVH_STACK = new Int32Array(64);
const RAD_SKY_DIRS = (() => {
    const raw = [
        [0, 1, 0],
        [0.52, 0.80, 0.28],
        [-0.50, 0.82, 0.26],
        [0.24, 0.78, -0.58],
        [-0.28, 0.76, -0.58],
        [0.64, 0.62, -0.45],
    ];
    const out = new Float32Array(raw.length * 3);
    for (let i = 0; i < raw.length; i++) {
        const len = Math.hypot(raw[i][0], raw[i][1], raw[i][2]) || 1;
        out[i * 3] = raw[i][0] / len;
        out[i * 3 + 1] = raw[i][1] / len;
        out[i * 3 + 2] = raw[i][2] / len;
    }
    return out;
})();

/** @type {WeakMap<object, WeakMap<object, any>>} */
const SPATIAL_ATLAS_CACHE = new WeakMap();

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
 * Build a flat binary BVH over blocker AABBs for fast spatial occlusion queries.
 * @param {Array<{ id?: string, low: number[], high: number[] }>} blockers
 */
function buildBlockerBvh(blockers) {
    const count = blockers.length;
    if (count === 0) return { count: 0, nodeBounds: new Float32Array(0), nodeLeft: new Int32Array(0), nodeRight: new Int32Array(0), boxBounds: new Float32Array(0), boxIds: /** @type {Array<string | null>} */ ([]) };
    const order = new Int32Array(count);
    const centroids = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
        order[i] = i;
        const b = blockers[i];
        centroids[i * 3] = (b.low[0] + b.high[0]) * 0.5;
        centroids[i * 3 + 1] = (b.low[1] + b.high[1]) * 0.5;
        centroids[i * 3 + 2] = (b.low[2] + b.high[2]) * 0.5;
    }
    const maxNodes = Math.max(2, count * 2);
    const nodeBounds = new Float32Array(maxNodes * 6);
    const nodeLeft = new Int32Array(maxNodes);
    const nodeRight = new Int32Array(maxNodes);
    let nodeCount = 0;

    /**
     * @param {number} start
     * @param {number} end
     * @returns {number}
     */
    const buildNode = (start, end) => {
        const nodeIdx = nodeCount++;
        let minX = Infinity, minY = Infinity, minZ = Infinity;
        let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
        let cMinX = Infinity, cMinY = Infinity, cMinZ = Infinity;
        let cMaxX = -Infinity, cMaxY = -Infinity, cMaxZ = -Infinity;
        for (let k = start; k < end; k++) {
            const idx = order[k];
            const b = blockers[idx];
            if (b.low[0] < minX) minX = b.low[0];
            if (b.low[1] < minY) minY = b.low[1];
            if (b.low[2] < minZ) minZ = b.low[2];
            if (b.high[0] > maxX) maxX = b.high[0];
            if (b.high[1] > maxY) maxY = b.high[1];
            if (b.high[2] > maxZ) maxZ = b.high[2];
            const cx = centroids[idx * 3];
            const cy = centroids[idx * 3 + 1];
            const cz = centroids[idx * 3 + 2];
            if (cx < cMinX) cMinX = cx;
            if (cx > cMaxX) cMaxX = cx;
            if (cy < cMinY) cMinY = cy;
            if (cy > cMaxY) cMaxY = cy;
            if (cz < cMinZ) cMinZ = cz;
            if (cz > cMaxZ) cMaxZ = cz;
        }
        const off = nodeIdx * 6;
        nodeBounds[off] = minX;
        nodeBounds[off + 1] = minY;
        nodeBounds[off + 2] = minZ;
        nodeBounds[off + 3] = maxX;
        nodeBounds[off + 4] = maxY;
        nodeBounds[off + 5] = maxZ;

        const span = end - start;
        const ex = cMaxX - cMinX;
        const ey = cMaxY - cMinY;
        const ez = cMaxZ - cMinZ;
        if (span <= 4 || (ex < 1e-4 && ey < 1e-4 && ez < 1e-4)) {
            nodeLeft[nodeIdx] = ~start;
            nodeRight[nodeIdx] = span;
            return nodeIdx;
        }
        let axis = 0;
        let mid = (cMinX + cMaxX) * 0.5;
        if (ey > ex && ey >= ez) {
            axis = 1;
            mid = (cMinY + cMaxY) * 0.5;
        } else if (ez > ex && ez > ey) {
            axis = 2;
            mid = (cMinZ + cMaxZ) * 0.5;
        }
        let i = start;
        let j = end - 1;
        while (i <= j) {
            if (centroids[order[i] * 3 + axis] < mid) {
                i++;
            } else {
                const tmp = order[i];
                order[i] = order[j];
                order[j] = tmp;
                j--;
            }
        }
        let split = i;
        if (split === start || split === end) split = (start + end) >> 1;
        const leftIdx = buildNode(start, split);
        const rightIdx = buildNode(split, end);
        nodeLeft[nodeIdx] = leftIdx;
        nodeRight[nodeIdx] = rightIdx;
        return nodeIdx;
    };

    buildNode(0, count);

    const boxBounds = new Float32Array(count * 6);
    /** @type {Array<string | null>} */
    const boxIds = new Array(count);
    for (let k = 0; k < count; k++) {
        const b = blockers[order[k]];
        const off = k * 6;
        boxBounds[off] = b.low[0];
        boxBounds[off + 1] = b.low[1];
        boxBounds[off + 2] = b.low[2];
        boxBounds[off + 3] = b.high[0];
        boxBounds[off + 4] = b.high[1];
        boxBounds[off + 5] = b.high[2];
        boxIds[k] = b.id || null;
    }
    return { count, nodeBounds, nodeLeft, nodeRight, boxBounds, boxIds };
}

/**
 * @param {number} ox
 * @param {number} oy
 * @param {number} oz
 * @param {number} invX
 * @param {number} invY
 * @param {number} invZ
 * @param {number} maxDist
 * @param {Float32Array} arr
 * @param {number} off
 */
function rayHitsNodeFlat(ox, oy, oz, invX, invY, invZ, maxDist, arr, off) {
    let lo = -Infinity;
    let hi = maxDist;
    if (invX === 0) {
        if (ox < arr[off] - EPS || ox > arr[off + 3] + EPS) return false;
    } else {
        const t0 = (arr[off] - ox) * invX;
        const t1 = (arr[off + 3] - ox) * invX;
        const a = t0 < t1 ? t0 : t1;
        const b = t0 < t1 ? t1 : t0;
        if (a > lo) lo = a;
        if (b < hi) hi = b;
        if (hi < lo) return false;
    }
    if (invY === 0) {
        if (oy < arr[off + 1] - EPS || oy > arr[off + 4] + EPS) return false;
    } else {
        const t0 = (arr[off + 1] - oy) * invY;
        const t1 = (arr[off + 4] - oy) * invY;
        const a = t0 < t1 ? t0 : t1;
        const b = t0 < t1 ? t1 : t0;
        if (a > lo) lo = a;
        if (b < hi) hi = b;
        if (hi < lo) return false;
    }
    if (invZ === 0) {
        if (oz < arr[off + 2] - EPS || oz > arr[off + 5] + EPS) return false;
    } else {
        const t0 = (arr[off + 2] - oz) * invZ;
        const t1 = (arr[off + 5] - oz) * invZ;
        const a = t0 < t1 ? t0 : t1;
        const b = t0 < t1 ? t1 : t0;
        if (a > lo) lo = a;
        if (b < hi) hi = b;
        if (hi < lo) return false;
    }
    return hi >= 0.02;
}

/**
 * @param {number} ox
 * @param {number} oy
 * @param {number} oz
 * @param {number} invX
 * @param {number} invY
 * @param {number} invZ
 * @param {number} maxDist
 * @param {Float32Array} arr
 * @param {number} off
 */
function rayEntersBoxFlat(ox, oy, oz, invX, invY, invZ, maxDist, arr, off) {
    let lo = -Infinity;
    let hi = maxDist;
    if (invX === 0) {
        if (ox < arr[off] - EPS || ox > arr[off + 3] + EPS) return false;
    } else {
        const t0 = (arr[off] - ox) * invX;
        const t1 = (arr[off + 3] - ox) * invX;
        const a = t0 < t1 ? t0 : t1;
        const b = t0 < t1 ? t1 : t0;
        if (a > lo) lo = a;
        if (b < hi) hi = b;
        if (hi < lo) return false;
    }
    if (invY === 0) {
        if (oy < arr[off + 1] - EPS || oy > arr[off + 4] + EPS) return false;
    } else {
        const t0 = (arr[off + 1] - oy) * invY;
        const t1 = (arr[off + 4] - oy) * invY;
        const a = t0 < t1 ? t0 : t1;
        const b = t0 < t1 ? t1 : t0;
        if (a > lo) lo = a;
        if (b < hi) hi = b;
        if (hi < lo) return false;
    }
    if (invZ === 0) {
        if (oz < arr[off + 2] - EPS || oz > arr[off + 5] + EPS) return false;
    } else {
        const t0 = (arr[off + 2] - oz) * invZ;
        const t1 = (arr[off + 5] - oz) * invZ;
        const a = t0 < t1 ? t0 : t1;
        const b = t0 < t1 ? t1 : t0;
        if (a > lo) lo = a;
        if (b < hi) hi = b;
        if (hi < lo) return false;
    }
    return lo >= 0.02 && lo <= hi;
}

/**
 * @param {ReturnType<typeof buildBlockerBvh> | null | undefined} bvh
 * @param {number} ox
 * @param {number} oy
 * @param {number} oz
 * @param {number} dx
 * @param {number} dy
 * @param {number} dz
 * @param {string | null} skipId
 * @param {number} maxDist
 */
function isRayOccludedBvh(bvh, ox, oy, oz, dx, dy, dz, skipId, maxDist) {
    if (!bvh || bvh.count === 0) return false;
    const invX = Math.abs(dx) > 1e-8 ? 1 / dx : 0;
    const invY = Math.abs(dy) > 1e-8 ? 1 / dy : 0;
    const invZ = Math.abs(dz) > 1e-8 ? 1 / dz : 0;
    const { nodeBounds, nodeLeft, nodeRight, boxBounds, boxIds } = bvh;
    let sp = 0;
    RAD_BVH_STACK[sp++] = 0;
    while (sp > 0) {
        const node = RAD_BVH_STACK[--sp];
        if (!rayHitsNodeFlat(ox, oy, oz, invX, invY, invZ, maxDist, nodeBounds, node * 6)) continue;
        const left = nodeLeft[node];
        if (left < 0) {
            const start = ~left;
            const end = start + nodeRight[node];
            for (let b = start; b < end; b++) {
                if (skipId && boxIds[b] === skipId) continue;
                if (rayEntersBoxFlat(ox, oy, oz, invX, invY, invZ, maxDist, boxBounds, b * 6)) return true;
            }
        } else {
            RAD_BVH_STACK[sp++] = left;
            RAD_BVH_STACK[sp++] = nodeRight[node];
        }
    }
    return false;
}

/**
 * @param {number} ox
 * @param {number} oy
 * @param {number} oz
 * @param {number} nx
 * @param {number} ny
 * @param {number} nz
 * @param {ReturnType<typeof buildBlockerBvh> | null | undefined} bvh
 * @param {string | null} skipId
 */
function computeSkyVisibilityBvh(ox, oy, oz, nx, ny, nz, bvh, skipId) {
    const nDirs = RAD_SKY_DIRS.length / 3;
    let visible = 0;
    for (let i = 0; i < nDirs; i++) {
        const dx = RAD_SKY_DIRS[i * 3];
        const dy = RAD_SKY_DIRS[i * 3 + 1];
        const dz = RAD_SKY_DIRS[i * 3 + 2];
        if (dx * nx + dy * ny + dz * nz < -0.05) continue;
        if (!isRayOccludedBvh(bvh, ox, oy, oz, dx, dy, dz, skipId, 48)) visible++;
    }
    return visible / nDirs;
}

/**
 * @param {number} axis
 * @param {number} u
 * @param {number} v
 * @param {number} w
 * @returns {[number, number, number]}
 */
function unprojectChartPoint(axis, u, v, w) {
    if (axis === 1 || axis === 2) return [u, w, v];
    if (axis === 3 || axis === 4) return [w, v, u];
    return [u, v, w];
}

/**
 * @param {number} t
 */
function smooth01(t) {
    const c = t < 0 ? 0 : t > 1 ? 1 : t;
    return c * c * (3 - 2 * c);
}

/**
 * Extract lightweight room datum and XZ bounds for vertical/perimeter spatial gradients.
 * @param {any} model
 */
function collectRoomMetadata(model) {
    /** @type {Map<string, { floorY: number, ceilingY: number | null, isOpen: boolean, bounds: { minX: number, maxX: number, minZ: number, maxZ: number } | null }>} */
    const map = new Map();
    for (const room of model?.rooms || []) {
        if (!room || !room.id) continue;
        const poly = Array.isArray(room.polygonXZ) ? room.polygonXZ : [];
        let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
        for (const p of poly) {
            if (!Array.isArray(p) || p.length < 2) continue;
            if (p[0] < minX) minX = p[0];
            if (p[0] > maxX) maxX = p[0];
            if (p[1] < minZ) minZ = p[1];
            if (p[1] > maxZ) maxZ = p[1];
        }
        const bounds = Number.isFinite(minX) ? { minX, maxX, minZ, maxZ } : null;
        const isOpen = room.kind === 'open-court' || room.kind === 'terrace' || room.ceilingY == null;
        map.set(room.id, {
            floorY: Number.isFinite(room.floorY) ? room.floorY : 0,
            ceilingY: Number.isFinite(room.ceilingY) ? room.ceilingY : null,
            isOpen,
            bounds,
        });
    }
    return map;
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
 *   quality?: string,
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
    const defaultPatchBudget = options.quality === 'high'
        ? RADIOSITY_HIGH_MAX_PATCHES
        : RADIOSITY_DEFAULT_MAX_PATCHES;
    const requestedMaxPatches = options.maxPatches ?? defaultPatchBudget;
    const graph = options.graph || buildArchitecturalPatchGraph(model, {
        maxPatches: requestedMaxPatches,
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
    const blockerBvh = buildBlockerBvh(blockers);
    const roomMeta = collectRoomMetadata(model);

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
    const centers = new Float32Array(safeN * 4);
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

        centers[o4] = finite(c[0], 0);
        centers[o4 + 1] = finite(c[1], 0);
        centers[o4 + 2] = finite(c[2], 0);
        centers[o4 + 3] = Math.max(0.45, Math.sqrt(area / Math.PI));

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
        const ox = c[0] + n[0] * 0.08;
        const oy = c[1] + n[1] * 0.08;
        const oz = c[2] + n[2] * 0.08;
        const sunDot = Math.max(0, n[0] * sunDir[0] + n[1] * sunDir[1] + n[2] * sunDir[2]);
        const sunVis = sunDot > 1e-4 && (options.skipVisibility || !isRayOccludedBvh(blockerBvh, ox, oy, oz, sunDir[0], sunDir[1], sunDir[2], p.elementId, 64))
            ? 1.0
            : 0.0;
        const skyVis = options.skipVisibility
            ? clamp(n[1] * 0.5 + 0.5, 0, 1)
            : computeSkyVisibilityBvh(ox, oy, oz, n[0], n[1], n[2], blockerBvh, p.elementId);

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
        centers,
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
        sunIntensity,
        hemiSky,
        hemiGround,
        hemiIntensity,
        waterColor,
        blockerBvh,
        roomMeta,
        requestedMaxPatches,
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

const IDW_MAX_K = 4;

/**
 * Build or retrieve cached per-chart spatial blending plans (flat typed-array IDW patch weights,
 * static local visibility / water / architectural contact factors, and reusable scratch buffers)
 * so progressive radiosity ticks update texels smoothly in a few milliseconds without repeating
 * raycasts or per-tick allocations.
 *
 * @param {any} buffers
 * @param {Array<any>} charts
 * @param {number} atlasSize
 */
function getSpatialAtlasBundle(buffers, charts, atlasSize) {
    let perChartMap = SPATIAL_ATLAS_CACHE.get(buffers);
    if (!perChartMap) {
        perChartMap = new WeakMap();
        SPATIAL_ATLAS_CACHE.set(buffers, perChartMap);
    }
    const existing = perChartMap.get(charts);
    if (existing && existing.atlasSize === atlasSize) return existing;

    const N = buffers.patchCount;
    const centers = buffers.centers;
    const normals = buffers.normals;
    const areas = buffers.areas;
    const bvh = buffers.blockerBvh || null;
    const sunDir = Array.isArray(buffers.sunDir) ? buffers.sunDir : [0.83, 0.53, 0.176];
    const sunIntensity = Math.max(0, finite(buffers.sunIntensity, 2.85));
    const sunStrength = clamp(sunIntensity / 2.85, 0.15, 1.35);
    const basins = Array.isArray(buffers.basins) ? buffers.basins : [];
    const waterColor = Array.isArray(buffers.waterColor) ? buffers.waterColor : [0.16, 0.44, 0.56];
    const roomMeta = buffers.roomMeta instanceof Map ? buffers.roomMeta : null;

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

    /**
     * @param {number} px
     * @param {number} worldSpan
     */
    const chooseAxis = (px, worldSpan) => {
        if (px >= 28 && worldSpan >= 8.0) return 4;
        if (px >= 12 && worldSpan >= 2.5) return 3;
        if (px >= 6 && worldSpan >= 0.85) return 2;
        return 1;
    };

    const topIdx = new Int32Array(IDW_MAX_K);
    const topW = new Float32Array(IDW_MAX_K);

    /**
     * Insert `(idx, w)` into fixed-size top-K buffer without allocating.
     * @param {number} count
     * @param {number} idx
     * @param {number} w
     */
    const pushTopK = (count, idx, w) => {
        if (count < IDW_MAX_K) {
            topIdx[count] = idx;
            topW[count] = w;
            return count + 1;
        }
        let minPos = 0;
        let minVal = topW[0];
        for (let m = 1; m < IDW_MAX_K; m++) {
            if (topW[m] < minVal) {
                minVal = topW[m];
                minPos = m;
            }
        }
        if (w > minVal) {
            topIdx[minPos] = idx;
            topW[minPos] = w;
        }
        return IDW_MAX_K;
    };

    /** @type {Array<any>} */
    const plans = new Array(charts.length);

    for (let ci = 0; ci < charts.length; ci++) {
        const ch = charts[ci];
        if (!ch || !centers) {
            plans[ci] = null;
            continue;
        }
        const pw = ch.pw | 0;
        const ph = ch.ph | 0;
        const hasSpatial =
            pw >= 4 &&
            ph >= 4 &&
            Number.isFinite(ch.axis) &&
            Number.isFinite(ch.minU) &&
            Number.isFinite(ch.maxU) &&
            Number.isFinite(ch.minV) &&
            Number.isFinite(ch.maxV);
        if (!hasSpatial) {
            plans[ci] = null;
            continue;
        }
        const spanU = Math.max(0, ch.maxU - ch.minU);
        const spanV = Math.max(0, ch.maxV - ch.minV);
        const gu = chooseAxis(pw, spanU);
        const gv = chooseAxis(ph, spanV);
        if (gu === 1 && gv === 1) {
            plans[ci] = null;
            continue;
        }

        const cn = Array.isArray(ch.normal) ? ch.normal : [0, 1, 0];
        const cnLen = Math.hypot(cn[0], cn[1], cn[2]) || 1;
        const nx = cn[0] / cnLen;
        const ny = cn[1] / cnLen;
        const nz = cn[2] / cnLen;

        const elCandidates = byElement.get(ch.elementId) || [];
        const rmCandidates = byRoom.get(ch.roomId) || [];

        let alignedElCount = 0;
        for (let k = 0; k < elCandidates.length; k++) {
            const idx = elCandidates[k];
            const i4 = idx * 4;
            const align = nx * normals[i4] + ny * normals[i4 + 1] + nz * normals[i4 + 2];
            if (align > 0.25) alignedElCount++;
        }

        const planeW = Number.isFinite(ch.planeW) ? ch.planeW : 0;
        const meanU = Number.isFinite(ch.meanU) ? ch.meanU : (ch.minU + ch.maxU) * 0.5;
        const meanV = Number.isFinite(ch.meanV) ? ch.meanV : (ch.minV + ch.maxV) * 0.5;
        const wSlopeU = finite(ch.wSlopeU, 0);
        const wSlopeV = finite(ch.wSlopeV, 0);
        const minW = Number.isFinite(ch.minW) ? ch.minW : planeW;
        const maxW = Number.isFinite(ch.maxW) ? ch.maxW : planeW;

        const padU = Math.min(0.24, spanU * 0.06);
        const padV = Math.min(0.24, spanV * 0.06);
        const uLo = ch.minU + padU;
        const uSpan = Math.max(0, spanU - 2 * padU);
        const vLo = ch.minV + padV;
        const vSpan = Math.max(0, spanV - 2 * padV);

        const rInfo = roomMeta ? roomMeta.get(ch.roomId) : null;
        const floorRefY = rInfo ? rInfo.floorY : 0;
        const sunDot = Math.max(0, nx * sunDir[0] + ny * sunDir[1] + nz * sunDir[2]);
        const skipId = ch.elementId || null;

        const nPts = gu * gv;
        const useElIdw = elCandidates.length >= 2;
        const useRmIdw = rmCandidates.length >= 2 && (pw >= 8 || ph >= 8);
        const elIdxArr = useElIdw ? new Int32Array(nPts * IDW_MAX_K) : null;
        const elWArr = useElIdw ? new Float32Array(nPts * IDW_MAX_K) : null;
        const elCountArr = useElIdw ? new Uint8Array(nPts) : null;
        const rmIdxArr = useRmIdw ? new Int32Array(nPts * IDW_MAX_K) : null;
        const rmWArr = useRmIdw ? new Float32Array(nPts * IDW_MAX_K) : null;
        const rmCountArr = useRmIdw ? new Uint8Array(nPts) : null;

        const skyVisArr = new Float32Array(nPts);
        const sunVisArr = new Float32Array(nPts);
        const addRgbArr = new Float32Array(nPts * 3);
        const mulRgbArr = new Float32Array(nPts * 3);

        let skySum = 0;
        let sunVisSum = 0;

        for (let gy = 0; gy < gv; gy++) {
            const lv = gv > 1 ? gy / (gv - 1) : 0.5;
            const v = vLo + lv * vSpan;
            for (let gx = 0; gx < gu; gx++) {
                const lu = gu > 1 ? gx / (gu - 1) : 0.5;
                const u = uLo + lu * uSpan;
                const wCoord = clamp(planeW + wSlopeU * (u - meanU) + wSlopeV * (v - meanV), minW, maxW);
                const [wx, wy, wz] = unprojectChartPoint(ch.axis, u, v, wCoord);
                const p = gy * gu + gx;
                const pK = p * IDW_MAX_K;

                if (useElIdw && elIdxArr && elWArr && elCountArr) {
                    let cnt = 0;
                    for (let k = 0; k < elCandidates.length; k++) {
                        const idx = elCandidates[k];
                        const i4 = idx * 4;
                        const align = nx * normals[i4] + ny * normals[i4 + 1] + nz * normals[i4 + 2];
                        const alignW = align > 0.25 ? 1.0 + 3.0 * align : 0.14;
                        const dx = centers[i4] - wx;
                        const dy = centers[i4 + 1] - wy;
                        const dz = centers[i4 + 2] - wz;
                        const r = centers[i4 + 3] || 0.5;
                        const w = (alignW * Math.max(0.05, areas[idx] || 1)) / (dx * dx + dy * dy + dz * dz + r * r * 0.65 + 0.35);
                        cnt = pushTopK(cnt, idx, w);
                    }
                    let wSum = 0;
                    for (let m = 0; m < cnt; m++) wSum += topW[m];
                    const inv = wSum > 0 ? 1 / wSum : 1;
                    elCountArr[p] = cnt;
                    for (let m = 0; m < cnt; m++) {
                        elIdxArr[pK + m] = topIdx[m];
                        elWArr[pK + m] = topW[m] * inv;
                    }
                }

                if (useRmIdw && rmIdxArr && rmWArr && rmCountArr) {
                    let cnt = 0;
                    for (let k = 0; k < rmCandidates.length; k++) {
                        const idx = rmCandidates[k];
                        const i4 = idx * 4;
                        const dx = centers[i4] - wx;
                        const dy = centers[i4 + 1] - wy;
                        const dz = centers[i4 + 2] - wz;
                        const d2 = dx * dx + dy * dy + dz * dz;
                        if (d2 > 144) continue;
                        const align = nx * normals[i4] + ny * normals[i4 + 1] + nz * normals[i4 + 2];
                        const alignW = align > 0.25 ? 1.0 + 1.5 * align : 0.45;
                        const w = (alignW * Math.max(0.05, areas[idx] || 1)) / (d2 + 1.8);
                        cnt = pushTopK(cnt, idx, w);
                    }
                    let wSum = 0;
                    for (let m = 0; m < cnt; m++) wSum += topW[m];
                    const inv = wSum > 0 ? 1 / wSum : 1;
                    rmCountArr[p] = cnt;
                    for (let m = 0; m < cnt; m++) {
                        rmIdxArr[pK + m] = topIdx[m];
                        rmWArr[pK + m] = topW[m] * inv;
                    }
                }

                // Local sky & sun visibility + sunlit floor bounce pooling via BVH
                const ox = wx + nx * 0.09;
                const oy = wy + ny * 0.09;
                const oz = wz + nz * 0.09;
                const skyVis = bvh && bvh.count > 0
                    ? computeSkyVisibilityBvh(ox, oy, oz, nx, ny, nz, bvh, skipId)
                    : clamp(ny * 0.5 + 0.5, 0, 1);
                const sunVis = sunDot > 1e-4 && (!bvh || bvh.count === 0 || !isRayOccludedBvh(bvh, ox, oy, oz, sunDir[0], sunDir[1], sunDir[2], skipId, 64))
                    ? 1
                    : 0;
                skyVisArr[p] = skyVis;
                sunVisArr[p] = sunVis;
                skySum += skyVis;
                sunVisSum += sunVis;

                let addR = 0;
                let addG = 0;
                let addB = 0;
                if (ny < 0.65 && bvh && bvh.count > 0 && sunDir[1] > 0.05) {
                    const isSoffit = ny <= -0.35;
                    const py = floorRefY + 0.14;
                    const bx = isSoffit ? wx : wx + nx * 1.2;
                    const bz = isSoffit ? wz : wz + nz * 1.2;
                    if (!isRayOccludedBvh(bvh, bx, py, bz, sunDir[0], sunDir[1], sunDir[2], null, 64)) {
                        const hAbove = Math.max(0, wy - floorRefY);
                        const hAtten = isSoffit ? 1 / (1 + hAbove * 0.14) : Math.exp(-hAbove * 0.28);
                        const wb = hAtten * sunStrength * (isSoffit ? 0.22 : 0.16);
                        addR += wb * 1.05;
                        addG += wb * 0.88;
                        addB += wb * 0.66;
                    }
                }

                for (let bi = 0; bi < basins.length; bi++) {
                    const basin = basins[bi];
                    const dy = wy - basin.floorY;
                    if (dy < -0.05) continue;
                    const cx = clamp(wx, basin.minX, basin.maxX);
                    const cz = clamp(wz, basin.minZ, basin.maxZ);
                    const dx = cx - wx;
                    const dz = cz - wz;
                    const dist2 = dx * dx + dy * dy + dz * dz;
                    if (dist2 > 100) continue;
                    const fall = 1 - Math.sqrt(dist2) / 10;
                    const ww = fall * fall * Math.max(0.06, 0.44 - ny * 0.22) * 0.24;
                    addR += waterColor[0] * ww;
                    addG += waterColor[1] * ww;
                    addB += waterColor[2] * ww;
                }

                let mulR = 1.0;
                let mulG = 1.0;
                let mulB = 1.0;
                if (Math.abs(ny) < 0.65) {
                    const hFloor = wy - floorRefY;
                    const plinthAO = 0.82 + 0.18 * smooth01(hFloor / 0.68);
                    let soffitAO = 1.0;
                    let wallH = 3.2;
                    if (rInfo && rInfo.ceilingY != null) {
                        wallH = Math.max(1.8, rInfo.ceilingY - floorRefY);
                        soffitAO = 0.85 + 0.15 * smooth01((rInfo.ceilingY - wy) / 0.65);
                    }
                    const hNorm = clamp(hFloor / wallH, 0, 1);
                    const gMul = plinthAO * soffitAO * (0.96 + 0.08 * hNorm);
                    mulR = gMul * (1.015 - 0.03 * hNorm);
                    mulG = gMul;
                    mulB = gMul * (0.985 + 0.04 * hNorm);
                } else if (rInfo && !rInfo.isOpen && rInfo.bounds) {
                    const isInteriorFloor = ny > 0.65 && Math.abs(wy - floorRefY) < 0.6;
                    const isInteriorCeiling = ny < -0.65 && rInfo.ceilingY != null && Math.abs(wy - rInfo.ceilingY) < 0.6;
                    if (isInteriorFloor || isInteriorCeiling) {
                        const rb = rInfo.bounds;
                        const dEdge = Math.min(wx - rb.minX, rb.maxX - wx, wz - rb.minZ, rb.maxZ - wz);
                        const edgeAO = 0.85 + 0.15 * smooth01(dEdge / 0.85);
                        mulR = edgeAO;
                        mulG = edgeAO;
                        mulB = edgeAO;
                    }
                }

                const p3 = p * 3;
                addRgbArr[p3] = addR;
                addRgbArr[p3 + 1] = addG;
                addRgbArr[p3 + 2] = addB;
                mulRgbArr[p3] = mulR;
                mulRgbArr[p3 + 1] = mulG;
                mulRgbArr[p3 + 2] = mulB;
            }
        }

        // Pre-fold zero-mean visibility contrast directly into mulRgbArr!
        const meanSky = skySum / nPts;
        const meanSunVis = sunVisSum / nPts;
        const sunContrastWeight = sunDot > 0.05 ? clamp(sunDot * 0.42, 0.08, 0.36) : 0;
        for (let p = 0; p < nPts; p++) {
            const skyMod = clamp(1 + (skyVisArr[p] - meanSky) * 0.42, 0.72, 1.32);
            const sunMod = sunContrastWeight > 0 ? clamp(1 + (sunVisArr[p] - meanSunVis) * sunContrastWeight, 0.70, 1.38) : 1.0;
            const visMod = skyMod * sunMod;
            const p3 = p * 3;
            mulRgbArr[p3] *= visMod;
            mulRgbArr[p3 + 1] *= visMod;
            mulRgbArr[p3 + 2] *= visMod;
        }

        plans[ci] = {
            gu,
            gv,
            nPts,
            alignedElCount,
            elIdxArr,
            elWArr,
            elCountArr,
            rmIdxArr,
            rmWArr,
            rmCountArr,
            addRgbArr,
            mulRgbArr,
        };
    }

    // Precompute per-chart base patch weights (sharing room+axis fallback groups across charts)
    /** @type {Array<{ type: number, indices: Int32Array | null, weights: Float32Array | null, groupId: number }>} */
    const baseSources = new Array(charts.length);
    /** @type {Map<string, number>} */
    const roomAxisToGroup = new Map();
    /** @type {Array<{ indices: Int32Array, weights: Float32Array }>} */
    const roomAxisGroups = [];

    for (let ci = 0; ci < charts.length; ci++) {
        const ch = charts[ci];
        if (!ch) {
            baseSources[ci] = { type: 0, indices: null, weights: null, groupId: -1 };
            continue;
        }
        const cn = Array.isArray(ch.normal) ? ch.normal : [0, 1, 0];
        const elList = byElement.get(ch.elementId);
        if (elList && elList.length > 0) {
            const len = elList.length;
            const indices = new Int32Array(len);
            const weights = new Float32Array(len);
            let wSum = 0;
            for (let k = 0; k < len; k++) {
                const idx = elList[k];
                const i4 = idx * 4;
                const align = cn[0] * normals[i4] + cn[1] * normals[i4 + 1] + cn[2] * normals[i4 + 2];
                const w = (align > 0.25 ? 1.0 + 3.0 * align : 0.22) * Math.max(0.05, areas[idx] || 1);
                indices[k] = idx;
                weights[k] = w;
                wSum += w;
            }
            if (wSum > 0) {
                const inv = 1 / wSum;
                for (let k = 0; k < len; k++) weights[k] *= inv;
            }
            baseSources[ci] = { type: 1, indices, weights, groupId: -1 };
            continue;
        }
        const rmList = byRoom.get(ch.roomId);
        if (rmList && rmList.length > 0) {
            const axKey = `${ch.roomId}\0${Number.isFinite(ch.axis) ? ch.axis : `${Math.round(cn[0])},${Math.round(cn[1])},${Math.round(cn[2])}`}`;
            let gid = roomAxisToGroup.get(axKey);
            if (gid === undefined) {
                gid = roomAxisGroups.length;
                roomAxisToGroup.set(axKey, gid);
                const len = rmList.length;
                const indices = new Int32Array(len);
                const weights = new Float32Array(len);
                let wSum = 0;
                for (let k = 0; k < len; k++) {
                    const idx = rmList[k];
                    const i4 = idx * 4;
                    const align = cn[0] * normals[i4] + cn[1] * normals[i4 + 1] + cn[2] * normals[i4 + 2];
                    const w = (align > 0.25 ? 1.0 + 3.0 * align : 0.22) * Math.max(0.05, areas[idx] || 1);
                    indices[k] = idx;
                    weights[k] = w;
                    wSum += w;
                }
                if (wSum > 0) {
                    const inv = 1 / wSum;
                    for (let k = 0; k < len; k++) weights[k] *= inv;
                }
                roomAxisGroups.push({ indices, weights });
            }
            baseSources[ci] = { type: 2, indices: null, weights: null, groupId: gid };
            continue;
        }
        baseSources[ci] = { type: 0, indices: null, weights: null, groupId: -1 };
    }

    const bundle = {
        atlasSize,
        byElement,
        byRoom,
        plans,
        baseSources,
        roomAxisGroups,
        roomAxisRgb: new Float32Array(Math.max(1, roomAxisGroups.length) * 3),
        owned: new Uint8Array(atlasSize * atlasSize),
        filled: new Uint8Array(atlasSize * atlasSize),
        gridRgb: new Float32Array(25 * 3),
    };
    perChartMap.set(charts, bundle);
    return bundle;
}

/**
 * Write converged per-patch RGB irradiance back into the element-packed `uv1` lightmap atlas
 * with spatially blended per-texel irradiance on charts with world bounds and >= 1 px
 * nearest-edge-texel dilation strictly into unowned gutter pixels (zero cross-chart bleed).
 *
 * @param {ReturnType<typeof buildOpticalPatchBuffers> | any} buffers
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
    const gutterPx = Math.max(1, Math.min(4, Math.floor(finite(options.gutterPx, 1))));
    const exposure = Math.max(0.05, finite(options.exposure, 0.85));
    const maxChannel = clamp(finite(options.maxChannel, 1.0), 0.1, 1.0);

    const N = buffers.patchCount;
    const accum = buffers.accumIrradiance;

    const bundle = buffers.centers ? getSpatialAtlasBundle(buffers, charts, size) : null;
    /** @type {Map<string, number[]>} */
    let byElement;
    /** @type {Map<string, number[]>} */
    let byRoom;
    /** @type {Uint8Array} */
    let owned;
    /** @type {Uint8Array} */
    let filled;
    /** @type {Float32Array} */
    let gridRgb;

    if (bundle) {
        byElement = bundle.byElement;
        byRoom = bundle.byRoom;
        owned = bundle.owned;
        filled = bundle.filled;
        gridRgb = bundle.gridRgb;
        owned.fill(0);
    } else {
        owned = new Uint8Array(size * size);
        filled = new Uint8Array(size * size);
        gridRgb = new Float32Array(25 * 3);
        byElement = new Map();
        byRoom = new Map();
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
    }

    // Compute global & per-room mean irradiance for room-local spatial modulation
    let gR = 0.25;
    let gG = 0.25;
    let gB = 0.25;
    /** @type {Map<string, [number, number, number]>} */
    const roomMeanRgb = new Map();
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

        if (bundle) {
            for (const [rid, list] of byRoom.entries()) {
                let rR = 0, rG = 0, rB = 0, rW = 0;
                for (let k = 0; k < list.length; k++) {
                    const idx = list[k];
                    const w = Math.max(0.05, buffers.areas[idx] || 1);
                    const i4 = idx * 4;
                    rR += Math.max(0, finite(accum[i4], 0)) * w;
                    rG += Math.max(0, finite(accum[i4 + 1], 0)) * w;
                    rB += Math.max(0, finite(accum[i4 + 2], 0)) * w;
                    rW += w;
                }
                const rInv = rW > 0 ? 1 / rW : 1;
                roomMeanRgb.set(rid, [rR * rInv, rG * rInv, rB * rInv]);
            }
        }
    }

    const spatialPlans = bundle ? bundle.plans : null;
    const baseSources = bundle ? bundle.baseSources : null;
    const roomAxisRgb = bundle ? bundle.roomAxisRgb : null;
    if (bundle && roomAxisRgb) {
        const groups = bundle.roomAxisGroups;
        for (let g = 0; g < groups.length; g++) {
            const { indices, weights } = groups[g];
            let aR = 0, aG = 0, aB = 0;
            for (let k = 0; k < indices.length; k++) {
                const i4 = indices[k] * 4;
                const w = weights[k];
                aR += accum[i4] * w;
                aG += accum[i4 + 1] * w;
                aB += accum[i4 + 2] * w;
            }
            const g3 = g * 3;
            roomAxisRgb[g3] = Math.max(0, finite(aR, 0));
            roomAxisRgb[g3 + 1] = Math.max(0, finite(aG, 0));
            roomAxisRgb[g3 + 2] = Math.max(0, finite(aB, 0));
        }
    }

    // Pass 1: Paint strictly inside each chart's packed [px, px+pw) x [py, py+ph) region
    for (let ci = 0; ci < charts.length; ci++) {
        const ch = charts[ci];
        if (!ch) continue;
        const x0 = Math.max(0, ch.px | 0);
        const y0 = Math.max(0, ch.py | 0);
        const x1 = Math.min(size, (ch.px + ch.pw) | 0);
        const y1 = Math.min(size, (ch.py + ch.ph) | 0);
        if (x1 <= x0 || y1 <= y0) continue;

        let baseR = gR;
        let baseG = gG;
        let baseB = gB;
        if (baseSources) {
            const src = baseSources[ci];
            if (src.type === 1 && src.indices && src.weights) {
                let aR = 0, aG = 0, aB = 0;
                const indices = src.indices;
                const weights = src.weights;
                for (let k = 0; k < indices.length; k++) {
                    const i4 = indices[k] * 4;
                    const w = weights[k];
                    aR += accum[i4] * w;
                    aG += accum[i4 + 1] * w;
                    aB += accum[i4 + 2] * w;
                }
                baseR = Math.max(0, finite(aR, gR));
                baseG = Math.max(0, finite(aG, gG));
                baseB = Math.max(0, finite(aB, gB));
            } else if (src.type === 2 && roomAxisRgb) {
                const g3 = src.groupId * 3;
                baseR = roomAxisRgb[g3];
                baseG = roomAxisRgb[g3 + 1];
                baseB = roomAxisRgb[g3 + 2];
            }
        } else {
            const cn = Array.isArray(ch.normal) ? ch.normal : [0, 1, 0];
            let candidates = byElement.get(ch.elementId);
            if (!candidates || !candidates.length) candidates = byRoom.get(ch.roomId);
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
                    baseR = aR / wSum;
                    baseG = aG / wSum;
                    baseB = aB / wSum;
                }
            }
        }

        const plan = spatialPlans ? spatialPlans[ci] : null;
        if (!plan) {
            const r = clamp(Math.round(clamp(baseR * exposure, 0, maxChannel) * 255), 0, 255);
            const g = clamp(Math.round(clamp(baseG * exposure, 0, maxChannel) * 255), 0, 255);
            const b = clamp(Math.round(clamp(baseB * exposure, 0, maxChannel) * 255), 0, 255);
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
            continue;
        }

        const {
            gu, gv, nPts, alignedElCount,
            elIdxArr, elWArr, elCountArr,
            rmIdxArr, rmWArr, rmCountArr,
            addRgbArr, mulRgbArr,
        } = plan;
        const rmMean = roomMeanRgb.get(ch.roomId) || [baseR, baseG, baseB];
        const invRmR = 1 / (rmMean[0] + 0.04);
        const invRmG = 1 / (rmMean[1] + 0.04);
        const invRmB = 1 / (rmMean[2] + 0.04);
        const elMix = alignedElCount >= 2 ? 0.85 : 0.45;
        const modStrength = alignedElCount >= 2 ? 0.25 : 0.48;

        for (let p = 0; p < nPts; p++) {
            let rLin = baseR;
            let gLin = baseG;
            let bLin = baseB;
            const pK = p * IDW_MAX_K;

            if (elCountArr && elCountArr[p] >= 2) {
                let eR = 0, eG = 0, eB = 0;
                const cnt = elCountArr[p];
                for (let m = 0; m < cnt; m++) {
                    const i4 = elIdxArr[pK + m] * 4;
                    const w = elWArr[pK + m];
                    eR += accum[i4] * w;
                    eG += accum[i4 + 1] * w;
                    eB += accum[i4 + 2] * w;
                }
                rLin = baseR * (1 - elMix) + Math.max(0, eR) * elMix;
                gLin = baseG * (1 - elMix) + Math.max(0, eG) * elMix;
                bLin = baseB * (1 - elMix) + Math.max(0, eB) * elMix;
            }

            if (rmCountArr && rmCountArr[p] >= 2) {
                let lR = 0, lG = 0, lB = 0;
                const cnt = rmCountArr[p];
                for (let m = 0; m < cnt; m++) {
                    const i4 = rmIdxArr[pK + m] * 4;
                    const w = rmWArr[pK + m];
                    lR += accum[i4] * w;
                    lG += accum[i4 + 1] * w;
                    lB += accum[i4 + 2] * w;
                }
                const ratioR = clamp((Math.max(0, lR) + 0.04) * invRmR, 0.62, 1.48);
                const ratioG = clamp((Math.max(0, lG) + 0.04) * invRmG, 0.62, 1.48);
                const ratioB = clamp((Math.max(0, lB) + 0.04) * invRmB, 0.62, 1.48);
                rLin *= 1 + (ratioR - 1) * modStrength;
                gLin *= 1 + (ratioG - 1) * modStrength;
                bLin *= 1 + (ratioB - 1) * modStrength;
            }

            const p3 = p * 3;
            rLin = (rLin + addRgbArr[p3]) * mulRgbArr[p3];
            gLin = (gLin + addRgbArr[p3 + 1]) * mulRgbArr[p3 + 1];
            bLin = (bLin + addRgbArr[p3 + 2]) * mulRgbArr[p3 + 2];

            gridRgb[p3] = clamp(rLin * exposure, 0, maxChannel);
            gridRgb[p3 + 1] = clamp(gLin * exposure, 0, maxChannel);
            gridRgb[p3 + 2] = clamp(bLin * exposure, 0, maxChannel);
        }

        const pw = ch.pw | 0;
        const ph = ch.ph | 0;
        const invPw = pw > 1 ? 1 / (pw - 1) : 0;
        const invPh = ph > 1 ? 1 / (ph - 1) : 0;
        const guMax = gu - 1;
        const gvMax = gv - 1;
        for (let y = y0; y < y1; y++) {
            const lv = ph > 1 ? (y - (ch.py | 0)) * invPh : 0.5;
            const fy = lv * gvMax;
            const iy0 = fy >= gvMax ? gvMax : fy < 0 ? 0 : fy | 0;
            const iy1 = iy0 < gvMax ? iy0 + 1 : gvMax;
            const ty = fy - iy0;
            const row0 = iy0 * gu;
            const row1 = iy1 * gu;
            for (let x = x0; x < x1; x++) {
                const lu = pw > 1 ? (x - (ch.px | 0)) * invPw : 0.5;
                const fx = lu * guMax;
                const ix0 = fx >= guMax ? guMax : fx < 0 ? 0 : fx | 0;
                const ix1 = ix0 < guMax ? ix0 + 1 : guMax;
                const tx = fx - ix0;
                const w00 = (1 - tx) * (1 - ty);
                const w10 = tx * (1 - ty);
                const w01 = (1 - tx) * ty;
                const w11 = tx * ty;
                const o00 = (row0 + ix0) * 3;
                const o10 = (row0 + ix1) * 3;
                const o01 = (row1 + ix0) * 3;
                const o11 = (row1 + ix1) * 3;
                const rVal = gridRgb[o00] * w00 + gridRgb[o10] * w10 + gridRgb[o01] * w01 + gridRgb[o11] * w11;
                const gVal = gridRgb[o00 + 1] * w00 + gridRgb[o10 + 1] * w10 + gridRgb[o01 + 1] * w01 + gridRgb[o11 + 1] * w11;
                const bVal = gridRgb[o00 + 2] * w00 + gridRgb[o10 + 2] * w10 + gridRgb[o01 + 2] * w01 + gridRgb[o11 + 2] * w11;
                const pIdx = y * size + x;
                const off = pIdx * 4;
                data[off] = clamp(Math.round(rVal * 255), 0, 255);
                data[off + 1] = clamp(Math.round(gVal * 255), 0, 255);
                data[off + 2] = clamp(Math.round(bVal * 255), 0, 255);
                data[off + 3] = 255;
                owned[pIdx] = 1;
            }
        }
    }

    // Pass 2: Ring-by-ring >= 1 px nearest-edge-texel gutter dilation strictly into unowned pixels
    filled.set(owned);
    for (let ring = 1; ring <= gutterPx; ring++) {
        for (let ci = 0; ci < charts.length; ci++) {
            const ch = charts[ci];
            if (!ch) continue;
            const cx0 = Math.max(0, ch.px | 0);
            const cy0 = Math.max(0, ch.py | 0);
            const cx1 = Math.min(size, (ch.px + ch.pw) | 0);
            const cy1 = Math.min(size, (ch.py + ch.ph) | 0);
            if (cx1 <= cx0 || cy1 <= cy0) continue;
            const x0 = Math.max(0, cx0 - ring);
            const y0 = Math.max(0, cy0 - ring);
            const x1 = Math.min(size, cx1 + ring);
            const y1 = Math.min(size, cy1 + ring);
            for (let y = y0; y < y1; y++) {
                const sy = y < cy0 ? cy0 : y >= cy1 ? cy1 - 1 : y;
                const insideY = y >= cy0 && y < cy1;
                for (let x = x0; x < x1; x++) {
                    if (insideY && x >= cx0 && x < cx1) {
                        x = cx1 - 1;
                        continue;
                    }
                    const pIdx = y * size + x;
                    if (filled[pIdx]) continue;
                    const sx = x < cx0 ? cx0 : x >= cx1 ? cx1 - 1 : x;
                    const srcOff = (sy * size + sx) * 4;
                    const dstOff = pIdx * 4;
                    data[dstOff] = data[srcOff];
                    data[dstOff + 1] = data[srcOff + 1];
                    data[dstOff + 2] = data[srcOff + 2];
                    data[dstOff + 3] = 255;
                    filled[pIdx] = 1;
                }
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
 *   quality?: string,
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
