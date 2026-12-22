// Hybrid lighting for music-generated Cantus buildings.
// Baked irradiance, element inventory, harmonic glazing colour, and reflecting
// basins are derived from the current BuildingModel. Export tessellation is
// never given lightmap UVs; those live only on the runtime view meshes.

import * as T from 'three';
import { LightProbeGrid } from 'three/addons/lighting/LightProbeGrid.js';
import { LightMapper } from 'three/addons/lighting/LightMapper.js';
import { lightProbeGridIrradiance } from 'three/addons/tsl/lighting/LightProbeGridNode.js';
import { createPatchRadiositySession } from './webgpu-radiosity.mjs';

const BAKE_CACHE = new Map();
const BAKE_CACHE_LIMIT = 6;

export const SHADER_FAMILIES = Object.freeze([
    'dry-stone',
    'timber',
    'metal',
    'glass',
    'ground',
]);

export function shaderFamily(materialKey) {
    const key = String(materialKey || '');
    if (key === 'glazing_clear' || key === 'water_basin') return 'glass';
    if (key === 'bronze_patinated') return 'metal';
    if (key.startsWith('timber')) return 'timber';
    if (key.startsWith('court_') || key === 'foliage') return 'ground';
    if (key.startsWith('limestone') || key === 'plain_plaster') return 'dry-stone';
    return 'dry-stone';
}

export function lightMapIntensityFor(family, baked) {
    if (!baked) return 0;
    switch (family) {
        case 'dry-stone':
            return 1;
        case 'timber':
            return 0.92;
        case 'metal':
            return 0.38;
        case 'glass':
            return 0.18;
        case 'ground':
            return 0.86;
        default: {
            const exhaustive = family;
            throw Error(`Unknown shader family "${exhaustive}"`);
        }
    }
}

function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
}

function finite(v, fallback = 0) {
    return Number.isFinite(v) ? v : fallback;
}

function hashString(text) {
    let h = 2166136261;
    for (let i = 0; i < text.length; i++) {
        h ^= text.charCodeAt(i);
        h = Math.imul(h, 16777619);
    }
    return (h >>> 0).toString(16).padStart(8, '0');
}

function hslToRgb(h, s, l) {
    const hue = ((h % 360) + 360) % 360;
    const c = (1 - Math.abs(2 * l - 1)) * s;
    const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
    const m = l - c / 2;
    let r = 0;
    let g = 0;
    let b = 0;
    if (hue < 60) [r, g, b] = [c, x, 0];
    else if (hue < 120) [r, g, b] = [x, c, 0];
    else if (hue < 180) [r, g, b] = [0, c, x];
    else if (hue < 240) [r, g, b] = [0, x, c];
    else if (hue < 300) [r, g, b] = [x, 0, c];
    else [r, g, b] = [c, 0, x];
    return [r + m, g + m, b + m];
}

function roomBounds(room) {
    const poly = Array.isArray(room?.polygonXZ) ? room.polygonXZ : [];
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (const p of poly) {
        if (!Array.isArray(p) || p.length < 2) continue;
        if (p[0] < minX) minX = p[0];
        if (p[0] > maxX) maxX = p[0];
        if (p[1] < minZ) minZ = p[1];
        if (p[1] > maxZ) maxZ = p[1];
    }
    if (!Number.isFinite(minX)) return null;
    return { minX, maxX, minZ, maxZ, width: maxX - minX, depth: maxZ - minZ };
}

function pointInBounds(x, z, box, pad = 0) {
    return x >= box.minX - pad && x <= box.maxX + pad && z >= box.minZ - pad && z <= box.maxZ + pad;
}

function elementBox(el) {
    const lo = el?.bounds?.low || el?.bounds?.min;
    const hi = el?.bounds?.high || el?.bounds?.max;
    if (!Array.isArray(lo) || !Array.isArray(hi)) return null;
    return { low: lo, high: hi, id: el.id, kind: el.kind, material: el.material, roomId: el.roomId };
}

function overlapsXZ(a, b, pad = 0) {
    return a.minX < b.maxX + pad && a.maxX > b.minX - pad && a.minZ < b.maxZ + pad && a.maxZ > b.minZ - pad;
}

function boxXZ(box) {
    return { minX: box.low[0], maxX: box.high[0], minZ: box.low[2], maxZ: box.high[2] };
}

export function inventoryBuild(model) {
    const elements = Array.isArray(model?.elements) ? model.elements : [];
    const openings = Array.isArray(model?.openings) ? model.openings : [];
    const rooms = Array.isArray(model?.rooms) ? model.rooms : [];
    const materials = {};
    const families = { 'dry-stone': 0, timber: 0, metal: 0, glass: 0, ground: 0 };
    for (const el of elements) {
        const key = el?.material || 'limestone_ashlar';
        materials[key] = (materials[key] || 0) + 1;
        families[shaderFamily(key)] += 1;
    }
    const glazed = openings.filter((o) => o && o.glazed && !o.sealed);
    const clerestory = openings.filter((o) => o && o.kind === 'clerestory' && !o.sealed);
    const courts = rooms.filter((r) => r && r.kind === 'open-court');
    const semanticBasins = elements.filter((el) => el?.kind === 'water-basin');
    const explicitWater = semanticBasins.length
        ? semanticBasins
        : elements.filter((el) => {
              if (!el || el.kind === 'sill' || /curb|coping|edging/i.test(el.id || '')) return false;
              const token = `${el.id || ''} ${el.kind || ''} ${el.material || ''} ${el.name || ''}`.toLowerCase();
              return /water|basin|pool|cistern|impluvium|reflecting/.test(token);
          });
    return {
        revisionId: model?.revisionId || 'none',
        proposalId: model?.proposalId || 'unknown',
        materials,
        families,
        glazed,
        clerestory,
        courts,
        explicitWater,
        hasStone: families['dry-stone'] > 0,
        hasTimber: families.timber > 0,
        hasMetal: families.metal > 0,
        hasGlazing: glazed.length > 0 || families.glass > 0,
        hasCourt: courts.length > 0,
    };
}

export function harmonicPalette(model) {
    const inventory = inventoryBuild(model);
    const provenance = Array.isArray(model?.provenance) ? model.provenance : [];
    let register = 0.5;
    let energy = 0.5;
    let hueSeed = 28;
    for (const entry of provenance) {
        const feature = String(entry?.musicalFeature || '');
        const value = entry?.computedValue;
        if (typeof value === 'number' && Number.isFinite(value)) {
            if (/register|pitch|hz/i.test(feature) || /register|pitch/i.test(String(entry?.parameter || ''))) {
                register = clamp(value > 1 ? value / 12 : value, 0, 1);
            }
            if (/energy|drive|peak/i.test(feature)) energy = clamp(value, 0, 1);
            hueSeed += value * 17;
        } else if (Array.isArray(value)) {
            for (const n of value) if (Number.isFinite(n)) hueSeed += n * 11;
        }
        hueSeed += feature.length * 3 + String(entry?.parameter || '').length;
    }
    const rules = model?.rules?.summary || {};
    if (Number.isFinite(rules.skyCutWidth)) hueSeed += rules.skyCutWidth * 9;
    if (Number.isFinite(rules.gapWidth)) hueSeed += rules.gapWidth * 7;
    if (Number.isFinite(rules.lanternHeight)) hueSeed += rules.lanternHeight * 5;
    hueSeed += (model?.proposalId || '').length * 13;
    for (const opening of inventory.glazed) {
        hueSeed += finite(opening.center?.[0]) * 2.4 + finite(opening.center?.[2]) * 1.7 + finite(opening.width) * 8;
    }
    const baseHue = (hueSeed % 360 + 360) % 360;
    const warmth = clamp(0.62 - register * 0.28 + energy * 0.08, 0.28, 0.72);
    const glass = [0, 1, 2, 3].map((i) => {
        const hue = baseHue + i * 47 + register * 30;
        return hslToRgb(hue, 0.42 + energy * 0.18, 0.46 + warmth * 0.12);
    });
    const shaft = [
        clamp(glass[0][0] * 0.55 + 0.55, 0, 1),
        clamp(glass[0][1] * 0.45 + 0.42, 0, 1),
        clamp(glass[0][2] * 0.35 + 0.28, 0, 1),
    ];
    // Keep reflecting water in a readable cyan/teal band; the musical hue only
    // nudges the tint so a court pool never collapses into stone or earth.
    const waterHue = 186 + ((baseHue % 28) - 14);
    return {
        hash: hashString(`${inventory.revisionId}|${baseHue.toFixed(2)}|${register}|${energy}`),
        register,
        energy,
        glass,
        shaft,
        water: hslToRgb(waterHue, 0.46, 0.34),
    };
}

