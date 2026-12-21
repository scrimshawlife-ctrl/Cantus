// @ts-check
// Infinite-resolution world-space / triplanar procedural PBR material nodes (TSL)
// for Cantus (`three@0.187.0`, compiles to both WGSL for WebGPU and GLSL for WebGL 2).
// Explicit named imports from `three/tsl` and `three/webgpu` preserve strict tree-shaking.

import * as T from 'three';
import { MeshPhysicalNodeMaterial } from 'three/webgpu';
import {
    Fn,
    uniform,
    vec2,
    vec3,
    vec4,
    float,
    positionWorld,
    normalWorld,
    normalWorldGeometry,
    normalView,
    positionView,
    materialColor,
    sin,
    cos,
    fract,
    floor,
    mix,
    smoothstep,
    clamp,
    abs,
    min,
    max,
    dot,
    length,
    pow,
    fwidth,
    uv,
} from 'three/tsl';
import { DEFAULT_REPRESENTATION_ID, getRepresentationPalette } from './material-palettes.mjs';

/**
 * @typedef {ReturnType<typeof createRepresentationUniforms>} RepresentationUniforms
 */

// --- Shared Representation Uniforms (Zero-Recompile Palette Switching) ---

/**
 * Create shared TSL uniforms that drive all procedural architectural PBR materials
 * and glazing in real time without recompiling shaders.
 * @param {string | import('./material-palettes.mjs').RepresentationPalette | null} [palette=null]
 */
export function createRepresentationUniforms(palette = null) {
    const p = getRepresentationPalette(palette || DEFAULT_REPRESENTATION_ID);
    return {
        uStoneColor: uniform(new T.Color(p.stoneColor)),
        uStoneVein: uniform(new T.Color(p.stoneVein)),
        uMortarColor: uniform(new T.Color(p.mortarColor)),
        uStoneRoughness: uniform(p.stoneRoughness),
        uStoneStyle: uniform(p.stoneStyle),
        uSssStrength: uniform(p.sssStrength),
        uSunDir: uniform(new T.Vector3(0.830, 0.530, 0.176).normalize()),
        uFloorColor: uniform(new T.Color(p.floorColor)),
        uFloorRoughness: uniform(p.floorRoughness),
        uTimberColor: uniform(new T.Color(p.timberColor)),
        uTimberRoughness: uniform(p.timberRoughness),
        uMetalColor: uniform(new T.Color(p.metalColor)),
        uMetalDeepColor: uniform(new T.Color(p.metalDeepColor)),
        uMetalRoughness: uniform(p.metalRoughness),
        uMetalMetalness: uniform(p.metalMetalness),
        uStainedGlass: uniform(p.stainedGlass),
        uBumpBoost: uniform(Number.isFinite(p.bumpBoost) ? p.bumpBoost : 1.35),
    };
}

/**
 * Update shared representation TSL uniforms in place (zero shader recompile).
 * @param {RepresentationUniforms | null | undefined} uniforms
 * @param {string | import('./material-palettes.mjs').RepresentationPalette | null | undefined} palette
 * @param {number[] | T.Vector3 | { x: number, y: number, z: number } | null} [sunDir=null]
 */
export function updateRepresentationUniforms(uniforms, palette, sunDir = null) {
    if (!uniforms) return;
    if (palette !== null && palette !== undefined) {
        const p = getRepresentationPalette(palette);
        uniforms.uStoneColor.value.set(p.stoneColor);
        uniforms.uStoneVein.value.set(p.stoneVein);
        uniforms.uMortarColor.value.set(p.mortarColor);
        uniforms.uStoneRoughness.value = p.stoneRoughness;
        uniforms.uStoneStyle.value = p.stoneStyle;
        uniforms.uSssStrength.value = p.sssStrength;
        uniforms.uFloorColor.value.set(p.floorColor);
        uniforms.uFloorRoughness.value = p.floorRoughness;
        uniforms.uTimberColor.value.set(p.timberColor);
        uniforms.uTimberRoughness.value = p.timberRoughness;
        uniforms.uMetalColor.value.set(p.metalColor);
        if (uniforms.uMetalDeepColor) {
            uniforms.uMetalDeepColor.value.set(p.metalDeepColor);
        }
        uniforms.uMetalRoughness.value = p.metalRoughness;
        uniforms.uMetalMetalness.value = p.metalMetalness;
        uniforms.uStainedGlass.value = p.stainedGlass;
        uniforms.uBumpBoost.value = Number.isFinite(p.bumpBoost) ? p.bumpBoost : 1.35;
    }
    if (sunDir) {
        let sx = 0.830;
        let sy = 0.530;
        let sz = 0.176;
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
                uniforms.uSunDir.value.set(sx / len, sy / len, sz / len);
            }
        }
    }
}

// --- Shared Branchless Procedural Noise & Triplanar Helpers ---
// Named Fn layouts emit single reusable WGSL/GLSL functions rather than inlining ASTs per call.

// Sin-free 2D -> 1D hash (identical across WGSL and GLSL, free of large-coord sin drift)
const hash21 = Fn(([p]) => {
    const p3 = fract(vec3(p.x, p.y, p.x).mul(0.1031));
    const d = dot(p3, vec3(p3.y, p3.z, p3.x).add(33.33));
    const q = p3.add(d);
    return fract(q.x.add(q.y).mul(q.z));
}, {
    name: 'cantusHash21',
    type: 'float',
    inputs: [{ name: 'p', type: 'vec2' }],
});

const valueNoise2D = Fn(([p]) => {
    const i = floor(p);
    const f = fract(p);
    const u = f.mul(f).mul(float(3.0).sub(f.mul(2.0)));
    const a = hash21(i);
    const b = hash21(i.add(vec2(1.0, 0.0)));
    const c = hash21(i.add(vec2(0.0, 1.0)));
    const d = hash21(i.add(vec2(1.0, 1.0)));
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}, {
    name: 'cantusValueNoise2D',
    type: 'float',
    inputs: [{ name: 'p', type: 'vec2' }],
});

// 3-octave rotated fBm (unrolled, zero loops, zero grid alignment artifacts)
const fbm2D = Fn(([p]) => {
    const n1 = valueNoise2D(p);
    const p2 = vec2(
        p.x.mul(1.62).sub(p.y.mul(1.18)),
        p.x.mul(1.18).add(p.y.mul(1.62)),
    ).add(vec2(17.3, 31.7));
    const n2 = valueNoise2D(p2);
    const p3 = vec2(
        p2.x.mul(1.62).sub(p2.y.mul(1.18)),
        p2.x.mul(1.18).add(p2.y.mul(1.62)),
    ).add(vec2(41.9, 13.1));
    const n3 = valueNoise2D(p3);
    return n1.mul(0.55).add(n2.mul(0.30)).add(n3.mul(0.15));
}, {
    name: 'cantusFbm2D',
    type: 'float',
    inputs: [{ name: 'p', type: 'vec2' }],
});

// 2-octave fast rotated fBm for micro-grain and secondary modulation
const fbm2D2 = Fn(([p]) => {
    const n1 = valueNoise2D(p);
    const p2 = vec2(
        p.x.mul(1.68).sub(p.y.mul(1.14)),
        p.x.mul(1.14).add(p.y.mul(1.68)),
    ).add(vec2(23.1, 11.7));
    const n2 = valueNoise2D(p2);
    return n1.mul(0.65).add(n2.mul(0.35));
}, {
    name: 'cantusFbm2D2',
    type: 'float',
    inputs: [{ name: 'p', type: 'vec2' }],
});

const triplanarWeights = Fn(([nw]) => {
    const a = pow(abs(nw).max(0.0001), vec3(6.0));
    return a.div(a.x.add(a.y).add(a.z));
}, {
    name: 'cantusTriplanarWeights',
    type: 'vec3',
    inputs: [{ name: 'nw', type: 'vec3' }],
});

