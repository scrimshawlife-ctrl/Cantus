// @ts-check
// WebGPU Compute SAH BVH Path Tracer for Cantus Studio Still.
//
// Zero Three.js / TSL imports — operates directly on flat typed arrays and raw
// WebGPU GPUDevice (`renderer.backend.device`) when native non-constrained WebGPU
// is active. Provides:
//   1. Fast flat-array binned SAH BVH builder (`buildSahBvh`)
//   2. Exact deterministic JS ray-BVH intersector (`intersectBvh`) matching the WGSL kernel
//   3. Complete 3-bounce progressive WGSL compute path tracer (`buildPathTracerWgsl`)
//      with direct sun NEE, cosine-weighted hemisphere, GGX specular, and Nishita sky
//      accumulating into a float RGBA ping-pong buffer up to 128 samples
//   4. Lifecycle-safe `createPathTracerSession` with immediate GPU buffer `dispose()`.

import { MATERIAL_PALETTE } from './craft.mjs';

export const PATH_TRACER_MAX_SAMPLES = 128;
export const PATH_TRACER_BOUNCES = 3;
export const PATH_TRACER_WORKGROUP = Object.freeze([8, 8, 1]);

const BVH_LEAF_MAX_TRIS = 4;
const BVH_BINS = 8;
const BVH_EPS = 1e-5;
const TRI_STRIDE = 16; // 16 floats = 64 bytes per Triangle
const NODE_STRIDE = 8; // 8 x 32-bit words = 32 bytes per BvhNode
const MAT_STRIDE = 8; // 8 floats = 32 bytes per Material
const UNIFORM_BYTES = 128; // 8 x vec4 = 128 bytes for TraceParams

const GPU_BUFFER_USAGE = {
    MAP_READ: 0x0001,
    COPY_SRC: 0x0004,
    COPY_DST: 0x0008,
    UNIFORM: 0x0040,
    STORAGE: 0x0080,
};

const GPU_MAP_MODE_READ = 0x0001;

/**
 * @param {number} v
 * @param {number} lo
 * @param {number} hi
 */
function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
}

/**
 * IEC 61966-2-1 sRGB [0,1] -> linear [0,1].
 * @param {number} c
 */
function srgbToLinear(c) {
    const x = clamp(Number.isFinite(c) ? c : 0, 0, 1);
    return x <= 0.04045 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4);
}

/**
 * Resolve material optical properties from MATERIAL_PALETTE for path tracing.
 * @param {string} key
 * @param {boolean} clayMode
 */
function resolvePathTraceMaterial(key, clayMode) {
    const isGlass = key === 'glazing_clear';
    const isWater = key === 'water_basin';
    const effectiveKey = clayMode && !isGlass ? 'plain_plaster' : key;
    const spec = MATERIAL_PALETTE[effectiveKey] || MATERIAL_PALETTE.limestone_ashlar;
    const hex = Number.isFinite(spec?.color) ? spec.color : 0xddd3c2;
    const r = srgbToLinear(((hex >> 16) & 255) / 255);
    const g = srgbToLinear(((hex >> 8) & 255) / 255);
    const b = srgbToLinear((hex & 255) / 255);

    if (isGlass) {
        return [0.92, 0.96, 0.98, 0.06, 0.0, 0.78, 1.5, 1.0];
    }
    if (isWater && !clayMode) {
        return [0.14, 0.34, 0.42, 0.04, 0.02, 0.15, 1.333, 2.0];
    }
    const roughness = clamp(Number.isFinite(spec?.roughness) ? spec.roughness : 0.78, 0.05, 0.98);
    const metalness = clamp(Number.isFinite(spec?.metalness) ? spec.metalness : 0.0, 0.0, 0.98);
    return [
        clamp(r, 0.02, 0.86),
        clamp(g, 0.02, 0.86),
        clamp(b, 0.02, 0.86),
        roughness,
        metalness,
        0.0,
        1.5,
        0.0,
    ];
}

/**
 * Extract packed triangle & material arrays from a BuildingModel tessellation (`tess.buffers`).
 * @param {any} tess
 * @param {{ clayMode?: boolean, includeGlass?: boolean }} [options]
 */
export function extractSceneTriangles(tess, options = {}) {
    const clayMode = Boolean(options.clayMode);
    const includeGlass = options.includeGlass !== false;
    const buffers = tess?.buffers || {};
    const normalsMap = tess?.normals || {};

    /** @type {string[]} */
    const materialKeys = [];
    /** @type {Map<string, number>} */
    const keyToIdx = new Map();
    let totalTris = 0;

    for (const [matKey, pos] of Object.entries(buffers)) {
        if (!pos || pos.length < 9) continue;
        if (!includeGlass && matKey === 'glazing_clear') continue;
        if (!keyToIdx.has(matKey)) {
            keyToIdx.set(matKey, materialKeys.length);
            materialKeys.push(matKey);
        }
        totalTris += Math.floor(pos.length / 9);
    }

    if (materialKeys.length === 0) {
        materialKeys.push('limestone_ashlar');
        keyToIdx.set('limestone_ashlar', 0);
    }

    const matFloat32 = new Float32Array(materialKeys.length * MAT_STRIDE);
    for (let i = 0; i < materialKeys.length; i++) {
        const props = resolvePathTraceMaterial(materialKeys[i], clayMode);
        matFloat32.set(props, i * MAT_STRIDE);
    }

    const positions = new Float32Array(totalTris * 9);
    const normals = new Float32Array(totalTris * 3);
    const materialIndices = new Uint32Array(totalTris);

    let writeTri = 0;
    for (const [matKey, pos] of Object.entries(buffers)) {
        if (!pos || pos.length < 9) continue;
        if (!includeGlass && matKey === 'glazing_clear') continue;
        const mIdx = keyToIdx.get(matKey) ?? 0;
        const nor = normalsMap[matKey];
        const count = Math.floor(pos.length / 9);
        for (let t = 0; t < count; t++) {
            const pOff = t * 9;
            const ax = pos[pOff], ay = pos[pOff + 1], az = pos[pOff + 2];
            const bx = pos[pOff + 3], by = pos[pOff + 4], bz = pos[pOff + 5];
            const cx = pos[pOff + 6], cy = pos[pOff + 7], cz = pos[pOff + 8];
            const e1x = bx - ax, e1y = by - ay, e1z = bz - az;
            const e2x = cx - ax, e2y = cy - ay, e2z = cz - az;
            let nx = e1y * e2z - e1z * e2y;
            let ny = e1z * e2x - e1x * e2z;
            let nz = e1x * e2y - e1y * e2x;
            const nLen = Math.hypot(nx, ny, nz);
            if (!(nLen > 1e-10)) continue; // skip degenerate zero-area triangles
            nx /= nLen;
            ny /= nLen;
            nz /= nLen;
            // Respect explicit vertex normals orientation if available
            if (nor && nor.length >= pOff + 9) {
                const vnx = nor[pOff] + nor[pOff + 3] + nor[pOff + 6];
                const vny = nor[pOff + 1] + nor[pOff + 4] + nor[pOff + 7];
                const vnz = nor[pOff + 2] + nor[pOff + 5] + nor[pOff + 8];
                if (vnx * nx + vny * ny + vnz * nz < 0) {
                    nx = -nx;
                    ny = -ny;
                    nz = -nz;
                }
            }
            const dstP = writeTri * 9;
            positions[dstP] = ax; positions[dstP + 1] = ay; positions[dstP + 2] = az;
            positions[dstP + 3] = bx; positions[dstP + 4] = by; positions[dstP + 5] = bz;
            positions[dstP + 6] = cx; positions[dstP + 7] = cy; positions[dstP + 8] = cz;
            const dstN = writeTri * 3;
            normals[dstN] = nx; normals[dstN + 1] = ny; normals[dstN + 2] = nz;
            materialIndices[writeTri] = mIdx;
            writeTri++;
        }
    }

    return {
        count: writeTri,
        positions: writeTri === totalTris ? positions : positions.subarray(0, writeTri * 9),
        normals: writeTri === totalTris ? normals : normals.subarray(0, writeTri * 3),
        materialIndices: writeTri === totalTris ? materialIndices : materialIndices.subarray(0, writeTri),
        matFloat32,
        materialKeys,
    };
}

/**
 * Normalize flexible inputs (tessellation, extracted scene data, or triangle list) into flat typed arrays.
 * @param {any} input
 * @param {{ clayMode?: boolean, includeGlass?: boolean }} [options]
 */
