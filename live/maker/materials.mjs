// @ts-check
// Procedural, deterministic, 100% local/offline Three.js PBR material system
// for Cantus (`cantus/architecture/2`), aligned with `MATERIAL_PALETTE` in `craft.mjs`.
//
// Generates seamless tileable albedo (sRGB), roughness (linear), and bump (linear) maps
// via CanvasTexture in the browser with a safe pure-data DataTexture fallback in Node/headless.

import * as T from 'three';
import { MeshStandardNodeMaterial } from 'three/webgpu';
import { MATERIAL_PALETTE, resolveMaterialKey } from './craft.mjs';
import { DEFAULT_REPRESENTATION_ID, getRepresentationPalette } from './material-palettes.mjs';
import {
    applyProceduralPbrNodes,
    createPhysicalGlazingMaterial,
    createRepresentationUniforms,
    updateRepresentationUniforms,
} from './procedural-materials.mjs';

export const MATERIAL_KEYS = Object.freeze(Object.keys(MATERIAL_PALETTE));

export const QUALITY_TEXTURE_SIZE = Object.freeze({
    low: 128,
    default: 256,
    high: 512,
});

// Physically calibrated PBR descriptors matching MATERIAL_PALETTE and architectural spec.
export const MATERIAL_SPECS = Object.freeze({
    limestone_ashlar: Object.freeze({
        id: 'limestone_ashlar',
        colorHex: '#e8dfd0',
        roughness: 0.86,
        roughnessRange: Object.freeze([0.82, 0.92]),
        metalness: 0.0,
        bumpScale: 0.008,
        tileSizeM: Object.freeze([2.4, 2.4]), // 4 x 8 blocks -> exact 600 x 300 mm ashlar coursing
        textured: true,
        transparent: false,
        opacity: 1.0,
        envMapIntensity: 0.55,
    }),
    limestone_honed: Object.freeze({
        id: 'limestone_honed',
        colorHex: '#e4dac7',
        roughness: 0.46,
        roughnessRange: Object.freeze([0.34, 0.58]),
        metalness: 0.0,
        bumpScale: 0.004,
        tileSizeM: Object.freeze([2.4, 1.8]), // 2 x 2 honed slabs -> 1200 x 900 mm
        textured: true,
        transparent: false,
        opacity: 1.0,
        envMapIntensity: 0.42,
    }),
    timber_soffit: Object.freeze({
        id: 'timber_soffit',
        colorHex: '#785840',
        roughness: 0.64,
        roughnessRange: Object.freeze([0.56, 0.69]),
        metalness: 0.0,
        bumpScale: 0.008,
        tileSizeM: Object.freeze([2.4, 1.44]), // 6 planks along U -> 240 mm plank width
        textured: true,
        transparent: false,
        opacity: 1.0,
        envMapIntensity: 0.65,
    }),
    timber_endgrain: Object.freeze({
        id: 'timber_endgrain',
        colorHex: '#644935',
        roughness: 0.65,
        roughnessRange: Object.freeze([0.57, 0.70]),
        metalness: 0.0,
        bumpScale: 0.010,
        tileSizeM: Object.freeze([1.2, 0.72]), // dense staves / acoustic slats
        textured: true,
        transparent: false,
        opacity: 1.0,
        envMapIntensity: 0.6,
    }),
    bronze_patinated: Object.freeze({
        id: 'bronze_patinated',
        colorHex: '#44382c',
        roughness: 0.34,
        roughnessRange: Object.freeze([0.28, 0.42]),
        metalness: 0.84,
        bumpScale: 0.003,
        tileSizeM: Object.freeze([0.8, 0.8]),
        textured: true,
        transparent: false,
        opacity: 1.0,
        envMapIntensity: 1.15,
    }),
    glazing_clear: Object.freeze({
        id: 'glazing_clear',
        colorHex: '#c9dce2',
        roughness: 0.08,
        roughnessRange: Object.freeze([0.08, 0.08]),
        metalness: 0.06,
        bumpScale: 0.0,
        tileSizeM: Object.freeze([1.0, 1.0]),
        textured: false,
        transparent: true,
        opacity: 0.24,
        envMapIntensity: 1.25,
    }),
    court_gravel: Object.freeze({
        id: 'court_gravel',
        colorHex: '#c8bfb0',
        roughness: 0.91,
        roughnessRange: Object.freeze([0.86, 0.96]),
        metalness: 0.0,
        bumpScale: 0.014,
        tileSizeM: Object.freeze([1.6, 1.6]),
        textured: true,
        transparent: false,
        opacity: 1.0,
        envMapIntensity: 0.35,
    }),
    court_earth: Object.freeze({
        id: 'court_earth',
        colorHex: '#8a8c76',
        roughness: 0.90,
        roughnessRange: Object.freeze([0.85, 0.95]),
        metalness: 0.0,
        bumpScale: 0.010,
        tileSizeM: Object.freeze([2.8, 2.8]),
        textured: true,
        transparent: false,
        opacity: 1.0,
        envMapIntensity: 0.32,
    }),
    foliage: Object.freeze({
        id: 'foliage',
        colorHex: '#667256',
        roughness: 0.87,
        roughnessRange: Object.freeze([0.82, 0.92]),
        metalness: 0.0,
        bumpScale: 0.012,
        tileSizeM: Object.freeze([1.6, 1.6]),
        textured: true,
        transparent: false,
        opacity: 1.0,
        envMapIntensity: 0.35,
    }),
    plain_plaster: Object.freeze({
        id: 'plain_plaster',
        colorHex: '#e6e2da',
        roughness: 0.90,
        roughnessRange: Object.freeze([0.90, 0.90]),
        metalness: 0.0,
        bumpScale: 0.0,
        tileSizeM: Object.freeze([1.0, 1.0]),
        textured: false,
        transparent: false,
        opacity: 1.0,
        envMapIntensity: 0.4,
    }),
    water_basin: Object.freeze({
        id: 'water_basin',
        colorHex: '#2f4852',
        roughness: 0.08,
        roughnessRange: Object.freeze([0.08, 0.08]),
        metalness: 0.10,
        bumpScale: 0.0,
        tileSizeM: Object.freeze([2.0, 2.0]),
        textured: false,
        transparent: true,
        opacity: 0.72,
        depthWrite: false,
        envMapIntensity: 0.95,
    }),
});

