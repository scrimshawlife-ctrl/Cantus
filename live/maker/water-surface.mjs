// @ts-check
// Render-only reflecting basins & TSL shoreline caustics.
// Geometry stays out of tessellation, picking, and CAD export. WebGPU uses
// WaterMesh when the native non-constrained backend can host it; every other
// path gets a depth-tinted standard surface with shoreline fade.
//
// ZERO top-level `three/webgpu` or `three/tsl` imports — TSL caustics accept
// an injected `tsl` module or lazy-load it only on native non-constrained WebGPU.

import * as T from 'three';
import { WaterMesh } from 'three/addons/objects/WaterMesh.js';

export const CAUSTICS_RANGE_M = 4.5;
export const CAUSTICS_MAX_BASINS = 4;
export const CAUSTICS_DEFAULT_INTENSITY = 0.34;

/**
 * @param {number} v
 * @param {number} lo
 * @param {number} hi
 */
function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
}

/**
 * @param {any} v
 * @param {number} [fallback=0]
 */
function finite(v, fallback = 0) {
    return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}

/**
 * Normalize a color input (THREE.Color, THREE.Vector3, [r,g,b], or hex number/string)
 * into a finite linear RGB tuple `[r, g, b]` — NEVER pass raw hex numbers to TSL `uniform()`.
 * @param {any} value
 * @param {[number, number, number]} [fallback=[1, 0.90, 0.72]]
 * @returns {[number, number, number]}
 */
export function normalizeCausticsColor(value, fallback = [1, 0.90, 0.72]) {
    if (value?.isColor) {
        return [
            clamp(finite(value.r, fallback[0]), 0, 4),
            clamp(finite(value.g, fallback[1]), 0, 4),
            clamp(finite(value.b, fallback[2]), 0, 4),
        ];
    }
    if (value?.isVector3) {
        return [
            clamp(finite(value.x, fallback[0]), 0, 4),
            clamp(finite(value.y, fallback[1]), 0, 4),
            clamp(finite(value.z, fallback[2]), 0, 4),
        ];
    }
    if (Array.isArray(value) && value.length >= 3) {
        return [
            clamp(finite(value[0], fallback[0]), 0, 4),
            clamp(finite(value[1], fallback[1]), 0, 4),
            clamp(finite(value[2], fallback[2]), 0, 4),
        ];
    }
    if (typeof value === 'number' && Number.isFinite(value)) {
        const n = Math.floor(value);
        const c = new T.Color(n);
        return [c.r, c.g, c.b];
    }
    if (typeof value === 'string') {
        const c = new T.Color(value);
        return [c.r, c.g, c.b];
    }
    return [...fallback];
}

/**
 * Normalize a 3D sun direction vector into a unit tuple `[x, y, z]`.
 * @param {any} value
 * @param {[number, number, number]} [fallback=[0.83, 0.53, 0.176]]
 * @returns {[number, number, number]}
 */
export function normalizeCausticsDirection(value, fallback = [0.83, 0.53, 0.176]) {
    let x = fallback[0];
    let y = fallback[1];
    let z = fallback[2];
    if (value?.isVector3) {
        x = finite(value.x, fallback[0]);
        y = finite(value.y, fallback[1]);
        z = finite(value.z, fallback[2]);
    } else if (Array.isArray(value) && value.length >= 3) {
        x = finite(value[0], fallback[0]);
        y = finite(value[1], fallback[1]);
        z = finite(value[2], fallback[2]);
    }
    const len = Math.hypot(x, y, z);
    if (!(len > 1e-6)) return [...fallback];
    return [x / len, y / len, z / len];
}

/**
 * Normalize up to `CAUSTICS_MAX_BASINS` active reflecting basins into typed bounds arrays.
 * @param {Array<any>} basins
 */