function coveringSurfaceY(model, basin) {
    let y = Number.isFinite(basin.floorY) ? basin.floorY : 0;
    const cx = (basin.minX + basin.maxX) * 0.5;
    const cz = (basin.minZ + basin.maxZ) * 0.5;
    for (const el of model?.elements || []) {
        const box = elementBox(el);
        if (!box) continue;
        const top = box.high[1];
        if (!(top > y && top <= basin.floorY + 0.55)) continue;
        if (cx < box.low[0] || cx > box.high[0] || cz < box.low[2] || cz > box.high[2]) continue;
        // Ignore thin uprights; keep slabs and earth that actually cover the pool.
        if (box.high[1] - box.low[1] > 1.2 && top > basin.floorY + 0.2) continue;
        y = top;
    }
    return y;
}

function drainagePresent(model) {
    const drains = model?.site?.perimeterDrainage;
    if (Array.isArray(drains) && drains.length) return true;
    return (model?.elements || []).some((el) => /drain/i.test(el?.id || '') || /drain/i.test(el?.kind || ''));
}

function interiorFloorMedian(model) {
    const floors = (model?.rooms || [])
        .filter((r) => r && r.kind === 'interior' && Number.isFinite(r.floorY))
        .map((r) => r.floorY)
        .sort((a, b) => a - b);
    if (!floors.length) return 0;
    return floors[Math.floor(floors.length / 2)];
}

function musicalWaterCue(model) {
    const rules = model?.rules?.summary || {};
    if (rules.closedReturn || rules.lanternActive) return true;
    const provenance = Array.isArray(model?.provenance) ? model.provenance : [];
    return provenance.some((entry) => {
        const feature = String(entry?.musicalFeature || '');
        return /coda|silence|recurrence|return|plate|cymatic|chladni/i.test(feature);
    });
}

function courtObstacles(model, room) {
    const boxes = [];
    for (const el of model?.elements || []) {
        if (!el) continue;
        const inRoom = el.roomId === room.id;
        const named = /court-step|planter|gravel-walk|bridge/i.test(el.id || '');
        if (!inRoom && !named) continue;
        if (el.kind === 'earth-mass' && el.material === 'court_earth') continue;
        const box = elementBox(el);
        if (box) boxes.push(boxXZ(box));
    }
    for (const feature of model?.site?.horizonFeatures || []) {
        if (feature?.kind !== 'tree' || !feature.box) continue;
        boxes.push(boxXZ(feature.box));
    }
    return boxes;
}

function largestFreeRect(bounds, obstacles, step = 0.5) {
    const inset = 0.7;
    const minX = bounds.minX + inset;
    const maxX = bounds.maxX - inset;
    const minZ = bounds.minZ + inset;
    const maxZ = bounds.maxZ - inset;
    if (maxX - minX < 2.2 || maxZ - minZ < 2.2) return null;
    const cols = Math.max(1, Math.floor((maxX - minX) / step));
    const rows = Math.max(1, Math.floor((maxZ - minZ) / step));
    const free = Array.from({ length: rows }, () => Array(cols).fill(true));
    for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
            const cell = {
                minX: minX + c * step,
                maxX: minX + (c + 1) * step,
                minZ: minZ + r * step,
                maxZ: minZ + (r + 1) * step,
            };
            if (obstacles.some((box) => overlapsXZ(cell, box, 0.15))) free[r][c] = false;
        }
    }
    let best = null;
    let bestArea = 0;
    const height = Array(cols).fill(0);
    for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) height[c] = free[r][c] ? height[c] + 1 : 0;
        const stack = [];
        for (let c = 0; c <= cols; c++) {
            const h = c === cols ? 0 : height[c];
            let start = c;
            while (stack.length && stack[stack.length - 1].h > h) {
                const top = stack.pop();
                const width = c - top.c;
                const area = width * top.h;
                if (area > bestArea) {
                    bestArea = area;
                    best = {
                        minX: minX + top.c * step,
                        maxX: minX + c * step,
                        minZ: minZ + (r - top.h + 1) * step,
                        maxZ: minZ + (r + 1) * step,
                    };
                }
                start = top.c;
            }
            if (!stack.length || stack[stack.length - 1].h < h) stack.push({ c: start, h });
        }
    }
    if (!best || (best.maxX - best.minX) < 2.1 || (best.maxZ - best.minZ) < 2.1) return null;
    return best;
}

export function resolveReflectingBasins(model, recipe = null) {
    const waterMode =
        recipe?.rules?.water ??
        model?.recipe?.rules?.water ??
        model?.rules?.summary?.waterMode ??
        'auto';
    if (waterMode === 'off') return [];

    const inventory = inventoryBuild(model);
    if (inventory.explicitWater.length) {
        return inventory.explicitWater.map((el) => {
            const box = elementBox(el);
            const bounds = box
                ? boxXZ(box)
                : { minX: -2, maxX: 2, minZ: -2, maxZ: 2 };
            const isSemanticBasin = el.kind === 'water-basin';
            const basin = {
                id: el.id,
                roomId: el.roomId || null,
                source: 'explicit',
                floorY: box ? box.high[1] : 0,
                ...bounds,
                score: 8,
            };
            if (!isSemanticBasin) {
                basin.floorY = coveringSurfaceY(model, basin);
            }
            return basin;
        });
    }
    const basins = [];
    const medianFloor = interiorFloorMedian(model);
    const drained = drainagePresent(model);
    const cue = musicalWaterCue(model);
    const plate = finite(model?.rules?.summary?.plateSoffitCamber) !== 0
        || finite(model?.recipe?.rules?.plateInfluence) > 0;
    for (const room of inventory.courts) {
        const bounds = roomBounds(room);
        if (!bounds) continue;
        let score = 0;
        const reasons = [];
        if (Number.isFinite(room.floorY) && room.floorY <= medianFloor - 0.05) {
            score += 2;
            reasons.push('recessed-court');
        }
        if (drained) {
            score += 2;
            reasons.push('drainage');
        }
        const glazedOntoCourt = inventory.glazed.some((o) =>
            Array.isArray(o.connectsRooms) && o.connectsRooms.includes(room.id));
        if (glazedOntoCourt) {
            score += 1;
            reasons.push('glazed-court');
        }
        if (cue || plate) {
            score += 1;
            reasons.push('acoustic-cue');
        }
        if (score < 3) continue;
        const rect = largestFreeRect(bounds, courtObstacles(model, room));
        if (!rect) continue;
        const basin = {
            id: `basin-${room.id}`,
            roomId: room.id,
            source: 'acoustic-court',
            floorY: Number.isFinite(room.floorY) ? room.floorY : 0,
            score,
            reasons,
            ...rect,
        };
        basin.floorY = coveringSurfaceY(model, basin);
        basins.push(basin);
    }
    return basins;
}

export function bakeCacheKey(model, lightingMode, quality, sun, palette) {
    return [
        model?.revisionId || 'none',
        lightingMode || 'morning',
        quality || 'default',
        (sun || []).map((v) => finite(v).toFixed(4)).join(','),
        palette?.hash || 'palette',
    ].join('|');
}