// --- Deterministic Periodic Hashing & Tileable Noise ---

function clamp01(v) {
    return v < 0 ? 0 : v > 1 ? 1 : v;
}

function clampByte(v) {
    const n = Math.round(v);
    return n < 0 ? 0 : n > 255 ? 255 : n;
}

function hash2D(ix, iy, seed) {
    let h = (Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041)) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    h = h ^ (h >>> 16);
    return (h >>> 0) / 4294967295;
}

function periodicNoise2D(u, v, periodX, periodY, seed) {
    const px = Math.max(1, periodX | 0);
    const py = Math.max(1, periodY | 0);
    const x = u * px;
    const y = v * py;
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const fx = x - ix;
    const fy = y - iy;
    const sx = fx * fx * (3 - 2 * fx);
    const sy = fy * fy * (3 - 2 * fy);

    const x0 = ((ix % px) + px) % px;
    const x1 = (x0 + 1) % px;
    const y0 = ((iy % py) + py) % py;
    const y1 = (y0 + 1) % py;

    const n00 = hash2D(x0, y0, seed);
    const n10 = hash2D(x1, y0, seed);
    const n01 = hash2D(x0, y1, seed);
    const n11 = hash2D(x1, y1, seed);

    const nx0 = n00 + (n10 - n00) * sx;
    const nx1 = n01 + (n11 - n01) * sx;
    return nx0 + (nx1 - nx0) * sy;
}

function tileableFbm(u, v, basePeriodX, basePeriodY, seed, octaves = 3) {
    let sum = 0;
    let amp = 0.55;
    let norm = 0;
    let px = basePeriodX;
    let py = basePeriodY;
    for (let o = 0; o < octaves; o++) {
        sum += periodicNoise2D(u, v, px, py, seed + o * 97) * amp;
        norm += amp;
        amp *= 0.5;
        px *= 2;
        py *= 2;
    }
    return sum / norm;
}

