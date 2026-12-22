// @ts-check
// Independent manifold solid, winding, wall-thickness, and union-volume verification
// across ALL 17 Cantus designs, sectional & single-piece modes, and EVERY printer preset.
// Intentionally does NOT reuse parseBinarySTL or computeSignedVolume from study-model.mjs.

import test from 'node:test';
import assert from 'node:assert/strict';
import { unzipSync, strFromU8 } from 'three/addons/libs/fflate.module.js';

import { demonstrationForces } from '../audio.mjs';
import { analyzeEvents } from '../maker/analysis.mjs';
import { defaults as plateDefaults } from '../maker/plate.mjs';
import { createDesignRevision, defaultRecipe, PROPOSAL_IDS } from '../maker/schema.mjs';
import { generateBuildingModel, returningCourtExampleRecipe } from '../maker/proposals.mjs';
import {
    buildStudyModel,
    computePrintPreflight,
    PRINTER_PRESETS,
} from '../maker/exchange/study-model.mjs';

const WELD_TOLERANCES_MM = [0.001, 0.01, 0.05];
const PRINT_MODES = /** @type {const} */ (['sectional', 'single-piece']);
const AREA_EPS_MM2 = 1e-12;

function makeSharedAnalysis() {
    const events = demonstrationForces();
    const duration = Math.max(...events.map((e) => e.end));
    return analyzeEvents(events, duration, { kind: 'BWV 846', info: 'Test' });
}

const sharedAnalysis = makeSharedAnalysis();
const modelCache = new Map();
function getModel(proposalId) {
    let m = modelCache.get(proposalId);
    if (!m) {
        const recipe = proposalId === 'returning-court' ? returningCourtExampleRecipe() : defaultRecipe(proposalId);
        m = generateBuildingModel(sharedAnalysis, recipe, plateDefaults);
        modelCache.set(proposalId, m);
    }
    return m;
}

/**
 * Independent IEEE-754 little-endian Binary STL reader.
 * @param {Uint8Array} bytes
 */
function readStlIndependent(bytes) {
    assert.ok(bytes instanceof Uint8Array && bytes.byteLength >= 84, 'STL buffer too short');
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const triCount = dv.getUint32(80, true);
    assert.equal(bytes.byteLength, 84 + triCount * 50, 'STL byte length mismatch');
    const tris = new Float64Array(triCount * 9);
    for (let i = 0; i < triCount; i++) {
        const base = 84 + i * 50 + 12;
        for (let k = 0; k < 9; k++) {
            const v = dv.getFloat32(base + k * 4, true);
            assert.ok(Number.isFinite(v), `Non-finite vertex coord at tri ${i}`);
            tris[i * 9 + k] = v;
        }
    }
    return { triCount, tris };
}

/**
 * Independent topology & degeneracy audit at a given vertex weld tolerance (mm).
 * @param {Float64Array} tris
 * @param {number} tolMm
 */
