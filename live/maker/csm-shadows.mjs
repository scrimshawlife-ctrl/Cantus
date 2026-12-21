// @ts-check
// Cascaded Shadow Maps (CSMShadowNode) for native WebGPU and deterministic
// world-space warm architectural grazing wash lights for Twilight mode.

import * as T from 'three';
import { CSMShadowNode } from 'three/addons/csm/CSMShadowNode.js';

const ARCHITECTURAL_WASH_COLOR = 0xffb974; // ~2900 K warm museum tungsten grazing wash
const MAX_ARCHITECTURAL_WASH_LIGHTS = 6;

const WASH_MOOD_PROFILES = Object.freeze({
    twilight: Object.freeze({
        color: ARCHITECTURAL_WASH_COLOR, // 2900 K museum tungsten grazing wash
        intensityMultiplier: 1.0,
        distanceMultiplier: 1.0,
        yOffsetFactor: 1.0,
    }),
    chiaroscuro: Object.freeze({
        color: 0xff9f4a, // 2400 K rich amber candlelight / brazier uplight pools
        intensityMultiplier: 1.35,
        distanceMultiplier: 1.05,
        yOffsetFactor: 0.45,
    }),
    nocturne: Object.freeze({
        color: 0xffc068, // glowing golden interior lantern illumination
        intensityMultiplier: 1.75,
        distanceMultiplier: 1.25,
        yOffsetFactor: 0.92,
    }),
});

/**
 * @param {number} v
 * @param {number} lo
 * @param {number} hi
 */
function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
}

/**
 * Extract a finite positive bounding radius from a Cantus bounds object.
 * @param {any} bounds
 */
function extractRadius(bounds) {
    if (Number.isFinite(bounds?.radius) && bounds.radius > 0) {
        return Number(bounds.radius);
    }
    const lo = bounds?.low || bounds?.min;
    const hi = bounds?.high || bounds?.max;
    if (Array.isArray(lo) && Array.isArray(hi) && lo.length >= 3 && hi.length >= 3) {
        const dx = Number(hi[0]) - Number(lo[0]);
        const dy = Number(hi[1]) - Number(lo[1]);
        const dz = Number(hi[2]) - Number(lo[2]);
        const r = Math.hypot(dx, dy, dz) * 0.5;
        if (Number.isFinite(r) && r > 0) return r;
    }
    return 24;
}

/**
 * Extract building center [x, y, z] from a Cantus bounds object.
 * @param {any} bounds
 * @returns {[number, number, number]}
 */
function extractCenter(bounds) {
    if (Array.isArray(bounds?.center) && bounds.center.length >= 3 && bounds.center.every(Number.isFinite)) {
        return [bounds.center[0], bounds.center[1], bounds.center[2]];
    }
    const lo = bounds?.low || bounds?.min;
    const hi = bounds?.high || bounds?.max;
    if (Array.isArray(lo) && Array.isArray(hi) && lo.length >= 3 && hi.length >= 3) {
        return [
            (Number(lo[0]) + Number(hi[0])) * 0.5,
            (Number(lo[1]) + Number(hi[1])) * 0.5,
            (Number(lo[2]) + Number(hi[2])) * 0.5,
        ];
    }
    return [0, 2, 0];
}

/**
 * Cleanly detach any custom shadowNode from a DirectionalLightShadow.
 * In Three.js 0.187 AnalyticLightNode.setupShadow(), customShadowNode is checked
 * with `!== undefined`, so deleting the property restores standard shadow maps cleanly.
 * @param {any} sunLight
 */
function detachShadowNode(sunLight) {
    if (sunLight?.shadow && 'shadowNode' in sunLight.shadow) {
        delete sunLight.shadow.shadowNode;
    }
}

/**
 * Resolve whether native, non-constrained WebGPU is active for CSM.
 * @param {any} options
 */
