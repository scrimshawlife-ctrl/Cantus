// @ts-check
// CIE Standard Overcast Sky Daylight Audit (DF% & working-plane illuminance lux).
//
// Evaluates Daylight Factor (DF%) and horizontal illuminance (lux) at 0.85 m AFF
// on a 1.0 m floor grid per room via deterministic SAH BVH hemisphere raycasting
// (CIE overcast sky luminance L(theta) = Lz * (1 + 2*sin(theta)) / 3) plus
// energy-conserving BRS split-flux internally reflected bounce (IRC).
// Also bakes false-color DF% floor overlays onto PR 1B per-element uv1 charts.

import { tessellateBuildingModel } from './craft.mjs';
import { buildSahBvh, intersectBvh } from './path-tracer.mjs';

export const DAYLIGHT_WORKPLANE_M = 0.85;
export const DAYLIGHT_GRID_SPACING_M = 1.0;
export const DAYLIGHT_EXTERIOR_LUX = 10000;
export const DAYLIGHT_GLAZING_TRANSMITTANCE = 0.78;
export const DAYLIGHT_DEFAULT_RAY_COUNT = 64;

const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));

/**
 * @param {number} v
 * @param {number} lo
 * @param {number} hi
 */
function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
}

/**
 * @param {number} x
 * @param {number} z
 * @param {number[][]} poly
 */
function pointInPoly2D(x, z, poly) {
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
        const xi = poly[i][0];
        const zi = poly[i][1];
        const xj = poly[j][0];
        const zj = poly[j][1];
        const intersect = zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi + 1e-12) + xi;
        if (intersect) inside = !inside;
    }
    return inside;
}

/**
 * Build a deterministic Fibonacci upper-hemisphere ray bank weighted by the
 * CIE Standard Overcast Sky luminance distribution:
 *   L(theta) = Lz * (1 + 2 * sin(theta)) / 3
 *   dE_h     ~ L(theta) * sin(theta) * dOmega
 * Normalized so an unobstructed sky yields exact sum(weights) === 1.0 (100% SC).
 *
 * @param {number} [rayCount=DAYLIGHT_DEFAULT_RAY_COUNT]
 */
export function buildCieOvercastRayBank(rayCount = DAYLIGHT_DEFAULT_RAY_COUNT) {
    const n = Math.max(16, Math.min(256, Math.floor(rayCount)));
    const dirs = new Float32Array(n * 3);
    const weights = new Float32Array(n);
    let weightSum = 0;

    for (let k = 0; k < n; k++) {
        const sinTheta = (k + 0.5) / n;
        const cosTheta = Math.sqrt(Math.max(0, 1 - sinTheta * sinTheta));
        const phi = k * GOLDEN_ANGLE;
        dirs[k * 3] = cosTheta * Math.cos(phi);
        dirs[k * 3 + 1] = sinTheta;
        dirs[k * 3 + 2] = cosTheta * Math.sin(phi);
        // CIE Standard Overcast Sky horizontal illuminance contribution
        const w = ((1 + 2 * sinTheta) / 3) * sinTheta;
        weights[k] = w;
        weightSum += w;
    }

    const invSum = weightSum > 0 ? 1 / weightSum : 1 / n;
    for (let k = 0; k < n; k++) {
        weights[k] *= invSum;
    }

    return { count: n, dirs, weights };
}

/**
 * Generate 1.0 m working-plane grid points inside a room's polygonXZ at floorY + 0.85 m.
 * Falls back to the polygon centroid if a narrow room misses lattice intersections.
 *
 * @param {any} room
 * @param {number} spacingM
 * @param {number} workplaneM
 */
function sampleRoomFloorGrid(room, spacingM, workplaneM) {
    const poly = Array.isArray(room?.polygonXZ) ? room.polygonXZ : [];
    if (poly.length < 3) return [];
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    let sumX = 0, sumZ = 0;
    for (const p of poly) {
        const x = p[0], z = p[1];
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (z < minZ) minZ = z;
        if (z > maxZ) maxZ = z;
        sumX += x;
        sumZ += z;
    }
    if (!Number.isFinite(minX)) return [];
    const y = (Number.isFinite(room.floorY) ? room.floorY : 0) + workplaneM;
    /** @type {Array<{ x: number, y: number, z: number }>} */
    const pts = [];

    const startX = Math.floor(minX / spacingM) * spacingM + spacingM * 0.5;
    const startZ = Math.floor(minZ / spacingM) * spacingM + spacingM * 0.5;
    for (let z = startZ; z <= maxZ; z += spacingM) {
        for (let x = startX; x <= maxX; x += spacingM) {
            if (pointInPoly2D(x, z, poly)) {
                pts.push({ x, y, z });
            }
        }
    }

    if (pts.length === 0) {
        const cx = sumX / poly.length;
        const cz = sumZ / poly.length;
        pts.push({ x: cx, y, z: cz });
    }
    return pts;
}