function normalizeTriangleInput(input, options = {}) {
    if (input && input.buffers && typeof input.buffers === 'object') {
        return extractSceneTriangles(input, options);
    }
    if (input && input.positions instanceof Float32Array && Number.isFinite(input.count)) {
        const matFloat32 =
            input.matFloat32 instanceof Float32Array
                ? input.matFloat32
                : new Float32Array(resolvePathTraceMaterial('limestone_ashlar', Boolean(options.clayMode)));
        const materialKeys = Array.isArray(input.materialKeys) ? input.materialKeys : ['limestone_ashlar'];
        return {
            count: input.count,
            positions: input.positions,
            normals: input.normals || null,
            materialIndices: input.materialIndices || new Uint32Array(input.count),
            matFloat32,
            materialKeys,
        };
    }
    if (Array.isArray(input)) {
        const n = input.length;
        const positions = new Float32Array(n * 9);
        const normals = new Float32Array(n * 3);
        const materialIndices = new Uint32Array(n);
        let write = 0;
        for (let i = 0; i < n; i++) {
            const tri = input[i];
            if (!tri) continue;
            const v0 = tri.v0 || tri[0];
            const v1 = tri.v1 || tri[1];
            const v2 = tri.v2 || tri[2];
            if (!v0 || !v1 || !v2) continue;
            const e1x = v1[0] - v0[0], e1y = v1[1] - v0[1], e1z = v1[2] - v0[2];
            const e2x = v2[0] - v0[0], e2y = v2[1] - v0[1], e2z = v2[2] - v0[2];
            let nx = e1y * e2z - e1z * e2y;
            let ny = e1z * e2x - e1x * e2z;
            let nz = e1x * e2y - e1y * e2x;
            const len = Math.hypot(nx, ny, nz);
            if (!(len > 1e-10)) continue;
            nx /= len; ny /= len; nz /= len;
            const p = write * 9;
            positions[p] = v0[0]; positions[p + 1] = v0[1]; positions[p + 2] = v0[2];
            positions[p + 3] = v1[0]; positions[p + 4] = v1[1]; positions[p + 5] = v1[2];
            positions[p + 6] = v2[0]; positions[p + 7] = v2[1]; positions[p + 8] = v2[2];
            const q = write * 3;
            normals[q] = tri.normal ? tri.normal[0] : nx;
            normals[q + 1] = tri.normal ? tri.normal[1] : ny;
            normals[q + 2] = tri.normal ? tri.normal[2] : nz;
            materialIndices[write] = tri.materialIndex ?? 0;
            write++;
        }
        return {
            count: write,
            positions: positions.subarray(0, write * 9),
            normals: normals.subarray(0, write * 3),
            materialIndices: materialIndices.subarray(0, write),
            matFloat32: new Float32Array(resolvePathTraceMaterial('limestone_ashlar', Boolean(options.clayMode))),
            materialKeys: ['limestone_ashlar'],
        };
    }
    return {
        count: 0,
        positions: new Float32Array(0),
        normals: new Float32Array(0),
        materialIndices: new Uint32Array(0),
        matFloat32: new Float32Array(resolvePathTraceMaterial('limestone_ashlar', false)),
        materialKeys: ['limestone_ashlar'],
    };
}

/**
 * Build a flat-array binned Surface Area Heuristic (SAH) BVH over a triangle soup.
 * Targets < 25 ms for typical 15k-40k triangle Cantus buildings with zero per-node GC churn.
 * Packs flat ArrayBuffers (`bvhBuffer`, `triBuffer`, `matBuffer`) ready for WebGPU StorageBuffer upload.
 *
 * @param {any} input - Tessellation (`tess.buffers`), extracted scene triangles, or array of `{v0, v1, v2}`
 * @param {{ clayMode?: boolean, includeGlass?: boolean, maxLeafTris?: number }} [options]
 */
