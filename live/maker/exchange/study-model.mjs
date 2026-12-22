// @ts-check
// Physical Study Model & Cymatic Resonance Plaque Exporter for Cantus BuildingModel.
// Generates:
//   1. Watertight sectional Binary STL (body + baseplate with carved openings & snap-fit pins,
//      and separate flat-resting lift-off roof-lid with locating collars) + unified single-piece STL.
//   2. Valid `.3mf` OPC ZIP archive (reusing Three.js fflate zipSync) in millimetres.
//   3. Wavefront `.obj` mesh exporter in millimetres.
//   4. Laser-cut contour/elevation SVG nested onto 600x300 mm sheet bounds
//      (#ff0000 cut / #0000ff score hairlines at stroke-width="0.1mm").
//   5. Standalone watertight 3D-printable Cymatic Resonance Plaque (rectangular or polar disc).
//   6. Live printability preflight metrics (bed fit, wall checks, volume, filament/resin grams).

import { zipSync, strToU8 } from 'three/addons/libs/fflate.module.js';
import { ensureTessellation, escapeXml, fmtSvg } from './shared.mjs';
import { evalCymaticField, computeBuildingCymaticBounds } from '../cymatics-engine.mjs';

const DEFAULT_MIN_SCALED_WALL_MM = 1.2;
const BASEPLATE_THICKNESS_MM = 2.6;
const BASEPLATE_MARGIN_MM = 5.0;
const LASER_SHEET_W_MM = 600;
const LASER_SHEET_H_MM = 300;
const DEGENERATE_AREA_EPS = 1e-9;

/**
 * @typedef {{
 *   readonly id: string,
 *   readonly name: string,
 *   readonly bedXMm: number,
 *   readonly bedYMm: number,
 *   readonly bedZMm: number,
 *   readonly minWallMm: number,
 *   readonly process: 'FDM' | 'SLA',
 * }} PrinterPreset
 */

/** @type {readonly PrinterPreset[]} */
export const PRINTER_PRESETS = Object.freeze([
    Object.freeze({
        id: 'bambu-p1s',
        name: 'Bambu Lab X1 / P1 / A1',
        bedXMm: 256,
        bedYMm: 256,
        bedZMm: 256,
        minWallMm: 1.2,
        process: /** @type {const} */ ('FDM'),
    }),
    Object.freeze({
        id: 'prusa-mk4',
        name: 'Prusa MK4 / Core One',
        bedXMm: 250,
        bedYMm: 210,
        bedZMm: 220,
        minWallMm: 1.2,
        process: /** @type {const} */ ('FDM'),
    }),
    Object.freeze({
        id: 'bambu-a1-mini',
        name: 'Bambu A1 Mini',
        bedXMm: 180,
        bedYMm: 180,
        bedZMm: 180,
        minWallMm: 1.2,
        process: /** @type {const} */ ('FDM'),
    }),
    Object.freeze({
        id: 'resin-sla',
        name: 'Resin SLA (Medium)',
        bedXMm: 192,
        bedYMm: 120,
        bedZMm: 200,
        minWallMm: 0.8,
        process: /** @type {const} */ ('SLA'),
    }),
]);

/** @type {readonly ('auto' | 50 | 100 | 150 | 200 | 250)[]} */
export const PRINT_SCALE_OPTIONS = Object.freeze(['auto', 50, 100, 150, 200, 250]);

/**
 * Resolves a printer preset by id, defaulting to Bambu Lab X1/P1/A1.
 * @param {string} [printerId]
 * @returns {PrinterPreset}
 */
function resolvePrinterPreset(printerId) {
    if (typeof printerId === 'string') {
        const found = PRINTER_PRESETS.find((p) => p.id === printerId);
        if (found) return found;
    }
    return PRINTER_PRESETS[0];
}

// Compact 3x5 bitmap glyphs for watertight embossed baseplate title/scale plaque
/** @type {Record<string, string[]>} */
const GLYPH_3X5 = {
    A: ['010', '101', '111', '101', '101'],
    B: ['110', '101', '110', '101', '110'],
    C: ['011', '100', '100', '100', '011'],
    D: ['110', '101', '101', '101', '110'],
    E: ['111', '100', '110', '100', '111'],
    F: ['111', '100', '110', '100', '100'],
    G: ['011', '100', '101', '101', '011'],
    H: ['101', '101', '111', '101', '101'],
    I: ['111', '010', '010', '010', '111'],
    J: ['001', '001', '001', '101', '010'],
    K: ['101', '101', '110', '101', '101'],
    L: ['100', '100', '100', '100', '111'],
    M: ['101', '111', '111', '101', '101'],
    N: ['101', '111', '111', '111', '101'],
    O: ['010', '101', '101', '101', '010'],
    P: ['110', '101', '110', '100', '100'],
    Q: ['010', '101', '101', '111', '011'],
    R: ['110', '101', '110', '101', '101'],
    S: ['011', '100', '010', '001', '110'],
    T: ['111', '010', '010', '010', '010'],
    U: ['101', '101', '101', '101', '111'],
    V: ['101', '101', '101', '101', '010'],
    W: ['101', '101', '111', '111', '101'],
    X: ['101', '101', '010', '101', '101'],
    Y: ['101', '101', '010', '010', '010'],
    Z: ['111', '001', '010', '100', '111'],
    '0': ['111', '101', '101', '101', '111'],
    '1': ['010', '110', '010', '010', '111'],
    '2': ['111', '001', '111', '100', '111'],
    '3': ['111', '001', '111', '001', '111'],
    '4': ['101', '101', '111', '001', '001'],
    '5': ['111', '100', '111', '001', '111'],
    '6': ['111', '100', '111', '101', '111'],
    '7': ['111', '001', '010', '010', '010'],
    '8': ['111', '101', '111', '101', '111'],
    '9': ['111', '101', '111', '001', '111'],
    ':': ['000', '010', '000', '010', '000'],
    '-': ['000', '000', '111', '000', '000'],
    ' ': ['000', '000', '000', '000', '000'],
};

/**
 * Hermite smoothstep supporting both ascending (edge0 < edge1) and descending (edge0 > edge1) edges.
 * @param {number} edge0
 * @param {number} edge1
 * @param {number} x
 * @returns {number}
 */
function smoothstep(edge0, edge1, x) {
    const denom = edge1 - edge0;
    if (Math.abs(denom) < 1e-12) return x >= edge1 ? 1 : 0;
    const t = Math.max(0, Math.min(1, (x - edge0) / denom));
    return t * t * (3 - 2 * t);
}

/**
 * Signed volume of a triangle array (flat Float32Array/number[] of length 9*N).
 * Positive means consistent outward CCW winding.
 * @param {Float32Array | number[]} tris
 * @returns {number}
 */
export function computeSignedVolume(tris) {
    let vol6 = 0;
    for (let i = 0; i + 8 < tris.length; i += 9) {
        const ax = tris[i], ay = tris[i + 1], az = tris[i + 2];
        const bx = tris[i + 3], by = tris[i + 4], bz = tris[i + 5];
        const cx = tris[i + 6], cy = tris[i + 7], cz = tris[i + 8];
        vol6 +=
            ax * (by * cz - bz * cy) +
            ay * (bz * cx - bx * cz) +
            az * (bx * cy - by * cx);
    }
    return vol6 / 6;
}

/** @param {number[]} out @param {[number, number, number]} a @param {[number, number, number]} b @param {[number, number, number]} c */
function pushTri(out, a, b, c) {
    if (
        !Number.isFinite(a[0]) || !Number.isFinite(a[1]) || !Number.isFinite(a[2]) ||
        !Number.isFinite(b[0]) || !Number.isFinite(b[1]) || !Number.isFinite(b[2]) ||
        !Number.isFinite(c[0]) || !Number.isFinite(c[1]) || !Number.isFinite(c[2])
    ) {
        return false;
    }
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    const area2 = Math.hypot(nx, ny, nz);
    if (!Number.isFinite(area2) || area2 <= DEGENERATE_AREA_EPS) return false;
    out.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    return true;
}

/**
 * Emits a watertight outward-oriented box (12 triangles) in Z-up mm.
 * @param {number[]} out
 * @param {number} cx
 * @param {number} cy
 * @param {number} z0
 * @param {number} dx
 * @param {number} dy
 * @param {number} dz
 * @param {number} [rotZ]
 */
function addWatertightBox(out, cx, cy, z0, dx, dy, dz, rotZ = 0) {
    const hx = Math.max(0.05, dx * 0.5);
    const hy = Math.max(0.05, dy * 0.5);
    const z1 = z0 + Math.max(0.05, dz);
    const cos = Math.cos(rotZ);
    const sin = Math.sin(rotZ);
    /** @type {(lx: number, ly: number, z: number) => [number, number, number]} */
    const pt = (lx, ly, z) => [cx + lx * cos - ly * sin, cy + lx * sin + ly * cos, z];

    const v000 = pt(-hx, -hy, z0);
    const v100 = pt(hx, -hy, z0);
    const v110 = pt(hx, hy, z0);
    const v010 = pt(-hx, hy, z0);
    const v001 = pt(-hx, -hy, z1);
    const v101 = pt(hx, -hy, z1);
    const v111 = pt(hx, hy, z1);
    const v011 = pt(-hx, hy, z1);

    // Bottom (-Z)
    pushTri(out, v000, v010, v110);
    pushTri(out, v000, v110, v100);
    // Top (+Z)
    pushTri(out, v001, v101, v111);
    pushTri(out, v001, v111, v011);
    // Front (-Y)
    pushTri(out, v000, v100, v101);
    pushTri(out, v000, v101, v001);
    // Back (+Y)
    pushTri(out, v110, v010, v011);
    pushTri(out, v110, v011, v111);
    // Left (-X)
    pushTri(out, v010, v000, v001);
    pushTri(out, v010, v001, v011);
    // Right (+X)
    pushTri(out, v100, v110, v111);
    pushTri(out, v100, v111, v101);
}

/**
 * Emits a watertight outward-oriented polygon prism in Z-up mm.
 * @param {number[]} out
 * @param {[number, number][]} ptsXY
 * @param {number} z0
 * @param {number} z1
 */
function addWatertightPrism(out, ptsXY, z0, z1) {
    if (ptsXY.length < 3 || z1 <= z0 + 1e-4) return;
    // Ensure CCW winding in XY
    let area2 = 0;
    for (let i = 0; i < ptsXY.length; i++) {
        const [x0, y0] = ptsXY[i];
        const [x1, y1] = ptsXY[(i + 1) % ptsXY.length];
        area2 += x0 * y1 - x1 * y0;
    }
    const ring = area2 >= 0 ? ptsXY : ptsXY.slice().reverse();
    let mx = 0, my = 0;
    for (const p of ring) {
        mx += p[0];
        my += p[1];
    }
    mx /= ring.length;
    my /= ring.length;
    /** @type {[number, number, number]} */
    const botC = [mx, my, z0];
    /** @type {[number, number, number]} */
    const topC = [mx, my, z1];
    for (let i = 0; i < ring.length; i++) {
        const p0 = ring[i];
        const p1 = ring[(i + 1) % ring.length];
        /** @type {[number, number, number]} */
        const b0 = [p0[0], p0[1], z0];
        /** @type {[number, number, number]} */
        const b1 = [p1[0], p1[1], z0];
        /** @type {[number, number, number]} */
        const t0 = [p0[0], p0[1], z1];
        /** @type {[number, number, number]} */
        const t1 = [p1[0], p1[1], z1];
        pushTri(out, botC, b1, b0);
        pushTri(out, topC, t0, t1);
        pushTri(out, b0, b1, t1);
        pushTri(out, b0, t1, t0);
    }
}

/**
 * Emits a watertight outward-oriented tapered regular polygonal frustum (e.g. snap-fit registration pin).
 * @param {number[]} out
 * @param {number} cx
 * @param {number} cy
 * @param {number} z0
 * @param {number} z1
 * @param {number} rBot
 * @param {number} rTop
 * @param {number} [sides]
 */
function addWatertightFrustum(out, cx, cy, z0, z1, rBot, rTop, sides = 8) {
    const n = Math.max(4, Math.round(sides));
    if (z1 <= z0 + 0.05 || rBot <= 0.05 || rTop <= 0.05) return;
    /** @type {[number, number, number]} */
    const botC = [cx, cy, z0];
    /** @type {[number, number, number]} */
    const topC = [cx, cy, z1];
    /** @type {[number, number, number][]} */
    const bPts = [];
    /** @type {[number, number, number][]} */
    const tPts = [];
    for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2;
        const ca = Math.cos(a);
        const sa = Math.sin(a);
        bPts.push([cx + rBot * ca, cy + rBot * sa, z0]);
        tPts.push([cx + rTop * ca, cy + rTop * sa, z1]);
    }
    for (let i = 0; i < n; i++) {
        const next = (i + 1) % n;
        pushTri(out, botC, bPts[next], bPts[i]);
        pushTri(out, topC, tPts[i], tPts[next]);
        pushTri(out, bPts[i], bPts[next], tPts[next]);
        pushTri(out, bPts[i], tPts[next], tPts[i]);
    }
}

/**
 * Emits a watertight segmented octagonal locating collar ring on the roof underside.
 * Built from `sides` closed trapezoidal prisms so it is strictly manifold with positive signed volume.
 * @param {number[]} out
 * @param {number} cx
 * @param {number} cy
 * @param {number} z0
 * @param {number} z1
 * @param {number} rInner
 * @param {number} rOuter
 * @param {number} [sides]
 */
function addWatertightCollar(out, cx, cy, z0, z1, rInner, rOuter, sides = 8) {
    const n = Math.max(4, Math.round(sides));
    if (z1 <= z0 + 0.05 || rOuter <= rInner + 0.1) return;
    for (let i = 0; i < n; i++) {
        const a0 = (i / n) * Math.PI * 2;
        const a1 = ((i + 1) / n) * Math.PI * 2;
        const c0 = Math.cos(a0), s0 = Math.sin(a0);
        const c1 = Math.cos(a1), s1 = Math.sin(a1);
        /** @type {[number, number][]} */
        const quad = [
            [cx + rInner * c0, cy + rInner * s0],
            [cx + rOuter * c0, cy + rOuter * s0],
            [cx + rOuter * c1, cy + rOuter * s1],
            [cx + rInner * c1, cy + rInner * s1],
        ];
        addWatertightPrism(out, quad, z0, z1);
    }
}

/**
 * Emits a closed watertight rectangular heightfield slab with strictly outward-facing normals.
 * @param {number[]} out
 * @param {number} x0
 * @param {number} x1
 * @param {number} y0
 * @param {number} y1
 * @param {number} zBot
 * @param {number} nx
 * @param {number} ny
 * @param {(x: number, y: number, ix: number, iy: number) => number} zTopFn
 * @returns {number} Maximum Z reached across the heightfield
 */