/**
 * Compute mean linear reflectance of a BVH material index.
 * @param {ReturnType<typeof buildSahBvh>} bvh
 * @param {number} matIdx
 */
function materialReflectance(bvh, matIdx) {
    const off = matIdx * 8;
    if (!bvh.matFloat32 || off + 2 >= bvh.matFloat32.length) return 0.45;
    const r = bvh.matFloat32[off];
    const g = bvh.matFloat32[off + 1];
    const b = bvh.matFloat32[off + 2];
    return clamp(0.2126 * r + 0.7152 * g + 0.0722 * b, 0.12, 0.78);
}

/**
 * Round to 2 decimal places safely.
 * @param {number} v
 */
function round2(v) {
    return Math.round((Number.isFinite(v) ? v : 0) * 100) / 100;
}

/**
 * Compute CIE Standard Overcast Sky Daylight Audit (DF% & lux at 0.85 m AFF on 1.0 m grid)
 * over a Cantus BuildingModel (or synthetic architectural rooms + BVH).
 *
 * @param {any} model
 * @param {any} [tessOrBvh=null] - Prebuilt BVH, tessellation (`tess.buffers`), or null (auto-tessellates model)
 * @param {{ gridSpacingM?: number, workplaneHeightM?: number, exteriorLux?: number, rayCount?: number, glazingTransmittance?: number }} [options]
 */