export function buildSahBvh(input, options = {}) {
    const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const extracted = normalizeTriangleInput(input, options);
    const triCount = extracted.count;
    const maxLeafTris = Math.max(1, Math.min(16, Math.floor(options.maxLeafTris ?? BVH_LEAF_MAX_TRIS)));

    if (triCount === 0) {
        const bvhBuffer = new ArrayBuffer(NODE_STRIDE * 4);
        const triBuffer = new ArrayBuffer(TRI_STRIDE * 4);
        return {
            nodeCount: 0,
            triangleCount: 0,
            leafCount: 0,
            maxDepth: 0,
            buildMs: 0,
            bounds: { low: [0, 0, 0], high: [0, 0, 0] },
            bvhBuffer,
            bvhFloat32: new Float32Array(bvhBuffer),
            bvhUint32: new Uint32Array(bvhBuffer),
            triBuffer,
            triFloat32: new Float32Array(triBuffer),
            matBuffer: extracted.matFloat32.buffer,
            matFloat32: extracted.matFloat32,
            materialKeys: extracted.materialKeys,
        };
    }

    const pos = extracted.positions;
    const nor = extracted.normals;
    const matIdx = extracted.materialIndices;

    // Precompute per-triangle AABBs and centroids in flat SoA arrays for cache-friendly SAH binning
    const tMinX = new Float32Array(triCount);
    const tMinY = new Float32Array(triCount);
    const tMinZ = new Float32Array(triCount);
    const tMaxX = new Float32Array(triCount);
    const tMaxY = new Float32Array(triCount);
    const tMaxZ = new Float32Array(triCount);
    const cX = new Float32Array(triCount);
    const cY = new Float32Array(triCount);
    const cZ = new Float32Array(triCount);
    const triOrder = new Int32Array(triCount);

    for (let i = 0; i < triCount; i++) {
        triOrder[i] = i;
        const p = i * 9;
        const ax = pos[p], ay = pos[p + 1], az = pos[p + 2];
        const bx = pos[p + 3], by = pos[p + 4], bz = pos[p + 5];
        const cx = pos[p + 6], cy = pos[p + 7], cz = pos[p + 8];
        let lx = ax < bx ? ax : bx; if (cx < lx) lx = cx;
        let ly = ay < by ? ay : by; if (cy < ly) ly = cy;
        let lz = az < bz ? az : bz; if (cz < lz) lz = cz;
        let hx = ax > bx ? ax : bx; if (cx > hx) hx = cx;
        let hy = ay > by ? ay : by; if (cy > hy) hy = cy;
        let hz = az > bz ? az : bz; if (cz > hz) hz = cz;
        tMinX[i] = lx - BVH_EPS;
        tMinY[i] = ly - BVH_EPS;
        tMinZ[i] = lz - BVH_EPS;
        tMaxX[i] = hx + BVH_EPS;
        tMaxY[i] = hy + BVH_EPS;
        tMaxZ[i] = hz + BVH_EPS;
        cX[i] = (lx + hx) * 0.5;
        cY[i] = (ly + hy) * 0.5;
        cZ[i] = (lz + hz) * 0.5;
    }

    // Upper bound on node count for a binary tree over triCount primitives is 2 * triCount - 1
    const maxNodes = Math.max(2, triCount * 2);
    const rawBvhBuffer = new ArrayBuffer(maxNodes * NODE_STRIDE * 4);
    const bvhF = new Float32Array(rawBvhBuffer);
    const bvhU = new Uint32Array(rawBvhBuffer);

    // Pre-allocated SAH binning scratch buffers (zero allocations during build)
    const binCount = new Int32Array(BVH_BINS);
    const binMinX = new Float32Array(BVH_BINS);
    const binMinY = new Float32Array(BVH_BINS);
    const binMinZ = new Float32Array(BVH_BINS);
    const binMaxX = new Float32Array(BVH_BINS);
    const binMaxY = new Float32Array(BVH_BINS);
    const binMaxZ = new Float32Array(BVH_BINS);
    const leftArea = new Float32Array(BVH_BINS - 1);
    const leftCount = new Int32Array(BVH_BINS - 1);

    // Iterative build stack: (nodeIdx, start, count, depth)
    const stackNode = new Int32Array(128);
    const stackStart = new Int32Array(128);
    const stackCount = new Int32Array(128);
    const stackDepth = new Int32Array(128);

    let nodeCount = 1;
    let leafCount = 0;
    let maxDepth = 0;
    let sp = 0;

    stackNode[sp] = 0;
    stackStart[sp] = 0;
    stackCount[sp] = triCount;
    stackDepth[sp] = 0;
    sp++;

    while (sp > 0) {
        sp--;
        const nIdx = stackNode[sp];
        const start = stackStart[sp];
        const count = stackCount[sp];
        const depth = stackDepth[sp];
        if (depth > maxDepth) maxDepth = depth;

        // Compute tight node AABB and centroid AABB
        let minX = Infinity, minY = Infinity, minZ = Infinity;
        let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
        let cMinX = Infinity, cMinY = Infinity, cMinZ = Infinity;
        let cMaxX = -Infinity, cMaxY = -Infinity, cMaxZ = -Infinity;

        const end = start + count;
        for (let i = start; i < end; i++) {
            const tid = triOrder[i];
            if (tMinX[tid] < minX) minX = tMinX[tid];
            if (tMinY[tid] < minY) minY = tMinY[tid];
            if (tMinZ[tid] < minZ) minZ = tMinZ[tid];
            if (tMaxX[tid] > maxX) maxX = tMaxX[tid];
            if (tMaxY[tid] > maxY) maxY = tMaxY[tid];
            if (tMaxZ[tid] > maxZ) maxZ = tMaxZ[tid];
            const vx = cX[tid], vy = cY[tid], vz = cZ[tid];
            if (vx < cMinX) cMinX = vx;
            if (vy < cMinY) cMinY = vy;
            if (vz < cMinZ) cMinZ = vz;
            if (vx > cMaxX) cMaxX = vx;
            if (vy > cMaxY) cMaxY = vy;
            if (vz > cMaxZ) cMaxZ = vz;
        }

        const nOff = nIdx * NODE_STRIDE;
        bvhF[nOff] = minX;
        bvhF[nOff + 1] = minY;
        bvhF[nOff + 2] = minZ;
        bvhF[nOff + 4] = maxX;
        bvhF[nOff + 5] = maxY;
        bvhF[nOff + 6] = maxZ;

        if (count <= maxLeafTris || depth >= 56) {
            bvhU[nOff + 3] = start;
            bvhU[nOff + 7] = count;
            leafCount++;
            continue;
        }

        const extX = cMaxX - cMinX;
        const extY = cMaxY - cMinY;
        const extZ = cMaxZ - cMinZ;
        const dxN = maxX - minX;
        const dyN = maxY - minY;
        const dzN = maxZ - minZ;
        const parentArea = Math.max(1e-12, dxN * dyN + dyN * dzN + dzN * dxN);

        let bestAxis = -1;
        let bestSplitPos = 0;
        let bestCost = count; // leaf cost = count * 1.0

        // Evaluate 8-bin SAH: longest centroid axis for large interior nodes (fast O(N log N)),
        // all 3 axes for refined lower nodes (tight architectural framing around piers/openings)
        const primaryAxis = extX >= extY && extX >= extZ ? 0 : extY >= extZ ? 1 : 2;
        const axisStart = count > 64 ? primaryAxis : 0;
        const axisEnd = count > 64 ? primaryAxis + 1 : 3;
        for (let axis = axisStart; axis < axisEnd; axis++) {
            const cMin = axis === 0 ? cMinX : axis === 1 ? cMinY : cMinZ;
            const ext = axis === 0 ? extX : axis === 1 ? extY : extZ;
            if (ext < 1e-6) continue;
            const cArr = axis === 0 ? cX : axis === 1 ? cY : cZ;
            const invExt = BVH_BINS / ext;

            for (let b = 0; b < BVH_BINS; b++) {
                binCount[b] = 0;
                binMinX[b] = Infinity; binMinY[b] = Infinity; binMinZ[b] = Infinity;
                binMaxX[b] = -Infinity; binMaxY[b] = -Infinity; binMaxZ[b] = -Infinity;
            }

            for (let i = start; i < end; i++) {
                const tid = triOrder[i];
                let bi = ((cArr[tid] - cMin) * invExt) | 0;
                if (bi < 0) bi = 0;
                else if (bi >= BVH_BINS) bi = BVH_BINS - 1;
                binCount[bi]++;
                if (tMinX[tid] < binMinX[bi]) binMinX[bi] = tMinX[tid];
                if (tMinY[tid] < binMinY[bi]) binMinY[bi] = tMinY[tid];
                if (tMinZ[tid] < binMinZ[bi]) binMinZ[bi] = tMinZ[tid];
                if (tMaxX[tid] > binMaxX[bi]) binMaxX[bi] = tMaxX[tid];
                if (tMaxY[tid] > binMaxY[bi]) binMaxY[bi] = tMaxY[tid];
                if (tMaxZ[tid] > binMaxZ[bi]) binMaxZ[bi] = tMaxZ[tid];
            }

            // Left-to-right prefix scan
            let lMinX = Infinity, lMinY = Infinity, lMinZ = Infinity;
            let lMaxX = -Infinity, lMaxY = -Infinity, lMaxZ = -Infinity;
            let lCnt = 0;
            for (let b = 0; b < BVH_BINS - 1; b++) {
                if (binCount[b] > 0) {
                    lCnt += binCount[b];
                    if (binMinX[b] < lMinX) lMinX = binMinX[b];
                    if (binMinY[b] < lMinY) lMinY = binMinY[b];
                    if (binMinZ[b] < lMinZ) lMinZ = binMinZ[b];
                    if (binMaxX[b] > lMaxX) lMaxX = binMaxX[b];
                    if (binMaxY[b] > lMaxY) lMaxY = binMaxY[b];
                    if (binMaxZ[b] > lMaxZ) lMaxZ = binMaxZ[b];
                }
                leftCount[b] = lCnt;
                if (lCnt > 0) {
                    const lx = lMaxX - lMinX, ly = lMaxY - lMinY, lz = lMaxZ - lMinZ;
                    leftArea[b] = lx * ly + ly * lz + lz * lx;
                } else {
                    leftArea[b] = 0;
                }
            }

            // Right-to-left suffix scan & SAH evaluation
            let rMinX = Infinity, rMinY = Infinity, rMinZ = Infinity;
            let rMaxX = -Infinity, rMaxY = -Infinity, rMaxZ = -Infinity;
            let rCnt = 0;
            for (let b = BVH_BINS - 1; b >= 1; b--) {
                if (binCount[b] > 0) {
                    rCnt += binCount[b];
                    if (binMinX[b] < rMinX) rMinX = binMinX[b];
                    if (binMinY[b] < rMinY) rMinY = binMinY[b];
                    if (binMinZ[b] < rMinZ) rMinZ = binMinZ[b];
                    if (binMaxX[b] > rMaxX) rMaxX = binMaxX[b];
                    if (binMaxY[b] > rMaxY) rMaxY = binMaxY[b];
                    if (binMaxZ[b] > rMaxZ) rMaxZ = binMaxZ[b];
                }
                const lC = leftCount[b - 1];
                if (lC === 0 || rCnt === 0) continue;
                const rx = rMaxX - rMinX, ry = rMaxY - rMinY, rz = rMaxZ - rMinZ;
                const rArea = rx * ry + ry * rz + rz * rx;
                const cost = 0.5 + (leftArea[b - 1] * lC + rArea * rCnt) / parentArea;
                if (cost < bestCost) {
                    bestCost = cost;
                    bestAxis = axis;
                    bestSplitPos = cMin + (b / BVH_BINS) * ext;
                }
            }
        }

        let mid = start;
        if (bestAxis >= 0) {
            const cArr = bestAxis === 0 ? cX : bestAxis === 1 ? cY : cZ;
            let i = start;
            let j = end - 1;
            while (i <= j) {
                if (cArr[triOrder[i]] < bestSplitPos) {
                    i++;
                } else {
                    const tmp = triOrder[i];
                    triOrder[i] = triOrder[j];
                    triOrder[j] = tmp;
                    j--;
                }
            }
            mid = i;
        }

        // If SAH did not improve or partition collapsed, make leaf when small else median-split
        if (mid === start || mid === end) {
            if (count <= maxLeafTris * 2) {
                bvhU[nOff + 3] = start;
                bvhU[nOff + 7] = count;
                leafCount++;
                continue;
            }
            mid = start + (count >> 1);
        }

        const leftChild = nodeCount;
        const rightChild = nodeCount + 1;
        nodeCount += 2;

        bvhU[nOff + 3] = leftChild;
        bvhU[nOff + 7] = 0; // interior node marker

        // Push right first so left is processed first
        stackNode[sp] = rightChild;
        stackStart[sp] = mid;
        stackCount[sp] = end - mid;
        stackDepth[sp] = depth + 1;
        sp++;

        stackNode[sp] = leftChild;
        stackStart[sp] = start;
        stackCount[sp] = mid - start;
        stackDepth[sp] = depth + 1;
        sp++;
    }

    // Compact BVH buffer to exact nodeCount
    const bvhBuffer = rawBvhBuffer.slice(0, nodeCount * NODE_STRIDE * 4);
    const bvhFloat32 = new Float32Array(bvhBuffer);
    const bvhUint32 = new Uint32Array(bvhBuffer);

    // Pack leaf-ordered triangles for direct contiguous GPU/CPU leaf traversal
    const triBuffer = new ArrayBuffer(triCount * TRI_STRIDE * 4);
    const triFloat32 = new Float32Array(triBuffer);
    for (let i = 0; i < triCount; i++) {
        const tid = triOrder[i];
        const p = tid * 9;
        const ax = pos[p], ay = pos[p + 1], az = pos[p + 2];
        const e1x = pos[p + 3] - ax, e1y = pos[p + 4] - ay, e1z = pos[p + 5] - az;
        const e2x = pos[p + 6] - ax, e2y = pos[p + 7] - ay, e2z = pos[p + 8] - az;
        const cx = e1y * e2z - e1z * e2y;
        const cy = e1z * e2x - e1x * e2z;
        const cz = e1x * e2y - e1y * e2x;
        const area = 0.5 * Math.hypot(cx, cy, cz);
        let nx = cx, ny = cy, nz = cz;
        if (nor && nor.length >= tid * 3 + 3) {
            nx = nor[tid * 3];
            ny = nor[tid * 3 + 1];
            nz = nor[tid * 3 + 2];
        } else {
            const len = Math.hypot(nx, ny, nz) || 1;
            nx /= len; ny /= len; nz /= len;
        }
        const dst = i * TRI_STRIDE;
        triFloat32[dst] = ax;
        triFloat32[dst + 1] = ay;
        triFloat32[dst + 2] = az;
        triFloat32[dst + 3] = matIdx[tid];
        triFloat32[dst + 4] = e1x;
        triFloat32[dst + 5] = e1y;
        triFloat32[dst + 6] = e1z;
        triFloat32[dst + 7] = 0;
        triFloat32[dst + 8] = e2x;
        triFloat32[dst + 9] = e2y;
        triFloat32[dst + 10] = e2z;
        triFloat32[dst + 11] = 0;
        triFloat32[dst + 12] = nx;
        triFloat32[dst + 13] = ny;
        triFloat32[dst + 14] = nz;
        triFloat32[dst + 15] = area;
    }

    const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    return {
        nodeCount,
        triangleCount: triCount,
        leafCount,
        maxDepth,
        buildMs: t1 - t0,
        bounds: {
            low: [bvhFloat32[0], bvhFloat32[1], bvhFloat32[2]],
            high: [bvhFloat32[4], bvhFloat32[5], bvhFloat32[6]],
        },
        bvhBuffer,
        bvhFloat32,
        bvhUint32,
        triBuffer,
        triFloat32,
        matBuffer: extracted.matFloat32.buffer,
        matFloat32: extracted.matFloat32,
        materialKeys: extracted.materialKeys,
    };
}