function rememberBake(key, value) {
    if (BAKE_CACHE.has(key)) BAKE_CACHE.delete(key);
    BAKE_CACHE.set(key, value);
    while (BAKE_CACHE.size > BAKE_CACHE_LIMIT) {
        const oldest = BAKE_CACHE.keys().next().value;
        const stale = BAKE_CACHE.get(oldest);
        stale?.texture?.dispose?.();
        BAKE_CACHE.delete(oldest);
    }
}

export function readBakeCache(key) {
    return BAKE_CACHE.get(key) || null;
}

export function clearBakeCache() {
    for (const entry of BAKE_CACHE.values()) entry?.texture?.dispose?.();
    BAKE_CACHE.clear();
}

function axisForNormal(nx, ny, nz) {
    const ax = Math.abs(nx);
    const ay = Math.abs(ny);
    const az = Math.abs(nz);
    if (ay >= ax && ay >= az) return ny >= 0 ? 1 : 2;
    if (ax >= az) return nx >= 0 ? 3 : 4;
    return nz >= 0 ? 5 : 6;
}

function projectChart(axis, x, y, z) {
    if (axis === 1 || axis === 2) return [x, z];
    if (axis === 3 || axis === 4) return [z, y];
    return [x, y];
}

function projectChartW(axis, x, y, z) {
    if (axis === 1 || axis === 2) return y;
    if (axis === 3 || axis === 4) return x;
    return z;
}

function unprojectChart(axis, u, v, w) {
    if (axis === 1 || axis === 2) return [u, w, v];
    if (axis === 3 || axis === 4) return [w, v, u];
    return [u, v, w];
}

export function packLightmapUVs(meshes, atlasSize = 512) {
    const charts = [];
    for (const mesh of meshes) {
        const pos = mesh.geometry?.getAttribute('position');
        const nor = mesh.geometry?.getAttribute('normal');
        if (!pos || pos.count < 3) continue;
        const triCount = Math.floor(pos.count / 3);
        const meshGroups = Array.isArray(mesh.userData?.meshGroups) ? mesh.userData.meshGroups : [];
        const defaultElId = mesh.userData?.materialKey || mesh.name || 'mesh';
        const triElementId = new Array(triCount).fill(defaultElId);
        const triRoomId = new Array(triCount).fill('site');
        for (const g of meshGroups) {
            if (!g) continue;
            const start = Math.max(
                0,
                Number.isFinite(g.triStart) ? Math.floor(g.triStart) : Math.floor((g.startVertex || 0) / 3),
            );
            const count = Math.max(
                0,
                Number.isFinite(g.triCount) ? Math.floor(g.triCount) : Math.floor((g.vertexCount || 0) / 3),
            );
            const end = Math.min(triCount, start + count);
            const eid = g.elementId || g.name || defaultElId;
            const rid = g.roomId || 'site';
            for (let t = start; t < end; t++) {
                triElementId[t] = eid;
                triRoomId[t] = rid;
            }
        }

        // Partition triangles by (elementId, roomId, dominant face axis) for strict per-element chart isolation.
        const groups = new Map();
        for (let t = 0; t < triCount; t++) {
            const i = t * 3;
            const nx = nor ? (nor.getX(i) + nor.getX(i + 1) + nor.getX(i + 2)) / 3 : 0;
            const ny = nor ? (nor.getY(i) + nor.getY(i + 1) + nor.getY(i + 2)) / 3 : 1;
            const nz = nor ? (nor.getZ(i) + nor.getZ(i + 1) + nor.getZ(i + 2)) / 3 : 0;
            const axis = axisForNormal(nx, ny, nz);
            const elementId = triElementId[t];
            const roomId = triRoomId[t];
            const key = `${elementId}\0${roomId}\0${axis}`;
            let entry = groups.get(key);
            if (!entry) {
                entry = { elementId, roomId, axis, tris: [] };
                groups.set(key, entry);
            }
            entry.tris.push(t);
        }

        for (const entry of groups.values()) {
            const { elementId, roomId, axis, tris } = entry;
            let minU = Infinity;
            let maxU = -Infinity;
            let minV = Infinity;
            let maxV = -Infinity;
            let minW = Infinity;
            let maxW = -Infinity;
            let sumU = 0;
            let sumV = 0;
            let sumW = 0;
            let sumUU = 0;
            let sumVV = 0;
            let sumUW = 0;
            let sumVW = 0;
            let vCount = 0;
            let area = 0;
            let accNx = 0;
            let accNy = 0;
            let accNz = 0;
            for (const t of tris) {
                const i0 = t * 3;
                const i1 = i0 + 1;
                const i2 = i0 + 2;
                const ax = pos.getX(i0), ay = pos.getY(i0), az = pos.getZ(i0);
                const bx = pos.getX(i1), by = pos.getY(i1), bz = pos.getZ(i1);
                const cx = pos.getX(i2), cy = pos.getY(i2), cz = pos.getZ(i2);
                const ex1 = bx - ax, ey1 = by - ay, ez1 = bz - az;
                const ex2 = cx - ax, ey2 = cy - ay, ez2 = cz - az;
                const crx = ey1 * ez2 - ez1 * ey2;
                const cry = ez1 * ex2 - ex1 * ez2;
                const crz = ex1 * ey2 - ey1 * ex2;
                const triArea = 0.5 * Math.hypot(crx, cry, crz);
                area += triArea;
                if (nor) {
                    const w = Math.max(triArea, 1e-6);
                    accNx += ((nor.getX(i0) + nor.getX(i1) + nor.getX(i2)) / 3) * w;
                    accNy += ((nor.getY(i0) + nor.getY(i1) + nor.getY(i2)) / 3) * w;
                    accNz += ((nor.getZ(i0) + nor.getZ(i1) + nor.getZ(i2)) / 3) * w;
                } else {
                    accNx += crx;
                    accNy += cry;
                    accNz += crz;
                }
                for (let k = 0; k < 3; k++) {
                    const idx = i0 + k;
                    const vx = pos.getX(idx);
                    const vy = pos.getY(idx);
                    const vz = pos.getZ(idx);
                    const [u, v] = projectChart(axis, vx, vy, vz);
                    const wCoord = projectChartW(axis, vx, vy, vz);
                    if (u < minU) minU = u;
                    if (u > maxU) maxU = u;
                    if (v < minV) minV = v;
                    if (v > maxV) maxV = v;
                    if (wCoord < minW) minW = wCoord;
                    if (wCoord > maxW) maxW = wCoord;
                    sumU += u;
                    sumV += v;
                    sumW += wCoord;
                    sumUU += u * u;
                    sumVV += v * v;
                    sumUW += u * wCoord;
                    sumVW += v * wCoord;
                    vCount += 1;
                }
            }
            const invV = vCount > 0 ? 1 / vCount : 1;
            const meanU = sumU * invV;
            const meanV = sumV * invV;
            const planeW = sumW * invV;
            const varU = sumUU * invV - meanU * meanU;
            const varV = sumVV * invV - meanV * meanV;
            const wSlopeU = varU > 1e-4 ? clamp((sumUW * invV - meanU * planeW) / varU, -4, 4) : 0;
            const wSlopeV = varV > 1e-4 ? clamp((sumVW * invV - meanV * planeW) / varV, -4, 4) : 0;
            const nLen = Math.hypot(accNx, accNy, accNz);
            const normal = nLen > 1e-8
                ? [accNx / nLen, accNy / nLen, accNz / nLen]
                : axis === 1 ? [0, 1, 0]
                : axis === 2 ? [0, -1, 0]
                : axis === 3 ? [1, 0, 0]
                : axis === 4 ? [-1, 0, 0]
                : axis === 5 ? [0, 0, 1]
                : [0, 0, -1];
            const width = Math.max(0.05, maxU - minU);
            const height = Math.max(0.05, maxV - minV);
            const clampedArea = Math.max(1e-4, area);
            const aspect = clamp(width / height, 0.25, 4.0);
            const diag = Math.sqrt(Math.max(0.04, clampedArea));
            charts.push({
                mesh,
                elementId,
                roomId,
                axis,
                normal,
                area: clampedArea,
                tris,
                minU,
                maxU,
                minV,
                maxV,
                minW: Number.isFinite(minW) ? minW : 0,
                maxW: Number.isFinite(maxW) ? maxW : 0,
                planeW: Number.isFinite(planeW) ? planeW : 0,
                meanU: Number.isFinite(meanU) ? meanU : 0,
                meanV: Number.isFinite(meanV) ? meanV : 0,
                wSlopeU,
                wSlopeV,
                width,
                height,
                _rawW: diag * Math.sqrt(aspect),
                _rawH: diag / Math.sqrt(aspect),
                px: 0,
                py: 0,
                pw: 0,
                ph: 0,
                uvRect: [0, 0, 0, 0],
            });
        }
    }

    // Deterministic ordering by shelf height, width, area, elementId, roomId, axis
    charts.sort(
        (a, b) =>
            b._rawH - a._rawH ||
            b._rawW - a._rawW ||
            b.area - a.area ||
            a.elementId.localeCompare(b.elementId) ||
            a.roomId.localeCompare(b.roomId) ||
            a.axis - b.axis,
    );

    const totalRawArea = charts.reduce((s, c) => s + c._rawW * c._rawH, 0) || 1;
    const hiScale = Math.sqrt((atlasSize * atlasSize) / totalRawArea) * 1.5;

    const tryPack = (pad, minDim, scale, commit = false) => {
        const usable = Math.max(1, atlasSize - pad * 2);
        let cursorX = pad;
        let cursorY = pad;
        let rowH = 0;
        for (let i = 0; i < charts.length; i++) {
            const c = charts[i];
            const w = Math.max(minDim, Math.min(usable, Math.round(c._rawW * scale)));
            const h = Math.max(minDim, Math.min(usable, Math.round(c._rawH * scale)));
            if (cursorX + w + pad > atlasSize) {
                cursorX = pad;
                cursorY += rowH + pad;
                rowH = 0;
            }
            if (cursorY + h + pad > atlasSize) return false;
            if (commit) {
                c.px = cursorX;
                c.py = cursorY;
                c.pw = w;
                c.ph = h;
            }
            cursorX += w + pad;
            if (h > rowH) rowH = h;
        }
        return true;
    };

    const tiers = [
        { pad: 2, minDim: 4 },
        { pad: 2, minDim: 2 },
        { pad: 2, minDim: 1 },
        { pad: 1, minDim: 1 },
    ];
    let chosenPad = 2;
    let packedOk = false;
    if (charts.length > 0) {
        for (const tier of tiers) {
            if (!tryPack(tier.pad, tier.minDim, 0, false)) continue;
            let lo = 0;
            let hi = hiScale;
            for (let iter = 0; iter < 14; iter++) {
                const mid = (lo + hi) * 0.5;
                if (tryPack(tier.pad, tier.minDim, mid, false)) lo = mid;
                else hi = mid;
            }
            tryPack(tier.pad, tier.minDim, lo, true);
            chosenPad = tier.pad;
            packedOk = true;
            break;
        }
        if (!packedOk) {
            // Extreme fallback: pack on uniform grid within atlasSize
            const cols = Math.max(1, Math.ceil(Math.sqrt(charts.length)));
            const cell = Math.max(1, Math.floor(atlasSize / cols));
            const dim = Math.max(1, cell - 1);
            chosenPad = Math.max(0, cell - dim);
            for (let i = 0; i < charts.length; i++) {
                charts[i].px = Math.min(atlasSize - dim, (i % cols) * cell);
                charts[i].py = Math.min(atlasSize - dim, Math.floor(i / cols) * cell);
                charts[i].pw = dim;
                charts[i].ph = dim;
            }
        }
    }

    const uvByMesh = new Map();
    for (const mesh of meshes) {
        const pos = mesh.geometry?.getAttribute('position');
        if (!pos) continue;
        uvByMesh.set(mesh, new Float32Array(pos.count * 2));
    }
    for (const chart of charts) {
        delete chart._rawW;
        delete chart._rawH;
        chart.uvRect = [
            chart.px / atlasSize,
            chart.py / atlasSize,
            (chart.px + chart.pw) / atlasSize,
            (chart.py + chart.ph) / atlasSize,
        ];
        const pos = chart.mesh.geometry.getAttribute('position');
        const uv1 = uvByMesh.get(chart.mesh);
        if (!pos || !uv1) continue;
        const du = Math.max(1e-4, chart.maxU - chart.minU);
        const dv = Math.max(1e-4, chart.maxV - chart.minV);
        const insetX = chart.pw >= 2 ? 0.5 : chart.pw * 0.5;
        const insetY = chart.ph >= 2 ? 0.5 : chart.ph * 0.5;
        const spanX = Math.max(0, chart.pw - 2 * insetX);
        const spanY = Math.max(0, chart.ph - 2 * insetY);
        for (const t of chart.tris) {
            for (let k = 0; k < 3; k++) {
                const i = t * 3 + k;
                const [u, v] = projectChart(chart.axis, pos.getX(i), pos.getY(i), pos.getZ(i));
                const lu = clamp((u - chart.minU) / du, 0, 1);
                const lv = clamp((v - chart.minV) / dv, 0, 1);
                uv1[i * 2] = (chart.px + insetX + lu * spanX) / atlasSize;
                uv1[i * 2 + 1] = (chart.py + insetY + lv * spanY) / atlasSize;
            }
        }
    }
    for (const mesh of meshes) {
        const uv1 = uvByMesh.get(mesh);
        if (!uv1) continue;
        mesh.geometry.setAttribute('uv1', new T.BufferAttribute(uv1, 2));
    }
    return { atlasSize, gutterPx: chosenPad, charts, chartCount: charts.length };
}