export function computeDaylightAudit(model, tessOrBvh = null, options = {}) {
    const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const gridSpacingM = clamp(Number.isFinite(options.gridSpacingM) ? options.gridSpacingM : DAYLIGHT_GRID_SPACING_M, 0.25, 4.0);
    const workplaneHeightM = clamp(Number.isFinite(options.workplaneHeightM) ? options.workplaneHeightM : DAYLIGHT_WORKPLANE_M, 0.2, 2.0);
    const exteriorLux = clamp(Number.isFinite(options.exteriorLux) ? options.exteriorLux : DAYLIGHT_EXTERIOR_LUX, 1000, 100000);
    const glazingTau = clamp(Number.isFinite(options.glazingTransmittance) ? options.glazingTransmittance : DAYLIGHT_GLAZING_TRANSMITTANCE, 0.2, 1.0);
    const rayBank = buildCieOvercastRayBank(options.rayCount ?? DAYLIGHT_DEFAULT_RAY_COUNT);

    let bvh = null;
    if (tessOrBvh && tessOrBvh.bvhFloat32 && tessOrBvh.triFloat32) {
        bvh = tessOrBvh;
    } else if (tessOrBvh && tessOrBvh.buffers) {
        bvh = buildSahBvh(tessOrBvh, { clayMode: false, includeGlass: true });
    } else if (model && Array.isArray(model.elements)) {
        const tess = tessellateBuildingModel(model, { quality: 'default', clayMode: false });
        bvh = buildSahBvh(tess, { clayMode: false, includeGlass: true });
    } else {
        bvh = buildSahBvh([]);
    }

    const rooms = Array.isArray(model?.rooms) ? model.rooms : [];
    /** @type {Array<{ roomId: string, x: number, y: number, z: number, scPct: number, ircPct: number, dfPct: number, lux: number }>} */
    const allSamples = [];
    /** @type {Array<{ roomId: string, roomName: string, kind: string, sampleCount: number, meanDfPct: number, minDfPct: number, maxDfPct: number, meanLux: number, minLux: number, maxLux: number, uniformityRatio: number }>} */
    const roomSummaries = [];

    const rayDir = [0, 1, 0];
    const rayOrigin = [0, 0, 0];

    for (const room of rooms) {
        if (!room || !Array.isArray(room.polygonXZ) || room.polygonXZ.length < 3) continue;
        // Skip distant exterior site perimeter rooms if named/typed as pure site datum
        if (room.id === 'site' || room.kind === 'site') continue;

        const gridPts = sampleRoomFloorGrid(room, gridSpacingM, workplaneHeightM);
        if (!gridPts.length) continue;

        const rawSC = new Float32Array(gridPts.length);
        let roomScSum = 0;
        let roomReflSum = 0;
        let roomHitCount = 0;

        for (let pi = 0; pi < gridPts.length; pi++) {
            const pt = gridPts[pi];
            rayOrigin[0] = pt.x;
            rayOrigin[1] = pt.y;
            rayOrigin[2] = pt.z;

            // Deterministic per-grid-point azimuthal rotation avoids narrow-aperture aliasing
            const hash = (Math.imul(Math.round(pt.x * 10), 73856093) ^ Math.imul(Math.round(pt.z * 10), 19349663)) & 1023;
            const twist = (hash / 1024) * 2 * Math.PI;
            const cosT = Math.cos(twist);
            const sinT = Math.sin(twist);

            let sc = 0;
            for (let ri = 0; ri < rayBank.count; ri++) {
                const bx = rayBank.dirs[ri * 3];
                const by = rayBank.dirs[ri * 3 + 1];
                const bz = rayBank.dirs[ri * 3 + 2];
                rayDir[0] = bx * cosT - bz * sinT;
                rayDir[1] = by;
                rayDir[2] = bx * sinT + bz * cosT;

                // Test opaque blockers first (skipTransparent: true)
                const opaqueHit = intersectBvh(bvh, rayOrigin, rayDir, 1e5, {
                    tMin: 0.05,
                    anyHit: true,
                    skipTransparent: true,
                });

                if (!opaqueHit) {
                    // Unobstructed sky: check if ray crosses clear glazing for realistic transmittance
                    const glassHit = intersectBvh(bvh, rayOrigin, rayDir, 1e5, {
                        tMin: 0.05,
                        anyHit: true,
                        skipTransparent: false,
                    });
                    const tau = glassHit && glassHit.transmission > 0.5 ? glazingTau : 1.0;
                    sc += rayBank.weights[ri] * tau;
                } else {
                    roomReflSum += materialReflectance(bvh, opaqueHit.materialIndex);
                    roomHitCount++;
                }
            }

            rawSC[pi] = clamp(sc, 0, 1);
            roomScSum += rawSC[pi];
        }

        const meanSC = roomScSum / gridPts.length;
        const meanRefl = roomHitCount > 0 ? clamp(roomReflSum / roomHitCount, 0.15, 0.72) : 0.45;
        // BRS split-flux internally reflected component (IRC) bounded by energy conservation
        const enclosure = clamp(1 - meanSC, 0, 0.96);
        const bounceGain = (meanRefl * enclosure) / Math.max(0.08, 1 - meanRefl * enclosure);
        const roomIrc = meanSC * bounceGain * 0.55;

        let dfSum = 0;
        let dfMin = Infinity;
        let dfMax = -Infinity;

        for (let pi = 0; pi < gridPts.length; pi++) {
            const pt = gridPts[pi];
            const sc = rawSC[pi];
            const localIrc = roomIrc * (0.85 + 0.15 * clamp(sc / Math.max(0.01, meanSC), 0, 2));
            const dfPct = clamp((sc + localIrc) * 100, 0, 100);
            const lux = (dfPct / 100) * exteriorLux;
            dfSum += dfPct;
            if (dfPct < dfMin) dfMin = dfPct;
            if (dfPct > dfMax) dfMax = dfPct;
            allSamples.push({
                roomId: room.id,
                x: pt.x,
                y: pt.y,
                z: pt.z,
                scPct: round2(sc * 100),
                ircPct: round2(localIrc * 100),
                dfPct: round2(dfPct),
                lux: Math.round(lux),
            });
        }

        const meanDfPct = dfSum / gridPts.length;
        const uniformityRatio = meanDfPct > 1e-4 ? clamp(dfMin / meanDfPct, 0, 1) : 0;

        roomSummaries.push({
            roomId: String(room.id),
            roomName: String(room.name || room.id),
            kind: String(room.kind || 'interior'),
            sampleCount: gridPts.length,
            meanDfPct: round2(meanDfPct),
            minDfPct: round2(dfMin),
            maxDfPct: round2(dfMax),
            meanLux: Math.round((meanDfPct / 100) * exteriorLux),
            minLux: Math.round((dfMin / 100) * exteriorLux),
            maxLux: Math.round((dfMax / 100) * exteriorLux),
            uniformityRatio: round2(uniformityRatio),
        });
    }

    let overallSum = 0;
    let overallMin = Infinity;
    let overallMax = -Infinity;
    for (const s of allSamples) {
        overallSum += s.dfPct;
        if (s.dfPct < overallMin) overallMin = s.dfPct;
        if (s.dfPct > overallMax) overallMax = s.dfPct;
    }
    const sampleCount = allSamples.length;
    const meanDfPct = sampleCount > 0 ? overallSum / sampleCount : 0;
    const minDfPct = sampleCount > 0 ? overallMin : 0;
    const maxDfPct = sampleCount > 0 ? overallMax : 0;
    const uniformityRatio = meanDfPct > 1e-4 ? clamp(minDfPct / meanDfPct, 0, 1) : 0;
    const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();

    const summary = {
        standard: 'CIE Standard Overcast Sky',
        workplaneHeightM,
        gridSpacingM,
        exteriorLux,
        sampleCount,
        meanDfPct: round2(meanDfPct),
        minDfPct: round2(minDfPct),
        maxDfPct: round2(maxDfPct),
        meanLux: Math.round((meanDfPct / 100) * exteriorLux),
        minLux: Math.round((minDfPct / 100) * exteriorLux),
        maxLux: Math.round((maxDfPct / 100) * exteriorLux),
        uniformityRatio: round2(uniformityRatio),
        rooms: roomSummaries,
    };

    return {
        ...summary,
        computeMs: round2(t1 - t0),
        samples: allSamples,
        summary,
    };
}