function hexToRgb(hex) {
    const clean = hex.replace('#', '');
    const n = parseInt(clean, 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

// --- Pure-Data Procedural Texture Map Generator ---

export function generateMaterialMaps(materialKey, size = 256) {
    const key = resolveMaterialKey(materialKey, { clayMode: false });
    const spec = MATERIAL_SPECS[key] || MATERIAL_SPECS.limestone_ashlar;
    if (!spec.textured) return null;

    const w = Math.max(16, size | 0);
    const h = w;
    const byteLen = w * h * 4;
    const albedo = new Uint8ClampedArray(byteLen);
    const roughness = new Uint8ClampedArray(byteLen);
    const bump = new Uint8ClampedArray(byteLen);

    const [baseR, baseG, baseB] = hexToRgb(spec.colorHex);
    const [rMin, rMax] = spec.roughnessRange;

    for (let py = 0; py < h; py++) {
        const v = (py + 0.5) / h;
        for (let px = 0; px < w; px++) {
            const u = (px + 0.5) / w;
            const idx = (py * w + px) * 4;

            let r = baseR;
            let g = baseG;
            let b = baseB;
            let rough = spec.roughness;
            let height = 0.5;

            if (key === 'limestone_ashlar') {
                // 4 columns x 8 rows on 2.4 x 2.4 m tile => 600 x 300 mm running-bond ashlar blocks
                const cols = 4;
                const rows = 8;
                const rowIdx = Math.floor(v * rows);
                const rowFrac = v * rows - rowIdx;
                const stagger = (rowIdx & 1) * 0.5;
                const colCoord = u * cols + stagger;
                const colIdx = Math.floor(colCoord) % cols;
                const colFrac = colCoord - Math.floor(colCoord);

                const blockSeed = hash2D(colIdx, rowIdx, 101);
                const blockWarm = hash2D(colIdx, rowIdx, 211) - 0.5;
                const grain = tileableFbm(u, v, 8, 8, 307, 3) - 0.5;
                const fine = periodicNoise2D(u, v, 48, 48, 409) - 0.5;

                // Fine hairline mortar joints (~3 mm on 600x300mm blocks) — warm ashlar, never grey CMU
                const jointU = Math.min(colFrac, 1 - colFrac);
                const jointV = Math.min(rowFrac, 1 - rowFrac);
                const edgeU = jointU < 0.007 ? jointU / 0.007 : 1;
                const edgeV = jointV < 0.014 ? jointV / 0.014 : 1;
                const mortarMask = Math.min(edgeU, edgeV);

                // Clearer per-block tone (+/-5%) + mineral warmth, crisp recessed mortar shading
                const tone = 1 + (blockSeed - 0.5) * 0.10 + grain * 0.042 + fine * 0.018;
                const warmShift = blockWarm * 6.5;
                const mortarShade = 0.84 + 0.16 * mortarMask;

                r = (baseR * tone + warmShift) * mortarShade;
                g = (baseG * tone + warmShift * 0.65) * mortarShade;
                b = (baseB * tone - warmShift * 0.35) * mortarShade;

                rough = rMin + (rMax - rMin) * clamp01(0.45 + grain * 0.7 + (1 - mortarMask) * 0.45);
                height = clamp01(0.68 * mortarMask + 0.12 + grain * 0.14 + fine * 0.08);
            } else if (key === 'limestone_honed') {
                // 2 x 2 honed slabs on 2.4 x 1.8 m tile => 1200 x 900 mm with crisp hairline joints
                const cols = 2;
                const rows = 2;
                const colIdx = Math.floor(u * cols);
                const rowIdx = Math.floor(v * rows);
                const colFrac = u * cols - colIdx;
                const rowFrac = v * rows - rowIdx;

                const slabTone = (hash2D(colIdx, rowIdx, 503) - 0.5) * 0.055;
                const vein = tileableFbm(u, v, 4, 4, 607, 3) - 0.5;
                const fine = periodicNoise2D(u, v, 32, 32, 709) - 0.5;

                const jointU = Math.min(colFrac, 1 - colFrac);
                const jointV = Math.min(rowFrac, 1 - rowFrac);
                const jointMask = Math.min(
                    jointU < 0.007 ? jointU / 0.007 : 1,
                    jointV < 0.009 ? jointV / 0.009 : 1,
                );

                const tone = 1 + slabTone + vein * 0.040 + fine * 0.014;
                const shade = 0.87 + 0.13 * jointMask;
                r = baseR * tone * shade;
                g = baseG * tone * shade;
                b = baseB * tone * shade;

                rough = rMin + (rMax - rMin) * clamp01(0.38 + vein * 0.65 + (1 - jointMask) * 0.55);
                height = clamp01(0.22 + 0.64 * jointMask + vein * 0.09 + fine * 0.05);
            } else if (key === 'timber_soffit' || key === 'timber_endgrain') {
                // Directional wood grain aligned to U (span axis), plank seams along V
                const planks = key === 'timber_soffit' ? 6 : 8;
                const plankIdx = Math.floor(v * planks);
                const plankFrac = v * planks - plankIdx;
                const plankShift = hash2D(plankIdx, 0, key === 'timber_soffit' ? 809 : 907);

                const warp = tileableFbm(u + plankShift, v, 2, planks * 2, 1009, 2) - 0.5;
                const ringCoord = (v * planks + warp * 0.85) * (key === 'timber_soffit' ? 6.0 : 9.0);
                const ring = 0.5 + 0.5 * Math.sin(ringCoord * Math.PI * 2 + u * Math.PI * 2);
                const streak = periodicNoise2D(u, v, 4, 64, 1103) - 0.5;

                const seamDist = Math.min(plankFrac, 1 - plankFrac);
                const seamW = key === 'timber_soffit' ? 0.025 : 0.04;
                const seamMask = seamDist < seamW ? seamDist / seamW : 1;

                const plankTone = 1 + (plankShift - 0.5) * 0.12;
                const grainMod = 0.89 + 0.20 * ring + streak * 0.08;
                const seamShade = 0.70 + 0.30 * seamMask;

                r = baseR * plankTone * grainMod * seamShade;
                g = baseG * plankTone * grainMod * seamShade;
                b = baseB * plankTone * grainMod * seamShade;

                rough = rMin + (rMax - rMin) * clamp01(0.35 + (1 - ring) * 0.42 + (1 - seamMask) * 0.38);
                height = clamp01(0.18 + 0.60 * seamMask + ring * 0.16 + streak * 0.06);
            } else if (key === 'bronze_patinated') {
                // Brushed oil-rubbed architectural bronze with subtle warm patina
                const brush = periodicNoise2D(u, v, 4, 48, 1213) - 0.5;
                const patina = tileableFbm(u, v, 4, 4, 1301, 3) - 0.5;
                const tone = 1 + patina * 0.14 + brush * 0.06;
                // Subtle warm bronze highlight shift
                r = baseR * tone + patina * 12;
                g = baseG * tone + patina * 8;
                b = baseB * tone + patina * 3;

                rough = rMin + (rMax - rMin) * clamp01(0.45 + patina * 0.75 + brush * 0.25);
                height = clamp01(0.5 + brush * 0.18 + patina * 0.12);
            } else if (key === 'court_gravel') {
                // Crushed pale limestone gravel, multi-scale mineral granules
                const coarse = periodicNoise2D(u, v, 24, 24, 1409);
                const med = periodicNoise2D(u, v, 48, 48, 1511);
                const fine = periodicNoise2D(u, v, 96, 96, 1601);
                const pebble = coarse * 0.45 + med * 0.35 + fine * 0.2;
                const tone = 0.86 + pebble * 0.26;
                r = baseR * tone;
                g = baseG * tone;
                b = baseB * tone * (0.98 + coarse * 0.03);

                rough = rMin + (rMax - rMin) * clamp01(0.5 + (0.5 - pebble) * 0.6);
                height = clamp01(pebble);
            } else if (key === 'court_earth') {
                // Calm dry architectural meadow / muted mineral earth — zero blotchy mud or neon green
                const macro = tileableFbm(u, v, 4, 4, 1709, 3);
                const micro = periodicNoise2D(u, v, 32, 32, 1801);
                const blend = macro * 0.65 + micro * 0.35;
                const tone = 0.92 + blend * 0.16;
                r = baseR * tone * (0.98 + (1 - macro) * 0.04);
                g = baseG * tone * (0.98 + macro * 0.03);
                b = baseB * tone * 0.97;

                rough = rMin + (rMax - rMin) * clamp01(0.45 + (1 - blend) * 0.45);
                height = clamp01(blend);
            } else if (key === 'foliage') {
                // Muted olive/sage architectural canopy clusters — zero neon green
                const cluster = tileableFbm(u, v, 6, 6, 1907, 3);
                const leaf = periodicNoise2D(u, v, 36, 36, 2003);
                const m = cluster * 0.6 + leaf * 0.4;
                const tone = 0.80 + m * 0.34;
                r = baseR * tone;
                g = baseG * tone * (0.96 + cluster * 0.06);
                b = baseB * tone * 0.95;

                rough = rMin + (rMax - rMin) * clamp01(0.5 + (0.5 - m) * 0.5);
                height = clamp01(m);
            }

            albedo[idx] = clampByte(r);
            albedo[idx + 1] = clampByte(g);
            albedo[idx + 2] = clampByte(b);
            albedo[idx + 3] = 255;

            const rByte = clampByte(clamp01(rough) * 255);
            roughness[idx] = rByte;
            roughness[idx + 1] = rByte;
            roughness[idx + 2] = rByte;
            roughness[idx + 3] = 255;

            const bByte = clampByte(clamp01(height) * 255);
            bump[idx] = bByte;
            bump[idx + 1] = bByte;
            bump[idx + 2] = bByte;
            bump[idx + 3] = 255;
        }
    }

    // Derive seamless periodic Sobel tangent-space normal map from the heightmap
    const normal = new Uint8ClampedArray(byteLen);
    const normalStrength = key === 'limestone_honed'
        ? 1.8
        : key === 'bronze_patinated'
            ? 1.4
            : key === 'court_gravel'
                ? 3.2
                : 2.6;
    for (let py = 0; py < h; py++) {
        const ym = (py - 1 + h) % h;
        const yp = (py + 1) % h;
        for (let px = 0; px < w; px++) {
            const xm = (px - 1 + w) % w;
            const xp = (px + 1) % w;
            const tl = bump[(ym * w + xm) * 4] / 255;
            const tc = bump[(ym * w + px) * 4] / 255;
            const tr = bump[(ym * w + xp) * 4] / 255;
            const ml = bump[(py * w + xm) * 4] / 255;
            const mr = bump[(py * w + xp) * 4] / 255;
            const bl = bump[(yp * w + xm) * 4] / 255;
            const bc = bump[(yp * w + px) * 4] / 255;
            const br = bump[(yp * w + xp) * 4] / 255;
            const gx = (tr + 2 * mr + br) - (tl + 2 * ml + bl);
            const gy = (bl + 2 * bc + br) - (tl + 2 * tc + tr);
            const nx = -gx * normalStrength;
            const ny = gy * normalStrength;
            const nz = 1.0;
            const invLen = 1 / Math.hypot(nx, ny, nz);
            const idx = (py * w + px) * 4;
            normal[idx] = clampByte((nx * invLen * 0.5 + 0.5) * 255);
            normal[idx + 1] = clampByte((ny * invLen * 0.5 + 0.5) * 255);
            normal[idx + 2] = clampByte((nz * invLen * 0.5 + 0.5) * 255);
            normal[idx + 3] = 255;
        }
    }

    return { width: w, height: h, albedo, roughness, bump, normal };
}

// --- Texture Wrapper (CanvasTexture in browser, DataTexture fallback in Node) ---

function canUseDomCanvas() {
    return typeof document !== 'undefined' && typeof document.createElement === 'function';
}

function makeTextureFromRGBA(rgba, width, height, { srgb = false, repeatX = 1, repeatY = 1, anisotropy = 4 } = {}) {
    let tex = null;
    if (canUseDomCanvas()) {
        try {
            const canvas = document.createElement('canvas');
            canvas.width = width;
            canvas.height = height;
            const ctx = canvas.getContext('2d');
            if (ctx && typeof ImageData !== 'undefined') {
                const img = new ImageData(rgba, width, height);
                ctx.putImageData(img, 0, 0);
                tex = new T.CanvasTexture(canvas);
            }
        } catch {
            tex = null;
        }
    }
    if (!tex) {
        tex = new T.DataTexture(new Uint8Array(rgba.buffer, rgba.byteOffset, rgba.byteLength), width, height, T.RGBAFormat);
    }

    tex.wrapS = T.RepeatWrapping;
    tex.wrapT = T.RepeatWrapping;
    tex.repeat.set(repeatX, repeatY);
    tex.generateMipmaps = true;
    tex.minFilter = T.LinearMipmapLinearFilter;
    tex.magFilter = T.LinearFilter;
    tex.anisotropy = Math.max(1, anisotropy | 0);
    tex.colorSpace = srgb ? T.SRGBColorSpace : T.NoColorSpace;
    tex.needsUpdate = true;
    return tex;
}

// --- Material Library Factory ---

/**
 * Apply representation palette updates to a single material instance.
 * NodeMaterials are driven live by shared `repUniforms` (zero recompile), while
 * standard `MeshStandardMaterial` fallbacks (WebGL 2 / headless) update scalar PBR props.
 * @param {any} mat
 * @param {string} key
 * @param {import('./material-palettes.mjs').RepresentationPalette} palette
 */
function applyPaletteToMaterial(mat, key, palette) {
    if (!mat) return;
    const spec = mat.userData?.spec || MATERIAL_SPECS[key] || MATERIAL_SPECS.limestone_ashlar;

    if (key === 'plain_plaster') {
        mat.color.set(palette.clayMode ? (palette.plasterColor || '#e2ddd4') : spec.colorHex);
        mat.roughness = spec.roughness;
        mat.metalness = 0.0;
        mat.needsUpdate = true;
        return;
    }

    if (mat.isNodeMaterial) {
        // Shared TSL repUniforms drive color, roughness, metalness, SSS, and stained glass live.
        if (key === 'bronze_patinated') {
            mat.metalness = palette.metalMetalness;
        }
        return;
    }

    const isDefault = palette.id === DEFAULT_REPRESENTATION_ID;
    const baseMap = mat.userData?.baseMap ?? null;
    const scaleRough = (target) => (
        mat.roughnessMap
            ? Math.max(0.18, Math.min(1.0, target / Math.max(0.2, spec.roughness)))
            : target
    );

    if (isDefault) {
        if (mat.map !== baseMap) {
            mat.map = baseMap;
            mat.needsUpdate = true;
        }
        mat.color.set(baseMap ? 0xffffff : spec.colorHex);
        mat.roughness = mat.roughnessMap ? 1.0 : spec.roughness;
        mat.metalness = spec.metalness;
        if (key === 'glazing_clear') {
            mat.opacity = spec.opacity;
        }
        mat.emissive.setHex(0x000000);
        mat.emissiveIntensity = 0;
        mat.needsUpdate = true;
        return;
    }

    if (key === 'limestone_ashlar') {
        if (mat.map !== baseMap) mat.map = baseMap;
        mat.color.set(palette.stoneColor);
        mat.roughness = scaleRough(palette.stoneRoughness);
        mat.metalness = 0.0;
        if (palette.sssStrength > 0.2) {
            mat.emissive.set('#d6ae6c');
            mat.emissiveIntensity = 0.14;
        } else {
            mat.emissive.setHex(0x000000);
            mat.emissiveIntensity = 0;
        }
        mat.needsUpdate = true;
    } else if (key === 'limestone_honed') {
        if (mat.map !== baseMap) mat.map = baseMap;
        mat.color.set(palette.floorColor);
        mat.roughness = scaleRough(palette.floorRoughness);
        mat.metalness = 0.0;
        mat.emissive.setHex(0x000000);
        mat.emissiveIntensity = 0;
        mat.needsUpdate = true;
    } else if (key === 'timber_soffit') {
        if (mat.map !== baseMap) mat.map = baseMap;
        mat.color.set(palette.timberColor);
        mat.roughness = scaleRough(palette.timberRoughness);
        mat.metalness = 0.0;
        mat.needsUpdate = true;
    } else if (key === 'timber_endgrain') {
        if (mat.map !== baseMap) mat.map = baseMap;
        mat.color.set(palette.timberEndgrainColor || palette.timberColor);
        mat.roughness = scaleRough(palette.timberRoughness);
        mat.metalness = 0.0;
        mat.needsUpdate = true;
    } else if (key === 'bronze_patinated') {
        // Detach dark bronze albedo map on non-default palettes so molten gold, Corten,
        // ultramarine lapis, and brass render with true chroma while keeping normal/roughness maps.
        if (mat.map !== null) mat.map = null;
        mat.color.set(palette.metalColor);
        mat.metalness = palette.metalMetalness;
        mat.roughness = scaleRough(palette.metalRoughness);
        mat.needsUpdate = true;
    } else if (key === 'glazing_clear') {
        if (palette.stainedGlass > 0.5) {
            mat.color.set('#a82846');
            mat.opacity = 0.76;
            mat.roughness = 0.16;
            mat.emissive.set('#9c2e48');
            mat.emissiveIntensity = 0.35;
        } else {
            mat.color.set(spec.colorHex);
            mat.opacity = spec.opacity;
            mat.roughness = spec.roughness;
            mat.emissive.setHex(0x000000);
            mat.emissiveIntensity = 0;
        }
        mat.needsUpdate = true;
    } else if (key === 'court_gravel') {
        if (mat.map !== baseMap) mat.map = baseMap;
        mat.color.set(palette.floorColor);
        mat.needsUpdate = true;
    }
}

/**
 * Create a calibrated PBR material library with live TSL representation uniforms,
 * lazy DoubleSide monument shell variants, and clean CPU/headless fallback.
 * @param {Record<string, any>} [options={}]
 */
export function createMaterialLibrary(options = {}) {
    const quality = ['low', 'default', 'high'].includes(options.quality) ? options.quality : 'default';
    const textureSize = Number.isFinite(options.textureSize)
        ? Math.max(16, options.textureSize | 0)
        : QUALITY_TEXTURE_SIZE[quality];
    const maxAnisotropy = Number.isFinite(options.maxAnisotropy) ? Math.max(1, options.maxAnisotropy | 0) : 4;
    const anisotropy = Math.min(maxAnisotropy, quality === 'high' ? 8 : quality === 'low' ? 1 : 4);
    const useTextures = options.useTextures !== false;

    const repUniforms = createRepresentationUniforms();
    const materials = new Map();
    const doubleSidedVariants = new Map();
    const textures = [];
    const sunDirection = new T.Vector3(0.830, 0.530, 0.176).normalize();
    let activeRepresentationId = DEFAULT_REPRESENTATION_ID;
    let lastNonClayRepresentationId = DEFAULT_REPRESENTATION_ID;
    let currentEnvMap = null;
    let disposed = false;

    function bindNodeLayers(mat, key) {
        if (!options.fields) return;
        applyProceduralPbrNodes(mat, key, repUniforms);
        options.fields.bind(mat, key);
        if (mat.userData?.baseEmissiveNode && key !== 'glazing_clear') {
            mat.emissiveNode = mat.emissiveNode
                ? mat.emissiveNode.add(mat.userData.baseEmissiveNode)
                : mat.userData.baseEmissiveNode;
        }
    }

    for (const key of MATERIAL_KEYS) {
        const spec = MATERIAL_SPECS[key] || MATERIAL_SPECS.limestone_ashlar;
        const repeatX = 1 / spec.tileSizeM[0];
        const repeatY = 1 / spec.tileSizeM[1];

        let map = null;
        let roughnessMap = null;
        let bumpMap = null;
        let normalMap = null;

        if (useTextures && spec.textured) {
            const maps = generateMaterialMaps(key, textureSize);
            if (maps) {
                map = makeTextureFromRGBA(maps.albedo, maps.width, maps.height, {
                    srgb: true,
                    repeatX,
                    repeatY,
                    anisotropy,
                });
                roughnessMap = makeTextureFromRGBA(maps.roughness, maps.width, maps.height, {
                    srgb: false,
                    repeatX,
                    repeatY,
                    anisotropy,
                });
                bumpMap = makeTextureFromRGBA(maps.bump, maps.width, maps.height, {
                    srgb: false,
                    repeatX,
                    repeatY,
                    anisotropy,
                });
                normalMap = makeTextureFromRGBA(maps.normal, maps.width, maps.height, {
                    srgb: false,
                    repeatX,
                    repeatY,
                    anisotropy,
                });
                textures.push(map, roughnessMap, bumpMap, normalMap);
            }
        }

        const isGlass = key === 'glazing_clear';
        const depthWrite = 'depthWrite' in spec ? Boolean(spec.depthWrite) : !isGlass;
        let mat;
        if (isGlass && options.fields) {
            mat = createPhysicalGlazingMaterial(spec, { name: key, repUniforms });
        } else {
            const Material = options.fields ? MeshStandardNodeMaterial : T.MeshStandardMaterial;
            mat = new Material({
                name: key,
                // When albedo map is bound, tint with pure white so exact calibrated map colors pass through
                color: map ? 0xffffff : new T.Color(spec.colorHex),
                map,
                roughness: roughnessMap ? 1.0 : spec.roughness,
                roughnessMap,
                bumpMap,
                bumpScale: bumpMap ? spec.bumpScale : 0,
                ...(normalMap ? { normalMap, normalScale: new T.Vector2(0.85, 0.85) } : {}),
                metalness: spec.metalness,
                transparent: spec.transparent,
                opacity: spec.opacity,
                depthWrite,
                side: isGlass ? T.DoubleSide : T.FrontSide,
                shadowSide: T.FrontSide,
                emissive: new T.Color(0x000000),
                emissiveIntensity: 0,
                envMapIntensity: spec.envMapIntensity,
            });
        }

        mat.userData = {
            ...mat.userData,
            materialKey: key,
            spec,
            baseMap: map,
            baseRoughness: isGlass && options.fields ? mat.roughness : spec.roughness,
            baseMetalness: spec.metalness,
            isGlazing: isGlass,
            doubleSided: mat.side === T.DoubleSide,
            repUniforms,
        };

        bindNodeLayers(mat, key);
        materials.set(key, mat);
    }

    function getOrCreateDoubleSided(key, baseMat) {
        const dsKey = `${key}__ds`;
        const cached = doubleSidedVariants.get(dsKey);
        if (cached) return cached;

        const spec = baseMat.userData?.spec || MATERIAL_SPECS[key] || MATERIAL_SPECS.limestone_ashlar;
        const Material = baseMat.isNodeMaterial ? MeshStandardNodeMaterial : T.MeshStandardMaterial;
        const dsMat = new Material({
            name: dsKey,
            color: baseMat.color.clone(),
            map: baseMat.map,
            roughness: baseMat.roughness,
            roughnessMap: baseMat.roughnessMap,
            bumpMap: baseMat.bumpMap,
            bumpScale: baseMat.bumpScale,
            ...(baseMat.normalMap
                ? { normalMap: baseMat.normalMap, normalScale: baseMat.normalScale.clone() }
                : {}),
            metalness: baseMat.metalness,
            transparent: baseMat.transparent,
            opacity: baseMat.opacity,
            depthWrite: baseMat.depthWrite,
            side: T.DoubleSide,
            shadowSide: T.DoubleSide,
            emissive: baseMat.emissive.clone(),
            emissiveIntensity: baseMat.emissiveIntensity,
            envMapIntensity: baseMat.envMapIntensity,
        });

        dsMat.envMap = baseMat.envMap || currentEnvMap || null;
        dsMat.lightMap = baseMat.lightMap || null;
        dsMat.lightMapIntensity = baseMat.lightMapIntensity;

        dsMat.userData = {
            materialKey: key,
            spec,
            baseMap: baseMat.userData?.baseMap ?? baseMat.map ?? null,
            baseRoughness: baseMat.userData?.baseRoughness ?? spec.roughness,
            baseMetalness: baseMat.userData?.baseMetalness ?? spec.metalness,
            isGlazing: Boolean(baseMat.userData?.isGlazing),
            doubleSided: true,
            repUniforms,
        };

        if (dsMat.isNodeMaterial) {
            bindNodeLayers(dsMat, key);
        } else if (activeRepresentationId !== DEFAULT_REPRESENTATION_ID) {
            applyPaletteToMaterial(dsMat, key, getRepresentationPalette(activeRepresentationId));
        }

        doubleSidedVariants.set(dsKey, dsMat);
        return dsMat;
    }

    /**
     * Resolve a material by key, supporting clay mode and lazy DoubleSide monument shell variants.
     * @param {string} materialKey
     * @param {{ clayMode?: boolean, doubleSided?: boolean }} [opts={}]
     */
    function get(materialKey, { clayMode = undefined, doubleSided = false } = {}) {
        const effectiveClayMode = clayMode !== undefined
            ? Boolean(clayMode)
            : activeRepresentationId === 'plaster-clay';
        const resolved = resolveMaterialKey(materialKey, { clayMode: effectiveClayMode });
        const baseMat = materials.get(resolved) || materials.get('limestone_ashlar');
        if (!doubleSided || !baseMat || baseMat.side === T.DoubleSide) {
            return baseMat;
        }
        return getOrCreateDoubleSided(resolved, baseMat);
    }

    /**
     * Switch the active architectural representation palette (updates TSL uniforms live
     * with zero shader recompile and syncs standard fallback materials).
     * @param {string | import('./material-palettes.mjs').RepresentationPalette} paletteId
     */
    function setRepresentation(paletteId) {
        const palette = getRepresentationPalette(paletteId);
        activeRepresentationId = palette.id;
        if (!palette.clayMode) {
            lastNonClayRepresentationId = palette.id;
        }
        updateRepresentationUniforms(repUniforms, palette, sunDirection);
        for (const [key, mat] of materials.entries()) {
            applyPaletteToMaterial(mat, key, palette);
        }
        for (const mat of doubleSidedVariants.values()) {
            applyPaletteToMaterial(mat, mat.userData?.materialKey || 'limestone_ashlar', palette);
        }
        return palette;
    }

    /**
     * Update sun direction uniform for backlit subsurface scattering (alabaster / marble).
     * @param {number[] | T.Vector3 | { x: number, y: number, z: number }} sunDir
     */
    function setSunDirection(sunDir) {
        if (!sunDir) return;
        let sx = sunDirection.x;
        let sy = sunDirection.y;
        let sz = sunDirection.z;
        if (Array.isArray(sunDir) && sunDir.length >= 3) {
            sx = Number(sunDir[0]);
            sy = Number(sunDir[1]);
            sz = Number(sunDir[2]);
        } else if (typeof sunDir === 'object' && 'x' in sunDir) {
            sx = Number(sunDir.x);
            sy = Number(sunDir.y);
            sz = Number(sunDir.z);
        }
        if (Number.isFinite(sx) && Number.isFinite(sy) && Number.isFinite(sz)) {
            const len = Math.hypot(sx, sy, sz);
            if (len > 1e-6) {
                sunDirection.set(sx / len, sy / len, sz / len);
                updateRepresentationUniforms(repUniforms, null, sunDirection);
            }
        }
    }

    function setAnisotropy(nextAnisotropy) {
        const clamped = Math.max(1, Math.min(maxAnisotropy, nextAnisotropy | 0));
        for (const tex of textures) {
            tex.anisotropy = clamped;
            tex.needsUpdate = true;
        }
    }

    function setEnvMap(envMap) {
        currentEnvMap = envMap || null;
        for (const mat of materials.values()) {
            mat.envMap = currentEnvMap;
            mat.needsUpdate = true;
        }
        for (const mat of doubleSidedVariants.values()) {
            mat.envMap = currentEnvMap;
            mat.needsUpdate = true;
        }
    }

    function getAll() {
        const merged = new Map(materials);
        for (const [k, mat] of doubleSidedVariants.entries()) {
            merged.set(k, mat);
        }
        return merged;
    }

    function dispose() {
        if (disposed) return;
        disposed = true;
        for (const mat of materials.values()) {
            mat.dispose();
        }
        for (const mat of doubleSidedVariants.values()) {
            mat.dispose();
        }
        for (const tex of textures) {
            tex.dispose();
        }
        materials.clear();
        doubleSidedVariants.clear();
        textures.length = 0;
    }

    return {
        quality,
        textureSize,
        repUniforms,
        get,
        has: (key) => materials.has(key),
        keys: () => [...materials.keys()],
        getAll,
        getTextureCount: () => textures.length,
        isDisposed: () => disposed,
        setRepresentation,
        getRepresentation: () => activeRepresentationId,
        getLastNonClayRepresentation: () => lastNonClayRepresentationId,
        setSunDirection,
        setAnisotropy,
        setEnvMap,
        dispose,
    };
}