export function normalizeCausticsBasins(basins) {
    /** @type {Array<{ minX: number, minZ: number, maxX: number, maxZ: number, floorY: number }>} */
    const out = [];
    if (!Array.isArray(basins)) return out;
    for (let i = 0; i < basins.length && out.length < CAUSTICS_MAX_BASINS; i++) {
        const b = basins[i];
        if (!b) continue;
        const minX = finite(b.minX, NaN);
        const minZ = finite(b.minZ, NaN);
        const maxX = finite(b.maxX, NaN);
        const maxZ = finite(b.maxZ, NaN);
        const floorY = finite(b.floorY, 0);
        if (!Number.isFinite(minX) || !Number.isFinite(minZ) || !Number.isFinite(maxX) || !Number.isFinite(maxZ)) continue;
        out.push({
            minX: Math.min(minX, maxX),
            minZ: Math.min(minZ, maxZ),
            maxX: Math.max(minX, maxX),
            maxZ: Math.max(minZ, maxZ),
            floorY,
        });
    }
    return out;
}

/**
 * Deterministic pure-JS mirror of the TSL dual-layer Voronoi/Gerstner shoreline caustics
 * attenuation & radiance math for unit testing physical bounds.
 *
 * @param {[number, number, number]} worldPos
 * @param {[number, number, number]} normal
 * @param {Array<any>} basins
 * @param {[number, number, number]} sunDir
 * @param {{
 *   enabled?: boolean,
 *   clayMode?: boolean,
 *   rangeM?: number,
 *   intensity?: number,
 *   timeSec?: number,
 *   sunColor?: any,
 *   cymatic?: {
 *     enabled?: boolean,
 *     m?: number,
 *     n?: number,
 *     polarMix?: number,
 *     drive?: number,
 *   },
 * }} [options]
 * @returns {[number, number, number]}
 */
