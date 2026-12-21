// @ts-check
// Render-only instanced botanical courtyard foliage for Cantus (`cantus/architecture/2`).
// Follows the render-only lifecycle pattern of `water-surface.mjs`:
//   - Zero impact on picking, CAD/GLB/DXF export, or canonical triangle metrics.
//   - Procedural olive/cypress leaf-sprig alpha-cutout texture (zero external assets).
//   - Single THREE.InstancedMesh across all courtyard trees (1 draw call total).
//   - Spherical-bent radial canopy normals + per-instance crown self-AO tinting.
//   - WebGPU MeshStandardNodeMaterial with TSL backlit subsurface translucency & gentle wind sway
//     (`uWindStrength = 0` when `reducedMotion: true`), with clean MeshStandardMaterial fallback.

import * as T from 'three';
import { MeshStandardNodeMaterial } from 'three/webgpu';
import {
    uniform,
    float,
    vec3,
    sin,
    cos,
    dot,
    clamp as tslClamp,
    pow,
    mix,
    normalize,
    time,
    positionLocal,
    positionWorld,
    normalLocal,
    cameraPosition,
    instanceIndex,
    instanceColor,
    instancedBufferAttribute,
    transformNormalToView,
    texture,
    uv,
} from 'three/tsl';

export const FOLIAGE_QUALITY_COUNTS = Object.freeze({
    low: 55,
    default: 110,
    high: 170,
});

const DEFAULT_SUN_DIR = Object.freeze([0.83, 0.53, 0.176]);
const CLAY_PLASTER_HEX = 0xe6e2da;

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
 * Deterministic Mulberry32 PRNG.
 * @param {number} seed
 */