function isNativeWebGpuCapable(options) {
    if (!options) return false;
    if (options.headless || options.constrainedWebGPU || options.constrained) return false;
    if (options.renderer) {
        return Boolean(options.renderer.isWebGPURenderer && options.renderer.backend?.isWebGPUBackend);
    }
    if (options.webgpu !== undefined) return Boolean(options.webgpu);
    if (options.nativeWebGPU !== undefined) return Boolean(options.nativeWebGPU);
    if (options.rendererKind !== undefined) return options.rendererKind === 'webgpu';
    return false;
}

/**
 * Create a Cascaded Shadow Map rig using Three.js 0.187 CSMShadowNode on native
 * non-constrained WebGPU (quality !== 'low'), or cleanly detach on WebGL2 / constrained /
 * low / headless so standard single-frustum shadow maps remain active.
 *
 * @param {T.DirectionalLight | any} sunLight
 * @param {T.Camera | any} camera
 * @param {any} bounds
 * @param {{
 *   quality?: 'low' | 'default' | 'high' | string,
 *   renderer?: any,
 *   rendererKind?: string,
 *   webgpu?: boolean,
 *   nativeWebGPU?: boolean,
 *   constrainedWebGPU?: boolean,
 *   constrained?: boolean,
 *   headless?: boolean,
 *   mode?: 'practical' | 'uniform' | 'logarithmic' | 'custom',
 *   fade?: boolean,
 * }} [options]
 */
export function createCascadedShadowRig(sunLight, camera, bounds, options = {}) {
    const quality = options?.quality || 'default';
    const shouldActivate = Boolean(
        sunLight?.shadow &&
        camera &&
        quality !== 'low' &&
        isNativeWebGpuCapable(options),
    );

    if (!shouldActivate) {
        detachShadowNode(sunLight);
        return {
            active: false,
            csm: null,
            cascades: 0,
            maxFar: 0,
            lightMargin: 0,
            updateBounds() {},
            dispose() {
                detachShadowNode(sunLight);
            },
        };
    }

    const radius = extractRadius(bounds);
    const cascades = quality === 'high' ? 3 : 2;
    const maxFar = clamp(radius * 2.4, 38, 110);
    const lightMargin = Math.max(16, radius * 0.8);
    const mode = options?.mode || 'practical';

    const csm = new CSMShadowNode(sunLight, {
        cascades,
        maxFar,
        mode,
        lightMargin,
    });
    if (options?.fade !== undefined) {
        csm.fade = Boolean(options.fade);
    }

    // In Three.js 0.187, CSMShadowNode.setup() checks `if (this.camera === null) this._init(builder)`.
    // Binding `csm.camera = camera` up front lets callers inspect the camera immediately while
    // guarding `_init` on `mainFrustum === null` so cascades & per-cascade autoUpdate always initialize.
    const origSetup = csm.setup.bind(csm);
    /** @type {any} */ (csm).setup = (builder) => {
        if (csm.mainFrustum === null) {
            /** @type {any} */ (csm)._init({
                camera: builder?.camera || camera,
                renderer: builder?.renderer,
            });
            for (const lwLight of csm.lights) {
                if (lwLight?.shadow) {
                    lwLight.shadow.autoUpdate = true;
                    lwLight.shadow.needsUpdate = true;
                }
            }
        }
        return origSetup(builder);
    };
    csm.camera = camera;

    /** @type {any} */ (sunLight.shadow).shadowNode = csm;
    sunLight.shadow.needsUpdate = true;

    let disposed = false;

    return {
        active: true,
        csm,
        cascades,
        maxFar,
        lightMargin,
        /** @param {any} nextBounds */
        updateBounds(nextBounds) {
            if (disposed) return;
            const nextRadius = extractRadius(nextBounds);
            csm.maxFar = clamp(nextRadius * 2.4, 38, 110);
            csm.lightMargin = Math.max(16, nextRadius * 0.8);
            if (csm.mainFrustum && csm.camera) {
                csm.updateFrustums();
            }
            for (const lwLight of csm.lights) {
                if (lwLight?.shadow) {
                    lwLight.shadow.needsUpdate = true;
                }
            }
        },
        dispose() {
            if (disposed) return;
            disposed = true;
            for (const lwLight of csm.lights) {
                lwLight?.shadow?.dispose?.();
            }
            csm.dispose();
            if (sunLight?.shadow && /** @type {any} */ (sunLight.shadow).shadowNode === csm) {
                detachShadowNode(sunLight);
            }
        },
    };
}

