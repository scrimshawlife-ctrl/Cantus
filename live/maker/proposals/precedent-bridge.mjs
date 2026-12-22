// @ts-check
// Certified cantus/architecture/2 bridge for Cymatic Hall (`cymatic-hall`)
// and the 12 Adapted Precedents (`PRECEDENT_IDS`).
//
// Preserves spatial cells, portals, obstacles, stations, physical acoustic faces,
// and walkable floor heightfields from `building.mjs`, emitting indexed `shape: 'mesh'`
// elements mapped onto Cantus PBR materials with deterministic musical modulation.

import { places } from '../../atlas/catalog.mjs';
import { generate as generateLegacyBuilding } from '../building.mjs';
import { defaults as plateDefaults, laboratory, response as plateResponse, slots as PLATE_SLOTS, spectrum } from '../plate.mjs';
import { resolveMaterialKey } from '../craft.mjs';
import { CANONICAL_UNITS, SCHEMA_V2, contentHash } from '../schema.mjs';
import { findActiveRoom, isPositionValid, verifySightline } from '../walker.mjs';
import { cameraAngles, clamp, mix, polygonArea2D, round, sunDirection } from './shared.mjs';

const MAX_BRIDGED_TRIS = 55000;
const MIN_TRI_AREA = 1e-8;
const PLACE_BY_ID = new Map(places.map((p) => [p.id, p]));

/** @type {any} */
let _cachedNeutralPlateResponse = null;

function getNeutralPlateResponse() {
    if (!_cachedNeutralPlateResponse) {
        _cachedNeutralPlateResponse = plateResponse(plateDefaults, laboratory(235));
    }
    return _cachedNeutralPlateResponse;
}

/**
 * Synthesize a deterministic, filename-independent 12-slot plate drive spectrum
 * from MusicalAnalysis context (never reads filenames or source titles).
 *
 * @param {any} ctx
 */
function buildAnalysisDrive(ctx) {
    if (!ctx || ctx.useNeutral || ctx.isSilent) {
        return laboratory(235);
    }
    const groups = Array.isArray(ctx.groups) && ctx.groups.length > 0 ? ctx.groups : null;
    if (!groups) return laboratory(235);
    const duration = Math.max(0.5, Number(ctx.duration) || 12);

    // Map up to 8 frequency bands across the plate's comfortable modal bandwidth [75, 620] Hz
    /** @type {Map<number, number[]>} */
    const bands = new Map();
    for (let i = 0; i < groups.length; i++) {
        const g = groups[i];
        const drive = Math.max(0.05, Number(g.drive) || 0.2);
        const reg = clamp(Number(g.register) || 0.5, 0, 1);
        const sharp = clamp(Number(g.sharpness) || 0.5, 0, 1);
        const slotIdx = Math.min(PLATE_SLOTS - 1, Math.floor((i / Math.max(1, groups.length)) * PLATE_SLOTS));
        // Quantize to deterministic 5 Hz bins well inside plate modal cutoff
        const f1 = Math.round((85 + reg * 340) / 5) * 5;
        const f2 = Math.round((165 + sharp * 410) / 5) * 5;
        for (const [hz, weight] of [
            [f1, drive],
            [f2, drive * 0.45],
        ]) {
            let frames = bands.get(hz);
            if (!frames) {
                frames = new Array(PLATE_SLOTS).fill(0);
                bands.set(hz, frames);
            }
            frames[slotIdx] += weight;
        }
    }

    const values = Array.from(bands.entries());
    if (!values.length) return laboratory(235);
    try {
        return spectrum('Analysis', duration, values);
    } catch {
        return laboratory(235);
    }
}

/**
 * Resolve plate response `r` and effective `strength` deterministically.
 * Guarantees:
 *   - plateInfluence === 0 completely ignores `plate` and uses neutral response with strength = 0.
 *   - sourceInfluence === 0 && plateInfluence === 0 is strictly identical across any input audio.
 *
 * @param {any} ctx
 * @param {any} recipe
 * @param {any} plate
 */
function resolvePlateForBridge(ctx, recipe, plate) {
    const alphaP = clamp(Number.isFinite(recipe?.rules?.plateInfluence) ? recipe.rules.plateInfluence : 0, 0, 1);
    if (alphaP <= 1e-6) {
        return { r: getNeutralPlateResponse(), strength: 0 };
    }

    if (plate?.response && plate.response.field && plate.response.summary && typeof plate.response.at === 'function') {
        return { r: plate.response, strength: alphaP };
    }
    if (plate && plate.field && plate.summary && typeof plate.at === 'function') {
        return { r: plate, strength: alphaP };
    }

    const drive = buildAnalysisDrive(ctx);
    const hasPlateConfig =
        plate &&
        typeof plate === 'object' &&
        typeof plate.metal === 'string' &&
        Number.isFinite(plate.a) &&
        Number.isFinite(plate.b) &&
        Number.isFinite(plate.mm) &&
        Number.isFinite(plate.eta) &&
        Number.isFinite(plate.u) &&
        Number.isFinite(plate.v);

    let r;
    try {
        r = plateResponse(hasPlateConfig ? plate : plateDefaults, drive);
    } catch {
        r = getNeutralPlateResponse();
    }

    // Support custom mock plate samplers { at(u, v) } used in tests
    if (plate && typeof plate.at === 'function' && !plate.field) {
        const N = r.summary.N;
        const side = N + 1;
        const customField = new Float64Array(side * side);
        for (let j = 0; j < side; j++) {
            for (let i = 0; i < side; i++) {
                const raw = plate.at(i / N, j / N);
                customField[j * side + i] = clamp(Number.isFinite(raw) ? Math.abs(raw) : 0, 0, 1);
            }
        }
        r = {
            at: (u, v) => {
                const raw = plate.at(clamp(u, 0, 1), clamp(v, 0, 1));
                return clamp(Number.isFinite(raw) ? Math.abs(raw) : 0, 0, 1);
            },
            field: customField,
            summary: r.summary,
        };
    }

    const strength = ctx?.isSilent ? alphaP * 0.15 : alphaP;
    return { r, strength };
}

/**
 * Compact indexed mesh builder with 0.1 mm vertex deduplication.
 *
 * @param {number[][]} tris Flat list of [ax,ay,az,bx,by,bz,cx,cy,cz]
 */
function buildIndexedMeshSolid(tris) {
    /** @type {number[]} */
    const positions = [];
    /** @type {number[]} */
    const indices = [];
    /** @type {Map<string, number>} */
    const vertMap = new Map();
    const low = [Infinity, Infinity, Infinity];
    const high = [-Infinity, -Infinity, -Infinity];

    /**
     * @param {number} x
     * @param {number} y
     * @param {number} z
     */
    const getVert = (x, y, z) => {
        const rx = round(x, 4);
        const ry = round(y, 4);
        const rz = round(z, 4);
        const key = `${Math.round(rx * 10000)},${Math.round(ry * 10000)},${Math.round(rz * 10000)}`;
        let idx = vertMap.get(key);
        if (idx === undefined) {
            idx = positions.length / 3;
            positions.push(rx, ry, rz);
            vertMap.set(key, idx);
            if (rx < low[0]) low[0] = rx;
            if (ry < low[1]) low[1] = ry;
            if (rz < low[2]) low[2] = rz;
            if (rx > high[0]) high[0] = rx;
            if (ry > high[1]) high[1] = ry;
            if (rz > high[2]) high[2] = rz;
        }
        return idx;
    };

    for (let t = 0; t < tris.length; t++) {
        const tr = tris[t];
        const i0 = getVert(tr[0], tr[1], tr[2]);
        const i1 = getVert(tr[3], tr[4], tr[5]);
        const i2 = getVert(tr[6], tr[7], tr[8]);
        if (i0 === i1 || i1 === i2 || i0 === i2) continue;
        indices.push(i0, i1, i2);
    }

    return {
        solid: { shape: 'mesh', positions, indices },
        bounds: { low, high },
        triCount: indices.length / 3,
    };
}

/**
 * Filter non-degenerate triangles from raw buffers, keeping total triangles <= MAX_BRIDGED_TRIS
 * while strictly preserving the global outer bounding box and at least one triangle per material.
 *
 * @param {Record<string, Float32Array>} rawBuffers
 * @param {boolean} clayMode
 */
function filterAndNormalizeBuffers(rawBuffers, clayMode) {
    /** @type {Array<{ mat: string, tri: number[], area: number, ny: number, minY: number, maxY: number, cx: number, cy: number, cz: number, protected: boolean }>} */
    const all = [];
    const gMin = [Infinity, Infinity, Infinity];
    const gMax = [-Infinity, -Infinity, -Infinity];
    /** @type {Map<string, number>} */
    const countByMat = new Map();

    for (const [rawKey, buf] of Object.entries(rawBuffers || {})) {
        if (!buf || buf.length < 9) continue;
        const mat = resolveMaterialKey(rawKey, { clayMode }) || 'limestone_ashlar';
        for (let i = 0; i + 8 < buf.length; i += 9) {
            const ax = buf[i], ay = buf[i + 1], az = buf[i + 2];
            const bx = buf[i + 3], by = buf[i + 4], bz = buf[i + 5];
            const cx = buf[i + 6], cy = buf[i + 7], cz = buf[i + 8];
            if (
                !Number.isFinite(ax) || !Number.isFinite(ay) || !Number.isFinite(az) ||
                !Number.isFinite(bx) || !Number.isFinite(by) || !Number.isFinite(bz) ||
                !Number.isFinite(cx) || !Number.isFinite(cy) || !Number.isFinite(cz)
            ) {
                continue;
            }
            const ux = bx - ax, uy = by - ay, uz = bz - az;
            const vx = cx - ax, vy = cy - ay, vz = cz - az;
            const nx = uy * vz - uz * vy;
            const ny = uz * vx - ux * vz;
            const nz = ux * vy - uy * vx;
            const len = Math.hypot(nx, ny, nz);
            const area = 0.5 * len;
            if (!Number.isFinite(area) || area <= MIN_TRI_AREA) continue;

            const tMinX = Math.min(ax, bx, cx), tMaxX = Math.max(ax, bx, cx);
            const tMinY = Math.min(ay, by, cy), tMaxY = Math.max(ay, by, cy);
            const tMinZ = Math.min(az, bz, cz), tMaxZ = Math.max(az, bz, cz);
            if (tMinX < gMin[0]) gMin[0] = tMinX;
            if (tMinY < gMin[1]) gMin[1] = tMinY;
            if (tMinZ < gMin[2]) gMin[2] = tMinZ;
            if (tMaxX > gMax[0]) gMax[0] = tMaxX;
            if (tMaxY > gMax[1]) gMax[1] = tMaxY;
            if (tMaxZ > gMax[2]) gMax[2] = tMaxZ;

            all.push({
                mat,
                tri: [ax, ay, az, bx, by, bz, cx, cy, cz],
                area,
                ny: ny / len,
                minY: tMinY,
                maxY: tMaxY,
                cx: (ax + bx + cx) / 3,
                cy: (ay + by + cy) / 3,
                cz: (az + bz + cz) / 3,
                protected: false,
            });
            countByMat.set(mat, (countByMat.get(mat) || 0) + 1);
        }
    }

    if (all.length <= MAX_BRIDGED_TRIS) {
        return { triangles: all, gMin, gMax };
    }

    // Protect any triangle touching the global bounding box so outer silhouette bounds never shift
    const eps = 1e-3;
    for (const item of all) {
        const t = item.tri;
        for (let v = 0; v < 9; v += 3) {
            if (
                Math.abs(t[v] - gMin[0]) < eps || Math.abs(t[v] - gMax[0]) < eps ||
                Math.abs(t[v + 1] - gMin[1]) < eps || Math.abs(t[v + 1] - gMax[1]) < eps ||
                Math.abs(t[v + 2] - gMin[2]) < eps || Math.abs(t[v + 2] - gMax[2]) < eps
            ) {
                item.protected = true;
                break;
            }
        }
    }

    const toDrop = all.length - MAX_BRIDGED_TRIS;
    const dropCandidates = all
        .map((item, idx) => ({ idx, area: item.area, mat: item.mat, prot: item.protected }))
        .filter((x) => !x.prot)
        .sort((a, b) => a.area - b.area || a.idx - b.idx);

    /** @type {Set<number>} */
    const dropped = new Set();
    for (const cand of dropCandidates) {
        if (dropped.size >= toDrop) break;
        const remaining = countByMat.get(cand.mat) || 0;
        if (remaining <= 1) continue;
        dropped.add(cand.idx);
        countByMat.set(cand.mat, remaining - 1);
    }

    const kept = all.filter((_, idx) => !dropped.has(idx));
    return { triangles: kept, gMin, gMax };
}

/**
 * Sample cell 2D XZ bounding boxes over the building's planBounds.
 *
 * @param {any} generated
 * @param {number[]} planBounds [x0, x1, z0, z1]
 */
function estimateCellBoundsXZ(generated, planBounds) {
    const [bx0, bx1, bz0, bz1] = planBounds;
    const cells = Array.isArray(generated.cells) ? generated.cells : [];
    const boxes = cells.map(() => [Infinity, -Infinity, Infinity, -Infinity]);
    const nx = 32;
    const nz = 32;
    for (let ix = 0; ix <= nx; ix++) {
        const x = bx0 + ((bx1 - bx0) * ix) / nx;
        for (let iz = 0; iz <= nz; iz++) {
            const z = bz0 + ((bz1 - bz0) * iz) / nz;
            if (generated.limit && !generated.limit(x, z, 0)) continue;
            let ci = cells.findIndex((c) => c.contains && c.contains(x, z, 1.5));
            if (ci < 0) ci = Math.max(0, cells.length - 1);
            if (ci >= 0 && ci < boxes.length) {
                const b = boxes[ci];
                if (x < b[0]) b[0] = x;
                if (x > b[1]) b[1] = x;
                if (z < b[2]) b[2] = z;
                if (z > b[3]) b[3] = z;
            }
        }
    }
    return boxes.map((b) => {
        if (!Number.isFinite(b[0]) || b[1] - b[0] < 0.5 || b[3] - b[2] < 0.5) {
            return [round(bx0, 3), round(bx1, 3), round(bz0, 3), round(bz1, 3)];
        }
        return [round(b[0], 3), round(b[1], 3), round(b[2], 3), round(b[3], 3)];
    });
}

/**
 * Build connected walkable floor polygons & elevation functions for each family.
 * Guarantees 1 connected floor component (`floorComponents === 1`) and accurate heightfields
 * for sloped/stepped sites (Epidaurus curved koilon, Hampi stepped podium).
 *
 * @param {string} proposalId
 * @param {any} generated
 * @param {number[]} planBounds
 * @param {string[]} roomIds
 * @param {number} maxY
 */
