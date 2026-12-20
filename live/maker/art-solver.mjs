// @ts-check
// Compact Acoustic Radiance Transfer (ART) steady-state energy solver over an
// architectural patch graph (N <= 256 patches) with analytical regularized
// form factors, strict area reciprocity (A_i * F_ij = A_j * F_ji), guaranteed
// energy conservation (sum_j F_ij <= 1, absorbed <= injected), and sparse CSR
// export reusable by Phase 3A's optical Patch Radiosity solver.

import { getMaterialAcoustics, locateAcousticCell } from './acoustics.mjs';

export const ART_MAX_PATCHES = 256;
const SPEED_OF_SOUND = 343;
const PI = Math.PI;
const EPS = 1e-6;

/** @type {WeakMap<object, any>} */
const GRAPH_CACHE = new WeakMap();

/**
 * @param {number} v
 * @param {number} lo
 * @param {number} hi
 */
function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
}

/**
 * @param {number[]} a
 * @param {number[]} b
 */
function dot3(a, b) {
    return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

/**
 * Extract solid AABB occluders from model elements (excluding glazing & non-blocking site elements).
 * @param {any} model
 */
function collectArtBlockers(model) {
    /** @type {Array<{ id: string, low: number[], high: number[] }>} */
    const boxes = [];
    for (const el of model?.elements || []) {
        if (!el || el.acousticRole === 'none' || el.kind === 'glazing') continue;
        if (Number.isFinite(el.openFraction) && el.openFraction >= 0.5) continue;
        const low = el.bounds?.low;
        const high = el.bounds?.high;
        if (Array.isArray(low) && Array.isArray(high)) {
            boxes.push({ id: el.id, low, high });
        } else if (Array.isArray(el.solid?.origin) && Array.isArray(el.solid?.size)) {
            const [cx, y0, cz] = el.solid.origin;
            const [dx, dy, dz] = el.solid.size;
            boxes.push({
                id: el.id,
                low: [cx - dx * 0.5, y0, cz - dz * 0.5],
                high: [cx + dx * 0.5, y0 + dy, cz + dz * 0.5],
            });
        }
    }
    return boxes;
}

/**
 * Segment vs AABB intersection test on t in (tMin, tMax).
 * @param {number[]} a
 * @param {number[]} d
 * @param {number[]} low
 * @param {number[]} high
 */
function segmentHitsBox(a, d, low, high) {
    let lo = 0.015;
    let hi = 0.985;
    for (let i = 0; i < 3; i++) {
        if (Math.abs(d[i]) < 1e-10) {
            if (a[i] < low[i] - EPS || a[i] > high[i] + EPS) return false;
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
        if (hi < lo) return false;
    }
    return hi - lo > 1e-4;
}

/**
 * @param {number[]} pA
 * @param {number[]} pB
 * @param {Array<{ id: string, low: number[], high: number[] }>} blockers
 * @param {string | null} skipA
 * @param {string | null} skipB
 */
function isVisibleBetween(pA, pB, blockers, skipA, skipB) {
    const d = [pB[0] - pA[0], pB[1] - pA[1], pB[2] - pA[2]];
    const len2 = d[0] * d[0] + d[1] * d[1] + d[2] * d[2];
    if (len2 < 1e-8) return true;
    for (let k = 0; k < blockers.length; k++) {
        const box = blockers[k];
        if (box.id === skipA || box.id === skipB) continue;
        if (segmentHitsBox(pA, d, box.low, box.high)) return false;
    }
    return true;
}

/**
 * Build a deterministic architectural patch graph (N <= 256) and sparse symmetric-reciprocal
 * patch-to-patch form-factor matrix from a Cantus BuildingModel.
 *
 * Exposes sparse CSR arrays (`rowPtr`, `colIdx`, `values`, `distances`) and `links` directly
 * reusable by Phase 3A's WebGPU Compute Patch Radiosity solver.
 *
 * @param {any} model
 * @param {{ maxPatches?: number, minFormFactor?: number, skipVisibility?: boolean, absorptionOverrides?: any, materialMap?: any }} [options]
 */
export function buildArchitecturalPatchGraph(model, options = {}) {
    const canCache =
        model &&
        typeof model === 'object' &&
        options.maxPatches === undefined &&
        options.minFormFactor === undefined &&
        !options.skipVisibility &&
        !options.absorptionOverrides &&
        !options.materialMap;
    if (canCache && GRAPH_CACHE.has(model)) {
        return GRAPH_CACHE.get(model);
    }

    const maxPatches = clamp(Math.floor(options.maxPatches ?? ART_MAX_PATCHES), 4, ART_MAX_PATCHES);
    const minFF = Number.isFinite(options.minFormFactor) ? Math.max(0, options.minFormFactor) : 1e-5;
    const elementsById = new Map((model?.elements || []).map((el) => [el.id, el]));
    const blockers = options.skipVisibility ? [] : collectArtBlockers(model);

    // 1. Collect candidate patches from model.acoustics.faces (or synthesize box faces from elements)
    /** @type {Array<{ id: string, elementId: string, roomId: string, material: string, role: string, center: number[], normal: number[], area: number, alpha: number[], alphaMid: number, reflectance: number }>} */
    let rawPatches = [];
    const faces = Array.isArray(model?.acoustics?.faces) ? model.acoustics.faces : [];

    for (let i = 0; i < faces.length; i++) {
        const f = faces[i];
        if (!f || !Array.isArray(f.center) || !Array.isArray(f.n) || !(f.area >= 0.04)) continue;
        const el = elementsById.get(f.elementId);
        const nLen = Math.hypot(f.n[0], f.n[1], f.n[2]) || 1;
        const normal = [f.n[0] / nLen, f.n[1] / nLen, f.n[2] / nLen];
        const roomId = el?.roomId || locateAcousticCell(model, f.center)?.cell?.roomId || 'site';
        const matKey = f.m || el?.material || 'limestone_ashlar';
        const mat = getMaterialAcoustics(matKey, options);
        const alpha = mat.alpha.slice();

        // Respect optional non-structural acoustic finish tuning when present
        if (Number.isFinite(el?.acousticSlatOpenFraction)) {
            const u = clamp((el.acousticSlatOpenFraction - 0.10) / 0.55, 0, 1);
            for (let b = 0; b < alpha.length; b++) alpha[b] = clamp(0.04 + 0.68 * u, 0.015, 0.92);
        } else if (Number.isFinite(el?.acousticScreenOpenFraction)) {
            const u = clamp((el.acousticScreenOpenFraction - 0.15) / 0.60, 0, 1);
            for (let b = 0; b < alpha.length; b++) alpha[b] = clamp(0.06 + 0.58 * u, 0.02, 0.92);
        } else if (Number.isFinite(el?.acousticGravelRatio)) {
            const r = clamp(el.acousticGravelRatio, 0, 1);
            const stone = getMaterialAcoustics('limestone_honed', options);
            const gravel = getMaterialAcoustics('court_gravel', options);
            for (let b = 0; b < alpha.length; b++) {
                const porous = Math.max(gravel.alpha[b], 0.18 + 0.07 * b);
                alpha[b] = stone.alpha[b] * (1 - r) + porous * r;
            }
        }
        const alphaMid = clamp(0.5 * (alpha[2] + alpha[3]), 0.01, 0.96);
        rawPatches.push({
            id: `art-p-${i}`,
            elementId: f.elementId || `face-${i}`,
            roomId,
            material: mat.material,
            role: f.role || el?.acousticRole || 'wall',
            center: [f.center[0], f.center[1], f.center[2]],
            normal,
            area: f.area,
            alpha,
            alphaMid,
            reflectance: clamp(1 - alphaMid, 0.04, 0.99),
        });
    }

    // Fallback when model has elements without pre-extracted acoustics.faces
    if (rawPatches.length === 0 && Array.isArray(model?.elements)) {
        for (let i = 0; i < model.elements.length; i++) {
            const el = model.elements[i];
            if (!el || el.acousticRole === 'none' || !el.bounds?.low || !el.bounds?.high) continue;
            const [x0, y0, z0] = el.bounds.low;
            const [x1, y1, z1] = el.bounds.high;
            const dx = Math.max(0.05, x1 - x0);
            const dy = Math.max(0.05, y1 - y0);
            const dz = Math.max(0.05, z1 - z0);
            const mat = getMaterialAcoustics(el.material || 'limestone_ashlar', options);
            const alphaMid = clamp(0.5 * (mat.alpha[2] + mat.alpha[3]), 0.01, 0.96);
            rawPatches.push({
                id: `art-el-${i}`,
                elementId: el.id,
                roomId: el.roomId || 'site',
                material: mat.material,
                role: el.acousticRole || el.kind || 'wall',
                center: [0.5 * (x0 + x1), 0.5 * (y0 + y1), 0.5 * (z0 + z1)],
                normal: el.acousticRole === 'floor' ? [0, 1, 0] : el.acousticRole === 'roof' ? [0, -1, 0] : [0, 0, 1],
                area: Math.max(0.1, dx * dz),
                alpha: mat.alpha.slice(),
                alphaMid,
                reflectance: clamp(1 - alphaMid, 0.04, 0.99),
            });
        }
    }

    // 2. Deterministic budget selection to N <= maxPatches (preserve room coverage + largest surfaces)
    if (rawPatches.length > maxPatches) {
        /** @type {Map<string, typeof rawPatches>} */
        const byRoom = new Map();
        for (const p of rawPatches) {
            let list = byRoom.get(p.roomId);
            if (!list) {
                list = [];
                byRoom.set(p.roomId, list);
            }
            list.push(p);
        }
        const selected = [];
        const used = new Set();
        // Seed up to 4 largest patches per room so no room is dropped
        for (const list of byRoom.values()) {
            list.sort((a, b) => b.area - a.area || a.id.localeCompare(b.id));
            for (let k = 0; k < Math.min(4, list.length) && selected.length < maxPatches; k++) {
                selected.push(list[k]);
                used.add(list[k]);
            }
        }
        const remaining = rawPatches
            .filter((p) => !used.has(p))
            .sort((a, b) => b.area - a.area || a.id.localeCompare(b.id));
        for (const p of remaining) {
            if (selected.length >= maxPatches) break;
            selected.push(p);
        }
        rawPatches = selected;
    }

    const patches = rawPatches.map((p, index) => ({ ...p, index }));
    const N = patches.length;

    // 3. Analytical regularized symmetric kernel K_ij = A_i * F_ij = A_j * F_ji with visibility
    /** @type {Array<Array<{ j: number, kVal: number, dist: number }>>} */
    const adj = Array.from({ length: N }, () => []);
    const rawRowSums = new Float64Array(N);

    for (let i = 0; i < N; i++) {
        const pi = patches[i];
        const ci = pi.center;
        const ni = pi.normal;
        const oi = [ci[0] + ni[0] * 0.06, ci[1] + ni[1] * 0.06, ci[2] + ni[2] * 0.06];
        for (let j = i + 1; j < N; j++) {
            const pj = patches[j];
            const cj = pj.center;
            const nj = pj.normal;
            const rx = cj[0] - ci[0];
            const ry = cj[1] - ci[1];
            const rz = cj[2] - ci[2];
            const d2 = rx * rx + ry * ry + rz * rz;
            if (d2 < 1e-4) continue;
            const dist = Math.sqrt(d2);
            const invD = 1 / dist;
            const ux = rx * invD;
            const uy = ry * invD;
            const uz = rz * invD;
            const cosI = ni[0] * ux + ni[1] * uy + ni[2] * uz;
            const cosJ = -(nj[0] * ux + nj[1] * uy + nj[2] * uz);
            if (cosI <= 1e-4 || cosJ <= 1e-4) continue;

            // Analytical regularized symmetric disk-to-disk exchange kernel:
            // K_ij = A_i * A_j * (cosI * cosJ) / (PI * d^2 + sqrt(A_i * A_j))
            const denom = PI * d2 + Math.sqrt(pi.area * pj.area);
            const kVal = (pi.area * pj.area * cosI * cosJ) / denom;
            if (kVal / pi.area < minFF && kVal / pj.area < minFF) continue;

            if (!options.skipVisibility) {
                const oj = [cj[0] + nj[0] * 0.06, cj[1] + nj[1] * 0.06, cj[2] + nj[2] * 0.06];
                if (!isVisibleBetween(oi, oj, blockers, pi.elementId, pj.elementId)) continue;
            }

            adj[i].push({ j, kVal, dist });
            adj[j].push({ j: i, kVal, dist });
            rawRowSums[i] += kVal / pi.area;
            rawRowSums[j] += kVal / pj.area;
        }
    }

    // 4. Symmetric energy-conservation scaling:
    // K'_ij = K_ij / max(1, rawRowSums[i], rawRowSums[j])
    // Preserves EXACT symmetry (A_i * F'_ij === A_j * F'_ji) AND guarantees sum_j F'_ij <= 1 for every patch i!
    const scale = new Float64Array(N);
    for (let i = 0; i < N; i++) scale[i] = Math.max(1.0, rawRowSums[i]);

    let nnz = 0;
    for (let i = 0; i < N; i++) nnz += adj[i].length;

    const rowPtr = new Uint32Array(N + 1);
    const colIdx = new Uint32Array(nnz);
    const values = new Float32Array(nnz);
    const distances = new Float32Array(nnz);
    const rowSums = new Float32Array(N);
    /** @type {Array<{ from: number, to: number, formFactor: number, distance: number }>} */
    const links = [];

    let cursor = 0;
    let maxRowSum = 0;
    for (let i = 0; i < N; i++) {
        rowPtr[i] = cursor;
        const invAi = 1 / patches[i].area;
        let rSum = 0;
        const row = adj[i];
        row.sort((a, b) => a.j - b.j);
        for (let m = 0; m < row.length; m++) {
            const { j, kVal, dist } = row[m];
            const denomScale = Math.max(scale[i], scale[j]);
            const fij = (kVal / denomScale) * invAi;
            colIdx[cursor] = j;
            values[cursor] = fij;
            distances[cursor] = dist;
            rSum += fij;
            links.push({ from: i, to: j, formFactor: fij, distance: dist });
            cursor++;
        }
        rowSums[i] = rSum;
        if (rSum > maxRowSum) maxRowSum = rSum;
    }
    rowPtr[N] = cursor;

    const graph = {
        patchCount: N,
        patches,
        blockers,
        nnz,
        rowPtr,
        colIdx,
        values,
        distances,
        rowSums,
        maxRowSum,
        links,
    };
    if (canCache) GRAPH_CACHE.set(model, graph);
    return graph;
}

/**
 * Solve steady-state Acoustic Radiance Transfer (ART) over the architectural patch graph.
 * Computes physically grounded per-patch SPL (dB), Clarity C80 (dB), and energy conservation audit.
 *
 * @param {any} model
 * @param {{ sourcePos?: number[], sourcePowerW?: number, maxBounces?: number, tolerance?: number, maxPatches?: number, graph?: any, skipVisibility?: boolean }} [options]
 */
export function solveAcousticRadiance(model, options = {}) {
    const graph = options.graph || buildArchitecturalPatchGraph(model, options);
    const { patchCount: N, patches, blockers, rowPtr, colIdx, values, distances, rowSums } = graph;
    const rawSrc = options.sourcePos ?? model?.acoustics?.sourceDefault ?? [0, 1.5, 0];
    const sourcePos = Array.isArray(rawSrc) && rawSrc.length >= 3
        ? [rawSrc[0], rawSrc[1], rawSrc[2]]
        : [0, 1.5, 0];
    const sourcePowerW = Number.isFinite(options.sourcePowerW) ? Math.max(1e-6, options.sourcePowerW) : 1.0;
    const maxBounces = clamp(Math.floor(options.maxBounces ?? 24), 1, 64);
    const tolerance = Number.isFinite(options.tolerance) ? Math.max(1e-9, options.tolerance) : 1e-6;

    const directIrradiance = new Float64Array(N);
    const directTimeSec = new Float64Array(N);
    const totalIrradiance = new Float64Array(N);
    const earlyIrradiance = new Float64Array(N);
    const lateIrradiance = new Float64Array(N);
    const totalRadiosity = new Float64Array(N);

    // 1. Direct incident acoustic irradiance E_i^(0) with visibility + mild occluded diffraction leak
    let rawDirectPower = 0;
    for (let i = 0; i < N; i++) {
        const p = patches[i];
        const rx = sourcePos[0] - p.center[0];
        const ry = sourcePos[1] - p.center[1];
        const rz = sourcePos[2] - p.center[2];
        const d2 = rx * rx + ry * ry + rz * rz;
        const dist = Math.sqrt(d2);
        directTimeSec[i] = dist / SPEED_OF_SOUND;
        const invD = dist > 1e-6 ? 1 / dist : 0;
        const cosTheta = (p.normal[0] * rx + p.normal[1] * ry + p.normal[2] * rz) * invD;
        if (cosTheta <= 1e-4) continue;
        const origin = [
            p.center[0] + p.normal[0] * 0.06,
            p.center[1] + p.normal[1] * 0.06,
            p.center[2] + p.normal[2] * 0.06,
        ];
        const visible = options.skipVisibility || isVisibleBetween(origin, sourcePos, blockers, p.elementId, null);
        // Point source intensity I = P0 * cos(theta) / (4 * pi * (d^2 + r0^2))
        const flux = (sourcePowerW * cosTheta) / (4 * PI * (d2 + 0.16));
        const e0 = visible ? flux : flux * 0.04;
        directIrradiance[i] = e0;
        rawDirectPower += e0 * p.area;
    }

    // Ensure total injected direct power never exceeds sourcePowerW (discrete solid-angle cap)
    const injectScale = rawDirectPower > sourcePowerW ? sourcePowerW / rawDirectPower : 1.0;
    let injectedPower = 0;
    let bounceB = new Float64Array(N);
    let bounceTime = new Float64Array(N);
    let nextE = new Float64Array(N);
    let nextTimeNum = new Float64Array(N);

    for (let i = 0; i < N; i++) {
        const e0 = directIrradiance[i] * injectScale;
        directIrradiance[i] = e0;
        totalIrradiance[i] = e0;
        earlyIrradiance[i] = e0;
        const b0 = patches[i].reflectance * e0;
        bounceB[i] = b0;
        totalRadiosity[i] = b0;
        bounceTime[i] = directTimeSec[i];
        injectedPower += e0 * patches[i].area;
    }

    // 2. Multi-bounce ART Neumann series: E^(k+1)_i = sum_j F_ij * B^(k)_j, B^(k+1)_i = rho_i * E^(k+1)_i
    let bounces = 0;
    for (let b = 0; b < maxBounces; b++) {
        nextE.fill(0);
        nextTimeNum.fill(0);
        let maxDelta = 0;
        for (let i = 0; i < N; i++) {
            const start = rowPtr[i];
            const end = rowPtr[i + 1];
            let inc = 0;
            let tNum = 0;
            for (let k = start; k < end; k++) {
                const j = colIdx[k];
                const contrib = values[k] * bounceB[j];
                if (contrib <= 0) continue;
                inc += contrib;
                tNum += contrib * (bounceTime[j] + distances[k] / SPEED_OF_SOUND);
            }
            nextE[i] = inc;
            nextTimeNum[i] = tNum;
            if (inc > maxDelta) maxDelta = inc;
        }
        bounces = b + 1;
        for (let i = 0; i < N; i++) {
            const inc = nextE[i];
            if (inc <= 0) {
                bounceB[i] = 0;
                continue;
            }
            totalIrradiance[i] += inc;
            const arrivalT = nextTimeNum[i] / inc;
            const excessT = arrivalT - directTimeSec[i];
            // Smooth 80 ms early/late partition around ISO 3382 C80 boundary
            if (excessT <= 0.08) {
                earlyIrradiance[i] += inc;
            } else {
                lateIrradiance[i] += inc;
            }
            const outB = patches[i].reflectance * inc;
            bounceB[i] = outB;
            totalRadiosity[i] += outB;
            bounceTime[i] = arrivalT;
        }
        if (maxDelta < tolerance) break;
    }

    // 3. Per-patch SPL (dB), Clarity C80 (dB), normalized [0, 1] visualization maps & energy audit
    const splDb = new Float32Array(N);
    const c80Db = new Float32Array(N);
    const splNorm = new Float32Array(N);
    const clarityNorm = new Float32Array(N);
    const directRatio = new Float32Array(N);

    let absorbedPower = 0;
    let escapedPower = 0;
    let residualPower = 0;
    let minSpl = Infinity;
    let maxSpl = -Infinity;
    let sumSpl = 0;
    let sumC80 = 0;

    for (let i = 0; i < N; i++) {
        const p = patches[i];
        const irr = totalIrradiance[i];
        absorbedPower += p.alphaMid * p.area * irr;
        escapedPower += Math.max(0, 1 - rowSums[i]) * p.area * totalRadiosity[i];
        residualPower += p.area * bounceB[i];

        const spl = 10 * Math.log10(Math.max(1e-12, irr)) + 120;
        const c80 = clamp(
            10 * Math.log10(Math.max(1e-12, earlyIrradiance[i]) / Math.max(1e-12, lateIrradiance[i])),
            -12,
            24,
        );
        splDb[i] = spl;
        c80Db[i] = c80;
        directRatio[i] = irr > 1e-12 ? clamp(directIrradiance[i] / irr, 0, 1) : 0;
        if (spl < minSpl) minSpl = spl;
        if (spl > maxSpl) maxSpl = spl;
        sumSpl += spl;
        sumC80 += c80;
    }

    const floorSpl = Math.max(minSpl, maxSpl - 42);
    const splSpan = Math.max(12, maxSpl - floorSpl);
    for (let i = 0; i < N; i++) {
        splNorm[i] = clamp((splDb[i] - floorSpl) / splSpan, 0, 1);
        // Map C80 in [-6 dB .. +14 dB] to [0 .. 1]
        clarityNorm[i] = clamp((c80Db[i] + 6) / 20, 0, 1);
    }

    const energyConserved =
        absorbedPower <= injectedPower * (1 + 1e-5) + 1e-12 &&
        Math.abs(absorbedPower + escapedPower + residualPower - injectedPower) <=
            Math.max(1e-7, injectedPower * 1e-3);

    return {
        graph,
        patchCount: N,
        sourcePos,
        bounces,
        irradiance: totalIrradiance,
        radiosity: totalRadiosity,
        directIrradiance,
        earlyIrradiance,
        lateIrradiance,
        splDb,
        c80Db,
        splNorm,
        clarityNorm,
        directRatio,
        minSplDb: N > 0 ? minSpl : 0,
        maxSplDb: N > 0 ? maxSpl : 0,
        meanSplDb: N > 0 ? sumSpl / N : 0,
        meanC80Db: N > 0 ? sumC80 / N : 0,
        injectedPower,
        absorbedPower,
        escapedPower,
        residualPower,
        energyConserved,
        formFactorMaxRowSum: graph.maxRowSum,
    };
}

/**
 * Bake solved ART steady-state SPL (R), Clarity C80 (G), and Direct Ratio (B)
 * into an atlas-aligned RGBA Uint8Array using PR 1B's per-element uv1 charts,
 * with 1-px gutter dilation strictly into unowned gutter pixels.
 *
 * @param {ReturnType<typeof solveAcousticRadiance>} art
 * @param {Array<{ elementId: string, roomId: string, normal: number[], px: number, py: number, pw: number, ph: number }>} charts
 * @param {number} [atlasSize=512]
 */
export function bakeArtFieldData(art, charts = [], atlasSize = 512) {
    const size = Math.max(8, Math.floor(atlasSize));
    const data = new Uint8Array(size * size * 4);
    const owned = new Uint8Array(size * size);
    const patches = art?.graph?.patches || [];

    /** @type {Map<string, number[]>} */
    const byElement = new Map();
    /** @type {Map<string, number[]>} */
    const byRoom = new Map();
    for (let i = 0; i < patches.length; i++) {
        const p = patches[i];
        let eList = byElement.get(p.elementId);
        if (!eList) {
            eList = [];
            byElement.set(p.elementId, eList);
        }
        eList.push(i);
        let rList = byRoom.get(p.roomId);
        if (!rList) {
            rList = [];
            byRoom.set(p.roomId, rList);
        }
        rList.push(i);
    }

    const sampleChart = (chart) => {
        if (!patches.length) return [0, 128, 0];
        const n = Array.isArray(chart.normal) ? chart.normal : [0, 1, 0];
        let candidates = byElement.get(chart.elementId);
        if (!candidates || candidates.length === 0) {
            candidates = byRoom.get(chart.roomId);
        }
        if (!candidates || candidates.length === 0) {
            // Fall back to global mean across solved patches
            const r = clamp(Math.round(((art.meanSplDb - art.minSplDb) / Math.max(12, art.maxSplDb - art.minSplDb)) * 255), 0, 255);
            const g = clamp(Math.round(((art.meanC80Db + 6) / 20) * 255), 0, 255);
            return [r, g, 64];
        }
        let wSum = 0;
        let splAcc = 0;
        let c80Acc = 0;
        let dirAcc = 0;
        for (let k = 0; k < candidates.length; k++) {
            const idx = candidates[k];
            const p = patches[idx];
            const align = dot3(n, p.normal);
            const w = (align > 0.25 ? 1 + 3 * align : 0.25) * Math.max(0.1, p.area);
            wSum += w;
            splAcc += art.splNorm[idx] * w;
            c80Acc += art.clarityNorm[idx] * w;
            dirAcc += art.directRatio[idx] * w;
        }
        const inv = wSum > 0 ? 1 / wSum : 1;
        return [
            clamp(Math.round(splAcc * inv * 255), 0, 255),
            clamp(Math.round(c80Acc * inv * 255), 0, 255),
            clamp(Math.round(dirAcc * inv * 255), 0, 255),
        ];
    };

    const chartBytes = new Array(charts.length);
    for (let ci = 0; ci < charts.length; ci++) {
        const ch = charts[ci];
        const rgb = sampleChart(ch);
        chartBytes[ci] = rgb;
        const x0 = Math.max(0, ch.px | 0);
        const y0 = Math.max(0, ch.py | 0);
        const x1 = Math.min(size, (ch.px + ch.pw) | 0);
        const y1 = Math.min(size, (ch.py + ch.ph) | 0);
        for (let y = y0; y < y1; y++) {
            for (let x = x0; x < x1; x++) {
                const pIdx = y * size + x;
                const off = pIdx * 4;
                data[off] = rgb[0];
                data[off + 1] = rgb[1];
                data[off + 2] = rgb[2];
                data[off + 3] = 255;
                owned[pIdx] = 1;
            }
        }
    }

    // 1-px gutter dilation strictly into unowned gutter pixels
    for (let ci = 0; ci < charts.length; ci++) {
        const ch = charts[ci];
        const rgb = chartBytes[ci];
        const x0 = Math.max(0, (ch.px | 0) - 1);
        const y0 = Math.max(0, (ch.py | 0) - 1);
        const x1 = Math.min(size, ((ch.px + ch.pw) | 0) + 1);
        const y1 = Math.min(size, ((ch.py + ch.ph) | 0) + 1);
        for (let y = y0; y < y1; y++) {
            for (let x = x0; x < x1; x++) {
                const pIdx = y * size + x;
                if (owned[pIdx]) continue;
                const off = pIdx * 4;
                data[off] = rgb[0];
                data[off + 1] = rgb[1];
                data[off + 2] = rgb[2];
                data[off + 3] = 255;
            }
        }
    }

    return { data, atlasSize: size, chartCount: charts.length };
}