/**
 * Compute polygon centroid and unsigned area in XZ.
 * @param {any} poly
 */
function polygonMetricsXZ(poly) {
    if (!Array.isArray(poly) || poly.length < 3) return null;
    let sumX = 0;
    let sumZ = 0;
    let count = 0;
    let area2 = 0;
    for (let i = 0; i < poly.length; i++) {
        const p0 = poly[i];
        const p1 = poly[(i + 1) % poly.length];
        if (!Array.isArray(p0) || p0.length < 2 || !Number.isFinite(p0[0]) || !Number.isFinite(p0[1])) continue;
        sumX += p0[0];
        sumZ += p0[1];
        count++;
        if (Array.isArray(p1) && p1.length >= 2 && Number.isFinite(p1[0]) && Number.isFinite(p1[1])) {
            area2 += p0[0] * p1[1] - p1[0] * p0[1];
        }
    }
    if (count === 0) return null;
    return {
        cx: sumX / count,
        cz: sumZ / count,
        area: Math.abs(area2) * 0.5,
    };
}

/**
 * Deterministically compute up to 6 bounded world-space architectural grazing wash
 * PointLights placed near interior colonnade piers, galleries, and lantern chambers
 * (derived from model.rooms / model.elements, NEVER camera-attached), with per-mood
 * tuning for Twilight (2900 K), Chiaroscuro (2400 K low brazier pools), and Nocturne
 * (glowing golden interior lanterns).
 *
 * @param {any} model
 * @param {any} bounds
 * @param {{
 *   enabled?: boolean,
 *   mode?: 'twilight' | 'chiaroscuro' | 'nocturne' | string,
 *   maxLights?: number,
 *   color?: number,
 *   intensityScale?: number,
 * }} [options]
 */