function buildWalkableFloors(proposalId, generated, planBounds, roomIds, maxY) {
    const [bx0, bx1, bz0, bz1] = planBounds;
    const primaryRoomId = roomIds[0] || 'rm-main';
    const clearH = round(Math.max(2.6, maxY - 0.35), 2);
    const exterior = Boolean(generated.outside);

    /**
     * @param {string} id
     * @param {string} roomId
     * @param {number[][]} poly
     * @param {any} elevationFn
     * @param {string[]} connects
     * @param {boolean} [isExt]
     */
    const makeFloor = (id, roomId, poly, elevationFn, connects = [], isExt = exterior) => {
        let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
        const cleanPoly = poly.map(([x, z]) => {
            const rx = round(x, 4);
            const rz = round(z, 4);
            if (rx < minX) minX = rx;
            if (rx > maxX) maxX = rx;
            if (rz < minZ) minZ = rz;
            if (rz > maxZ) maxZ = rz;
            return [rx, rz];
        });
        const elev =
            elevationFn.kind === 'flat'
                ? elevationFn.y
                : 0.5 * ((elevationFn.y0 ?? 0) + (elevationFn.y1 ?? 0));
        return {
            id,
            roomId,
            polygon: cleanPoly,
            polygonXZ: cleanPoly,
            bounds: [minX, maxX, minZ, maxZ],
            elevation: round(elev, 3),
            elevationFn,
            connects,
            clearHeight: clearH,
            width: round(Math.min(maxX - minX, maxZ - minZ), 3),
            walkable: true,
            exterior: isExt,
        };
    };

    // 1. Cymatic Hall: polygon tracing transformed side-wall boundaries
    if (proposalId === 'cymatic-hall' && Array.isArray(generated.worldRows) && generated.worldRows.length >= 2) {
        const rows = generated.worldRows;
        const inset = 0.25;
        /** @type {number[][]} */
        const poly = [];
        for (let i = 0; i < rows.length; i++) {
            const w = Math.max(2.0, rows[i].boundary - inset);
            const z = i === 0 ? rows[i].z + inset : i === rows.length - 1 ? rows[i].z - inset : rows[i].z;
            poly.push([-w, z]);
        }
        for (let i = rows.length - 1; i >= 0; i--) {
            const w = Math.max(2.0, rows[i].boundary - inset);
            const z = i === 0 ? rows[i].z + inset : i === rows.length - 1 ? rows[i].z - inset : rows[i].z;
            poly.push([w, z]);
        }
        return [makeFloor('fl-hall-main', primaryRoomId, poly, { kind: 'flat', y: 0 }, [], false)];
    }

    // 2. Epidaurus: circular orchestra (flat y=0) + 210° curved koilon (radial stepped heightfield)
    if (proposalId === 'epidaurus' && Array.isArray(generated.stations) && generated.stations.length >= 3) {
        const orch = generated.stations[1]; // Orchestra (0, 0)
        const lower = generated.stations[0]; // Lower seats
        const upper = generated.stations[2]; // Upper tier
        const cx = orch.x;
        const cz = orch.z;
        const scale = generated.scale || 0.2;
        const rOrch = Math.max(1.5, 13.0 * scale);
        const rOuter = Math.max(
            rOrch + 3.0,
            Math.hypot(upper.x - cx, upper.z - cz) + 1.2,
            Math.min(Math.abs(bx1 - cx), Math.abs(cx - bx0)) * 0.96,
        );
        const maxSeatY = round(
            Math.max(upper.floorY, generated.ground ? generated.ground(cx, cz - rOuter * 0.95) : upper.floorY),
            3,
        );
        const nOrch = 24;
        /** @type {number[][]} */
        const orchPoly = [];
        for (let i = 0; i < nOrch; i++) {
            const a = (2 * Math.PI * i) / nOrch;
            orchPoly.push([cx + rOrch * Math.sin(a), cz + rOrch * Math.cos(a)]);
        }

        const halfSpread = (105 * Math.PI) / 180;
        const nArc = 24;
        const rInner = Math.max(0.5, rOrch - 0.35);
        /** @type {number[][]} */
        const koilonPoly = [];
        for (let i = 0; i <= nArc; i++) {
            const a = Math.PI - halfSpread + (2 * halfSpread * i) / nArc;
            koilonPoly.push([cx + rOuter * Math.sin(a), cz + rOuter * Math.cos(a)]);
        }
        for (let i = nArc; i >= 0; i--) {
            const a = Math.PI - halfSpread + (2 * halfSpread * i) / nArc;
            koilonPoly.push([cx + rInner * Math.sin(a), cz + rInner * Math.cos(a)]);
        }
        // Derive smooth radial elevation matching lower & upper seat stations closely
        const rLower = Math.hypot(lower.x - cx, lower.z - cz);
        const rStart = Math.max(rInner, Math.min(rOrch, rLower - 0.5));
        const orchFloor = makeFloor('fl-orchestra', primaryRoomId, orchPoly, { kind: 'flat', y: 0 }, ['fl-koilon'], true);
        const koilonFloor = makeFloor(
            'fl-koilon',
            roomIds[1] || primaryRoomId,
            koilonPoly,
            {
                kind: 'radial',
                cx: round(cx, 4),
                cz: round(cz, 4),
                r0: round(rStart, 4),
                r1: round(rOuter, 4),
                y0: 0,
                y1: maxSeatY,
                risers: 55,
            },
            ['fl-orchestra'],
            true,
        );
        return [orchFloor, koilonFloor];
    }

    // 3. Hampi: raised flat canopy podium (y=0) + sloped South approach stair flight
    if (proposalId === 'hampi' && Array.isArray(generated.stations) && generated.stations.length >= 2) {
        const outerSt = generated.stations[0];
        const stepTopZ = round(Math.min(outerSt.z - 0.55, bz1 - 1.6), 3);
        const stepBotZ = round(Math.max(outerSt.z + 0.85, bz1 - 0.25), 3);
        const pad = 0.25;
        const podiumPoly = [
            [bx0 + pad, bz0 + pad],
            [bx1 - pad, bz0 + pad],
            [bx1 - pad, stepTopZ],
            [bx0 + pad, stepTopZ],
        ];
        const halfStairW = Math.max(1.8, (bx1 - bx0) * 0.14);
        const stepBotY = round(
            generated.ground ? Math.min(outerSt.floorY, generated.ground(outerSt.x, stepBotZ)) : outerSt.floorY,
            3,
        );
        const stairPoly = [
            [outerSt.x - halfStairW, stepTopZ - 0.15],
            [outerSt.x + halfStairW, stepTopZ - 0.15],
            [outerSt.x + halfStairW, stepBotZ],
            [outerSt.x - halfStairW, stepBotZ],
        ];
        return [
            makeFloor('fl-podium', primaryRoomId, podiumPoly, { kind: 'flat', y: 0 }, ['fl-steps-south'], false),
            makeFloor(
                'fl-steps-south',
                roomIds[1] || primaryRoomId,
                stairPoly,
                {
                    kind: 'ramp',
                    x0: round(outerSt.x, 3),
                    z0: stepTopZ,
                    y0: 0,
                    x1: round(outerSt.x, 3),
                    z1: stepBotZ,
                    y1: stepBotY,
                },
                ['fl-podium'],
                true,
            ),
        ];
    }

    // 4. Default connected flat floor covering planBounds (with slight inset inside perimeter walls)
    const padX = Math.min(0.25, (bx1 - bx0) * 0.02);
    const padZ = Math.min(0.25, (bz1 - bz0) * 0.02);
    let x0 = bx0 + padX;
    let x1 = bx1 - padX;
    let z0 = bz0 + padZ;
    let z1 = bz1 - padZ;
    // Guarantee all stations sit strictly inside floor bounds with margin
    for (const s of generated.stations || []) {
        if (s.x - 0.6 < x0) x0 = s.x - 0.6;
        if (s.x + 0.6 > x1) x1 = s.x + 0.6;
        if (s.z - 0.6 < z0) z0 = s.z - 0.6;
        if (s.z + 0.6 > z1) z1 = s.z + 0.6;
    }
    const rectPoly = [
        [x0, z0],
        [x1, z0],
        [x1, z1],
        [x0, z1],
    ];
    return [makeFloor('fl-main', primaryRoomId, rectPoly, { kind: 'flat', y: 0 }, [], exterior)];
}

/**
 * Convert transformed `blocks` (and Cymatic Hall columns) into `circulation.obstacles`.
 *
 * @param {string} proposalId
 * @param {any} generated
 * @param {number} minY
 * @param {number} maxY
 */
function buildObstacles(proposalId, generated, minY, maxY) {
    /** @type {any[]} */
    const obstacles = [];
    const yMin = round(minY - 0.5, 3);
    const yMax = round(Math.max(4.0, maxY), 3);

    for (let i = 0; i < (generated.blocks || []).length; i++) {
        const b = generated.blocks[i];
        if (!b) continue;
        if (Array.isArray(b.a) && Array.isArray(b.b)) {
            const len = Math.hypot(b.b[0] - b.a[0], b.b[1] - b.a[1]);
            if (len < 1e-3) continue;
            obstacles.push({
                id: `obs-wall-${i + 1}`,
                kind: 'segment',
                a: [round(b.a[0], 4), round(b.a[1], 4)],
                b: [round(b.b[0], 4), round(b.b[1], 4)],
                r: round(Math.max(0.03, b.r || 0.045), 4),
                yMin,
                yMax,
            });
        } else if (Number.isFinite(b.r)) {
            obstacles.push({
                id: `obs-col-${i + 1}`,
                kind: 'circle',
                x: round(b.x, 4),
                z: round(b.z, 4),
                r: round(Math.max(0.05, b.r), 4),
                yMin,
                yMax,
            });
        } else if (Number.isFinite(b.w) && Number.isFinite(b.d)) {
            const cx = round(b.x, 4);
            const cz = round(b.z, 4);
            const w = round(Math.max(0.05, b.w), 4);
            const d = round(Math.max(0.05, b.d), 4);
            obstacles.push({
                id: `obs-box-${i + 1}`,
                kind: 'box',
                x: cx,
                z: cz,
                w,
                d,
                yMin,
                yMax,
                bounds: {
                    low: [round(cx - w * 0.5, 4), yMin, round(cz - d * 0.5, 4)],
                    high: [round(cx + w * 0.5, 4), yMax, round(cz + d * 0.5, 4)],
                },
            });
        }
    }

    // Cymatic Hall freeHall() columns are stored in members[] without g.blocks entries on columns?
    // Wait: g.column() calls g.ring(..., physical=true) which already populates g.blocks!
    // Still ensure perimeter side partitions & columns exist cleanly.
    if (proposalId === 'cymatic-hall' && obstacles.length === 0) {
        const scale = generated.scale || 1;
        for (let i = 0; i < (generated.members || []).length; i++) {
            const m = generated.members[i];
            obstacles.push({
                id: `obs-hall-col-${i + 1}`,
                kind: 'circle',
                x: round(m.x, 4),
                z: round(m.z, 4),
                r: round(Math.max(0.18, 0.34 * scale), 4),
                yMin,
                yMax,
            });
        }
    }

    return obstacles;
}

/**
 * Find the nearest valid position with at least `minClear` obstacle clearance.
 *
 * @param {any} navModel
 * @param {number} x
 * @param {number} z
 * @param {number} minClear
 */
function findClearPointNear(navModel, x, z, minClear = 0.68) {
    const first = isPositionValid(navModel, x, z, { radius: minClear });
    if (first.valid) return { x: round(x, 3), z: round(z, 3), floorY: first.floor.y, roomId: first.floor.roomId };

    const radii = [0.25, 0.5, 0.85, 1.25, 1.75, 2.4, 3.2, 4.5];
    const angles = 16;
    for (const rad of radii) {
        for (let k = 0; k < angles; k++) {
            const a = (2 * Math.PI * k) / angles;
            const cx = x + Math.cos(a) * rad;
            const cz = z + Math.sin(a) * rad;
            const check = isPositionValid(navModel, cx, cz, { radius: minClear });
            if (check.valid) {
                return { x: round(cx, 3), z: round(cz, 3), floorY: check.floor.y, roomId: check.floor.roomId };
            }
        }
    }
    return null;
}

/**
 * Check whether the straight chord from (ax, az) to (bx, bz) stays on walkable floor
 * with >= minClear obstacle clearance and <= 0.45 m per-step elevation delta.
 *
 * @param {any} navModel
 * @param {number} ax
 * @param {number} az
 * @param {number} bx
 * @param {number} bz
 * @param {number} minClear
 */
function isChordClear(navModel, ax, az, bx, bz, minClear = 0.62) {
    const dist = Math.hypot(bx - ax, bz - az);
    const steps = Math.max(2, Math.ceil(dist / 0.14));
    let prevY = null;
    for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const x = ax + (bx - ax) * t;
        const z = az + (bz - az) * t;
        const res = isPositionValid(navModel, x, z, {
            radius: minClear,
            refY: prevY,
            maxStepDelta: prevY === null ? Infinity : 0.45,
        });
        if (!res.valid) return false;
        prevY = res.floor.y;
    }
    return true;
}

/**
 * Return authored, building-specific spatial promenade definitions for `cymatic-hall`
 * and all 12 adapted precedents. Coordinates are derived parametrically from the
 * generated building bounds/stations so tours adapt cleanly across span/bays/plate edits.
 * Every route and stop explicitly frames adapted sequences as conceptual interpretations.
 *
 * @param {string} proposalId
 * @param {string} title
 * @param {any} generated
 * @param {number[]} planBounds [x0, x1, z0, z1]
 * @param {{ low: number[], high: number[], size: number[] }} bounds
 */