function addWatertightHeightfield(out, x0, x1, y0, y1, zBot, nx, ny, zTopFn) {
    if (x1 <= x0 + 0.1 || y1 <= y0 + 0.1 || nx < 2 || ny < 2) return zBot;
    const cols = nx + 1;
    const rows = ny + 1;
    const xs = new Float64Array(cols);
    const ys = new Float64Array(rows);
    const zs = new Float64Array(cols * rows);
    const dx = (x1 - x0) / nx;
    const dy = (y1 - y0) / ny;

    for (let i = 0; i <= nx; i++) xs[i] = x0 + i * dx;
    for (let j = 0; j <= ny; j++) ys[j] = y0 + j * dy;

    let maxZ = zBot + 0.2;
    for (let j = 0; j <= ny; j++) {
        const y = ys[j];
        for (let i = 0; i <= nx; i++) {
            const zRaw = zTopFn(xs[i], y, i, j);
            const z = Number.isFinite(zRaw) ? Math.max(zBot + 0.2, zRaw) : zBot + 0.2;
            zs[j * cols + i] = z;
            if (z > maxZ) maxZ = z;
        }
    }

    // Top (+Z) and Bottom (-Z) tiled grids share exact perimeter edges (zero T-junctions)
    for (let j = 0; j < ny; j++) {
        const yA = ys[j];
        const yB = ys[j + 1];
        const rowA = j * cols;
        const rowB = (j + 1) * cols;
        for (let i = 0; i < nx; i++) {
            const xA = xs[i];
            const xB = xs[i + 1];
            /** @type {[number, number, number]} */
            const t00 = [xA, yA, zs[rowA + i]];
            /** @type {[number, number, number]} */
            const t10 = [xB, yA, zs[rowA + i + 1]];
            /** @type {[number, number, number]} */
            const t11 = [xB, yB, zs[rowB + i + 1]];
            /** @type {[number, number, number]} */
            const t01 = [xA, yB, zs[rowB + i]];
            pushTri(out, t00, t10, t11);
            pushTri(out, t00, t11, t01);

            /** @type {[number, number, number]} */
            const b00 = [xA, yA, zBot];
            /** @type {[number, number, number]} */
            const b10 = [xB, yA, zBot];
            /** @type {[number, number, number]} */
            const b11 = [xB, yB, zBot];
            /** @type {[number, number, number]} */
            const b01 = [xA, yB, zBot];
            pushTri(out, b00, b01, b11);
            pushTri(out, b00, b11, b10);
        }
    }

    // South (-Y, j=0) & North (+Y, j=ny) perimeter walls
    const lastRow = ny * cols;
    for (let i = 0; i < nx; i++) {
        const xA = xs[i];
        const xB = xs[i + 1];
        // South (-Y)
        pushTri(out, [xA, y0, zBot], [xB, y0, zBot], [xB, y0, zs[i + 1]]);
        pushTri(out, [xA, y0, zBot], [xB, y0, zs[i + 1]], [xA, y0, zs[i]]);
        // North (+Y)
        pushTri(out, [xB, y1, zBot], [xA, y1, zBot], [xA, y1, zs[lastRow + i]]);
        pushTri(out, [xB, y1, zBot], [xA, y1, zs[lastRow + i]], [xB, y1, zs[lastRow + i + 1]]);
    }

    // West (-X, i=0) & East (+X, i=nx) perimeter walls
    for (let j = 0; j < ny; j++) {
        const yA = ys[j];
        const yB = ys[j + 1];
        const rowA = j * cols;
        const rowB = (j + 1) * cols;
        // West (-X)
        pushTri(out, [x0, yB, zBot], [x0, yA, zBot], [x0, yA, zs[rowA]]);
        pushTri(out, [x0, yB, zBot], [x0, yA, zs[rowA]], [x0, yB, zs[rowB]]);
        // East (+X)
        pushTri(out, [x1, yA, zBot], [x1, yB, zBot], [x1, yB, zs[rowB + nx]]);
        pushTri(out, [x1, yA, zBot], [x1, yB, zs[rowB + nx]], [x1, yA, zs[rowA + nx]]);
    }

    return maxZ;
}

/**
 * Emits a closed watertight circular polar heightfield disc with strictly outward-facing normals.
 * @param {number[]} out
 * @param {number} radius
 * @param {number} zBot
 * @param {number} nr Radial ring subdivisions
 * @param {number} nt Angular subdivisions
 * @param {(x: number, y: number, r: number, theta: number) => number} zTopFn
 * @returns {number} Maximum Z reached
 */
function addWatertightPolarPlate(out, radius, zBot, nr, nt, zTopFn) {
    if (radius <= 1 || nr < 2 || nt < 12) return zBot;
    const cosT = new Float64Array(nt);
    const sinT = new Float64Array(nt);
    for (let t = 0; t < nt; t++) {
        const a = (t / nt) * Math.PI * 2;
        cosT[t] = Math.cos(a);
        sinT[t] = Math.sin(a);
    }

    const zCenterRaw = zTopFn(0, 0, 0, 0);
    const zCenter = Number.isFinite(zCenterRaw) ? Math.max(zBot + 0.2, zCenterRaw) : zBot + 0.2;
    let maxZ = zCenter;

    // Store rings ri = 1..nr (index (ri - 1) * nt + t)
    const ringX = new Float64Array(nr * nt);
    const ringY = new Float64Array(nr * nt);
    const ringZ = new Float64Array(nr * nt);
    for (let ri = 1; ri <= nr; ri++) {
        const r = (ri / nr) * radius;
        const base = (ri - 1) * nt;
        for (let t = 0; t < nt; t++) {
            const x = r * cosT[t];
            const y = r * sinT[t];
            const a = (t / nt) * Math.PI * 2;
            const zRaw = zTopFn(x, y, r, a);
            const z = Number.isFinite(zRaw) ? Math.max(zBot + 0.2, zRaw) : zBot + 0.2;
            ringX[base + t] = x;
            ringY[base + t] = y;
            ringZ[base + t] = z;
            if (z > maxZ) maxZ = z;
        }
    }

    /** @type {[number, number, number]} */
    const topC = [0, 0, zCenter];
    /** @type {[number, number, number]} */
    const botC = [0, 0, zBot];

    // Innermost fan (center -> ri = 1)
    for (let t = 0; t < nt; t++) {
        const tn = (t + 1) % nt;
        /** @type {[number, number, number]} */
        const t0 = [ringX[t], ringY[t], ringZ[t]];
        /** @type {[number, number, number]} */
        const t1 = [ringX[tn], ringY[tn], ringZ[tn]];
        /** @type {[number, number, number]} */
        const b0 = [ringX[t], ringY[t], zBot];
        /** @type {[number, number, number]} */
        const b1 = [ringX[tn], ringY[tn], zBot];
        pushTri(out, topC, t0, t1);
        pushTri(out, botC, b1, b0);
    }

    // Concentric radial rings (ri = 1..nr-1 -> ri + 1)
    for (let ri = 1; ri < nr; ri++) {
        const baseA = (ri - 1) * nt;
        const baseB = ri * nt;
        for (let t = 0; t < nt; t++) {
            const tn = (t + 1) % nt;
            /** @type {[number, number, number]} */
            const tA0 = [ringX[baseA + t], ringY[baseA + t], ringZ[baseA + t]];
            /** @type {[number, number, number]} */
            const tB0 = [ringX[baseB + t], ringY[baseB + t], ringZ[baseB + t]];
            /** @type {[number, number, number]} */
            const tB1 = [ringX[baseB + tn], ringY[baseB + tn], ringZ[baseB + tn]];
            /** @type {[number, number, number]} */
            const tA1 = [ringX[baseA + tn], ringY[baseA + tn], ringZ[baseA + tn]];
            pushTri(out, tA0, tB0, tB1);
            pushTri(out, tA0, tB1, tA1);

            /** @type {[number, number, number]} */
            const bA0 = [ringX[baseA + t], ringY[baseA + t], zBot];
            /** @type {[number, number, number]} */
            const bB0 = [ringX[baseB + t], ringY[baseB + t], zBot];
            /** @type {[number, number, number]} */
            const bB1 = [ringX[baseB + tn], ringY[baseB + tn], zBot];
            /** @type {[number, number, number]} */
            const bA1 = [ringX[baseA + tn], ringY[baseA + tn], zBot];
            pushTri(out, bA0, bA1, bB1);
            pushTri(out, bA0, bB1, bB0);
        }
    }

    // Outer cylindrical perimeter wall (ri = nr)
    const outerBase = (nr - 1) * nt;
    for (let t = 0; t < nt; t++) {
        const tn = (t + 1) % nt;
        /** @type {[number, number, number]} */
        const b0 = [ringX[outerBase + t], ringY[outerBase + t], zBot];
        /** @type {[number, number, number]} */
        const b1 = [ringX[outerBase + tn], ringY[outerBase + tn], zBot];
        /** @type {[number, number, number]} */
        const t1 = [ringX[outerBase + tn], ringY[outerBase + tn], ringZ[outerBase + tn]];
        /** @type {[number, number, number]} */
        const t0 = [ringX[outerBase + t], ringY[outerBase + t], ringZ[outerBase + t]];
        pushTri(out, b0, b1, t1);
        pushTri(out, b0, t1, t0);
    }

    return maxZ;
}

/**
 * Adds a watertight solid box representing an element's embossed label on the baseplate front apron.
 * @param {number[]} out
 * @param {string} label
 * @param {number} startX
 * @param {number} baseY
 * @param {number} topZ
 * @param {number} maxWidthMm
 */
function addBaseplateLabel(out, label, startX, baseY, topZ, maxWidthMm) {
    const clean = label.toUpperCase().replace(/[^A-Z0-9:\- ]/g, '').slice(0, 28);
    if (!clean.length) return;
    const cellW = Math.max(0.4, Math.min(0.85, maxWidthMm / Math.max(1, clean.length * 4)));
    const cellH = cellW * 1.1;
    const embossH = 0.6;
    let cx = startX;
    for (let ci = 0; ci < clean.length; ci++) {
        const glyph = GLYPH_3X5[clean[ci]] || GLYPH_3X5[' '];
        for (let r = 0; r < 5; r++) {
            for (let c = 0; c < 3; c++) {
                if (glyph[r][c] === '1') {
                    const px = cx + c * cellW + cellW * 0.5;
                    const py = baseY + (4 - r) * cellH + cellH * 0.5;
                    addWatertightBox(out, px, py, topZ, cellW * 0.96, cellH * 0.96, embossH, 0);
                }
            }
        }
        cx += 4 * cellW;
    }
}

/**
 * Converts a Cantus point (+X East, +Y Up, -Z North) to Z-up mm print space.
 * @param {[number, number, number]} p
 * @param {number} s
 * @returns {[number, number, number]}
 */
const toMm = (p, s) => [p[0] * s, -p[2] * s, p[1] * s];

/**
 * Writes a strict IEEE-754 little-endian Binary STL buffer.
 * @param {Float32Array} tris
 * @param {string} headerText
 * @returns {Uint8Array}
 */
function writeBinarySTL(tris, headerText) {
    const triCount = Math.floor(tris.length / 9);
    const out = new Uint8Array(84 + triCount * 50);
    const headerBytes = new TextEncoder().encode(headerText.slice(0, 79));
    out.set(headerBytes, 0);
    const dv = new DataView(out.buffer);
    dv.setUint32(80, triCount, true);
    let off = 84;
    for (let i = 0; i < triCount; i++) {
        const b = i * 9;
        const ax = tris[b], ay = tris[b + 1], az = tris[b + 2];
        const bx = tris[b + 3], by = tris[b + 4], bz = tris[b + 5];
        const cx = tris[b + 6], cy = tris[b + 7], cz = tris[b + 8];
        const ux = bx - ax, uy = by - ay, uz = bz - az;
        const vx = cx - ax, vy = cy - ay, vz = cz - az;
        let nx = uy * vz - uz * vy;
        let ny = uz * vx - ux * vz;
        let nz = ux * vy - uy * vx;
        const len = Math.hypot(nx, ny, nz) || 1;
        nx /= len; ny /= len; nz /= len;
        dv.setFloat32(off, nx, true);
        dv.setFloat32(off + 4, ny, true);
        dv.setFloat32(off + 8, nz, true);
        dv.setFloat32(off + 12, ax, true);
        dv.setFloat32(off + 16, ay, true);
        dv.setFloat32(off + 20, az, true);
        dv.setFloat32(off + 24, bx, true);
        dv.setFloat32(off + 28, by, true);
        dv.setFloat32(off + 32, bz, true);
        dv.setFloat32(off + 36, cx, true);
        dv.setFloat32(off + 40, cy, true);
        dv.setFloat32(off + 44, cz, true);
        dv.setUint16(off + 48, 0, true);
        off += 50;
    }
    return out;
}

/**
 * Independent Binary STL parser for automated read-back verification.
 * @param {Uint8Array} bytes
 */
export function parseBinarySTL(bytes) {
    if (!(bytes instanceof Uint8Array) || bytes.byteLength < 84) {
        throw Error('parseBinarySTL: invalid STL buffer.');
    }
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const header = new TextDecoder().decode(bytes.subarray(0, 80)).replace(/\0+$/, '').trim();
    const triCount = dv.getUint32(80, true);
    const expectedLen = 84 + triCount * 50;
    if (bytes.byteLength !== expectedLen) {
        throw Error(`parseBinarySTL: expected ${expectedLen} bytes, got ${bytes.byteLength}.`);
    }
    const tris = new Float32Array(triCount * 9);
    let nanCount = 0;
    let degenerateCount = 0;
    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];
    let off = 84;
    for (let i = 0; i < triCount; i++) {
        const b = i * 9;
        for (let k = 0; k < 9; k++) {
            const v = dv.getFloat32(off + 12 + k * 4, true);
            tris[b + k] = v;
            if (!Number.isFinite(v)) nanCount++;
            else {
                const axis = k % 3;
                if (v < min[axis]) min[axis] = v;
                if (v > max[axis]) max[axis] = v;
            }
        }
        const ax = tris[b], ay = tris[b + 1], az = tris[b + 2];
        const bx = tris[b + 3], by = tris[b + 4], bz = tris[b + 5];
        const cx = tris[b + 6], cy = tris[b + 7], cz = tris[b + 8];
        const nx = (by - ay) * (cz - az) - (bz - az) * (cy - ay);
        const ny = (bz - az) * (cx - ax) - (bx - ax) * (cz - az);
        const nz = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
        if (Math.hypot(nx, ny, nz) <= DEGENERATE_AREA_EPS) degenerateCount++;
        off += 50;
    }
    return {
        header,
        triangleCount: triCount,
        nanCount,
        degenerateCount,
        signedVolumeMm3: computeSignedVolume(tris),
        bounds: { min, max },
    };
}

/**
 * Serializes one or more triangle mesh parts into Wavefront `.obj` format in millimetres.
 * Deduplicates vertices per part with 4-decimal rounding and uses 1-indexed global vertex references.
 * @param {Array<{ name: string, tris: Float32Array, offsetX?: number }>} parts
 * @param {{ title?: string, scale?: number }} [meta]
 * @returns {string}
 */
export function writeWavefrontOBJ(parts, meta = {}) {
    /** @type {string[]} */
    const lines = ['# Cantus 3D Print OBJ (millimeters)'];
    if (meta.title) lines.push(`# Title: ${String(meta.title).replace(/[\r\n]+/g, ' ')}`);
    if (Number.isFinite(meta.scale)) lines.push(`# Scale: 1:${meta.scale}`);

    let globalVertOffset = 0;
    for (const part of parts || []) {
        if (!part || !(part.tris instanceof Float32Array) || part.tris.length < 9) continue;
        const offsetX = Number.isFinite(part.offsetX) ? Number(part.offsetX) : 0;
        const safeName = String(part.name || 'part').replace(/[^A-Za-z0-9._-]+/g, '_');
        lines.push(`o ${safeName}`);

        /** @type {Map<number, Map<number, number>>} */
        const vertBuckets = new Map();
        /** @type {string[]} */
        const faces = [];
        const tris = part.tris;
        const BIAS = 8388608; // 2^23
        const STRIDE = 16777216; // 2^24

        /** @param {number} x @param {number} y @param {number} z */
        const addVert = (x, y, z) => {
            const xOff = x + offsetX;
            const ix = Math.round(xOff * 10000);
            const iy = Math.round(y * 10000);
            const iz = Math.round(z * 10000);
            const xy = (ix + BIAS) * STRIDE + (iy + BIAS);
            let bucket = vertBuckets.get(xy);
            if (bucket) {
                const existing = bucket.get(iz);
                if (existing !== undefined) return existing;
            } else {
                bucket = new Map();
                vertBuckets.set(xy, bucket);
            }
            const nextId = globalVertOffset + (++partVertCount);
            bucket.set(iz, nextId);
            lines.push(`v ${xOff.toFixed(4)} ${y.toFixed(4)} ${z.toFixed(4)}`);
            return nextId;
        };
        let partVertCount = 0;

        for (let i = 0; i + 8 < tris.length; i += 9) {
            const v1 = addVert(tris[i], tris[i + 1], tris[i + 2]);
            const v2 = addVert(tris[i + 3], tris[i + 4], tris[i + 5]);
            const v3 = addVert(tris[i + 6], tris[i + 7], tris[i + 8]);
            if (v1 !== v2 && v2 !== v3 && v3 !== v1) {
                faces.push(`f ${v1} ${v2} ${v3}`);
            }
        }
        for (let i = 0; i < faces.length; i++) lines.push(faces[i]);
        globalVertOffset += partVertCount;
    }

    return `${lines.join('\n')}\n`;
}