/**
 * Ray-AABB slab test returning near hit distance >= 0 or Infinity on miss.
 * Mirrors WGSL `intersect_aabb` line-for-line.
 * @param {Float32Array} bvhF
 * @param {number} nOff
 * @param {number} ox
 * @param {number} oy
 * @param {number} oz
 * @param {number} invX
 * @param {number} invY
 * @param {number} invZ
 * @param {number} tMinRay
 * @param {number} tMaxRay
 */
function slabHit(bvhF, nOff, ox, oy, oz, invX, invY, invZ, tMinRay, tMaxRay) {
    const tx1 = (bvhF[nOff] - ox) * invX;
    const tx2 = (bvhF[nOff + 4] - ox) * invX;
    let tmin = tx1 < tx2 ? tx1 : tx2;
    let tmax = tx1 > tx2 ? tx1 : tx2;

    const ty1 = (bvhF[nOff + 1] - oy) * invY;
    const ty2 = (bvhF[nOff + 5] - oy) * invY;
    const tymin = ty1 < ty2 ? ty1 : ty2;
    const tymax = ty1 > ty2 ? ty1 : ty2;
    if (tymin > tmin) tmin = tymin;
    if (tymax < tmax) tmax = tymax;

    const tz1 = (bvhF[nOff + 2] - oz) * invZ;
    const tz2 = (bvhF[nOff + 6] - oz) * invZ;
    const tzmin = tz1 < tz2 ? tz1 : tz2;
    const tzmax = tz1 > tz2 ? tz1 : tz2;
    if (tzmin > tmin) tmin = tzmin;
    if (tzmax < tmax) tmax = tzmax;

    if (tmax >= (tmin > tMinRay ? tmin : tMinRay) && tmin <= tMaxRay) {
        return tmin > 0 ? tmin : 0;
    }
    return Infinity;
}

const TRAV_STACK = new Int32Array(64);

/**
 * Exact deterministic JS ray-BVH intersector matching the WGSL traversal kernel.
 *
 * @param {ReturnType<typeof buildSahBvh>} bvh
 * @param {number[]} origin
 * @param {number[]} dir
 * @param {number} [tMax=1e30]
 * @param {{ tMin?: number, anyHit?: boolean, skipTransparent?: boolean }} [options]
 */
export function intersectBvh(bvh, origin, dir, tMax = 1e30, options = {}) {
    if (!bvh || bvh.nodeCount === 0 || bvh.triangleCount === 0) return null;
    const ox = origin[0], oy = origin[1], oz = origin[2];
    const dx = dir[0], dy = dir[1], dz = dir[2];
    const invX = Math.abs(dx) > 1e-12 ? 1 / dx : (dx < 0 ? -1e12 : 1e12);
    const invY = Math.abs(dy) > 1e-12 ? 1 / dy : (dy < 0 ? -1e12 : 1e12);
    const invZ = Math.abs(dz) > 1e-12 ? 1 / dz : (dz < 0 ? -1e12 : 1e12);

    const tMin = Number.isFinite(options.tMin) ? options.tMin : 1e-5;
    const anyHit = Boolean(options.anyHit);
    const skipTransparent = Boolean(options.skipTransparent);

    const bvhF = bvh.bvhFloat32;
    const bvhU = bvh.bvhUint32;
    const triF = bvh.triFloat32;
    const matF = bvh.matFloat32;

    let bestT = tMax;
    let bestTri = -1;
    let bestU = 0;
    let bestV = 0;

    if (slabHit(bvhF, 0, ox, oy, oz, invX, invY, invZ, tMin, bestT) === Infinity) {
        return null;
    }

    let sp = 0;
    TRAV_STACK[sp++] = 0;

    while (sp > 0) {
        const nodeIdx = TRAV_STACK[--sp];
        const nOff = nodeIdx * NODE_STRIDE;
        const leftOrFirst = bvhU[nOff + 3];
        const triCount = bvhU[nOff + 7];

        if (triCount > 0) {
            const end = leftOrFirst + triCount;
            for (let ti = leftOrFirst; ti < end; ti++) {
                const to = ti * TRI_STRIDE;
                if (skipTransparent) {
                    const mIdx = triF[to + 3] | 0;
                    if (matF[mIdx * MAT_STRIDE + 5] > 0.5) continue;
                }
                const e1x = triF[to + 4], e1y = triF[to + 5], e1z = triF[to + 6];
                const e2x = triF[to + 8], e2y = triF[to + 9], e2z = triF[to + 10];
                const px = dy * e2z - dz * e2y;
                const py = dz * e2x - dx * e2z;
                const pz = dx * e2y - dy * e2x;
                const det = e1x * px + e1y * py + e1z * pz;
                if (Math.abs(det) < 1e-9) continue;
                const invDet = 1 / det;
                const tx = ox - triF[to];
                const ty = oy - triF[to + 1];
                const tz = oz - triF[to + 2];
                const u = (tx * px + ty * py + tz * pz) * invDet;
                if (u < -1e-6 || u > 1 + 1e-6) continue;
                const qx = ty * e1z - tz * e1y;
                const qy = tz * e1x - tx * e1z;
                const qz = tx * e1y - ty * e1x;
                const v = (dx * qx + dy * qy + dz * qz) * invDet;
                if (v < -1e-6 || u + v > 1 + 1e-6) continue;
                const t = (e2x * qx + e2y * qy + e2z * qz) * invDet;
                if (t > tMin && t < bestT) {
                    bestT = t;
                    bestTri = ti;
                    bestU = u;
                    bestV = v;
                    if (anyHit) {
                        const mIdx = triF[to + 3] | 0;
                        return {
                            hit: true,
                            t: bestT,
                            u: bestU,
                            v: bestV,
                            triIndex: bestTri,
                            materialIndex: mIdx,
                            transmission: matF[mIdx * MAT_STRIDE + 5] || 0,
                            point: [ox + dx * bestT, oy + dy * bestT, oz + dz * bestT],
                            normal: [triF[to + 12], triF[to + 13], triF[to + 14]],
                        };
                    }
                }
            }
        } else {
            const left = leftOrFirst;
            const right = leftOrFirst + 1;
            const dL = slabHit(bvhF, left * NODE_STRIDE, ox, oy, oz, invX, invY, invZ, tMin, bestT);
            const dR = slabHit(bvhF, right * NODE_STRIDE, ox, oy, oz, invX, invY, invZ, tMin, bestT);
            if (dL < dR) {
                if (dR < bestT) TRAV_STACK[sp++] = right;
                if (dL < bestT) TRAV_STACK[sp++] = left;
            } else {
                if (dL < bestT) TRAV_STACK[sp++] = left;
                if (dR < bestT) TRAV_STACK[sp++] = right;
            }
        }
    }

    if (bestTri < 0) return null;
    const to = bestTri * TRI_STRIDE;
    const mIdx = triF[to + 3] | 0;
    return {
        hit: true,
        t: bestT,
        u: bestU,
        v: bestV,
        triIndex: bestTri,
        materialIndex: mIdx,
        transmission: matF[mIdx * MAT_STRIDE + 5] || 0,
        point: [ox + dx * bestT, oy + dy * bestT, oz + dz * bestT],
        normal: [triF[to + 12], triF[to + 13], triF[to + 14]],
    };
}