function auditTopology(tris, tolMm) {
    const inv = 1 / tolMm;
    const nT = Math.floor(tris.length / 9);
    let degenerateTriangles = 0;
    let collapsedAtTol = 0;
    // Fast 2-level numeric vertex ID assignment (zero string allocations; exact up to +-800 mm @0.001 mm)
    const BIAS = 8388608; // 2^23
    const XY_STRIDE = 16777216; // 2^24
    /** @type {Map<number, Map<number, number>>} */
    const vertBuckets = new Map();
    let nextVid = 0;
    const getVid = (x, y, z) => {
        const ix = Math.round(x * inv) + BIAS;
        const iy = Math.round(y * inv) + BIAS;
        const iz = Math.round(z * inv);
        const xy = ix * XY_STRIDE + iy;
        let bucket = vertBuckets.get(xy);
        if (bucket) {
            const existing = bucket.get(iz);
            if (existing !== undefined) return existing;
        } else {
            bucket = new Map();
            vertBuckets.set(xy, bucket);
        }
        const id = nextVid++;
        bucket.set(iz, id);
        return id;
    };

    // Fast float64-safe edge key (exact for nextVid < 2^26 = 67M)
    const EDGE_STRIDE = 67108864; // 2^26
    const FWD = 1;
    const REV = 65536;
    /** @type {Map<number, number>} */
    const edges = new Map();

    for (let t = 0; t < nT; t++) {
        const i = t * 9;
        const ax = tris[i], ay = tris[i + 1], az = tris[i + 2];
        const bx = tris[i + 3], by = tris[i + 4], bz = tris[i + 5];
        const cx = tris[i + 6], cy = tris[i + 7], cz = tris[i + 8];

        const ux = bx - ax, uy = by - ay, uz = bz - az;
        const vx = cx - ax, vy = cy - ay, vz = cz - az;
        const nx = uy * vz - uz * vy;
        const ny = uz * vx - ux * vz;
        const nz = ux * vy - uy * vx;
        const area = 0.5 * Math.hypot(nx, ny, nz);
        if (!(area > AREA_EPS_MM2)) {
            degenerateTriangles++;
            continue;
        }

        const ka = getVid(ax, ay, az);
        const kb = getVid(bx, by, bz);
        const kc = getVid(cx, cy, cz);
        if (ka === kb || kb === kc || kc === ka) {
            collapsedAtTol++;
            continue;
        }

        // Edge 1: ka -> kb
        let ek = ka < kb ? ka * EDGE_STRIDE + kb : kb * EDGE_STRIDE + ka;
        let inc = ka < kb ? FWD : REV;
        edges.set(ek, (edges.get(ek) || 0) + inc);
        // Edge 2: kb -> kc
        ek = kb < kc ? kb * EDGE_STRIDE + kc : kc * EDGE_STRIDE + kb;
        inc = kb < kc ? FWD : REV;
        edges.set(ek, (edges.get(ek) || 0) + inc);
        // Edge 3: kc -> ka
        ek = kc < ka ? kc * EDGE_STRIDE + ka : ka * EDGE_STRIDE + kc;
        inc = kc < ka ? FWD : REV;
        edges.set(ek, (edges.get(ek) || 0) + inc);
    }

    let openEdges = 0;
    let nonManifoldEdges = 0;
    let badWindingEdges = 0;
    for (const packed of edges.values()) {
        const fwd = packed & 0xffff;
        const rev = packed >>> 16;
        const total = fwd + rev;
        if (total === 1) openEdges++;
        else if (total !== 2) nonManifoldEdges++;
        if (fwd !== 1 || rev !== 1) badWindingEdges++;
    }

    return {
        degenerateTriangles,
        collapsedAtTol,
        openEdges,
        nonManifoldEdges,
        badWindingEdges,
    };
}

/**
 * Independent union-volume estimator using Z-ray column integration (completely independent of
 * divergence-theorem signed volume). Samples a uniform XY grid and integrates exact Z intervals
 * where winding depth > 0 (union of all overlapping closed shells).
 * @param {Float64Array} tris
 * @param {number} [gridRes]
 */