/**
 * Serializes one indexed triangle mesh resource for 3MF Core XML.
 * @param {number} id
 * @param {string} name
 * @param {Float32Array} tris
 * @param {number} offsetX
 */
function build3MFObjectXml(id, name, tris, offsetX = 0) {
    /** @type {Map<number, Map<number, number>>} */
    const vertBuckets = new Map();
    /** @type {string[]} */
    const verts = [];
    /** @type {string[]} */
    const faces = [];
    const BIAS = 8388608;
    const STRIDE = 16777216;

    const addVert = (x, y, z) => {
        const xOff = x + offsetX;
        const ix = Math.round(xOff * 10000);
        const iy = Math.round(y * 10000);
        const iz = Math.round(z * 10000);
        const xy = (ix + BIAS) * STRIDE + (iy + BIAS);
        let bucket = vertBuckets.get(xy);
        if (bucket) {
            const existing = bucket.get(iz);
            if (existing !== undefined) return existing;
        } else {
            bucket = new Map();
            vertBuckets.set(xy, bucket);
        }
        const idx = verts.length;
        bucket.set(iz, idx);
        verts.push(`<vertex x="${Number(xOff.toFixed(4))}" y="${Number(y.toFixed(4))}" z="${Number(z.toFixed(4))}"/>`);
        return idx;
    };

    for (let i = 0; i + 8 < tris.length; i += 9) {
        const v1 = addVert(tris[i], tris[i + 1], tris[i + 2]);
        const v2 = addVert(tris[i + 3], tris[i + 4], tris[i + 5]);
        const v3 = addVert(tris[i + 6], tris[i + 7], tris[i + 8]);
        if (v1 !== v2 && v2 !== v3 && v3 !== v1) {
            faces.push(`<triangle v1="${v1}" v2="${v2}" v3="${v3}"/>`);
        }
    }

    return [
        `<object id="${id}" type="model" name="${escapeXml(name)}">`,
        '<mesh>',
        `<vertices>${verts.join('')}</vertices>`,
        `<triangles>${faces.join('')}</triangles>`,
        '</mesh>',
        '</object>',
    ].join('');
}

/**
 * Packages one or more mesh parts into a valid OPC `.3mf` ZIP archive.
 * @param {Array<{ name: string, tris: Float32Array, offsetX?: number }>} parts
 * @param {{ title: string, scale?: number, designer?: string }} meta
 * @returns {Uint8Array}
 */
function build3MFArchiveFromParts(parts, meta) {
    const contentTypes =
        '<?xml version="1.0" encoding="UTF-8"?>' +
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
        '<Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/>' +
        '</Types>';

    const rels =
        '<?xml version="1.0" encoding="UTF-8"?>' +
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/>' +
        '</Relationships>';

    /** @type {string[]} */
    const objects = [];
    /** @type {string[]} */
    const buildItems = [];
    let nextId = 1;
    for (const part of parts) {
        if (!part || !(part.tris instanceof Float32Array) || part.tris.length < 9) continue;
        objects.push(build3MFObjectXml(nextId, part.name, part.tris, part.offsetX || 0));
        buildItems.push(`<item objectid="${nextId}"/>`);
        nextId++;
    }

    const scaleMeta = Number.isFinite(meta.scale) ? `<metadata name="Scale">1:${meta.scale}</metadata>` : '';
    const designer = escapeXml(meta.designer || 'Cantus Physical Study Model Exporter');

    const modelXml =
        '<?xml version="1.0" encoding="UTF-8"?>' +
        '<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">' +
        `<metadata name="Title">${escapeXml(meta.title)}</metadata>` +
        scaleMeta +
        `<metadata name="Designer">${designer}</metadata>` +
        `<resources>${objects.join('')}</resources>` +
        `<build>${buildItems.join('')}</build>` +
        '</model>';

    return zipSync(
        {
            '[Content_Types].xml': strToU8(contentTypes),
            '_rels/.rels': strToU8(rels),
            '3D/3dmodel.model': strToU8(modelXml),
        },
        { level: 1 },
    );
}

/**
 * Generates a laser-cut contour/elevation SVG nested cleanly inside 600x300 mm bounds
 * for 2 mm basswood / museum board (#ff0000 cut / #0000ff score hairlines).
 * @param {any} model
 * @param {number} scale
 * @param {{ minX: number, maxX: number, minY: number, maxY: number, maxZ: number }} boundsMm
 */
function buildLaserCutSVG(model, scale, boundsMm) {
    const pad = 10;
    const rawW = Math.max(20, boundsMm.maxX - boundsMm.minX);
    const rawH = Math.max(20, boundsMm.maxY - boundsMm.minY);
    const rawZ = Math.max(10, boundsMm.maxZ);
    // Keep all nested panels strictly inside 600x300 mm sheet bounds even for very large buildings
    const fitW = (LASER_SHEET_W_MM - pad * 4) / (rawW * 2.15 + 10);
    const fitH = (LASER_SHEET_H_MM - pad * 3.5) / (rawH + rawZ + 18);
    const sheetFactor = Math.min(1, fitW, fitH);
    const effScale = (1000 / scale) * sheetFactor;

    const mapX = (xM, originX) => originX + (xM - boundsMm.minX / (1000 / scale)) * effScale;
    const mapY = (zM, originY) => originY + (boundsMm.maxY / (1000 / scale) - (-zM)) * effScale;

    const planW = rawW * sheetFactor;
    const planH = rawH * sheetFactor;
    const elevH = rawZ * sheetFactor;

    const planOx = pad;
    const planOy = pad + 8;
    const roofOx = planOx + planW + pad;
    const roofOy = planOy;
    const elevOx = pad;
    const elevOy = Math.min(LASER_SHEET_H_MM - pad - elevH, planOy + planH + pad);

    const cutStyle = 'fill="none" stroke="#ff0000" stroke-width="0.1mm"';
    const scoreStyle = 'fill="none" stroke="#0000ff" stroke-width="0.1mm"';

    /** @type {string[]} */
    const cutEls = [];
    /** @type {string[]} */
    const scoreEls = [];

    // Outer baseplate cut & alignment score
    cutEls.push(`<rect x="${fmtSvg(planOx)}" y="${fmtSvg(planOy)}" width="${fmtSvg(planW)}" height="${fmtSvg(planH)}"/>`);
    cutEls.push(`<rect x="${fmtSvg(roofOx)}" y="${fmtSvg(roofOy)}" width="${fmtSvg(planW)}" height="${fmtSvg(planH)}"/>`);
    // South elevation outer cut frame
    cutEls.push(`<rect x="${fmtSvg(elevOx)}" y="${fmtSvg(elevOy)}" width="${fmtSvg(planW)}" height="${fmtSvg(elevH)}"/>`);

    // Rooms scored on baseplate & roof-lid
    for (const room of model.rooms || []) {
        if (!Array.isArray(room.polygonXZ) || room.polygonXZ.length < 3) continue;
        const ptsBase = room.polygonXZ
            .map(([x, z]) => `${fmtSvg(mapX(x, planOx))},${fmtSvg(mapY(z, planOy))}`)
            .join(' ');
        const ptsRoof = room.polygonXZ
            .map(([x, z]) => `${fmtSvg(mapX(x, roofOx))},${fmtSvg(mapY(z, roofOy))}`)
            .join(' ');
        scoreEls.push(`<polygon points="${ptsBase}"/>`);
        scoreEls.push(`<polygon points="${ptsRoof}"/>`);
    }

    // Walls / structural cutouts on plan and elevation outlines
    for (const el of model.elements || []) {
        const isRoof = el.kind === 'roof' || el.kind === 'lantern';
        const low = el.bounds?.low;
        const high = el.bounds?.high;
        if (!Array.isArray(low) || !Array.isArray(high)) continue;
        const x0 = mapX(low[0], isRoof ? roofOx : planOx);
        const x1 = mapX(high[0], isRoof ? roofOx : planOx);
        const y0 = mapY(high[2], isRoof ? roofOy : planOy);
        const y1 = mapY(low[2], isRoof ? roofOy : planOy);
        const w = Math.max(0.2, Math.abs(x1 - x0));
        const h = Math.max(0.2, Math.abs(y1 - y0));
        if (el.kind === 'wall' || el.kind === 'pier' || el.kind === 'column' || el.kind === 'retaining-wall') {
            cutEls.push(`<rect x="${fmtSvg(Math.min(x0, x1))}" y="${fmtSvg(Math.min(y0, y1))}" width="${fmtSvg(w)}" height="${fmtSvg(h)}"/>`);
        } else if (isRoof) {
            scoreEls.push(`<rect x="${fmtSvg(Math.min(x0, x1))}" y="${fmtSvg(Math.min(y0, y1))}" width="${fmtSvg(w)}" height="${fmtSvg(h)}"/>`);
        }
        // Elevation profile lines
        if (el.kind === 'wall' || el.kind === 'roof' || el.kind === 'lantern' || el.kind === 'pier') {
            const ex0 = mapX(low[0], elevOx);
            const ex1 = mapX(high[0], elevOx);
            const eyTop = elevOy + elevH - Math.max(0, high[1]) * effScale;
            const eyBot = elevOy + elevH - Math.max(0, low[1]) * effScale;
            const ew = Math.max(0.2, Math.abs(ex1 - ex0));
            const eh = Math.max(0.2, Math.abs(eyBot - eyTop));
            scoreEls.push(`<rect x="${fmtSvg(Math.min(ex0, ex1))}" y="${fmtSvg(Math.min(eyTop, eyBot))}" width="${fmtSvg(ew)}" height="${fmtSvg(eh)}"/>`);
        }
    }

    const title = escapeXml(String(model.title || model.proposalId || 'Cantus'));
    const sheetNote = sheetFactor < 0.999 ? ` (sheet-fitted ${Math.round(sheetFactor * 100)}%)` : '';
    return [
        '<?xml version="1.0" encoding="UTF-8"?>',
        `<svg xmlns="http://www.w3.org/2000/svg" width="${LASER_SHEET_W_MM}mm" height="${LASER_SHEET_H_MM}mm" viewBox="0 0 ${LASER_SHEET_W_MM} ${LASER_SHEET_H_MM}">`,
        `  <title>${title} — Laser Study Sheet 1:${scale}</title>`,
        '  <desc>2 mm basswood / museum board. Red #ff0000 = cut (0.1mm), Blue #0000ff = score (0.1mm).</desc>',
        `  <g id="score-etch" ${scoreStyle}>`,
        `    <text x="${pad}" y="7" font-family="sans-serif" font-size="4" fill="#0000ff" stroke="none">${title} · 1:${scale} · 2mm basswood/museum board${sheetNote}</text>`,
        `    <text x="${fmtSvg(planOx)}" y="${fmtSvg(planOy - 1.5)}" font-family="sans-serif" font-size="3" fill="#0000ff" stroke="none">BASE &amp; PLAN</text>`,
        `    <text x="${fmtSvg(roofOx)}" y="${fmtSvg(roofOy - 1.5)}" font-family="sans-serif" font-size="3" fill="#0000ff" stroke="none">ROOF LID</text>`,
        `    <text x="${fmtSvg(elevOx)}" y="${fmtSvg(elevOy - 1.5)}" font-family="sans-serif" font-size="3" fill="#0000ff" stroke="none">SOUTH ELEVATION</text>`,
        ...scoreEls.map((e) => `    ${e}`),
        '  </g>',
        `  <g id="cut-paths" ${cutStyle}>`,
        ...cutEls.map((e) => `    ${e}`),
        '  </g>',
        '</svg>',
    ].join('\n');
}

/**
 * Estimates printable building extents in metres (excluding glazing, foliage, and earth-mass).
 * @param {any} model
 * @returns {{ spanX: number, spanY: number, spanZ: number }}
 */
function estimatePrintableSpanMetres(model) {
    let minX = Infinity, maxX = -Infinity;
    let minY = Infinity, maxY = -Infinity;
    let minZ = Infinity, maxZ = -Infinity;

    const expand = (x0, x1, y0, y1, z0, z1) => {
        if (x0 < minX) minX = x0;
        if (x1 > maxX) maxX = x1;
        if (y0 < minY) minY = y0;
        if (y1 > maxY) maxY = y1;
        if (z0 < minZ) minZ = z0;
        if (z1 > maxZ) maxZ = z1;
    };

    for (const el of model?.elements || []) {
        if (!el || el.kind === 'glazing' || el.kind === 'foliage' || el.kind === 'earth-mass') continue;
        const sol = el.solid || {};
        if (el.bounds?.low && el.bounds?.high) {
            const lo = el.bounds.low;
            const hi = el.bounds.high;
            expand(
                Math.min(lo[0], hi[0]), Math.max(lo[0], hi[0]),
                Math.min(lo[1], hi[1]), Math.max(lo[1], hi[1]),
                Math.min(lo[2], hi[2]), Math.max(lo[2], hi[2]),
            );
        } else if (Array.isArray(sol.origin) && Array.isArray(sol.size)) {
            const hx = Math.abs(Number(sol.size[0]) || 0) * 0.5;
            const hy = Math.abs(Number(sol.size[1]) || 0);
            const hz = Math.abs(Number(sol.size[2]) || 0) * 0.5;
            expand(
                sol.origin[0] - hx, sol.origin[0] + hx,
                sol.origin[1], sol.origin[1] + hy,
                sol.origin[2] - hz, sol.origin[2] + hz,
            );
        }
    }

    if (!Number.isFinite(minX) && model?.bounds?.low && model?.bounds?.high) {
        const lo = model.bounds.low;
        const hi = model.bounds.high;
        expand(lo[0], hi[0], lo[1], hi[1], lo[2], hi[2]);
    }

    if (!Number.isFinite(minX)) {
        return { spanX: 10, spanY: 5, spanZ: 10 };
    }
    return {
        spanX: Math.max(0.5, maxX - minX),
        spanY: Math.max(0.5, maxY - minY),
        spanZ: Math.max(0.5, maxZ - minZ),
    };
}

/**
 * Resolves the effective integer print scale (e.g. 100 for 1:100).
 * When `options.scale === 'auto'`, picks the largest clean scale (smallest denominator)
 * whose printed footprint fits `bedXMm - 20` x `bedYMm - 20` x `bedZMm - 15` for the chosen printer.
 * @param {any} model
 * @param {{ scale?: 'auto' | number, printerId?: string, mode?: 'sectional' | 'single-piece' }} [options]
 * @returns {number}
 */