// WGSL & GLSL safe style selector: 1.0 when style == target, 0.0 when |style - target| >= 0.55.
// Uses strictly increasing smoothstep(low, high, x) inverted via .oneMinus().
function styleWeight(styleUniform, target) {
    return smoothstep(float(0.15), float(0.55), abs(styleUniform.sub(float(target)))).oneMinus();
}

// Screen-space world-scale derivative bump-to-normal perturbation.
// Evaluates true tangent-plane slope (dH / dMeters) so relief stays physically consistent
// from 10 cm to 40 m across BOTH FrontSide and DoubleSide monument shells (normalView is
// already faceDirection-oriented by Three.js TSL negateOnBackSide, so det = dx.dot(r1)
// keeps mortar grooves recessed and stone faces raised on both sides in WebGPU & WebGL 2).
function perturbNormalFromHeight(heightNode, baseNormal = normalView) {
    const dx = positionView.dFdx();
    const dy = positionView.dFdy();
    const r1 = dy.cross(baseNormal);
    const r2 = baseNormal.cross(dx);
    const det = dx.dot(r1);
    const grad = r1.mul(heightNode.dFdx()).add(r2.mul(heightNode.dFdy()));
    const raw = grad.mul(det.sign()).div(det.abs().max(1e-7));
    const len = length(raw);
    const clamped = raw.mul(min(len, float(1.45)).div(len.max(1e-6)));
    return baseNormal.sub(clamped).normalize();
}

function linearVec3FromHex(hex) {
    const c = new T.Color(hex);
    return vec3(c.r, c.g, c.b);
}

// Smooth distance-based micro-detail attenuation to prevent far-field aliasing/sparkling
function microAttenuation(rate = 10.0, floorVal = 0.16) {
    const px = length(positionWorld.dFdx()).add(length(positionWorld.dFdy())).mul(0.5);
    return clamp(float(1.0).div(float(1.0).add(px.mul(rate))), float(floorVal), float(1.0));
}

// --- Style-Specific Architectural Surface Evaluators ---

// Style 0: Roman Travertine Ashlar (600 x 300 mm running-bond coursing, +/-10% block contrast,
// horizontal mineral sedimentary banding, travertine pitting, dressed-stone edge pillowing).
// Returns vec4(toneMod, veinMask, mortarMask, reliefHeight)
const evalAshlarFace = Fn(([coord, fw]) => {
    const rowF = coord.y.div(0.30);
    const rowIdx = floor(rowF);
    const rowFrac = fract(rowF);
    // fract(rowIdx * 0.5) is exactly 0.0 on even courses and 0.5 on odd courses
    const stagger = fract(rowIdx.mul(0.5));
    const colF = coord.x.div(0.60).add(stagger);
    const colIdx = floor(colF);
    const colFrac = fract(colF);

    // Distance in meters to nearest vertical or horizontal mortar joint
    const distU = min(colFrac, float(1.0).sub(colFrac)).mul(0.60);
    const distV = min(rowFrac, float(1.0).sub(rowFrac)).mul(0.30);
    const distJoint = min(distU, distV);
    // Crisp 3.8 mm architectural ashlar joint with soft chamfered bevel (photographic, never cartoon-black)
    const mortarMask = smoothstep(float(0.0014), float(0.0040).add(fw), distJoint);

    const bSeed = hash21(vec2(colIdx, rowIdx).add(vec2(13.7, 29.3)));
    const bWarm = hash21(vec2(colIdx, rowIdx).add(vec2(71.1, 47.9))).sub(0.5);
    const bTone = bSeed.sub(0.5).mul(0.20); // +/- 10% per-block mineral contrast

    // Per-block offset stone grain + horizontal travertine mineral veining + pitting
    const grain = fbm2D(coord.mul(3.1).add(vec2(bSeed.mul(13.7), bWarm.mul(9.3)))).sub(0.5);
    const veinRaw = fbm2D2(vec2(coord.x.mul(1.15).add(bSeed.mul(7.3)), coord.y.mul(5.8).add(grain.mul(0.65))));
    const veinMask = smoothstep(float(0.34), float(0.76), veinRaw);
    const pitRaw = valueNoise2D(vec2(coord.x.mul(16.0).add(bSeed.mul(7.1)), coord.y.mul(44.0)));
    const pit = smoothstep(float(0.74), float(0.96), pitRaw);

    // Dressed-stone edge pillowing near mortar joints
    const pillow = smoothstep(float(0.005), float(0.034), distJoint);
    const relief = mortarMask.mul(0.72).add(pillow.mul(0.12)).add(grain.mul(0.18)).sub(pit.mul(0.24));
    return vec4(bTone.add(grain.mul(0.07)).add(bWarm.mul(0.035)), veinMask, mortarMask, relief);
}, {
    name: 'cantusEvalAshlarFace',
    type: 'vec4',
    inputs: [
        { name: 'coord', type: 'vec2' },
        { name: 'fw', type: 'float' },
    ],
});

// Style 1: Fractured Volcanic Basalt (angular columnar fracture seams, diagonal cleavage veins,
// crystalline specular micro-glints).
// Returns vec4(toneMod, veinMask, seamMask, reliefHeight)
const evalBasaltFace = Fn(([coord, fw]) => {
    const colWarp = fbm2D2(coord.mul(0.9)).sub(0.5).mul(0.14);
    const colF = coord.x.div(0.55).add(colWarp);
    const colIdx = floor(colF);
    const colFrac = fract(colF);
    const cSeed = hash21(vec2(colIdx, float(19.7)));

    // Staggered horizontal volcanic cleavage cracks per basalt column
    const segF = coord.y.div(0.85).add(cSeed.mul(1.37)).add(colWarp.mul(0.7));
    const segIdx = floor(segF);
    const segFrac = fract(segF);

    const distCol = min(colFrac, float(1.0).sub(colFrac)).mul(0.55);
    const distSeg = min(segFrac, float(1.0).sub(segFrac)).mul(0.85);
    const distCrack = min(distCol, distSeg);
    const seamMask = smoothstep(float(0.0022), float(0.0068).add(fw), distCrack);

    // Angular diagonal obsidian fracture veins (ridged noise)
    const fWarp = fbm2D(coord.mul(2.1).add(vec2(cSeed.mul(5.3), 11.1)));
    const diag = abs(sin(coord.x.mul(2.8).sub(coord.y.mul(1.9)).add(fWarp.mul(4.8))));
    const vein = smoothstep(float(0.0), float(0.22), diag).oneMinus();

    // Micro-crystalline mineral facets & volcanic pitting
    const crystal = valueNoise2D(coord.mul(38.0).add(vec2(cSeed.mul(17.0), segIdx.mul(7.0))));
    const facetSeed = hash21(vec2(colIdx, segIdx).add(vec2(5.1, 41.3)));
    const tone = facetSeed.sub(0.5).mul(0.24).add(fWarp.sub(0.5).mul(0.12));
    const bevel = smoothstep(float(0.006), float(0.036), distCrack);
    const relief = seamMask.mul(0.68).add(bevel.mul(0.16)).sub(vein.mul(0.18)).add(crystal.sub(0.5).mul(0.14));
    return vec4(tone, max(vein, smoothstep(float(0.78), float(0.96), crystal).mul(0.65)), seamMask, relief);
}, {
    name: 'cantusEvalBasaltFace',
    type: 'vec4',
    inputs: [
        { name: 'coord', type: 'vec2' },
        { name: 'fw', type: 'float' },
    ],
});