function independentUnionVolumeMm3(tris, gridRes = 120) {
    if (tris.length < 9) return 0;
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (let i = 0; i < tris.length; i += 3) {
        const x = tris[i], y = tris[i + 1];
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
    }
    const spanX = maxX - minX;
    const spanY = maxY - minY;
    if (spanX <= 0 || spanY <= 0) return 0;

    const dx = spanX / gridRes;
    const dy = spanY / gridRes;
    const nT = tris.length / 9;

    // Bin triangles into Y-row buckets for fast O(N + grid) ray casting
    /** @type {number[][]} */
    const rowBuckets = Array.from({ length: gridRes }, () => []);
    const invDy = gridRes / spanY;
    for (let t = 0; t < nT; t++) {
        const b = t * 9;
        const ay = tris[b + 1], by = tris[b + 4], cy = tris[b + 7];
        const tMinY = Math.min(ay, by, cy);
        const tMaxY = Math.max(ay, by, cy);
        const r0 = Math.max(0, Math.floor((tMinY - minY) * invDy));
        const r1 = Math.min(gridRes - 1, Math.floor((tMaxY - minY) * invDy));
        for (let r = r0; r <= r1; r++) rowBuckets[r].push(t);
    }

    let totalVol = 0;
    for (let iy = 0; iy < gridRes; iy++) {
        const py = minY + (iy + 0.317) * dy;
        const bucket = rowBuckets[iy];
        if (!bucket.length) continue;

        // Sub-bin this row into X columns
        /** @type {number[][]} */
        const colBuckets = Array.from({ length: gridRes }, () => []);
        const invDx = gridRes / spanX;
        for (let bi = 0; bi < bucket.length; bi++) {
            const t = bucket[bi];
            const b = t * 9;
            const ax = tris[b], bx = tris[b + 3], cx = tris[b + 6];
            const tMinX = Math.min(ax, bx, cx);
            const tMaxX = Math.max(ax, bx, cx);
            const c0 = Math.max(0, Math.floor((tMinX - minX) * invDx));
            const c1 = Math.min(gridRes - 1, Math.floor((tMaxX - minX) * invDx));
            for (let c = c0; c <= c1; c++) colBuckets[c].push(t);
        }

        for (let ix = 0; ix < gridRes; ix++) {
            const cellTris = colBuckets[ix];
            if (!cellTris.length) continue;
            const px = minX + (ix + 0.618) * dx;
            /** @type {Array<[number, number]>} */
            const hits = [];
            for (let ci = 0; ci < cellTris.length; ci++) {
                const b = cellTris[ci] * 9;
                const ax = tris[b], ay = tris[b + 1], az = tris[b + 2];
                const bx = tris[b + 3], by = tris[b + 4], bz = tris[b + 5];
                const cx = tris[b + 6], cy = tris[b + 7], cz = tris[b + 8];
                const v0x = cx - ax, v0y = cy - ay;
                const v1x = bx - ax, v1y = by - ay;
                const v2x = px - ax, v2y = py - ay;
                const denom = v0x * v1y - v1x * v0y;
                if (Math.abs(denom) < 1e-12) continue;
                const u = (v2x * v1y - v1x * v2y) / denom;
                const v = (v0x * v2y - v2x * v0y) / denom;
                if (u >= 0 && v >= 0 && u + v <= 1) {
                    const z = az + u * (cz - az) + v * (bz - az);
                    // Outward normal z-component = v1x*v0y - v1y*v0x = -denom
                    hits.push([z, denom > 0 ? 1 : -1]);
                }
            }
            if (hits.length < 2) continue;
            hits.sort((a, b) => a[0] - b[0] || b[1] - a[1]);
            let depth = 0;
            let enterZ = 0;
            let colLen = 0;
            for (let hi = 0; hi < hits.length; hi++) {
                const [z, d] = hits[hi];
                if (depth > 0) colLen += z - enterZ;
                depth += d;
                enterZ = z;
            }
            totalVol += colLen * dx * dy;
        }
    }
    return totalVol;
}

/**
 * Helper to create a closed outward-wound box mesh for thin-wall regression tests.
 */
function makeClosedBoxMesh(cx, cy, cz, sx, sy, sz) {
    const hx = sx * 0.5, hy = sy * 0.5, hz = sz * 0.5;
    const x0 = cx - hx, x1 = cx + hx;
    const y0 = cy - hy, y1 = cy + hy;
    const z0 = cz - hz, z1 = cz + hz;
    const positions = [
        x0, y0, z0, x1, y0, z0, x1, y0, z1, x0, y0, z1,
        x0, y1, z0, x1, y1, z0, x1, y1, z1, x0, y1, z1,
    ];
    // Right-handed +Y up outward CCW indices
    const indices = [
        0, 1, 2, 0, 2, 3, // bottom (-Y)
        4, 6, 5, 4, 7, 6, // top (+Y)
        3, 2, 6, 3, 6, 7, // front (+Z)
        1, 0, 4, 1, 4, 5, // back (-Z)
        0, 3, 7, 0, 7, 4, // left (-X)
        2, 1, 5, 2, 5, 6, // right (+X)
    ];
    return { shape: 'mesh', positions, indices };
}

const studyCache = new Map();
function getStudy(id, mode, printerId) {
    const cacheIt = mode === 'sectional' && printerId === PRINTER_PRESETS[0].id;
    const key = `${id}|${mode}|${printerId}`;
    if (cacheIt) {
        const hit = studyCache.get(key);
        if (hit) return hit;
    }
    const s = buildStudyModel(getModel(id), null, { scale: 'auto', printerId, mode });
    if (cacheIt) studyCache.set(key, s);
    return s;
}