export function resolvePrintScale(model, options = {}) {
    if (typeof options.scale === 'number' && Number.isFinite(options.scale) && options.scale > 0) {
        return Math.max(10, Math.round(options.scale));
    }
    if (options.scale !== 'auto') {
        return 100;
    }

    const printer = resolvePrinterPreset(options.printerId);
    const { spanX, spanY, spanZ } = estimatePrintableSpanMetres(model);
    const usableX = Math.max(40, printer.bedXMm - 20);
    const usableY = Math.max(40, printer.bedYMm - 20);
    const usableZ = Math.max(30, printer.bedZMm - 15);

    const baseExtraX = BASEPLATE_MARGIN_MM * 2;       // 10 mm
    const baseExtraY = BASEPLATE_MARGIN_MM * 2 + 5.0; // 15 mm (includes front label apron)
    const baseExtraZ = BASEPLATE_THICKNESS_MM + 2.0;  // baseplate + pin clearance

    const availX_A = Math.max(15, usableX - baseExtraX);
    const availY_A = Math.max(15, usableY - baseExtraY);
    const scaleA = Math.max((spanX * 1000) / availX_A, (spanZ * 1000) / availY_A);

    // 90-degree rotated fit on build plate
    const availX_B = Math.max(15, usableX - baseExtraY);
    const availY_B = Math.max(15, usableY - baseExtraX);
    const scaleB = Math.max((spanZ * 1000) / availX_B, (spanX * 1000) / availY_B);

    const scaleZ = (spanY * 1000) / Math.max(15, usableZ - baseExtraZ);
    const rawScale = Math.max(25, Math.min(scaleA, scaleB), scaleZ);

    // Round up to a clean architectural scale step (nearest 5 up to 100, else nearest 10)
    return rawScale <= 100 ? Math.ceil(rawScale / 5) * 5 : Math.ceil(rawScale / 10) * 10;
}

/**
 * Extracts wall bounds in model metres from an element's solid or bounds.
 * @param {any} el
 * @returns {{ low: [number, number, number], high: [number, number, number], rotZ: number } | null}
 */
function extractWallBoundsMetres(el) {
    const sol = el?.solid || {};
    const rotZ = Number.isFinite(sol.rotationY) ? Number(sol.rotationY) : 0;
    if (Array.isArray(sol.origin) && Array.isArray(sol.size)) {
        const ox = Number(sol.origin[0]), oy = Number(sol.origin[1]), oz = Number(sol.origin[2]);
        const sx = Math.abs(Number(sol.size[0])), sy = Math.abs(Number(sol.size[1])), sz = Math.abs(Number(sol.size[2]));
        if (
            Number.isFinite(ox) && Number.isFinite(oy) && Number.isFinite(oz) &&
            Number.isFinite(sx) && Number.isFinite(sy) && Number.isFinite(sz)
        ) {
            return {
                low: [ox - sx * 0.5, oy, oz - sz * 0.5],
                high: [ox + sx * 0.5, oy + sy, oz + sz * 0.5],
                rotZ,
            };
        }
    }
    if (el?.bounds?.low && el?.bounds?.high) {
        const lo = el.bounds.low;
        const hi = el.bounds.high;
        return {
            low: [Math.min(lo[0], hi[0]), Math.min(lo[1], hi[1]), Math.min(lo[2], hi[2])],
            high: [Math.max(lo[0], hi[0]), Math.max(lo[1], hi[1]), Math.max(lo[2], hi[2])],
            rotZ,
        };
    }
    return null;
}

/**
 * Axis-aligned opening subtraction for printable walls.
 * Emits watertight piers, sills, and lintels through `addWatertightBox` so doorways,
 * windows, colonnade bays, and clerestories are truly carved instead of filled solid.
 * @param {number[]} target
 * @param {any} el
 * @param {{ low: [number, number, number], high: [number, number, number], rotZ: number }} wall
 * @param {any[]} openings
 * @param {number} s Metres-to-mm scale factor (1000 / scale)
 * @param {number} minWallMm
 * @param {(cx: number, cy: number, z0: number, dx: number, dy: number, dz: number) => void} onEmitBox
 * @returns {{ carved: boolean, carvedCount: number }}
 */
function emitCarvedPrintableWall(target, el, wall, openings, s, minWallMm, onEmitBox) {
    if (!openings || openings.length === 0) return { carved: false, carvedCount: 0 };
    const absRot = Math.abs(wall.rotZ);
    const isAxisAligned = absRot < 0.05 || Math.abs(absRot - Math.PI) < 0.05;
    if (!isAxisAligned) return { carved: false, carvedCount: 0 };

    const lenX = wall.high[0] - wall.low[0];
    const lenZ = wall.high[2] - wall.low[2];
    const wallLowY = wall.low[1];
    const wallHighY = wall.high[1];
    if (wallHighY - wallLowY <= 0.04) return { carved: false, carvedCount: 0 };

    const alongX = lenX >= lenZ;
    const wallMinA = alongX ? wall.low[0] : wall.low[2];
    const wallMaxA = alongX ? wall.high[0] : wall.high[2];
    const wallThickMin = alongX ? wall.low[2] : wall.low[0];
    const wallThickMax = alongX ? wall.high[2] : wall.high[0];
    const wallThickCenter = (wallThickMin + wallThickMax) * 0.5;
    const wallThickM = Math.max(0.02, wallThickMax - wallThickMin);

    /** @type {Array<{ a0: number, a1: number, y0: number, y1: number }>} */
    const cuts = [];

    for (const op of openings) {
        if (!op || typeof op !== 'object') continue;
        if (op.kind === 'sky-cut') continue;
        const hasNormal = Array.isArray(op.normal) && op.normal.length >= 3 &&
            Number.isFinite(op.normal[0]) && Number.isFinite(op.normal[1]) && Number.isFinite(op.normal[2]);
        if (hasNormal && Math.abs(op.normal[1]) > 0.85) continue;

        const isDirectHost = Boolean(el.id && (op.hostElementId === el.id || op.elementId === el.id));
        if (hasNormal && !isDirectHost) {
            const hLen = Math.hypot(op.normal[0], op.normal[2]);
            if (hLen > 0.5) {
                const faceDot = alongX ? Math.abs(op.normal[2]) / hLen : Math.abs(op.normal[0]) / hLen;
                if (faceDot < 0.35) continue;
            }
        }

        let rawA0 = NaN, rawA1 = NaN, opY0 = NaN, opY1 = NaN;
        let thinMatches = false;
        const thinTol = wallThickM + 0.35;

        if (op.bounds?.low && op.bounds?.high) {
            const lo = op.bounds.low;
            const hi = op.bounds.high;
            rawA0 = alongX ? Math.min(lo[0], hi[0]) : Math.min(lo[2], hi[2]);
            rawA1 = alongX ? Math.max(lo[0], hi[0]) : Math.max(lo[2], hi[2]);
            opY0 = Math.min(lo[1], hi[1]);
            opY1 = Math.max(lo[1], hi[1]);
            const opThickMin = alongX ? Math.min(lo[2], hi[2]) : Math.min(lo[0], hi[0]);
            const opThickMax = alongX ? Math.max(lo[2], hi[2]) : Math.max(lo[0], hi[0]);
            thinMatches = opThickMax >= wallThickMin - thinTol && opThickMin <= wallThickMax + thinTol;
        } else if (
            Array.isArray(op.center) && op.center.length >= 3 &&
            Number.isFinite(op.center[0]) && Number.isFinite(op.center[1]) && Number.isFinite(op.center[2]) &&
            Number(op.width) > 0.05 && Number(op.height) > 0.05
        ) {
            const opA = alongX ? Number(op.center[0]) : Number(op.center[2]);
            const opThick = alongX ? Number(op.center[2]) : Number(op.center[0]);
            const halfW = Number(op.width) * 0.5;
            rawA0 = opA - halfW;
            rawA1 = opA + halfW;
            opY0 = Number.isFinite(op.sillY) ? Number(op.sillY) : Number(op.center[1]) - Number(op.height) * 0.5;
            opY1 = opY0 + Number(op.height);
            thinMatches = Math.abs(opThick - wallThickCenter) <= thinTol;
        } else {
            continue;
        }

        if (!thinMatches) continue;
        const a0 = Math.max(wallMinA, rawA0);
        const a1 = Math.min(wallMaxA, rawA1);
        const y0 = Math.max(wallLowY, opY0);
        const y1 = Math.min(wallHighY, opY1);
        if ((a1 - a0) * s < 0.8) continue; // skip openings narrower than 0.8 mm at print scale
        if ((y1 - y0) * s < 0.8) continue;
        if (y1 <= wallLowY + 0.02 || y0 >= wallHighY - 0.02) continue;

        cuts.push({ a0, a1, y0, y1 });
    }

    if (cuts.length === 0) return { carved: false, carvedCount: 0 };

    cuts.sort((u, v) => u.a0 - v.a0);
    const thickMm = Math.max(minWallMm, wallThickM * s);
    const wallSpanMm = (wallMaxA - wallMinA) * s;
    const wallHeightMm = (wallHighY - wallLowY) * s;

    /**
     * Emits a watertight wall segment clamped to >= minWallMm while anchored cleanly inside the wall envelope.
     * @param {number} segA0
     * @param {number} segA1
     * @param {number} segY0
     * @param {number} segY1
     * @param {'left' | 'right' | 'center'} anchorA
     * @param {'bottom' | 'top' | 'center'} anchorY
     */
    const emitSegment = (segA0, segA1, segY0, segY1, anchorA, anchorY) => {
        const rawSpanMm = (segA1 - segA0) * s;
        const rawHeightMm = (segY1 - segY0) * s;
        if (rawSpanMm <= 0.05 || rawHeightMm <= 0.05) return;

        const spanMm = Math.min(Math.max(minWallMm, wallSpanMm), Math.max(minWallMm, rawSpanMm));
        const heightMm = Math.min(Math.max(minWallMm, wallHeightMm), Math.max(minWallMm, rawHeightMm));

        let midA = (segA0 + segA1) * 0.5;
        if (spanMm > rawSpanMm) {
            const halfSpanM = (spanMm * 0.5) / s;
            if (anchorA === 'left') midA = segA0 + halfSpanM;
            else if (anchorA === 'right') midA = segA1 - halfSpanM;
        }

        let z0Mm = segY0 * s;
        if (heightMm > rawHeightMm) {
            if (anchorY === 'top') z0Mm = segY1 * s - heightMm;
            else if (anchorY === 'bottom') z0Mm = segY0 * s;
        }

        const cx = alongX ? midA * s : wallThickCenter * s;
        const cy = alongX ? -wallThickCenter * s : -midA * s;
        const dx = alongX ? spanMm : thickMm;
        const dy = alongX ? thickMm : spanMm;

        addWatertightBox(target, cx, cy, z0Mm, dx, dy, heightMm, 0);
        onEmitBox(cx, cy, z0Mm, dx, dy, heightMm);
    };

    let cursor = wallMinA;
    let carvedCount = 0;

    for (const cut of cuts) {
        const segA0 = Math.max(cursor, cut.a0);
        if (cut.a1 <= segA0 + 1e-4 || (cut.a1 - segA0) * s < 0.8) continue;

        // Pier to the left / between previous opening and this opening
        if (segA0 > cursor + 0.02) {
            const anchorA = Math.abs(cursor - wallMinA) < 1e-4 ? 'left' : 'center';
            emitSegment(cursor, segA0, wallLowY, wallHighY, anchorA, 'bottom');
        }

        // Sill below opening
        if (cut.y0 > wallLowY + 0.05) {
            emitSegment(segA0, cut.a1, wallLowY, cut.y0, 'center', 'bottom');
        }

        // Lintel above opening
        if (cut.y1 < wallHighY - 0.05) {
            emitSegment(segA0, cut.a1, cut.y1, wallHighY, 'center', 'top');
        }

        cursor = Math.max(cursor, cut.a1);
        carvedCount++;
    }

    if (carvedCount === 0) return { carved: false, carvedCount: 0 };

    // Remaining pier to the right of the last opening
    if (wallMaxA > cursor + 0.02) {
        emitSegment(cursor, wallMaxA, wallLowY, wallHighY, 'right', 'bottom');
    }

    return { carved: true, carvedCount };
}

/**
 * Selects up to 4 well-spaced snap-fit registration pin XY positions inside the roof seam footprint.
 * @param {Array<{ cx: number, cy: number, topZ: number }>} wallTops
 * @param {{ minX: number, maxX: number, minY: number, maxY: number }} roofXY
 * @param {{ minX: number, maxX: number, minY: number, maxY: number }} bodyXY
 * @param {number} roofOrigMinZ
 * @returns {[number, number][]}
 */
function selectRegistrationPinPoints(wallTops, roofXY, bodyXY, roofOrigMinZ) {
    const rW = roofXY.maxX - roofXY.minX;
    const rD = roofXY.maxY - roofXY.minY;
    if (rW < 10 || rD < 10) return [];

    const insetX = Math.min(rW * 0.22, Math.max(3.5, rW * 0.12));
    const insetY = Math.min(rD * 0.22, Math.max(3.5, rD * 0.12));

    const clampX = (x) => Math.max(bodyXY.minX + 2.5, Math.min(bodyXY.maxX - 2.5, x));
    const clampY = (y) => Math.max(bodyXY.minY + 2.5, Math.min(bodyXY.maxY - 2.5, y));

    /** @type {[number, number][]} */
    const targetCorners = [
        [clampX(roofXY.minX + insetX), clampY(roofXY.minY + insetY)],
        [clampX(roofXY.maxX - insetX), clampY(roofXY.minY + insetY)],
        [clampX(roofXY.maxX - insetX), clampY(roofXY.maxY - insetY)],
        [clampX(roofXY.minX + insetX), clampY(roofXY.maxY - insetY)],
    ];

    const seamCandidates = wallTops.filter(
        (w) =>
            Math.abs(w.topZ - roofOrigMinZ) <= 3.5 &&
            w.cx >= roofXY.minX + 2.0 && w.cx <= roofXY.maxX - 2.0 &&
            w.cy >= roofXY.minY + 2.0 && w.cy <= roofXY.maxY - 2.0,
    );

    const maxSnapDist = Math.max(12, Math.min(rW, rD) * 0.28);
    /** @type {[number, number][]} */
    const chosen = [];

    for (const [tx, ty] of targetCorners) {
        let bestX = tx;
        let bestY = ty;
        let bestDist = maxSnapDist;
        for (const c of seamCandidates) {
            const d = Math.hypot(c.cx - tx, c.cy - ty);
            if (d < bestDist) {
                const tooClose = chosen.some(([px, py]) => Math.hypot(px - c.cx, py - c.cy) < 6.0);
                if (!tooClose) {
                    bestDist = d;
                    bestX = c.cx;
                    bestY = c.cy;
                }
            }
        }
        if (!chosen.some(([px, py]) => Math.hypot(px - bestX, py - bestY) < 6.0)) {
            chosen.push([bestX, bestY]);
        }
    }

    return chosen;
}

/**
 * Computes triangle bounds (`minX, maxX, minY, maxY, minZ, maxZ`) for a flat triangle buffer.
 * @param {Float32Array | number[]} tris
 */
function computeTriBounds(tris) {
    let minX = Infinity, maxX = -Infinity;
    let minY = Infinity, maxY = -Infinity;
    let minZ = Infinity, maxZ = -Infinity;
    for (let i = 0; i + 2 < tris.length; i += 3) {
        const x = tris[i], y = tris[i + 1], z = tris[i + 2];
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
        if (z < minZ) minZ = z;
        if (z > maxZ) maxZ = z;
    }
    return { minX, maxX, minY, maxY, minZ, maxZ };
}

const DEFAULT_MAX_VOXELS = 150_000;
const THIN_MAX_VOXELS = 2_600_000;

/**
 * Exact squared Euclidean distance from point P to triangle ABC (Ericson §5.1.5).
 * @param {number} px @param {number} py @param {number} pz
 * @param {number} ax @param {number} ay @param {number} az
 * @param {number} bx @param {number} by @param {number} bz
 * @param {number} cx @param {number} cy @param {number} cz
 */