// Style 3: Board-Formed Concrete (crisp 15 cm horizontal cedar formwork planks, pour lifts,
// woodgrain imprint, periodic circular tie-rod dimples every 1.2 m x 0.9 m, aggregate micro-grain).
// Returns vec4(toneMod, grainAndTieDark, seamMask, reliefHeight)
const evalConcreteFace = Fn(([coord, fw]) => {
    // 15 cm horizontal formwork boards
    const plankF = coord.y.div(0.15);
    const plankIdx = floor(plankF);
    const plankFrac = fract(plankF);
    const pSeed = hash21(vec2(plankIdx, float(43.7)));

    // Staggered vertical plank end joints every 2.4 m
    const endF = coord.x.div(2.40).add(pSeed);
    const endIdx = floor(endF);
    const endFrac = fract(endF);
    const bSeed = hash21(vec2(plankIdx.add(endIdx.mul(11.3)), endIdx.add(7.9)));

    const distPlank = min(plankFrac, float(1.0).sub(plankFrac)).mul(0.15);
    const distEnd = min(endFrac, float(1.0).sub(endFrac)).mul(2.40);
    const plankSeam = smoothstep(float(0.0014), float(0.0042).add(fw), distPlank);
    const endSeam = smoothstep(float(0.0014), float(0.0040).add(fw), distEnd);

    // Deeper architectural pour lift seam every 1.8 m (12 planks)
    const liftF = coord.y.div(1.80);
    const liftFrac = fract(liftF);
    const distLift = min(liftFrac, float(1.0).sub(liftFrac)).mul(1.80);
    const liftSeam = smoothstep(float(0.0032), float(0.0092).add(fw), distLift);

    // Periodic recessed circular tie-rod dimples every 1.2 m x 0.9 m
    const tieCell = vec2(fract(coord.x.div(1.20)).sub(0.5).mul(1.20), fract(coord.y.div(0.90)).sub(0.5).mul(0.90));
    const tieDist = length(tieCell);
    const tieHole = smoothstep(float(0.015), float(0.026).add(fw), tieDist);
    const tieRim = smoothstep(float(0.024), float(0.042).add(fw), tieDist);

    // Cedar plank woodgrain imprint transferred onto poured concrete + fine aggregate
    const warp = fbm2D2(vec2(coord.x.mul(0.75).add(bSeed.mul(13.0)), coord.y.mul(5.0)));
    const imprint = sin(coord.y.mul(85.0).add(warp.mul(6.5)).add(bSeed.mul(6.283))).mul(0.5).add(0.5);
    const agg = valueNoise2D(coord.mul(48.0).add(vec2(bSeed.mul(19.0), 3.1))).sub(0.5);

    const seamMask = min(min(plankSeam, endSeam), min(liftSeam, tieHole));
    const tone = bSeed.sub(0.5).mul(0.18).add(agg.mul(0.07));
    const plankStep = bSeed.sub(0.5).mul(0.16);
    const relief = plankSeam.mul(0.45)
        .add(liftSeam.mul(0.24))
        .add(tieHole.mul(0.36))
        .add(tieRim.mul(0.06))
        .add(plankStep)
        .add(imprint.mul(0.09))
        .add(agg.mul(0.07));
    const veinMask = clamp(imprint.mul(0.42).add(float(1.0).sub(tieHole).mul(0.75)), float(0.0), float(1.0));
    return vec4(tone, veinMask, seamMask, relief);
}, {
    name: 'cantusEvalConcreteFace',
    type: 'vec4',
    inputs: [
        { name: 'coord', type: 'vec2' },
        { name: 'fw', type: 'float' },
    ],
});

// Style 4: Carrara Marble (book-matched 1.2 x 0.9 m slabs, hairline joints,
// sweeping domain-warped diagonal mineral veins).
// Returns vec4(slabTone, veinMask, jointMask, reliefHeight)
const evalMarbleFace = Fn(([coord, fw]) => {
    const colF = coord.x.div(1.20);
    const rowF = coord.y.div(0.90);
    const colIdx = floor(colF);
    const rowIdx = floor(rowF);
    const colFrac = fract(colF);
    const rowFrac = fract(rowF);

    const distU = min(colFrac, float(1.0).sub(colFrac)).mul(1.20);
    const distV = min(rowFrac, float(1.0).sub(rowFrac)).mul(0.90);
    const distJoint = min(distU, distV);
    const jointMask = smoothstep(float(0.0009), float(0.0030).add(fw), distJoint);

    const sSeed = hash21(vec2(colIdx, rowIdx).add(vec2(31.7, 53.3)));
    // Book-matched alternating horizontal mirror across slabs
    const mirrorSign = float(1.0).sub(fract(colIdx.mul(0.5)).mul(4.0));
    const mCoord = vec2(coord.x.mul(mirrorSign), coord.y);

    // Sweeping domain-warped diagonal Carrara mineral veins
    const warp = fbm2D(mCoord.mul(0.85).add(vec2(sSeed.mul(3.7), sSeed.mul(2.3))));
    const primaryWave = abs(sin(mCoord.x.mul(1.40).add(mCoord.y.mul(0.85)).add(warp.mul(5.2))));
    const veinPrimary = smoothstep(float(0.0), float(0.18), primaryWave).oneMinus();
    const fineWave = abs(sin(mCoord.x.mul(2.85).sub(mCoord.y.mul(1.35)).add(warp.mul(7.4))));
    const veinFine = smoothstep(float(0.0), float(0.22), fineWave).oneMinus().mul(0.45);
    const cloud = smoothstep(float(0.42), float(0.82), warp).mul(0.28);

    const veinMask = clamp(max(veinPrimary, veinFine).add(cloud), float(0.0), float(1.0));
    const slabTone = sSeed.sub(0.5).mul(0.06);
    const relief = jointMask.mul(0.48).add(veinPrimary.mul(0.04));
    return vec4(slabTone, veinMask, jointMask, relief);
}, {
    name: 'cantusEvalMarbleFace',
    type: 'vec4',
    inputs: [
        { name: 'coord', type: 'vec2' },
        { name: 'fw', type: 'float' },
    ],
});

// Style 5: Museum Basswood Maquette (laser-cut architectural basswood sheets, fine linear
// woodgrain fibers, crisp darkened laser-charred edge bevel seams).
// Returns vec4(toneMod, grainAndChar, seamMask, reliefHeight)
const evalBasswoodFace = Fn(([coord, fw]) => {
    const colF = coord.x.div(0.80);
    const rowF = coord.y.div(0.40);
    const colIdx = floor(colF);
    const rowIdx = floor(rowF);
    const colFrac = fract(colF);
    const rowFrac = fract(rowF);

    const distU = min(colFrac, float(1.0).sub(colFrac)).mul(0.80);
    const distV = min(rowFrac, float(1.0).sub(rowFrac)).mul(0.40);
    const distPanel = min(distU, distV);
    // Crisp laser-cut kerf seam + narrow toasted edge char halo
    const seamMask = smoothstep(float(0.0018), float(0.0052).add(fw), distPanel);
    const charHalo = smoothstep(float(0.004), float(0.020).add(fw), distPanel).oneMinus();

    const pSeed = hash21(vec2(colIdx, rowIdx).add(vec2(61.3, 17.9)));
    const warp = fbm2D2(vec2(coord.x.mul(0.8).add(pSeed.mul(9.0)), coord.y.mul(4.5)));
    const fiber = valueNoise2D(vec2(coord.x.mul(5.5).add(pSeed.mul(13.0)), coord.y.mul(110.0).add(warp.mul(2.5))));
    const ring = sin(coord.y.mul(28.0).add(warp.mul(4.6)).add(pSeed.mul(6.283))).mul(0.5).add(0.5);

    const tone = pSeed.sub(0.5).mul(0.14).add(fiber.sub(0.5).mul(0.09));
    const grainMask = clamp(ring.mul(0.50).add(fiber.mul(0.30)).add(charHalo.mul(0.55)), float(0.0), float(1.0));
    const bevel = smoothstep(float(0.004), float(0.018), distPanel);
    const relief = seamMask.mul(0.66).add(bevel.mul(0.14)).add(ring.mul(0.08)).add(fiber.mul(0.06));
    return vec4(tone, grainMask, seamMask, relief);
}, {
    name: 'cantusEvalBasswoodFace',
    type: 'vec4',
    inputs: [
        { name: 'coord', type: 'vec2' },
        { name: 'fw', type: 'float' },
    ],
});

// --- Material Builders ---