test('All 17 designs produce closed, 2-manifold, outward-wound, non-degenerate STLs across all modes & printers', () => {
    assert.equal(PROPOSAL_IDS.length, 17, `Expected 17 designs, got ${PROPOSAL_IDS.length}`);
    assert.equal(PRINTER_PRESETS.length, 4, `Expected 4 printer presets, got ${PRINTER_PRESETS.length}`);

    /** @type {string[]} */
    const failures = [];

    for (const id of PROPOSAL_IDS) {
        for (const mode of PRINT_MODES) {
            for (const printer of PRINTER_PRESETS) {
                const study = getStudy(id, mode, printer.id);

                // Check body STL, roof STL (if present in sectional mode), and singlePiece STL (if distinct buffer)
                /** @type {Array<[string, Uint8Array]>} */
                const targets = [['body', study.bodyStl]];
                if (mode === 'sectional' && study.roofLidStl.byteLength > 84) {
                    targets.push(['roof', study.roofLidStl]);
                }
                if (study.singlePieceStl !== study.bodyStl && study.singlePieceStl.byteLength > 84) {
                    targets.push(['single', study.singlePieceStl]);
                }

                for (const [part, bytes] of targets) {
                    const { triCount, tris } = readStlIndependent(bytes);
                    if (triCount < 12) {
                        failures.push(`${id}/${mode}/${printer.id}/${part}: only ${triCount} triangles`);
                        continue;
                    }
                    for (const tol of WELD_TOLERANCES_MM) {
                        const audit = auditTopology(tris, tol);
                        if (
                            audit.degenerateTriangles > 0 ||
                            audit.openEdges > 0 ||
                            audit.nonManifoldEdges > 0 ||
                            audit.badWindingEdges > 0 ||
                            audit.collapsedAtTol > 0
                        ) {
                            failures.push(
                                `${id}/${mode}/${printer.id}/${part} @${tol}mm: ` +
                                `degen=${audit.degenerateTriangles} collapsed=${audit.collapsedAtTol} ` +
                                `open=${audit.openEdges} nonManifold=${audit.nonManifoldEdges} badWind=${audit.badWindingEdges}`,
                            );
                        }
                    }
                }
            }
        }
    }

    assert.equal(failures.length, 0, `Manifold failures (${failures.length}):\n${failures.slice(0, 30).join('\n')}`);
});

test('All 17 designs: reported volume and filament match independent union volume within 2%', () => {
    /** @type {string[]} */
    const failures = [];

    for (const id of PROPOSAL_IDS) {
        const printer = PRINTER_PRESETS[0]; // bambu-p1s (FDM)
        const study = getStudy(id, 'sectional', printer.id);

        const body = readStlIndependent(study.bodyStl);
        const bodyUnionMm3 = independentUnionVolumeMm3(body.tris, 251);
        let roofUnionMm3 = 0;
        if (study.roofLidStl.byteLength > 84) {
            const roof = readStlIndependent(study.roofLidStl);
            roofUnionMm3 = independentUnionVolumeMm3(roof.tris, 251);
        }
        const independentCm3 = (bodyUnionMm3 + roofUnionMm3) / 1000;
        const reportedCm3 = study.preflight.signedVolumeCm3;
        const relErr = independentCm3 > 0 ? Math.abs(reportedCm3 - independentCm3) / independentCm3 : 1;

        if (!(reportedCm3 > 0) || !(independentCm3 > 0) || relErr > 0.02) {
            failures.push(
                `${id}: reported=${reportedCm3.toFixed(2)}cm3 vs independentUnion=${independentCm3.toFixed(2)}cm3 ` +
                `(err=${(relErr * 100).toFixed(2)}%)`,
            );
        }

        // Verify filament estimate is derived strictly from the reported union volume
        const expectedGrams = Number((reportedCm3 * 1.24 * 0.35).toFixed(1));
        if (Math.abs(study.preflight.estimatedGrams - expectedGrams) > 0.15) {
            failures.push(`${id}: filament ${study.preflight.estimatedGrams}g != expected ${expectedGrams}g`);
        }

        // Confirm 3MF package is valid ZIP and contains non-empty model XML
        const unzipped = unzipSync(study.threeMfBytes);
        const xml = strFromU8(unzipped['3D/3dmodel.model']);
        if (!xml.includes('unit="millimeter"') || !xml.includes('<triangle ')) {
            failures.push(`${id}: invalid 3MF model XML`);
        }
    }

    assert.equal(failures.length, 0, `Volume/filament failures (${failures.length}):\n${failures.join('\n')}`);
});

