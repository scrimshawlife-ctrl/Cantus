// @ts-check
// Render-only 3D Cymatic Sand & Architectural Nodal Alignment visual system.
// Uses standard THREE.InstancedMesh, THREE.LineSegments, and THREE.Mesh so it
// runs identically on WebGPU and WebGL 2 with ZERO compute storage buffers and
// ZERO top-level `three/webgpu` or `three/tsl` imports.

import * as T from 'three';
import {
    DEFAULT_CYMATIC_STATE,
    evalCymaticField,
    computeBuildingCymaticBounds,
    analyzeNodalAlignment,
    sampleNodalContours,
} from './cymatics-engine.mjs';

export const CYMATIC_SAND_COUNTS = Object.freeze({
    low: 6000,
    default: 14000,
    high: 22000,
});

const CONTOUR_RES_BY_QUALITY = Object.freeze({
    low: 36,
    default: 48,
    high: 64,
});

const OBSTACLE_KINDS = new Set(['pier', 'column', 'wall', 'retaining-wall']);

/**
 * Fast deterministic Mulberry32 PRNG (never uses Math.random()).
 * @param {number} seed
 */
function mulberry32(seed) {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

/**
 * Deterministic signed hash in [-1, 1] for acoustic vibration jitter.
 * @param {number} index
 * @param {number} tick
 */
function deterministicJitter(index, tick) {
    let h = Math.imul(index ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(tick ^ 0xc2b2ae35, 0x27d4eb2d);
    h = Math.imul(h ^ (h >>> 13), 0x165667b1);
    h = (h ^ (h >>> 16)) >>> 0;
    return (h / 2147483647.5) - 1;
}

/**
 * @param {string | undefined} quality
 * @returns {'low' | 'default' | 'high'}
 */
function normalizeQuality(quality) {
    if (quality === 'low' || quality === 'high') return quality;
    return 'default';
}

/**
 * @param {number} v
 * @param {number} lo
 * @param {number} hi
 */
function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
}

/**
 * Create the render-only cymatic sand and nodal alignment overlay system.
 *
 * @param {{ quality?: 'low' | 'default' | 'high', reducedMotion?: boolean }} [options]
 */
export function createCymaticSandSystem(options = {}) {
    let quality = normalizeQuality(options.quality);
    let reducedMotion = Boolean(options.reducedMotion);
    /** @type {number} */
    let grainCount = CYMATIC_SAND_COUNTS[quality];
    let disposed = false;

    /** @type {any} */
    const state = {
        enabled: false,
        geometry: 'rectangular',
        m: 3,
        n: 2,
        parity: -1,
        hz: 220,
        syncAudio: true,
        sandEnabled: true,
        reliefEnabled: true,
        reliefDepth: 1.0,
        alignmentEnabled: false,
        faradayWater: true,
        presetId: 'chladni-3-2',
        ...(DEFAULT_CYMATIC_STATE || {}),
    };

    const group = new T.Group();
    group.name = 'cantus-cymatic-sand';
    group.visible = false;
    group.userData = { renderOnly: true, cymaticSand: true };

    const alignmentGroup = new T.Group();
    alignmentGroup.name = 'cantus-cymatic-alignment';
    alignmentGroup.visible = false;
    alignmentGroup.userData = { renderOnly: true, cymaticAlignment: true };
    group.add(alignmentGroup);

    // Tiny low-poly octahedral grain geometry (8 triangles per grain), sized cleanly for hall & cathedral spans
    const grainGeo = new T.OctahedronGeometry(0.044, 0);
    grainGeo.scale(1.0, 0.58, 1.0);
    grainGeo.computeVertexNormals();

    // Warm sunlit golden-limestone sand material
    const grainMat = new T.MeshStandardMaterial({
        color: 0xf2d184,
        roughness: 0.62,
        metalness: 0.12,
        emissive: 0x6b4712,
        emissiveIntensity: 0.42,
    });
    grainMat.userData = { materialKey: 'cymatic_sand', renderOnly: true };

    /** @type {T.InstancedMesh} */
    let sandMesh = buildSandMesh(grainCount);
    group.add(sandMesh);

    /** @type {any} */
    let currentModel = null;
    /** @type {{ minX: number, maxX: number, minZ: number, maxZ: number, floorY: number, centerX: number, centerZ: number, spanX: number, spanZ: number, radius: number }} */
    let bounds = {
        minX: -10,
        maxX: 10,
        minZ: -10,
        maxZ: 10,
        floorY: 0,
        centerX: 0,
        centerZ: 0,
        spanX: 20,
        spanZ: 20,
        radius: 10,
    };
    let halfSpanX = 10;
    let halfSpanZ = 10;
    let grainFloorY = 0.014;

    // Flat packed [minX, maxX, minZ, maxZ, ...] exclusion zones (basins + solid obstacles)
    let blockedRects = new Float32Array(0);
    let blockedCount = 0;

    // Per-grain typed arrays (zero per-frame allocations)
    let grainU = new Float32Array(grainCount);
    let grainV = new Float32Array(grainCount);
    let grainCos = new Float32Array(grainCount);
    let grainSin = new Float32Array(grainCount);
    let grainScale = new Float32Array(grainCount);
    let grainPhase = new Float32Array(grainCount);
    let grainHidden = new Uint8Array(grainCount);

    let simTime = 0;
    let stepTick = 1;
    let hasSettledOnce = false;
    let alignmentDirty = true;
    /** @type {any} */
    let cachedAlignment = null;
    /** @type {Array<T.BufferGeometry>} */
    const alignmentGeos = [];
    /** @type {Array<T.Material>} */
    const alignmentMats = [];

    /**
     * @param {number} count
     */
    function buildSandMesh(count) {
        const mesh = new T.InstancedMesh(grainGeo, grainMat, count);
        mesh.name = 'cantus-cymatic-sand-grains';
        mesh.castShadow = false;
        mesh.receiveShadow = true;
        mesh.frustumCulled = false;
        mesh.renderOrder = 2;
        mesh.visible = Boolean(state.enabled && state.sandEnabled);
        mesh.userData = { renderOnly: true, cymaticSand: true };
        return mesh;
    }

    /**
     * @param {number} u
     */
    function uvToWorldX(u) {
        return bounds.centerX + u * halfSpanX;
    }

    /**
     * @param {number} v
     */
    function uvToWorldZ(v) {
        return bounds.centerZ + v * halfSpanZ;
    }

    /**
     * Precomputed floor elevation lookup (floorY + 0.014 m, avoiding Z-fighting).
     * @param {number} _wx
     * @param {number} _wz
     */
    function lookupFloorY(_wx, _wz) {
        return grainFloorY;
    }

    /**
     * Check whether world XZ lies inside a water basin or floor-level solid obstacle.
     * @param {number} wx
     * @param {number} wz
     */
    function isBlockedXZ(wx, wz) {
        for (let i = 0; i < blockedCount; i++) {
            const o = i * 4;
            if (
                wx >= blockedRects[o] &&
                wx <= blockedRects[o + 1] &&
                wz >= blockedRects[o + 2] &&
                wz <= blockedRects[o + 3]
            ) {
                return true;
            }
        }
        return false;
    }

    /**
     * Clamp normalized coordinates into domain ([-0.96, 0.96], or disk r <= 0.96 for polar).
     * @param {number} u
     * @param {number} v
     * @returns {[number, number]}
     */
    function clampDomain(u, v) {
        if (state.geometry === 'polar') {
            const r = Math.hypot(u, v);
            if (r > 0.96) {
                const inv = 0.956 / r;
                return [u * inv, v * inv];
            }
            return [u, v];
        }
        return [clamp(u, -0.96, 0.96), clamp(v, -0.96, 0.96)];
    }

    /**
     * Deterministically seed all grains on walkable floor/courtyard areas.
     */
    function seedGrains() {
        const rng = mulberry32((0x5a7d1c3b ^ grainCount) >>> 0);
        const polar = state.geometry === 'polar';
        for (let i = 0; i < grainCount; i++) {
            let u = 0;
            let v = 0;
            let placed = false;
            for (let attempt = 0; attempt < 16; attempt++) {
                if (polar) {
                    const rad = 0.96 * Math.sqrt(rng());
                    const ang = rng() * Math.PI * 2;
                    u = rad * Math.cos(ang);
                    v = rad * Math.sin(ang);
                } else {
                    u = (rng() * 2 - 1) * 0.96;
                    v = (rng() * 2 - 1) * 0.96;
                }
                if (!isBlockedXZ(uvToWorldX(u), uvToWorldZ(v))) {
                    placed = true;
                    break;
                }
            }
            grainU[i] = u;
            grainV[i] = v;
            grainHidden[i] = placed ? 0 : 1;
            const yaw = rng() * Math.PI * 2;
            grainCos[i] = Math.cos(yaw);
            grainSin[i] = Math.sin(yaw);
            grainScale[i] = 0.8 + rng() * 0.55;
            grainPhase[i] = rng() * Math.PI * 2;
        }
        hasSettledOnce = false;
    }

    /**
     * Gently perturb grains deterministically when mode changes so they visibly
     * re-migrate into the new Chladni/Bessel standing-wave pattern.
     */
    function perturbGrains() {
        const modeSeed = (
            (Math.round(state.m || 0) * 73856093) ^
            (Math.round(state.n || 0) * 19349663) ^
            ((state.parity >= 0 ? 1 : 2) * 83492791) ^
            (state.geometry === 'polar' ? 0x2f6e2b1 : 0x1a2b3c4d) ^
            stepTick
        ) >>> 0;
        const rng = mulberry32(modeSeed);
        const polar = state.geometry === 'polar';
        for (let i = 0; i < grainCount; i++) {
            if (grainHidden[i]) continue;
            let u = grainU[i];
            let v = grainV[i];
            if (polar) {
                const r = Math.hypot(u, v);
                if (r > 0.96) {
                    const inv = (0.94 * Math.sqrt(rng())) / r;
                    u *= inv;
                    v *= inv;
                }
            }
            const ang = rng() * Math.PI * 2;
            const amp = 0.045 + rng() * 0.065;
            const [nu, nv] = clampDomain(u + Math.cos(ang) * amp, v + Math.sin(ang) * amp);
            if (!isBlockedXZ(uvToWorldX(nu), uvToWorldZ(nv))) {
                grainU[i] = nu;
                grainV[i] = nv;
            }
        }
    }

    /**
     * Write current grain transforms directly into `sandMesh.instanceMatrix.array`
     * with zero per-grain Object3D/Matrix4 allocations.
     * @param {number} drive
     * @param {boolean} withHop
     */
    function writeMatrices(drive, withHop) {
        const arr = sandMesh.instanceMatrix.array;
        const hopScale = withHop ? (0.35 + 0.65 * drive) * 0.022 : 0;
        for (let i = 0; i < grainCount; i++) {
            const o = i * 16;
            if (grainHidden[i]) {
                arr[o] = 0; arr[o + 1] = 0; arr[o + 2] = 0; arr[o + 3] = 0;
                arr[o + 4] = 0; arr[o + 5] = 0; arr[o + 6] = 0; arr[o + 7] = 0;
                arr[o + 8] = 0; arr[o + 9] = 0; arr[o + 10] = 0; arr[o + 11] = 0;
                arr[o + 12] = 0; arr[o + 13] = -1e4; arr[o + 14] = 0; arr[o + 15] = 1;
                continue;
            }
            const u = grainU[i];
            const v = grainV[i];
            const wx = uvToWorldX(u);
            const wz = uvToWorldZ(v);
            let hop = 0;
            let s = grainScale[i];
            if (withHop) {
                const sample = evalCymaticField(u, v, state);
                const absW = sample.absValue;
                hop = absW * hopScale * Math.abs(Math.sin(simTime * 26 + grainPhase[i]));
                // Slightly fuller profile on settled nodal ridges
                s *= 1 + 0.16 * (1 - clamp(absW * 3.5, 0, 1));
            }
            const wy = lookupFloorY(wx, wz) + hop;
            const c = grainCos[i] * s;
            const sn = grainSin[i] * s;
            arr[o] = c;      arr[o + 1] = 0;  arr[o + 2] = -sn; arr[o + 3] = 0;
            arr[o + 4] = 0;  arr[o + 5] = s;  arr[o + 6] = 0;   arr[o + 7] = 0;
            arr[o + 8] = sn; arr[o + 9] = 0;  arr[o + 10] = c;  arr[o + 11] = 0;
            arr[o + 12] = wx;
            arr[o + 13] = wy;
            arr[o + 14] = wz;
            arr[o + 15] = 1;
        }
        sandMesh.instanceMatrix.needsUpdate = true;
    }

    /**
     * Advance grain simulation by one sub-step along -grad(|W|^2) = -2 W grad(W)
     * plus deterministic acoustic vibration jitter proportional to |W|.
     * @param {number} dt
     * @param {number} drive
     * @param {number} jitterScale
     * @param {boolean} writeOut
     */
    function stepGrains(dt, drive, jitterScale, writeOut) {
        stepTick = (stepTick + 1) | 0;
        const stepRate = (0.34 + 0.42 * drive) * dt;
        const maxStep = 0.034;
        const jitterAmp = clamp((0.35 + 0.65 * drive) * 0.018 * (dt * 60) * jitterScale, 0, 0.026);
        const hopScale = writeOut && !reducedMotion ? (0.35 + 0.65 * drive) * 0.022 : 0;
        const arr = writeOut ? sandMesh.instanceMatrix.array : null;

        for (let i = 0; i < grainCount; i++) {
            if (grainHidden[i]) {
                if (arr) {
                    const o = i * 16;
                    arr[o] = 0; arr[o + 5] = 0; arr[o + 10] = 0;
                    arr[o + 12] = 0; arr[o + 13] = -1e4; arr[o + 14] = 0; arr[o + 15] = 1;
                }
                continue;
            }

            const u = grainU[i];
            const v = grainV[i];
            const sample = evalCymaticField(u, v, state);
            const wVal = sample.value;
            const absW = sample.absValue;

            // Steepest descent on |W|^2: -grad(|W|^2) = -2 W grad(W)
            let du = -2 * wVal * sample.dWdu * stepRate;
            let dv = -2 * wVal * sample.dWdv * stepRate;
            const stepLen = Math.hypot(du, dv);
            if (stepLen > maxStep) {
                const inv = maxStep / stepLen;
                du *= inv;
                dv *= inv;
            }

            // Deterministic acoustic vibration jitter strongest on antinodes, calm on nodal lines
            if (jitterAmp > 0 && absW > 1e-4) {
                const jMag = absW * jitterAmp;
                du += deterministicJitter(i * 2 + 1, stepTick) * jMag;
                dv += deterministicJitter(i * 2 + 2, stepTick) * jMag;
            }

            let [nu, nv] = clampDomain(u + du, v + dv);
            let wx = uvToWorldX(nu);
            let wz = uvToWorldZ(nv);

            if (isBlockedXZ(wx, wz)) {
                // Try sliding along U or V individually before holding position
                const [su, sv1] = clampDomain(u + du, v);
                const [su2, sv] = clampDomain(u, v + dv);
                if (!isBlockedXZ(uvToWorldX(su), uvToWorldZ(sv1))) {
                    nu = su;
                    nv = sv1;
                    wx = uvToWorldX(nu);
                    wz = uvToWorldZ(nv);
                } else if (!isBlockedXZ(uvToWorldX(su2), uvToWorldZ(sv))) {
                    nu = su2;
                    nv = sv;
                    wx = uvToWorldX(nu);
                    wz = uvToWorldZ(nv);
                } else {
                    nu = u;
                    nv = v;
                    wx = uvToWorldX(u);
                    wz = uvToWorldZ(v);
                }
            }

            grainU[i] = nu;
            grainV[i] = nv;

            if (arr) {
                const o = i * 16;
                const hop = hopScale > 0
                    ? absW * hopScale * Math.abs(Math.sin(simTime * 26 + grainPhase[i]))
                    : 0;
                const wy = lookupFloorY(wx, wz) + hop;
                const s = grainScale[i] * (1 + 0.16 * (1 - clamp(absW * 3.5, 0, 1)));
                const c = grainCos[i] * s;
                const sn = grainSin[i] * s;
                arr[o] = c;      arr[o + 1] = 0;  arr[o + 2] = -sn; arr[o + 3] = 0;
                arr[o + 4] = 0;  arr[o + 5] = s;  arr[o + 6] = 0;   arr[o + 7] = 0;
                arr[o + 8] = sn; arr[o + 9] = 0;  arr[o + 10] = c;  arr[o + 11] = 0;
                arr[o + 12] = wx;
                arr[o + 13] = wy;
                arr[o + 14] = wz;
                arr[o + 15] = 1;
            }
        }

        if (writeOut) {
            sandMesh.instanceMatrix.needsUpdate = true;
        }
    }

    /**
     * Run fast settling sub-steps so nodal ridges are crisp immediately on activation
     * or under reducedMotion.
     * @param {number} [steps=18]
     */
    function settleGrains(steps = 18) {
        for (let s = 0; s < steps; s++) {
            const cool = 1 - (s / Math.max(1, steps)) * 0.85;
            stepGrains(0.032, 0.72, cool * 0.45, s === steps - 1);
        }
        if (steps <= 0) writeMatrices(0, false);
        hasSettledOnce = true;
    }

    function clearAlignmentVisuals() {
        alignmentGroup.clear();
        for (const g of alignmentGeos) g.dispose();
        for (const m of alignmentMats) m.dispose();
        alignmentGeos.length = 0;
        alignmentMats.length = 0;
    }

    function rebuildAlignmentVisuals() {
        clearAlignmentVisuals();
        alignmentDirty = false;
        if (!currentModel || disposed) return;

        cachedAlignment = analyzeNodalAlignment(currentModel, state);

        // 1. Crisp golden nodal contour LineSegments at floorY + 0.025 m
        const res = CONTOUR_RES_BY_QUALITY[quality] || 48;
        const segments = sampleNodalContours(state, res);
        const contourY = bounds.floorY + 0.025;
        if (Array.isArray(segments) && segments.length > 0) {
            const positions = new Float32Array(segments.length * 6);
            let ptr = 0;
            for (let i = 0; i < segments.length; i++) {
                const seg = segments[i];
                if (!seg || seg.length < 4) continue;
                positions[ptr++] = uvToWorldX(seg[0]);
                positions[ptr++] = contourY;
                positions[ptr++] = uvToWorldZ(seg[1]);
                positions[ptr++] = uvToWorldX(seg[2]);
                positions[ptr++] = contourY;
                positions[ptr++] = uvToWorldZ(seg[3]);
            }
            if (ptr > 0) {
                const lineGeo = new T.BufferGeometry();
                lineGeo.setAttribute('position', new T.BufferAttribute(positions.subarray(0, ptr), 3));
                const lineMat = new T.LineBasicMaterial({
                    color: 0xf4c85b,
                    transparent: true,
                    opacity: 0.9,
                });
                const lines = new T.LineSegments(lineGeo, lineMat);
                lines.name = 'cantus-cymatic-nodal-contours';
                lines.frustumCulled = false;
                lines.renderOrder = 3;
                lines.userData = { renderOnly: true, cymaticAlignment: true };
                alignmentGroup.add(lines);
                alignmentGeos.push(lineGeo);
                alignmentMats.push(lineMat);
            }
        }

        // 2. Subtle glowing translucent vertical gold rings/columns around aligned piers/columns
        const alignedIds = Array.isArray(cachedAlignment?.alignedIds) ? cachedAlignment.alignedIds : [];
        if (alignedIds.length > 0) {
            const alignedSet = new Set(alignedIds);
            const placedIds = new Set();
            const sheathMat = new T.MeshBasicMaterial({
                color: 0xffd26a,
                transparent: true,
                opacity: 0.22,
                depthWrite: false,
                side: T.DoubleSide,
            });
            const ringMat = new T.MeshBasicMaterial({
                color: 0xffdc7a,
                transparent: true,
                opacity: 0.68,
                depthWrite: false,
                side: T.DoubleSide,
            });
            alignmentMats.push(sheathMat, ringMat);

            /**
             * @param {string} id
             * @param {number} cx
             * @param {number} cz
             * @param {number} radius
             * @param {number} baseY
             * @param {number} colHeight
             */
            const addColumnHalo = (id, cx, cz, radius, baseY, colHeight) => {
                if (placedIds.has(id)) return;
                placedIds.add(id);
                const cylGeo = new T.CylinderGeometry(radius, radius, colHeight, 16, 1, true);
                const cylMesh = new T.Mesh(cylGeo, sheathMat);
                cylMesh.position.set(cx, baseY + colHeight * 0.5, cz);
                cylMesh.renderOrder = 3;
                cylMesh.userData = { renderOnly: true, cymaticAlignment: true, elementId: id };
                alignmentGroup.add(cylMesh);
                alignmentGeos.push(cylGeo);

                const ringGeo = new T.RingGeometry(radius * 0.88, radius * 1.18, 24);
                ringGeo.rotateX(-Math.PI / 2);
                const ringMesh = new T.Mesh(ringGeo, ringMat);
                ringMesh.position.set(cx, bounds.floorY + 0.028, cz);
                ringMesh.renderOrder = 4;
                ringMesh.userData = { renderOnly: true, cymaticAlignment: true, elementId: id };
                alignmentGroup.add(ringMesh);
                alignmentGeos.push(ringGeo);
            };

            if (Array.isArray(currentModel.elements)) {
                for (let i = 0; i < currentModel.elements.length; i++) {
                    const el = currentModel.elements[i];
                    if (!el || !el.bounds?.low || !el.bounds?.high) continue;
                    const id = typeof el.id === 'string' && el.id ? el.id : `el-${i}`;
                    if (!alignedSet.has(id)) continue;
                    const [lx, ly, lz] = el.bounds.low;
                    const [hx, hy, hz] = el.bounds.high;
                    if (!Number.isFinite(lx) || !Number.isFinite(hx) || !Number.isFinite(lz) || !Number.isFinite(hz)) continue;
                    const cx = (lx + hx) * 0.5;
                    const cz = (lz + hz) * 0.5;
                    const radius = clamp(Math.hypot(hx - lx, hz - lz) * 0.5 + 0.1, 0.28, 1.6);
                    const baseY = Number.isFinite(ly) ? Math.max(bounds.floorY, ly) : bounds.floorY;
                    const topY = Number.isFinite(hy) ? Math.max(baseY + 0.8, hy) : baseY + 3.2;
                    const colHeight = clamp(topY - baseY, 0.8, 7.5);
                    addColumnHalo(id, cx, cz, radius, baseY, colHeight);
                }
            }

            if (Array.isArray(currentModel.members)) {
                for (let i = 0; i < currentModel.members.length; i++) {
                    const mem = currentModel.members[i];
                    if (!mem || !Number.isFinite(mem.x) || !Number.isFinite(mem.z)) continue;
                    const id = typeof mem.id === 'string' && mem.id ? mem.id : `mem-${i}`;
                    if (!alignedSet.has(id)) continue;
                    const baseY = Number.isFinite(mem.y) ? Math.max(bounds.floorY, mem.y) : bounds.floorY;
                    const colHeight = clamp(Number.isFinite(mem.height) ? mem.height : 3.6, 0.8, 7.5);
                    addColumnHalo(id, mem.x, mem.z, 0.42, baseY, colHeight);
                }
            }
        }
    }

    function syncVisibility() {
        const sandVisible = Boolean(state.enabled && state.sandEnabled);
        const alignVisible = Boolean(state.enabled && state.alignmentEnabled);
        group.visible = sandVisible || alignVisible;
        sandMesh.visible = sandVisible;
        alignmentGroup.visible = alignVisible;
    }

    return {
        group,
        get sandMesh() {
            return sandMesh;
        },
        alignmentGroup,

        /**
         * @param {any} model
         * @param {Array<any>} [basins=[]]
         */
        setModel(model, basins = []) {
            if (disposed) return;
            currentModel = model || null;
            const b = computeBuildingCymaticBounds(model);
            const spanX = Math.max(1, Number.isFinite(b?.spanX) ? b.spanX : 20);
            const spanZ = Math.max(1, Number.isFinite(b?.spanZ) ? b.spanZ : 20);
            const minX = Number.isFinite(b?.minX) ? b.minX : -spanX * 0.5;
            const maxX = Number.isFinite(b?.maxX) ? b.maxX : minX + spanX;
            const minZ = Number.isFinite(b?.minZ) ? b.minZ : -spanZ * 0.5;
            const maxZ = Number.isFinite(b?.maxZ) ? b.maxZ : minZ + spanZ;
            const floorY = Number.isFinite(b?.floorY) ? b.floorY : 0;
            const centerX = Number.isFinite(b?.centerX) ? b.centerX : (minX + maxX) * 0.5;
            const centerZ = Number.isFinite(b?.centerZ) ? b.centerZ : (minZ + maxZ) * 0.5;
            const radius = Math.max(0.5, Number.isFinite(b?.radius) ? b.radius : Math.min(spanX, spanZ) * 0.5);

            bounds = { minX, maxX, minZ, maxZ, floorY, centerX, centerZ, spanX, spanZ, radius };
            halfSpanX = spanX * 0.5;
            halfSpanZ = spanZ * 0.5;
            grainFloorY = floorY + 0.024;

            // Collect normalized basin rects and floor-height solid obstacle footprints
            /** @type {Array<[number, number, number, number]>} */
            const rects = [];
            if (Array.isArray(basins)) {
                for (const basin of basins) {
                    if (!basin) continue;
                    const bx0 = Number(basin.minX);
                    const bx1 = Number(basin.maxX);
                    const bz0 = Number(basin.minZ);
                    const bz1 = Number(basin.maxZ);
                    if (!Number.isFinite(bx0) || !Number.isFinite(bx1) || !Number.isFinite(bz0) || !Number.isFinite(bz1)) continue;
                    rects.push([
                        Math.min(bx0, bx1) - 0.08,
                        Math.max(bx0, bx1) + 0.08,
                        Math.min(bz0, bz1) - 0.08,
                        Math.max(bz0, bz1) + 0.08,
                    ]);
                }
            }
            if (Array.isArray(model?.elements)) {
                for (const el of model.elements) {
                    if (!el?.bounds?.low || !el?.bounds?.high) continue;
                    const [lx, ly, lz] = el.bounds.low;
                    const [hx, hy, hz] = el.bounds.high;
                    if (!Number.isFinite(lx) || !Number.isFinite(hx) || !Number.isFinite(lz) || !Number.isFinite(hz)) continue;
                    if (el.kind === 'water-basin') {
                        rects.push([
                            Math.min(lx, hx) - 0.08,
                            Math.max(lx, hx) + 0.08,
                            Math.min(lz, hz) - 0.08,
                            Math.max(lz, hz) + 0.08,
                        ]);
                    } else if (OBSTACLE_KINDS.has(el.kind)) {
                        const reachesFloor =
                            (!Number.isFinite(ly) || ly <= floorY + 0.65) &&
                            (!Number.isFinite(hy) || hy >= floorY + 0.15);
                        if (reachesFloor) {
                            rects.push([
                                Math.min(lx, hx) - 0.06,
                                Math.max(lx, hx) + 0.06,
                                Math.min(lz, hz) - 0.06,
                                Math.max(lz, hz) + 0.06,
                            ]);
                        }
                    }
                }
            }

            blockedCount = rects.length;
            blockedRects = new Float32Array(blockedCount * 4);
            for (let i = 0; i < blockedCount; i++) {
                const r = rects[i];
                const o = i * 4;
                blockedRects[o] = r[0];
                blockedRects[o + 1] = r[1];
                blockedRects[o + 2] = r[2];
                blockedRects[o + 3] = r[3];
            }

            cachedAlignment = null;
            alignmentDirty = true;
            seedGrains();

            if (state.enabled && state.sandEnabled) {
                settleGrains(18);
            } else {
                writeMatrices(0, false);
            }

            if (state.enabled && state.alignmentEnabled) {
                rebuildAlignmentVisuals();
            } else {
                clearAlignmentVisuals();
            }
            syncVisibility();
        },

        /**
         * @param {Record<string, any>} [nextState={}]
         */
        setState(nextState = {}) {
            if (disposed || !nextState || typeof nextState !== 'object') return;
            const prevEnabled = Boolean(state.enabled);
            const prevSand = Boolean(state.sandEnabled);
            const prevGeom = state.geometry;
            const prevM = state.m;
            const prevN = state.n;
            const prevParity = state.parity;

            if (nextState.enabled !== undefined) state.enabled = Boolean(nextState.enabled);
            if (nextState.geometry === 'polar' || nextState.geometry === 'rectangular') {
                state.geometry = nextState.geometry;
            }
            if (Number.isFinite(nextState.m)) state.m = Math.max(0, Math.min(12, Math.round(nextState.m)));
            if (Number.isFinite(nextState.n)) state.n = Math.max(1, Math.min(12, Math.round(nextState.n)));
            if (Number.isFinite(nextState.parity)) state.parity = nextState.parity >= 0 ? 1 : -1;
            if (Number.isFinite(nextState.hz)) state.hz = Math.max(20, nextState.hz);
            if (nextState.syncAudio !== undefined) state.syncAudio = Boolean(nextState.syncAudio);
            if (nextState.sandEnabled !== undefined) state.sandEnabled = Boolean(nextState.sandEnabled);
            if (nextState.reliefEnabled !== undefined) state.reliefEnabled = Boolean(nextState.reliefEnabled);
            if (Number.isFinite(nextState.reliefDepth)) state.reliefDepth = clamp(nextState.reliefDepth, 0, 2.5);
            if (nextState.alignmentEnabled !== undefined) state.alignmentEnabled = Boolean(nextState.alignmentEnabled);
            if (nextState.faradayWater !== undefined) state.faradayWater = Boolean(nextState.faradayWater);
            if (typeof nextState.presetId === 'string') state.presetId = nextState.presetId;

            const modeChanged =
                state.geometry !== prevGeom ||
                state.m !== prevM ||
                state.n !== prevN ||
                state.parity !== prevParity;
            const sandActive = Boolean(state.enabled && state.sandEnabled);
            const justActivatedSand = sandActive && (!prevEnabled || !prevSand || !hasSettledOnce);

            syncVisibility();

            if (modeChanged) {
                cachedAlignment = null;
                alignmentDirty = true;
                perturbGrains();
                if (sandActive) {
                    if (reducedMotion || justActivatedSand) {
                        settleGrains(18);
                    } else {
                        stepGrains(0.02, 0.55, 0.5, true);
                    }
                }
            } else if (justActivatedSand) {
                settleGrains(18);
            }

            if (state.enabled && state.alignmentEnabled && (alignmentDirty || alignmentGroup.children.length === 0)) {
                rebuildAlignmentVisuals();
            }
        },

        /**
         * @param {number} dtSec
         * @param {number} [playbackDrive=0.5]
         */
        update(dtSec, playbackDrive = 0.5) {
            if (disposed || !state.enabled || !state.sandEnabled || grainCount === 0) return;
            if (reducedMotion) return;
            const dt = clamp(Number.isFinite(dtSec) ? dtSec : 0.016, 0.001, 0.05);
            const drive = clamp(Number.isFinite(playbackDrive) ? playbackDrive : 0.5, 0, 1.5);
            simTime += dt;
            stepGrains(dt, drive, 1.0, true);
            hasSettledOnce = true;
        },

        /**
         * @param {'low' | 'default' | 'high'} nextQuality
         */
        setQuality(nextQuality) {
            if (disposed) return;
            const norm = normalizeQuality(nextQuality);
            if (norm === quality) return;
            quality = norm;
            const nextCount = CYMATIC_SAND_COUNTS[quality];
            if (nextCount !== grainCount) {
                grainCount = nextCount;
                grainU = new Float32Array(grainCount);
                grainV = new Float32Array(grainCount);
                grainCos = new Float32Array(grainCount);
                grainSin = new Float32Array(grainCount);
                grainScale = new Float32Array(grainCount);
                grainPhase = new Float32Array(grainCount);
                grainHidden = new Uint8Array(grainCount);

                group.remove(sandMesh);
                sandMesh.dispose();
                sandMesh = buildSandMesh(grainCount);
                group.add(sandMesh);

                seedGrains();
                if (state.enabled && state.sandEnabled) {
                    settleGrains(18);
                } else {
                    writeMatrices(0, false);
                }
            }
            if (state.enabled && state.alignmentEnabled && currentModel) {
                rebuildAlignmentVisuals();
            } else {
                alignmentDirty = true;
            }
            syncVisibility();
        },

        /**
         * @param {boolean} flag
         */
        setReducedMotion(flag) {
            const next = Boolean(flag);
            if (next === reducedMotion) return;
            reducedMotion = next;
            if (reducedMotion && state.enabled && state.sandEnabled && !disposed) {
                settleGrains(18);
            }
        },

        getAlignmentSummary() {
            if (!currentModel) return null;
            if (!cachedAlignment) {
                cachedAlignment = analyzeNodalAlignment(currentModel, state);
            }
            return cachedAlignment;
        },

        getStats() {
            const summary = currentModel ? (cachedAlignment || analyzeNodalAlignment(currentModel, state)) : null;
            if (summary && !cachedAlignment) cachedAlignment = summary;
            return {
                grainCount,
                visible: group.visible,
                alignedCount: summary?.alignedCount ?? 0,
                alignmentPct: summary?.alignmentPct ?? 0,
            };
        },

        dispose() {
            if (disposed) return;
            disposed = true;
            clearAlignmentVisuals();
            group.remove(sandMesh);
            sandMesh.dispose();
            grainGeo.dispose();
            grainMat.dispose();
            group.clear();
            currentModel = null;
            cachedAlignment = null;
        },
    };
}