// 1. Primary Architectural Envelope (`limestone_ashlar`):
//    Driven live by `repUniforms` across all 6 architectural materiality styles:
//    0 = Roman Travertine Ashlar, 1 = Fractured Volcanic Basalt, 2 = Translucent Alabaster (+SSS),
//    3 = Board-Formed Concrete (+tie-rod dimples), 4 = Carrara Marble (+SSS), 5 = Museum Basswood.
function buildLimestoneAshlarNodes(rep) {
    const p = positionWorld;
    const w = triplanarWeights(normalWorldGeometry).toVar('ashlarW');
    const px = length(p.dFdx()).add(length(p.dFdy())).mul(0.5);
    const fw = max(px.mul(0.65), float(0.0012)).toVar('ashlarFw');

    // Triplanar coordinates
    const cX = vec2(p.z, p.y);
    const cY = vec2(p.x, p.z);
    const cZ = vec2(p.x, p.y);

    // Style weights (WGSL/GLSL safe, 1.0 on active style, 0.0 on others)
    const wBasalt = styleWeight(rep.uStoneStyle, 1).toVar('stBasalt');
    const wAlabaster = styleWeight(rep.uStoneStyle, 2).toVar('stAlabaster');
    const wConcrete = styleWeight(rep.uStoneStyle, 3).toVar('stConcrete');
    const wMarble = styleWeight(rep.uStoneStyle, 4).toVar('stMarble');
    const wBasswood = styleWeight(rep.uStoneStyle, 5).toVar('stBasswood');
    const wAshlar = clamp(
        float(1.0).sub(wBasalt.add(wConcrete).add(wMarble).add(wBasswood)),
        float(0.0),
        float(1.0),
    ).toVar('stAshlar');

    // Core ashlar sample (used by Travertine & Alabaster)
    const ashlarSample = evalAshlarFace(cX, fw).mul(w.x)
        .add(evalAshlarFace(cY, fw).mul(w.y))
        .add(evalAshlarFace(cZ, fw).mul(w.z))
        .toVar('ashlarSample');

    const basaltSample = evalBasaltFace(cX, fw).mul(w.x)
        .add(evalBasaltFace(cY, fw).mul(w.y))
        .add(evalBasaltFace(cZ, fw).mul(w.z))
        .toVar('basaltSample');

    const concreteSample = evalConcreteFace(cX, fw).mul(w.x)
        .add(evalConcreteFace(cY, fw).mul(w.y))
        .add(evalConcreteFace(cZ, fw).mul(w.z))
        .toVar('concreteSample');

    const marbleSample = evalMarbleFace(cX, fw).mul(w.x)
        .add(evalMarbleFace(cY, fw).mul(w.y))
        .add(evalMarbleFace(cZ, fw).mul(w.z))
        .toVar('marbleSample');

    const basswoodSample = evalBasswoodFace(cX, fw).mul(w.x)
        .add(evalBasswoodFace(cY, fw).mul(w.y))
        .add(evalBasswoodFace(cZ, fw).mul(w.z))
        .toVar('basswoodSample');

    // Swirling honey-amber translucent veining for Alabaster (style 2)
    const alaWarp = fbm2D(vec2(p.x.mul(0.55).add(p.z.mul(0.45)), p.y.mul(0.65)));
    const alaCloud = fbm2D(vec2(
        p.x.mul(0.75).add(alaWarp.mul(1.8)),
        p.y.mul(0.95).sub(p.z.mul(0.45)).add(alaWarp.mul(1.4)),
    )).toVar('alaCloud');
    const alaVein = smoothstep(float(0.28), float(0.76), alaCloud);

    // Blend active style sample
    const sample = ashlarSample.mul(wAshlar)
        .add(basaltSample.mul(wBasalt))
        .add(concreteSample.mul(wConcrete))
        .add(marbleSample.mul(wMarble))
        .add(basswoodSample.mul(wBasswood))
        .toVar('stoneActiveSample');

    const blockTone = sample.x;
    const rawVein = clamp(sample.y, float(0.0), float(1.0));
    const veinMask = mix(rawVein, alaVein, wAlabaster);
    const mortarMask = clamp(sample.z, float(0.0), float(1.0));
    const faceRelief = sample.w;

    // Large-scale 8 m geological mineral strata continuous across walls
    const strata = fbm2D(vec2(p.x.mul(0.125).add(p.z.mul(0.095)), p.y.mul(0.20))).sub(0.5).toVar('ashlarStrata');

    // Plinth moisture darkening near y in [0, 0.75] (strictly low < high for WGSL/GLSL safety)
    const plinthMask = smoothstep(float(0.0), float(0.75), p.y).oneMinus().toVar('ashlarPlinth');
    const plinthVar = fbm2D2(vec2(p.x.add(p.z).mul(0.85), p.y.mul(2.4)));
    // Soften plinth weathering on pristine museum basswood maquette
    const weatherStrength = float(1.0).sub(wBasswood.mul(0.72));
    const plinthDark = float(1.0).sub(
        plinthMask.mul(float(0.08).add(plinthVar.mul(0.075))).mul(weatherStrength),
    );

    // Subtle cornice / vertical rain-wash weathering streaks across tall elevations
    const streakNoise = fbm2D2(vec2(p.x.add(p.z).mul(1.65), p.y.mul(0.22)));
    const verticalFace = float(1.0).sub(w.y);
    const upperMask = smoothstep(float(0.45), float(2.8), p.y);
    const streakDark = float(1.0).sub(
        smoothstep(float(0.56), float(0.92), streakNoise)
            .mul(verticalFace)
            .mul(upperMask)
            .mul(0.065)
            .mul(weatherStrength),
    );

    // Base stone & mineral veining color modulated by per-block contrast & 8 m strata
    const veinWeight = mix(
        float(0.52),
        float(0.82),
        clamp(wMarble.add(wAlabaster).add(wBasalt.mul(0.7)), float(0.0), float(1.0)),
    );
    const stoneBody = mix(rep.uStoneColor, rep.uStoneVein, veinMask.mul(veinWeight))
        .mul(float(1.0).add(blockTone).add(strata.mul(0.095)));

    // Natural recessed mortar & formwork seam shading (-16% warm cavity contrast, never stark black outlines)
    const mortarShaded = mix(rep.uMortarColor, stoneBody, float(0.45)).mul(0.86);
    const colorNode = mix(mortarShaded, stoneBody, mortarMask)
        .mul(plinthDark)
        .mul(streakDark)
        .max(0.0);

    // Dynamic roughness centered on uStoneRoughness:
    // - Basalt gets micro-crystalline specular glints on crystal faces
    // - Marble & Alabaster get honed satin luster on smooth mineral faces
    // - Mortar grooves stay distinctly matte
    const basaltGlint = wBasalt.mul(veinMask).mul(0.20);
    const marblePolish = wMarble.mul(float(1.0).sub(veinMask).mul(0.08));
    const roughFace = rep.uStoneRoughness
        .sub(blockTone.mul(0.28))
        .sub(strata.mul(0.08))
        .sub(plinthMask.mul(0.04))
        .sub(basaltGlint)
        .sub(marblePolish);
    const mortarRough = clamp(rep.uStoneRoughness.add(0.16), float(0.50), float(0.96));
    const roughnessNode = clamp(
        mix(mortarRough, roughFace, mortarMask),
        float(0.14),
        float(0.96),
    );

    // Tactile normal relief boosted by uBumpBoost for authoritative raking sunlight
    const atten = microAttenuation(10.0, 0.18);
    const height = faceRelief.mul(0.0092).add(strata.mul(0.0012)).mul(rep.uBumpBoost).mul(atten);
    const normalNode = perturbNormalFromHeight(height);

    // Backlit subsurface-scattering (SSS) wrap glow for Translucent Alabaster & Carrara Marble.
    // Uses faceDirection-safe `normalWorld` so interior vaults & double-sided shells glow accurately.
    const nWorld = normalWorld.normalize();
    const backlit = pow(clamp(dot(nWorld.negate(), rep.uSunDir), float(0.0), float(1.0)), float(2.0));
    const wrapGlow = pow(clamp(dot(nWorld, rep.uSunDir).mul(0.5).add(0.5), float(0.0), float(1.0)), float(2.2)).mul(0.24);
    const sssTint = mix(vec3(1.15, 0.68, 0.25), vec3(0.94, 0.96, 1.04), wMarble);
    const sssMod = float(0.65).add(alaCloud.mul(0.55));
    const emissiveNode = backlit.add(wrapGlow).mul(rep.uSssStrength).mul(sssTint).mul(sssMod);

    return { colorNode, roughnessNode, normalNode, emissiveNode };
}