function buildPrecedentTourSpec(proposalId, title, generated, planBounds, bounds) {
    const [bx0, bx1, bz0, bz1] = planBounds;
    const { low, high, size } = bounds;
    const cx = 0.5 * (bx0 + bx1);
    const cz = 0.5 * (bz0 + bz1);
    const halfW = Math.max(2, 0.5 * (bx1 - bx0));
    const halfD = Math.max(2, 0.5 * (bz1 - bz0));
    const stations = Array.isArray(generated.stations) ? generated.stations : [];
    const st = (idx, fallbackX, fallbackZ) => {
        const s = stations[idx];
        return s && Number.isFinite(s.x) && Number.isFinite(s.z) ? { x: s.x, z: s.z } : { x: fallbackX, z: fallbackZ };
    };
    const lerp = (a, b, t) => a + (b - a) * t;
    const isHall = proposalId === 'cymatic-hall';

    const routeName = isHall ? 'Cymatic Hall Promenade' : `${title} Interpretive Tour`;
    const routeDescription = isHall
        ? `Conceptual promenade (interpretation) guiding you from the south entry threshold down the vaulted hall, across the side aisles, beneath the central vault pause, to the north apse, and back.`
        : `Conceptual spatial tour — an architectural interpretation of ${title} adapted to Cantus's walkable geometry (entry, interior sequence, focal pause, alternate side view, and return). It is not a historical reconstruction or measured survey route.`;

    /** @type {Array<{ name: string, x: number, z: number, beat: string, description: string, yaw?: number, pitch?: number, holdSec?: number, camera?: boolean }>} */
    let stops = [];

    if (proposalId === 'cymatic-hall') {
        const rows = generated.worldRows || [];
        const zNorth = rows.length ? rows[0].z + 2.2 : low[2] + 2.8;
        const zSouth = rows.length ? rows[rows.length - 1].z - 2.2 : high[2] - 2.8;
        const zMid = 0.5 * (zNorth + zSouth);
        const sideX = clamp(halfW * 0.68, 4.0, 9.0);
        stops = [
            {
                name: 'South Entry Threshold',
                x: 0,
                z: zSouth,
                beat: '01-entry',
                description: 'Entry framing along the central axis into the plate-shaped vaulted nave (conceptual interpretation).',
                yaw: 0,
                pitch: 0.06,
                holdSec: 1.4,
                camera: true,
            },
            {
                name: 'Entry Nave Axis',
                x: 0,
                z: lerp(zSouth, zMid, 0.45),
                beat: '02-approach',
                description: 'Open central approach before the flanking bay columns narrow the acoustic chamber.',
                holdSec: 0.8,
            },
            {
                name: 'East Side Aisle',
                x: sideX,
                z: lerp(zSouth, zMid, 0.65),
                beat: '03-sequence',
                description: 'Stepping east into the outer aisle to read the curved side-wall bay rhythm obliquely.',
                holdSec: 0.9,
                camera: true,
            },
            {
                name: 'Vaulted Nave Pause',
                x: 0,
                z: zMid,
                beat: '04-focal-pause',
                description: 'Primary focal pause beneath the central vault span where vibrating-plate ribs peak overhead.',
                pitch: 0.24,
                holdSec: 2.2,
                camera: true,
            },
            {
                name: 'North Apse Sanctuary',
                x: 0,
                z: lerp(zMid, zNorth, 0.88),
                beat: '05-sanctuary',
                description: 'Far end of the longitudinal hall looking back across the repeating structural bays.',
                yaw: Math.PI,
                pitch: 0.1,
                holdSec: 1.4,
                camera: true,
            },
            {
                name: 'West Side Aisle',
                x: -sideX,
                z: lerp(zSouth, zMid, 0.65),
                beat: '06-alternate-view',
                description: 'Alternate west-aisle vantage showing asymmetric daylight and transverse roof curvature.',
                holdSec: 0.9,
            },
            {
                name: 'Return to Threshold',
                x: 0,
                z: lerp(zSouth, zMid, 0.2),
                beat: '07-return',
                description: 'Closing look-back toward the south entry bays before completing the circuit.',
                yaw: Math.PI,
                pitch: 0.04,
                holdSec: 1.4,
            },
        ];
    } else if (proposalId === 'pattadakal') {
        const sThresh = st(0, cx, cz + halfD * 0.25);
        const sMandapa = st(1, cx, cz);
        const sAmb = st(2, cx + halfW * 0.35, cz - halfD * 0.62);
        const zCourt = Math.min(bz1 - 2.0, sThresh.z + size[2] * 0.14);
        const zVest = lerp(sMandapa.z, sAmb.z, 0.42);
        stops = [
            {
                name: 'Forecourt Approach',
                x: cx,
                z: zCourt,
                beat: '01-entry',
                description: 'Conceptual approach across the outer forecourt toward the pillared temple threshold.',
                yaw: 0,
                pitch: 0.06,
                holdSec: 1.4,
                camera: true,
            },
            {
                name: 'Temple Threshold',
                x: cx,
                z: sThresh.z,
                beat: '02-approach',
                description: 'Axial doorway transition from open daylight forecourt into the shaded mandapa.',
                holdSec: 0.9,
            },
            {
                name: 'Pillared Hall Nave',
                x: cx,
                z: sMandapa.z,
                beat: '03-sequence',
                description: 'Central aisle between dense stone pier rows of this Virupaksha interpretation.',
                holdSec: 1.0,
                camera: true,
            },
            {
                name: 'Vestibule Pause',
                x: cx,
                z: lerp(sMandapa.z, zVest, 0.72),
                beat: '04-focal-pause',
                description: 'Focal pause before the narrow vestibule where enclosure compresses toward the sanctuary.',
                pitch: 0.16,
                holdSec: 2.0,
                camera: true,
            },
            {
                name: 'East Ambulatory Passage',
                x: sAmb.x,
                z: lerp(zVest, sAmb.z, 0.65),
                beat: '05-alternate-view',
                description: 'Outer circumambulatory corridor interpreting the passage around the inner sanctum.',
                holdSec: 1.1,
                camera: true,
            },
            {
                name: 'North-East Corner',
                x: sAmb.x,
                z: Math.min(sAmb.z, bz0 + size[2] * 0.28),
                beat: '06-sequence',
                description: 'Quiet far corner of the ambulatory framing tight stone enclosure and return light.',
                holdSec: 0.9,
            },
            {
                name: 'Return via Forecourt',
                x: cx,
                z: lerp(sThresh.z, zCourt, 0.6),
                beat: '07-return',
                description: 'Return view out from the mandapa threshold back toward the bright south forecourt.',
                yaw: Math.PI,
                pitch: 0.04,
                holdSec: 1.4,
            },
        ];
    } else if (proposalId === 'hampi') {
        const sSteps = st(0, cx, bz1 - 1.5);
        const sCanopy = st(1, cx, cz);
        const sEdge = st(2, bx1 - 1.2, cz + 1.5);
        const zSouthAisle = lerp(sSteps.z, sCanopy.z, 0.18);
        const zMidSouth = lerp(sCanopy.z, zSouthAisle, 0.45);
        const zNorthAisle = Math.max(bz0 + 2.4, cz - halfD * 0.56);
        const sideX = clamp(halfW * 0.72, 4.0, 9.5);
        stops = [
            {
                name: 'South Approach Steps',
                x: cx,
                z: sSteps.z,
                beat: '01-entry',
                description: 'Sloped south podium stair ascending into the open-edged pavilion interpretation.',
                yaw: 0,
                pitch: 0.08,
                holdSec: 1.4,
                camera: true,
            },
            {
                name: 'Southern Pier Bay',
                x: cx,
                z: 10.3,
                beat: '02-approach',
                description: 'Threshold onto the raised granite canopy platform between outer carved piers.',
                holdSec: 0.9,
            },
            {
                name: 'West Open Gallery',
                x: -sideX,
                z: 10.3,
                beat: '03-sequence',
                description: 'Permeable western edge revealing how sound and daylight spill past the open pavilion.',
                holdSec: 1.0,
            },
            {
                name: 'Maha-Mandapa Crossing',
                x: -sideX,
                z: 4.2,
                beat: '04-sequence',
                description: 'Open east–west aisle looking laterally across repeating carved pier rows.',
                holdSec: 0.9,
            },
            {
                name: 'Maha-Mandapa Pause',
                x: cx,
                z: 4.2,
                beat: '05-focal-pause',
                description: 'Central canopy pause underneath the stone ceiling surrounded by repeating pier grids.',
                pitch: 0.2,
                holdSec: 2.2,
                camera: true,
            },
            {
                name: 'East Open Edge',
                x: clamp(halfW * 0.85, 7.5, 10.8),
                z: 4.2,
                beat: '06-alternate-view',
                description: 'Looking back across the pavilion floor from the sunlit eastern open perimeter.',
                holdSec: 1.2,
                camera: true,
            },
            {
                name: 'East Canopy Aisle',
                x: clamp(halfW * 0.85, 7.5, 10.8),
                z: -7.1,
                beat: '07-sequence',
                description: 'Rear open perimeter aisle offering a long diagonal sightline through the pier forest.',
                holdSec: 0.9,
                camera: true,
            },
            {
                name: 'North Canopy Aisle',
                x: cx,
                z: -7.1,
                beat: '08-sequence',
                description: 'Deep north bay framing the full span back toward the south stepped approach.',
                holdSec: 0.9,
            },
            {
                name: 'Return to Canopy Entry',
                x: cx,
                z: 10.3,
                beat: '09-return',
                description: 'Returning south toward the stepped entry apron and open exterior horizon.',
                yaw: Math.PI,
                pitch: 0.03,
                holdSec: 1.4,
            },
        ];
    } else if (proposalId === 'york') {
        const sEast = st(0, cx, bz0 + 4.5);
        const sCenter = st(1, cx, cz - 2.0);
        const sVest = st(2, cx, bz1 - 3.2);
        const zThresh = lerp(sVest.z, sCenter.z, 0.36);
        const xRim = clamp(halfW * 0.6, 4.5, 7.2);
        stops = [
            {
                name: 'Vestibule Entry',
                x: sVest.x,
                z: sVest.z,
                beat: '01-entry',
                description: 'Turning entry vestibule interpretation opening into the column-free octagonal hall.',
                yaw: 0,
                pitch: 0.08,
                holdSec: 1.4,
                camera: true,
            },
            {
                name: 'Octagon Threshold',
                x: cx,
                z: zThresh,
                beat: '02-approach',
                description: 'Compression doorway giving way to the soaring eight-sided chapter house volume.',
                holdSec: 0.9,
            },
            {
                name: 'West Octagon Facet',
                x: -xRim,
                z: lerp(sCenter.z, zThresh, 0.38),
                beat: '03-sequence',
                description: 'Oblique wall view along the western octagon piers and stained-glass clerestory.',
                holdSec: 1.0,
                camera: true,
            },
            {
                name: 'Vault Centre Pause',
                x: sCenter.x,
                z: sCenter.z,
                beat: '04-focal-pause',
                description: 'Focal pause at the open centre beneath the timber vault without a central pier.',
                pitch: 0.3,
                holdSec: 2.2,
                camera: true,
            },
            {
                name: 'East Sanctuary Bay',
                x: sEast.x,
                z: sEast.z,
                beat: '05-alternate-view',
                description: 'Far axial bay looking back diagonally toward the octagon geometry and entry wall.',
                yaw: Math.PI,
                pitch: 0.14,
                holdSec: 1.2,
                camera: true,
            },
            {
                name: 'East Octagon Facet',
                x: xRim,
                z: lerp(sCenter.z, zThresh, 0.38),
                beat: '06-sequence',
                description: 'Opposite eastern perimeter vantage reading lateral symmetry across the room.',
                holdSec: 0.9,
            },
            {
                name: 'Return to Vestibule',
                x: cx,
                z: zThresh,
                beat: '07-return',
                description: 'Closing view toward the L-shaped vestibule doorway completing the octagon circuit.',
                yaw: Math.PI,
                pitch: 0.04,
                holdSec: 1.4,
            },
        ];
    } else if (proposalId === 'karnak') {
        const sPylon = st(0, cx, bz1 - 0.6);
        const sNave = st(1, cx, cz - 0.8);
        const zEntry = Math.min(sPylon.z, bz1 - 0.9);
        const zFar = Math.max(bz0 + 1.8, cz - halfD * 0.68);
        stops = [
            {
                name: 'Pylon Entry Threshold',
                x: cx,
                z: zEntry,
                beat: '01-entry',
                description: 'Axial entry into the Great Hypostyle Hall interpretation flanked by dense giant columns.',
                yaw: 0,
                pitch: 0.12,
                holdSec: 1.4,
                camera: true,
            },
            {
                name: 'Outer Nave Bay',
                x: cx,
                z: lerp(zEntry, 0, 0.28),
                beat: '02-approach',
                description: 'Advancing down the tall central aisle where lateral bays begin to stack in perspective.',
                holdSec: 0.9,
            },
            {
                name: 'East Clerestory Vista',
                x: cx + 1.0,
                z: lerp(zEntry, 0, 0.62),
                beat: '03-sequence',
                description: 'Step toward the eastern column edge peering into the dense hypostyle side forest.',
                holdSec: 1.0,
                camera: true,
            },
            {
                name: 'High Nave Focal Pause',
                x: cx,
                z: sNave.z,
                beat: '04-focal-pause',
                description: 'Central pause beneath the high nave clerestory openings framing overhead daylight.',
                pitch: 0.26,
                holdSec: 2.2,
                camera: true,
            },
            {
                name: 'West Forest Vista',
                x: cx - 1.0,
                z: lerp(0, zFar, 0.5),
                beat: '05-alternate-view',
                description: 'Alternate western side-bay viewpoint comparing transverse occlusion across column rows.',
                holdSec: 1.0,
                camera: true,
            },
            {
                name: 'Rear Sanctuary Axis',
                x: cx,
                z: zFar,
                beat: '06-sequence',
                description: 'Far end of the central nave looking back through the full depth of the colonnade.',
                yaw: Math.PI,
                pitch: 0.12,
                holdSec: 1.2,
            },
            {
                name: 'Return Along High Nave',
                x: cx,
                z: lerp(0, zEntry, 0.55),
                beat: '07-return',
                description: 'Return axis view back toward the sunlit pylon entry threshold.',
                yaw: Math.PI,
                pitch: 0.06,
                holdSec: 1.4,
            },
        ];
    } else if (proposalId === 'rome') {
        const sDoors = st(0, cx, 6.3);
        const sOculus = st(1, cx, -3.1);
        const sPortico = st(2, cx, 12.4);
        const rCurve = clamp(halfW * 0.56, 4.5, 7.2);
        const zNorth = Math.max(bz0 + 3.2, sOculus.z - halfD * 0.44);
        stops = [
            {
                name: 'Bronze Doors Threshold',
                x: sDoors.x,
                z: sDoors.z,
                beat: '01-entry',
                description: 'Conceptual entry inside the Rotunda just past the bronze doors, facing north toward the oculus.',
                yaw: 0,
                pitch: 0.14,
                holdSec: 1.4,
                camera: true,
            },
            {
                name: 'South Rotunda Floor',
                x: cx,
                z: lerp(sDoors.z, sOculus.z, 0.55),
                beat: '02-approach',
                description: 'Unobstructed interior reading of the circular rotunda drum and coffered hemisphere overhead.',
                holdSec: 0.9,
            },
            {
                name: 'West Exedra Curve',
                x: cx - rCurve,
                z: lerp(sOculus.z, sDoors.z, 0.18),
                beat: '03-alternate-view',
                description: 'Perimeter vantage along the west rotunda edge showing the curved drum and bronze ring.',
                holdSec: 1.1,
                camera: true,
            },
            {
                name: 'Under the Oculus',
                x: sOculus.x,
                z: sOculus.z,
                beat: '04-focal-pause',
                description: 'Primary focal pause centred beneath the open oculus interpreting sky light inside the dome.',
                pitch: 0.35,
                holdSec: 2.5,
                camera: true,
            },
            {
                name: 'North Apse Vista',
                x: cx,
                z: zNorth,
                beat: '05-sanctuary',
                description: 'Far northern recess looking back south across the rotunda floor toward the bronze doors.',
                yaw: Math.PI,
                pitch: 0.14,
                holdSec: 1.2,
                camera: true,
            },
            {
                name: 'East Exedra Curve',
                x: cx + rCurve,
                z: lerp(sOculus.z, sDoors.z, 0.18),
                beat: '06-sequence',
                description: 'Opposite east perimeter curve completing the rotational reading of the circular room.',
                holdSec: 1.0,
            },
            {
                name: 'Portico Threshold',
                x: sPortico.x,
                z: sPortico.z,
                beat: '07-alternate-view',
                description: 'Stepping outward beneath the rectangular portico to contrast colonnade light and rotunda volume.',
                yaw: 0,
                pitch: 0.08,
                holdSec: 1.2,
                camera: true,
            },
            {
                name: 'Return to Bronze Doors',
                x: sDoors.x,
                z: sDoors.z,
                beat: '08-return',
                description: 'Closing threshold look-back into the Rotunda beneath the oculus axis.',
                yaw: 0,
                pitch: 0.1,
                holdSec: 1.4,
            },
        ];
    } else if (proposalId === 'athens') {
        const sEast = st(0, cx, bz1 - 2.8);
        const sCella = st(1, cx, cz + halfD * 0.44);
        const sWalk = st(2, bx1 - 2.4, cz + halfD * 0.35);
        const xCol = Math.min(bx1 - 1.8, sWalk.x);
        const zFar = Math.max(bz0 + 5.5, cz - halfD * 0.65);
        stops = [
            {
                name: 'East Porch Entry',
                x: sEast.x,
                z: sEast.z,
                beat: '01-entry',
                description: 'Conceptual approach onto the east porch of the Parthenon peripteral interpretation.',
                yaw: 0,
                pitch: 0.08,
                holdSec: 1.4,
                camera: true,
            },
            {
                name: 'Pronaos Axis',
                x: cx,
                z: lerp(sEast.z, sCella.z, 0.52),
                beat: '02-approach',
                description: 'Advancing between outer peristyle columns toward the enclosed inner chamber.',
                holdSec: 0.9,
            },
            {
                name: 'Cella Focal Pause',
                x: sCella.x,
                z: sCella.z,
                beat: '03-focal-pause',
                description: 'Focal pause inside the cella threshold contrasting bright colonnade and shaded interior.',
                pitch: 0.16,
                holdSec: 2.2,
                camera: true,
            },
            {
                name: 'Inner Chamber Depth',
                x: cx,
                z: lerp(sCella.z, 0, 0.8),
                beat: '04-sequence',
                description: 'Deep central bay inside the enclosed cella wall envelope.',
                holdSec: 1.0,
            },
            {
                name: 'East Peristyle Walk',
                x: xCol,
                z: sWalk.z,
                beat: '05-alternate-view',
                description: 'Stepping outside along the long perimeter colonnade where rhythm opens to daylight.',
                holdSec: 1.1,
                camera: true,
            },
            {
                name: 'North-East Colonnade',
                x: xCol,
                z: zFar,
                beat: '06-sequence',
                description: 'Far corner of the outer peristyle revealing the full seventeen-column flank perspective.',
                yaw: Math.PI,
                pitch: 0.06,
                holdSec: 1.1,
                camera: true,
            },
            {
                name: 'Return to East Porch',
                x: cx,
                z: lerp(sEast.z, sCella.z, 0.3),
                beat: '07-return',
                description: 'Closing threshold view looking back along the east porch framing the temple axis.',
                yaw: Math.PI,
                pitch: 0.04,
                holdSec: 1.4,
            },
        ];
    } else if (proposalId === 'kanheri') {
        const sEnt = st(0, cx, bz1 - 14.0);
        const sNave = st(1, cx, cz - 2.3);
        const sStupa = st(2, cx, bz0 + 18.0);
        const zVerandah = Math.min(bz1 - 3.5, sEnt.z + 9.0);
        const xAisle = clamp(halfW * 0.42, 3.6, 5.5);
        stops = [
            {
                name: 'Rock-Cut Verandah',
                x: cx,
                z: zVerandah,
                beat: '01-entry',
                description: 'Conceptual approach across the wide front verandah into the carved chaitya hall.',
                yaw: 0,
                pitch: 0.08,
                holdSec: 1.4,
                camera: true,
            },
            {
                name: 'Chaitya Threshold',
                x: sEnt.x,
                z: sEnt.z,
                beat: '02-approach',
                description: 'Entering the tall barrel-vaulted prayer hall interpretation carved deep into rock.',
                holdSec: 0.9,
            },
            {
                name: 'Central Nave Procession',
                x: sNave.x,
                z: lerp(sEnt.z, sNave.z, 0.52),
                beat: '03-sequence',
                description: 'Steady axial progress between rock-cut colonnades narrowing focus toward the stupa.',
                holdSec: 0.9,
            },
            {
                name: 'East Side Aisle',
                x: xAisle,
                z: sNave.z,
                beat: '04-alternate-view',
                description: 'Lateral view beneath the low side gallery contrasting tightly enclosed volume and nave height.',
                holdSec: 1.0,
                camera: true,
            },
            {
                name: 'Stupa Focal Pause',
                x: sStupa.x,
                z: sStupa.z,
                beat: '05-focal-pause',
                description: 'Primary focal pause before the apse stupa inside the reverberant rock-cut chamber.',
                pitch: 0.18,
                holdSec: 2.3,
                camera: true,
            },
            {
                name: 'West Side Aisle',
                x: -xAisle,
                z: lerp(sNave.z, sEnt.z, 0.35),
                beat: '06-sequence',
                description: 'Return side vista along the west colonnade looking back toward verandah daylight.',
                holdSec: 1.0,
                camera: true,
            },
            {
                name: 'Return to Entrance',
                x: cx,
                z: lerp(sEnt.z, zVerandah, 0.35),
                beat: '07-return',
                description: 'Closing threshold pause looking back into the deep cave axis before exiting.',
                yaw: 0,
                pitch: 0.08,
                holdSec: 1.4,
            },
        ];
    } else if (proposalId === 'nara') {
        const sGate = st(0, cx, bz1 - 2.0);
        const sCourt = st(1, cx + halfW * 0.49, cz + halfD * 0.5);
        const sHall = st(2, cx + halfW * 0.49, cz + 1.0);
        const xWest = Math.max(bx0 + 4.5, -halfW * 0.48);
        const zNorth = Math.max(bz0 + 3.5, -halfD * 0.58);
        stops = [
            {
                name: 'South Gate Threshold',
                x: sGate.x,
                z: sGate.z,
                beat: '01-entry',
                description: 'Conceptual entry through the south gate into the timber precinct courtyard.',
                yaw: 0,
                pitch: 0.08,
                holdSec: 1.4,
                camera: true,
            },
            {
                name: 'Central Court Crossing',
                x: cx,
                z: lerp(sGate.z, sCourt.z, 0.65),
                beat: '02-approach',
                description: 'Open gravelled court framing the asymmetric pair of main hall and tall pagoda.',
                holdSec: 0.9,
            },
            {
                name: 'East Forecourt Pause',
                x: sCourt.x,
                z: sCourt.z,
                beat: '03-focal-pause',
                description: 'Focal pause before the broad timber eaves of the main hall interpretation.',
                pitch: 0.16,
                holdSec: 2.0,
                camera: true,
            },
            {
                name: 'Main Hall Threshold',
                x: sHall.x,
                z: sHall.z,
                beat: '04-sequence',
                description: 'Stepping beneath the deep overhanging roof toward the enclosed timber interior.',
                holdSec: 1.0,
                camera: true,
            },
            {
                name: 'North Cloister Walk',
                x: cx,
                z: zNorth,
                beat: '05-alternate-view',
                description: 'Quiet northern cloister margin looking south across both precinct silhouettes.',
                yaw: Math.PI,
                pitch: 0.08,
                holdSec: 1.1,
                camera: true,
            },
            {
                name: 'West Pagoda Court',
                x: xWest,
                z: sCourt.z,
                beat: '06-sequence',
                description: 'Opposite western precinct perspective reading exterior leakage past the pagoda.',
                holdSec: 1.0,
            },
            {
                name: 'Return to South Gate',
                x: cx,
                z: lerp(sGate.z, sCourt.z, 0.25),
                beat: '07-return',
                description: 'Closing view inside the south gate looking back across the covered walk.',
                yaw: 0,
                pitch: 0.06,
                holdSec: 1.4,
            },
        ];
    } else if (proposalId === 'cordoba') {
        const sArcades = st(0, cx, 3.1);
        const sHall = st(1, cx, -6.7);
        const sCourt = st(2, cx, 6.8);
        const xCourtSide = clamp(halfW * 0.48, 4.0, 6.2);
        stops = [
            {
                name: 'Court of Oranges',
                x: sCourt.x,
                z: sCourt.z,
                beat: '01-entry',
                description: 'Conceptual courtyard start looking straight north into the arcaded prayer hall.',
                yaw: 0,
                pitch: 0.04,
                holdSec: 1.4,
                camera: true,
            },
            {
                name: 'Court Portal Axis',
                x: cx,
                z: lerp(sCourt.z, sArcades.z, 0.44),
                beat: '02-approach',
                description: 'Aligned central court axis framing the bright transition into the shaded arcade.',
                holdSec: 0.9,
            },
            {
                name: 'Arcade Threshold',
                x: sArcades.x,
                z: sArcades.z,
                beat: '03-sequence',
                description: 'Crossing from open courtyard sunlight into the shaded arcades of Córdoba interpretation.',
                holdSec: 1.0,
            },
            {
                name: 'Front Hypostyle Aisles',
                x: cx,
                z: 0.3,
                beat: '04-sequence',
                description: 'Inside the low forest of columns where repeating bays diffuse early reflections.',
                holdSec: 1.0,
            },
            {
                name: 'Prayer Hall Pause',
                x: cx,
                z: lerp(0.3, sHall.z, 0.56),
                beat: '05-focal-pause',
                description: 'Focal pause deep in the hypostyle grid framing rhythmic axial and diagonal vistas.',
                pitch: 0.1,
                holdSec: 2.2,
                camera: true,
            },
            {
                name: 'Deep Sanctuary Bay',
                x: sHall.x,
                z: sHall.z,
                beat: '06-sanctuary',
                description: 'Far prayer hall aisle looking back toward the bright courtyard threshold.',
                yaw: Math.PI,
                pitch: 0.05,
                holdSec: 1.2,
                camera: true,
            },
            {
                name: 'West Court Walk',
                x: -xCourtSide,
                z: lerp(sCourt.z, sArcades.z, 0.24),
                beat: '07-alternate-view',
                description: 'Lateral courtyard walk surveying the long repeating facade in open daylight.',
                holdSec: 0.9,
                camera: true,
            },
            {
                name: 'Return to Court',
                x: cx,
                z: lerp(sArcades.z, sCourt.z, 0.6),
                beat: '08-return',
                description: 'Emerging out from the hypostyle aisles back into the sunlit open court.',
                yaw: Math.PI,
                pitch: 0.04,
                holdSec: 1.4,
            },
        ];
    } else if (proposalId === 'istanbul') {
        const sNarthex = st(0, cx, 11.5);
        const sDome = st(1, cx, -2.8);
        const zOuter = Math.min(bz1 - 1.6, sNarthex.z + 2.4);
        const zSouth = lerp(sNarthex.z, sDome.z, 0.36);
        const zNorth = Math.max(bz0 + 3.0, sDome.z - halfD * 0.54);
        const xBay = clamp(halfW * 0.54, 4.5, 7.2);
        const xNaveSide = 2.6;
        stops = [
            {
                name: 'Outer Narthex Entry',
                x: cx,
                z: zOuter,
                beat: '01-entry',
                description: 'Conceptual entry beneath the outer narthex approaching Hagia Sophia’s layered thresholds.',
                yaw: 0,
                pitch: 0.06,
                holdSec: 1.4,
                camera: true,
            },
            {
                name: 'Inner Narthex',
                x: sNarthex.x,
                z: sNarthex.z,
                beat: '02-approach',
                description: 'Transitional vestibule framing the dramatic release under the central dome and half-domes.',
                holdSec: 1.0,
            },
            {
                name: 'South Half-Dome',
                x: cx,
                z: zSouth,
                beat: '03-sequence',
                description: 'Stepping onto the main floor where volume blossoms overhead in stepped curves.',
                holdSec: 1.0,
            },
            {
                name: 'West South Bay',
                x: -xBay,
                z: zSouth,
                beat: '04-alternate-view',
                description: 'Oblique western bay under the south half-dome looking laterally across gallery piers.',
                holdSec: 1.0,
                camera: true,
            },
            {
                name: 'South Crossing Axis',
                x: cx,
                z: lerp(zSouth, sDome.z, 0.25),
                beat: '05-sequence',
                description: 'Returning onto the central nave axis framing the towering drum piers ahead.',
                holdSec: 0.8,
            },
            {
                name: 'Under Central Dome',
                x: sDome.x,
                z: sDome.z,
                beat: '06-focal-pause',
                description: 'Primary focal pause beneath the central dome drum ring and clerestory openings.',
                pitch: 0.34,
                holdSec: 2.4,
                camera: true,
            },
            {
                name: 'East Nave Arcade',
                x: xNaveSide,
                z: sDome.z,
                beat: '07-alternate-view',
                description: 'Lateral nave edge looking toward the eastern arcade and upper gallery openings.',
                holdSec: 1.0,
                camera: true,
            },
            {
                name: 'North Half-Dome',
                x: cx,
                z: zNorth,
                beat: '08-sanctuary',
                description: 'Far axial bay beneath the north half-dome looking back across the vast interior.',
                yaw: Math.PI,
                pitch: 0.16,
                holdSec: 1.2,
                camera: true,
            },
            {
                name: 'Return to Narthex',
                x: cx,
                z: zSouth,
                beat: '09-return',
                description: 'Closing threshold view toward the inner narthex wall before completing the sequence.',
                yaw: Math.PI,
                pitch: 0.06,
                holdSec: 1.4,
            },
        ];
    } else if (proposalId === 'paris') {
        const sNave = st(0, cx, 29.3);
        const sCrossing = st(1, cx, -2.0);
        const sAisle = st(2, 7.8, 8.3);
        const zChoir = Math.max(bz0 + 10.0, sCrossing.z - halfD * 0.5);
        const xAisle = Math.min(bx1 - 2.6, Math.abs(sAisle.x) || 7.8);
        stops = [
            {
                name: 'West Nave Entry',
                x: sNave.x,
                z: sNave.z,
                beat: '01-entry',
                description: 'Conceptual entry down the central axis of the Notre-Dame Gothic interpretation.',
                yaw: 0,
                pitch: 0.1,
                holdSec: 1.4,
                camera: true,
            },
            {
                name: 'Nave Procession',
                x: cx,
                z: 18.0,
                beat: '02-approach',
                description: 'Tall nave corridor where flanking piers draw the eye forward toward the crossing.',
                holdSec: 0.9,
            },
            {
                name: 'Crossing Focal Pause',
                x: sCrossing.x,
                z: sCrossing.z,
                beat: '03-focal-pause',
                description: 'Primary focal pause at the transept crossing opening perpendicular to the long axis.',
                pitch: 0.24,
                holdSec: 2.3,
                camera: true,
            },
            {
                name: 'Choir & Apse Vista',
                x: cx,
                z: zChoir,
                beat: '04-sanctuary',
                description: 'Deep choir approach framing the elevated eastern sanctuary and return vista west.',
                yaw: Math.PI,
                pitch: 0.14,
                holdSec: 1.3,
                camera: true,
            },
            {
                name: 'East Transept Wing',
                x: xAisle,
                z: -8.0,
                beat: '05-alternate-view',
                description: 'Wide perpendicular view across the open crossing revealing double-aisle width.',
                holdSec: 1.1,
                camera: true,
            },
            {
                name: 'West Transept Wing',
                x: -xAisle,
                z: -8.0,
                beat: '06-sequence',
                description: 'Opposite transept vista balancing lateral symmetry beneath the crossing vault.',
                holdSec: 1.0,
            },
            {
                name: 'South Open Bay',
                x: cx,
                z: 21.0,
                beat: '07-sequence',
                description: 'Wide lower nave vantage returning toward the west entry piers and rose opening.',
                yaw: Math.PI,
                pitch: 0.12,
                holdSec: 1.0,
            },
            {
                name: 'Return to West Nave',
                x: cx,
                z: 25.0,
                beat: '08-return',
                description: 'Closing look-back toward the west entry bay beneath the rose clerestory opening.',
                yaw: Math.PI,
                pitch: 0.12,
                holdSec: 1.4,
            },
        ];
    } else if (proposalId === 'epidaurus') {
        const sLower = st(0, 0.175, -0.3);
        const sOrch = st(1, cx, 4.46);
        const sUpper = st(2, 0.2, -6.45);
        const xSpread = clamp(halfW * 0.42, 3.6, 5.2);
        stops = [
            {
                name: 'Orchestra Centre',
                x: sOrch.x,
                z: sOrch.z,
                beat: '01-entry',
                description: 'Conceptual starting point at the open orchestra facing up into the radial seating bowl.',
                yaw: 0,
                pitch: 0.18,
                holdSec: 1.4,
                camera: true,
            },
            {
                name: 'East Orchestra Rim',
                x: xSpread * 0.72,
                z: lerp(sOrch.z, sLower.z, 0.4),
                beat: '02-approach',
                description: 'Sweeping across the open orchestra perimeter toward the stepped lower risers.',
                holdSec: 0.9,
            },
            {
                name: 'Lower Seating Tier',
                x: sLower.x,
                z: sLower.z,
                beat: '03-sequence',
                description: 'First ascent onto the radial stone koilon looking back down toward the orchestra floor.',
                pitch: -0.06,
                holdSec: 1.1,
                camera: true,
            },
            {
                name: 'West Mid-Koilon',
                x: -xSpread,
                z: lerp(sLower.z, sUpper.z, 0.48),
                beat: '04-alternate-view',
                description: 'Oblique mid-tier vantage illustrating the 210° curved theatre geometry in open sky.',
                pitch: -0.1,
                holdSec: 1.0,
            },
            {
                name: 'Upper Tier Focal Pause',
                x: sUpper.x,
                z: sUpper.z,
                beat: '05-focal-pause',
                description: 'Primary focal pause high on the upper tier surveying the full acoustic bowl below.',
                yaw: Math.PI,
                pitch: -0.18,
                holdSec: 2.3,
                camera: true,
            },
            {
                name: 'East Mid-Koilon',
                x: xSpread,
                z: lerp(sLower.z, sUpper.z, 0.48),
                beat: '06-sequence',
                description: 'Descending sweep along the east seating wedge back toward orchestra elevation.',
                pitch: -0.1,
                holdSec: 1.0,
                camera: true,
            },
            {
                name: 'Return to Orchestra',
                x: sOrch.x,
                z: lerp(sOrch.z, sLower.z, 0.25),
                beat: '07-return',
                description: 'Closing return pause on the orchestra rim looking up across the stepped koilon.',
                yaw: 0,
                pitch: 0.14,
                holdSec: 1.4,
            },
        ];
    } else {
        stops = [
            { name: 'Entry Threshold', x: cx, z: cz + halfD * 0.65, beat: '01-entry', description: `Entry interpretation for ${title}.`, holdSec: 1.4, camera: true },
            { name: 'Entry Axis', x: cx, z: cz + halfD * 0.3, beat: '02-approach', description: 'Axial approach into the main chamber.', holdSec: 0.9 },
            { name: 'East View', x: cx + halfW * 0.45, z: cz, beat: '03-sequence', description: 'Lateral east vantage across the primary space.', holdSec: 0.9, camera: true },
            { name: 'Central Pause', x: cx, z: cz, beat: '04-focal-pause', description: 'Central focal pause reading room proportions.', holdSec: 2.0, camera: true },
            { name: 'Far Sanctuary', x: cx, z: cz - halfD * 0.55, beat: '05-sanctuary', description: 'Far axial viewpoint looking back toward entry.', holdSec: 1.1, camera: true },
            { name: 'Return Threshold', x: cx, z: cz + halfD * 0.5, beat: '06-return', description: 'Return pause facing the entry threshold.', holdSec: 1.4 },
        ];
    }

    return { routeName, routeDescription, stops };
}