/**
 * Brute-force Möller-Trumbore raycaster over packed BVH triangles (ground truth for tests).
 * @param {ReturnType<typeof buildSahBvh>} bvh
 * @param {number[]} origin
 * @param {number[]} dir
 * @param {number} [tMax=1e30]
 * @param {{ tMin?: number, skipTransparent?: boolean }} [options]
 */
export function intersectBruteForce(bvh, origin, dir, tMax = 1e30, options = {}) {
    if (!bvh || bvh.triangleCount === 0) return null;
    const ox = origin[0], oy = origin[1], oz = origin[2];
    const dx = dir[0], dy = dir[1], dz = dir[2];
    const tMin = Number.isFinite(options.tMin) ? options.tMin : 1e-5;
    const skipTransparent = Boolean(options.skipTransparent);
    const triF = bvh.triFloat32;
    const matF = bvh.matFloat32;

    let bestT = tMax;
    let bestTri = -1;
    let bestU = 0;
    let bestV = 0;

    for (let ti = 0; ti < bvh.triangleCount; ti++) {
        const to = ti * TRI_STRIDE;
        if (skipTransparent) {
            const mIdx = triF[to + 3] | 0;
            if (matF[mIdx * MAT_STRIDE + 5] > 0.5) continue;
        }
        const e1x = triF[to + 4], e1y = triF[to + 5], e1z = triF[to + 6];
        const e2x = triF[to + 8], e2y = triF[to + 9], e2z = triF[to + 10];
        const px = dy * e2z - dz * e2y;
        const py = dz * e2x - dx * e2z;
        const pz = dx * e2y - dy * e2x;
        const det = e1x * px + e1y * py + e1z * pz;
        if (Math.abs(det) < 1e-9) continue;
        const invDet = 1 / det;
        const tx = ox - triF[to];
        const ty = oy - triF[to + 1];
        const tz = oz - triF[to + 2];
        const u = (tx * px + ty * py + tz * pz) * invDet;
        if (u < -1e-6 || u > 1 + 1e-6) continue;
        const qx = ty * e1z - tz * e1y;
        const qy = tz * e1x - tx * e1z;
        const qz = tx * e1y - ty * e1x;
        const v = (dx * qx + dy * qy + dz * qz) * invDet;
        if (v < -1e-6 || u + v > 1 + 1e-6) continue;
        const t = (e2x * qx + e2y * qy + e2z * qz) * invDet;
        if (t > tMin && t < bestT) {
            bestT = t;
            bestTri = ti;
            bestU = u;
            bestV = v;
        }
    }

    if (bestTri < 0) return null;
    const to = bestTri * TRI_STRIDE;
    const mIdx = triF[to + 3] | 0;
    return {
        hit: true,
        t: bestT,
        u: bestU,
        v: bestV,
        triIndex: bestTri,
        materialIndex: mIdx,
        transmission: matF[mIdx * MAT_STRIDE + 5] || 0,
        point: [ox + dx * bestT, oy + dy * bestT, oz + dz * bestT],
        normal: [triF[to + 12], triF[to + 13], triF[to + 14]],
    };
}

/**
 * Complete progressive 3-bounce WGSL compute path tracer shader source.
 * Features:
 *   - Exact flat SAH BVH traversal matching JS `intersectBvh`
 *   - Direct sun NEE with soft angular penumbra & glass transmission
 *   - Cosine-weighted hemisphere diffuse + GGX microfacet specular importance sampling
 *   - Physical Rayleigh/Mie/Ozone Nishita atmospheric sky + CIE overcast sky blend
 *   - Float RGBA ping-pong accumulation + ACES Filmic tonemapping to RGBA8 output
 */
