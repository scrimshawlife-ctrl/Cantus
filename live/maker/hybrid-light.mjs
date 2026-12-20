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
                    const [u, v] = projectChart(axis, pos.getX(idx), pos.getY(idx), pos.getZ(idx));
                    if (u < minU) minU = u;
                    if (u > maxU) maxU = u;
                    if (v < minV) minV = v;
                    if (v > maxV) maxV = v;
                }
            }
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

function rayHitsBox(origin, dir, box, maxDist) {
    let tmin = 0.04;
    let tmax = maxDist;
    for (let i = 0; i < 3; i++) {
        const o = origin[i];
        const d = dir[i];
        if (Math.abs(d) < 1e-8) {
            if (o < box.low[i] || o > box.high[i]) return false;
            continue;
        }
        let t1 = (box.low[i] - o) / d;
        let t2 = (box.high[i] - o) / d;
        if (t1 > t2) {
            const tmp = t1;
            t1 = t2;
            t2 = tmp;
        }
        if (t1 > tmin) tmin = t1;
        if (t2 < tmax) tmax = t2;
        if (tmin > tmax) return false;
    }
    return tmax >= 0.04;
}

function occluded(origin, dir, boxes, maxDist) {
    for (const box of boxes) {
        if (rayHitsBox(origin, dir, box, maxDist)) return true;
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

function skyVisibility(point, normal, boxes) {
    const samples = [
        [0, 1, 0],
        [0.55, 0.75, 0.2],
        [-0.5, 0.78, 0.25],
        [0.2, 0.7, -0.6],
        [-0.25, 0.72, -0.55],
        [0.62, 0.55, -0.35],
    ];
    let visible = 0;
    const origin = [point[0] + normal[0] * 0.08, point[1] + normal[1] * 0.08, point[2] + normal[2] * 0.08];
    for (const dir of samples) {
        const len = Math.hypot(dir[0], dir[1], dir[2]) || 1;
        const d = [dir[0] / len, dir[1] / len, dir[2] / len];
        if (d[0] * normal[0] + d[1] * normal[1] + d[2] * normal[2] < -0.05) continue;
        if (!occluded(origin, d, boxes, 48)) visible += 1;
    }
    return visible / samples.length;
}

export function bakeCpuIrradiance(model, options = {}) {
    const lighting = options.lighting || {};
    const sun = options.sun || [0.83, 0.53, 0.176];
    const palette = options.palette || harmonicPalette(model);
    const basins = options.basins || resolveReflectingBasins(model);
    const charts = options.charts || [];
    const atlasSize = options.atlasSize || 512;
    const boxes = collectOccluders(model);
    const data = new Uint8Array(atlasSize * atlasSize * 4);
    const owned = new Uint8Array(atlasSize * atlasSize);
    const chartRgb = new Array(charts.length);
    const hemiSky = lighting.hemiSky || [0.70, 0.85, 0.83];
    const hemiGround = lighting.hemiGround || [0.84, 0.71, 0.55];
    const hemiIntensity = finite(lighting.hemiIntensity, 0.62);
    const sunColor = lighting.sunColor || [1, 0.89, 0.74];
    const sunIntensity = finite(lighting.sunIntensity, 2.85);
    const bounce = lighting.bounceColor || [0.96, 0.90, 0.80];
    const bounceIntensity = finite(lighting.bounceIntensity, 0.24);

    const paintInterior = (chart, rgb) => {
        const r = clamp(Math.round(rgb[0] * 255), 0, 255);
        const g = clamp(Math.round(rgb[1] * 255), 0, 255);
        const b = clamp(Math.round(rgb[2] * 255), 0, 255);
        const x0 = Math.max(0, chart.px);
        const y0 = Math.max(0, chart.py);
        const x1 = Math.min(atlasSize, chart.px + chart.pw);
        const y1 = Math.min(atlasSize, chart.py + chart.ph);
        for (let y = y0; y < y1; y++) {
            for (let x = x0; x < x1; x++) {
                const pIdx = y * atlasSize + x;
                const i = pIdx * 4;
                data[i] = r;
                data[i + 1] = g;
                data[i + 2] = b;
                data[i + 3] = 255;
                owned[pIdx] = 1;
            }
        }
        return [r, g, b];
    };

    const dilateGutter = (chart, rgbBytes) => {
        const [r, g, b] = rgbBytes;
        const x0 = Math.max(0, chart.px - 1);
        const y0 = Math.max(0, chart.py - 1);
        const x1 = Math.min(atlasSize, chart.px + chart.pw + 1);
        const y1 = Math.min(atlasSize, chart.py + chart.ph + 1);
        for (let y = y0; y < y1; y++) {
            for (let x = x0; x < x1; x++) {
                const pIdx = y * atlasSize + x;
                if (owned[pIdx]) continue;
                const i = pIdx * 4;
                data[i] = r;
                data[i + 1] = g;
                data[i + 2] = b;
                data[i + 3] = 255;
            }
        }
    };

    const denseCharts = charts.length > 80;
    for (let ci = 0; ci < charts.length; ci++) {
        const chart = charts[ci];
        const pos = chart.mesh.geometry.getAttribute('position');
        const nor = chart.mesh.geometry.getAttribute('normal');
        const maxSamples = denseCharts
            ? ((chart.area || 0) > 16 ? 3 : (chart.area || 0) > 4 ? 2 : 1)
            : 10;
        const samples = Math.min(chart.tris.length, maxSamples);
        const step = Math.max(1, Math.floor(chart.tris.length / samples));
        let acc = [0, 0, 0];
        let count = 0;
        for (let s = 0; s < chart.tris.length && count < samples; s += step) {
            const t = chart.tris[s];
            const i = t * 3;
            const point = [
                (pos.getX(i) + pos.getX(i + 1) + pos.getX(i + 2)) / 3,
                (pos.getY(i) + pos.getY(i + 1) + pos.getY(i + 2)) / 3,
                (pos.getZ(i) + pos.getZ(i + 1) + pos.getZ(i + 2)) / 3,
            ];
            const normal = nor
                ? [
                    (nor.getX(i) + nor.getX(i + 1) + nor.getX(i + 2)) / 3,
                    (nor.getY(i) + nor.getY(i + 1) + nor.getY(i + 2)) / 3,
                    (nor.getZ(i) + nor.getZ(i + 1) + nor.getZ(i + 2)) / 3,
                ]
                : [0, 1, 0];
            const nLen = Math.hypot(normal[0], normal[1], normal[2]) || 1;
            normal[0] /= nLen;
            normal[1] /= nLen;
            normal[2] /= nLen;
            const sky = skyVisibility(point, normal, boxes);
            const nDotUp = clamp(normal[1] * 0.5 + 0.5, 0, 1);
            const origin = [point[0] + normal[0] * 0.1, point[1] + normal[1] * 0.1, point[2] + normal[2] * 0.1];
            const sunDot = Math.max(0, normal[0] * sun[0] + normal[1] * sun[1] + normal[2] * sun[2]);
            const sunVis = sunDot > 0 && !occluded(origin, sun, boxes, 64) ? 1 : 0;
            let r = (hemiSky[0] * nDotUp + hemiGround[0] * (1 - nDotUp)) * hemiIntensity * (0.28 + 0.72 * sky);
            let g = (hemiSky[1] * nDotUp + hemiGround[1] * (1 - nDotUp)) * hemiIntensity * (0.28 + 0.72 * sky);
            let b = (hemiSky[2] * nDotUp + hemiGround[2] * (1 - nDotUp)) * hemiIntensity * (0.28 + 0.72 * sky);
            r += sunColor[0] * sunIntensity * sunDot * sunVis * 0.22;
            g += sunColor[1] * sunIntensity * sunDot * sunVis * 0.22;
            b += sunColor[2] * sunIntensity * sunDot * sunVis * 0.22;
            const upBounce = Math.max(0, 0.35 - normal[1]);
            r += bounce[0] * bounceIntensity * upBounce;
            g += bounce[1] * bounceIntensity * upBounce;
            b += bounce[2] * bounceIntensity * upBounce;
            for (let gi = 0; gi < (options.glazed || []).length; gi++) {
                const opening = options.glazed[gi];
                const c = opening.center;
                if (!Array.isArray(c)) continue;
                const dx = c[0] - point[0];
                const dy = c[1] - point[1];
                const dz = c[2] - point[2];
                const dist = Math.hypot(dx, dy, dz) || 1;
                const dir = [dx / dist, dy / dist, dz / dist];
                const facing = Math.max(0, dir[0] * normal[0] + dir[1] * normal[1] + dir[2] * normal[2]);
                if (facing < 0.08 || dist > 14) continue;
                if (occluded(origin, dir, boxes, dist - 0.2)) continue;
                const glass = palette.glass[gi % palette.glass.length];
                const w = facing * (1 - dist / 14) * 0.55;
                r += glass[0] * w;
                g += glass[1] * w;
                b += glass[2] * w;
            }
            for (const basin of basins) {
                if (point[1] < basin.floorY - 0.05) continue;
                const cx = (basin.minX + basin.maxX) * 0.5;
                const cz = (basin.minZ + basin.maxZ) * 0.5;
                const dx = cx - point[0];
                const dz = cz - point[2];
                const dist = Math.hypot(dx, point[1] - basin.floorY, dz);
                if (dist > 10) continue;
                const w = (1 - dist / 10) * Math.max(0.08, 0.45 - normal[1] * 0.2) * 0.4;
                r += palette.water[0] * w;
                g += palette.water[1] * w;
                b += palette.water[2] * w;
            }
            acc[0] += r;
            acc[1] += g;
            acc[2] += b;
            count += 1;
        }
        const inv = count ? 1 / count : 1;
        chartRgb[ci] = paintInterior(chart, [acc[0] * inv, acc[1] * inv, acc[2] * inv]);
    }
    // Pass 2: >= 1 px gutter dilation strictly into unowned gutter pixels so adjacent elements never bleed.
    for (let ci = 0; ci < charts.length; ci++) {
        dilateGutter(charts[ci], chartRgb[ci]);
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
    const radius = q === 'high' ? 4.4 : q === 'low' ? 2.6 : 3.5;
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
            atlasSize: options.atlasSize || 512,
            maxBounces: options.maxBounces ?? (options.quality === 'high' ? 6 : 6),
            maxPatches: options.maxPatches ?? 256,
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