export function computeShorelineCausticsFactor(worldPos, normal, basins, sunDir, options = {}) {
    if (options.enabled === false || options.clayMode === true) return [0, 0, 0];
    const activeBasins = normalizeCausticsBasins(basins);
    if (!activeBasins.length) return [0, 0, 0];
    const sun = normalizeCausticsDirection(sunDir);
    const sunElev = clamp(sun[1], 0, 1);
    if (sunElev <= 0.001) return [0, 0, 0];

    const range = Math.max(0.25, finite(options.rangeM, CAUSTICS_RANGE_M));
    const intensity = Math.max(0, finite(options.intensity, CAUSTICS_DEFAULT_INTENSITY));
    const t = finite(options.timeSec, 0);
    const sCol = normalizeCausticsColor(options.sunColor);

    const [px, py, pz] = worldPos;
    const nLen = Math.hypot(normal[0], normal[1], normal[2]) || 1;
    const nx = normal[0] / nLen;
    const ny = normal[1] / nLen;
    const nz = normal[2] / nLen;

    // Proximity falloff against active basin edges (0 inside/on edge, growing outside up to 4.5 m)
    let bestProx = 0;
    for (let i = 0; i < activeBasins.length; i++) {
        const b = activeBasins[i];
        const dx = Math.max(0, Math.max(b.minX - px, px - b.maxX));
        const dz = Math.max(0, Math.max(b.minZ - pz, pz - b.maxZ));
        const dy = Math.abs(py - b.floorY);
        const edgeDist = Math.hypot(dx, dz, dy * 0.65);
        const u = clamp(1 - edgeDist / range, 0, 1);
        const falloff = u * u * (3 - 2 * u);
        if (falloff > bestProx) bestProx = falloff;
    }
    if (bestProx <= 0) return [0, 0, 0];

    // Favor basin floor (+Y), adjacent vertical stone curbs, and underside soffits (-Y)
    const floorWeight = clamp(ny, 0, 1) * 0.85;
    const soffitWeight = clamp(-ny, 0, 1) * 0.95;
    const curbWeight = clamp(1 - Math.abs(ny), 0, 1) * 0.55;
    const orientWeight = Math.max(floorWeight, soffitWeight, curbWeight);

    // Dual-layer Gerstner / Voronoi caustic interference approximation
    const u1 = px * 1.15 + Math.sin(pz * 0.95 + t * 0.85) * 0.32;
    const v1 = pz * 1.15 + Math.cos(px * 0.88 - t * 0.72) * 0.32;
    const u2 = px * 1.68 - Math.cos(pz * 1.32 - t * 1.05) * 0.28 + 1.7;
    const v2 = pz * 1.68 + Math.sin(px * 1.24 + t * 0.92) * 0.28 - 0.9;
    const cellA = Math.abs(Math.sin(u1 * 2.1 + v1 * 1.4) * Math.cos(v1 * 2.0 - u1 * 1.3));
    const cellB = Math.abs(Math.sin(u2 * 1.9 - v2 * 1.7) * Math.cos(v2 * 2.3 + u2 * 1.1));
    let ridge = Math.pow(clamp(1 - Math.min(cellA, cellB), 0, 1), 3.0);

    // Optional Faraday standing-wave cymatic caustic lattice (off by default)
    if (options.cymatic?.enabled) {
        const b0 = activeBasins[0];
        const cx = (b0.minX + b0.maxX) * 0.5;
        const cz = (b0.minZ + b0.maxZ) * 0.5;
        const halfW = Math.max(1.0, (b0.maxX - b0.minX) * 0.5);
        const halfD = Math.max(1.0, (b0.maxZ - b0.minZ) * 0.5);
        const ux = (px - cx) / halfW;
        const uz = (pz - cz) / halfD;
        const cm = clamp(finite(options.cymatic.m, 3), 0, 12);
        const cn = clamp(finite(options.cymatic.n, 2), 1, 12);
        const polarMix = clamp(finite(options.cymatic.polarMix, 0), 0, 1);
        const drive = clamp(finite(options.cymatic.drive, 1), 0, 2);

        const wRect = 0.5 * (
            Math.cos(cm * ux * Math.PI) * Math.cos(cn * uz * Math.PI) +
            Math.cos(cn * ux * Math.PI) * Math.cos(cm * uz * Math.PI)
        );
        const r = Math.max(1e-4, Math.hypot(ux, uz));
        const theta = Math.atan2(uz, ux);
        const kRad = (cn + 0.5 * cm) * Math.PI;
        const wPolar = Math.cos(r * kRad) * Math.cos(cm * theta);
        const faradayWave = wRect * (1 - polarMix) + wPolar * polarMix;
        const shimmer = 0.65 + 0.35 * Math.sin(t * 3.5);
        const faradayRidge = Math.pow(clamp(Math.abs(faradayWave), 0, 1), 1.6) * shimmer;
        const cymBlend = clamp(drive * 0.72, 0, 0.92);
        ridge = ridge * (1 - cymBlend) + faradayRidge * cymBlend;
    }

    const k = bestProx * orientWeight * sunElev * intensity * (0.28 + 0.72 * ridge);
    // Slight cool cyan-aquatic refraction tint blended with sun color
    return [
        k * (sCol[0] * 0.72 + 0.10),
        k * (sCol[1] * 0.92 + 0.20),
        k * (sCol[2] * 1.02 + 0.28),
    ];
}

/**
 * Build a strictly-typed TSL/WGSL animated dual-layer Voronoi/Gerstner shoreline caustics node.
 * Zero top-level `three/webgpu` or `three/tsl` imports — caller injects `tsl` module.
 *
 * Every color/vector uniform is strictly normalized as `THREE.Vector3` / `THREE.Vector4` / `number`
 * (never raw hex numbers passed to `uniform()`).
 *
 * @param {any} tsl
 * @param {Array<any>} basins
 * @param {{
 *   enabled?: boolean,
 *   clayMode?: boolean,
 *   rangeM?: number,
 *   intensity?: number,
 *   sunDirection?: any,
 *   sunColor?: any,
 *   timeSec?: number,
 *   cymatic?: {
 *     enabled?: boolean,
 *     m?: number,
 *     n?: number,
 *     polarMix?: number,
 *     drive?: number,
 *   },
 * }} [options]
 */
