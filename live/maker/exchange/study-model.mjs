// @ts-check
// Physical Study Model Exporter (1:100 / 1:200) for Cantus BuildingModel.
// Generates:
//   1. Watertight sectional Binary STL (body + baseplate, and separate lift-off roof-lid).
//   2. Valid `.3mf` OPC ZIP archive (reusing Three.js fflate zipSync) with separate
//      `body-and-baseplate` and `roof-lid` objects in millimetres.
//   3. Laser-cut contour/elevation SVG nested onto 600x300 mm sheet bounds
//      (#ff0000 cut / #0000ff score hairlines at stroke-width="0.1mm").

import { zipSync, strToU8 } from 'three/addons/libs/fflate.module.js';
import { ensureTessellation, escapeXml, fmtSvg } from './shared.mjs';

const MIN_SCALED_WALL_MM = 1.2;
const BASEPLATE_THICKNESS_MM = 2.6;
const BASEPLATE_MARGIN_MM = 5.0;
const LASER_SHEET_W_MM = 600;
const LASER_SHEET_H_MM = 300;
const DEGENERATE_AREA_EPS = 1e-9;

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
 * Serializes one indexed triangle mesh resource for 3MF Core XML.
 * @param {number} id
 * @param {string} name
 * @param {Float32Array} tris
 * @param {number} offsetX
 */