function distSqPointToTri(px, py, pz, ax, ay, az, bx, by, bz, cx, cy, cz) {
    const abx = bx - ax, aby = by - ay, abz = bz - az;
    const acx = cx - ax, acy = cy - ay, acz = cz - az;
    const apx = px - ax, apy = py - ay, apz = pz - az;
    const d1 = abx * apx + aby * apy + abz * apz;
    const d2 = acx * apx + acy * apy + acz * apz;
    if (d1 <= 0 && d2 <= 0) return apx * apx + apy * apy + apz * apz;

    const bpx = px - bx, bpy = py - by, bpz = pz - bz;
    const d3 = abx * bpx + aby * bpy + abz * bpz;
    const d4 = acx * bpx + acy * bpy + acz * bpz;
    if (d3 >= 0 && d4 <= d3) return bpx * bpx + bpy * bpy + bpz * bpz;

    const vc = d1 * d4 - d3 * d2;
    if (vc <= 0 && d1 >= 0 && d3 <= 0) {
        const v = d1 / (d1 - d3);
        const dx = px - (ax + v * abx), dy = py - (ay + v * aby), dz = pz - (az + v * abz);
        return dx * dx + dy * dy + dz * dz;
    }

    const cpx = px - cx, cpy = py - cy, cpz = pz - cz;
    const d5 = abx * cpx + aby * cpy + abz * cpz;
    const d6 = acx * cpx + acy * cpy + acz * cpz;
    if (d6 >= 0 && d5 <= d6) return cpx * cpx + cpy * cpy + cpz * cpz;

    const vb = d5 * d2 - d1 * d6;
    if (vb <= 0 && d2 >= 0 && d6 <= 0) {
        const w = d2 / (d2 - d6);
        const dx = px - (ax + w * acx), dy = py - (ay + w * acy), dz = pz - (az + w * acz);
        return dx * dx + dy * dy + dz * dz;
    }

    const va = d3 * d6 - d5 * d4;
    if (va <= 0 && (d4 - d3) >= 0 && (d5 - d6) >= 0) {
        const w = (d4 - d3) / ((d4 - d3) + (d5 - d6));
        const dx = px - (bx + w * (cx - bx)), dy = py - (by + w * (cy - by)), dz = pz - (bz + w * (cz - bz));
        return dx * dx + dy * dy + dz * dz;
    }

    const denom = 1 / (va + vb + vc);
    const v = vb * denom;
    const w = vc * denom;
    const dx = px - (ax + abx * v + acx * w);
    const dy = py - (ay + aby * v + acy * w);
    const dz = pz - (az + abz * v + acz * w);
    return dx * dx + dy * dy + dz * dz;
}

/**
 * Creates a cubic 3D binary occupancy grid with guaranteed 1-voxel air padding on all 6 sides.
 * @param {number} minX @param {number} maxX
 * @param {number} minY @param {number} maxY
 * @param {number} minZ @param {number} maxZ
 * @param {number} h Cubic voxel edge length (mm)
 */
function createVoxelGrid(minX, maxX, minY, maxY, minZ, maxZ, h) {
    const ox = minX - h;
    const oy = minY - h;
    const oz = minZ - h;
    const nx = Math.max(4, Math.ceil((maxX - minX) / h) + 3);
    const ny = Math.max(4, Math.ceil((maxY - minY) / h) + 3);
    const nz = Math.max(4, Math.ceil((maxZ - minZ) / h) + 3);
    return {
        ox, oy, oz, h, nx, ny, nz,
        strideZ: nx * ny,
        data: new Uint8Array(nx * ny * nz),
    };
}

/** @param {ReturnType<typeof createVoxelGrid>} g @param {number} vMin @param {number} vMax @param {number} o @param {number} n */
function voxelIndexRange(g, vMin, vMax, o, n) {
    const i0 = Math.max(1, Math.floor((vMin - o) / g.h));
    const i1 = Math.min(n - 2, Math.floor((vMax - o) / g.h));
    return [i0, i1];
}

/** @param {ReturnType<typeof createVoxelGrid>} g */
function rasterizeSolidPrim(g, prim) {
    const { ox, oy, oz, h, nx, ny, nz, strideZ, data } = g;
    const halfH = h * 0.5;
    if (prim.kind === 'box') {
        const { cx, cy, z0, dx, dy, dz, rotZ = 0 } = prim;
        const hx = Math.max(0.05, dx * 0.5);
        const hy = Math.max(0.05, dy * 0.5);
        const z1 = z0 + Math.max(0.05, dz);
        const effHx = Math.max(hx, halfH * 1.001);
        const effHy = Math.max(hy, halfH * 1.001);
        const effZ0 = z1 - z0 < h ? (z0 + z1) * 0.5 - halfH * 1.001 : z0;
        const effZ1 = z1 - z0 < h ? (z0 + z1) * 0.5 + halfH * 1.001 : z1;
        const cos = Math.cos(rotZ);
        const sin = Math.sin(rotZ);
        const aabbHx = Math.abs(cos) * effHx + Math.abs(sin) * effHy;
        const aabbHy = Math.abs(sin) * effHx + Math.abs(cos) * effHy;
        const [ix0, ix1] = voxelIndexRange(g, cx - aabbHx, cx + aabbHx, ox, nx);
        const [iy0, iy1] = voxelIndexRange(g, cy - aabbHy, cy + aabbHy, oy, ny);
        const [iz0, iz1] = voxelIndexRange(g, effZ0, effZ1, oz, nz);
        if (Math.abs(rotZ) < 1e-6) {
            for (let iz = iz0; iz <= iz1; iz++) {
                const pz = oz + (iz + 0.5) * h;
                if (pz < effZ0 || pz > effZ1) continue;
                const zOff = iz * strideZ;
                for (let iy = iy0; iy <= iy1; iy++) {
                    const py = oy + (iy + 0.5) * h;
                    if (Math.abs(py - cy) > effHy) continue;
                    const yOff = zOff + iy * nx;
                    for (let ix = ix0; ix <= ix1; ix++) {
                        const px = ox + (ix + 0.5) * h;
                        if (Math.abs(px - cx) <= effHx) data[yOff + ix] = 1;
                    }
                }
            }
        } else {
            for (let iz = iz0; iz <= iz1; iz++) {
                const pz = oz + (iz + 0.5) * h;
                if (pz < effZ0 || pz > effZ1) continue;
                const zOff = iz * strideZ;
                for (let iy = iy0; iy <= iy1; iy++) {
                    const dyw = oy + (iy + 0.5) * h - cy;
                    const yOff = zOff + iy * nx;
                    for (let ix = ix0; ix <= ix1; ix++) {
                        const dxw = ox + (ix + 0.5) * h - cx;
                        const lx = dxw * cos + dyw * sin;
                        const ly = -dxw * sin + dyw * cos;
                        if (Math.abs(lx) <= effHx && Math.abs(ly) <= effHy) data[yOff + ix] = 1;
                    }
                }
            }
        }
    } else if (prim.kind === 'prism') {
        const { ptsXY, z0, z1 } = prim;
        if (ptsXY.length < 3) return;
        let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
        for (const p of ptsXY) {
            if (p[0] < minX) minX = p[0];
            if (p[0] > maxX) maxX = p[0];
            if (p[1] < minY) minY = p[1];
            if (p[1] > maxY) maxY = p[1];
        }
        const effZ0 = z1 - z0 < h ? (z0 + z1) * 0.5 - halfH * 1.001 : z0;
        const effZ1 = z1 - z0 < h ? (z0 + z1) * 0.5 + halfH * 1.001 : z1;
        const [ix0, ix1] = voxelIndexRange(g, minX, maxX, ox, nx);
        const [iy0, iy1] = voxelIndexRange(g, minY, maxY, oy, ny);
        const [iz0, iz1] = voxelIndexRange(g, effZ0, effZ1, oz, nz);
        for (let iy = iy0; iy <= iy1; iy++) {
            const py = oy + (iy + 0.5) * h;
            for (let ix = ix0; ix <= ix1; ix++) {
                const px = ox + (ix + 0.5) * h;
                let inside = false;
                for (let i = 0, j = ptsXY.length - 1; i < ptsXY.length; j = i++) {
                    const xi = ptsXY[i][0], yi = ptsXY[i][1];
                    const xj = ptsXY[j][0], yj = ptsXY[j][1];
                    if ((yi > py) !== (yj > py) && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) inside = !inside;
                }
                if (!inside) continue;
                for (let iz = iz0; iz <= iz1; iz++) {
                    const pz = oz + (iz + 0.5) * h;
                    if (pz >= effZ0 && pz <= effZ1) data[iz * strideZ + iy * nx + ix] = 1;
                }
            }
        }
    } else if (prim.kind === 'frustum') {
        const { cx, cy, z0, z1, rBot, rTop } = prim;
        const rMax = Math.max(rBot, rTop, halfH * 1.001);
        const [ix0, ix1] = voxelIndexRange(g, cx - rMax, cx + rMax, ox, nx);
        const [iy0, iy1] = voxelIndexRange(g, cy - rMax, cy + rMax, oy, ny);
        const [iz0, iz1] = voxelIndexRange(g, z0, z1, oz, nz);
        const invDz = 1 / Math.max(1e-6, z1 - z0);
        for (let iz = iz0; iz <= iz1; iz++) {
            const pz = oz + (iz + 0.5) * h;
            if (pz < z0 || pz > z1) continue;
            const t = (pz - z0) * invDz;
            const r = Math.max(halfH * 0.55, rBot + (rTop - rBot) * t);
            const r2 = r * r;
            const zOff = iz * strideZ;
            for (let iy = iy0; iy <= iy1; iy++) {
                const dy = oy + (iy + 0.5) * h - cy;
                const dy2 = dy * dy;
                if (dy2 > r2) continue;
                const yOff = zOff + iy * nx;
                for (let ix = ix0; ix <= ix1; ix++) {
                    const dx = ox + (ix + 0.5) * h - cx;
                    if (dx * dx + dy2 <= r2) data[yOff + ix] = 1;
                }
            }
        }
    } else if (prim.kind === 'collar') {
        const { cx, cy, z0, z1, rInner, rOuter } = prim;
        const rIn2 = rInner * rInner;
        const rOut2 = rOuter * rOuter;
        const [ix0, ix1] = voxelIndexRange(g, cx - rOuter, cx + rOuter, ox, nx);
        const [iy0, iy1] = voxelIndexRange(g, cy - rOuter, cy + rOuter, oy, ny);
        const [iz0, iz1] = voxelIndexRange(g, z0, z1, oz, nz);
        for (let iz = iz0; iz <= iz1; iz++) {
            const pz = oz + (iz + 0.5) * h;
            if (pz < z0 || pz > z1) continue;
            const zOff = iz * strideZ;
            for (let iy = iy0; iy <= iy1; iy++) {
                const dy = oy + (iy + 0.5) * h - cy;
                const dy2 = dy * dy;
                if (dy2 > rOut2) continue;
                const yOff = zOff + iy * nx;
                for (let ix = ix0; ix <= ix1; ix++) {
                    const dx = ox + (ix + 0.5) * h - cx;
                    const d2 = dx * dx + dy2;
                    if (d2 >= rIn2 && d2 <= rOut2) data[yOff + ix] = 1;
                }
            }
        }
    } else if (prim.kind === 'heightfield') {
        const { x0, x1, y0, y1, zBot, zTopFn, minRaiseThreshold = Infinity } = prim;
        const [ix0, ix1] = voxelIndexRange(g, x0, x1, ox, nx);
        const [iy0, iy1] = voxelIndexRange(g, y0, y1, oy, ny);
        const izBot = Math.max(1, Math.floor((zBot - oz) / h));
        for (let iy = iy0; iy <= iy1; iy++) {
            const py = oy + (iy + 0.5) * h;
            if (py < y0 || py > y1) continue;
            for (let ix = ix0; ix <= ix1; ix++) {
                const px = ox + (ix + 0.5) * h;
                if (px < x0 || px > x1) continue;
                const zTop = zTopFn(px, py);
                if (!Number.isFinite(zTop) || zTop <= zBot) continue;
                let izTop = Math.min(nz - 2, Math.floor((zTop - oz) / h));
                if (zTop > minRaiseThreshold) {
                    const izMinRaise = Math.min(nz - 2, Math.floor((minRaiseThreshold - oz) / h) + 1);
                    if (izTop < izMinRaise) izTop = izMinRaise;
                }
                for (let iz = izBot; iz <= izTop; iz++) {
                    data[iz * strideZ + iy * nx + ix] = 1;
                }
            }
        }
    } else if (prim.kind === 'mesh') {
        const { tris, halfThick } = prim;
        const r = Math.max(halfThick, halfH * 1.001);
        const r2 = r * r;
        for (let i = 0; i + 8 < tris.length; i += 9) {
            const ax = tris[i], ay = tris[i + 1], az = tris[i + 2];
            const bx = tris[i + 3], by = tris[i + 4], bz = tris[i + 5];
            const cx = tris[i + 6], cy = tris[i + 7], cz = tris[i + 8];
            const [ix0, ix1] = voxelIndexRange(g, Math.min(ax, bx, cx) - r, Math.max(ax, bx, cx) + r, ox, nx);
            const [iy0, iy1] = voxelIndexRange(g, Math.min(ay, by, cy) - r, Math.max(ay, by, cy) + r, oy, ny);
            const [iz0, iz1] = voxelIndexRange(g, Math.min(az, bz, cz) - r, Math.max(az, bz, cz) + r, oz, nz);
            for (let iz = iz0; iz <= iz1; iz++) {
                const pz = oz + (iz + 0.5) * h;
                const zOff = iz * strideZ;
                for (let iy = iy0; iy <= iy1; iy++) {
                    const py = oy + (iy + 0.5) * h;
                    const yOff = zOff + iy * nx;
                    for (let ix = ix0; ix <= ix1; ix++) {
                        const idx = yOff + ix;
                        if (data[idx]) continue;
                        const px = ox + (ix + 0.5) * h;
                        if (distSqPointToTri(px, py, pz, ax, ay, az, bx, by, bz, cx, cy, cz) <= r2) {
                            data[idx] = 1;
                        }
                    }
                }
            }
        }
    }
}

/**
 * Counts 6-connected solid neighbors of interior voxel idx.
 * @param {Uint8Array} d @param {number} idx @param {number} nx @param {number} sz
 */
function n6Count(d, idx, nx, sz) {
    return d[idx - 1] + d[idx + 1] + d[idx - nx] + d[idx + nx] + d[idx - sz] + d[idx + sz];
}

/**
 * Eliminates every diagonal 2x2 non-manifold pinch edge so the extracted boundary
 * surface is strictly 2-manifold (every edge has undirected count === 2, 1 opposite pair).
 * @param {ReturnType<typeof createVoxelGrid>} g
 */