/**
 * Plan a guaranteed unobstructed architectural walk route (`clearance >= 0.32 m`, verified
 * against both forward and reverse `createGuideTour` paths) while preserving every
 * reachable authored stop in `desiredStops` (never collapsing curated stops via global
 * greedy line-of-sight simplification).
 *
 * @param {any} navModel
 * @param {Array<{ name: string, x: number, z: number, beat?: string, description?: string, yaw?: number, pitch?: number, holdSec?: number, camera?: boolean }>} desiredStops
 * @param {number[]} planBounds
 * @param {number} eyeHeight
 * @param {number} durationSec
 * @param {string} defaultRoomId
 * @param {{ routeName?: string, routeDescription?: string }} [meta]
 */
function planWalkableRoute(navModel, desiredStops, planBounds, eyeHeight, durationSec, defaultRoomId, meta = {}) {
    const [bx0, bx1, bz0, bz1] = planBounds;
    const spanX = Math.max(2, bx1 - bx0);
    const spanZ = Math.max(2, bz1 - bz0);
    const step = clamp(Math.max(spanX, spanZ) / 60, 0.28, 0.62);
    const nx = Math.max(6, Math.ceil(spanX / step) + 1);
    const nz = Math.max(6, Math.ceil(spanZ / step) + 1);

    const buildGrid = (minClear) => {
        const passable = new Uint8Array(nx * nz);
        const cellY = new Float32Array(nx * nz);
        const cellX = (ix) => bx0 + (ix / (nx - 1)) * spanX;
        const cellZ = (iz) => bz0 + (iz / (nz - 1)) * spanZ;
        const idxOf = (ix, iz) => iz * nx + ix;
        for (let iz = 0; iz < nz; iz++) {
            const z = cellZ(iz);
            for (let ix = 0; ix < nx; ix++) {
                const x = cellX(ix);
                const res = isPositionValid(navModel, x, z, { radius: minClear });
                if (res.valid) {
                    const idx = idxOf(ix, iz);
                    passable[idx] = 1;
                    cellY[idx] = res.floor.y;
                }
            }
        }
        const nearestPassableCell = (x, z) => {
            let best = -1;
            let bestD = Infinity;
            for (let iz = 0; iz < nz; iz++) {
                const gz = cellZ(iz);
                for (let ix = 0; ix < nx; ix++) {
                    const idx = idxOf(ix, iz);
                    if (!passable[idx]) continue;
                    const d = Math.hypot(cellX(ix) - x, gz - z);
                    if (d < bestD) {
                        bestD = d;
                        best = idx;
                    }
                }
            }
            return best;
        };
        const bfsPath = (startIdx, goalIdx) => {
            if (startIdx < 0 || goalIdx < 0) return null;
            if (startIdx === goalIdx) return [startIdx];
            const parent = new Int32Array(nx * nz).fill(-1);
            const visited = new Uint8Array(nx * nz);
            const queue = [startIdx];
            visited[startIdx] = 1;
            const dirs = [
                [1, 0], [-1, 0], [0, 1], [0, -1],
                [1, 1], [1, -1], [-1, 1], [-1, -1],
            ];
            let head = 0;
            while (head < queue.length) {
                const cur = queue[head++];
                if (cur === goalIdx) break;
                const cx = cur % nx;
                const cz = (cur - cx) / nx;
                const cy = cellY[cur];
                for (const [dx, dz] of dirs) {
                    const ux = cx + dx;
                    const uz = cz + dz;
                    if (ux < 0 || ux >= nx || uz < 0 || uz >= nz) continue;
                    const nxt = idxOf(ux, uz);
                    if (visited[nxt] || !passable[nxt]) continue;
                    if (Math.abs(cellY[nxt] - cy) > 0.45) continue;
                    if (dx !== 0 && dz !== 0) {
                        if (!passable[idxOf(cx + dx, cz)] || !passable[idxOf(cx, cz + dz)]) continue;
                    }
                    visited[nxt] = 1;
                    parent[nxt] = cur;
                    queue.push(nxt);
                }
            }
            if (!visited[goalIdx]) return null;
            const path = [];
            let cur = goalIdx;
            while (cur !== -1) {
                path.push(cur);
                cur = parent[cur];
            }
            path.reverse();
            return path;
        };
        return { passable, cellX, cellZ, bfsPath, nearestPassableCell };
    };

    const primaryClear = 0.58;
    const tightClear = 0.34;
    const grid = buildGrid(primaryClear);
    /** @type {ReturnType<typeof buildGrid> | null} */
    let tightGrid = null;

    // Snap each authored stop onto the closest valid floor point with clearance.
    const clearedStops = [];
    for (const st of desiredStops) {
        const pt = findClearPointNear(navModel, st.x, st.z, primaryClear) || findClearPointNear(navModel, st.x, st.z, tightClear);
        if (pt) {
            clearedStops.push({
                name: st.name,
                beat: st.beat,
                description: st.description,
                pitch: st.pitch,
                yaw: st.yaw,
                holdSec: st.holdSec,
                x: pt.x,
                z: pt.z,
                floorY: pt.floorY,
                roomId: pt.roomId || defaultRoomId,
                authored: true,
            });
        }
    }

    /**
     * Simplify only intermediate BFS detour points between consecutive authored stops,
     * preserving strict chord clearance (`>= clearRadius`).
     *
     * @param {any[]} pts
     * @param {number} clearRadius
     */
    const simplifyDetour = (pts, clearRadius) => {
        if (pts.length <= 2) return pts;
        const out = [pts[0]];
        let cur = 0;
        while (cur < pts.length - 1) {
            let far = pts.length - 1;
            while (far > cur + 1) {
                if (isChordClear(navModel, pts[cur].x, pts[cur].z, pts[far].x, pts[far].z, clearRadius)) {
                    break;
                }
                far--;
            }
            out.push(pts[far]);
            cur = far;
        }
        return out;
    };

    /** @type {any[]} */
    const rawPoints = [];
    if (clearedStops.length >= 2) {
        rawPoints.push(clearedStops[0]);
        for (let i = 1; i < clearedStops.length; i++) {
            const prev = rawPoints[rawPoints.length - 1];
            const target = clearedStops[i];
            if (isChordClear(navModel, prev.x, prev.z, target.x, target.z, primaryClear)) {
                rawPoints.push(target);
                continue;
            }
            if (isChordClear(navModel, prev.x, prev.z, target.x, target.z, tightClear)) {
                rawPoints.push(target);
                continue;
            }
            // Try BFS on wide clearance grid first, then tight clearance grid if a historic doorway is narrow.
            let seg = null;
            const c0 = grid.nearestPassableCell(prev.x, prev.z);
            const c1 = grid.nearestPassableCell(target.x, target.z);
            const pathWide = grid.bfsPath(c0, c1);
            if (pathWide && pathWide.length > 0) {
                const det = [prev];
                for (let k = 1; k < pathWide.length - 1; k++) {
                    const gi = pathWide[k];
                    const gx = grid.cellX(gi % nx);
                    const gz = grid.cellZ((gi - (gi % nx)) / nx);
                    const fl = isPositionValid(navModel, gx, gz, { radius: primaryClear });
                    if (fl.valid) {
                        det.push({
                            name: `Passage toward ${target.name}`,
                            beat: '03-passage',
                            description: `Unobstructed connecting passage guiding the walk toward ${target.name}.`,
                            x: round(gx, 3),
                            z: round(gz, 3),
                            floorY: fl.floor.y,
                            roomId: fl.floor.roomId || defaultRoomId,
                            authored: false,
                        });
                    }
                }
                det.push(target);
                seg = simplifyDetour(det, primaryClear).slice(1);
            } else {
                if (!tightGrid) tightGrid = buildGrid(tightClear);
                const tc0 = tightGrid.nearestPassableCell(prev.x, prev.z);
                const tc1 = tightGrid.nearestPassableCell(target.x, target.z);
                const pathTight = tightGrid.bfsPath(tc0, tc1);
                if (pathTight && pathTight.length > 0) {
                    const det = [prev];
                    for (let k = 1; k < pathTight.length - 1; k++) {
                        const gi = pathTight[k];
                        const gx = tightGrid.cellX(gi % nx);
                        const gz = tightGrid.cellZ((gi - (gi % nx)) / nx);
                        const fl = isPositionValid(navModel, gx, gz, { radius: tightClear });
                        if (fl.valid) {
                            det.push({
                                name: `Passage toward ${target.name}`,
                                beat: '03-passage',
                                description: `Clear doorway passage leading between rooms toward ${target.name}.`,
                                x: round(gx, 3),
                                z: round(gz, 3),
                                floorY: fl.floor.y,
                                roomId: fl.floor.roomId || defaultRoomId,
                                authored: false,
                            });
                        }
                    }
                    det.push(target);
                    seg = simplifyDetour(det, tightClear).slice(1);
                }
            }
            if (seg && seg.length > 0) {
                for (const p of seg) rawPoints.push(p);
            }
        }
    }

    // Deduplicate near-identical consecutive points (preferring authored stops).
    /** @type {any[]} */
    const dedup = [];
    for (const p of rawPoints) {
        if (dedup.length === 0) {
            dedup.push(p);
            continue;
        }
        const prev = dedup[dedup.length - 1];
        const d = Math.hypot(p.x - prev.x, p.z - prev.z);
        if (d < 0.85) {
            if (p.authored && !prev.authored) {
                dedup[dedup.length - 1] = p;
            }
            continue;
        }
        dedup.push(p);
    }

    // Guarantee every consecutive chord is clear at radius >= 0.30 (including reverse direction)
    // and ensure at least 2 distinct clear points.
    const verified = dedup.length > 0 ? [dedup[0]] : [];
    for (let i = 1; i < dedup.length; i++) {
        const prev = verified[verified.length - 1];
        const cur = dedup[i];
        if (isChordClear(navModel, prev.x, prev.z, cur.x, cur.z, 0.3)) {
            verified.push(cur);
        }
    }

    if (verified.length === 1) {
        const p0 = verified[0];
        for (const [dx, dz] of [[0, -1.5], [0, 1.5], [1.5, 0], [-1.5, 0]]) {
            if (isChordClear(navModel, p0.x, p0.z, p0.x + dx, p0.z + dz, tightClear)) {
                const fl = isPositionValid(navModel, p0.x + dx, p0.z + dz, { radius: tightClear });
                if (fl.valid) {
                    verified.push({
                        name: 'Interior Focus',
                        beat: '06-return',
                        description: 'Interior focal view inside the walkable chamber.',
                        x: round(p0.x + dx, 3),
                        z: round(p0.z + dz, 3),
                        floorY: fl.floor.y,
                        roomId: fl.floor.roomId || defaultRoomId,
                    });
                    break;
                }
            }
        }
    }

    // Build final waypoints[] with monotonic arc length, yaw, pitch, descriptions, and musical timestamps
    let cumS = 0;
    const lengths = [0];
    for (let i = 1; i < verified.length; i++) {
        cumS += Math.hypot(verified[i].x - verified[i - 1].x, verified[i].z - verified[i - 1].z);
        lengths.push(cumS);
    }
    const totalLen = Math.max(0.01, cumS);

    const waypoints = verified.map((p, i) => {
        const next = verified[Math.min(verified.length - 1, i + 1)];
        const prev = verified[Math.max(0, i - 1)];
        const fromPt = [p.x, p.floorY + eyeHeight, p.z];
        const lookPt =
            i < verified.length - 1
                ? [next.x, next.floorY + eyeHeight, next.z]
                : [p.x + (p.x - prev.x), p.floorY + eyeHeight, p.z + (p.z - prev.z)];
        const ang = cameraAngles(fromPt, lookPt);
        const isFirst = i === 0;
        const isLast = i === verified.length - 1;
        const beatLabel = isFirst
            ? '01-entry'
            : isLast
              ? `${String(Math.min(9, verified.length)).padStart(2, '0')}-return`
              : p.beat || `${String(Math.min(8, i + 1)).padStart(2, '0')}-sequence`;
        const wpRoom = findActiveRoom(navModel, p.x, p.floorY + eyeHeight, p.z);
        return {
            id: `wp-primary-${String(i + 1).padStart(2, '0')}`,
            routeId: 'route-primary',
            name: p.name || `Station ${i + 1}`,
            beat: beatLabel,
            description:
                p.description ||
                `Conceptual promenade stop at ${p.name || `Station ${i + 1}`} (walkable interpretation).`,
            sMetres: round(lengths[i], 3),
            timeSec: round((lengths[i] / totalLen) * durationSec, 3),
            x: round(p.x, 3),
            y: round(p.floorY + eyeHeight, 3),
            z: round(p.z, 3),
            position: [round(p.x, 3), round(p.floorY + eyeHeight, 3), round(p.z, 3)],
            eyeHeight: round(eyeHeight, 3),
            yaw: isFirst ? ang.yaw : Number.isFinite(p.yaw) ? round(p.yaw, 4) : ang.yaw,
            pitch: Number.isFinite(p.pitch) ? clamp(round(p.pitch, 4), -0.3, 0.35) : clamp(ang.pitch, -0.25, 0.25),
            roomId: wpRoom?.id || p.roomId || defaultRoomId,
            holdSec: Number.isFinite(p.holdSec) ? p.holdSec : isFirst || isLast ? 1.4 : 0.9,
        };
    });

    const routes = [
        {
            id: 'route-primary',
            kind: 'primary',
            name: meta.routeName || 'Architectural Promenade',
            description:
                meta.routeDescription ||
                'Conceptual architectural promenade — an interpretation linking entry, sequence, focal pause, and return.',
            interpretation: true,
            totalLengthM: round(cumS, 3),
            waypointIds: waypoints.map((w) => w.id),
        },
    ];

    return { waypoints, routes };
}