export function buildPathTracerWgsl() {
    return /* wgsl */ `
struct TraceParams {
    dims: vec4<u32>,        // x=width, y=height, z=sampleIndex, w=maxSamples
    flags: vec4<u32>,       // x=maxBounces, y=nodeCount, z=triCount, w=overcastFlag
    camPos: vec4<f32>,      // xyz=pos, w=tanHalfFov
    camRight: vec4<f32>,    // xyz=right, w=aspect
    camUp: vec4<f32>,       // xyz=up, w=exposure
    camForward: vec4<f32>,  // xyz=forward, w=sunIntensity
    sunDir: vec4<f32>,      // xyz=sunDir, w=turbidity
    sunColor: vec4<f32>,    // xyz=sunColor, w=clayFlag
};

struct BvhNode {
    bmin: vec3<f32>,
    left_or_first: u32,
    bmax: vec3<f32>,
    tri_count: u32,
};

struct Triangle {
    v0_mat: vec4<f32>,
    e1_pad: vec4<f32>,
    e2_pad: vec4<f32>,
    n_area: vec4<f32>,
};

struct Material {
    albedo_roughness: vec4<f32>,
    props: vec4<f32>,
};

struct Hit {
    t: f32,
    tri: u32,
    mat: u32,
    hit: u32,
    normal: vec3<f32>,
};

@group(0) @binding(0) var<uniform> params : TraceParams;
@group(0) @binding(1) var<storage, read> bvhNodes : array<BvhNode>;
@group(0) @binding(2) var<storage, read> triangles : array<Triangle>;
@group(0) @binding(3) var<storage, read> materials : array<Material>;
@group(0) @binding(4) var<storage, read> accumIn : array<vec4<f32>>;
@group(0) @binding(5) var<storage, read_write> accumOut : array<vec4<f32>>;
@group(0) @binding(6) var<storage, read_write> outputPixels : array<u32>;

const PI : f32 = 3.14159265359;
const EARTH_R : f32 = 6360000.0;
const ATMO_R : f32 = 6420000.0;
const H_R : f32 = 7994.0;
const H_M : f32 = 1200.0;
const BETA_R : vec3<f32> = vec3<f32>(5.802e-6, 13.558e-6, 33.1e-6);
const BETA_O : vec3<f32> = vec3<f32>(0.65e-6, 1.881e-6, 0.085e-6);

fn pcg_next(state: ptr<function, u32>) -> u32 {
    let old = *state;
    *state = old * 747796405u + 2891336453u;
    let word = ((old >> ((old >> 28u) + 4u)) ^ old) * 277803737u;
    return (word >> 22u) ^ word;
}

fn rand_f32(state: ptr<function, u32>) -> f32 {
    return f32(pcg_next(state)) * (1.0 / 4294967296.0);
}

fn ray_sphere_exit(p: vec3<f32>, d: vec3<f32>, radius: f32) -> f32 {
    let b = dot(p, d);
    let c = dot(p, p) - radius * radius;
    let disc = b * b - c;
    if (disc <= 0.0) { return 0.0; }
    return max(0.0, -b + sqrt(disc));
}

fn eval_nishita_sky(dir: vec3<f32>, sun_dir: vec3<f32>, overcast: u32, turbidity: f32) -> vec3<f32> {
    if (dir.y < 0.0) {
        let g = vec3<f32>(0.34, 0.31, 0.27) * (0.28 + 0.52 * clamp(sun_dir.y, 0.02, 1.0));
        return g;
    }
    let v = normalize(vec3<f32>(dir.x, max(0.004, dir.y), dir.z));
    let s = normalize(vec3<f32>(sun_dir.x, max(0.015, sun_dir.y), sun_dir.z));
    let mu = clamp(dot(v, s), -1.0, 1.0);
    let phase_r = (3.0 / (16.0 * PI)) * (1.0 + mu * mu);
    let g = 0.76;
    let g2 = g * g;
    let phase_m = (3.0 * (1.0 - g2)) / (8.0 * PI * (2.0 + g2)) * ((1.0 + mu * mu) / pow(max(1e-4, 1.0 + g2 - 2.0 * g * mu), 1.5));
    let beta_m = 21.0e-6 * (turbidity / 2.2);

    let o = vec3<f32>(0.0, EARTH_R + 1.0, 0.0);
    let view_dist = ray_sphere_exit(o, v, ATMO_R);
    let step_len = view_dist * 0.16666667;
    var sum_r = vec3<f32>(0.0);
    var sum_m = vec3<f32>(0.0);
    var od_r = 0.0;
    var od_m = 0.0;
    var od_o = 0.0;

    for (var i = 0u; i < 6u; i = i + 1u) {
        let t = (f32(i) + 0.5) * step_len;
        let p = o + v * t;
        let h = max(0.0, length(p) - EARTH_R);
        let dr = exp(-h / H_R) * step_len;
        let dm = exp(-h / H_M) * step_len;
        let do3 = max(0.0, 1.0 - abs(h - 25000.0) / 15000.0) * step_len;
        od_r = od_r + dr * 0.5;
        od_m = od_m + dm * 0.5;
        od_o = od_o + do3 * 0.5;

        let s_dist = ray_sphere_exit(p, s, ATMO_R);
        let s_step = s_dist * 0.25;
        var sod_r = 0.0;
        var sod_m = 0.0;
        var sod_o = 0.0;
        for (var j = 0u; j < 4u; j = j + 1u) {
            let q = p + s * ((f32(j) + 0.5) * s_step);
            let qh = max(0.0, length(q) - EARTH_R);
            sod_r = sod_r + exp(-qh / H_R) * s_step;
            sod_m = sod_m + exp(-qh / H_M) * s_step;
            sod_o = sod_o + max(0.0, 1.0 - abs(qh - 25000.0) / 15000.0) * s_step;
        }
        let att = exp(-(BETA_R * (od_r + sod_r) + vec3<f32>(1.11 * beta_m * (od_m + sod_m)) + BETA_O * (od_o + sod_o)));
        sum_r = sum_r + dr * att;
        sum_m = sum_m + dm * att;
        od_r = od_r + dr * 0.5;
        od_m = od_m + dm * 0.5;
        od_o = od_o + do3 * 0.5;
    }

    let elev_vis = clamp((sun_dir.y + 0.08) / 1.08, 0.04, 1.0);
    var col = 14.0 * (sum_r * BETA_R * phase_r + sum_m * beta_m * phase_m) + vec3<f32>(0.032, 0.038, 0.050) * elev_vis;
    if (overcast != 0u) {
        let cie = (1.0 + 2.0 * clamp(dir.y, 0.0, 1.0)) * 0.33333333;
        col = vec3<f32>(0.93, 0.97, 1.03) * (0.95 * (0.45 + 0.55 * elev_vis) * cie);
    }
    return max(col, vec3<f32>(0.0));
}

fn intersect_aabb(bmin: vec3<f32>, bmax: vec3<f32>, ro: vec3<f32>, inv_d: vec3<f32>, t_min_r: f32, t_max_r: f32) -> f32 {
    let t0 = (bmin - ro) * inv_d;
    let t1 = (bmax - ro) * inv_d;
    let tmin_v = min(t0, t1);
    let tmax_v = max(t0, t1);
    let tmin = max(max(tmin_v.x, tmin_v.y), tmin_v.z);
    let tmax = min(min(tmax_v.x, tmax_v.y), tmax_v.z);
    if (tmax >= max(tmin, t_min_r) && tmin <= t_max_r) {
        return max(tmin, 0.0);
    }
    return 1e30;
}

fn trace_bvh(ro: vec3<f32>, rd: vec3<f32>, t_max_in: f32, skip_glass: bool) -> Hit {
    var best : Hit;
    best.t = t_max_in;
    best.tri = 0u;
    best.mat = 0u;
    best.hit = 0u;
    best.normal = vec3<f32>(0.0, 1.0, 0.0);

    if (params.flags.y == 0u || params.flags.z == 0u) { return best; }
    let inv_d = vec3<f32>(
        select(select(1e12, -1e12, rd.x < 0.0), 1.0 / rd.x, abs(rd.x) > 1e-12),
        select(select(1e12, -1e12, rd.y < 0.0), 1.0 / rd.y, abs(rd.y) > 1e-12),
        select(select(1e12, -1e12, rd.z < 0.0), 1.0 / rd.z, abs(rd.z) > 1e-12),
    );
    let root = bvhNodes[0];
    if (intersect_aabb(root.bmin, root.bmax, ro, inv_d, 1e-4, best.t) >= 1e29) { return best; }

    var stack : array<u32, 64>;
    var sp : u32 = 1u;
    stack[0] = 0u;

    while (sp > 0u) {
        sp = sp - 1u;
        let node = bvhNodes[stack[sp]];
        if (node.tri_count > 0u) {
            let start = node.left_or_first;
            let end = start + node.tri_count;
            for (var ti = start; ti < end; ti = ti + 1u) {
                let tri = triangles[ti];
                let m_idx = u32(tri.v0_mat.w);
                if (skip_glass && materials[m_idx].props.y > 0.5) { continue; }
                let e1 = tri.e1_pad.xyz;
                let e2 = tri.e2_pad.xyz;
                let p = cross(rd, e2);
                let det = dot(e1, p);
                if (abs(det) < 1e-9) { continue; }
                let inv_det = 1.0 / det;
                let tvec = ro - tri.v0_mat.xyz;
                let u = dot(tvec, p) * inv_det;
                if (u < -1e-6 || u > 1.0 + 1e-6) { continue; }
                let q = cross(tvec, e1);
                let v = dot(rd, q) * inv_det;
                if (v < -1e-6 || u + v > 1.0 + 1e-6) { continue; }
                let t = dot(e2, q) * inv_det;
                if (t > 1e-4 && t < best.t) {
                    best.t = t;
                    best.tri = ti;
                    best.mat = m_idx;
                    best.hit = 1u;
                    best.normal = tri.n_area.xyz;
                }
            }
        } else {
            let left = node.left_or_first;
            let right = left + 1u;
            let dl = intersect_aabb(bvhNodes[left].bmin, bvhNodes[left].bmax, ro, inv_d, 1e-4, best.t);
            let dr = intersect_aabb(bvhNodes[right].bmin, bvhNodes[right].bmax, ro, inv_d, 1e-4, best.t);
            if (dl < dr) {
                if (dr < best.t && sp < 63u) { stack[sp] = right; sp = sp + 1u; }
                if (dl < best.t && sp < 63u) { stack[sp] = left; sp = sp + 1u; }
            } else {
                if (dl < best.t && sp < 63u) { stack[sp] = left; sp = sp + 1u; }
                if (dr < best.t && sp < 63u) { stack[sp] = right; sp = sp + 1u; }
            }
        }
    }
    return best;
}

fn make_onb(n: vec3<f32>) -> mat3x3<f32> {
    let s = select(-1.0, 1.0, n.z >= 0.0);
    let a = -1.0 / (s + n.z);
    let b = n.x * n.y * a;
    let t = vec3<f32>(1.0 + s * n.x * n.x * a, s * b, -s * n.x);
    let bit = vec3<f32>(b, s + n.y * n.y * a, -n.y);
    return mat3x3<f32>(t, bit, n);
}

fn sample_cosine_hemi(n: vec3<f32>, u1: f32, u2: f32) -> vec3<f32> {
    let r = sqrt(u1);
    let phi = 2.0 * PI * u2;
    let local = vec3<f32>(r * cos(phi), r * sin(phi), sqrt(max(0.0, 1.0 - u1)));
    return normalize(make_onb(n) * local);
}

fn sample_ggx(n: vec3<f32>, rough: f32, u1: f32, u2: f32) -> vec3<f32> {
    let a = max(0.02, rough * rough);
    let a2 = a * a;
    let phi = 2.0 * PI * u1;
    let cos_t = sqrt((1.0 - u2) / (1.0 + (a2 - 1.0) * u2));
    let sin_t = sqrt(max(0.0, 1.0 - cos_t * cos_t));
    let h_local = vec3<f32>(sin_t * cos(phi), sin_t * sin(phi), cos_t);
    return normalize(make_onb(n) * h_local);
}

fn fresnel_schlick(cos_t: f32, f0: vec3<f32>) -> vec3<f32> {
    return f0 + (vec3<f32>(1.0) - f0) * pow(clamp(1.0 - cos_t, 0.0, 1.0), 5.0);
}

fn aces_tonemap(x: vec3<f32>) -> vec3<f32> {
    let a = 2.51;
    let b = 0.03;
    let c = 2.43;
    let d = 0.59;
    let e = 0.14;
    return clamp((x * (a * x + b)) / (x * (c * x + d) + e), vec3<f32>(0.0), vec3<f32>(1.0));
}

fn linear_to_srgb(c: vec3<f32>) -> vec3<f32> {
    let lo = c * 12.92;
    let hi = 1.055 * pow(max(c, vec3<f32>(1e-6)), vec3<f32>(1.0 / 2.4)) - 0.055;
    return select(hi, lo, c <= vec3<f32>(0.0031308));
}

@compute @workgroup_size(8, 8, 1)
fn main(@builtin(global_invocation_id) gid : vec3<u32>) {
    let width = params.dims.x;
    let height = params.dims.y;
    if (gid.x >= width || gid.y >= height) { return; }

    let sample_idx = params.dims.z;
    let max_bounces = params.flags.x;
    let overcast = params.flags.w;
    let pixel_idx = gid.y * width + gid.x;

    var rng : u32 = pixel_idx * 1973u + sample_idx * 9277u + 26699u;
    let jx = rand_f32(&rng);
    let jy = rand_f32(&rng);

    let ndc_x = ((f32(gid.x) + jx) / f32(width)) * 2.0 - 1.0;
    let ndc_y = 1.0 - ((f32(gid.y) + jy) / f32(height)) * 2.0;

    let tan_half = params.camPos.w;
    let aspect = params.camRight.w;
    var ro = params.camPos.xyz;
    var rd = normalize(
        params.camForward.xyz +
        params.camRight.xyz * (ndc_x * aspect * tan_half) +
        params.camUp.xyz * (ndc_y * tan_half)
    );

    let sun_dir = normalize(params.sunDir.xyz);
    let turbidity = params.sunDir.w;
    let sun_intensity = params.camForward.w;
    let sun_col = params.sunColor.xyz;

    var throughput = vec3<f32>(1.0);
    var radiance = vec3<f32>(0.0);
    var glass_hops : u32 = 0u;

    for (var bounce = 0u; bounce <= max_bounces; bounce = bounce + 1u) {
        let h = trace_bvh(ro, rd, 1e20, false);
        if (h.hit == 0u) {
            radiance = radiance + throughput * eval_nishita_sky(rd, sun_dir, overcast, turbidity);
            break;
        }

        let mat = materials[h.mat];
        let albedo = mat.albedo_roughness.xyz;
        let rough = mat.albedo_roughness.w;
        let metal = mat.props.x;
        let transmission = mat.props.y;

        var n = h.normal;
        if (dot(n, rd) > 0.0) { n = -n; }
        let hit_p = ro + rd * h.t;

        // Clear architectural glazing pass-through / Fresnel reflection
        if (transmission > 0.5 && glass_hops < 3u) {
            let cos_i = clamp(dot(-rd, n), 0.0, 1.0);
            let fres = 0.04 + 0.96 * pow(1.0 - cos_i, 5.0);
            if (rand_f32(&rng) < fres) {
                ro = hit_p + n * 1e-3;
                rd = reflect(rd, n);
            } else {
                throughput = throughput * mix(vec3<f32>(1.0), albedo, 0.14);
                ro = hit_p - n * 1e-3;
            }
            glass_hops = glass_hops + 1u;
            continue;
        }

        // Direct Sun NEE (with soft 0.53 deg solar disc jitter & shadow ray skipping clear glazing)
        if (overcast == 0u && sun_dir.y > 0.01) {
            let sun_onb = make_onb(sun_dir);
            let sr = 0.00465 * sqrt(rand_f32(&rng));
            let sphi = 2.0 * PI * rand_f32(&rng);
            let s_dir = normalize(sun_onb * vec3<f32>(sr * cos(sphi), sr * sin(sphi), 1.0));
            let ndotl = dot(n, s_dir);
            if (ndotl > 0.0) {
                let sh = trace_bvh(hit_p + n * 1.5e-3, s_dir, 1e20, true);
                if (sh.hit == 0u) {
                    let f0 = mix(vec3<f32>(0.04), albedo, metal);
                    let half_v = normalize(s_dir - rd);
                    let ndotv = max(0.001, dot(n, -rd));
                    let ndoth = max(0.0, dot(n, half_v));
                    let vdoth = max(0.0, dot(-rd, half_v));
                    let f = fresnel_schlick(vdoth, f0);
                    let a = max(0.04, rough * rough);
                    let a2 = a * a;
                    let denom = ndoth * ndoth * (a2 - 1.0) + 1.0;
                    let d_ggx = a2 / (PI * denom * denom);
                    let k = (rough + 1.0) * (rough + 1.0) * 0.125;
                    let g1 = ndotv / (ndotv * (1.0 - k) + k);
                    let g2 = ndotl / (ndotl * (1.0 - k) + k);
                    let spec = (d_ggx * g1 * g2 * f) / max(0.001, 4.0 * ndotv * ndotl);
                    let diff = (vec3<f32>(1.0) - f) * (1.0 - metal) * albedo * (1.0 / PI);
                    radiance = radiance + throughput * (diff + spec) * sun_col * sun_intensity * ndotl;
                }
            }
        }

        if (bounce == max_bounces) { break; }

        // Importance sample GGX specular vs cosine-weighted hemisphere diffuse
        let f0 = mix(vec3<f32>(0.04), albedo, metal);
        let ndotv = max(0.001, dot(n, -rd));
        let fres = fresnel_schlick(ndotv, f0);
        let spec_prob = clamp(mix(max(fres.x, max(fres.y, fres.z)), 0.85, metal), 0.05, 0.95);

        let u1 = rand_f32(&rng);
        let u2 = rand_f32(&rng);
        if (rand_f32(&rng) < spec_prob) {
            let h_vec = sample_ggx(n, rough, u1, u2);
            let next_d = reflect(rd, h_vec);
            if (dot(next_d, n) <= 0.0) { break; }
            let vdoth = max(0.001, dot(-rd, h_vec));
            let f_s = fresnel_schlick(vdoth, f0);
            throughput = throughput * (f_s / spec_prob);
            ro = hit_p + n * 1.5e-3;
            rd = next_d;
        } else {
            let next_d = sample_cosine_hemi(n, u1, u2);
            throughput = throughput * (albedo * (1.0 - metal) / max(0.05, 1.0 - spec_prob));
            ro = hit_p + n * 1.5e-3;
            rd = next_d;
        }
    }

    radiance = min(max(radiance, vec3<f32>(0.0)), vec3<f32>(12.0));

    var prev = vec4<f32>(0.0);
    if (sample_idx > 0u) {
        prev = accumIn[pixel_idx];
    }
    let next_acc = (prev * f32(sample_idx) + vec4<f32>(radiance, 1.0)) / f32(sample_idx + 1u);
    accumOut[pixel_idx] = next_acc;

    let mapped = linear_to_srgb(aces_tonemap(next_acc.rgb * params.camUp.w));
    let r8 = u32(clamp(mapped.r * 255.0 + 0.5, 0.0, 255.0));
    let g8 = u32(clamp(mapped.g * 255.0 + 0.5, 0.0, 255.0));
    let b8 = u32(clamp(mapped.b * 255.0 + 0.5, 0.0, 255.0));
    outputPixels[pixel_idx] = r8 | (g8 << 8u) | (b8 << 16u) | (255u << 24u);
}
`;
}