function repairPinchEdges(g) {
    const { nx, ny, nz, strideZ: sz, data: d } = g;
    for (let pass = 0; pass < 64; pass++) {
        let changed = 0;
        // X-directed interior edges
        for (let iz = 2; iz <= nz - 2; iz++) {
            const z0 = (iz - 1) * sz;
            const z1 = iz * sz;
            for (let iy = 2; iy <= ny - 2; iy++) {
                const y0 = (iy - 1) * nx;
                const y1 = iy * nx;
                for (let ix = 1; ix <= nx - 2; ix++) {
                    const i00 = z0 + y0 + ix;
                    const i10 = z0 + y1 + ix;
                    const i11 = z1 + y1 + ix;
                    const i01 = z1 + y0 + ix;
                    const a = d[i00], b = d[i10], c = d[i11], e = d[i01];
                    if (a && c && !b && !e) {
                        d[n6Count(d, i10, nx, sz) >= n6Count(d, i01, nx, sz) ? i10 : i01] = 1;
                        changed++;
                    } else if (b && e && !a && !c) {
                        d[n6Count(d, i00, nx, sz) >= n6Count(d, i11, nx, sz) ? i00 : i11] = 1;
                        changed++;
                    }
                }
            }
        }
        // Y-directed interior edges
        for (let iz = 2; iz <= nz - 2; iz++) {
            const z0 = (iz - 1) * sz;
            const z1 = iz * sz;
            for (let iy = 1; iy <= ny - 2; iy++) {
                const yOff = iy * nx;
                for (let ix = 2; ix <= nx - 2; ix++) {
                    const i00 = z0 + yOff + (ix - 1);
                    const i10 = z0 + yOff + ix;
                    const i11 = z1 + yOff + ix;
                    const i01 = z1 + yOff + (ix - 1);
                    const a = d[i00], b = d[i10], c = d[i11], e = d[i01];
                    if (a && c && !b && !e) {
                        d[n6Count(d, i10, nx, sz) >= n6Count(d, i01, nx, sz) ? i10 : i01] = 1;
                        changed++;
                    } else if (b && e && !a && !c) {
                        d[n6Count(d, i00, nx, sz) >= n6Count(d, i11, nx, sz) ? i00 : i11] = 1;
                        changed++;
                    }
                }
            }
        }
        // Z-directed interior edges
        for (let iz = 1; iz <= nz - 2; iz++) {
            const zOff = iz * sz;
            for (let iy = 2; iy <= ny - 2; iy++) {
                const y0 = (iy - 1) * nx;
                const y1 = iy * nx;
                for (let ix = 2; ix <= nx - 2; ix++) {
                    const i00 = zOff + y0 + (ix - 1);
                    const i10 = zOff + y0 + ix;
                    const i11 = zOff + y1 + ix;
                    const i01 = zOff + y1 + (ix - 1);
                    const a = d[i00], b = d[i10], c = d[i11], e = d[i01];
                    if (a && c && !b && !e) {
                        d[n6Count(d, i10, nx, sz) >= n6Count(d, i01, nx, sz) ? i10 : i01] = 1;
                        changed++;
                    } else if (b && e && !a && !c) {
                        d[n6Count(d, i00, nx, sz) >= n6Count(d, i11, nx, sz) ? i00 : i11] = 1;
                        changed++;
                    }
                }
            }
        }
        if (changed === 0) break;
    }
}

/**
 * Extracts closed, 2-manifold, strictly outward-CCW boundary triangles from a repaired voxel grid.
 * @param {ReturnType<typeof createVoxelGrid>} g
 * @param {number} [shiftZ]
 * @returns {{ tris: Float32Array, solidCount: number, volumeMm3: number }}
 */
function extractManifoldBoundary(g, shiftZ = 0) {
    const { ox, oy, oz, h, nx, ny, nz, strideZ: sz, data: d } = g;
    // Count exposed faces first so we allocate an exact Float32Array (zero resizing overhead)
    let faces = 0;
    let solidCount = 0;
    for (let iz = 1; iz < nz - 1; iz++) {
        const zOff = iz * sz;
        for (let iy = 1; iy < ny - 1; iy++) {
            const yOff = zOff + iy * nx;
            for (let ix = 1; ix < nx - 1; ix++) {
                const idx = yOff + ix;
                if (!d[idx]) continue;
                solidCount++;
                if (!d[idx + 1]) faces++;
                if (!d[idx - 1]) faces++;
                if (!d[idx + nx]) faces++;
                if (!d[idx - nx]) faces++;
                if (!d[idx + sz]) faces++;
                if (!d[idx - sz]) faces++;
            }
        }
    }

    const tris = new Float32Array(faces * 18); // 2 tris * 9 floats per face
    let p = 0;
    const emit = (ax, ay, az, bx, by, bz, cx, cy, cz, dx, dy, dz) => {
        tris[p++] = ax; tris[p++] = ay; tris[p++] = az;
        tris[p++] = bx; tris[p++] = by; tris[p++] = bz;
        tris[p++] = cx; tris[p++] = cy; tris[p++] = cz;
        tris[p++] = ax; tris[p++] = ay; tris[p++] = az;
        tris[p++] = cx; tris[p++] = cy; tris[p++] = cz;
        tris[p++] = dx; tris[p++] = dy; tris[p++] = dz;
    };

    for (let iz = 1; iz < nz - 1; iz++) {
        const z0 = oz + iz * h + shiftZ;
        const z1 = oz + (iz + 1) * h + shiftZ;
        const zOff = iz * sz;
        for (let iy = 1; iy < ny - 1; iy++) {
            const y0 = oy + iy * h;
            const y1 = oy + (iy + 1) * h;
            const yOff = zOff + iy * nx;
            for (let ix = 1; ix < nx - 1; ix++) {
                const idx = yOff + ix;
                if (!d[idx]) continue;
                const x0 = ox + ix * h;
                const x1 = ox + (ix + 1) * h;
                if (!d[idx + 1]) emit(x1, y0, z0, x1, y1, z0, x1, y1, z1, x1, y0, z1);  // +X
                if (!d[idx - 1]) emit(x0, y1, z0, x0, y0, z0, x0, y0, z1, x0, y1, z1);  // -X
                if (!d[idx + nx]) emit(x1, y1, z0, x0, y1, z0, x0, y1, z1, x1, y1, z1); // +Y
                if (!d[idx - nx]) emit(x0, y0, z0, x1, y0, z0, x1, y0, z1, x0, y0, z1); // -Y
                if (!d[idx + sz]) emit(x0, y0, z1, x1, y0, z1, x1, y1, z1, x0, y1, z1); // +Z
                if (!d[idx - sz]) emit(x0, y0, z0, x0, y1, z0, x1, y1, z0, x1, y0, z0); // -Z
            }
        }
    }

    return { tris, solidCount, volumeMm3: solidCount * h * h * h };
}

/**
 * Measures actual minimum solid thickness (mm) across X, Y, and Z runs on the final grid.
 * @param {ReturnType<typeof createVoxelGrid>} g
 * @returns {number}
 */
function measureMinWallMm(g) {
    const { nx, ny, nz, strideZ: sz, data: d, h } = g;
    let minRun = Infinity;
    for (let iz = 1; iz < nz - 1; iz++) {
        const zOff = iz * sz;
        for (let iy = 1; iy < ny - 1; iy++) {
            const yOff = zOff + iy * nx;
            let run = 0;
            for (let ix = 1; ix < nx; ix++) {
                if (d[yOff + ix]) run++;
                else if (run > 0) { if (run < minRun) minRun = run; run = 0; }
            }
        }
    }
    for (let iz = 1; iz < nz - 1; iz++) {
        const zOff = iz * sz;
        for (let ix = 1; ix < nx - 1; ix++) {
            let run = 0;
            for (let iy = 1; iy < ny; iy++) {
                if (d[zOff + iy * nx + ix]) run++;
                else if (run > 0) { if (run < minRun) minRun = run; run = 0; }
            }
        }
    }
    for (let iy = 1; iy < ny - 1; iy++) {
        const yOff = iy * nx;
        for (let ix = 1; ix < nx - 1; ix++) {
            let run = 0;
            for (let iz = 1; iz < nz; iz++) {
                if (d[iz * sz + yOff + ix]) run++;
                else if (run > 0) { if (run < minRun) minRun = run; run = 0; }
            }
        }
    }
    return Number.isFinite(minRun) ? Number((minRun * h).toFixed(3)) : 0;
}

/**
 * Shared geometry assembly pass used by both `buildStudyModel` and `computePrintPreflight`.
 * Collects parametric solids and display meshes, rasterizes them into a cubic voxel union
 * grid (healing open shells, overlapping solids, and non-manifold seams), repairs diagonal
 * pinch edges, and extracts strictly closed 2-manifold outward-wound meshes with exact union
 * volume and directly measured wall thickness.
 * @param {any} model
 * @param {any} tess
 * @param {{
 *   scale?: 'auto' | number,
 *   printerId?: string,
 *   mode?: 'sectional' | 'single-piece',
 *   carveOpenings?: boolean,
 *   minWallMm?: number,
 *   registrationPins?: boolean,
 *   embossCymaticRelief?: boolean,
 *   cymaticState?: { geometry?: 'rectangular' | 'polar', m?: number, n?: number, parity?: number, hz?: number, reliefDepth?: number },
 * }} [options]
 */