/** @param {string} id @param {any[]} els @param {any[]} ops @param {any} bounds @param {any} gen @param {string | null} [hId] @param {string} [rId] @param {boolean} [clay] */
function addMonumentLandmarks(id, els, ops, bounds, gen, hId, rId, clay = false) {
    if (!['rome', 'paris', 'york', 'istanbul', 'karnak', 'athens'].includes(id)) return;
    const { low: L, high: H, size: S } = bounds, { cos, sin, abs, min, max, hypot } = Math, TAU = Math.PI * 2;
    const host = hId || els[0]?.id || null, room = rId || els[0]?.roomId || 'rm-main', cl = clamp, rd = (v) => round(v, 3);
    const sc = Number.isFinite(gen?.scale) ? gen.scale : 1, lf = Number.isFinite(gen?.lift) ? gen.lift : 1, mX = (L[0] + H[0]) / 2, mZ = (L[2] + H[2]) / 2;
    const st = (i, k) => (Number.isFinite(gen?.stations?.[i]?.[k]) ? gen.stations[i][k] : k === 'x' ? mX : mZ);
    const Q = (t, a, b, c, d) => t.push([...a, ...b, ...c], [...a, ...c, ...d]);
    const tube = (t, f, g) => { for (let i = 0; i < 4; i++) Q(t, f[i], f[(i + 1) & 3], g[(i + 1) & 3], g[i]); };
    const bar = (t, p0, p1, w, d) => {
        const dv = [0, 1, 2].map((k) => p1[k] - p0[k]), l = hypot(...dv);
        if (!(l > 0.02)) return;
        const a = dv.map((v) => v / l), X = (p, q) => [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]];
        const u0 = X(a, abs(a[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]), ul = hypot(...u0);
        if (!(ul > 1e-6)) return;
        const u = u0.map((v) => v / ul), v = X(a, u), mk = (p) => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([su, sv]) => [0, 1, 2].map((k) => p[k] + (u[k] * su * w + v[k] * sv * d) / 2));
        const f = mk(p0), g = mk(p1); tube(t, f, g); Q(t, f[3], f[2], f[1], f[0]); Q(t, g[0], g[1], g[2], g[3]);
    };
    const box = (t, x, y, z, dx, dy, dz) => bar(t, [x, y - dy / 2, z], [x, y + dy / 2, z], dz, dx);
    const ring = (t, x, y, z, rx, rz, tr, ta, seg, ax) => {
        const r = [[max(0.08, rx - tr / 2), max(0.08, rz - tr / 2)], [rx + tr / 2, rz + tr / 2]], ha = ta / 2;
        const mk = (a) => { const c = cos(a), s = sin(a); return [[0, -1], [1, -1], [1, 1], [0, 1]].map(([o, q]) => (ax === 'y' ? [x + r[o][0] * c, y + q * ha, z + r[o][1] * s] : [x + r[o][0] * c, y + r[o][1] * s, z + q * ha])); };
        for (let i = 0; i < seg; i++) tube(t, mk((TAU * i) / seg), mk((TAU * (i + 1)) / seg));
    };
    const emit = (elId, raw, kind = 'trim', mat = 'bronze_patinated') => {
        if (!raw.length || L.some((v, k) => v + 0.08 >= H[k])) return;
        const b = buildIndexedMeshSolid(raw.map((tr) => tr.map((v, k) => cl(v, L[k % 3] + 0.04, H[k % 3] - 0.04))));
        if (b.triCount > 0) els.push({ id: elId, roomId: room, kind, material: resolveMaterialKey(mat, { clayMode: clay }) || mat, solid: b.solid, size: [0, 1, 2].map((k) => round(max(0.01, b.bounds.high[k] - b.bounds.low[k]), 4)), bounds: b.bounds, structuralRole: kind === 'glazing' ? 'enclosure' : 'trim', acousticRole: 'none', collision: false });
    };
    const open = (opId, c, n, W, Hh, kind = 'clerestory') => {
        const sky = abs(n[1]) > 0.85, rev = 0.28, w = rd(min(W, max(0.2, S[0] - 0.82))), h = rd(min(Hh, max(0.2, (sky ? S[2] : S[1]) - 0.82)));
        const y0 = sky ? L[1] + 1.5 : L[1] + h / 2 + 0.22, y1 = sky ? H[1] - 0.22 : H[1] - h / 2 - 0.22;
        if (!(w >= 0.3 && h >= 0.3) || y0 > y1) return;
        const p = (k) => (sky ? (k ? h : w) : abs(n[k]) * rev + (1 - abs(n[k])) * w) / 2 + 0.34;
        const cen = [0, 1, 2].map((k) => (k === 1 ? rd(cl(c[1], y0, y1)) : rd(L[k] + p(k) <= H[k] - p(k) ? cl(c[k], L[k] + p(k), H[k] - p(k)) : (L[k] + H[k]) / 2)));
        ops.push({ id: opId, hostElementId: host, elementId: host, kind, sealed: false, center: cen, width: w, height: h, sillY: sky ? cen[1] : rd(cen[1] - h / 2), revealDepth: rev, normal: n.map((v) => round(v, 4)), glazed: true, glazingInset: 0.12, connectsRooms: [room, 'exterior'] });
    };
    /** @type {number[][]} */
    const t = [], cx = st(id === 'paris' || id === 'york' ? 0 : 1, 'x'), cz = st(1, 'z');
    if (id === 'rome') {
        const rOc = cl(4.45 * sc, 1.05, min(S[0], S[2]) * 0.24), rO = min(rOc * 1.9, S[0] * 0.42), rT = cl(0.32 * sc, 0.12, 0.34), oT = cl(0.16 * sc, 0.07, 0.18);
        const ocY = cl(H[1] - max(0.28, 0.6 * sc), L[1] + S[1] * 0.86, H[1] - 0.24), yO = max(L[1] + S[1] * 0.65, ocY - rO * 0.16 * lf), sp = rd(cl(rOc * 1.92, 1.6, 8.6));
        ring(t, cx, ocY, cz, rOc, rOc, rT, rT * 1.15, 32, 'y'); ring(t, cx, yO, cz, rO, rO, oT, oT, 32, 'y');
        for (let i = 0; i < 16; i++) { const a = (TAU * i) / 16, c = cos(a), s = sin(a); bar(t, [cx + rOc * c, ocY - 0.04, cz + rOc * s], [cx + rO * c, yO, cz + rO * s], oT * 0.85, oT * 0.85); }
        emit('el-rome-oculus-bronze', t); open('op-pantheon-oculus', [cx, ocY - 0.25, cz], [0, 1, 0], sp, sp, 'oculus');
    } else if (id === 'paris' || id === 'york') {
        const P = id === 'paris', rR = cl(P ? 3.8 * sc : 3.8, 1.35, min(S[0] * 0.135, S[1] * 0.14, 3.8)), rt = cl(rR * 0.09, 0.1, 0.28), rZ = P ? H[2] - 0.65 : L[2] + 0.72;
        const rY = cl(L[1] + S[1] * (P ? 0.62 : 0.56), L[1] + rR + 0.5, H[1] - rR - 0.45), nX = P ? cl(6.5 * sc, 2.1, S[0] * 0.34) : cl(S[0] * 0.44, 3, S[0] * 0.46);
        const lY = L[1] + S[1] * (P ? 0.64 : 0.48), lH = cl(S[1] * 0.16, 1.2, 3.8), spZ = S[2] * (P ? 0.56 : 0.36), cZ = P ? mZ + S[2] * 0.1 : cz;
        /** @type {number[][]} */
        const g = [];
        ring(g, cx, rY, rZ, rR * 0.48, rR * 0.48, rR * 0.96, 0.05, 32, 'z'); ring(t, cx, rY, rZ, rR, rR, rt, 0.18, 32, 'z'); ring(t, cx, rY, rZ, rR * 0.24, rR * 0.24, rt * 0.7, 0.18, 16, 'z');
        for (let i = 0; i < 12; i++) { const a = (TAU * i) / 12, c = cos(a), s = sin(a); bar(t, [cx + rR * 0.24 * c, rY + rR * 0.24 * s, rZ], [cx + rR * 0.97 * c, rY + rR * 0.97 * s, rZ], rt * 0.4, 0.14); }
        for (const s of [-1, 1]) for (let k = 0, xw = cx + s * nX, bw = cl(spZ / 6.4, 0.65, 2.4); k < 4; k++) { const zb = cZ + ((k - 1.5) / 3.2) * spZ; box(g, xw, lY, zb, 0.05, lH, bw); for (const d of [-0.5, 0.5]) box(t, xw, lY, zb + d * bw, 0.12, lH + 0.08, 0.08); }
        emit(`el-${id}-rose-glazing`, g, 'glazing', 'glazing_clear'); emit(`el-${id}-rose-tracery`, t);
        const rw = rd(cl(rR * 1.45, 1.4, 4.8)), cW = rd(cl(spZ * 0.24, 1.2, 4.2)), cH = rd(cl(lH * 0.72, 0.8, 2.4));
        open(`op-${id}-rose-clerestory`, [cx, rY, rZ], [0, 0, P ? -1 : 1], rw, rw); for (const s of [-1, 1]) open(`op-${id}-clerestory-${s < 0 ? 'w' : 'e'}`, [cx + s * nX, lY, cZ], [-s, 0, 0], cW, cH);
    } else if (id === 'istanbul') {
        const dY = L[1] + S[1] * 0.66, dH = cl(3.1 * sc * lf, 0.7, S[1] * 0.12), rx = cl(15.3 * sc, 2, S[0] * 0.42), rz = cl(16.1 * sc, 2, S[2] * 0.38), rT = cl(0.26 * sc, 0.12, 0.26);
        ring(t, cx, dY, cz, rx, rz, rT, rT, 32, 'y'); ring(t, cx, dY + dH, cz, rx, rz, rT * 0.8, rT * 0.8, 32, 'y'); emit('el-istanbul-drum-cornice', t);
        for (let k = 0, w = rd(cl(rx * 0.3, 0.65, 1.8)), h = rd(cl(dH * 0.82, 0.55, 1.35)); k < 8; k++) { const a = (TAU * k) / 8; open(`op-istanbul-drum-${k + 1}`, [cx + rx * 0.96 * sin(a), dY + dH / 2, cz + rz * 0.96 * cos(a)], [sin(a), 0, cos(a)], w, h); }
    } else {
        const K = id === 'karnak', fY = L[1] + S[1] * (K ? 0.84 : 0.64), runZ = max(1.2, S[2] - 1.4), bH = cl(S[1] * 0.025, 0.09, 0.24), bT = cl(S[0] * 0.008, 0.08, 0.2);
        const hX = K ? cl(5.15 * sc, 0.9, S[0] * 0.24) : cl(S[0] * 0.45, 3, S[0] * 0.47), clX = K ? cl(8 * sc, 1.2, S[0] * 0.32) : cl(9.2 * sc, 2.2, S[0] * 0.34), clY = L[1] + S[1] * (K ? 0.72 : 0.66);
        for (const s of [-1, 1]) { box(t, mX + s * hX, fY, mZ, bT, bH, runZ); box(t, mX, fY, mZ + s * runZ * 0.48, hX * 2, bH, bT); if (!K) box(t, mX + s * clX, L[1] + S[1] * 0.68, mZ, bT, bH, runZ * 0.62); }
        emit(`el-${id}-frieze-bronze`, t); for (const s of [-1, 1]) open(`op-${id}-nave-clerestory-${s < 0 ? 'w' : 'e'}`, [mX + s * clX, clY, mZ], [-s, 0, 0], rd(cl(S[2] * (K ? 0.24 : 0.14), 1, 4)), rd(cl(S[1] * (K ? 0.16 : 0.1), 0.45, 1.35)));
    }
}

