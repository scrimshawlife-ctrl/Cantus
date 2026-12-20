// Procedural, deterministic, 100% local/offline Three.js PBR material system
// for Cantus (`cantus/architecture/2`), aligned with `MATERIAL_PALETTE` in `craft.mjs`.
//
// Generates seamless tileable albedo (sRGB), roughness (linear), and bump (linear) maps
// via CanvasTexture in the browser with a safe pure-data DataTexture fallback in Node/headless.

import * as T from 'three';
import { MeshStandardNodeMaterial } from 'three/webgpu';
import { MATERIAL_PALETTE, resolveMaterialKey } from './craft.mjs';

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
        colorHex: '#dfd5c4',
        roughness: 0.62,
        roughnessRange: Object.freeze([0.56, 0.68]),
        metalness: 0.0,
        bumpScale: 0.004,
        tileSizeM: Object.freeze([2.4, 1.8]), // 2 x 2 honed slabs -> 1200 x 900 mm
        textured: true,
        transparent: false,
        opacity: 1.0,
        envMapIntensity: 0.65,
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

                // Gentle per-block tone + mineral warmth, zero noisy dirt
                const tone = 1 + (blockSeed - 0.5) * 0.032 + grain * 0.030 + fine * 0.014;
                const warmShift = blockWarm * 4.0;
                const mortarShade = 0.93 + 0.07 * mortarMask;

                r = (baseR * tone + warmShift) * mortarShade;
                g = (baseG * tone + warmShift * 0.65) * mortarShade;
                b = (baseB * tone - warmShift * 0.35) * mortarShade;

                rough = rMin + (rMax - rMin) * clamp01(0.45 + grain * 0.7 + (1 - mortarMask) * 0.45);
                height = clamp01(0.62 * mortarMask + 0.18 + grain * 0.14 + fine * 0.08);
            } else if (key === 'limestone_honed') {
                // 2 x 2 honed slabs on 2.4 x 1.8 m tile => 1200 x 900 mm with crisp hairline joints
                const cols = 2;
                const rows = 2;
                const colIdx = Math.floor(u * cols);
                const rowIdx = Math.floor(v * rows);
                const colFrac = u * cols - colIdx;
                const rowFrac = v * rows - rowIdx;

                const slabTone = (hash2D(colIdx, rowIdx, 503) - 0.5) * 0.032;
                const vein = tileableFbm(u, v, 4, 4, 607, 3) - 0.5;
                const fine = periodicNoise2D(u, v, 32, 32, 709) - 0.5;

                const jointU = Math.min(colFrac, 1 - colFrac);
                const jointV = Math.min(rowFrac, 1 - rowFrac);
                const jointMask = Math.min(
                    jointU < 0.007 ? jointU / 0.007 : 1,
                    jointV < 0.009 ? jointV / 0.009 : 1,
                );

                const tone = 1 + slabTone + vein * 0.028 + fine * 0.012;
                const shade = 0.94 + 0.06 * jointMask;
                r = baseR * tone * shade;
                g = baseG * tone * shade;
                b = baseB * tone * shade;

                rough = rMin + (rMax - rMin) * clamp01(0.45 + vein * 0.6 + (1 - jointMask) * 0.5);
                height = clamp01(0.28 + 0.58 * jointMask + vein * 0.09 + fine * 0.05);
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

                const plankTone = 1 + (plankShift - 0.5) * 0.08;
                const grainMod = 0.94 + 0.12 * ring + streak * 0.06;
                const seamShade = 0.80 + 0.20 * seamMask;

                r = baseR * plankTone * grainMod * seamShade;
                g = baseG * plankTone * grainMod * seamShade;
                b = baseB * plankTone * grainMod * seamShade;

                rough = rMin + (rMax - rMin) * clamp01(0.35 + (1 - ring) * 0.4 + (1 - seamMask) * 0.35);
                height = clamp01(0.24 + 0.55 * seamMask + ring * 0.15 + streak * 0.06);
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

    return { width: w, height: h, albedo, roughness, bump };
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

export function createMaterialLibrary(options = {}) {
    const quality = ['low', 'default', 'high'].includes(options.quality) ? options.quality : 'default';
    const textureSize = Number.isFinite(options.textureSize)
        ? Math.max(16, options.textureSize | 0)
        : QUALITY_TEXTURE_SIZE[quality];
    const maxAnisotropy = Number.isFinite(options.maxAnisotropy) ? Math.max(1, options.maxAnisotropy | 0) : 4;
    const anisotropy = Math.min(maxAnisotropy, quality === 'high' ? 8 : quality === 'low' ? 1 : 4);
    const useTextures = options.useTextures !== false;

    const materials = new Map();
    const textures = [];
    let disposed = false;

    for (const key of MATERIAL_KEYS) {
        const spec = MATERIAL_SPECS[key] || MATERIAL_SPECS.limestone_ashlar;
        const repeatX = 1 / spec.tileSizeM[0];
        const repeatY = 1 / spec.tileSizeM[1];

        let map = null;
        let roughnessMap = null;
        let bumpMap = null;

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
                textures.push(map, roughnessMap, bumpMap);
            }
        }

        const isGlass = key === 'glazing_clear';
        const depthWrite = 'depthWrite' in spec ? Boolean(spec.depthWrite) : !isGlass;
        const Material = options.fields ? MeshStandardNodeMaterial : T.MeshStandardMaterial;
        const mat = new Material({
            name: key,
            // When albedo map is bound, tint with pure white so exact calibrated map colors pass through
            color: map ? 0xffffff : new T.Color(spec.colorHex),
            map,
            roughness: roughnessMap ? 1.0 : spec.roughness,
            roughnessMap,
            bumpMap,
            bumpScale: bumpMap ? spec.bumpScale : 0,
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

        mat.userData = {
            materialKey: key,
            spec,
            baseRoughness: spec.roughness,
            baseMetalness: spec.metalness,
            isGlazing: isGlass,
        };

        options.fields?.bind(mat, key);
        materials.set(key, mat);
    }

    function get(materialKey, { clayMode = false } = {}) {
        const resolved = resolveMaterialKey(materialKey, { clayMode });
        return materials.get(resolved) || materials.get('limestone_ashlar');
    }

    function setAnisotropy(nextAnisotropy) {
        const clamped = Math.max(1, Math.min(maxAnisotropy, nextAnisotropy | 0));
        for (const tex of textures) {
            tex.anisotropy = clamped;
            tex.needsUpdate = true;
        }
    }

    function setEnvMap(envMap) {
        for (const mat of materials.values()) {
            mat.envMap = envMap || null;
            mat.needsUpdate = true;
        }
    }

    function dispose() {
        if (disposed) return;
        disposed = true;
        for (const mat of materials.values()) {
            mat.dispose();
        }
        for (const tex of textures) {
            tex.dispose();
        }
        materials.clear();
        textures.length = 0;
    }

    return {
        quality,
        textureSize,
        get,
        has: (key) => materials.has(key),
        keys: () => [...materials.keys()],
        getAll: () => new Map(materials),
        getTextureCount: () => textures.length,
        isDisposed: () => disposed,
        setAnisotropy,
        setEnvMap,
        dispose,
    };
}