// 2. Honed Stone / Floor Slabs (`limestone_honed`):
//    1200 x 900 mm honed slabs with hairline chamfered joints, adapting dynamically to every
//    representation palette (warm marble, wet-honed obsidian slate, glowing alabaster,
//    slate terrazzo, mirror-honed Carrara marble, or matte museum board).
const evalHonedFace = Fn(([coord, fw]) => {
    const colF = coord.x.div(1.20);
    const rowF = coord.y.div(0.90);
    const colIdx = floor(colF);
    const rowIdx = floor(rowF);
    const colFrac = fract(colF);
    const rowFrac = fract(rowF);

    const distU = min(colFrac, float(1.0).sub(colFrac)).mul(1.20);
    const distV = min(rowFrac, float(1.0).sub(rowFrac)).mul(0.90);
    const distJoint = min(distU, distV);
    // Hairline 2.5 mm chamfered joint
    const jointMask = smoothstep(float(0.0010), float(0.0034).add(fw), distJoint);

    const sSeed = hash21(vec2(colIdx, rowIdx).add(vec2(43.1, 19.7)));
    const slabTone = sSeed.sub(0.5).mul(0.095);

    // Sweeping calcite/mineral veining (continuous within slab, shifted per slab)
    const warp = fbm2D(coord.mul(0.85).add(vec2(sSeed.mul(5.3), sSeed.mul(3.7))));
    const veinWave = abs(sin(coord.x.mul(1.55).add(coord.y.mul(1.05)).add(warp.mul(5.2))));
    const vein = smoothstep(float(0.0), float(0.18), veinWave).oneMinus();
    const micro = fbm2D2(coord.mul(5.5).add(vec2(sSeed.mul(11.0), 0.0))).sub(0.5);

    return vec4(slabTone.add(micro.mul(0.03)), vein, jointMask, warp);
}, {
    name: 'cantusEvalHonedFace',
    type: 'vec4',
    inputs: [
        { name: 'coord', type: 'vec2' },
        { name: 'fw', type: 'float' },
    ],
});

function buildLimestoneHonedNodes(rep) {
    const p = positionWorld;
    const w = triplanarWeights(normalWorldGeometry).toVar('honedW');
    const px = length(p.dFdx()).add(length(p.dFdy())).mul(0.5);
    const fw = max(px.mul(0.65), float(0.0009)).toVar('honedFw');

    const blended = evalHonedFace(vec2(p.z, p.y), fw)
        .mul(w.x)
        .add(evalHonedFace(vec2(p.x, p.z), fw).mul(w.y))
        .add(evalHonedFace(vec2(p.x, p.y), fw).mul(w.z))
        .toVar('honedSample');

    const slabTone = blended.x;
    const vein = clamp(blended.y, float(0.0), float(1.0));
    const jointMask = clamp(blended.z, float(0.0), float(1.0));
    const macroWarp = blended.w;

    const wConcrete = styleWeight(rep.uStoneStyle, 3);
    const wMarble = styleWeight(rep.uStoneStyle, 4);
    const wBasswood = styleWeight(rep.uStoneStyle, 5);

    // Terrazzo aggregate chips when in concrete-corten mode
    const chipNoise = valueNoise2D(vec2(p.x.mul(22.0), p.z.mul(22.0)));
    const terrazzoChip = smoothstep(float(0.70), float(0.92), chipNoise).mul(wConcrete);

    // Gentle 6 m gallery-wide mineral tonal flow
    const macro = fbm2D2(vec2(p.x.mul(0.16), p.z.mul(0.16))).sub(0.5).toVar('honedMacro');

    const veinBlend = mix(float(0.32), float(0.75), wMarble).mul(float(1.0).sub(wBasswood.mul(0.85)));
    const slabColor = mix(rep.uFloorColor, rep.uStoneVein, vein.mul(veinBlend))
        .add(vec3(0.09, 0.085, 0.08).mul(terrazzoChip))
        .mul(float(1.0).add(slabTone).add(macro.mul(0.065)));

    const jointColor = mix(rep.uMortarColor.mul(0.78), rep.uFloorColor.mul(0.82), float(0.35));
    const colorNode = mix(jointColor, slabColor, jointMask).max(0.0);

    // Satin/mirror honed roughness centered on uFloorRoughness (obsidian 0.22, Carrara 0.20, museum board 0.88)
    const satinFace = rep.uFloorRoughness
        .sub(vein.mul(0.06))
        .add(macroWarp.sub(0.5).mul(0.11))
        .add(macro.mul(0.06))
        .sub(terrazzoChip.mul(0.08));
    const jointRough = clamp(rep.uFloorRoughness.add(0.18), float(0.34), float(0.95));
    const roughnessNode = clamp(
        mix(jointRough, satinFace, jointMask),
        float(0.12),
        float(0.94),
    );

    const atten = microAttenuation(10.0, 0.20);
    const height = jointMask.mul(0.0042)
        .add(macroWarp.mul(0.0006))
        .add(vein.mul(0.0004))
        .mul(rep.uBumpBoost)
        .mul(atten);
    const normalNode = perturbNormalFromHeight(height);

    // Subtle luminous floor SSS for backlit Alabaster & Carrara
    const nWorld = normalWorld.normalize();
    const backlit = pow(clamp(dot(nWorld.negate(), rep.uSunDir), float(0.0), float(1.0)), float(2.0));
    const wrapGlow = pow(clamp(dot(nWorld, rep.uSunDir).mul(0.5).add(0.5), float(0.0), float(1.0)), float(2.2)).mul(0.18);
    const sssTint = mix(vec3(1.12, 0.68, 0.26), vec3(0.94, 0.96, 1.04), wMarble);
    const emissiveNode = backlit.add(wrapGlow).mul(rep.uSssStrength).mul(0.40).mul(sssTint);

    return { colorNode, roughnessNode, normalNode, emissiveNode };
}