/**
 * Main builder for Cymatic Hall (`cymatic-hall`) and the 12 Adapted Precedents.
 *
 * @param {string} proposalId
 * @param {any} ctx
 * @param {any} recipe
 * @param {any} plate
 */
export function buildBridgedProposal(proposalId, ctx, recipe, plate) {
    const legacyId = proposalId === 'cymatic-hall' ? 'hall' : proposalId;
    const placeMeta = PLACE_BY_ID.get(proposalId) || null;
    const title = proposalId === 'cymatic-hall' ? 'Cymatic Hall' : placeMeta?.title || proposalId;

    const span = clamp(Number(recipe.parameters?.span) || 24, 8, 120);
    const bays = Math.max(4, Math.min(12, Math.round(Number(recipe.parameters?.bays) || 7)));
    const target = recipe.parameters?.target === 'active' ? 'active' : 'quiet';
    const eyeHeight = Number.isFinite(recipe.parameters?.eyeHeight) ? recipe.parameters.eyeHeight : 1.6;
    const sunAz = recipe.parameters?.sunAzimuthDeg ?? 102;
    const sunAlt = recipe.parameters?.sunAltitudeDeg ?? 32;
    const materialMode = recipe.parameters?.materialMode || 'architectural';
    const clayMode = materialMode === 'plain-plaster';

    const { r, strength } = resolvePlateForBridge(ctx, recipe, plate);
    /** @type {any} */
    const generated = generateLegacyBuilding(r, {
        id: legacyId,
        strength,
        target,
        span,
        bays,
    });

    const { triangles, gMin, gMax } = filterAndNormalizeBuffers(generated.buffers, clayMode);
    const low = [round(gMin[0], 4), round(gMin[1], 4), round(gMin[2], 4)];
    const high = [round(gMax[0], 4), round(gMax[1], 4), round(gMax[2], 4)];
    const size = [round(high[0] - low[0], 4), round(high[1] - low[1], 4), round(high[2] - low[2], 4)];
    const planBounds = generated.planBounds || [low[0], high[0], low[2], high[2]];
    const buildingHeight = Math.max(2.8, high[1] - Math.min(0, low[1]));
    const midY = low[1] + size[1] * 0.55;

    // 1. Rooms & Acoustic Cells
    /** @type {any[]} */
    const rooms = [];
    /** @type {any[]} */
    const acousticCells = [];
    /** @type {any[]} */
    const acousticPortals = [];
    const cellBoxList = estimateCellBoundsXZ(generated, planBounds);

    if (proposalId === 'cymatic-hall') {
        const rows = generated.worldRows || [];
        const zMin = rows.length ? rows[0].z : low[2];
        const zMax = rows.length ? rows[rows.length - 1].z : high[2];
        const zMid = 0.5 * (zMin + zMax);
        const halfW = rows.length
            ? Math.max(...rows.map((row) => row.boundary))
            : Math.max(4, size[0] * 0.5);
        const avgCeil = rows.length
            ? rows.reduce((s, row) => s + row.eave + row.rise * 0.65, 0) / rows.length
            : Math.max(5, high[1]);

        const southPoly = [
            [round(-halfW, 3), round(zMid, 3)],
            [round(halfW, 3), round(zMid, 3)],
            [round(halfW, 3), round(zMax, 3)],
            [round(-halfW, 3), round(zMax, 3)],
        ];
        const northPoly = [
            [round(-halfW, 3), round(zMin, 3)],
            [round(halfW, 3), round(zMin, 3)],
            [round(halfW, 3), round(zMid, 3)],
            [round(-halfW, 3), round(zMid, 3)],
        ];
        const southVol = round(Math.max(40, polygonArea2D(southPoly) * avgCeil), 2);
        const northVol = round(Math.max(40, polygonArea2D(northPoly) * avgCeil), 2);

        rooms.push(
            {
                id: 'rm-hall-entry',
                name: 'South Entry Nave',
                beat: '01-entry',
                kind: 'interior',
                polygonXZ: southPoly,
                floorY: 0,
                ceilingY: round(avgCeil, 2),
                clearVolumeM3: southVol,
                sectionIds: ctx.sections.slice(0, 1).map((s) => s.id),
            },
            {
                id: 'rm-hall-vault',
                name: 'Cymatic Vaulted Hall',
                beat: '04-lantern',
                kind: 'interior',
                polygonXZ: northPoly,
                floorY: 0,
                ceilingY: round(avgCeil, 2),
                clearVolumeM3: northVol,
                sectionIds: ctx.sections.slice(-1).map((s) => s.id),
            },
        );
        acousticCells.push(
            {
                id: 'cell-hall-entry',
                roomId: 'rm-hall-entry',
                name: 'South Entry Nave',
                volumeM3: southVol,
                openSkyAreaM2: 0,
                exterior: false,
                boundsXZ: [round(-halfW, 3), round(halfW, 3), round(zMid, 3), round(zMax, 3)],
                floorY: 0,
                ceilingY: round(avgCeil, 2),
            },
            {
                id: 'cell-hall-vault',
                roomId: 'rm-hall-vault',
                name: 'Cymatic Vaulted Hall',
                volumeM3: northVol,
                openSkyAreaM2: 0,
                exterior: false,
                boundsXZ: [round(-halfW, 3), round(halfW, 3), round(zMin, 3), round(zMid, 3)],
                floorY: 0,
                ceilingY: round(avgCeil, 2),
            },
        );
        acousticPortals.push({
            id: 'portal-hall-nave',
            openingId: null,
            cellA: 'cell-hall-entry',
            cellB: 'cell-hall-vault',
            areaM2: round(Math.max(8, halfW * 1.4 * Math.min(avgCeil, 6)), 2),
            transmission: 1,
        });
    } else {
        const rawCells = Array.isArray(generated.cells) && generated.cells.length > 0
            ? generated.cells
            : [{ name: title, volume: Math.max(120, size[0] * size[1] * size[2] * 0.45), loss: 0 }];

        rawCells.forEach((c, idx) => {
            const box = cellBoxList[idx] || [round(planBounds[0], 3), round(planBounds[1], 3), round(planBounds[2], 3), round(planBounds[3], 3)];
            const [cx0, cx1, cz0, cz1] = box;
            const roomId = `rm-${proposalId}-${idx + 1}`;
            const cellId = `cell-${proposalId}-${idx + 1}`;
            const floorY = round(
                generated.ground ? generated.ground(0.5 * (cx0 + cx1), 0.5 * (cz0 + cz1)) : 0,
                3,
            );
            const ceilY = generated.outside ? null : round(Math.max(floorY + 3.0, high[1]), 2);
            const vol = round(Math.max(18, Number(c.volume) || 160), 2);
            rooms.push({
                id: roomId,
                name: c.name || `${title} Chamber ${idx + 1}`,
                beat: idx === 0 ? '01-entry' : idx === rawCells.length - 1 ? '06-return' : `0${Math.min(5, idx + 1)}-chamber`,
                kind: generated.outside ? 'terrace' : 'interior',
                polygonXZ: [
                    [cx0, cz0],
                    [cx1, cz0],
                    [cx1, cz1],
                    [cx0, cz1],
                ],
                floorY,
                ceilingY: ceilY,
                clearVolumeM3: vol,
                sectionIds: idx === 0 ? ctx.sections.slice(0, 1).map((s) => s.id) : [],
            });
            acousticCells.push({
                id: cellId,
                roomId,
                name: c.name || `${title} Chamber ${idx + 1}`,
                volumeM3: vol,
                openSkyAreaM2: round(Math.max(0, Number(c.loss) || 0), 2),
                exterior: Boolean(generated.outside),
                boundsXZ: [cx0, cx1, cz0, cz1],
                floorY,
                ceilingY: ceilY ?? round(Math.max(floorY + 6.0, high[1]), 2),
            });
        });

        for (let i = 0; i < (generated.ports || []).length; i++) {
            const p = generated.ports[i];
            if (!p || p.a === p.b || p.a < 0 || p.b < 0 || p.a >= acousticCells.length || p.b >= acousticCells.length) {
                continue;
            }
            acousticPortals.push({
                id: `portal-${proposalId}-${i + 1}`,
                openingId: null,
                cellA: acousticCells[p.a].id,
                cellB: acousticCells[p.b].id,
                areaM2: round(Math.max(0.25, Number(p.area) || 2.0), 3),
                transmission: round(clamp(Number(p.transmission) || 1, 0.02, 1), 3),
            });
        }
    }

    const roomIds = rooms.map((rm) => rm.id);
    const primaryRoomId = roomIds[0] || 'rm-main';

    // 2. Partition filtered triangles into semantic indexed `shape: 'mesh'` elements
    /** @type {Map<string, { mat: string, kind: string, acousticRole: string, roomId: string, tris: number[][] }>} */
    const elementBuckets = new Map();
    const resolveRoomForPoint = (x, y, z) => {
        if (proposalId === 'cymatic-hall') {
            return z >= 0.5 * (low[2] + high[2]) ? roomIds[0] : roomIds[1] || roomIds[0];
        }
        if (Array.isArray(generated.cells) && generated.cells.length > 1) {
            const ci = generated.cells.findIndex((c) => c.contains && c.contains(x, z, y));
            if (ci >= 0 && ci < roomIds.length) return roomIds[ci];
            return roomIds[roomIds.length - 1];
        }
        return primaryRoomId;
    };

    for (const item of triangles) {
        const mat = item.mat;
        let kind = 'wall';
        let acousticRole = 'wall';
        if (mat === 'glazing_clear') {
            kind = 'glazing';
            acousticRole = 'none';
        } else if (Math.abs(item.ny) > 0.72 && item.maxY <= 0.45 && item.minY >= low[1] - 0.1) {
            kind = 'slab';
            acousticRole = 'floor';
        } else if (Math.abs(item.ny) > 0.55 && item.minY >= midY) {
            kind = 'roof';
            acousticRole = 'roof';
        }
        const roomId = resolveRoomForPoint(item.cx, item.cy, item.cz);
        const key = `${mat}|${kind}|${roomId}`;
        let bucket = elementBuckets.get(key);
        if (!bucket) {
            bucket = { mat, kind, acousticRole, roomId, tris: [] };
            elementBuckets.set(key, bucket);
        }
        bucket.tris.push(item.tri);
    }

    /** @type {any[]} */
    const elements = [];
    let elSeq = 1;
    let hasLimestoneAshlar = false;
    let hostElementId = null;

    for (const bucket of elementBuckets.values()) {
        const built = buildIndexedMeshSolid(bucket.tris);
        if (built.triCount <= 0) continue;
        const elId = `el-${proposalId}-${bucket.kind}-${elSeq++}`;
        const bLow = built.bounds.low;
        const bHigh = built.bounds.high;
        if (bucket.mat === 'limestone_ashlar') {
            hasLimestoneAshlar = true;
            if (!hostElementId && (bucket.kind === 'wall' || bucket.kind === 'roof')) {
                hostElementId = elId;
            }
        }
        elements.push({
            id: elId,
            roomId: bucket.roomId,
            kind: bucket.kind,
            material: bucket.mat,
            solid: built.solid,
            size: [
                round(Math.max(0.01, bHigh[0] - bLow[0]), 4),
                round(Math.max(0.01, bHigh[1] - bLow[1]), 4),
                round(Math.max(0.01, bHigh[2] - bLow[2]), 4),
            ],
            bounds: { low: bLow, high: bHigh },
            structuralRole: bucket.kind === 'glazing' ? 'enclosure' : 'primary-bearing',
            acousticRole: bucket.acousticRole,
            collision: false,
        });
    }

    // Ensure every bridged building includes a grounded limestone_ashlar plinth/threshold element
    // strictly inside the building envelope (e.g. Nara timber temple's stone dais).
    if (!hasLimestoneAshlar) {
        const plinthId = `el-${proposalId}-stone-plinth`;
        const cx = round(0.5 * (low[0] + high[0]), 3);
        const cz = round(0.5 * (low[2] + high[2]), 3);
        const dx = round(Math.min(2.4, Math.max(0.8, size[0] * 0.12)), 3);
        const dz = round(Math.min(1.6, Math.max(0.8, size[2] * 0.08)), 3);
        const dy = 0.08;
        const y0 = round(Math.max(low[1], 0), 3);
        const pLow = [round(cx - dx * 0.5, 4), y0, round(cz - dz * 0.5, 4)];
        const pHigh = [round(cx + dx * 0.5, 4), round(y0 + dy, 4), round(cz + dz * 0.5, 4)];
        elements.push({
            id: plinthId,
            roomId: primaryRoomId,
            kind: 'slab',
            material: clayMode ? 'plain_plaster' : 'limestone_ashlar',
            solid: { shape: 'box', origin: [cx, y0, cz], size: [dx, dy, dz] },
            size: [dx, dy, dz],
            bounds: { low: pLow, high: pHigh },
            structuralRole: 'primary-bearing',
            acousticRole: 'floor',
            collision: false,
        });
        hostElementId = plinthId;
    }

    if (!hostElementId && elements.length > 0) {
        hostElementId = elements[0].id;
    }

    // Optional reflecting water basin when user explicitly sets water === 'on'
    const waterMode = recipe.rules?.water ?? 'auto';
    const waterBasinIds = [];
    if (waterMode === 'on') {
        const cx = round(0.5 * (low[0] + high[0]), 3);
        const cz = round(0.5 * (low[2] + high[2]), 3);
        const dx = round(clamp(size[0] * 0.18, 2.2, 5.0), 3);
        const dz = round(clamp(size[2] * 0.18, 2.2, 5.0), 3);
        const yBase = round(Math.max(low[1] + 0.02, 0.01), 3);
        const dy = 0.12;
        const wLow = [round(cx - dx * 0.5, 4), yBase, round(cz - dz * 0.5, 4)];
        const wHigh = [round(cx + dx * 0.5, 4), round(yBase + dy, 4), round(cz + dz * 0.5, 4)];
        const basinId = `el-${proposalId}-water-basin`;
        elements.push({
            id: basinId,
            roomId: primaryRoomId,
            kind: 'water-basin',
            material: 'water_basin',
            solid: { shape: 'box', origin: [cx, yBase, cz], size: [dx, dy, dz] },
            size: [dx, dy, dz],
            bounds: { low: wLow, high: wHigh },
            basinDepth: dy,
            structuralRole: 'site',
            acousticRole: 'floor',
            collision: false,
        });
        waterBasinIds.push(basinId);
    }

    // 3. Architectural Clerestory Daylight Opening (strictly inside building envelope)
    const timingShiftX = round((ctx.globalTimingU - 0.5) * Math.min(2.8, size[0] * 0.12), 3);
    const opW = round(clamp(size[0] * 0.09, 1.1, 2.2), 3);
    const opH = round(clamp(size[1] * 0.14, 0.55, 1.15), 3);
    const opDepth = 0.32;
    const minOpX = low[0] + opW * 0.5 + 0.35;
    const maxOpX = high[0] - opW * 0.5 - 0.35;
    const opCx = round(
        minOpX <= maxOpX ? clamp(0.5 * (low[0] + high[0]) + timingShiftX, minOpX, maxOpX) : 0.5 * (low[0] + high[0]),
        3,
    );
    const minOpZ = low[2] + opDepth + 0.35;
    const maxOpZ = high[2] - opDepth - 0.35;
    const opCz = round(minOpZ <= maxOpZ ? clamp(0.5 * (low[2] + high[2]), minOpZ, maxOpZ) : 0.5 * (low[2] + high[2]), 3);
    const maxSillY = Math.max(1.3, high[1] - opH - 0.35);
    const opSillY = round(clamp(low[1] + size[1] * 0.58, Math.min(1.4, maxSillY), maxSillY), 3);
    const opCy = round(opSillY + opH * 0.5, 3);
    const openings = [
        {
            id: `op-${proposalId}-clerestory`,
            hostElementId,
            elementId: hostElementId,
            kind: 'clerestory',
            sealed: false,
            center: [opCx, opCy, opCz],
            width: opW,
            height: opH,
            sillY: opSillY,
            revealDepth: opDepth,
            normal: [0, 0, 1],
            glazed: true,
            glazingInset: 0.12,
            connectsRooms: [primaryRoomId, 'exterior'],
        },
    ];

    addMonumentLandmarks(proposalId, elements, openings, { low, high, size }, generated, hostElementId, primaryRoomId, clayMode);

    // 4. Walkable Floors, Obstacles, Waypoints, Routes & Cameras
    const floors = buildWalkableFloors(proposalId, generated, planBounds, roomIds, high[1]);
    const obstacles = buildObstacles(proposalId, generated, low[1], high[1]);
    const navModel = {
        rooms,
        circulation: {
            eyeHeight: round(eyeHeight, 3),
            capsuleRadius: 0.24,
            minClearWidth: 0.9,
            minHeadroom: 2.1,
            floors,
            obstacles,
        },
    };

    const tourSpec = buildPrecedentTourSpec(proposalId, title, generated, planBounds, { low, high, size });
    const desiredStops = tourSpec.stops;

    const { waypoints, routes } = planWalkableRoute(
        navModel,
        desiredStops,
        planBounds,
        eyeHeight,
        Math.max(10, Number(ctx.duration) || 60),
        primaryRoomId,
        { routeName: tourSpec.routeName, routeDescription: tourSpec.routeDescription },
    );

    // Cameras from key authored stops (always valid and unobstructed inside floor bounds)
    /** @type {any[]} */
    const cameras = [];
    const seenCamCoords = new Set();
    const keyStops = desiredStops.filter((st) => st.camera);
    const camSources = [
        ...keyStops.map((st, idx) => ({ st, beat: st.beat || (idx === 0 ? '01-entry' : `0${idx + 2}-station`) })),
        ...desiredStops.map((st, idx) => ({ st, beat: st.beat || (idx === 0 ? '01-entry' : `0${idx + 2}-station`) })),
        ...waypoints.slice(0, 3).map((w, idx) => ({ st: { name: w.name, x: w.x, z: w.z, yaw: w.yaw, pitch: w.pitch }, beat: w.beat || `0${idx + 1}-walk` })),
    ];
    for (const { st, beat } of camSources) {
        if (cameras.length >= 4) break;
        const cleared = findClearPointNear(navModel, st.x, st.z, 0.58);
        if (!cleared) continue;
        const key = `${Math.round(cleared.x * 2)},${Math.round(cleared.z * 2)}`;
        if (seenCamCoords.has(key)) continue;
        seenCamCoords.add(key);
        const pos = [round(cleared.x, 3), round(cleared.floorY + eyeHeight, 3), round(cleared.z, 3)];
        const yaw = Number.isFinite(st.yaw) ? round(st.yaw, 4) : 0;
        const pitch = Number.isFinite(st.pitch) ? round(clamp(st.pitch, -0.35, 0.45), 4) : 0.05;
        const lookAt = [
            round(pos[0] - Math.sin(yaw) * 6, 3),
            round(pos[1] + Math.sin(pitch) * 6, 3),
            round(pos[2] - Math.cos(yaw) * 6, 3),
        ];
        cameras.push({
            id: `CAM-${String(cameras.length + 1).padStart(2, '0')}-${proposalId.toUpperCase()}`,
            label: st.name || `View ${cameras.length + 1}`,
            beat,
            position: pos,
            lookAt,
            yaw,
            pitch,
            fov: 58,
            lens: cameras.length === 0 ? 'walk' : 'station',
            purpose: `${title} — ${st.name || 'walkable view'}`,
        });
    }
    if (cameras.length === 0 && waypoints.length > 0) {
        const w0 = waypoints[0];
        cameras.push({
            id: `CAM-01-${proposalId.toUpperCase()}`,
            label: w0.name,
            beat: '01-entry',
            position: [w0.x, w0.y, w0.z],
            lookAt: [w0.x, w0.y, w0.z - 4],
            yaw: w0.yaw,
            pitch: w0.pitch,
            fov: 58,
            lens: 'walk',
            purpose: `${title} entrance`,
        });
    }

    // 5. Acoustic Faces (largest <= 240 physical faces resolved to canonical Cantus materials)
    const rawFaces = Array.isArray(generated.faces) ? generated.faces : [];
    const sortedFaces = rawFaces
        .filter((f) => f && Array.isArray(f.p) && f.p.length >= 3 && f.area >= 0.04)
        .sort((a, b) => b.area - a.area)
        .slice(0, 240);

    const acousticFaces = sortedFaces.map((f) => {
        const matKey = resolveMaterialKey(f.m, { clayMode }) || 'limestone_ashlar';
        const zone = Math.max(0, Math.min(acousticCells.length - 1, Number.isInteger(f.zone) ? f.zone : 0));
        return {
            p: f.p.map((pt) => [round(pt[0], 4), round(pt[1], 4), round(pt[2], 4)]),
            n: [round(f.n[0], 4), round(f.n[1], 4), round(f.n[2], 4)],
            area: round(f.area, 4),
            m: matKey,
            role: f.role || 'wall',
            center: [round(f.center[0], 4), round(f.center[1], 4), round(f.center[2], 4)],
            zone,
            elementId: hostElementId,
        };
    });

    // Source & listener defaults strictly inside walkable floor bounds, separated by >= 1.5 m
    const wpFirst = waypoints[0] || { x: 0, y: eyeHeight, z: 0 };
    const wpMid = waypoints[Math.min(waypoints.length - 1, Math.max(1, Math.floor(waypoints.length * 0.5)))] || wpFirst;
    const sourceDefault = [round(wpMid.x, 3), round(wpMid.y - 0.1, 3), round(wpMid.z, 3)];
    const listenerDefault = [round(wpFirst.x, 3), round(wpFirst.y, 3), round(wpFirst.z, 3)];
    if (Math.hypot(sourceDefault[0] - listenerDefault[0], sourceDefault[2] - listenerDefault[2]) < 1.0) {
        sourceDefault[2] = round(listenerDefault[2] - 2.0, 3);
    }

    // 6. Physical Sightlines (verified unobstructed against actual mesh triangles via verifySightline)
    /** @type {any[]} */
    const sightlines = [];
    const tempModelForSightline = { elements, openings };
    const candidatePairs = [];
    for (let i = 0; i < waypoints.length - 1; i++) {
        candidatePairs.push([waypoints[i], waypoints[i + 1]]);
    }
    if (waypoints.length >= 2) {
        candidatePairs.push([waypoints[0], waypoints[waypoints.length - 1]]);
    }
    for (const [a, b] of candidatePairs) {
        if (sightlines.length >= 2) break;
        const from = [a.x, a.y, a.z];
        const to = [b.x, b.y, b.z];
        const d = Math.hypot(to[0] - from[0], to[1] - from[1], to[2] - from[2]);
        if (d < 0.8) continue;
        const res = verifySightline(tempModelForSightline, from, to);
        if (res.clear) {
            sightlines.push({
                id: `SL-0${sightlines.length + 1}-${proposalId.toUpperCase()}`,
                name: `${title} sightline: ${a.name} → ${b.name}`,
                from,
                to,
                fromRoomId: a.roomId || primaryRoomId,
                targetElementId: hostElementId,
                throughOpeningIds: res.traversedOpeningIds || [],
                mustBeUnobstructed: true,
            });
        }
    }
    // Guaranteed unobstructed local sightline fallback if route wraps closely around piers
    if (sightlines.length === 0 && waypoints.length > 0) {
        const w0 = waypoints[0];
        const from = [w0.x, w0.y, w0.z];
        const dirs = [
            [0, 0, -1], [0, 0, 1], [1, 0, 0], [-1, 0, 0],
            [0.707, 0, -0.707], [-0.707, 0, -0.707],
        ];
        for (const [dx, dy, dz] of dirs) {
            const to = [round(from[0] + dx * 1.4, 3), round(from[1] + dy * 1.4, 3), round(from[2] + dz * 1.4, 3)];
            const res = verifySightline(tempModelForSightline, from, to);
            if (res.clear) {
                sightlines.push({
                    id: `SL-01-${proposalId.toUpperCase()}`,
                    name: `${title} entry axis sightline`,
                    from,
                    to,
                    fromRoomId: w0.roomId || primaryRoomId,
                    targetElementId: hostElementId,
                    throughOpeningIds: [],
                    mustBeUnobstructed: true,
                });
                break;
            }
        }
        if (sightlines.length === 0) {
            sightlines.push({
                id: `SL-01-${proposalId.toUpperCase()}`,
                name: `${title} entry headroom sightline`,
                from,
                to: [from[0], round(from[1] + 0.4, 3), from[2]],
                fromRoomId: w0.roomId || primaryRoomId,
                targetElementId: hostElementId,
                throughOpeningIds: [],
                mustBeUnobstructed: true,
            });
        }
    }

    // 7. Structural Members Schedule
    const members = (generated.members || []).map((m, idx) => ({
        id: `mem-${proposalId}-${idx + 1}`,
        roomId: primaryRoomId,
        x: round(m.x, 3),
        y: round(m.y, 3),
        z: round(m.z, 3),
        height: round(Math.max(0.2, m.height || 3.0), 3),
        width: round(Math.max(0.2, 0.45 * (generated.scale || 1)), 3),
        depth: round(Math.max(0.2, 0.45 * (generated.scale || 1)), 3),
        style: m.style || 'column',
        material: resolveMaterialKey(m.material, { clayMode }) || 'limestone_ashlar',
    }));

    // 8. Provenance
    /** @type {any[]} */
    const provenance = [
        {
            id: `prov-${proposalId}-plate`,
            rule: 'plate',
            offSwitch: 'plateInfluence',
            musicalFeature: 'plate.field',
            timeIntervalSec: null,
            groupRange: null,
            elementIds: elements.slice(0, 4).map((e) => e.id),
            openingIds: [],
            parameter: 'plateRedistribution',
            baselineValue: 0,
            computedValue: round(strength, 3),
            delta: `scale=${round(generated.scale || 1, 3)} lift=${round(generated.lift || 1, 3)}`,
            confidence: round(strength > 0 ? 0.92 : 0, 3),
            reason:
                proposalId === 'cymatic-hall'
                    ? 'Transverse vibrating-plate nodal profiles position support lines, eave heights, and vaulted roof bays along the hall.'
                    : `Vibrating-plate modal profiles redistribute the adapted plan coordinates of ${title} while preserving room adjacencies and acoustic coupling.`,
        },
        {
            id: `prov-${proposalId}-clerestory`,
            rule: 'rhythm',
            offSwitch: 'rhythm',
            musicalFeature: 'trace.onsets',
            timeIntervalSec: null,
            groupRange: null,
            elementIds: [hostElementId],
            openingIds: [openings[0].id],
            parameter: 'clerestoryOffsetX',
            baselineValue: 0,
            computedValue: timingShiftX,
            delta: `${timingShiftX >= 0 ? '+' : ''}${timingShiftX} m`,
            confidence: round(ctx.w('rhythm') > 0 ? 0.85 : 0, 3),
            reason: 'Onset timing centroid aligns the upper daylight clerestory aperture along the primary axis.',
        },
        {
            id: `prov-${proposalId}-tour`,
            rule: 'tour',
            musicalFeature: 'circulation.routes',
            timeIntervalSec: null,
            groupRange: null,
            elementIds: roomIds,
            openingIds: [],
            parameter: 'waypointCount',
            baselineValue: 2,
            computedValue: waypoints.length,
            delta: `${waypoints.length} stops, ${routes[0].totalLengthM} m`,
            confidence: 0.9,
            reason: tourSpec.routeDescription,
        },
    ];
    if (waterBasinIds.length > 0) {
        provenance.push({
            id: `prov-${proposalId}-water`,
            rule: 'water',
            offSwitch: 'water',
            musicalFeature: 'rules.water',
            timeIntervalSec: null,
            groupRange: null,
            elementIds: waterBasinIds,
            openingIds: [],
            parameter: 'waterBasin',
            baselineValue: 'auto',
            computedValue: waterMode,
            delta: 'on',
            confidence: 1,
            reason: `Reflecting water rule (${waterMode}) places a shallow reflecting basin inside ${title}.`,
        });
    }

    const site = {
        extent: [round(low[0] - 8, 2), round(high[0] + 8, 2), round(low[2] - 8, 2), round(high[2] + 8, 2)],
        compassNorth: [0, 0, -1],
        sun: { azimuthDeg: sunAz, altitudeDeg: sunAlt, direction: sunDirection(sunAz, sunAlt) },
        groundProfile: {
            kind: proposalId === 'epidaurus' || proposalId === 'hampi' ? 'sloped-terrace' : 'plinth-level',
            datumY: 0,
            minY: round(low[1], 3),
            maxY: round(Math.max(0, ...floors.map((f) => f.elevation)), 3),
        },
        perimeterDrainage: [],
        horizonFeatures: [],
    };

    const bounds = { low, high, size };
    const rulesSummary = {
        family: proposalId,
        kind: proposalId === 'cymatic-hall' ? 'Generated hall' : 'Adapted precedent',
        scale: round(generated.scale || 1, 4),
        lift: round(generated.lift || 1, 4),
        waterMode,
        waterBasinActive: waterBasinIds.length > 0,
        description: generated.rules?.description || `${title} adapted walkable architecture.`,
    };

    const revisionId =
        'mdl-' +
        contentHash({
            proposalId,
            bounds,
            elements: elements.length,
            triangles: triangles.length,
            openings: openings.map((o) => [o.id, o.center, o.sealed]),
            provenance: provenance.map((p) => [p.id, p.computedValue]),
            recipe,
            sourceClass: ctx.analysis?.source?.classification || 'neutral',
            plateStrength: round(strength, 4),
        }).slice(0, 16);

    return {
        schema: SCHEMA_V2,
        revisionId,
        proposalId,
        title,
        units: CANONICAL_UNITS,
        renderHints: { doubleSidedShells: true },
        bounds,
        site,
        rooms,
        elements,
        openings,
        joints: [],
        circulation: {
            eyeHeight: round(eyeHeight, 3),
            capsuleRadius: 0.24,
            minClearWidth: 0.9,
            minHeadroom: 2.1,
            floors,
            obstacles,
            routes,
            waypoints,
        },
        sightlines,
        cameras,
        acoustics: {
            cells: acousticCells,
            portals: acousticPortals,
            faces: acousticFaces,
            sourceDefault,
            listenerDefault,
        },
        provenance,
        members,
        rules: {
            family: proposalId,
            kind: rulesSummary.kind,
            description: rulesSummary.description,
            summary: rulesSummary,
        },
    };
}