export function buildShorelineCausticsNode(tsl, basins = [], options = {}) {
    if (!tsl || typeof tsl.uniform !== 'function' || typeof tsl.vec3 !== 'function' || typeof tsl.vec4 !== 'function') {
        throw Error('buildShorelineCausticsNode requires a TSL module with uniform, vec3, and vec4.');
    }
    const {
        uniform,
        vec2,
        vec3,
        vec4,
        float,
        sin,
        cos,
        abs,
        min,
        max,
        clamp: tslClamp,
        smoothstep,
        length,
        pow,
        time,
        positionWorld,
        normalWorld,
    } = tsl;

    const activeBasins = normalizeCausticsBasins(basins);
    const enabledInitial = options.enabled !== false && options.clayMode !== true && activeBasins.length > 0 ? 1 : 0;
    const sunDirArr = normalizeCausticsDirection(options.sunDirection);
    const sunColorArr = normalizeCausticsColor(options.sunColor);

    // Strictly typed uniforms (ZERO raw hex, ZERO untyped arrays)
    const uCausticsEnabled = uniform(enabledInitial, 'float');
    const uCausticsIntensity = uniform(Math.max(0, finite(options.intensity, CAUSTICS_DEFAULT_INTENSITY)), 'float');
    const uCausticsRange = uniform(Math.max(0.25, finite(options.rangeM, CAUSTICS_RANGE_M)), 'float');
    const uCausticsSunDir = uniform(new T.Vector3(sunDirArr[0], sunDirArr[1], sunDirArr[2]), 'vec3');
    const uCausticsSunColor = uniform(new T.Color(sunColorArr[0], sunColorArr[1], sunColorArr[2]), 'color');
    const uCausticsTimeOffset = uniform(finite(options.timeSec, 0), 'float');
    const uCymaticEnabled = uniform(options.cymatic?.enabled ? 1 : 0, 'float');
    const uCymaticParams = uniform(
        new T.Vector4(
            clamp(finite(options.cymatic?.m, 3), 0, 12),
            clamp(finite(options.cymatic?.n, 2), 1, 12),
            clamp(finite(options.cymatic?.polarMix, 0), 0, 1),
            clamp(finite(options.cymatic?.drive, 1), 0, 2),
        ),
        'vec4',
    );

    /** @type {Array<any>} */
    const uBasinBounds = [];
    /** @type {Array<any>} */
    const uBasinActive = [];
    /** @type {Array<any>} */
    const uBasinY = [];
    for (let i = 0; i < CAUSTICS_MAX_BASINS; i++) {
        const b = activeBasins[i];
        uBasinBounds.push(uniform(
            b ? new T.Vector4(b.minX, b.minZ, b.maxX, b.maxZ) : new T.Vector4(0, 0, 0, 0),
            'vec4',
        ));
        uBasinY.push(uniform(b ? b.floorY : 0, 'float'));
        uBasinActive.push(uniform(b ? 1 : 0, 'float'));
    }

    const animTime = (time ?? float(0)).add(uCausticsTimeOffset);
    const wp = positionWorld ?? vec3(0, 0, 0);
    const nw = normalWorld ?? vec3(0, 1, 0);

    // Accumulate closest basin edge proximity within 4.5 m
    let prox = float(0);
    for (let i = 0; i < CAUSTICS_MAX_BASINS; i++) {
        const bounds = uBasinBounds[i];
        const dy = abs(wp.y.sub(uBasinY[i])).mul(0.65);
        const dx = max(float(0), max(bounds.x.sub(wp.x), wp.x.sub(bounds.z)));
        const dz = max(float(0), max(bounds.y.sub(wp.z), wp.z.sub(bounds.w)));
        const dist = length(vec3(dx, dy, dz));
        const p = smoothstep(uCausticsRange, float(0), dist).mul(uBasinActive[i]);
        prox = max(prox, p);
    }

    // Orientation weighting: basin floors (+Y), underside soffits (-Y), adjacent curbs (vertical)
    const floorW = tslClamp(nw.y, float(0), float(1)).mul(0.85);
    const soffitW = tslClamp(nw.y.negate(), float(0), float(1)).mul(0.95);
    const curbW = tslClamp(float(1).sub(abs(nw.y)), float(0), float(1)).mul(0.55);
    const orientW = max(max(floorW, soffitW), curbW);

    // Dual-layer Voronoi / Gerstner refractive wave interference
    const uvBase = wp.xz;
    const g1 = vec2(
        uvBase.x.mul(1.15).add(sin(uvBase.y.mul(0.95).add(animTime.mul(0.85))).mul(0.32)),
        uvBase.y.mul(1.15).add(cos(uvBase.x.mul(0.88).sub(animTime.mul(0.72))).mul(0.32)),
    );
    const g2 = vec2(
        uvBase.x.mul(1.68).sub(cos(uvBase.y.mul(1.32).sub(animTime.mul(1.05))).mul(0.28)).add(1.7),
        uvBase.y.mul(1.68).add(sin(uvBase.x.mul(1.24).add(animTime.mul(0.92))).mul(0.28)).sub(0.9),
    );
    const layerA = abs(sin(g1.x.mul(2.1).add(g1.y.mul(1.4))).mul(cos(g1.y.mul(2.0).sub(g1.x.mul(1.3)))));
    const layerB = abs(sin(g2.x.mul(1.9).sub(g2.y.mul(1.7))).mul(cos(g2.y.mul(2.3).add(g2.x.mul(1.1)))));
    const baseCausticPattern = pow(tslClamp(float(1).sub(min(layerA, layerB)), float(0), float(1)), float(3.0));

    // Optional Faraday standing-wave cymatic caustic modulation (pure subset-safe TSL)
    const b0 = uBasinBounds[0];
    const bCx = b0.x.add(b0.z).mul(0.5);
    const bCz = b0.y.add(b0.w).mul(0.5);
    const bHalfW = max(b0.z.sub(b0.x).mul(0.5), float(1.0));
    const bHalfD = max(b0.w.sub(b0.y).mul(0.5), float(1.0));
    const cymUx = wp.x.sub(bCx).div(bHalfW);
    const cymUz = wp.z.sub(bCz).div(bHalfD);
    const cymM = uCymaticParams.x;
    const cymN = uCymaticParams.y;
    const cymPolarMix = tslClamp(uCymaticParams.z, float(0), float(1));
    const cymDrive = tslClamp(uCymaticParams.w, float(0), float(2));

    const pxPi = cymUx.mul(Math.PI);
    const pzPi = cymUz.mul(Math.PI);
    const faradayRect = cos(cymM.mul(pxPi))
        .mul(cos(cymN.mul(pzPi)))
        .add(cos(cymN.mul(pxPi)).mul(cos(cymM.mul(pzPi))))
        .mul(0.5);

    const cymR = max(length(vec2(cymUx, cymUz)), float(1e-4));
    const cymKRad = cymN.add(cymM.mul(0.5)).mul(Math.PI);
    // cos(m * atan2(uz, ux)) === cos(m * acos(ux / r)) identically; use tsl.atan when available
    let cymTheta;
    if (typeof tsl.atan === 'function') {
        cymTheta = tsl.atan(cymUz, cymUx);
    } else {
        const cxDir = tslClamp(cymUx.div(cymR), float(-1), float(1));
        const ax = abs(cxDir);
        const cxSign = cxDir.div(pow(cxDir.mul(cxDir).add(float(1e-6)), float(0.5)));
        const acosAx = pow(max(float(0), float(1).sub(ax)), float(0.5)).mul(
            float(1.5707288)
                .sub(ax.mul(0.2121144))
                .add(ax.mul(ax).mul(0.074261))
                .sub(ax.mul(ax).mul(ax).mul(0.0187293)),
        );
        cymTheta = float(1.5707963).mul(float(1).sub(cxSign)).add(cxSign.mul(acosAx));
    }
    const faradayPolar = cos(cymR.mul(cymKRad)).mul(cos(cymM.mul(cymTheta)));
    const faradayWave = faradayRect.mul(float(1).sub(cymPolarMix)).add(faradayPolar.mul(cymPolarMix));
    const faradayShimmer = float(0.65).add(sin(animTime.mul(3.5)).mul(0.35));
    const faradayRidge = pow(tslClamp(abs(faradayWave), float(0), float(1)), float(1.6)).mul(faradayShimmer);
    const cymBlend = tslClamp(uCymaticEnabled.mul(cymDrive).mul(0.72), float(0), float(0.92));
    const causticPattern = baseCausticPattern
        .mul(float(1).sub(cymBlend))
        .add(faradayRidge.mul(cymBlend));

    const sunElev = tslClamp(uCausticsSunDir.y, float(0), float(1));
    const causticTint = vec3(
        uCausticsSunColor.r.mul(0.72).add(0.10),
        uCausticsSunColor.g.mul(0.92).add(0.20),
        uCausticsSunColor.b.mul(1.02).add(0.28),
    );
    const strength = prox
        .mul(orientW)
        .mul(sunElev)
        .mul(uCausticsIntensity)
        .mul(uCausticsEnabled)
        .mul(causticPattern.mul(0.72).add(0.28));
    const node = causticTint.mul(strength);

    const uniforms = {
        uCausticsEnabled,
        uCausticsIntensity,
        uCausticsRange,
        uCausticsSunDir,
        uCausticsSunColor,
        uCausticsTimeOffset,
        uCymaticEnabled,
        uCymaticParams,
        uBasinBounds,
        uBasinY,
        uBasinActive,
    };

    return {
        node,
        uniforms,
        rangeM: CAUSTICS_RANGE_M,
        maxBasins: CAUSTICS_MAX_BASINS,
        get active() {
            return uCausticsEnabled.value > 0;
        },
        /**
         * @param {{
         *   enabled?: boolean,
         *   clayMode?: boolean,
         *   basins?: Array<any>,
         *   sunDirection?: any,
         *   sunColor?: any,
         *   intensity?: number,
         *   timeSec?: number,
         * }} [state]
         */
        update(state = {}) {
            if (state.basins !== undefined) {
                const next = normalizeCausticsBasins(state.basins);
                for (let i = 0; i < CAUSTICS_MAX_BASINS; i++) {
                    const b = next[i];
                    if (b) {
                        uBasinBounds[i].value.set(b.minX, b.minZ, b.maxX, b.maxZ);
                        uBasinY[i].value = b.floorY;
                        uBasinActive[i].value = 1;
                    } else {
                        uBasinBounds[i].value.set(0, 0, 0, 0);
                        uBasinY[i].value = 0;
                        uBasinActive[i].value = 0;
                    }
                }
            }
            if (state.sunDirection !== undefined) {
                const d = normalizeCausticsDirection(state.sunDirection);
                uCausticsSunDir.value.set(d[0], d[1], d[2]);
            }
            if (state.sunColor !== undefined) {
                const c = normalizeCausticsColor(state.sunColor);
                uCausticsSunColor.value.setRGB(c[0], c[1], c[2]);
            }
            if (state.intensity !== undefined && Number.isFinite(state.intensity)) {
                uCausticsIntensity.value = Math.max(0, state.intensity);
            }
            if (state.timeSec !== undefined && Number.isFinite(state.timeSec)) {
                uCausticsTimeOffset.value = state.timeSec;
            }
            const anyBasin = uBasinActive.some((u) => u.value > 0);
            const shouldEnable = state.enabled !== false && state.clayMode !== true && anyBasin;
            uCausticsEnabled.value = shouldEnable ? 1 : 0;
        },
        /**
         * Configure optional Faraday standing-wave cymatic caustic modulation.
         * @param {{ enabled?: boolean, m?: number, n?: number, polarMix?: number, drive?: number }} [cymState]
         */
        setCymaticState(cymState = {}) {
            if (!cymState || typeof cymState !== 'object') {
                uCymaticEnabled.value = 0;
                return;
            }
            if (cymState.enabled !== undefined) {
                uCymaticEnabled.value = cymState.enabled ? 1 : 0;
            }
            if (Number.isFinite(cymState.m)) {
                uCymaticParams.value.x = clamp(cymState.m, 0, 12);
            }
            if (Number.isFinite(cymState.n)) {
                uCymaticParams.value.y = clamp(cymState.n, 1, 12);
            }
            if (Number.isFinite(cymState.polarMix)) {
                uCymaticParams.value.z = clamp(cymState.polarMix, 0, 1);
            }
            if (Number.isFinite(cymState.drive)) {
                uCymaticParams.value.w = clamp(cymState.drive, 0, 2);
            }
        },
        dispose() {
            uCausticsEnabled.value = 0;
            uCymaticEnabled.value = 0;
        },
    };
}