// 3. Timber Soffit & Timber Endgrain: directional plank seams aligned to craft.mjs metric span UVs,
//    world-space phase drift (zero repetition), organic warped rings, recessed shadow grooves,
//    live palette color/roughness via uTimberColor & uTimberRoughness, boosted relief normals.
function buildTimberNodes(isEndgrain, rep) {
    const p = positionWorld;
    const uvCoord = uv();
    const plankW = isEndgrain ? 0.095 : 0.22;
    const ringFreq = isEndgrain ? 38.0 : 24.0;

    // World-space macro phase so different beams/slats never repeat the exact same grain
    const worldOffset = vec2(
        p.x.mul(0.17).add(p.z.mul(0.13)),
        p.y.mul(0.21).sub(p.z.mul(0.09)),
    );

    const plankF = uvCoord.y.div(plankW);
    const plankIdx = floor(plankF);
    const plankFrac = fract(plankF);
    const plankSeed = hash21(vec2(plankIdx, float(isEndgrain ? 19.3 : 7.1)));

    // Staggered plank end-butt joints along span every 3.6 m (soffit) or 2.4 m (staves)
    const spanLen = isEndgrain ? 2.4 : 3.6;
    const spanF = uvCoord.x.div(spanLen).add(plankSeed);
    const spanIdx = floor(spanF);
    const spanFrac = fract(spanF);
    const boardSeed = hash21(vec2(plankIdx.add(spanIdx.mul(7.3)), spanIdx.add(13.1))).toVar();

    const distPlank = min(plankFrac, float(1.0).sub(plankFrac)).mul(plankW);
    const distButt = min(spanFrac, float(1.0).sub(spanFrac)).mul(spanLen);
    const fw = max(fwidth(uvCoord.x).add(fwidth(uvCoord.y)).mul(0.45), float(0.0010));
    const plankSeam = smoothstep(float(0.0018), float(0.0052).add(fw), distPlank);
    const buttSeam = smoothstep(float(0.0010), float(0.0032).add(fw), distButt);
    const seamMask = min(plankSeam, buttSeam).toVar();

    // Organic warped annual growth rings along span U
    const warp = fbm2D(
        vec2(
            uvCoord.x.mul(0.42).add(boardSeed.mul(17.3)).add(worldOffset.x),
            uvCoord.y.mul(3.4).add(boardSeed.mul(9.1)).add(worldOffset.y),
        ),
    );
    const cathedral = sin(uvCoord.x.mul(0.85).add(boardSeed.mul(6.283))).mul(1.7);
    const ringWave = sin(uvCoord.y.mul(ringFreq).add(warp.mul(6.8)).add(cathedral)).mul(0.5).add(0.5);
    const ring = pow(clamp(ringWave, float(0.0), float(1.0)), float(1.35)).toVar();

    // Fine directional wood fibers along span U
    const fiber = valueNoise2D(
        vec2(uvCoord.x.mul(3.2).add(boardSeed.mul(11.0)), uvCoord.y.mul(92.0).add(warp.mul(2.0))),
    ).sub(0.5).toVar();

    const base = isEndgrain ? rep.uTimberColor.mul(0.84) : rep.uTimberColor;
    const boardTone = float(1.0).add(boardSeed.sub(0.5).mul(0.18));
    const grainTone = float(0.82).add(ring.mul(0.28)).add(fiber.mul(0.10));
    // Deep recessed plank shadow grooves
    const grooveAo = mix(float(0.48), float(1.0), seamMask);
    const warmShift = vec3(boardSeed.sub(0.5).mul(0.025), boardSeed.sub(0.5).mul(0.010), float(0.0));

    const colorNode = base.mul(boardTone).mul(grainTone).add(warmShift).mul(grooveAo).max(0.0);

    // Rich timber roughness centered on uTimberRoughness
    const woodRough = rep.uTimberRoughness
        .add(float(1.0).sub(ring).mul(0.14))
        .add(fiber.abs().mul(0.08))
        .add(boardSeed.sub(0.5).mul(0.07));
    const grooveRough = clamp(rep.uTimberRoughness.add(0.22), float(0.55), float(0.92));
    const roughnessNode = clamp(
        mix(grooveRough, woodRough, seamMask),
        float(0.26),
        float(0.92),
    );

    const atten = microAttenuation(10.0, 0.16);
    const height = seamMask
        .mul(0.0068)
        .add(ring.mul(0.0019))
        .add(fiber.mul(0.0007))
        .mul(rep.uBumpBoost)
        .mul(atten);
    const normalNode = perturbNormalFromHeight(height);

    return { colorNode, roughnessNode, normalNode };
}

// 4. Architectural Metal / Trim (`bronze_patinated`):
//    Live palette switching across patinated bronze, hammered 24k molten gold, antique brass,
//    velvet-rust oxidized Corten weathering steel, ultramarine lapis lazuli + pyrite gold flecks,
//    and satin brass model pins — driven by uMetalColor, uMetalDeepColor, uMetalRoughness, uMetalMetalness.
const evalBronzeFace = Fn(([coord]) => {
    const streak = valueNoise2D(vec2(coord.x.mul(6.5), coord.y.mul(110.0)));
    const fine = valueNoise2D(vec2(coord.x.mul(18.0), coord.y.mul(220.0)));
    const patina = fbm2D(coord.mul(1.55));
    const hammer = valueNoise2D(coord.mul(24.0).add(vec2(7.3, 13.9)));
    return vec4(streak.mul(0.65).add(fine.mul(0.35)), patina, hammer, valueNoise2D(coord.mul(54.0)));
}, {
    name: 'cantusEvalBronzeFace',
    type: 'vec4',
    inputs: [{ name: 'coord', type: 'vec2' }],
});

function buildBronzePatinatedNodes(rep) {
    const p = positionWorld;
    const w = triplanarWeights(normalWorldGeometry).toVar('bronzeW');

    const b = evalBronzeFace(vec2(p.z, p.y))
        .mul(w.x)
        .add(evalBronzeFace(vec2(p.x, p.z)).mul(w.y))
        .add(evalBronzeFace(vec2(p.x, p.y)).mul(w.z))
        .toVar('bronzeSample');

    const brush = b.x.sub(0.5);
    const patina = b.y;
    const hammer = b.z.sub(0.5);
    const sparkle = b.w;

    const wBasalt = styleWeight(rep.uStoneStyle, 1);
    const wConcrete = styleWeight(rep.uStoneStyle, 3);
    const wMarble = styleWeight(rep.uStoneStyle, 4);

    const burnish = smoothstep(float(0.28), float(0.74), patina);

    // Subtle gold pyrite veins/flecks inside Ultramarine Lapis Lazuli (style 4)
    const lapisFleck = smoothstep(float(0.84), float(0.96), sparkle).mul(wMarble);
    const pyriteGold = linearVec3FromHex('#e6be58');

    // Velvet rust patina modulation for Corten steel (style 3)
    const cortenRust = smoothstep(float(0.32), float(0.76), patina).mul(wConcrete);
    const cortenAccent = linearVec3FromHex('#bf5826');

    const baseMetal = mix(rep.uMetalDeepColor, rep.uMetalColor, burnish.mul(0.78).add(0.22));
    const accented = mix(baseMetal, cortenAccent, cortenRust.mul(0.45));
    const colorNode = mix(accented, pyriteGold, lapisFleck.mul(0.85))
        .mul(float(1.0).add(brush.mul(0.14)))
        .max(0.0);

    // Dynamic roughness centered on uMetalRoughness + Corten rust roughness / Lapis specular polish
    const roughSpread = mix(float(0.14), float(0.20), wConcrete);
    const roughnessNode = clamp(
        rep.uMetalRoughness
            .add(float(0.5).sub(burnish).mul(roughSpread))
            .add(brush.mul(0.07))
            .sub(lapisFleck.mul(0.10)),
        float(0.10),
        float(0.92),
    );

    // Dynamic metalness driven by uMetalMetalness (plus pyrite gold glint on Lapis)
    const metalnessNode = clamp(rep.uMetalMetalness.add(lapisFleck.mul(0.38)), float(0.0), float(1.0));

    const atten = microAttenuation(14.0, 0.14);
    const hammerRelief = hammer.mul(0.0022).mul(wBasalt);
    const cortenRelief = patina.mul(0.0028).mul(wConcrete);
    const height = brush.mul(0.0014)
        .add(patina.mul(0.0008))
        .add(hammerRelief)
        .add(cortenRelief)
        .mul(rep.uBumpBoost)
        .mul(atten);
    const normalNode = perturbNormalFromHeight(height);

    return {
        colorNode,
        roughnessNode,
        metalnessNode,
        normalNode,
        metalness: 0.88,
    };
}

// 5. Court Gravel: multi-scale crushed pale limestone pebbles with crisp micro-normals
const evalGravelFace = Fn(([coord]) => {
    const coarse = valueNoise2D(coord.mul(18.0));
    const med = valueNoise2D(coord.mul(44.0).add(vec2(7.3, 19.1)));
    const fine = valueNoise2D(coord.mul(96.0).add(vec2(29.7, 3.9)));
    const macro = fbm2D2(coord.mul(0.45));
    const pebble = coarse.mul(0.45).add(med.mul(0.35)).add(fine.mul(0.20));
    return vec2(pebble, macro);
}, {
    name: 'cantusEvalGravelFace',
    type: 'vec2',
    inputs: [{ name: 'coord', type: 'vec2' }],
});