function assembleStudyGeometry(model, tess, options = {}) {
    const printer = resolvePrinterPreset(options.printerId);
    const mode = options.mode === 'single-piece' ? 'single-piece' : 'sectional';
    const scale = resolvePrintScale(model, { scale: options.scale, printerId: printer.id, mode });
    const s = 1000 / scale; // metres -> mm at print scale
    const minWallMm =
        typeof options.minWallMm === 'number' && Number.isFinite(options.minWallMm) && options.minWallMm > 0
            ? options.minWallMm
            : printer.minWallMm || DEFAULT_MIN_SCALED_WALL_MM;
    const isThinOverride = minWallMm < printer.minWallMm - 1e-3;
    const carveOpenings = options.carveOpenings !== false;
    const wantRegistrationPins = mode === 'sectional' && options.registrationPins !== false;
    const embossCymaticRelief = options.embossCymaticRelief === true;

    const openings = Array.isArray(model.openings) ? model.openings : [];
    const needsTess = (model.elements || []).some(
        (el) => el?.solid?.shape === 'mesh' && !(Array.isArray(el.solid.positions) && el.solid.positions.length >= 9),
    );
    const t = needsTess || tess ? ensureTessellation(model, tess) : null;

    /** @type {any[]} */
    const bodyPrims = [];
    /** @type {any[]} */
    const roofPrims = [];
    let carvedOpenings = 0;

    let minBodyX = Infinity, maxBodyX = -Infinity;
    let minBodyY = Infinity, maxBodyY = -Infinity;
    let minBodyZ = Infinity, maxBodyZ = -Infinity;
    let minAllX = Infinity, maxAllX = -Infinity;
    let minAllY = Infinity, maxAllY = -Infinity;
    let minAllZ = Infinity, maxAllZ = -Infinity;
    let minRoofX = Infinity, maxRoofX = -Infinity;
    let minRoofY = Infinity, maxRoofY = -Infinity;
    let minRoofZ = Infinity, maxRoofZ = -Infinity;

    /** @type {Array<{ cx: number, cy: number, topZ: number }>} */
    const wallTopsPreShift = [];

    const expandAll = (x0, x1, y0, y1, z0, z1) => {
        if (x0 < minAllX) minAllX = x0;
        if (x1 > maxAllX) maxAllX = x1;
        if (y0 < minAllY) minAllY = y0;
        if (y1 > maxAllY) maxAllY = y1;
        if (z0 < minAllZ) minAllZ = z0;
        if (z1 > maxAllZ) maxAllZ = z1;
    };
    const expandBody = (x0, x1, y0, y1, z0, z1) => {
        if (x0 < minBodyX) minBodyX = x0;
        if (x1 > maxBodyX) maxBodyX = x1;
        if (y0 < minBodyY) minBodyY = y0;
        if (y1 > maxBodyY) maxBodyY = y1;
        if (z0 < minBodyZ) minBodyZ = z0;
        if (z1 > maxBodyZ) maxBodyZ = z1;
        expandAll(x0, x1, y0, y1, z0, z1);
    };
    const expandTarget = (isRoofPart, x0, x1, y0, y1, z0, z1) => {
        if (isRoofPart) {
            if (x0 < minRoofX) minRoofX = x0;
            if (x1 > maxRoofX) maxRoofX = x1;
            if (y0 < minRoofY) minRoofY = y0;
            if (y1 > maxRoofY) maxRoofY = y1;
            if (z0 < minRoofZ) minRoofZ = z0;
            if (z1 > maxRoofZ) maxRoofZ = z1;
            expandAll(x0, x1, y0, y1, z0, z1);
        } else {
            expandBody(x0, x1, y0, y1, z0, z1);
        }
    };

    const groupsByElement = new Map();
    if (t) {
        for (const g of t.meshGroups || []) {
            if (!g?.elementId) continue;
            let list = groupsByElement.get(g.elementId);
            if (!list) {
                list = [];
                groupsByElement.set(g.elementId, list);
            }
            list.push(g);
        }
    }

    for (const el of model.elements || []) {
        if (!el || el.kind === 'glazing' || el.kind === 'foliage' || el.kind === 'earth-mass') continue;
        const isRoof = el.kind === 'roof' || el.kind === 'lantern';
        const isRoofPart = isRoof && mode === 'sectional';
        const targetPrims = isRoofPart ? roofPrims : bodyPrims;
        const sol = el.solid || {};

        if (sol.shape === 'mesh') {
            const rawPos = Array.isArray(sol.positions) && sol.positions.length >= 9 ? sol.positions : null;
            const rawIdx = Array.isArray(sol.indices) && sol.indices.length >= 3 ? sol.indices : null;
            /** @type {number[]} */
            const elTris = [];
            let lMinX = Infinity, lMaxX = -Infinity, lMinY = Infinity, lMaxY = -Infinity, lMinZ = Infinity, lMaxZ = -Infinity;

            const recordPt = (p) => {
                if (p[0] < lMinX) lMinX = p[0];
                if (p[0] > lMaxX) lMaxX = p[0];
                if (p[1] < lMinY) lMinY = p[1];
                if (p[1] > lMaxY) lMaxY = p[1];
                if (p[2] < lMinZ) lMinZ = p[2];
                if (p[2] > lMaxZ) lMaxZ = p[2];
            };

            if (rawPos && rawIdx) {
                for (let i = 0; i + 2 < rawIdx.length; i += 3) {
                    const a = rawIdx[i] * 3, b = rawIdx[i + 1] * 3, c = rawIdx[i + 2] * 3;
                    const p0 = toMm([rawPos[a], rawPos[a + 1], rawPos[a + 2]], s);
                    const p1 = toMm([rawPos[b], rawPos[b + 1], rawPos[b + 2]], s);
                    const p2 = toMm([rawPos[c], rawPos[c + 1], rawPos[c + 2]], s);
                    if (pushTri(elTris, p0, p1, p2)) {
                        recordPt(p0); recordPt(p1); recordPt(p2);
                    }
                }
            } else if (rawPos) {
                for (let i = 0; i + 8 < rawPos.length; i += 9) {
                    const p0 = toMm([rawPos[i], rawPos[i + 1], rawPos[i + 2]], s);
                    const p1 = toMm([rawPos[i + 3], rawPos[i + 4], rawPos[i + 5]], s);
                    const p2 = toMm([rawPos[i + 6], rawPos[i + 7], rawPos[i + 8]], s);
                    if (pushTri(elTris, p0, p1, p2)) {
                        recordPt(p0); recordPt(p1); recordPt(p2);
                    }
                }
            } else if (t) {
                const groups = groupsByElement.get(el.id) || [];
                for (const g of groups) {
                    const buf = t.buffers?.[g.material];
                    if (!(buf instanceof Float32Array)) continue;
                    const start = g.startVertex * 3;
                    const end = (g.startVertex + g.vertexCount) * 3;
                    for (let i = start; i + 8 < end; i += 9) {
                        const p0 = toMm([buf[i], buf[i + 1], buf[i + 2]], s);
                        const p1 = toMm([buf[i + 3], buf[i + 4], buf[i + 5]], s);
                        const p2 = toMm([buf[i + 6], buf[i + 7], buf[i + 8]], s);
                        if (pushTri(elTris, p0, p1, p2)) {
                            recordPt(p0); recordPt(p1); recordPt(p2);
                        }
                    }
                }
            }

            if (elTris.length >= 9 && Number.isFinite(lMinX)) {
                const pad = isThinOverride ? minWallMm * 0.5 : minWallMm * 0.55;
                targetPrims.push({ kind: 'mesh', tris: elTris, halfThick: isThinOverride ? Math.max(0.05, minWallMm * 0.5) : minWallMm * 0.55 });
                expandTarget(isRoofPart, lMinX - pad, lMaxX + pad, lMinY - pad, lMaxY + pad, lMinZ - pad, lMaxZ + pad);
            }
            continue;
        }

        if ((sol.shape === 'extruded-poly' || sol.shape === 'prism') && Array.isArray(sol.points) && sol.points.length >= 3) {
            const y0 = Array.isArray(sol.origin) && Number.isFinite(sol.origin[1]) ? sol.origin[1] : 0;
            const h = Math.max(minWallMm, (Number(sol.thickness) || 0.3) * s);
            const z0 = y0 * s;
            /** @type {[number, number][]} */
            const ring = sol.points.map((p) => [p[0] * s, -p[1] * s]);
            targetPrims.push({ kind: 'prism', ptsXY: ring, z0, z1: z0 + h });
            for (const p of ring) expandTarget(isRoofPart, p[0], p[0], p[1], p[1], z0, z0 + h);
            continue;
        }

        // Axis-aligned wall opening subtraction for printable doorways, windows, colonnades, clerestories
        if (carveOpenings && !isRoof && (el.kind === 'wall' || el.kind === 'retaining-wall') && openings.length > 0) {
            const wallBoundsM = extractWallBoundsMetres(el);
            if (wallBoundsM) {
                /** @type {number[]} */
                const sink = [];
                const res = emitCarvedPrintableWall(sink, el, wallBoundsM, openings, s, minWallMm, (cx, cy, z0, dx, dy, dz) => {
                    targetPrims.push({ kind: 'box', cx, cy, z0, dx, dy, dz, rotZ: 0 });
                    expandTarget(isRoofPart, cx - dx * 0.5, cx + dx * 0.5, cy - dy * 0.5, cy + dy * 0.5, z0, z0 + dz);
                    wallTopsPreShift.push({ cx, cy, topZ: z0 + dz });
                });
                if (res.carved) {
                    carvedOpenings += res.carvedCount;
                    continue;
                }
            }
        }

        // Standard box / wedge / cylinder solid with minimum wall thickness clamped >= minWallMm
        let cx = 0, cy = 0, z0 = 0, dx = 0, dy = 0, dz = 0, rotZ = 0;
        if (Array.isArray(sol.origin) && Array.isArray(sol.size)) {
            const p = toMm([sol.origin[0], sol.origin[1], sol.origin[2]], s);
            cx = p[0];
            cy = p[1];
            z0 = p[2];
            dx = Math.max(minWallMm, Number(sol.size[0]) * s);
            dy = Math.max(minWallMm, Number(sol.size[2]) * s);
            dz = Math.max(minWallMm, Number(sol.size[1]) * s);
            rotZ = Number.isFinite(sol.rotationY) ? Number(sol.rotationY) : 0;
        } else if (el.bounds?.low && el.bounds?.high) {
            const lo = el.bounds.low;
            const hi = el.bounds.high;
            const p0 = toMm([lo[0], lo[1], hi[2]], s);
            const p1 = toMm([hi[0], hi[1], lo[2]], s);
            cx = (p0[0] + p1[0]) * 0.5;
            cy = (p0[1] + p1[1]) * 0.5;
            z0 = Math.min(p0[2], p1[2]);
            dx = Math.max(minWallMm, Math.abs(p1[0] - p0[0]));
            dy = Math.max(minWallMm, Math.abs(p1[1] - p0[1]));
            dz = Math.max(minWallMm, Math.abs(p1[2] - p0[2]));
        } else {
            continue;
        }

        targetPrims.push({ kind: 'box', cx, cy, z0, dx, dy, dz, rotZ });
        expandTarget(isRoofPart, cx - dx * 0.5, cx + dx * 0.5, cy - dy * 0.5, cy + dy * 0.5, z0, z0 + dz);
        if (!isRoof && (el.kind === 'wall' || el.kind === 'pier' || el.kind === 'column' || el.kind === 'retaining-wall')) {
            wallTopsPreShift.push({ cx, cy, topZ: z0 + dz });
        }
    }

    // Fallback safety if a model has no solid bounds
    if (!Number.isFinite(minBodyX)) {
        minBodyX = -10; maxBodyX = 10; minBodyY = -10; maxBodyY = 10; minBodyZ = 0; maxBodyZ = 10;
        expandAll(minBodyX, maxBodyX, minBodyY, maxBodyY, minBodyZ, maxBodyZ);
    }

    // Shift everything vertically so baseplate bottom sits cleanly at z = 0
    const zShift = BASEPLATE_THICKNESS_MM - minBodyZ;
    const shiftPrimZ = (prim) => {
        if (prim.kind === 'box') prim.z0 += zShift;
        else if (prim.kind === 'prism') { prim.z0 += zShift; prim.z1 += zShift; }
        else if (prim.kind === 'mesh') {
            for (let i = 2; i < prim.tris.length; i += 3) prim.tris[i] += zShift;
        }
    };
    for (const pr of bodyPrims) shiftPrimZ(pr);
    for (const pr of roofPrims) shiftPrimZ(pr);
    minAllZ += zShift;
    maxAllZ += zShift;
    if (Number.isFinite(minRoofZ)) {
        minRoofZ += zShift;
        maxRoofZ += zShift;
    }

    // Add manifold solid baseplate (>= 2.6 mm thick)
    const bpMinX = minBodyX - BASEPLATE_MARGIN_MM;
    const bpMaxX = maxBodyX + BASEPLATE_MARGIN_MM;
    const bpMinY = minBodyY - BASEPLATE_MARGIN_MM - 5.0; // extra front apron for title & scale plaque
    const bpMaxY = maxBodyY + BASEPLATE_MARGIN_MM;
    const bpW = bpMaxX - bpMinX;
    const bpD = bpMaxY - bpMinY;
    bodyPrims.push({
        kind: 'box',
        cx: (bpMinX + bpMaxX) * 0.5,
        cy: (bpMinY + bpMaxY) * 0.5,
        z0: 0,
        dx: bpW,
        dy: bpD,
        dz: BASEPLATE_THICKNESS_MM,
        rotZ: 0,
    });
    expandAll(bpMinX, bpMaxX, bpMinY, bpMaxY, 0, BASEPLATE_THICKNESS_MM);

    // Optional tactile Chladni / Cymatic standing-wave nodal relief embossed onto the baseplate floor
    if (embossCymaticRelief) {
        const cymBounds = computeBuildingCymaticBounds(model);
        const cymParams = options.cymaticState || {};
        const reliefDepth = Number.isFinite(cymParams.reliefDepth)
            ? Math.max(0.3, Math.min(2.0, Number(cymParams.reliefDepth)))
            : 0.75;
        const cX0 = Math.max(bpMinX + 1.5, cymBounds.minX * s);
        const cX1 = Math.min(bpMaxX - 1.5, cymBounds.maxX * s);
        const cY0 = Math.max(bpMinY + 6.5, -cymBounds.maxZ * s);
        const cY1 = Math.min(bpMaxY - 1.5, -cymBounds.minZ * s);
        const useX0 = cX1 - cX0 >= 6 ? cX0 : bpMinX + 2.0;
        const useX1 = cX1 - cX0 >= 6 ? cX1 : bpMaxX - 2.0;
        const useY0 = cY1 - cY0 >= 6 ? cY0 : bpMinY + 6.5;
        const useY1 = cY1 - cY0 >= 6 ? cY1 : bpMaxY - 2.0;
        const invSpanX = 2 / Math.max(1e-3, useX1 - useX0);
        const invSpanY = 2 / Math.max(1e-3, useY1 - useY0);
        const zBotRelief = Math.max(0, BASEPLATE_THICKNESS_MM - 0.5);
        bodyPrims.push({
            kind: 'heightfield',
            x0: useX0,
            x1: useX1,
            y0: useY0,
            y1: useY1,
            zBot: zBotRelief,
            minRaiseThreshold: BASEPLATE_THICKNESS_MM + 0.35,
            zTopFn: (x, y) => {
                const u = (x - useX0) * invSpanX - 1;
                const v = (y - useY0) * invSpanY - 1;
                const { absValue } = evalCymaticField(u, v, cymParams);
                const ridge = smoothstep(0.22, 0.0, absValue);
                return BASEPLATE_THICKNESS_MM + 0.08 + ridge * reliefDepth;
            },
        });
        expandAll(useX0, useX1, useY0, useY1, zBotRelief, BASEPLATE_THICKNESS_MM + 0.08 + reliefDepth);
    }

    // Choose isotropic cubic voxel edge length h (mm).
    // For normal prints, enforce h >= printer.minWallMm * 1.02 so every final voxelized wall
    // physically satisfies the printer's minimum wall thickness without any clamping fudge.
    // For explicit thin-wall overrides (minWallMm < printer.minWallMm), allow finer voxels so
    // the thin wall is faithfully represented and reported as wallPass === false.
    const spanAllX = Math.max(1, maxAllX - minAllX);
    const spanAllY = Math.max(1, maxAllY - minAllY);
    const spanAllZ = Math.max(1, maxAllZ - minAllZ);
    const volAll = spanAllX * spanAllY * spanAllZ;
    let cellH;
    if (isThinOverride) {
        const rawH = Math.cbrt(volAll / THIN_MAX_VOXELS);
        cellH = Math.max(0.2, Math.min(minWallMm, Math.max(rawH, minWallMm * 0.8)));
        // Guarantee grid fits inside THIN_MAX_VOXELS
        const est = (spanAllX / cellH + 3) * (spanAllY / cellH + 3) * (spanAllZ / cellH + 3);
        if (est > THIN_MAX_VOXELS) cellH = Math.cbrt(volAll / THIN_MAX_VOXELS);
    } else {
        const minPrintableH = printer.minWallMm * 1.02;
        cellH = Math.max(minPrintableH, Math.cbrt(volAll / DEFAULT_MAX_VOXELS));
    }

    const bodyGrid = createVoxelGrid(minAllX, maxAllX, minAllY, maxAllY, minAllZ, maxAllZ, cellH);
    for (const pr of bodyPrims) rasterizeSolidPrim(bodyGrid, pr);

    const hasRoof = mode === 'sectional' && roofPrims.length > 0 && Number.isFinite(minRoofX);
    const roofGrid = hasRoof ? createVoxelGrid(minAllX, maxAllX, minAllY, maxAllY, minAllZ, maxAllZ, cellH) : null;
    if (roofGrid) {
        for (const pr of roofPrims) rasterizeSolidPrim(roofGrid, pr);
    }

    // Build unified pre-pin single-piece grid (exact OR union of body + roof)
    /** @type {Float32Array | null} */
    let singlePieceTris = null;
    if (roofGrid) {
        const spGrid = {
            ...bodyGrid,
            data: new Uint8Array(bodyGrid.data),
        };
        for (let i = 0; i < spGrid.data.length; i++) {
            if (roofGrid.data[i]) spGrid.data[i] = 1;
        }
        repairPinchEdges(spGrid);
        const spBoundsZ = minAllZ;
        singlePieceTris = extractManifoldBoundary(spGrid, -Math.min(0, spBoundsZ)).tris;
    }

    // Optionally add snap-fit registration pins (body) & underside locating collars (roof)
    let registrationPinsAdded = 0;
    const roofOrigMinZ = hasRoof ? minRoofZ : Infinity;
    if (roofGrid && wantRegistrationPins && Number.isFinite(roofOrigMinZ)) {
        const wallTopsShifted = wallTopsPreShift.map((w) => ({
            cx: w.cx,
            cy: w.cy,
            topZ: w.topZ + zShift,
        }));
        const pinPoints = selectRegistrationPinPoints(
            wallTopsShifted,
            { minX: minRoofX, maxX: maxRoofX, minY: minRoofY, maxY: maxRoofY },
            { minX: minBodyX, maxX: maxBodyX, minY: minBodyY, maxY: maxBodyY },
            roofOrigMinZ,
        );
        const pinRadiusBot = 1.4;
        const pinRadiusTop = 1.05;
        const pinHeight = 1.8;
        const pinBaseZ = Math.max(BASEPLATE_THICKNESS_MM, roofOrigMinZ - 0.8);
        const collarInnerR = pinRadiusBot + 0.35;
        const collarOuterR = collarInnerR + Math.max(1.2, minWallMm, cellH);
        const collarHeight = Math.max(1.5, cellH);
        for (const [px, py] of pinPoints) {
            rasterizeSolidPrim(bodyGrid, { kind: 'frustum', cx: px, cy: py, z0: pinBaseZ, z1: roofOrigMinZ + pinHeight, rBot: pinRadiusBot, rTop: pinRadiusTop });
            rasterizeSolidPrim(roofGrid, { kind: 'collar', cx: px, cy: py, z0: roofOrigMinZ, z1: roofOrigMinZ + collarHeight, rInner: collarInnerR, rOuter: collarOuterR });
            registrationPinsAdded++;
        }
    }

    repairPinchEdges(bodyGrid);
    const bodyOut = extractManifoldBoundary(bodyGrid, 0);
    // Shift body Z so bottom sits strictly at z = 0
    const bodyBoundsRaw = computeTriBounds(bodyOut.tris);
    if (Number.isFinite(bodyBoundsRaw.minZ) && Math.abs(bodyBoundsRaw.minZ) > 1e-6) {
        for (let i = 2; i < bodyOut.tris.length; i += 3) bodyOut.tris[i] -= bodyBoundsRaw.minZ;
    }

    /** @type {{ tris: Float32Array, solidCount: number, volumeMm3: number }} */
    let roofOut = { tris: new Float32Array(0), solidCount: 0, volumeMm3: 0 };
    if (roofGrid) {
        repairPinchEdges(roofGrid);
        roofOut = extractManifoldBoundary(roofGrid, 0);
        const roofBoundsRaw = computeTriBounds(roofOut.tris);
        if (Number.isFinite(roofBoundsRaw.minZ) && Math.abs(roofBoundsRaw.minZ) > 1e-6) {
            for (let i = 2; i < roofOut.tris.length; i += 3) roofOut.tris[i] -= roofBoundsRaw.minZ;
        }
    }

    const bodyTris = bodyOut.tris;
    const roofTris = roofOut.tris;
    if (!singlePieceTris) singlePieceTris = bodyTris;
    else {
        const spRaw = computeTriBounds(singlePieceTris);
        if (Number.isFinite(spRaw.minZ) && Math.abs(spRaw.minZ) > 1e-6) {
            for (let i = 2; i < singlePieceTris.length; i += 3) singlePieceTris[i] -= spRaw.minZ;
        }
    }

    // Measure actual minimum wall thickness directly from final repaired voxel solids (no clamping fudge!)
    const bodyMinWall = measureMinWallMm(bodyGrid);
    const roofMinWall = roofGrid && roofOut.solidCount > 0 ? measureMinWallMm(roofGrid) : Infinity;
    const minScaledWallMm = Number.isFinite(Math.min(bodyMinWall, roofMinWall))
        ? Math.min(bodyMinWall, roofMinWall)
        : 0;

    const bodyBounds = computeTriBounds(bodyTris);
    const roofBounds = roofTris.length >= 9 ? computeTriBounds(roofTris) : null;
    const assembledBounds = computeTriBounds(singlePieceTris);

    const widthMm = Number(Math.max(0, Number.isFinite(bodyBounds.maxX) ? bodyBounds.maxX - bodyBounds.minX : bpW).toFixed(2));
    const depthMm = Number(Math.max(0, Number.isFinite(bodyBounds.maxY) ? bodyBounds.maxY - bodyBounds.minY : bpD).toFixed(2));
    const heightMm = Number(Math.max(0, Number.isFinite(assembledBounds.maxZ) ? assembledBounds.maxZ - Math.min(0, assembledBounds.minZ) : 0).toFixed(2));
    const bodyHeightMm = Number(Math.max(0, Number.isFinite(bodyBounds.maxZ) ? bodyBounds.maxZ : 0).toFixed(2));
    const roofWidthMm = roofBounds ? Number(Math.max(0, roofBounds.maxX - roofBounds.minX).toFixed(2)) : 0;
    const roofDepthMm = roofBounds ? Number(Math.max(0, roofBounds.maxY - roofBounds.minY).toFixed(2)) : 0;
    const roofHeightMm = roofBounds ? Number(Math.max(0, roofBounds.maxZ - Math.min(0, roofBounds.minZ)).toFixed(2)) : 0;

    return {
        printer,
        mode,
        scale,
        minWallMm,
        minScaledWallMm,
        carvedOpenings,
        registrationPinsAdded,
        embossCymaticRelief,
        bodyTris,
        roofTris,
        singlePieceTris,
        bpMinX,
        bpMaxX,
        bpMinY,
        bpMaxY,
        maxBodyZ,
        zShift,
        roofOffsetXMm: widthMm + 12,
        widthMm,
        depthMm,
        heightMm,
        bodyHeightMm,
        roofWidthMm,
        roofDepthMm,
        roofHeightMm,
    };
}