test('Deliberately thin wall produces wallPass === false on both box and mesh elements', () => {
    // 1. Box wall: 0.04 m at 1:100 = 0.4 mm (< Bambu FDM 1.2 mm minWallMm)
    const thinBoxModel = {
        proposalId: 'thin-box-test',
        title: 'Thin Box Test',
        bounds: { low: [-5, 0, -5], high: [5, 4, 5], size: [10, 4, 10] },
        rooms: [],
        openings: [],
        elements: [
            {
                id: 'el-thin-wall',
                kind: 'wall',
                solid: { shape: 'box', origin: [0, 0, 0], size: [6, 3, 0.04] },
                bounds: { low: [-3, 0, -0.02], high: [3, 3, 0.02] },
            },
        ],
    };
    const pfBox = computePrintPreflight(thinBoxModel, null, {
        scale: 100,
        printerId: 'bambu-p1s',
        minWallMm: 0.4,
    });
    assert.ok(
        pfBox.minWallMm < 1.2,
        `Thin box wall should report < 1.2 mm, got ${pfBox.minWallMm} mm`,
    );
    assert.equal(pfBox.wallPass, false, `Expected wallPass === false for 0.4 mm box wall, got ${pfBox.wallPass}`);

    // 2. Mesh wall: 6 m x 3 m x 0.04 m (60 mm x 30 mm x 0.4 mm at 1:100) — must NOT be fudged by Math.max(minWallMm, spanMin)
    const thinMeshModel = {
        proposalId: 'thin-mesh-test',
        title: 'Thin Mesh Test',
        bounds: { low: [-3, 0, -0.02], high: [3, 3, 0.02], size: [6, 3, 0.04] },
        rooms: [],
        openings: [],
        elements: [
            {
                id: 'el-thin-mesh-wall',
                kind: 'wall',
                solid: makeClosedBoxMesh(0, 1.5, 0, 6, 3, 0.04),
                bounds: { low: [-3, 0, -0.02], high: [3, 3, 0.02] },
            },
        ],
    };
    const pfMesh = computePrintPreflight(thinMeshModel, null, {
        scale: 100,
        printerId: 'bambu-p1s',
        minWallMm: 0.4,
    });
    assert.ok(
        pfMesh.minWallMm < 1.2,
        `Thin mesh wall should report < 1.2 mm (no Math.max fudge), got ${pfMesh.minWallMm} mm`,
    );
    assert.equal(pfMesh.wallPass, false, `Expected wallPass === false for 0.4 mm mesh wall, got ${pfMesh.wallPass}`);

    // 3. Large hollow room with ALL 4 thin walls (0.4 mm thick) packed into ONE `shape: 'mesh'` element
    // (mirrors precedent-bridge.mjs bucketing!). Bounding spanMin = 40 mm, true wall = 0.4 mm!
    const roomParts = [
        makeClosedBoxMesh(0, 2, -2.98, 6, 4, 0.04),
        makeClosedBoxMesh(0, 2, 2.98, 6, 4, 0.04),
        makeClosedBoxMesh(-2.98, 2, 0, 0.04, 4, 6),
        makeClosedBoxMesh(2.98, 2, 0, 0.04, 4, 6),
    ];
    /** @type {number[]} */
    const roomPos = [];
    /** @type {number[]} */
    const roomIdx = [];
    for (const p of roomParts) {
        const base = roomPos.length / 3;
        for (const v of p.positions) roomPos.push(v);
        for (const idx of p.indices) roomIdx.push(base + idx);
    }
    const thinRoomModel = {
        proposalId: 'thin-room-test',
        title: 'Thin Room Test',
        bounds: { low: [-3, 0, -3], high: [3, 4, 3], size: [6, 4, 6] },
        rooms: [],
        openings: [],
        elements: [
            { id: 'all-thin-walls', kind: 'wall', solid: { shape: 'mesh', positions: roomPos, indices: roomIdx } },
        ],
    };
    const pfRoom = computePrintPreflight(thinRoomModel, null, {
        scale: 100,
        printerId: 'bambu-p1s',
        minWallMm: 0.4,
    });
    assert.ok(
        pfRoom.minWallMm < 1.2,
        `Thin hollow room wall should report < 1.2 mm, got ${pfRoom.minWallMm} mm`,
    );
    assert.equal(pfRoom.wallPass, false, `Expected wallPass === false for thin hollow room`);
});

test('Returning Court example revision matches baseline 4128653 deterministically', () => {
    const recipe = returningCourtExampleRecipe();
    const model = getModel('returning-court');
    const rev = createDesignRevision({
        analysis: sharedAnalysis,
        recipe,
        plate: plateDefaults,
        model,
    });
    // Baseline 4128653 produces model.revisionId = 'mdl-78121c5cb3a9c056' and rev.revisionId = 'rev-2349c5ee5ea2b9e6'
    assert.equal(model.revisionId, 'mdl-78121c5cb3a9c056');
    assert.equal(rev.revisionId, 'rev-2349c5ee5ea2b9e6');
});