const BVH_STACK = new Int32Array(64);

const SKY_DIRS = (() => {
    const raw = [
        [0, 1, 0],
        [0.55, 0.75, 0.2],
        [-0.5, 0.78, 0.25],
        [0.2, 0.7, -0.6],
        [-0.25, 0.72, -0.55],
        [0.62, 0.55, -0.35],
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

function buildOccluderBvh(boxes) {
    const count = boxes.length;
    if (count === 0) return { count: 0 };
    const order = new Int32Array(count);
    const centroids = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
        order[i] = i;
        const b = boxes[i];
        centroids[i * 3] = (b.low[0] + b.high[0]) * 0.5;
        centroids[i * 3 + 1] = (b.low[1] + b.high[1]) * 0.5;
        centroids[i * 3 + 2] = (b.low[2] + b.high[2]) * 0.5;
    }
    const maxNodes = Math.max(2, count * 2);
    const nodeBounds = new Float32Array(maxNodes * 6);
    const nodeLeft = new Int32Array(maxNodes);
    const nodeRight = new Int32Array(maxNodes);
    let nodeCount = 0;

    const buildNode = (start, end) => {
        const nodeIdx = nodeCount++;
        let minX = Infinity, minY = Infinity, minZ = Infinity;
        let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
        let cMinX = Infinity, cMinY = Infinity, cMinZ = Infinity;
        let cMaxX = -Infinity, cMaxY = -Infinity, cMaxZ = -Infinity;
        for (let k = start; k < end; k++) {
            const idx = order[k];
            const b = boxes[idx];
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
    const boxIds = new Array(count);
    for (let k = 0; k < count; k++) {
        const b = boxes[order[k]];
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

function rayIntersectsNode(ox, oy, oz, invX, invY, invZ, maxDist, arr, off) {
    let tmin = -Infinity;
    let tmax = maxDist;
    if (invX === 0) {
        if (ox < arr[off] || ox > arr[off + 3]) return false;
    } else {
        const t1 = (arr[off] - ox) * invX;
        const t2 = (arr[off + 3] - ox) * invX;
        const lo = t1 < t2 ? t1 : t2;
        const hi = t1 < t2 ? t2 : t1;
        if (lo > tmin) tmin = lo;
        if (hi < tmax) tmax = hi;
        if (tmin > tmax) return false;
    }
    if (invY === 0) {
        if (oy < arr[off + 1] || oy > arr[off + 4]) return false;
    } else {
        const t1 = (arr[off + 1] - oy) * invY;
        const t2 = (arr[off + 4] - oy) * invY;
        const lo = t1 < t2 ? t1 : t2;
        const hi = t1 < t2 ? t2 : t1;
        if (lo > tmin) tmin = lo;
        if (hi < tmax) tmax = hi;
        if (tmin > tmax) return false;
    }
    if (invZ === 0) {
        if (oz < arr[off + 2] || oz > arr[off + 5]) return false;
    } else {
        const t1 = (arr[off + 2] - oz) * invZ;
        const t2 = (arr[off + 5] - oz) * invZ;
        const lo = t1 < t2 ? t1 : t2;
        const hi = t1 < t2 ? t2 : t1;
        if (lo > tmin) tmin = lo;
        if (hi < tmax) tmax = hi;
        if (tmin > tmax) return false;
    }
    return tmax >= 0.02;
}

function rayEntersBox(ox, oy, oz, invX, invY, invZ, maxDist, arr, off) {
    let tmin = -Infinity;
    let tmax = maxDist;
    if (invX === 0) {
        if (ox < arr[off] || ox > arr[off + 3]) return false;
    } else {
        const t1 = (arr[off] - ox) * invX;
        const t2 = (arr[off + 3] - ox) * invX;
        const lo = t1 < t2 ? t1 : t2;
        const hi = t1 < t2 ? t2 : t1;
        if (lo > tmin) tmin = lo;
        if (hi < tmax) tmax = hi;
        if (tmin > tmax) return false;
    }
    if (invY === 0) {
        if (oy < arr[off + 1] || oy > arr[off + 4]) return false;
    } else {
        const t1 = (arr[off + 1] - oy) * invY;
        const t2 = (arr[off + 4] - oy) * invY;
        const lo = t1 < t2 ? t1 : t2;
        const hi = t1 < t2 ? t2 : t1;
        if (lo > tmin) tmin = lo;
        if (hi < tmax) tmax = hi;
        if (tmin > tmax) return false;
    }
    if (invZ === 0) {
        if (oz < arr[off + 2] || oz > arr[off + 5]) return false;
    } else {
        const t1 = (arr[off + 2] - oz) * invZ;
        const t2 = (arr[off + 5] - oz) * invZ;
        const lo = t1 < t2 ? t1 : t2;
        const hi = t1 < t2 ? t2 : t1;
        if (lo > tmin) tmin = lo;
        if (hi < tmax) tmax = hi;
        if (tmin > tmax) return false;
    }
    return tmin >= 0.02 && tmin <= tmax;
}

function bvhOccluded(bvh, ox, oy, oz, dx, dy, dz, maxDist, skipId) {
    if (!bvh || bvh.count === 0) return false;
    const invX = Math.abs(dx) > 1e-8 ? 1 / dx : 0;
    const invY = Math.abs(dy) > 1e-8 ? 1 / dy : 0;
    const invZ = Math.abs(dz) > 1e-8 ? 1 / dz : 0;
    const { nodeBounds, nodeLeft, nodeRight, boxBounds, boxIds } = bvh;
    let sp = 0;
    BVH_STACK[sp++] = 0;
    while (sp > 0) {
        const node = BVH_STACK[--sp];
        if (!rayIntersectsNode(ox, oy, oz, invX, invY, invZ, maxDist, nodeBounds, node * 6)) continue;
        const left = nodeLeft[node];
        if (left < 0) {
            const start = ~left;
            const end = start + nodeRight[node];
            for (let b = start; b < end; b++) {
                if (skipId && boxIds[b] === skipId) continue;
                if (rayEntersBox(ox, oy, oz, invX, invY, invZ, maxDist, boxBounds, b * 6)) return true;
            }
        } else {
            BVH_STACK[sp++] = left;
            BVH_STACK[sp++] = nodeRight[node];
        }
    }
    return false;
}

function collectOccluders(model) {
    const boxes = [];
    for (const el of model?.elements || []) {
        if (!el || el.structuralRole === 'site' || el.roomId === 'site') continue;
        if (el.material === 'glazing_clear' || el.kind === 'glazing') continue;
        const box = elementBox(el);
        if (box) boxes.push(box);
    }
    return boxes;
}

function skyVisibilityBvh(ox, oy, oz, nx, ny, nz, bvh, skipId) {
    let visible = 0;
    const nDirs = SKY_DIRS.length / 3;
    for (let i = 0; i < nDirs; i++) {
        const dx = SKY_DIRS[i * 3];
        const dy = SKY_DIRS[i * 3 + 1];
        const dz = SKY_DIRS[i * 3 + 2];
        if (dx * nx + dy * ny + dz * nz < -0.05) continue;
        if (!bvhOccluded(bvh, ox, oy, oz, dx, dy, dz, 48, skipId)) visible += 1;
    }
    return visible / nDirs;
}

function smooth01(t) {
    const c = t < 0 ? 0 : t > 1 ? 1 : t;
    return c * c * (3 - 2 * c);
}

export function bakeCpuIrradiance(model, options = {}) {
    const lighting = options.lighting || {};
    const sun = options.sun || [0.83, 0.53, 0.176];
    const palette = options.palette || harmonicPalette(model);
    const basins = options.basins || resolveReflectingBasins(model);
    const charts = options.charts || [];
    const atlasSize = options.atlasSize || 512;
    const boxes = collectOccluders(model);
    const bvh = buildOccluderBvh(boxes);
    const data = new Uint8Array(atlasSize * atlasSize * 4);
    const owned = new Uint8Array(atlasSize * atlasSize);
    const hemiSky = lighting.hemiSky || [0.70, 0.85, 0.83];
    const hemiGround = lighting.hemiGround || [0.84, 0.71, 0.55];
    const hemiIntensity = finite(lighting.hemiIntensity, 0.62);
    const sunColor = lighting.sunColor || [1, 0.89, 0.74];
    const sunIntensity = finite(lighting.sunIntensity, 2.85);
    const bounce = lighting.bounceColor || [0.96, 0.90, 0.80];
    const bounceIntensity = finite(lighting.bounceIntensity, 0.24);
    const gutterPx = Math.max(1, Math.min(4, Math.floor(finite(options.gutterPx, 1))));
    const sunStrength = clamp(sunIntensity / 2.85, 0.15, 1.35);

    // Precompute per-room vertical datum & XZ bounds for plinth/soffit & perimeter gradients.
    const roomMap = new Map();
    const openRoomIds = new Set(['exterior', 'site']);
    for (const room of model?.rooms || []) {
        if (!room || !room.id) continue;
        const bounds = roomBounds(room);
        const isOpen = room.kind === 'open-court' || room.kind === 'terrace' || room.ceilingY == null;
        if (isOpen) openRoomIds.add(room.id);
        roomMap.set(room.id, {
            floorY: Number.isFinite(room.floorY) ? room.floorY : 0,
            ceilingY: Number.isFinite(room.ceilingY) ? room.ceilingY : null,
            bounds,
            isOpen,
        });
    }

    // Glazed openings (harmonic tint spill) & room-indexed unglazed daylight openings (court/exterior spill).
    const allOpenings = Array.isArray(model?.openings) ? model.openings : [];
    const glazedOpenings = Array.isArray(options.glazed)
        ? options.glazed
        : allOpenings.filter((o) => o && o.glazed && !o.sealed);
    const daylightByRoom = new Map();
    for (const o of allOpenings) {
        if (!o || o.sealed || o.glazed || !Array.isArray(o.center)) continue;
        const connects = Array.isArray(o.connectsRooms) ? o.connectsRooms : [];
        const touchesOpen = connects.some((id) => openRoomIds.has(id));
        if (!touchesOpen) continue;
        for (const rid of connects) {
            if (openRoomIds.has(rid)) continue;
            let list = daylightByRoom.get(rid);
            if (!list) {
                list = [];
                daylightByRoom.set(rid, list);
            }
            list.push(o);
        }
    }

    // Reusable 5x5 max spatial sample grid buffer (25 * 3 floats = zero per-chart allocation)
    const gridRgb = new Float32Array(25 * 3);

    const evalPointIrradiance = (wx, wy, wz, nx, ny, nz, chart, outOffset) => {
        const skipId = chart.elementId || null;
        const ox = wx + nx * 0.09;
        const oy = wy + ny * 0.09;
        const oz = wz + nz * 0.09;
        const sky = skyVisibilityBvh(ox, oy, oz, nx, ny, nz, bvh, skipId);
        const nDotUp = clamp(ny * 0.5 + 0.5, 0, 1);
        const skyFactor = 0.24 + 0.76 * sky;
        let r = (hemiSky[0] * nDotUp + hemiGround[0] * (1 - nDotUp)) * hemiIntensity * skyFactor;
        let g = (hemiSky[1] * nDotUp + hemiGround[1] * (1 - nDotUp)) * hemiIntensity * skyFactor;
        let b = (hemiSky[2] * nDotUp + hemiGround[2] * (1 - nDotUp)) * hemiIntensity * skyFactor;

        const sunDot = Math.max(0, nx * sun[0] + ny * sun[1] + nz * sun[2]);
        const sunVis = sunDot > 1e-4 && !bvhOccluded(bvh, ox, oy, oz, sun[0], sun[1], sun[2], 64, skipId) ? 1 : 0;
        const sunScale = sunIntensity * sunDot * sunVis * 0.22;
        r += sunColor[0] * sunScale;
        g += sunColor[1] * sunScale;
        b += sunColor[2] * sunScale;

        const roomInfo = roomMap.get(chart.roomId);
        const floorRefY = roomInfo ? roomInfo.floorY : 0;

        // Spatially varying warm limestone floor bounce spreading onto adjacent walls & overhead timber soffits.
        if (ny < 0.65) {
            const isSoffit = ny <= -0.35;
            const probeY = floorRefY + 0.14;
            const bx1 = isSoffit ? wx : wx + nx * 1.15;
            const bz1 = isSoffit ? wz : wz + nz * 1.15;
            const bx2 = isSoffit ? wx + sun[0] * 1.5 : wx + nx * 2.4;
            const bz2 = isSoffit ? wz + sun[2] * 1.5 : wz + nz * 2.4;
            let sunlitPool = 0;
            if (sun[1] > 0.05) {
                if (!bvhOccluded(bvh, bx1, probeY, bz1, sun[0], sun[1], sun[2], 64, null)) sunlitPool += 0.65;
                if (!bvhOccluded(bvh, bx2, probeY, bz2, sun[0], sun[1], sun[2], 64, null)) sunlitPool += 0.35;
            }
            const hAbove = Math.max(0, wy - floorRefY);
            const hAtten = isSoffit ? 1 / (1 + hAbove * 0.14) : Math.exp(-hAbove * 0.28);
            const upBase = Math.max(0, 0.42 - ny * 0.72);
            const bWeight = bounceIntensity * upBase * (0.55 + 1.15 * sunlitPool * hAtten * sunStrength);
            r += bounce[0] * bWeight * 1.06;
            g += bounce[1] * bWeight * 0.96;
            b += bounce[2] * bWeight * 0.80;
        }

        // Distance-attenuated harmonic glazing spill
        for (let gi = 0; gi < glazedOpenings.length; gi++) {
            const opening = glazedOpenings[gi];
            const c = opening.center;
            if (!Array.isArray(c)) continue;
            const dx = c[0] - wx;
            const dy = c[1] - wy;
            const dz = c[2] - wz;
            const dist2 = dx * dx + dy * dy + dz * dz;
            if (dist2 > 196) continue;
            const dist = Math.sqrt(dist2) || 1;
            const invD = 1 / dist;
            const ux = dx * invD;
            const uy = dy * invD;
            const uz = dz * invD;
            const facing = ux * nx + uy * ny + uz * nz;
            if (facing < 0.08) continue;
            if (bvhOccluded(bvh, ox, oy, oz, ux, uy, uz, dist - 0.2, skipId)) continue;
            const glass = palette.glass[gi % palette.glass.length];
            const fall = 1 - dist / 14;
            const w = facing * fall * fall * 0.68;
            r += glass[0] * w;
            g += glass[1] * w;
            b += glass[2] * w;
        }

        // Distance-attenuated court/exterior daylight spill through unsealed room bays
        const roomDaylight = daylightByRoom.get(chart.roomId);
        if (roomDaylight) {
            let spillW = 0;
            for (let di = 0; di < roomDaylight.length; di++) {
                const c = roomDaylight[di].center;
                const dx = c[0] - wx;
                const dy = c[1] - wy;
                const dz = c[2] - wz;
                const dist2 = dx * dx + dy * dy + dz * dz;
                if (dist2 > 110.25) continue;
                const dist = Math.sqrt(dist2) || 1;
                const invD = 1 / dist;
                const ux = dx * invD;
                const uy = dy * invD;
                const uz = dz * invD;
                const facing = ux * nx + uy * ny + uz * nz;
                if (facing < 0.05) continue;
                if (bvhOccluded(bvh, ox, oy, oz, ux, uy, uz, dist - 0.25, skipId)) continue;
                const fall = 1 - dist / 10.5;
                spillW += facing * fall * fall * (0.18 + 0.12 * sunStrength);
                if (spillW >= 0.42) {
                    spillW = 0.42;
                    break;
                }
            }
            if (spillW > 0) {
                r += (hemiSky[0] * 0.45 + bounce[0] * 0.55) * spillW;
                g += (hemiSky[1] * 0.45 + bounce[1] * 0.55) * spillW;
                b += (hemiSky[2] * 0.45 + bounce[2] * 0.55) * spillW;
            }
        }

        // Distance-attenuated reflecting water-basin cool sky bounce (closest point on basin rect)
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
            const dist = Math.sqrt(dist2);
            const fall = 1 - dist / 10;
            const w = fall * fall * Math.max(0.08, 0.48 - ny * 0.22) * 0.48;
            r += palette.water[0] * w;
            g += palette.water[1] * w;
            b += palette.water[2] * w;
        }

        // Subtle vertical architectural gradient (plinth-to-soffit contact darkening & room perimeter AO)
        if (Math.abs(ny) < 0.65) {
            const hFloor = wy - floorRefY;
            const plinthAO = 0.80 + 0.20 * smooth01(hFloor / 0.68);
            let soffitAO = 1.0;
            let wallHeight = 3.2;
            if (roomInfo && roomInfo.ceilingY != null) {
                wallHeight = Math.max(1.8, roomInfo.ceilingY - floorRefY);
                const hCeil = roomInfo.ceilingY - wy;
                soffitAO = 0.84 + 0.16 * smooth01(hCeil / 0.65);
            }
            const hNorm = clamp(hFloor / wallHeight, 0, 1);
            const grad = plinthAO * soffitAO * (0.96 + 0.08 * hNorm);
            r *= grad * (1.015 - 0.03 * hNorm);
            g *= grad;
            b *= grad * (0.985 + 0.04 * hNorm);
        } else if (roomInfo && !roomInfo.isOpen && roomInfo.bounds) {
            const isInteriorFloor = ny > 0.65 && Math.abs(wy - floorRefY) < 0.6;
            const isInteriorCeiling = ny < -0.65 && roomInfo.ceilingY != null && Math.abs(wy - roomInfo.ceilingY) < 0.6;
            if (isInteriorFloor || isInteriorCeiling) {
                const rb = roomInfo.bounds;
                const dEdge = Math.min(wx - rb.minX, rb.maxX - wx, wz - rb.minZ, rb.maxZ - wz);
                const edgeAO = 0.84 + 0.16 * smooth01(dEdge / 0.85);
                r *= edgeAO;
                g *= edgeAO;
                b *= edgeAO;
            }
        }

        gridRgb[outOffset] = Math.max(0, r);
        gridRgb[outOffset + 1] = Math.max(0, g);
        gridRgb[outOffset + 2] = Math.max(0, b);
    };

    const chooseGridAxis = (px, worldSpan) => {
        if (px >= 28 && worldSpan >= 8.0) return 4;
        if (px >= 12 && worldSpan >= 2.5) return 3;
        if (px >= 4 && worldSpan >= 0.55) return 2;
        return 1;
    };

    // Pass 1: Evaluate spatially varying coarse grid per chart & bilinearly paint texels
    for (let ci = 0; ci < charts.length; ci++) {
        const chart = charts[ci];
        if (!chart) continue;
        const x0 = Math.max(0, chart.px | 0);
        const y0 = Math.max(0, chart.py | 0);
        const x1 = Math.min(atlasSize, (chart.px + chart.pw) | 0);
        const y1 = Math.min(atlasSize, (chart.py + chart.ph) | 0);
        if (x1 <= x0 || y1 <= y0) continue;

        const hasSpatialBounds =
            Number.isFinite(chart.axis) &&
            Number.isFinite(chart.minU) &&
            Number.isFinite(chart.maxU) &&
            Number.isFinite(chart.minV) &&
            Number.isFinite(chart.maxV) &&
            Number.isFinite(chart.planeW);

        const cn = Array.isArray(chart.normal) ? chart.normal : [0, 1, 0];
        const cnLen = Math.hypot(cn[0], cn[1], cn[2]) || 1;
        const nx = cn[0] / cnLen;
        const ny = cn[1] / cnLen;
        const nz = cn[2] / cnLen;

        let gu = 1;
        let gv = 1;
        if (hasSpatialBounds && chart.pw >= 4 && chart.ph >= 4) {
            const spanU = Math.max(0, chart.maxU - chart.minU);
            const spanV = Math.max(0, chart.maxV - chart.minV);
            gu = chooseGridAxis(chart.pw, spanU);
            gv = chooseGridAxis(chart.ph, spanV);
        }

        if (hasSpatialBounds) {
            const spanU = Math.max(0, chart.maxU - chart.minU);
            const spanV = Math.max(0, chart.maxV - chart.minV);
            const padU = Math.min(0.24, spanU * 0.06);
            const padV = Math.min(0.24, spanV * 0.06);
            const uLo = chart.minU + padU;
            const uSpan = Math.max(0, spanU - 2 * padU);
            const vLo = chart.minV + padV;
            const vSpan = Math.max(0, spanV - 2 * padV);
            const planeW = chart.planeW;
            const meanU = chart.meanU ?? (chart.minU + chart.maxU) * 0.5;
            const meanV = chart.meanV ?? (chart.minV + chart.maxV) * 0.5;
            const wSlopeU = chart.wSlopeU || 0;
            const wSlopeV = chart.wSlopeV || 0;
            const minW = Number.isFinite(chart.minW) ? chart.minW : planeW;
            const maxW = Number.isFinite(chart.maxW) ? chart.maxW : planeW;

            for (let gy = 0; gy < gv; gy++) {
                const lv = gv > 1 ? gy / (gv - 1) : 0.5;
                const v = vLo + lv * vSpan;
                for (let gx = 0; gx < gu; gx++) {
                    const lu = gu > 1 ? gx / (gu - 1) : 0.5;
                    const u = uLo + lu * uSpan;
                    const w = clamp(planeW + wSlopeU * (u - meanU) + wSlopeV * (v - meanV), minW, maxW);
                    const [wx, wy, wz] = unprojectChart(chart.axis, u, v, w);
                    evalPointIrradiance(wx, wy, wz, nx, ny, nz, chart, (gy * gu + gx) * 3);
                }
            }
        } else {
            // Fallback for synthetic charts lacking spatial plane bounds: sample triangle centroid
            const pos = chart.mesh?.geometry?.getAttribute('position');
            const tris = Array.isArray(chart.tris) ? chart.tris : [];
            if (pos && tris.length > 0) {
                const t = tris[Math.floor(tris.length / 2)];
                const i = t * 3;
                const wx = (pos.getX(i) + pos.getX(i + 1) + pos.getX(i + 2)) / 3;
                const wy = (pos.getY(i) + pos.getY(i + 1) + pos.getY(i + 2)) / 3;
                const wz = (pos.getZ(i) + pos.getZ(i + 1) + pos.getZ(i + 2)) / 3;
                evalPointIrradiance(wx, wy, wz, nx, ny, nz, chart, 0);
            } else {
                gridRgb[0] = 0.25;
                gridRgb[1] = 0.25;
                gridRgb[2] = 0.25;
            }
        }

        if (gu === 1 && gv === 1) {
            const r = clamp(Math.round(gridRgb[0] * 255), 0, 255);
            const g = clamp(Math.round(gridRgb[1] * 255), 0, 255);
            const b = clamp(Math.round(gridRgb[2] * 255), 0, 255);
            for (let y = y0; y < y1; y++) {
                for (let x = x0; x < x1; x++) {
                    const pIdx = y * atlasSize + x;
                    const off = pIdx * 4;
                    data[off] = r;
                    data[off + 1] = g;
                    data[off + 2] = b;
                    data[off + 3] = 255;
                    owned[pIdx] = 1;
                }
            }
        } else {
            const invPw = chart.pw > 1 ? 1 / (chart.pw - 1) : 0;
            const invPh = chart.ph > 1 ? 1 / (chart.ph - 1) : 0;
            const guMax = gu - 1;
            const gvMax = gv - 1;
            for (let y = y0; y < y1; y++) {
                const lv = chart.ph > 1 ? (y - chart.py) * invPh : 0.5;
                const fy = lv * gvMax;
                const iy0 = fy >= gvMax ? gvMax : fy < 0 ? 0 : fy | 0;
                const iy1 = iy0 < gvMax ? iy0 + 1 : gvMax;
                const ty = fy - iy0;
                const row0 = iy0 * gu;
                const row1 = iy1 * gu;
                for (let x = x0; x < x1; x++) {
                    const lu = chart.pw > 1 ? (x - chart.px) * invPw : 0.5;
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
                    const rLin = gridRgb[o00] * w00 + gridRgb[o10] * w10 + gridRgb[o01] * w01 + gridRgb[o11] * w11;
                    const gLin = gridRgb[o00 + 1] * w00 + gridRgb[o10 + 1] * w10 + gridRgb[o01 + 1] * w01 + gridRgb[o11 + 1] * w11;
                    const bLin = gridRgb[o00 + 2] * w00 + gridRgb[o10 + 2] * w10 + gridRgb[o01 + 2] * w01 + gridRgb[o11 + 2] * w11;
                    const pIdx = y * atlasSize + x;
                    const off = pIdx * 4;
                    data[off] = clamp(Math.round(rLin * 255), 0, 255);
                    data[off + 1] = clamp(Math.round(gLin * 255), 0, 255);
                    data[off + 2] = clamp(Math.round(bLin * 255), 0, 255);
                    data[off + 3] = 255;
                    owned[pIdx] = 1;
                }
            }
        }
    }

    // Pass 2: Ring-by-ring >= 1 px nearest-edge-texel dilation strictly into unowned gutter pixels
    // so adjacent elements NEVER bleed across walls.
    const filled = new Uint8Array(owned);
    for (let ring = 1; ring <= gutterPx; ring++) {
        for (let ci = 0; ci < charts.length; ci++) {
            const chart = charts[ci];
            if (!chart) continue;
            const cx0 = Math.max(0, chart.px | 0);
            const cy0 = Math.max(0, chart.py | 0);
            const cx1 = Math.min(atlasSize, (chart.px + chart.pw) | 0);
            const cy1 = Math.min(atlasSize, (chart.py + chart.ph) | 0);
            if (cx1 <= cx0 || cy1 <= cy0) continue;
            const x0 = Math.max(0, cx0 - ring);
            const y0 = Math.max(0, cy0 - ring);
            const x1 = Math.min(atlasSize, cx1 + ring);
            const y1 = Math.min(atlasSize, cy1 + ring);
            for (let y = y0; y < y1; y++) {
                const sy = y < cy0 ? cy0 : y >= cy1 ? cy1 - 1 : y;
                const insideY = y >= cy0 && y < cy1;
                for (let x = x0; x < x1; x++) {
                    if (insideY && x >= cx0 && x < cx1) {
                        x = cx1 - 1;
                        continue;
                    }
                    const pIdx = y * atlasSize + x;
                    if (filled[pIdx]) continue;
                    const sx = x < cx0 ? cx0 : x >= cx1 ? cx1 - 1 : x;
                    const srcOff = (sy * atlasSize + sx) * 4;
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

    const texture = new T.DataTexture(data, atlasSize, atlasSize, T.RGBAFormat);
    texture.channel = 1;
    texture.colorSpace = T.LinearSRGBColorSpace;
    texture.magFilter = T.LinearFilter;
    texture.minFilter = T.LinearFilter;
    texture.needsUpdate = true;
    texture.flipY = false;
    return { texture, atlasSize, chartCount: charts.length };
}

export function applyBakedLightmaps(materials, texture, baked) {
    if (!materials?.getAll) return;
    for (const [key, mat] of materials.getAll()) {
        const family = shaderFamily(key);
        mat.lightMap = baked ? texture : null;
        mat.lightMapIntensity = lightMapIntensityFor(family, baked);
        if (family === 'metal') mat.envMapIntensity = baked ? 1.28 : 1.15;
        if (family === 'glass') mat.envMapIntensity = baked ? 1.35 : 1.25;
        mat.needsUpdate = true;
    }
}

export function tintGlazing(materials, palette, inventory) {
    const glass = materials?.get?.('glazing_clear');
    if (!glass || !palette) return null;
    if (!inventory?.hasGlazing) {
        glass.color.setHex(0xc9dce2);
        glass.needsUpdate = true;
        return null;
    }
    const c = palette.glass[0];
    glass.color.setRGB(
        clamp(c[0] * 0.55 + 0.45, 0, 1),
        clamp(c[1] * 0.55 + 0.42, 0, 1),
        clamp(c[2] * 0.55 + 0.40, 0, 1),
    );
    glass.needsUpdate = true;
    return glass.color.getHex();
}

export function sunShadowProfile(quality, slope = 0.45) {
    const q = quality === 'high' || quality === 'low' ? quality : 'default';
    // Keep PCF Vogel-disk radius tight so 5 IGN-rotated taps overlap without halftone stippling.
    const radius = q === 'high' ? 1.35 : q === 'low' ? 0.8 : 1.05;
    const s = clamp(finite(slope, 0.45), 0, 1);
    return {
        radius,
        bias: -0.00042 - 0.00018 * s,
        normalBias: 0.034 + 0.028 * s,
        slope: s,
    };
}

export function estimateShadowSlope(meshes, sun) {
    let acc = 0;
    let count = 0;
    const dir = sun || [0.83, 0.53, 0.176];
    for (const mesh of meshes || []) {
        const nor = mesh.geometry?.getAttribute('normal');
        if (!nor) continue;
        const step = Math.max(3, Math.floor(nor.count / 48) * 3);
        for (let i = 0; i < nor.count; i += step) {
            const ndot = Math.abs(nor.getX(i) * dir[0] + nor.getY(i) * dir[1] + nor.getZ(i) * dir[2]);
            acc += 1 - clamp(ndot, 0, 1);
            count += 1;
        }
    }
    return count ? acc / count : 0.45;
}

export function fillScaleWhenBaked(baked) {
    return baked ? { hemisphere: 0.40, bounce: 0.24 } : { hemisphere: 1, bounce: 1 };
}

export function createGpuBakeSession(renderer, scene, meshes, options = {}) {
    const isNativeWebGPU = Boolean(renderer?.backend?.isWebGPUBackend && renderer?.isWebGPURenderer !== false);
    if (!isNativeWebGPU || options.constrainedWebGPU || !meshes?.length) return null;
    if (options.model && Array.isArray(options.charts) && options.charts.length > 0 && !options.useLightProbeGrid) {
        const radiositySession = createPatchRadiositySession(renderer, options.model, options.charts, {
            constrainedWebGPU: options.constrainedWebGPU,
            quality: options.quality,
            atlasSize: options.atlasSize || 512,
            maxBounces: options.maxBounces ?? (options.quality === 'high' ? 6 : 6),
            maxPatches: options.maxPatches ?? (options.quality === 'high' ? 1024 : 512),
            sun: options.sun,
            sunColor: options.sunColor,
            sunIntensity: options.sunIntensity,
            hemiSky: options.hemiSky,
            hemiGround: options.hemiGround,
            hemiIntensity: options.hemiIntensity,
            basins: options.basins,
            palette: options.palette,
            gutterPx: options.gutterPx ?? 1,
            tsl: options.tsl,
            THREE: options.THREE || T,
        });
        if (radiositySession) return radiositySession;
    }
    try {
        const bounds = options.bounds;
        const width = Math.max(8, bounds?.size?.[0] || 24);
        const height = Math.max(6, bounds?.size?.[1] || 10);
        const depth = Math.max(8, bounds?.size?.[2] || 24);
        const probes = options.quality === 'high' ? [5, 3, 5] : [4, 3, 4];
        const grid = new LightProbeGrid(width, height, depth, probes[0], probes[1], probes[2]);
        if (bounds?.center) grid.position.set(bounds.center[0], bounds.center[1], bounds.center[2]);
        grid.updateBoundingBox();
        const atlasSize = options.atlasSize || 512;
        const mapper = new LightMapper(renderer, atlasSize, (position, normal) =>
            lightProbeGridIrradiance(grid, position, normal));
        mapper.addObjects(meshes.filter((mesh) => mesh.geometry?.getAttribute('uv1')));
        mapper.texture.channel = 1;
        const maxBounces = options.quality === 'high' ? 3 : 2;
        const probesPerTick = options.quality === 'high' ? 4 : 2;
        const far = Math.max(40, (bounds?.radius || 20) * 3);
        return {
            grid,
            mapper,
            pass: 0,
            probeIndex: 0,
            samples: 0,
            done: false,
            failed: false,
            tick() {
                if (this.done || this.failed) return this;
                try {
                    const total = grid.resolution.x * grid.resolution.y * grid.resolution.z;
                    if (this.pass <= maxBounces) {
                        const count = Math.min(probesPerTick, total - this.probeIndex);
                        grid.bake(renderer, scene, {
                            cubemapSize: 8,
                            near: 0.15,
                            far,
                            pass: this.pass,
                            start: this.probeIndex,
                            count,
                            bounces: 0,
                        });
                        this.probeIndex += count;
                        if (this.probeIndex >= total) {
                            this.probeIndex = 0;
                            this.pass += 1;
                        }
                        return this;
                    }
                    mapper.update(options.quality === 'high' ? 2 : 1);
                    this.samples = mapper.samples;
                    if (this.samples >= (options.quality === 'high' ? 16 : 8)) this.done = true;
                    return this;
                } catch (error) {
                    this.failed = true;
                    this.error = error.message;
                    return this;
                }
            },
            dispose() {
                mapper.dispose();
                grid.dispose();
            },
        };
    } catch (error) {
        return { failed: true, error: error.message, done: true, tick() { return this; }, dispose() {} };
    }
}

export function storeBake(key, payload) {
    rememberBake(key, payload);
    return payload;
}