function build3MFObjectXml(id, name, tris, offsetX = 0) {
    /** @type {Map<string, number>} */
    const vertMap = new Map();
    /** @type {string[]} */
    const verts = [];
    /** @type {string[]} */
    const faces = [];

    const addVert = (x, y, z) => {
        const rx = Number((x + offsetX).toFixed(4));
        const ry = Number(y.toFixed(4));
        const rz = Number(z.toFixed(4));
        const key = `${rx},${ry},${rz}`;
        const existing = vertMap.get(key);
        if (existing !== undefined) return existing;
        const idx = verts.length;
        vertMap.set(key, idx);
        verts.push(`<vertex x="${rx}" y="${ry}" z="${rz}"/>`);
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
 * Packages `body` and `roof-lid` meshes into a valid OPC `.3mf` ZIP archive.
 * @param {Float32Array} bodyTris
 * @param {Float32Array} roofTris
 * @param {{ title: string, scale: number, roofOffsetXMm: number }} meta
 * @returns {Uint8Array}
 */
function build3MFArchive(bodyTris, roofTris, meta) {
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

    const objBody = build3MFObjectXml(1, 'body-and-baseplate', bodyTris, 0);
    const hasRoof = roofTris.length >= 9;
    const objRoof = hasRoof ? build3MFObjectXml(2, 'roof-lid', roofTris, meta.roofOffsetXMm) : '';
    const buildItems = hasRoof ? '<item objectid="1"/><item objectid="2"/>' : '<item objectid="1"/>';

    const modelXml =
        '<?xml version="1.0" encoding="UTF-8"?>' +
        '<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">' +
        `<metadata name="Title">${escapeXml(meta.title)}</metadata>` +
        `<metadata name="Scale">1:${meta.scale}</metadata>` +
        '<metadata name="Designer">Cantus Physical Study Model Exporter</metadata>' +
        `<resources>${objBody}${objRoof}</resources>` +
        `<build>${buildItems}</build>` +
        '</model>';

    return zipSync(
        {
            '[Content_Types].xml': strToU8(contentTypes),
            '_rels/.rels': strToU8(rels),
            '3D/3dmodel.model': strToU8(modelXml),
        },
        { level: 6 },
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
 * Generates watertight sectional 3MF + Binary STL study model and 600x300 mm laser-cut SVG.
 * @param {any} model
 * @param {any} [tess]
 * @param {{ scale?: 100 | 200 }} [options]
 */
export function buildStudyModel(model, tess = null, options = {}) {
    if (!model || typeof model !== 'object') {
        throw Error('buildStudyModel requires a valid BuildingModel.');
    }
    const scale = options.scale === 200 ? 200 : 100;
    const s = 1000 / scale; // metres -> mm at print scale
    const t = ensureTessellation(model, tess);
    const title = String(model.title || model.proposalId || 'Cantus');

    /** @type {number[]} */
    const bodyRaw = [];
    /** @type {number[]} */
    const roofRaw = [];
    let minScaledWallMm = Infinity;

    let minBodyX = Infinity, maxBodyX = -Infinity;
    let minBodyY = Infinity, maxBodyY = -Infinity;
    let minBodyZ = Infinity, maxBodyZ = -Infinity;

    const expandBody = (x0, x1, y0, y1, z0, z1) => {
        if (x0 < minBodyX) minBodyX = x0;
        if (x1 > maxBodyX) maxBodyX = x1;
        if (y0 < minBodyY) minBodyY = y0;
        if (y1 > maxBodyY) maxBodyY = y1;
        if (z0 < minBodyZ) minBodyZ = z0;
        if (z1 > maxBodyZ) maxBodyZ = z1;
    };

    const groupsByElement = new Map();
    for (const g of t.meshGroups || []) {
        if (!g?.elementId) continue;
        let list = groupsByElement.get(g.elementId);
        if (!list) {
            list = [];
            groupsByElement.set(g.elementId, list);
        }
        list.push(g);
    }

    for (const el of model.elements || []) {
        if (!el || el.kind === 'glazing' || el.kind === 'foliage' || el.kind === 'earth-mass') continue;
        const isRoof = el.kind === 'roof' || el.kind === 'lantern';
        const target = isRoof ? roofRaw : bodyRaw;
        const sol = el.solid || {};

        if (sol.shape === 'mesh') {
            // Convert curved/mesh solid into a closed watertight oriented shell or thickened proxy box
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
            } else {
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
                const vol = computeSignedVolume(elTris);
                if (vol < -1e-4) {
                    // Flip winding for consistent outward orientation
                    for (let i = 0; i + 8 < elTris.length; i += 9) {
                        const bx = elTris[i + 3], by = elTris[i + 4], bz = elTris[i + 5];
                        elTris[i + 3] = elTris[i + 6];
                        elTris[i + 4] = elTris[i + 7];
                        elTris[i + 5] = elTris[i + 8];
                        elTris[i + 6] = bx;
                        elTris[i + 7] = by;
                        elTris[i + 8] = bz;
                    }
                }
                const spanMin = Math.min(lMaxX - lMinX, lMaxY - lMinY, lMaxZ - lMinZ);
                if (Math.abs(vol) < 1e-3 || spanMin < MIN_SCALED_WALL_MM) {
                    // Guarantee printable watertight solid with minimum >= 1.2 mm thickness
                    const dx = Math.max(MIN_SCALED_WALL_MM, lMaxX - lMinX);
                    const dy = Math.max(MIN_SCALED_WALL_MM, lMaxY - lMinY);
                    const dz = Math.max(MIN_SCALED_WALL_MM, lMaxZ - lMinZ);
                    const cx = (lMinX + lMaxX) * 0.5;
                    const cy = (lMinY + lMaxY) * 0.5;
                    addWatertightBox(target, cx, cy, lMinZ, dx, dy, dz, 0);
                    minScaledWallMm = Math.min(minScaledWallMm, dx, dy, dz);
                    expandBody(cx - dx * 0.5, cx + dx * 0.5, cy - dy * 0.5, cy + dy * 0.5, lMinZ, lMinZ + dz);
                } else {
                    for (let i = 0; i < elTris.length; i++) target.push(elTris[i]);
                    minScaledWallMm = Math.min(minScaledWallMm, Math.max(MIN_SCALED_WALL_MM, spanMin));
                    expandBody(lMinX, lMaxX, lMinY, lMaxY, lMinZ, lMaxZ);
                }
            }
            continue;
        }

        if ((sol.shape === 'extruded-poly' || sol.shape === 'prism') && Array.isArray(sol.points) && sol.points.length >= 3) {
            const y0 = Array.isArray(sol.origin) && Number.isFinite(sol.origin[1]) ? sol.origin[1] : 0;
            const h = Math.max(MIN_SCALED_WALL_MM, (Number(sol.thickness) || 0.3) * s);
            const z0 = y0 * s;
            /** @type {[number, number][]} */
            const ring = sol.points.map((p) => [p[0] * s, -p[1] * s]);
            addWatertightPrism(target, ring, z0, z0 + h);
            minScaledWallMm = Math.min(minScaledWallMm, h);
            for (const p of ring) expandBody(p[0], p[0], p[1], p[1], z0, z0 + h);
            continue;
        }

        // Standard box / wedge / cylinder solid with minimum wall thickness clamped >= 1.2 mm
        let cx = 0, cy = 0, z0 = 0, dx = 0, dy = 0, dz = 0, rotZ = 0;
        if (Array.isArray(sol.origin) && Array.isArray(sol.size)) {
            const p = toMm([sol.origin[0], sol.origin[1], sol.origin[2]], s);
            cx = p[0];
            cy = p[1];
            z0 = p[2];
            dx = Math.max(MIN_SCALED_WALL_MM, Number(sol.size[0]) * s);
            dy = Math.max(MIN_SCALED_WALL_MM, Number(sol.size[2]) * s);
            dz = Math.max(MIN_SCALED_WALL_MM, Number(sol.size[1]) * s);
            rotZ = Number.isFinite(sol.rotationY) ? Number(sol.rotationY) : 0;
        } else if (el.bounds?.low && el.bounds?.high) {
            const lo = el.bounds.low;
            const hi = el.bounds.high;
            const p0 = toMm([lo[0], lo[1], hi[2]], s);
            const p1 = toMm([hi[0], hi[1], lo[2]], s);
            cx = (p0[0] + p1[0]) * 0.5;
            cy = (p0[1] + p1[1]) * 0.5;
            z0 = Math.min(p0[2], p1[2]);
            dx = Math.max(MIN_SCALED_WALL_MM, Math.abs(p1[0] - p0[0]));
            dy = Math.max(MIN_SCALED_WALL_MM, Math.abs(p1[1] - p0[1]));
            dz = Math.max(MIN_SCALED_WALL_MM, Math.abs(p1[2] - p0[2]));
        } else {
            continue;
        }

        minScaledWallMm = Math.min(minScaledWallMm, dx, dy, dz);
        addWatertightBox(target, cx, cy, z0, dx, dy, dz, rotZ);
        expandBody(cx - dx * 0.5, cx + dx * 0.5, cy - dy * 0.5, cy + dy * 0.5, z0, z0 + dz);
    }

    // Fallback safety if a model has no solid bounds
    if (!Number.isFinite(minBodyX)) {
        minBodyX = -10; maxBodyX = 10; minBodyY = -10; maxBodyY = 10; minBodyZ = 0; maxBodyZ = 10;
    }

    // Shift everything vertically so baseplate bottom sits cleanly at z = 0
    const zShift = BASEPLATE_THICKNESS_MM - minBodyZ;
    for (let i = 2; i < bodyRaw.length; i += 3) bodyRaw[i] += zShift;
    for (let i = 2; i < roofRaw.length; i += 3) roofRaw[i] += zShift;

    // Add manifold solid baseplate (>= 2.4 mm thick) + embossed title & scale label
    const bpMinX = minBodyX - BASEPLATE_MARGIN_MM;
    const bpMaxX = maxBodyX + BASEPLATE_MARGIN_MM;
    const bpMinY = minBodyY - BASEPLATE_MARGIN_MM - 5.0; // extra front apron for title & scale plaque
    const bpMaxY = maxBodyY + BASEPLATE_MARGIN_MM;
    const bpW = bpMaxX - bpMinX;
    const bpD = bpMaxY - bpMinY;
    addWatertightBox(bodyRaw, (bpMinX + bpMaxX) * 0.5, (bpMinY + bpMaxY) * 0.5, 0, bpW, bpD, BASEPLATE_THICKNESS_MM, 0);
    const labelText = `${String(model.proposalId || 'CANTUS')} 1:${scale}`;
    addBaseplateLabel(bodyRaw, labelText, bpMinX + 4, bpMinY + 1.5, BASEPLATE_THICKNESS_MM, bpW - 8);

    // Ensure roof-lid rests flat on z = 0 for easy 3D printing side-by-side
    let roofMinZ = Infinity;
    for (let i = 2; i < roofRaw.length; i += 3) {
        if (roofRaw[i] < roofMinZ) roofMinZ = roofRaw[i];
    }
    if (Number.isFinite(roofMinZ)) {
        for (let i = 2; i < roofRaw.length; i += 3) roofRaw[i] -= roofMinZ;
    }

    const bodyTris = new Float32Array(bodyRaw);
    const roofTris = new Float32Array(roofRaw);

    const roofOffsetXMm = bpW + 12;
    const bodyStl = writeBinarySTL(bodyTris, `Cantus ${model.proposalId || 'model'} 1:${scale} body+baseplate mm`);
    const roofLidStl = writeBinarySTL(roofTris, `Cantus ${model.proposalId || 'model'} 1:${scale} roof-lid mm`);
    const threeMfBytes = build3MFArchive(bodyTris, roofTris, { title, scale, roofOffsetXMm });

    const laserSvg = buildLaserCutSVG(model, scale, {
        minX: bpMinX,
        maxX: bpMaxX,
        minY: bpMinY,
        maxY: bpMaxY,
        maxZ: maxBodyZ + zShift,
    });

    const signedVolumeBodyMm3 = computeSignedVolume(bodyTris);
    const signedVolumeRoofLidMm3 = computeSignedVolume(roofTris);

    return {
        scale,
        bodyStl,
        roofLidStl,
        threeMfBytes,
        laserSvg,
        stats: {
            scale,
            minScaledWallMm: Number.isFinite(minScaledWallMm) ? Number(minScaledWallMm.toFixed(3)) : MIN_SCALED_WALL_MM,
            baseplateThicknessMm: BASEPLATE_THICKNESS_MM,
            bodyTriangles: Math.floor(bodyTris.length / 9),
            roofLidTriangles: Math.floor(roofTris.length / 9),
            totalTriangles: Math.floor((bodyTris.length + roofTris.length) / 9),
            signedVolumeBodyMm3: Number(signedVolumeBodyMm3.toFixed(2)),
            signedVolumeRoofLidMm3: Number(signedVolumeRoofLidMm3.toFixed(2)),
            sheetWidthMm: LASER_SHEET_W_MM,
            sheetHeightMm: LASER_SHEET_H_MM,
        },
    };
}