/**
 * Validate structural integrity of the WGSL path tracer shader (entry point, workgroup size, bindings, structs).
 * @param {string} [wgsl]
 */
export function validatePathTracerWgsl(wgsl = buildPathTracerWgsl()) {
    const errors = [];
    if (typeof wgsl !== 'string' || wgsl.length < 200) {
        return { ok: false, errors: ['Empty WGSL shader source'] };
    }
    const requiredTokens = [
        'struct TraceParams',
        'struct BvhNode',
        'struct Triangle',
        'struct Material',
        '@group(0) @binding(0)',
        '@group(0) @binding(1)',
        '@group(0) @binding(2)',
        '@group(0) @binding(3)',
        '@group(0) @binding(4)',
        '@group(0) @binding(5)',
        '@group(0) @binding(6)',
        '@compute @workgroup_size(8, 8, 1)',
        'fn main(',
        'eval_nishita_sky',
        'trace_bvh',
        'sample_ggx',
        'sample_cosine_hemi',
    ];
    for (const tok of requiredTokens) {
        if (!wgsl.includes(tok)) errors.push(`Missing WGSL token: ${tok}`);
    }
    let depth = 0;
    for (let i = 0; i < wgsl.length; i++) {
        if (wgsl[i] === '{') depth++;
        else if (wgsl[i] === '}') depth--;
        if (depth < 0) {
            errors.push('Unbalanced closing brace in WGSL');
            break;
        }
    }
    if (depth !== 0) errors.push(`Unbalanced braces in WGSL (depth=${depth})`);
    return { ok: errors.length === 0, errors };
}

/**
 * Pack TraceParams uniform buffer (128 bytes = 8 x vec4).
 * @param {any} spec
 * @param {number} sampleIndex
 */
function packTraceParams(spec, sampleIndex) {
    const buf = new ArrayBuffer(UNIFORM_BYTES);
    const u32 = new Uint32Array(buf);
    const f32 = new Float32Array(buf);

    u32[0] = spec.width;
    u32[1] = spec.height;
    u32[2] = sampleIndex;
    u32[3] = spec.maxSamples;

    u32[4] = spec.maxBounces;
    u32[5] = spec.nodeCount;
    u32[6] = spec.triCount;
    u32[7] = spec.overcast ? 1 : 0;

    f32[8] = spec.cameraPos[0];
    f32[9] = spec.cameraPos[1];
    f32[10] = spec.cameraPos[2];
    f32[11] = spec.tanHalfFov;

    f32[12] = spec.cameraRight[0];
    f32[13] = spec.cameraRight[1];
    f32[14] = spec.cameraRight[2];
    f32[15] = spec.aspect;

    f32[16] = spec.cameraUp[0];
    f32[17] = spec.cameraUp[1];
    f32[18] = spec.cameraUp[2];
    f32[19] = spec.exposure;

    f32[20] = spec.cameraForward[0];
    f32[21] = spec.cameraForward[1];
    f32[22] = spec.cameraForward[2];
    f32[23] = spec.sunIntensity;

    f32[24] = spec.sunDir[0];
    f32[25] = spec.sunDir[1];
    f32[26] = spec.sunDir[2];
    f32[27] = spec.turbidity;

    f32[28] = spec.sunColor[0];
    f32[29] = spec.sunColor[1];
    f32[30] = spec.sunColor[2];
    f32[31] = spec.clayMode ? 1 : 0;

    return buf;
}