function waterNormalTexture() {
    const size = 32;
    const data = new Uint8Array(size * size * 4);
    for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
            const u = (x + 0.5) / size;
            const v = (y + 0.5) / size;
            const nx = Math.sin(u * Math.PI * 6) * 0.35 + Math.cos(v * Math.PI * 4) * 0.2;
            const ny = Math.cos(u * Math.PI * 5) * 0.3 + Math.sin(v * Math.PI * 7) * 0.18;
            const i = (y * size + x) * 4;
            data[i] = Math.round((nx * 0.5 + 0.5) * 255);
            data[i + 1] = Math.round((ny * 0.5 + 0.5) * 255);
            data[i + 2] = 255;
            data[i + 3] = 255;
        }
    }
    const texture = new T.DataTexture(data, size, size, T.RGBAFormat);
    texture.wrapS = texture.wrapT = T.RepeatWrapping;
    texture.colorSpace = T.NoColorSpace;
    texture.needsUpdate = true;
    return texture;
}

function shorelineGeometry(basin) {
    const width = Math.max(0.4, basin.maxX - basin.minX);
    const depth = Math.max(0.4, basin.maxZ - basin.minZ);
    const geo = new T.PlaneGeometry(width, depth, 12, 12);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.getAttribute('position');
    const colors = new Float32Array(pos.count * 3);
    const alphas = new Float32Array(pos.count);
    for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i);
        const z = pos.getZ(i);
        const edge = Math.min(width * 0.5 - Math.abs(x), depth * 0.5 - Math.abs(z));
        const fade = Math.max(0, Math.min(1, edge / 0.55));
        colors[i * 3] = fade;
        colors[i * 3 + 1] = fade;
        colors[i * 3 + 2] = fade;
        alphas[i] = 0.28 + 0.64 * fade;
        pos.setY(i, 0.012 * Math.sin((x + basin.minX) * 1.7) * Math.cos((z + basin.minZ) * 1.3));
    }
    geo.setAttribute('color', new T.BufferAttribute(colors, 3));
    geo.setAttribute('shore', new T.BufferAttribute(alphas, 1));
    geo.computeVertexNormals();
    return geo;
}