function makeRng(seed) {
    let s = (Math.floor(seed) | 0) || 1337;
    return () => {
        s = (s + 0x6d2b79f5) | 0;
        let t = Math.imul(s ^ (s >>> 15), 1 | s);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

/**
 * Normalize sun direction input (`[x,y,z]` or `THREE.Vector3`) to a unit `[x, y, z]` tuple.
 * @param {any} dir
 * @returns {[number, number, number]}
 */
function normalizeSunDir(dir) {
    let x = DEFAULT_SUN_DIR[0];
    let y = DEFAULT_SUN_DIR[1];
    let z = DEFAULT_SUN_DIR[2];
    if (dir?.isVector3) {
        x = finite(dir.x, x);
        y = finite(dir.y, y);
        z = finite(dir.z, z);
    } else if (Array.isArray(dir) && dir.length >= 3) {
        x = finite(dir[0], x);
        y = finite(dir[1], y);
        z = finite(dir[2], z);
    }
    const len = Math.hypot(x, y, z);
    if (!(len > 1e-6)) return [DEFAULT_SUN_DIR[0], DEFAULT_SUN_DIR[1], DEFAULT_SUN_DIR[2]];
    return [x / len, y / len, z / len];
}

// --- 1. Deterministic Olive / Cypress Leaf-Sprig Botanical Descriptor & Texture ---

/**
 * Build deterministic botanical sprig geometry in normalized [0, 1]^2 UV space:
 * 1 central slightly curved woody stem, 2 delicate side twiglets, and 18 tapered
 * lanceolate olive/cypress leaves with midrib veins and muted architectural olive-sage tones.
 */
function buildBotanicalSprigSpec() {
    /** @type {Array<{ x0: number, y0: number, cx: number, cy: number, x1: number, y1: number, width: number }>} */
    const stems = [
        // Main slightly arched stem (bottom -> top)
        { x0: 0.50, y0: 0.05, cx: 0.48, cy: 0.50, x1: 0.51, y1: 0.89, width: 0.014 },
        // Left sub-twig
        { x0: 0.49, y0: 0.34, cx: 0.36, cy: 0.48, x1: 0.25, y1: 0.67, width: 0.009 },
        // Right sub-twig
        { x0: 0.49, y0: 0.38, cx: 0.63, cy: 0.52, x1: 0.75, y1: 0.69, width: 0.009 },
    ];

    /**
     * Evaluate quadratic bezier point & tangent along a stem.
     * @param {{ x0: number, y0: number, cx: number, cy: number, x1: number, y1: number }} st
     * @param {number} t
     */
    const stemAt = (st, t) => {
        const it = 1 - t;
        const x = it * it * st.x0 + 2 * it * t * st.cx + t * t * st.x1;
        const y = it * it * st.y0 + 2 * it * t * st.cy + t * t * st.y1;
        const tx = 2 * it * (st.cx - st.x0) + 2 * t * (st.x1 - st.cx);
        const ty = 2 * it * (st.cy - st.y0) + 2 * t * (st.y1 - st.cy);
        const ang = Math.atan2(ty, tx);
        return { x, y, ang };
    };

    // Curated muted Mediterranean olive/cypress leaf palette (zero neon green: G - max(R,B) <= 22)
    /** @type {Array<[number, number, number]>} */
    const leafPalette = [
        [94, 108, 76],  // classic olive leaf
        [106, 118, 86], // sunlit dusty sage-olive
        [82, 95, 66],   // deep cypress olive
        [114, 123, 94], // silvery olive underside
        [98, 110, 78],  // warm mineral olive
    ];

    /**
     * @type {Array<{
     *   bx: number, by: number, angle: number, len: number, halfW: number,
     *   rgb: [number, number, number], midribRgb: [number, number, number]
     * }>}
     */
    const leaves = [];

    /**
     * @param {number} bx
     * @param {number} by
     * @param {number} angle
     * @param {number} len
     * @param {number} halfW
     * @param {number} palIdx
     */
    const pushLeaf = (bx, by, angle, len, halfW, palIdx) => {
        const base = leafPalette[((palIdx % leafPalette.length) + leafPalette.length) % leafPalette.length];
        /** @type {[number, number, number]} */
        const midribRgb = [
            Math.min(152, Math.round(base[0] * 1.18 + 10)),
            Math.min(156, Math.round(base[1] * 1.16 + 10)),
            Math.min(126, Math.round(base[2] * 1.15 + 8)),
        ];
        leaves.push({ bx, by, angle, len, halfW, rgb: base, midribRgb });
    };

    // 1. Main central twig: 4 decussate pairs + 1 terminal apical leaf (9 leaves)
    const mainNodes = [
        { t: 0.18, spread: 0.94, len: 0.27, hw: 0.062 },
        { t: 0.39, spread: 0.82, len: 0.29, hw: 0.066 },
        { t: 0.60, spread: 0.68, len: 0.27, hw: 0.060 },
        { t: 0.79, spread: 0.54, len: 0.23, hw: 0.052 },
    ];
    mainNodes.forEach((n, idx) => {
        const pt = stemAt(stems[0], n.t);
        pushLeaf(pt.x, pt.y, pt.ang + n.spread, n.len, n.hw, idx);
        pushLeaf(pt.x, pt.y, pt.ang - n.spread, n.len * 0.96, n.hw * 0.96, idx + 2);
    });
    const apex = stemAt(stems[0], 0.95);
    pushLeaf(apex.x, apex.y, apex.ang + 0.04, 0.21, 0.048, 1);

    // 2. Left side twiglet: 2 opposite pairs + 1 terminal leaf (5 leaves)
    const leftNodes = [
        { t: 0.34, spread: 0.74, len: 0.23, hw: 0.052 },
        { t: 0.68, spread: 0.56, len: 0.21, hw: 0.048 },
    ];
    leftNodes.forEach((n, idx) => {
        const pt = stemAt(stems[1], n.t);
        pushLeaf(pt.x, pt.y, pt.ang + n.spread, n.len, n.hw, idx + 3);
        pushLeaf(pt.x, pt.y, pt.ang - n.spread * 0.9, n.len * 0.92, n.hw * 0.92, idx + 1);
    });
    const leftTip = stemAt(stems[1], 0.96);
    pushLeaf(leftTip.x, leftTip.y, leftTip.ang + 0.06, 0.20, 0.046, 0);

    // 3. Right side twiglet: 2 opposite pairs + 1 terminal leaf (5 leaves -> 19 leaves total)
    const rightNodes = [
        { t: 0.32, spread: 0.74, len: 0.23, hw: 0.052 },
        { t: 0.66, spread: 0.56, len: 0.21, hw: 0.048 },
    ];
    rightNodes.forEach((n, idx) => {
        const pt = stemAt(stems[2], n.t);
        pushLeaf(pt.x, pt.y, pt.ang - n.spread, n.len, n.hw, idx + 2);
        pushLeaf(pt.x, pt.y, pt.ang + n.spread * 0.9, n.len * 0.92, n.hw * 0.92, idx + 4);
    });
    const rightTip = stemAt(stems[2], 0.96);
    pushLeaf(rightTip.x, rightTip.y, rightTip.ang - 0.05, 0.20, 0.046, 3);

    return { stems, leaves };
}

/**
 * Pure-JS RGBA rasterizer for the olive/cypress leaf sprig (Node / headless fallback,
 * also used to build crisp alpha-cutout clay mask textures).
 * @param {number} size
 * @param {{ clayMask?: boolean }} [opts]
 * @returns {Uint8Array}
 */
function rasterizeLeafSprigRGBA(size, opts = {}) {
    const w = Math.max(32, size | 0);
    const data = new Uint8Array(w * w * 4);
    const { stems, leaves } = buildBotanicalSprigSpec();
    const clayMask = Boolean(opts.clayMask);
    const pixelStep = 1 / w;

    /**
     * Composite a pixel over existing RGBA with smooth alpha blending.
     * @param {number} ix
     * @param {number} iy
     * @param {number} r
     * @param {number} g
     * @param {number} b
     * @param {number} a
     */
    const blendPixel = (ix, iy, r, g, b, a) => {
        if (ix < 0 || ix >= w || iy < 0 || iy >= w || a <= 0.002) return;
        const off = (iy * w + ix) * 4;
        const dstA = data[off + 3] / 255;
        const outA = a + dstA * (1 - a);
        if (outA <= 1e-4) return;
        const srcR = clayMask ? 230 : r;
        const srcG = clayMask ? 226 : g;
        const srcB = clayMask ? 218 : b;
        data[off] = clamp(Math.round((srcR * a + data[off] * dstA * (1 - a)) / outA), 0, 255);
        data[off + 1] = clamp(Math.round((srcG * a + data[off + 1] * dstA * (1 - a)) / outA), 0, 255);
        data[off + 2] = clamp(Math.round((srcB * a + data[off + 2] * dstA * (1 - a)) / outA), 0, 255);
        data[off + 3] = clamp(Math.round(outA * 255), 0, 255);
    };

    // 1. Rasterize woody olive twigs (dark muted umber-bark #524537)
    for (const st of stems) {
        const steps = Math.max(32, Math.ceil(w * 0.6));
        const rad = st.width * 0.5;
        for (let s = 0; s <= steps; s++) {
            const t = s / steps;
            const it = 1 - t;
            const px = it * it * st.x0 + 2 * it * t * st.cx + t * t * st.x1;
            const py = it * it * st.y0 + 2 * it * t * st.cy + t * t * st.y1;
            const rCur = rad * (1.15 - 0.55 * t);
            const pad = rCur + pixelStep * 1.5;
            const xMin = Math.max(0, Math.floor((px - pad) * w));
            const xMax = Math.min(w - 1, Math.ceil((px + pad) * w));
            const yMin = Math.max(0, Math.floor((py - pad) * w));
            const yMax = Math.min(w - 1, Math.ceil((py + pad) * w));
            for (let iy = yMin; iy <= yMax; iy++) {
                const v = (iy + 0.5) / w;
                for (let ix = xMin; ix <= xMax; ix++) {
                    const u = (ix + 0.5) / w;
                    const dist = Math.hypot(u - px, v - py);
                    const cov = clamp((rCur - dist) / (pixelStep * 1.35) + 0.5, 0, 1);
                    if (cov > 0) {
                        blendPixel(ix, iy, 82, 70, 56, cov);
                    }
                }
            }
        }
    }

    // 2. Rasterize tapered lanceolate leaves with central midrib vein & natural shading
    for (const lf of leaves) {
        const cosA = Math.cos(lf.angle);
        const sinA = Math.sin(lf.angle);
        // Tight bounding box around the oriented lanceolate leaf
        const cx = lf.bx + cosA * lf.len * 0.5;
        const cy = lf.by + sinA * lf.len * 0.5;
        const boundR = Math.hypot(lf.len * 0.52, lf.halfW * 1.25) + pixelStep * 2;
        const xMin = Math.max(0, Math.floor((cx - boundR) * w));
        const xMax = Math.min(w - 1, Math.ceil((cx + boundR) * w));
        const yMin = Math.max(0, Math.floor((cy - boundR) * w));
        const yMax = Math.min(w - 1, Math.ceil((cy + boundR) * w));

        for (let iy = yMin; iy <= yMax; iy++) {
            const v = (iy + 0.5) / w;
            for (let ix = xMin; ix <= xMax; ix++) {
                const u = (ix + 0.5) / w;
                const dx = u - lf.bx;
                const dy = v - lf.by;
                // Project into leaf-local coordinates: along (0..len), across (-halfW..+halfW)
                const along = dx * cosA + dy * sinA;
                if (along < -pixelStep * 2 || along > lf.len + pixelStep * 2) continue;
                const across = -dx * sinA + dy * cosA;
                const s = clamp(along / lf.len, 0, 1);
                // Tapered olive lanceolate profile: narrower at petiole, fullest at ~42%, pointed apex
                const profile = Math.sin(Math.pow(s, 0.78) * Math.PI);
                const maxHalfW = lf.halfW * profile;
                const distEdge = Math.abs(across) - maxHalfW;
                const cov = clamp(-distEdge / (pixelStep * 1.45) + 0.5, 0, 1);
                if (cov <= 0.002) continue;

                // Subtle leaf shading: slightly sunlit tip & upper lamina, darker petiole base, pale midrib vein
                const veinDist = Math.abs(across) / Math.max(pixelStep * 1.4, lf.halfW * 0.14);
                const veinFactor = clamp(1 - veinDist, 0, 1) * (1 - s * 0.45);
                const halfShade = across >= 0 ? 1.05 : 0.93;
                const tipLight = 0.88 + 0.22 * s;
                const r = (lf.rgb[0] * halfShade * tipLight) * (1 - veinFactor * 0.45) + lf.midribRgb[0] * (veinFactor * 0.45);
                const g = (lf.rgb[1] * halfShade * tipLight) * (1 - veinFactor * 0.45) + lf.midribRgb[1] * (veinFactor * 0.45);
                const b = (lf.rgb[2] * halfShade * tipLight) * (1 - veinFactor * 0.45) + lf.midribRgb[2] * (veinFactor * 0.45);
                blendPixel(ix, iy, r, g, b, cov);
            }
        }
    }

    return data;
}

/**
 * Deterministically generate a procedural olive/cypress botanical leaf-sprig alpha-cutout texture.
 * Uses CanvasTexture in the browser and a safe DataTexture fallback in Node/headless.
 *
 * @param {number} [size=256]
 * @returns {T.Texture}
 */
export function generateLeafSprigTexture(size = 256) {
    const dim = Math.max(32, Math.min(1024, Math.round(finite(size, 256))));

    if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
        const canvas = document.createElement('canvas');
        canvas.width = dim;
        canvas.height = dim;
        const ctx = canvas.getContext?.('2d');
        if (ctx) {
            ctx.clearRect(0, 0, dim, dim);
            const { stems, leaves } = buildBotanicalSprigSpec();
            // Canvas Y=0 is top while UV Y=0 is bottom; map UV (u, v) -> canvas (u*dim, (1-v)*dim)
            const toX = (u) => u * dim;
            const toY = (v) => (1 - v) * dim;

            // 1. Woody twigs
            ctx.lineCap = 'round';
            ctx.strokeStyle = '#524638';
            for (const st of stems) {
                ctx.lineWidth = Math.max(1.2, st.width * dim);
                ctx.beginPath();
                ctx.moveTo(toX(st.x0), toY(st.y0));
                ctx.quadraticCurveTo(toX(st.cx), toY(st.cy), toX(st.x1), toY(st.y1));
                ctx.stroke();
            }

            // 2. Tapered lanceolate olive/cypress leaves with midrib veins
            for (const lf of leaves) {
                ctx.save();
                ctx.translate(toX(lf.bx), toY(lf.by));
                // Negate angle for inverted canvas Y axis
                ctx.rotate(-lf.angle);
                const L = lf.len * dim;
                const W = lf.halfW * dim;

                const grad = ctx.createLinearGradient(0, -W, L, W);
                const [r, g, b] = lf.rgb;
                grad.addColorStop(0, `rgb(${Math.round(r * 0.85)},${Math.round(g * 0.85)},${Math.round(b * 0.85)})`);
                grad.addColorStop(0.55, `rgb(${r},${g},${b})`);
                grad.addColorStop(1, `rgb(${Math.min(148, Math.round(r * 1.12))},${Math.min(154, Math.round(g * 1.11))},${Math.min(120, Math.round(b * 1.1))})`);

                ctx.fillStyle = grad;
                ctx.beginPath();
                ctx.moveTo(0, 0);
                ctx.bezierCurveTo(L * 0.24, -W * 1.18, L * 0.66, -W * 0.92, L, 0);
                ctx.bezierCurveTo(L * 0.66, W * 0.92, L * 0.24, W * 1.18, 0, 0);
                ctx.closePath();
                ctx.fill();

                // Crisp pale central midrib vein
                ctx.strokeStyle = `rgba(${lf.midribRgb[0]},${lf.midribRgb[1]},${lf.midribRgb[2]},0.65)`;
                ctx.lineWidth = Math.max(0.8, W * 0.14);
                ctx.beginPath();
                ctx.moveTo(L * 0.04, 0);
                ctx.lineTo(L * 0.88, 0);
                ctx.stroke();

                ctx.restore();
            }

            const tex = new T.CanvasTexture(canvas);
            tex.colorSpace = T.SRGBColorSpace;
            tex.wrapS = T.ClampToEdgeWrapping;
            tex.wrapT = T.ClampToEdgeWrapping;
            tex.generateMipmaps = true;
            tex.minFilter = T.LinearMipmapLinearFilter;
            tex.magFilter = T.LinearFilter;
            tex.anisotropy = 4;
            tex.needsUpdate = true;
            return tex;
        }
    }

    const rgba = rasterizeLeafSprigRGBA(dim);
    const tex = new T.DataTexture(rgba, dim, dim, T.RGBAFormat);
    tex.colorSpace = T.SRGBColorSpace;
    tex.wrapS = T.ClampToEdgeWrapping;
    tex.wrapT = T.ClampToEdgeWrapping;
    tex.generateMipmaps = true;
    tex.minFilter = T.LinearMipmapLinearFilter;
    tex.magFilter = T.LinearFilter;
    tex.needsUpdate = true;
    return tex;
}

/**
 * Create a clean plaster-white alpha-cutout mask texture for fallback clay mode.
 * @param {number} size
 * @returns {T.DataTexture}
 */
function generateClayMaskTexture(size = 128) {
    const dim = Math.max(32, Math.min(256, Math.round(finite(size, 128))));
    const rgba = rasterizeLeafSprigRGBA(dim, { clayMask: true });
    const tex = new T.DataTexture(rgba, dim, dim, T.RGBAFormat);
    tex.colorSpace = T.SRGBColorSpace;
    tex.wrapS = T.ClampToEdgeWrapping;
    tex.wrapT = T.ClampToEdgeWrapping;
    tex.generateMipmaps = true;
    tex.minFilter = T.LinearMipmapLinearFilter;
    tex.magFilter = T.LinearFilter;
    tex.needsUpdate = true;
    return tex;
}

// --- 2. Compact Crossed / Bent 3-Quad Botanical Cluster Card Geometry (6 Triangles) ---

/**
 * Build a compact 3-quad botanical cluster card (6 triangles, 12 vertices) with
 * spherical-dome local normals centered on +Y so aligning each instance's +Y axis with
 * the canopy's radial outward direction yields smooth wrapped tree-crown lighting.
 */
function createClusterCardGeometry() {
    const positions = [];
    const normals = [];
    const uvs = [];
    const indices = [];

    const halfW = 0.48;
    const yBot = -0.34;
    const yTop = 0.54;
    const tilt = 0.26; // ~15 deg outward cup/tilt so top-down and low-angle views stay full

    for (let q = 0; q < 3; q++) {
        const yaw = (q / 3) * Math.PI + q * 0.08;
        const c = Math.cos(yaw);
        const s = Math.sin(yaw);
        const yOff = (q - 1) * 0.045;
        const baseIdx = q * 4;

        // Quad corners in local space: slight outward lean along perpendicular (-s, c)
        const leanX = -s * tilt * 0.35;
        const leanZ = c * tilt * 0.35;

        const verts = [
            [-halfW * c, yBot + yOff, -halfW * s, 0, 0],
            [halfW * c, yBot + yOff, halfW * s, 1, 0],
            [halfW * c + leanX, yTop + yOff, halfW * s + leanZ, 1, 1],
            [-halfW * c + leanX, yTop + yOff, -halfW * s + leanZ, 0, 1],
        ];

        for (const [vx, vy, vz, u, v] of verts) {
            positions.push(vx, vy, vz);
            // Spherical-dome local normal around +Y so instance orientation maps it radially outward
            const nx = vx * 0.42;
            const ny = 0.90 + vy * 0.18;
            const nz = vz * 0.42;
            const nl = Math.hypot(nx, ny, nz) || 1;
            normals.push(nx / nl, ny / nl, nz / nl);
            uvs.push(u, v);
        }

        indices.push(
            baseIdx, baseIdx + 1, baseIdx + 2,
            baseIdx, baseIdx + 2, baseIdx + 3,
        );
    }

    const geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
    geo.setAttribute('normal', new T.Float32BufferAttribute(normals, 3));
    geo.setAttribute('uv', new T.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeBoundingSphere();
    geo.computeBoundingBox();
    return geo;
}

// --- 3. Instanced Botanical Foliage Factory ---

/**
 * Create render-only instanced botanical foliage across all courtyard tree canopies
 * in ONE single THREE.InstancedMesh draw call.
 *
 * @param {Array<{
 *   id?: string,
 *   roomId?: string,
 *   cx: number,
 *   cy: number,
 *   cz: number,
 *   rx: number,
 *   ry: number,
 *   rz: number,
 *   seed?: number,
 * }>} treeCanopies
 * @param {{
 *   quality?: 'low' | 'default' | 'high' | string,
 *   textureSize?: number,
 *   reducedMotion?: boolean,
 *   clayMode?: boolean,
 *   sunDirection?: any,
 *   sun?: any,
 *   useNodeMaterial?: boolean,
 *   webgpu?: boolean,
 * }} [options]
 */
export function createInstancedFoliage(treeCanopies, options = {}) {
    const group = new T.Group();
    group.name = 'cantus-foliage-instanced';
    group.userData = { renderOnly: true, foliageInstanced: true };

    const validCanopies = Array.isArray(treeCanopies)
        ? treeCanopies.filter(
              (c) =>
                  c &&
                  Number.isFinite(c.cx) &&
                  Number.isFinite(c.cy) &&
                  Number.isFinite(c.cz) &&
                  Number.isFinite(c.rx) &&
                  Number.isFinite(c.ry) &&
                  Number.isFinite(c.rz) &&
                  c.rx > 0.05 &&
                  c.ry > 0.05 &&
                  c.rz > 0.05,
          )
        : [];

    if (validCanopies.length === 0) {
        return {
            group,
            mesh: null,
            treeCount: 0,
            instanceCount: 0,
            setReducedMotion() {},
            setClayMode() {},
            setSunDirection() {},
            dispose() {
                group.clear();
            },
        };
    }

    const quality =
        options.quality === 'low' || options.quality === 'high' ? options.quality : 'default';
    const perTreeCount = FOLIAGE_QUALITY_COUNTS[quality] || FOLIAGE_QUALITY_COUNTS.default;
    const totalInstances = validCanopies.length * perTreeCount;
    const texSize = Number.isFinite(options.textureSize)
        ? Math.max(32, Math.round(options.textureSize))
        : quality === 'low'
          ? 128
          : 256;

    const sprigTexture = generateLeafSprigTexture(texSize);
    const geometry = createClusterCardGeometry();

    // Per-instance world-space radial canopy normals for smooth spherical & backlit TSL shading
    const canopyNormalArray = new Float32Array(totalInstances * 3);
    const canopyNormalAttr = new T.InstancedBufferAttribute(canopyNormalArray, 3);
    geometry.setAttribute('aCanopyNormal', canopyNormalAttr);

    const sunArr = normalizeSunDir(options.sunDirection ?? options.sun);
    let reducedMotion = Boolean(options.reducedMotion);
    let clayMode = Boolean(options.clayMode);

    // Choose MeshStandardNodeMaterial on WebGPU/browser when useNodeMaterial !== false;
    // clean MeshStandardMaterial fallback on WebGL2/headless.
    const isBrowser = typeof document !== 'undefined';
    const wantNodeMaterial =
        options.useNodeMaterial === true ||
        (options.useNodeMaterial !== false &&
            (options.webgpu === true || (isBrowser && options.webgpu !== false)));

    /** @type {any} */
    let nodeUniforms = null;
    /** @type {T.Material} */
    let archMaterial;
    /** @type {T.Material | null} */
    let clayFallbackMaterial = null;
    /** @type {T.Texture | null} */
    let clayMaskTexture = null;

    if (wantNodeMaterial) {
        try {
            const uWindStrength = uniform(reducedMotion ? 0.0 : 1.0, 'float');
            const uSunDir = uniform(new T.Vector3(sunArr[0], sunArr[1], sunArr[2]), 'vec3');
            const uClayMode = uniform(clayMode ? 1.0 : 0.0, 'float');
            const uSssIntensity = uniform(0.32, 'float');

            const mat = new MeshStandardNodeMaterial({
                name: 'foliage-instanced-node',
                map: sprigTexture,
                alphaTest: 0.42,
                side: T.DoubleSide,
                roughness: 0.78,
                metalness: 0.0,
                envMapIntensity: 0.42,
            });

            // Gentle dual-harmonic TSL wind sway anchored more tightly at sprig base (uv.y = 0)
            const phase = float(instanceIndex).mul(1.731);
            const tipWeight = tslClamp(uv().y, float(0.0), float(1.0));
            const swayX = sin(time.mul(1.35).add(phase))
                .mul(0.032)
                .add(sin(time.mul(2.85).add(phase.mul(2.1))).mul(0.011));
            const swayY = sin(time.mul(1.65).add(phase.mul(0.83))).mul(0.012);
            const swayZ = cos(time.mul(1.12).add(phase.mul(1.37))).mul(0.026);
            mat.positionNode = positionLocal.add(
                vec3(swayX, swayY, swayZ).mul(tipWeight).mul(uWindStrength),
            );

            // Spherical-bent outward canopy normal (consistent on both sides of DoubleSide cards)
            mat.normalNode = transformNormalToView(normalLocal).normalize();

            // Natural olive sprig albedo × per-instance crown AO tint, seamlessly swapping to clay plaster
            const texSample = texture(sprigTexture, uv());
            const clayCol = new T.Color(CLAY_PLASTER_HEX);
            const clayVec = vec3(clayCol.r, clayCol.g, clayCol.b);
            mat.colorNode = mix(texSample.rgb.mul(instanceColor), clayVec, uClayMode);
            mat.opacityNode = texSample.a;
            mat.roughnessNode = mix(float(0.78), float(0.90), uClayMode);

            // Subtle warm backlit olive subsurface translucency approximation (disabled in clay / night)
            const canopyN = normalize(instancedBufferAttribute(canopyNormalAttr));
            const viewDir = normalize(cameraPosition.sub(positionWorld));
            const backLight = pow(tslClamp(dot(viewDir, uSunDir.negate()), float(0.0), float(1.0)), float(3.0));
            const wrapLight = tslClamp(dot(canopyN, uSunDir).mul(0.5).add(0.5), float(0.0), float(1.0));
            const sunElev = tslClamp(uSunDir.y, float(0.0), float(1.0));
            const sssFactor = backLight
                .mul(0.55)
                .add(wrapLight.mul(0.18))
                .mul(sunElev)
                .mul(uSssIntensity)
                .mul(float(1.0).sub(uClayMode));
            mat.emissiveNode = vec3(0.44, 0.48, 0.24).mul(sssFactor);

            archMaterial = mat;
            nodeUniforms = { uWindStrength, uSunDir, uClayMode, uSssIntensity };
        } catch {
            nodeUniforms = null;
            archMaterial = new T.MeshStandardMaterial({
                name: 'foliage-instanced-standard',
                map: sprigTexture,
                alphaTest: 0.42,
                side: T.DoubleSide,
                roughness: 0.78,
                metalness: 0.0,
                envMapIntensity: 0.42,
            });
        }
    } else {
        archMaterial = new T.MeshStandardMaterial({
            name: 'foliage-instanced-standard',
            map: sprigTexture,
            alphaTest: 0.42,
            side: T.DoubleSide,
            roughness: 0.78,
            metalness: 0.0,
            envMapIntensity: 0.42,
        });
    }

    archMaterial.userData = {
        materialKey: 'foliage',
        renderOnly: true,
        foliageInstanced: true,
    };

    const mesh = new T.InstancedMesh(geometry, archMaterial, totalInstances);
    mesh.name = 'cantus-foliage-clusters';
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.userData = {
        materialKey: 'foliage',
        renderOnly: true,
        foliageInstanced: true,
        treeCount: validCanopies.length,
    };

    // Populate cluster instances organically across every courtyard tree ellipsoid
    const dummyPos = new T.Vector3();
    const dummyScale = new T.Vector3();
    const dummyQuat = new T.Quaternion();
    const rollQuat = new T.Quaternion();
    const tiltQuat = new T.Quaternion();
    const dummyMat = new T.Matrix4();
    const upVec = new T.Vector3(0, 1, 0);
    const radialVec = new T.Vector3();
    const wobbleAxis = new T.Vector3();
    const instColor = new T.Color();

    let cursor = 0;
    for (let tIdx = 0; tIdx < validCanopies.length; tIdx++) {
        const canopy = validCanopies[tIdx];
        const seed = finite(canopy.seed, (tIdx + 1) * 97);
        const rng = makeRng(seed * 7919 + 17);
        const crownRot = (seed % 7) * 0.45;
        const cosR = Math.cos(crownRot);
        const sinR = Math.sin(crownRot);

        // Mirror the asymmetric multi-lobe silhouette of craft.mjs emitArchitecturalTreeCanopy
        const lobes = [
            { ox: 0.0, oy: 0.12, oz: 0.0, sx: 0.80, sy: 0.72, sz: 0.80, weight: 0.40 },
            { ox: 0.44, oy: -0.10, oz: 0.20, sx: 0.56, sy: 0.48, sz: 0.56, weight: 0.17 },
            { ox: -0.40, oy: -0.05, oz: -0.28, sx: 0.54, sy: 0.46, sz: 0.54, weight: 0.16 },
            { ox: 0.14, oy: 0.26, oz: -0.36, sx: 0.50, sy: 0.44, sz: 0.50, weight: 0.14 },
            { ox: -0.24, oy: 0.34, oz: 0.30, sx: 0.46, sy: 0.42, sz: 0.46, weight: 0.13 },
        ];
        const meanR = Math.cbrt(canopy.rx * canopy.ry * canopy.rz);
        const baseCardScale = clamp(meanR * 0.58, 0.42, 0.88);

        for (let i = 0; i < perTreeCount; i++) {
            // Select lobe deterministically by cumulative weight
            const pick = rng();
            let acc = 0;
            let lobe = lobes[0];
            for (const cand of lobes) {
                acc += cand.weight;
                if (pick <= acc) {
                    lobe = cand;
                    break;
                }
            }

            // Uniform direction on unit sphere with shell-weighted radius so outer crown is lush
            // while interior core provides shadowed botanical depth
            const uDir = rng() * 2 - 1;
            const phi = rng() * Math.PI * 2;
            const sinTheta = Math.sqrt(Math.max(0, 1 - uDir * uDir));
            const sx = sinTheta * Math.cos(phi);
            const sy = uDir;
            const sz = sinTheta * Math.sin(phi);
            const rShell = 0.34 + 0.66 * Math.pow(rng(), 0.52);

            const lx = lobe.ox * canopy.rx;
            const lz = lobe.oz * canopy.rz;
            const lobeWx = lx * cosR - lz * sinR;
            const lobeWz = lx * sinR + lz * cosR;

            const dx = lobeWx + sx * rShell * lobe.sx * canopy.rx;
            const dy = lobe.oy * canopy.ry + sy * rShell * lobe.sy * canopy.ry;
            const dz = lobeWz + sz * rShell * lobe.sz * canopy.rz;

            dummyPos.set(canopy.cx + dx, canopy.cy + dy, canopy.cz + dz);

            // Spherical-bent outward canopy normal from crown center (with gentle upward sky bias)
            const nx = dx / (canopy.rx * canopy.rx);
            const ny = dy / (canopy.ry * canopy.ry) + 0.28 / canopy.ry;
            const nz = dz / (canopy.rz * canopy.rz);
            const nLen = Math.hypot(nx, ny, nz);
            if (nLen > 1e-5) {
                radialVec.set(nx / nLen, ny / nLen, nz / nLen);
            } else {
                radialVec.set(0, 1, 0);
            }
            canopyNormalArray[cursor * 3] = radialVec.x;
            canopyNormalArray[cursor * 3 + 1] = radialVec.y;
            canopyNormalArray[cursor * 3 + 2] = radialVec.z;

            // Align cluster local +Y to radial outward normal, then apply organic roll & subtle tilt
            dummyQuat.setFromUnitVectors(upVec, radialVec);
            rollQuat.setFromAxisAngle(radialVec, rng() * Math.PI * 2);
            wobbleAxis.set(rng() - 0.5, rng() - 0.5, rng() - 0.5).normalize();
            tiltQuat.setFromAxisAngle(wobbleAxis, (rng() - 0.5) * 0.42);
            dummyQuat.premultiply(rollQuat).premultiply(tiltQuat);

            // Fuller interior clusters, crisper outer sunlit sprig tips
            const scaleJitter = (0.80 + rng() * 0.44) * (1.08 - 0.16 * rShell);
            const sc = baseCardScale * scaleJitter;
            dummyScale.set(sc, sc * (0.90 + rng() * 0.22), sc);

            dummyMat.compose(dummyPos, dummyQuat, dummyScale);
            mesh.setMatrixAt(cursor, dummyMat);

            // Per-instance natural olive/sage tonal variation with interior & lower-crown self-AO
            const normDist = Math.min(
                1.15,
                Math.hypot(dx / canopy.rx, dy / canopy.ry, dz / canopy.rz),
            );
            const elev = clamp((dy / canopy.ry) * 0.5 + 0.5, 0, 1);
            const selfAo = clamp(0.56 + 0.24 * elev + 0.22 * clamp(normDist, 0, 1), 0.52, 1.06);
            const warmTip = clamp((elev * 0.65 + clamp(normDist, 0, 1) * 0.35 - 0.35) * 0.22, 0, 0.14);
            const hueJitter = (rng() - 0.5) * 0.10;

            // Multiplicative instance tint (keeps sprig texture muted & natural, zero neon)
            const tr = clamp(selfAo * (0.96 + warmTip * 0.9 + hueJitter * 0.6), 0.42, 1.12);
            const tg = clamp(selfAo * (0.98 + warmTip * 0.55 - hueJitter * 0.2), 0.44, 1.10);
            const tb = clamp(selfAo * (0.92 - warmTip * 0.35 + hueJitter * 0.5), 0.38, 1.04);
            instColor.setRGB(tr, tg, tb);
            mesh.setColorAt(cursor, instColor);

            cursor++;
        }
    }

    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    canopyNormalAttr.needsUpdate = true;
    mesh.computeBoundingBox();
    mesh.computeBoundingSphere();

    // Save architectural instanceColor attribute for clean clay-mode toggling on fallback material
    const archInstanceColor = mesh.instanceColor;

    const applyClayFallback = (isClay) => {
        if (nodeUniforms) {
            nodeUniforms.uClayMode.value = isClay ? 1.0 : 0.0;
            return;
        }
        if (isClay) {
            if (!clayFallbackMaterial) {
                clayMaskTexture = generateClayMaskTexture(Math.min(128, texSize));
                clayFallbackMaterial = new T.MeshStandardMaterial({
                    name: 'foliage-instanced-clay',
                    color: new T.Color(CLAY_PLASTER_HEX),
                    map: clayMaskTexture,
                    alphaTest: 0.42,
                    side: T.DoubleSide,
                    roughness: 0.90,
                    metalness: 0.0,
                    envMapIntensity: 0.4,
                });
                clayFallbackMaterial.userData = {
                    materialKey: 'plain_plaster',
                    renderOnly: true,
                    foliageInstanced: true,
                };
            }
            mesh.material = clayFallbackMaterial;
            mesh.instanceColor = null;
        } else {
            mesh.material = archMaterial;
            mesh.instanceColor = archInstanceColor;
        }
    };

    if (clayMode) {
        applyClayFallback(true);
    }

    group.add(mesh);

    let disposed = false;

    return {
        group,
        mesh,
        treeCount: validCanopies.length,
        instanceCount: totalInstances,
        /**
         * Toggle reduced-motion stillness (`uWindStrength = 0` when true).
         * @param {boolean} enabled
         */
        setReducedMotion(enabled) {
            reducedMotion = Boolean(enabled);
            if (nodeUniforms) {
                nodeUniforms.uWindStrength.value = reducedMotion ? 0.0 : 1.0;
            }
        },
        /**
         * Toggle architectural clay-model plaster mode while preserving alpha-cutout silhouette.
         * @param {boolean} enabled
         */
        setClayMode(enabled) {
            clayMode = Boolean(enabled);
            applyClayFallback(clayMode);
        },
        /**
         * Update sun direction vector for backlit subsurface translucency shading.
         * @param {any} dir
         */
        setSunDirection(dir) {
            const next = normalizeSunDir(dir);
            if (nodeUniforms) {
                nodeUniforms.uSunDir.value.set(next[0], next[1], next[2]);
            }
        },
        dispose() {
            if (disposed) return;
            disposed = true;
            geometry.dispose();
            archMaterial.dispose();
            clayFallbackMaterial?.dispose();
            sprigTexture.dispose();
            clayMaskTexture?.dispose();
            mesh.dispose();
            group.clear();
        },
    };
}