export function buildArchitecturalWashLights(model, bounds, options = {}) {
    const group = new T.Group();
    group.name = 'cantus-architectural-wash';

    const maxLights = clamp(
        Number.isFinite(options?.maxLights) ? Math.round(Number(options.maxLights)) : MAX_ARCHITECTURAL_WASH_LIGHTS,
        0,
        MAX_ARCHITECTURAL_WASH_LIGHTS,
    );
    const hasCustomColor = Number.isFinite(options?.color);
    const customColor = hasCustomColor ? Number(options.color) : ARCHITECTURAL_WASH_COLOR;
    const intensityScale = Number.isFinite(options?.intensityScale) ? Math.max(0, Number(options.intensityScale)) : 1.0;

    const radius = extractRadius(bounds);
    const [bCx, , bCz] = extractCenter(bounds);
    const minSpacing = clamp(radius * 0.22, 4.5, 11.0);

    /**
     * @typedef {{
     *   id: string,
     *   priority: number,
     *   score: number,
     *   x: number,
     *   y: number,
     *   floorY: number,
     *   z: number,
     *   intensity: number,
     *   distance: number,
     * }} WashCandidate
     */

    /** @type {WashCandidate[]} */
    const candidates = [];

    const rooms = Array.isArray(model?.rooms) ? model.rooms : [];
    for (const room of rooms) {
        if (!room || (room.kind !== 'interior' && room.kind !== 'covered-exterior')) continue;
        const poly = polygonMetricsXZ(room.polygonXZ);
        if (!poly) continue;
        const floorY = Number.isFinite(room.floorY) ? Number(room.floorY) : 0;
        const ceilingY = Number.isFinite(room.ceilingY) ? Number(room.ceilingY) : floorY + 3.4;
        const clearH = Math.max(2.2, ceilingY - floorY);
        const isLantern =
            clearH >= 5.0 ||
            /lantern/i.test(String(room.id || '')) ||
            /lantern/i.test(String(room.name || ''));

        if (isLantern) {
            candidates.push({
                id: `wash-lantern-${room.id || candidates.length}`,
                priority: 0,
                score: clearH * 10 + poly.area,
                x: poly.cx,
                y: floorY + clamp(clearH * 0.52, 2.2, 5.2),
                floorY,
                z: poly.cz,
                intensity: 16.0 * intensityScale,
                distance: 22.0,
            });
        } else {
            const isCovered = room.kind === 'covered-exterior';
            candidates.push({
                id: `wash-room-${room.id || candidates.length}`,
                priority: isCovered ? 2 : 1,
                score: poly.area,
                x: poly.cx,
                y: floorY + clamp(clearH * 0.68, 1.9, 3.6),
                floorY,
                z: poly.cz,
                intensity: (isCovered ? 9.5 : 11.5) * intensityScale,
                distance: isCovered ? 15.0 : 17.5,
            });
        }
    }

    const elements = Array.isArray(model?.elements) ? model.elements : [];
    for (const el of elements) {
        if (!el || el.structuralRole === 'site' || el.roomId === 'site') continue;
        const lo = el.bounds?.low;
        const hi = el.bounds?.high;
        if (!Array.isArray(lo) || !Array.isArray(hi) || lo.length < 3 || hi.length < 3) continue;
        if (!lo.every(Number.isFinite) || !hi.every(Number.isFinite)) continue;

        const kind = String(el.kind || '').toLowerCase();
        if (kind === 'lantern') {
            const cx = (lo[0] + hi[0]) * 0.5;
            const cz = (lo[2] + hi[2]) * 0.5;
            const h = Math.max(2.0, hi[1] - lo[1]);
            candidates.push({
                id: `wash-el-lantern-${el.id || candidates.length}`,
                priority: 0,
                score: h * 8,
                x: cx,
                y: lo[1] + clamp(h * 0.45, 2.0, 4.8),
                floorY: lo[1],
                z: cz,
                intensity: 15.0 * intensityScale,
                distance: 21.0,
            });
        } else if (kind === 'pier' || kind === 'column') {
            const cx = (lo[0] + hi[0]) * 0.5;
            const cz = (lo[2] + hi[2]) * 0.5;
            const h = Math.max(1.8, hi[1] - lo[1]);
            // Offset slightly away from solid pier core toward building interior so light grazes the masonry face
            const toCenterX = bCx - cx;
            const toCenterZ = bCz - cz;
            const len = Math.hypot(toCenterX, toCenterZ) || 1;
            const halfW = Math.max(Math.abs(hi[0] - lo[0]), Math.abs(hi[2] - lo[2])) * 0.5;
            const offset = halfW + 0.45;
            candidates.push({
                id: `wash-pier-${el.id || candidates.length}`,
                priority: 3,
                score: h * 4,
                x: cx + (toCenterX / len) * offset,
                y: lo[1] + clamp(h * 0.62, 1.6, 3.2),
                floorY: lo[1],
                z: cz + (toCenterZ / len) * offset,
                intensity: 8.5 * intensityScale,
                distance: 14.0,
            });
        }
    }

    // Deterministic sort: priority asc, score desc, id asc
    candidates.sort((a, b) => a.priority - b.priority || b.score - a.score || a.id.localeCompare(b.id));

    /** @type {WashCandidate[]} */
    const selected = [];
    for (const c of candidates) {
        if (selected.length >= maxLights) break;
        const tooClose = selected.some((s) => Math.hypot(s.x - c.x, s.z - c.z) < minSpacing);
        if (tooClose) continue;
        selected.push(c);
    }

    // Second pass with relaxed spacing if building is compact and we still have headroom
    if (selected.length < Math.min(3, maxLights)) {
        const relaxedSpacing = minSpacing * 0.5;
        for (const c of candidates) {
            if (selected.length >= maxLights) break;
            if (selected.includes(c)) continue;
            const tooClose = selected.some((s) => Math.hypot(s.x - c.x, s.z - c.z) < relaxedSpacing);
            if (tooClose) continue;
            selected.push(c);
        }
    }

    // Fallback for bare geometry models with no rooms or piers
    if (selected.length === 0 && maxLights > 0 && bounds) {
        const floorY = Number.isFinite(bounds?.low?.[1]) ? Number(bounds.low[1]) : 0;
        selected.push({
            id: 'wash-center-fallback',
            priority: 4,
            score: 1,
            x: bCx,
            y: floorY + 2.4,
            floorY,
            z: bCz,
            intensity: 11.0 * intensityScale,
            distance: 18.0,
        });
    }

    /**
     * @param {string | undefined} mode
     * @returns {'twilight' | 'chiaroscuro' | 'nocturne'}
     */
    const resolveMood = (mode) => {
        if (mode === 'chiaroscuro' || mode === 'nocturne' || mode === 'twilight') {
            return mode;
        }
        return 'twilight';
    };

    const initialEnabled = Boolean(options?.enabled ?? false);
    /** @type {'twilight' | 'chiaroscuro' | 'nocturne'} */
    let activeMode = resolveMood(options?.mode);
    /** @type {Array<{ light: T.PointLight, baseIntensity: number, baseDistance: number, baseY: number, floorY: number }>} */
    const entries = [];
    /** @type {T.PointLight[]} */
    const lights = [];

    for (const c of selected) {
        const light = new T.PointLight(customColor, 0, c.distance, 2);
        light.name = c.id;
        light.position.set(c.x, c.y, c.z);
        light.castShadow = false;
        light.visible = false;
        group.add(light);
        entries.push({
            light,
            baseIntensity: c.intensity,
            baseDistance: c.distance,
            baseY: c.y,
            floorY: c.floorY,
        });
        lights.push(light);
    }

    /**
     * @param {boolean} enabled
     * @param {'twilight' | 'chiaroscuro' | 'nocturne' | string} [mode='twilight']
     */
    const applyMood = (enabled, mode = 'twilight') => {
        const next = Boolean(enabled);
        const moodKey = resolveMood(mode);
        activeMode = moodKey;
        const profile = WASH_MOOD_PROFILES[moodKey];
        const lightColor = moodKey === 'twilight' && hasCustomColor ? customColor : profile.color;

        group.visible = next;
        for (const entry of entries) {
            entry.light.color.setHex(lightColor);
            entry.light.distance = entry.baseDistance * profile.distanceMultiplier;
            const relY = Math.max(0.65, (entry.baseY - entry.floorY) * profile.yOffsetFactor);
            entry.light.position.y = entry.floorY + relY;
            entry.light.visible = next;
            entry.light.intensity = next ? entry.baseIntensity * profile.intensityMultiplier : 0;
        }
        return next;
    };

    applyMood(initialEnabled, activeMode);

    return {
        group,
        lights,
        /**
         * @param {boolean} enabled
         * @param {'twilight' | 'chiaroscuro' | 'nocturne' | string} [mode='twilight']
         */
        setEnabled(enabled, mode = 'twilight') {
            return applyMood(enabled, mode);
        },
        isEnabled() {
            return group.visible;
        },
        getMode() {
            return activeMode;
        },
        dispose() {
            for (const entry of entries) {
                entry.light.dispose?.();
            }
            group.clear();
            entries.length = 0;
            lights.length = 0;
        },
    };
}