function buildCourtGravelNodes(rep) {
    const p = positionWorld;
    const w = triplanarWeights(normalWorldGeometry).toVar('gravelW');

    const g = evalGravelFace(vec2(p.z, p.y))
        .mul(w.x)
        .add(evalGravelFace(vec2(p.x, p.z)).mul(w.y))
        .add(evalGravelFace(vec2(p.x, p.y)).mul(w.z))
        .toVar('gravelSample');

    const pebble = g.x;
    const macro = g.y;

    const base = mix(linearVec3FromHex('#c8bfb0'), rep.uFloorColor, float(0.35));
    const tone = float(0.84).add(pebble.mul(0.26)).add(macro.sub(0.5).mul(0.09));
    const colorNode = base.mul(tone).max(0.0);
    const roughnessNode = clamp(float(0.95).sub(pebble.mul(0.11)), float(0.84), float(0.96));

    const atten = microAttenuation(12.0, 0.14);
    const height = pebble.mul(0.0052).add(macro.mul(0.0014)).mul(rep.uBumpBoost).mul(atten);
    const normalNode = perturbNormalFromHeight(height);

    return { colorNode, roughnessNode, normalNode };
}

// 6. Court Earth: calm dry architectural meadow / muted mineral earth with crisp micro-normals
const evalEarthFace = Fn(([coord]) => {
    const macro = fbm2D(coord.mul(0.32));
    const mid = fbm2D2(coord.mul(2.4).add(vec2(11.3, 5.7)));
    const micro = valueNoise2D(coord.mul(16.0));
    const h = macro.mul(0.50).add(mid.mul(0.32)).add(micro.mul(0.18));
    return vec2(h, macro);
}, {
    name: 'cantusEvalEarthFace',
    type: 'vec2',
    inputs: [{ name: 'coord', type: 'vec2' }],
});

function buildCourtEarthNodes(rep) {
    const p = positionWorld;
    const w = triplanarWeights(normalWorldGeometry).toVar('earthW');

    const e = evalEarthFace(vec2(p.z, p.y))
        .mul(w.x)
        .add(evalEarthFace(vec2(p.x, p.z)).mul(w.y))
        .add(evalEarthFace(vec2(p.x, p.y)).mul(w.z))
        .toVar('earthSample');

    const h = e.x;
    const macro = e.y;

    const dryMeadow = linearVec3FromHex('#8a8c76');
    const warmSoil = linearVec3FromHex('#827c68');
    const colorNode = mix(warmSoil, dryMeadow, smoothstep(float(0.25), float(0.75), macro))
        .mul(float(0.88).add(h.mul(0.22)))
        .max(0.0);
    const roughnessNode = clamp(float(0.95).sub(h.mul(0.10)), float(0.84), float(0.95));

    const atten = microAttenuation(10.0, 0.16);
    const height = h.mul(0.0038).mul(rep.uBumpBoost).mul(atten);
    const normalNode = perturbNormalFromHeight(height);

    return { colorNode, roughnessNode, normalNode };
}

// 7. Foliage: natural muted olive/sage canopy variation with soft leaf-cluster normal breakup
const evalLeafFace = Fn(([coord]) => {
    const cluster = fbm2D(coord.mul(2.8));
    const leaf = valueNoise2D(coord.mul(14.5).add(vec2(5.1, 17.3)));
    return vec2(cluster.mul(0.62).add(leaf.mul(0.38)), cluster);
}, {
    name: 'cantusEvalLeafFace',
    type: 'vec2',
    inputs: [{ name: 'coord', type: 'vec2' }],
});

function buildFoliageNodes() {
    const p = positionWorld;
    const w = triplanarWeights(normalWorldGeometry).toVar('foliageW');

    const f = evalLeafFace(vec2(p.z, p.y))
        .mul(w.x)
        .add(evalLeafFace(vec2(p.x, p.z)).mul(w.y))
        .add(evalLeafFace(vec2(p.x, p.y)).mul(w.z))
        .toVar('foliageSample');

    const leafVal = f.x;
    const cluster = f.y;
    // Gentle crown-height warmth so upper sunlit leaves read slightly warmer than shaded undersides
    const crownLift = smoothstep(float(1.2), float(5.5), p.y).mul(0.10);

    const shadedOlive = linearVec3FromHex('#556147');
    const sunlitSage = linearVec3FromHex('#727f60');
    const colorNode = mix(shadedOlive, sunlitSage, clamp(cluster.add(crownLift), float(0.0), float(1.0)))
        .mul(float(0.84).add(leafVal.mul(0.28)))
        .max(0.0);

    const roughnessNode = clamp(float(0.92).sub(leafVal.mul(0.16)), float(0.76), float(0.92));

    const atten = microAttenuation(9.0, 0.18);
    const height = leafVal.mul(0.0044).mul(atten);
    const normalNode = perturbNormalFromHeight(height);

    return { colorNode, roughnessNode, normalNode };
}

// 8. Procedural Cathedral Leaded Stained Glass Evaluator
//    Architectural Gothic lancet mullions + pointed arched transom ribs + 45-deg diamond quarry
//    leaded grid + jewel-toned ruby/cobalt/amber/emerald panes with dark lead cames.
//    Returns vec4(jewelR, jewelG, jewelB, leadMask)
const evalStainedGlass = Fn(([coord, fw]) => {
    // Gothic lancet bays (0.90 m wide) & pointed arched transom tiers (1.35 m tall)
    const bayW = float(0.90);
    const tierH = float(1.35);
    const colF = coord.x.div(bayW);
    const colIdx = floor(colF);
    const colFrac = fract(colF);
    const distMullion = min(colFrac, float(1.0).sub(colFrac)).mul(bayW);

    // Pointed gothic lancet arch profile along transom
    const archRise = float(0.5).sub(abs(colFrac.sub(0.5))).mul(0.46);
    const rowF = coord.y.sub(archRise).div(tierH);
    const rowIdx = floor(rowF);
    const rowFrac = fract(rowF);
    const distTransom = min(rowFrac, float(1.0).sub(rowFrac)).mul(tierH);

    // Subtle circular medallion rose ring centered in each lancet tier
    const medCenter = vec2(colFrac.sub(0.5).mul(bayW), rowFrac.sub(0.52).mul(tierH));
    const medRad = length(medCenter);
    const distMedRing = abs(medRad.sub(0.26));

    // Classic 45-degree cathedral diamond quarry leaded grid (0.22 m pitch)
    const qScale = float(0.22);
    const q1 = coord.x.add(coord.y).div(qScale);
    const q2 = coord.x.sub(coord.y).div(qScale);
    const q1Frac = fract(q1);
    const q2Frac = fract(q2);
    const distQ1 = min(q1Frac, float(1.0).sub(q1Frac)).mul(qScale).mul(0.7071);
    const distQ2 = min(q2Frac, float(1.0).sub(q2Frac)).mul(qScale).mul(0.7071);
    const distQuarry = min(distQ1, distQ2);

    // Lead came masks (1.0 on lead, 0.0 inside glass) — strictly low < high smoothstep!
    const mullionLead = smoothstep(float(0.012), float(0.022).add(fw), distMullion).oneMinus();
    const transomLead = smoothstep(float(0.009), float(0.017).add(fw), distTransom).oneMinus();
    const medLead = smoothstep(float(0.006), float(0.013).add(fw), distMedRing).oneMinus();
    const quarryLead = smoothstep(float(0.004), float(0.009).add(fw), distQuarry).oneMinus();
    const leadMask = clamp(max(max(mullionLead, transomLead), max(medLead, quarryLead)), float(0.0), float(1.0));

    // Per-cell deterministic jewel palette (ruby, cathedral cobalt, warm amber gold, sacred emerald)
    const inMed = smoothstep(float(0.24), float(0.27), medRad).oneMinus();
    const cellSeed = hash21(vec2(floor(q1), floor(q2)).add(vec2(colIdx.mul(7.3), rowIdx.mul(11.1))));
    const paneRipple = fbm2D2(coord.mul(5.5).add(vec2(cellSeed.mul(13.0), 3.7))).mul(0.28).add(0.86);

    const ruby = linearVec3FromHex('#b81834');
    const cobalt = linearVec3FromHex('#173eb5');
    const amber = linearVec3FromHex('#e29c24');
    const emerald = linearVec3FromHex('#1b7a48');

    const w1 = smoothstep(float(0.22), float(0.28), cellSeed);
    const w2 = smoothstep(float(0.52), float(0.58), cellSeed);
    const w3 = smoothstep(float(0.78), float(0.84), cellSeed);
    const baseJewel = mix(mix(ruby, cobalt, w1), mix(amber, emerald, w3), w2);
    // Warm amber/ruby highlight inside central rose medallions
    const medJewel = mix(amber, ruby, smoothstep(float(0.11), float(0.18), medRad));
    const jewel = mix(baseJewel, medJewel, inMed.mul(0.72)).mul(paneRipple);

    return vec4(jewel.x, jewel.y, jewel.z, leadMask);
}, {
    name: 'cantusEvalStainedGlass',
    type: 'vec4',
    inputs: [
        { name: 'coord', type: 'vec2' },
        { name: 'fw', type: 'float' },
    ],
});