/**
 * Create a progressive WebGPU compute path tracer session over a raw `GPUDevice`.
 * Accumulates into a float RGBA ping-pong storage buffer up to `maxSamples` (default 128).
 * Call `dispose()` on completion or cancel to immediately destroy every GPU buffer.
 *
 * @param {any} device - Native WebGPU GPUDevice (`renderer.backend.device`)
 * @param {ReturnType<typeof buildSahBvh>} bvh
 * @param {{ position: number[], right: number[], up: number[], forward: number[], fovDeg?: number, aspect?: number }} cameraSpec
 * @param {{ width?: number, height?: number, maxSamples?: number, maxBounces?: number, sunDir?: number[], sunColor?: number[], sunIntensity?: number, overcast?: boolean, turbidity?: number, exposure?: number, clayMode?: boolean }} [options]
 */
export function createPathTracerSession(device, bvh, cameraSpec, options = {}) {
    if (
        !device ||
        typeof device.createBuffer !== 'function' ||
        typeof device.createShaderModule !== 'function' ||
        typeof device.createComputePipeline !== 'function' ||
        typeof device.createBindGroup !== 'function' ||
        typeof device.createCommandEncoder !== 'function'
    ) {
        throw Error('createPathTracerSession requires a native WebGPU GPUDevice.');
    }

    const width = Math.max(16, Math.floor(options.width ?? 1280));
    const height = Math.max(16, Math.floor(options.height ?? 720));
    const maxSamples = Math.max(1, Math.min(512, Math.floor(options.maxSamples ?? PATH_TRACER_MAX_SAMPLES)));
    const maxBounces = Math.max(1, Math.min(6, Math.floor(options.maxBounces ?? PATH_TRACER_BOUNCES)));
    const pixelCount = width * height;

    const fovRad = ((Number.isFinite(cameraSpec?.fovDeg) ? cameraSpec.fovDeg : 58) * Math.PI) / 180;
    const spec = {
        width,
        height,
        maxSamples,
        maxBounces,
        nodeCount: bvh?.nodeCount ?? 0,
        triCount: bvh?.triangleCount ?? 0,
        cameraPos: cameraSpec?.position || [0, 1.6, 10],
        cameraRight: cameraSpec?.right || [1, 0, 0],
        cameraUp: cameraSpec?.up || [0, 1, 0],
        cameraForward: cameraSpec?.forward || [0, 0, -1],
        tanHalfFov: Math.tan(fovRad * 0.5),
        aspect: Number.isFinite(cameraSpec?.aspect) ? cameraSpec.aspect : width / height,
        sunDir: options.sunDir || [0.83, 0.53, 0.176],
        sunColor: options.sunColor || [1.0, 0.93, 0.80],
        sunIntensity: Number.isFinite(options.sunIntensity) ? options.sunIntensity : 2.85,
        overcast: Boolean(options.overcast),
        turbidity: Number.isFinite(options.turbidity) ? options.turbidity : 2.2,
        exposure: Number.isFinite(options.exposure) ? options.exposure : 1.08,
        clayMode: Boolean(options.clayMode),
    };

    /** @type {any[]} */
    const allocatedBuffers = [];
    const makeBuf = (size, usage, label) => {
        const aligned = Math.max(16, Math.ceil(size / 16) * 16);
        const buf = device.createBuffer({ size: aligned, usage, label });
        allocatedBuffers.push(buf);
        return buf;
    };

    const wgsl = buildPathTracerWgsl();
    const shaderModule = device.createShaderModule({ code: wgsl, label: 'cantus-path-tracer-wgsl' });
    const pipeline = device.createComputePipeline({
        label: 'cantus-path-tracer-pipeline',
        layout: 'auto',
        compute: { module: shaderModule, entryPoint: 'main' },
    });

    const uniformBuffer = makeBuf(UNIFORM_BYTES, GPU_BUFFER_USAGE.UNIFORM | GPU_BUFFER_USAGE.COPY_DST, 'pt-uniforms');
    const bvhGpuBuf = makeBuf(Math.max(32, bvh.bvhBuffer.byteLength), GPU_BUFFER_USAGE.STORAGE | GPU_BUFFER_USAGE.COPY_DST, 'pt-bvh');
    const triGpuBuf = makeBuf(Math.max(64, bvh.triBuffer.byteLength), GPU_BUFFER_USAGE.STORAGE | GPU_BUFFER_USAGE.COPY_DST, 'pt-tris');
    const matGpuBuf = makeBuf(Math.max(32, bvh.matBuffer.byteLength), GPU_BUFFER_USAGE.STORAGE | GPU_BUFFER_USAGE.COPY_DST, 'pt-mats');

    const accumBytes = pixelCount * 16; // vec4<f32> per pixel
    const accumA = makeBuf(accumBytes, GPU_BUFFER_USAGE.STORAGE, 'pt-accum-a');
    const accumB = makeBuf(accumBytes, GPU_BUFFER_USAGE.STORAGE, 'pt-accum-b');
    const outputBytes = pixelCount * 4; // packed u32 RGBA8 per pixel
    const outputBuffer = makeBuf(outputBytes, GPU_BUFFER_USAGE.STORAGE | GPU_BUFFER_USAGE.COPY_SRC, 'pt-output');
    const readbackBuffer = makeBuf(outputBytes, GPU_BUFFER_USAGE.COPY_DST | GPU_BUFFER_USAGE.MAP_READ, 'pt-readback');

    device.queue.writeBuffer(bvhGpuBuf, 0, bvh.bvhBuffer);
    device.queue.writeBuffer(triGpuBuf, 0, bvh.triBuffer);
    device.queue.writeBuffer(matGpuBuf, 0, bvh.matBuffer);

    const layout = pipeline.getBindGroupLayout(0);
    const makeBindGroup = (inBuf, outBuf, label) =>
        device.createBindGroup({
            label,
            layout,
            entries: [
                { binding: 0, resource: { buffer: uniformBuffer } },
                { binding: 1, resource: { buffer: bvhGpuBuf } },
                { binding: 2, resource: { buffer: triGpuBuf } },
                { binding: 3, resource: { buffer: matGpuBuf } },
                { binding: 4, resource: { buffer: inBuf } },
                { binding: 5, resource: { buffer: outBuf } },
                { binding: 6, resource: { buffer: outputBuffer } },
            ],
        });

    // Ping-pong bind groups: even samples read accumA -> write accumB; odd samples read accumB -> write accumA
    const bindGroups = [
        makeBindGroup(accumA, accumB, 'pt-bg-ping'),
        makeBindGroup(accumB, accumA, 'pt-bg-pong'),
    ];

    const wgX = Math.ceil(width / PATH_TRACER_WORKGROUP[0]);
    const wgY = Math.ceil(height / PATH_TRACER_WORKGROUP[1]);

    let sampleCount = 0;
    let disposed = false;
    let cancelled = false;
    let disposedBufferCount = 0;

    return {
        width,
        height,
        maxSamples,
        maxBounces,
        wgsl,
        get sampleCount() { return sampleCount; },
        get progress() { return sampleCount / maxSamples; },
        get done() { return sampleCount >= maxSamples; },
        get cancelled() { return cancelled; },
        get disposed() { return disposed; },
        get bufferCount() { return allocatedBuffers.length; },
        get disposedBufferCount() { return disposedBufferCount; },

        step(samplesPerStep = 1) {
            if (disposed || cancelled || sampleCount >= maxSamples) return sampleCount;
            const n = Math.max(1, Math.min(maxSamples - sampleCount, Math.floor(samplesPerStep)));
            for (let s = 0; s < n; s++) {
                const bg = bindGroups[sampleCount & 1];
                device.queue.writeBuffer(uniformBuffer, 0, packTraceParams(spec, sampleCount));
                const encoder = device.createCommandEncoder();
                const pass = encoder.beginComputePass();
                pass.setPipeline(pipeline);
                pass.setBindGroup(0, bg);
                pass.dispatchWorkgroups(wgX, wgY, 1);
                pass.end();
                device.queue.submit([encoder.finish()]);
                sampleCount++;
            }
            return sampleCount;
        },

        async readPixels() {
            if (disposed) throw Error('Path tracer session is already disposed.');
            const encoder = device.createCommandEncoder();
            encoder.copyBufferToBuffer(outputBuffer, 0, readbackBuffer, 0, outputBytes);
            device.queue.submit([encoder.finish()]);
            await readbackBuffer.mapAsync(GPU_MAP_MODE_READ);
            try {
                const mapped = readbackBuffer.getMappedRange(0, outputBytes);
                return new Uint8ClampedArray(mapped.slice(0));
            } finally {
                readbackBuffer.unmap();
            }
        },

        cancel() {
            cancelled = true;
            this.dispose();
        },

        dispose() {
            if (disposed) return;
            disposed = true;
            for (const buf of allocatedBuffers) {
                if (buf && typeof buf.destroy === 'function') {
                    buf.destroy();
                    disposedBufferCount++;
                }
            }
        },
    };
}