/**
 * Computes live printability preflight metrics from assembled geometry.
 * @param {ReturnType<typeof assembleStudyGeometry>} geom
 */
function buildPreflightFromGeometry(geom) {
    const { printer, mode, scale, minWallMm, minScaledWallMm, carvedOpenings, embossCymaticRelief } = geom;
    const bodyVolMm3 = computeSignedVolume(geom.bodyTris);
    const roofVolMm3 = computeSignedVolume(geom.roofTris);
    const totalVolMm3 = Math.max(0, bodyVolMm3) + Math.max(0, roofVolMm3);
    const signedVolumeCm3 = Number((totalVolMm3 / 1000).toFixed(2));

    // Realistic material estimate: PLA 1.24 g/cm³ @ ~35% solid-equivalent infill+walls for FDM; 1.15 g/cm³ solid for SLA
    const densityFactor = printer.process === 'SLA' ? 1.15 : 1.24 * 0.35;
    const estimatedGrams = Number((signedVolumeCm3 * densityFactor).toFixed(1));

    const fitsFootprint = (w, d, h) =>
        ((w <= printer.bedXMm && d <= printer.bedYMm) || (d <= printer.bedXMm && w <= printer.bedYMm)) &&
        h <= printer.bedZMm;

    const bodyFits = fitsFootprint(geom.widthMm, geom.depthMm, geom.bodyHeightMm);
    const hasRoof = geom.roofTris.length >= 9;
    const roofFits = !hasRoof || fitsFootprint(geom.roofWidthMm, geom.roofDepthMm, geom.roofHeightMm);

    const sideBySideW = geom.widthMm + geom.roofWidthMm + 10;
    const sideBySideD = Math.max(geom.depthMm, geom.roofDepthMm);
    const stackedY_W = Math.max(geom.widthMm, geom.roofWidthMm);
    const stackedY_D = geom.depthMm + geom.roofDepthMm + 10;
    const maxPartH = Math.max(geom.bodyHeightMm, geom.roofHeightMm);
    const fitsSideBySide =
        !hasRoof
            ? bodyFits
            : fitsFootprint(sideBySideW, sideBySideD, maxPartH) || fitsFootprint(stackedY_W, stackedY_D, maxPartH);

    const fitsBed = mode === 'single-piece'
        ? fitsFootprint(geom.widthMm, geom.depthMm, geom.heightMm)
        : bodyFits && roofFits && geom.heightMm <= printer.bedZMm;

    const triangleCount = Math.floor((geom.bodyTris.length + geom.roofTris.length) / 9);
    const wallPass = minScaledWallMm >= printer.minWallMm - 1e-3;

    return {
        widthMm: geom.widthMm,
        depthMm: geom.depthMm,
        heightMm: geom.heightMm,
        effectiveScale: scale,
        printer,
        fitsBed,
        fitsSideBySide,
        minWallMm: minScaledWallMm,
        targetMinWallMm: minWallMm,
        wallPass,
        carvedOpenings,
        triangleCount,
        signedVolumeCm3,
        estimatedGrams,
        mode,
        embossCymaticRelief,
        signedVolumeBodyMm3: Number(bodyVolMm3.toFixed(2)),
        signedVolumeRoofLidMm3: Number(roofVolMm3.toFixed(2)),
    };
}

/**
 * Computes fast live printability preflight checks without encoding STL/3MF/OBJ/SVG files.
 * @param {any} model
 * @param {any} [tess]
 * @param {{
 *   scale?: 'auto' | number,
 *   printerId?: string,
 *   mode?: 'sectional' | 'single-piece',
 *   carveOpenings?: boolean,
 *   minWallMm?: number,
 *   registrationPins?: boolean,
 *   embossCymaticRelief?: boolean,
 *   cymaticState?: { geometry?: 'rectangular' | 'polar', m?: number, n?: number, parity?: number, hz?: number, reliefDepth?: number },
 * }} [options]
 */
export function computePrintPreflight(model, tess = null, options = {}) {
    if (!model || typeof model !== 'object') {
        throw Error('computePrintPreflight requires a valid BuildingModel.');
    }
    const geom = assembleStudyGeometry(model, tess, options);
    const pf = buildPreflightFromGeometry(geom);
    return {
        widthMm: pf.widthMm,
        depthMm: pf.depthMm,
        heightMm: pf.heightMm,
        effectiveScale: pf.effectiveScale,
        printer: pf.printer,
        fitsBed: pf.fitsBed,
        fitsSideBySide: pf.fitsSideBySide,
        minWallMm: pf.minWallMm,
        targetMinWallMm: pf.targetMinWallMm,
        wallPass: pf.wallPass,
        carvedOpenings: pf.carvedOpenings,
        triangleCount: pf.triangleCount,
        signedVolumeCm3: pf.signedVolumeCm3,
        estimatedGrams: pf.estimatedGrams,
        mode: pf.mode,
        embossCymaticRelief: pf.embossCymaticRelief,
    };
}

/**
 * Generates watertight sectional & single-piece 3MF / Binary STL / Wavefront OBJ study models
 * and a 600x300 mm laser-cut SVG.
 * @param {any} model
 * @param {any} [tess]
 * @param {{
 *   scale?: 'auto' | number,
 *   printerId?: string,
 *   mode?: 'sectional' | 'single-piece',
 *   carveOpenings?: boolean,
 *   minWallMm?: number,
 *   registrationPins?: boolean,
 *   embossCymaticRelief?: boolean,
 *   cymaticState?: { geometry?: 'rectangular' | 'polar', m?: number, n?: number, parity?: number, hz?: number, reliefDepth?: number },
 * }} [options]
 */
export function buildStudyModel(model, tess = null, options = {}) {
    if (!model || typeof model !== 'object') {
        throw Error('buildStudyModel requires a valid BuildingModel.');
    }
    const title = String(model.title || model.proposalId || 'Cantus');
    const geom = assembleStudyGeometry(model, tess, options);
    const pf = buildPreflightFromGeometry(geom);

    const { scale, bodyTris, roofTris, singlePieceTris, roofOffsetXMm } = geom;
    const pid = String(model.proposalId || 'model');

    const bodyStl = writeBinarySTL(bodyTris, `Cantus ${pid} 1:${scale} body+baseplate mm`);
    const roofLidStl = writeBinarySTL(roofTris, `Cantus ${pid} 1:${scale} roof-lid mm`);
    const singlePieceStl =
        geom.mode === 'single-piece'
            ? bodyStl
            : writeBinarySTL(singlePieceTris, `Cantus ${pid} 1:${scale} single-piece mm`);

    /** @type {Array<{ name: string, tris: Float32Array, offsetX?: number }>} */
    const exportParts = [{ name: 'body-and-baseplate', tris: bodyTris, offsetX: 0 }];
    if (roofTris.length >= 9) {
        exportParts.push({ name: 'roof-lid', tris: roofTris, offsetX: roofOffsetXMm });
    }

    const threeMfBytes = build3MFArchiveFromParts(exportParts, { title, scale });
    const objText = writeWavefrontOBJ(exportParts, { title, scale });

    const laserSvg = buildLaserCutSVG(model, scale, {
        minX: geom.bpMinX,
        maxX: geom.bpMaxX,
        minY: geom.bpMinY,
        maxY: geom.bpMaxY,
        maxZ: geom.maxBodyZ + geom.zShift,
    });

    const preflight = {
        widthMm: pf.widthMm,
        depthMm: pf.depthMm,
        heightMm: pf.heightMm,
        effectiveScale: pf.effectiveScale,
        printer: pf.printer,
        fitsBed: pf.fitsBed,
        fitsSideBySide: pf.fitsSideBySide,
        minWallMm: pf.minWallMm,
        targetMinWallMm: pf.targetMinWallMm,
        wallPass: pf.wallPass,
        carvedOpenings: pf.carvedOpenings,
        triangleCount: pf.triangleCount,
        signedVolumeCm3: pf.signedVolumeCm3,
        estimatedGrams: pf.estimatedGrams,
        mode: pf.mode,
        embossCymaticRelief: pf.embossCymaticRelief,
    };

    return {
        scale,
        bodyStl,
        roofLidStl,
        singlePieceStl,
        threeMfBytes,
        objText,
        laserSvg,
        preflight,
        carvedOpenings: geom.carvedOpenings,
        registrationPinsAdded: geom.registrationPinsAdded,
        embossCymaticRelief: geom.embossCymaticRelief,
        stats: {
            scale,
            minScaledWallMm: geom.minScaledWallMm,
            baseplateThicknessMm: BASEPLATE_THICKNESS_MM,
            bodyTriangles: Math.floor(bodyTris.length / 9),
            roofLidTriangles: Math.floor(roofTris.length / 9),
            totalTriangles: Math.floor((bodyTris.length + roofTris.length) / 9),
            signedVolumeBodyMm3: pf.signedVolumeBodyMm3,
            signedVolumeRoofLidMm3: pf.signedVolumeRoofLidMm3,
            sheetWidthMm: LASER_SHEET_W_MM,
            sheetHeightMm: LASER_SHEET_H_MM,
            carvedOpenings: geom.carvedOpenings,
            widthMm: pf.widthMm,
            depthMm: pf.depthMm,
            heightMm: pf.heightMm,
            fitsBed: pf.fitsBed,
            estimatedGrams: pf.estimatedGrams,
        },
    };
}

/**
 * Builds a museum-grade watertight 3D-printable Cymatic Resonance Plaque (rectangular or polar disc)
 * with raised Chladni standing-wave nodal ridges, perimeter rim, and embossed plaque typography.
 * @param {{ geometry?: 'rectangular' | 'polar', m?: number, n?: number, parity?: number, hz?: number, title?: string }} [cymaticState]
 * @param {{ title?: string, sizeMm?: number, baseThicknessMm?: number, reliefHeightMm?: number, gridRes?: number }} [options]
 */
export function buildCymaticPlateModel(cymaticState = {}, options = {}) {
    /** @type {'rectangular' | 'polar'} */
    const geometry = cymaticState?.geometry === 'polar' ? 'polar' : 'rectangular';
    const m = Number.isFinite(cymaticState?.m) ? Math.round(Number(cymaticState.m)) : 3;
    const n = Number.isFinite(cymaticState?.n) ? Math.round(Number(cymaticState.n)) : 5;
    const parity = cymaticState?.parity === -1 ? -1 : 1;
    const hz = Number.isFinite(cymaticState?.hz) ? Math.round(Number(cymaticState.hz)) : 220;

    const title = String(options.title || cymaticState?.title || 'CANTUS');
    const sizeMm = Math.max(40, Math.min(300, Number(options.sizeMm) || 120));
    const baseThicknessMm = Math.max(2.0, Number(options.baseThicknessMm) || 3.6);
    const reliefHeightMm = Math.max(0.4, Number(options.reliefHeightMm) || 1.2);
    const gridRes = Math.max(16, Math.min(96, Math.round(Number(options.gridRes) || 44)));

    const fieldParams = { geometry, m, n, parity };
    const rimW = 3.0;
    const rimH = Math.max(1.4, reliefHeightMm + 0.2);

    /** @type {number[]} */
    const raw = [];
    let widthMm = sizeMm;
    let depthMm = sizeMm;
    let maxZ = baseThicknessMm + rimH;

    if (geometry === 'polar') {
        const radius = sizeMm * 0.5;
        const nr = Math.max(14, Math.round(gridRes * 0.65));
        const nt = Math.max(36, Math.round(gridRes * 1.5));

        maxZ = addWatertightPolarPlate(raw, radius, 0, nr, nt, (x, y, r) => {
            const u = x / radius;
            const v = y / radius;
            const { absValue } = evalCymaticField(u, v, fieldParams);
            const ridge = smoothstep(0.28, 0.0, absValue);
            const rimFactor = smoothstep(radius - rimW - 0.8, radius - rimW + 0.2, r);
            return baseThicknessMm + Math.max(ridge * reliefHeightMm, rimFactor * rimH);
        });
    } else {
        depthMm = Number((sizeMm * 0.82).toFixed(2));
        const hx = widthMm * 0.5;
        const hy = depthMm * 0.5;
        const labelStripH = 7.5;
        const fieldMinX = -hx + rimW;
        const fieldMaxX = hx - rimW;
        const fieldMinY = -hy + rimW + labelStripH;
        const fieldMaxY = hy - rimW;
        const invFX = 2 / Math.max(1, fieldMaxX - fieldMinX);
        const invFY = 2 / Math.max(1, fieldMaxY - fieldMinY);

        maxZ = addWatertightHeightfield(raw, -hx, hx, -hy, hy, 0, gridRes, gridRes, (x, y) => {
            const edgeDist = Math.min(hx - Math.abs(x), hy - Math.abs(y));
            const rimFactor = smoothstep(rimW + 0.6, rimW - 0.3, edgeDist);
            const inField = x >= fieldMinX && x <= fieldMaxX && y >= fieldMinY && y <= fieldMaxY;
            let relief = 0;
            if (inField) {
                const u = (x - fieldMinX) * invFX - 1;
                const v = (y - fieldMinY) * invFY - 1;
                const { absValue } = evalCymaticField(u, v, fieldParams);
                const ridge = smoothstep(0.28, 0.0, absValue);
                // Taper softly at the inner edge of the label divider
                const fieldEdge = Math.min(x - fieldMinX, fieldMaxX - x, y - fieldMinY, fieldMaxY - y);
                const edgeFade = smoothstep(0, 1.2, fieldEdge);
                relief = ridge * reliefHeightMm * edgeFade;
            }
            return baseThicknessMm + Math.max(relief, rimFactor * rimH);
        });

        // Embossed bottom-apron label on the flat front strip
        const labelText = `${title} ${hz}HZ M${m}N${n}`;
        addBaseplateLabel(raw, labelText, -hx + rimW + 1.5, -hy + rimW + 1.2, baseThicknessMm, widthMm - (rimW + 1.5) * 2);
        maxZ = Math.max(maxZ, baseThicknessMm + 0.6);
    }

    const tris = new Float32Array(raw);
    const signedVolumeMm3 = Number(computeSignedVolume(tris).toFixed(2));
    const triangleCount = Math.floor(tris.length / 9);
    const heightMm = Number(maxZ.toFixed(2));
    const slug = title.replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'Cantus';
    const filenameBase = `${slug}-Cymatic-Plate-${geometry}-M${m}N${n}-${hz}Hz`;

    const parts = [{ name: 'cymatic-resonance-plate', tris, offsetX: 0 }];
    const stl = writeBinarySTL(tris, `Cantus Cymatic Plate ${geometry} M${m}N${n} ${hz}Hz mm`);
    const threeMfBytes = build3MFArchiveFromParts(parts, {
        title: `${title} Cymatic Plate M${m}N${n} ${hz}Hz`,
        designer: 'Cantus Cymatic Plaque Exporter',
    });
    const objText = writeWavefrontOBJ(parts, { title: `${title} Cymatic Plate M${m}N${n} ${hz}Hz` });

    return {
        stl,
        threeMfBytes,
        objText,
        widthMm,
        depthMm,
        heightMm,
        triangleCount,
        signedVolumeMm3,
        filenameBase,
    };
}