// --- Public API ---

export const PROCEDURAL_MATERIAL_KEYS = Object.freeze([
    'limestone_ashlar',
    'limestone_honed',
    'timber_soffit',
    'timber_endgrain',
    'bronze_patinated',
    'court_gravel',
    'court_earth',
    'foliage',
]);

/**
 * Attach infinite-resolution world-space / triplanar TSL PBR nodes to a NodeMaterial.
 * Preserves `plain_plaster` (neutral diagnostic clay), `glazing_clear`, and `water_basin`.
 * Stores `baseNormalNode`, `baseColorNode`, `baseRoughnessNode`, and optional `baseEmissiveNode`
 * on `material.userData` so downstream layers (e.g. `surface-fields.mjs`, caustics) can compose
 * on top without overwriting.
 * @param {any} material
 * @param {string} key
 * @param {RepresentationUniforms | null} [repUniforms=null]
 * @returns {boolean}
 */
export function applyProceduralPbrNodes(material, key, repUniforms = null) {
    if (!material || !material.isNodeMaterial) return false;
    const rep = repUniforms || createRepresentationUniforms();
    /** @type {{ colorNode: any, roughnessNode: any, normalNode: any, metalnessNode?: any, emissiveNode?: any, metalness?: number } | null} */
    let built = null;
    if (key === 'limestone_ashlar') built = buildLimestoneAshlarNodes(rep);
    else if (key === 'limestone_honed') built = buildLimestoneHonedNodes(rep);
    else if (key === 'timber_soffit') built = buildTimberNodes(false, rep);
    else if (key === 'timber_endgrain') built = buildTimberNodes(true, rep);
    else if (key === 'bronze_patinated') built = buildBronzePatinatedNodes(rep);
    else if (key === 'court_gravel') built = buildCourtGravelNodes(rep);
    else if (key === 'court_earth') built = buildCourtEarthNodes(rep);
    else if (key === 'foliage') built = buildFoliageNodes();
    else return false;

    material.colorNode = built.colorNode;
    material.roughnessNode = built.roughnessNode;
    material.normalNode = built.normalNode;
    if (built.metalnessNode) {
        material.metalnessNode = built.metalnessNode;
    }
    if (built.emissiveNode) {
        material.emissiveNode = built.emissiveNode;
    }
    if (Number.isFinite(built.metalness)) {
        material.metalness = built.metalness;
    }

    material.userData = material.userData || {};
    material.userData.procedural = true;
    material.userData.repUniforms = rep;
    material.userData.baseColorNode = built.colorNode;
    material.userData.baseRoughnessNode = built.roughnessNode;
    material.userData.baseNormalNode = built.normalNode;
    if (built.emissiveNode) {
        material.userData.baseEmissiveNode = built.emissiveNode;
    }
    material.needsUpdate = true;
    return true;
}

/**
 * Create a physically calibrated architectural glazing MeshPhysicalNodeMaterial
 * with crisp Fresnel reflections, procedural leaded cathedral stained glass (when
 * `repUniforms.uStainedGlass > 0`), and mutable `.color` preserved for `tintGlazing()`.
 * @param {Record<string, any>} [spec={}]
 * @param {Record<string, any>} [options={}]
 */
export function createPhysicalGlazingMaterial(spec = {}, options = {}) {
    const colorHex = options.colorHex || spec.colorHex || '#c9dce2';
    const baseRoughness = options.roughness ?? 0.04;
    const mat = new MeshPhysicalNodeMaterial({
        name: options.name || spec.id || 'glazing_clear',
        color: new T.Color(colorHex),
        ior: options.ior ?? 1.5,
        roughness: baseRoughness,
        metalness: options.metalness ?? 0.0,
        specularIntensity: options.specularIntensity ?? 0.92,
        transparent: true,
        opacity: options.opacity ?? 0.22,
        envMapIntensity: options.envMapIntensity ?? 1.65,
        side: T.DoubleSide,
        shadowSide: T.FrontSide,
        depthWrite: false,
        emissive: new T.Color(0x000000),
        emissiveIntensity: 0,
    });

    const rep = options.repUniforms || createRepresentationUniforms();
    const sg = clamp(rep.uStainedGlass, float(0.0), float(1.0));

    // Crisp grazing Fresnel opacity boost so clear glass stays crystal-clear head-on (0.18)
    // and catches sky/courtyard reflections at grazing angles (0.58).
    const viewDir = positionView.negate().normalize();
    const ndv = clamp(abs(dot(normalView.normalize(), viewDir)), float(0.0), float(1.0));
    const fresnel = pow(float(1.0).sub(ndv), float(4.0));
    const clearOpacity = mix(float(0.18), float(0.58), fresnel);

    // Axis-aligned world-space stained glass coordinates (walls + overhead skylights/oculi)
    const p = positionWorld;
    const an = abs(normalWorldGeometry);
    const useXWall = smoothstep(float(0.45), float(0.55), an.x);
    const useRoof = smoothstep(float(0.45), float(0.55), an.y);
    const wallCoord = mix(vec2(p.x, p.y), vec2(p.z, p.y), useXWall);
    const glassCoord = mix(wallCoord, vec2(p.x, p.z), useRoof);

    const px = length(p.dFdx()).add(length(p.dFdy())).mul(0.5);
    const fw = max(px.mul(0.65), float(0.0010));
    const stained = evalStainedGlass(glassCoord, fw).toVar('stainedSample');
    const jewelColor = vec3(stained.x, stained.y, stained.z);
    const leadMask = stained.w;
    const leadColor = linearVec3FromHex('#14161a');

    // Blend seamlessly between clear glazing (preserving mutable mat.color via materialColor)
    // and cathedral leaded stained glass with backlit jewel radiance.
    const stainedColor = mix(jewelColor, leadColor, leadMask);
    const stainedOpacity = mix(float(0.76), float(0.92), leadMask);
    const stainedRoughness = mix(float(0.14), float(0.72), leadMask);
    const backlitBoost = float(0.65).add(fresnel.mul(0.20));
    const stainedEmissive = jewelColor.mul(float(1.0).sub(leadMask)).mul(sg).mul(backlitBoost);

    mat.colorNode = mix(materialColor, stainedColor, sg);
    mat.opacityNode = mix(clearOpacity, stainedOpacity, sg);
    mat.roughnessNode = mix(float(baseRoughness), stainedRoughness, sg);
    mat.emissiveNode = stainedEmissive;

    mat.userData = mat.userData || {};
    mat.userData.repUniforms = rep;
    mat.userData.baseEmissiveNode = stainedEmissive;

    return mat;
}