function fallbackMaterial(palette) {
    // WaterMesh needs a native WebGPU backend. WebGL2 and software paths use
    // MeshStandardMaterial, which this renderer already draws for the building.
    const color = palette?.water || [0.18, 0.40, 0.46];
    const mat = new T.MeshStandardMaterial({
        color: new T.Color(color[0], color[1], color[2]),
        roughness: 0.08,
        metalness: 0.12,
        transparent: true,
        opacity: 0.78,
        depthWrite: false,
        vertexColors: true,
        envMapIntensity: 1.35,
    });
    mat.userData = { materialKey: 'water_basin', isWater: true };
    return mat;
}

/**
 * Create render-only water surfaces for resolved reflecting basins.
 * On native non-constrained WebGPU, also supports optional TSL shoreline caustics
 * when `options.caustics !== false` and `options.tsl` is provided (or lazily loaded by caller).
 *
 * @param {Array<any>} basins
 * @param {{
 *   palette?: any,
 *   sun?: number[],
 *   sunColor?: any,
 *   webgpu?: boolean,
 *   constrainedWebGPU?: boolean,
 *   clayMode?: boolean,
 *   quality?: string,
 *   caustics?: boolean,
 *   tsl?: any,
 * }} [options]
 */
export function createWaterSurface(basins, options = {}) {
    const group = new T.Group();
    group.name = 'cantus-water';
    const palette = options.palette;
    const sun = options.sun || [0.83, 0.53, 0.176];
    const native = Boolean(options.webgpu && !options.constrainedWebGPU);
    /** @type {Array<any>} */
    const meshes = [];
    let normals = null;
    if (!Array.isArray(basins) || basins.length === 0) {
        return {
            group,
            meshes,
            basins: [],
            caustics: null,
            dispose() {},
            setSun() {},
            setCausticsEnabled() {},
            setCymaticState() {},
        };
    }
    const caustics = native && options.caustics !== false && options.tsl
        ? buildShorelineCausticsNode(options.tsl, basins, {
            enabled: options.clayMode !== true,
            clayMode: options.clayMode,
            sunDirection: sun,
            sunColor: options.sunColor ?? 0xffe4bc,
        })
        : null;
    if (native) normals = waterNormalTexture();
    for (const basin of basins) {
        const geo = shorelineGeometry(basin);
        let mesh;
        if (native && normals) {
            try {
                mesh = new WaterMesh(geo, {
                    waterNormals: normals,
                    alpha: 0.86,
                    size: 1.4,
                    resolutionScale: options.quality === 'high' ? 0.5 : 0.35,
                    sunColor: options.sunColor || 0xffe4bc,
                    sunDirection: new T.Vector3(sun[0], sun[1], sun[2]),
                    waterColor: new T.Color(...(palette?.water || [0.22, 0.38, 0.42])),
                    distortionScale: 8,
                });
            } catch {
                mesh = new T.Mesh(geo, fallbackMaterial(palette));
            }
        } else {
            mesh = new T.Mesh(geo, fallbackMaterial(palette));
        }
        mesh.name = basin.id;
        mesh.position.set(
            (basin.minX + basin.maxX) * 0.5,
            basin.floorY + 0.015,
            (basin.minZ + basin.maxZ) * 0.5,
        );
        mesh.receiveShadow = true;
        mesh.castShadow = false;
        mesh.renderOrder = 1;
        mesh.userData = { basinId: basin.id, roomId: basin.roomId, renderOnly: true };
        group.add(mesh);
        meshes.push(mesh);
    }
    return {
        group,
        meshes,
        basins,
        caustics,
        setSun(direction, colorHex) {
            for (const mesh of meshes) {
                if (mesh.isWaterMesh && mesh.sunDirection) {
                    mesh.sunDirection.value.set(direction[0], direction[1], direction[2]);
                    if (colorHex != null) mesh.sunColor.value.setHex(colorHex);
                }
            }
            caustics?.update({
                sunDirection: direction,
                sunColor: colorHex ?? undefined,
            });
        },
        setCausticsEnabled(enabled, clayMode = false) {
            caustics?.update({ enabled, clayMode, basins });
        },
        setCymaticState(cymState) {
            caustics?.setCymaticState?.(cymState);
        },
        dispose() {
            caustics?.dispose();
            for (const mesh of meshes) {
                mesh.geometry?.dispose();
                if (mesh.material && !mesh.material.isWaterMaterial) mesh.material.dispose?.();
            }
            normals?.dispose();
            group.clear();
        },
    };
}