/**
 * Extract compact, JSON-safe daylight audit summary (for Design.json / ZIP report export).
 * @param {ReturnType<typeof computeDaylightAudit> | null} audit
 */
export function summarizeDaylightAudit(audit) {
    if (!audit) return null;
    if (audit.summary) return structuredClone(audit.summary);
    return {
        standard: audit.standard || 'CIE Standard Overcast Sky',
        workplaneHeightM: audit.workplaneHeightM ?? DAYLIGHT_WORKPLANE_M,
        gridSpacingM: audit.gridSpacingM ?? DAYLIGHT_GRID_SPACING_M,
        exteriorLux: audit.exteriorLux ?? DAYLIGHT_EXTERIOR_LUX,
        sampleCount: audit.sampleCount ?? 0,
        meanDfPct: audit.meanDfPct ?? 0,
        minDfPct: audit.minDfPct ?? 0,
        maxDfPct: audit.maxDfPct ?? 0,
        meanLux: audit.meanLux ?? 0,
        minLux: audit.minLux ?? 0,
        maxLux: audit.maxLux ?? 0,
        uniformityRatio: audit.uniformityRatio ?? 0,
        rooms: Array.isArray(audit.rooms) ? structuredClone(audit.rooms) : [],
    };
}

/**
 * Bake Daylight Audit DF% results onto PR 1B per-element uv1 charts as an RGBA atlas
 * for `surface-fields.mjs` false-color floor visualization.
 *   R = perceptual log-scaled DF% (log1p(dfPct) / log1p(100))
 *   G = floor mask (255 for upward floor charts normal.y > 0.5, 42 for walls/context)
 *   B = linear DF% (dfPct / 100)
 *   A = 255
 *
 * @param {ReturnType<typeof computeDaylightAudit>} audit
 * @param {Array<{ elementId: string, roomId: string, normal?: number[], center?: number[], px: number, py: number, pw: number, ph: number }>} charts
 * @param {number} [atlasSize=256]
 */
export function bakeDaylightFieldData(audit, charts = [], atlasSize = 256) {
    const size = Math.max(8, Math.floor(atlasSize));
    const data = new Uint8Array(size * size * 4);
    const owned = new Uint8Array(size * size);

    const roomMap = new Map();
    for (const r of audit?.rooms || []) {
        roomMap.set(r.roomId, r);
    }

    const logNorm = (dfPct) => clamp(Math.log1p(Math.max(0, dfPct)) / Math.log1p(100), 0, 1);

    const chartBytes = new Array(charts.length);
    for (let ci = 0; ci < charts.length; ci++) {
        const ch = charts[ci];
        const room = roomMap.get(ch.roomId);
        const dfPct = room ? room.meanDfPct : (audit?.meanDfPct ?? 0);
        const ny = Array.isArray(ch.normal) ? ch.normal[1] : 0;
        const isFloor = ny > 0.5;
        const r = Math.round(logNorm(dfPct) * 255);
        const g = isFloor ? 255 : 42;
        const b = Math.round(clamp(dfPct / 100, 0, 1) * 255);
        const rgb = [r, g, b];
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
