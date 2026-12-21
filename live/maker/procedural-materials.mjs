// Infinite-resolution world-space / triplanar procedural PBR material nodes (TSL)
// for Cantus (`three@0.187.0`, compiles to both WGSL for WebGPU and GLSL for WebGL 2).
// Explicit named imports from `three/tsl` and `three/webgpu` preserve strict tree-shaking.

import * as T from 'three';
import { MeshPhysicalNodeMaterial } from 'three/webgpu';
import {
    Fn,
    vec2,
    vec3,
    vec4,
    float,
    positionWorld,
    normalWorldGeometry,
    normalView,
    positionView,
    faceDirection,
    sin,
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

// Screen-space world-scale derivative bump-to-normal perturbation.
// Evaluates true slope (dH / dMeters) so relief stays physically consistent from 10 cm to 40 m,
// while clamping extreme grazing spikes for artifact-free silhouettes.
function perturbNormalFromHeight(heightNode, baseNormal = normalView) {
    const dx = positionView.dFdx();
    const dy = positionView.dFdy();
    const r1 = dy.cross(baseNormal);
    const r2 = baseNormal.cross(dx);
    const det = dx.dot(r1).mul(faceDirection);
    const grad = r1.mul(heightNode.dFdx()).add(r2.mul(heightNode.dFdy()));
    const raw = grad.mul(det.sign()).div(det.abs().max(1e-7));
    const len = length(raw);
    const clamped = raw.mul(min(len, float(1.35)).div(len.max(1e-6)));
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

// --- Material Builders ---

// 1. Limestone Ashlar: 600 x 300 mm running-bond triplanar coursing, recessed mortar cavity AO,
//    +/-6% per-block mineral warmth/tone, horizontal travertine pitting, 8 m mineral strata,
//    plinth moisture darkening near y in [0, 0.65], roughness [0.72..0.94], crisp grazing normal.
const evalAshlarFace = Fn(([coord, fw]) => {
    const rowF = coord.y.div(0.30);
    const rowIdx = floor(rowF);
    const rowFrac = fract(rowF);
    // fract(rowIdx * 0.5) is exactly 0.0 on even courses and 0.5 on odd courses (all +/- integers)
    const stagger = fract(rowIdx.mul(0.5));
    const colF = coord.x.div(0.60).add(stagger);
    const colIdx = floor(colF);
    const colFrac = fract(colF);

    // Distance in meters to nearest vertical or horizontal mortar joint
    const distU = min(colFrac, float(1.0).sub(colFrac)).mul(0.60);
    const distV = min(rowFrac, float(1.0).sub(rowFrac)).mul(0.30);
    const distJoint = min(distU, distV);
    // Crisp 5 mm architectural ashlar joint with 1.5 mm chamfered bevel up close, AA at distance
    const mortarMask = smoothstep(float(0.0020), float(0.0054).add(fw), distJoint);

    const bSeed = hash21(vec2(colIdx, rowIdx).add(vec2(13.7, 29.3)));
    const bWarm = hash21(vec2(colIdx, rowIdx).add(vec2(71.1, 47.9))).sub(0.5);
    const bTone = bSeed.sub(0.5).mul(0.12); // +/- 6% per-block mineral variation

    // Per-block offset stone grain + fine horizontal travertine pitting
    const grain = fbm2D(coord.mul(3.1).add(vec2(bSeed.mul(13.7), bWarm.mul(9.3)))).sub(0.5);
    const pitRaw = valueNoise2D(vec2(coord.x.mul(16.0).add(bSeed.mul(7.1)), coord.y.mul(44.0)));
    const pit = smoothstep(float(0.75), float(0.96), pitRaw);

    // Subtle dressed-stone edge pillowing near joints
    const pillow = smoothstep(float(0.005), float(0.032), distJoint);
    const relief = mortarMask.mul(0.68).add(pillow.mul(0.10)).add(grain.mul(0.16)).sub(pit.mul(0.22));
    return vec4(bTone.add(grain.mul(0.055)), bWarm, mortarMask, relief);
}, {
    name: 'cantusEvalAshlarFace',
    type: 'vec4',
    inputs: [
        { name: 'coord', type: 'vec2' },
        { name: 'fw', type: 'float' },
    ],
});

function buildLimestoneAshlarNodes() {
    const p = positionWorld;
    const w = triplanarWeights(normalWorldGeometry).toVar('ashlarW');
    const px = length(p.dFdx()).add(length(p.dFdy())).mul(0.5);
    const fw = max(px.mul(0.65), float(0.0012)).toVar('ashlarFw');

    const blended = evalAshlarFace(vec2(p.z, p.y), fw)
        .mul(w.x)
        .add(evalAshlarFace(vec2(p.x, p.z), fw).mul(w.y))
        .add(evalAshlarFace(vec2(p.x, p.y), fw).mul(w.z))
        .toVar('ashlarSample');

    const blockTone = blended.x;
    const blockWarm = blended.y;
    const mortarMask = clamp(blended.z, float(0.0), float(1.0));
    const faceRelief = blended.w;

    // Large-scale 8 m geological mineral strata continuous across walls
    const strata = fbm2D(vec2(p.x.mul(0.125).add(p.z.mul(0.095)), p.y.mul(0.20))).sub(0.5).toVar('ashlarStrata');

    // Subtle ground/plinth moisture darkening near y in [0, 0.65] (edge0 < edge1 for WGSL/GLSL validity)
    const plinthMask = float(1.0).sub(smoothstep(float(0.0), float(0.65), p.y)).toVar('ashlarPlinth');
    const plinthVar = fbm2D2(vec2(p.x.add(p.z).mul(0.85), p.y.mul(2.4)));
    const plinthDark = float(1.0).sub(plinthMask.mul(float(0.06).add(plinthVar.mul(0.065))));

    // Recessed mortar cavity AO darkening (0.83..1.0) — refined dressed ashlar joints
    const cavityAo = mix(float(0.83), float(1.0), mortarMask);

    const base = linearVec3FromHex('#e8dfd0');
    const warmTint = vec3(blockWarm.mul(0.042), blockWarm.mul(0.020), blockWarm.mul(-0.028));
    const colorNode = base
        .mul(float(1.0).add(blockTone).add(strata.mul(0.085)))
        .add(warmTint)
        .mul(cavityAo)
        .mul(plinthDark)
        .max(0.0);

    // Roughness modulation [0.72..0.94]: denser mineral face -> matte mortar groove
    const roughBase = float(0.80)
        .sub(blockTone.mul(0.35))
        .sub(strata.mul(0.09))
        .sub(plinthMask.mul(0.035));
    const roughnessNode = clamp(
        mix(float(0.94), roughBase, mortarMask),
        float(0.72),
        float(0.94),
    );

    const atten = microAttenuation(10.0, 0.18);
    const height = faceRelief.mul(0.0085).add(strata.mul(0.0010)).mul(atten);
    const normalNode = perturbNormalFromHeight(height);

    return { colorNode, roughnessNode, normalNode };
}

// 2. Limestone Honed: 1200 x 900 mm honed slabs with hairline chamfered joints,
//    warm calcite veining, satin roughness [0.28..0.56] for grazing reflections/SSR, crisp joint relief.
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
    const slabTone = sSeed.sub(0.5).mul(0.075);

    // Warm subtle calcite veining (continuous within slab, subtly shifted per slab)
    const warp = fbm2D(coord.mul(0.85).add(vec2(sSeed.mul(5.3), sSeed.mul(3.7))));
    const veinWave = abs(sin(coord.x.mul(1.65).add(coord.y.mul(1.15)).add(warp.mul(5.0))));
    const vein = float(1.0).sub(smoothstep(float(0.0), float(0.16), veinWave));
    const micro = fbm2D2(coord.mul(5.5).add(vec2(sSeed.mul(11.0), 0.0))).sub(0.5);

    return vec4(slabTone.add(micro.mul(0.025)), vein, jointMask, warp);
}, {
    name: 'cantusEvalHonedFace',
    type: 'vec4',
    inputs: [
        { name: 'coord', type: 'vec2' },
        { name: 'fw', type: 'float' },
    ],
});

function buildLimestoneHonedNodes() {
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

    // Gentle 6 m gallery-wide mineral tonal flow
    const macro = fbm2D2(vec2(p.x.mul(0.16), p.z.mul(0.16))).sub(0.5).toVar('honedMacro');
    const jointAo = mix(float(0.86), float(1.0), jointMask);

    const base = linearVec3FromHex('#e4dac7');
    const calciteLift = vec3(0.055, 0.048, 0.036).mul(vein);
    const colorNode = base
        .mul(float(1.0).add(slabTone).add(macro.mul(0.055)))
        .add(calciteLift)
        .mul(jointAo)
        .max(0.0);

    // Satin honed stone roughness [0.28..0.56]: glossy calcite & honed wear catch grazing sun & SSR
    const satinFace = float(0.39)
        .sub(vein.mul(0.09))
        .add(macroWarp.sub(0.5).mul(0.14))
        .add(macro.mul(0.08));
    const roughnessNode = clamp(
        mix(float(0.56), satinFace, jointMask),
        float(0.28),
        float(0.56),
    );

    const atten = microAttenuation(10.0, 0.20);
    const height = jointMask.mul(0.0038).add(macroWarp.mul(0.0005)).add(vein.mul(0.0003)).mul(atten);
    const normalNode = perturbNormalFromHeight(height);

    return { colorNode, roughnessNode, normalNode };
}

// 3. Timber Soffit & Timber Endgrain: directional plank seams aligned to craft.mjs metric span UVs,
//    world-space phase drift (zero repetition), organic warped rings, recessed shadow grooves,
//    oiled-timber roughness [0.38..0.70], strong plank/grain normal perturbation.
function buildTimberNodes(isEndgrain) {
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

    const base = linearVec3FromHex(isEndgrain ? '#644935' : '#785840');
    const boardTone = float(1.0).add(boardSeed.sub(0.5).mul(0.16));
    const grainTone = float(0.84).add(ring.mul(0.24)).add(fiber.mul(0.09));
    // Recessed plank shadow grooves
    const grooveAo = mix(float(0.52), float(1.0), seamMask);
    const warmShift = vec3(boardSeed.sub(0.5).mul(0.025), boardSeed.sub(0.5).mul(0.010), float(0.0));

    const colorNode = base.mul(boardTone).mul(grainTone).add(warmShift).mul(grooveAo).max(0.0);

    // Rich oiled-timber roughness [0.38..0.70]: smooth oiled earlywood -> rougher latewood & grooves
    const woodRough = float(0.42)
        .add(float(1.0).sub(ring).mul(0.15))
        .add(fiber.abs().mul(0.08))
        .add(boardSeed.sub(0.5).mul(0.07));
    const roughnessNode = clamp(
        mix(float(0.70), woodRough, seamMask),
        float(0.38),
        float(0.70),
    );

    const atten = microAttenuation(10.0, 0.16);
    const height = seamMask
        .mul(0.0062)
        .add(ring.mul(0.0016))
        .add(fiber.mul(0.0006))
        .mul(atten);
    const normalNode = perturbNormalFromHeight(height);

    return { colorNode, roughnessNode, normalNode };
}

// 4. Bronze Patinated: deep oil-rubbed architectural bronze (metalness: 0.86),
//    directional brushed micro-roughness [0.20..0.42], warm patina clouds, brushed normal relief.
const evalBronzeFace = Fn(([coord]) => {
    const streak = valueNoise2D(vec2(coord.x.mul(6.5), coord.y.mul(110.0)));
    const fine = valueNoise2D(vec2(coord.x.mul(18.0), coord.y.mul(220.0)));
    const patina = fbm2D(coord.mul(1.35));
    return vec2(streak.mul(0.65).add(fine.mul(0.35)), patina);
}, {
    name: 'cantusEvalBronzeFace',
    type: 'vec2',
    inputs: [{ name: 'coord', type: 'vec2' }],
});

function buildBronzePatinatedNodes() {
    const p = positionWorld;
    const w = triplanarWeights(normalWorldGeometry).toVar('bronzeW');

    const b = evalBronzeFace(vec2(p.z, p.y))
        .mul(w.x)
        .add(evalBronzeFace(vec2(p.x, p.z)).mul(w.y))
        .add(evalBronzeFace(vec2(p.x, p.y)).mul(w.z))
        .toVar('bronzeSample');

    const brush = b.x.sub(0.5);
    const patina = b.y;
    const burnish = smoothstep(float(0.32), float(0.72), patina);

    const deepBronze = linearVec3FromHex('#382d22');
    const warmBronze = linearVec3FromHex('#5c4835');
    const colorNode = mix(deepBronze, warmBronze, burnish.mul(0.75))
        .mul(float(1.0).add(brush.mul(0.14)))
        .max(0.0);

    // Directional brushed micro-roughness [0.20..0.42]
    const roughnessNode = clamp(
        mix(float(0.41), float(0.22), burnish).add(brush.mul(0.08)),
        float(0.20),
        float(0.42),
    );

    const atten = microAttenuation(14.0, 0.14);
    const height = brush.mul(0.0012).add(patina.mul(0.0006)).mul(atten);
    const normalNode = perturbNormalFromHeight(height);

    return { colorNode, roughnessNode, normalNode, metalness: 0.86 };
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

function buildCourtGravelNodes() {
    const p = positionWorld;
    const w = triplanarWeights(normalWorldGeometry).toVar('gravelW');

    const g = evalGravelFace(vec2(p.z, p.y))
        .mul(w.x)
        .add(evalGravelFace(vec2(p.x, p.z)).mul(w.y))
        .add(evalGravelFace(vec2(p.x, p.y)).mul(w.z))
        .toVar('gravelSample');

    const pebble = g.x;
    const macro = g.y;

    const base = linearVec3FromHex('#c8bfb0');
    const tone = float(0.84).add(pebble.mul(0.26)).add(macro.sub(0.5).mul(0.09));
    const colorNode = base.mul(tone).max(0.0);
    const roughnessNode = clamp(float(0.95).sub(pebble.mul(0.11)), float(0.84), float(0.96));

    const atten = microAttenuation(12.0, 0.14);
    const height = pebble.mul(0.0048).add(macro.mul(0.0012)).mul(atten);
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

function buildCourtEarthNodes() {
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
    const height = h.mul(0.0036).mul(atten);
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
 * Stores `baseNormalNode`, `baseColorNode`, and `baseRoughnessNode` on `material.userData`
 * so downstream layers (e.g. `surface-fields.mjs`) can compose on top without overwriting.
 */
export function applyProceduralPbrNodes(material, key) {
    if (!material || !material.isNodeMaterial) return false;
    let built = null;
    if (key === 'limestone_ashlar') built = buildLimestoneAshlarNodes();
    else if (key === 'limestone_honed') built = buildLimestoneHonedNodes();
    else if (key === 'timber_soffit') built = buildTimberNodes(false);
    else if (key === 'timber_endgrain') built = buildTimberNodes(true);
    else if (key === 'bronze_patinated') built = buildBronzePatinatedNodes();
    else if (key === 'court_gravel') built = buildCourtGravelNodes();
    else if (key === 'court_earth') built = buildCourtEarthNodes();
    else if (key === 'foliage') built = buildFoliageNodes();
    else return false;

    material.colorNode = built.colorNode;
    material.roughnessNode = built.roughnessNode;
    material.normalNode = built.normalNode;
    if (Number.isFinite(built.metalness)) {
        material.metalness = built.metalness;
    }

    material.userData = material.userData || {};
    material.userData.procedural = true;
    material.userData.baseColorNode = built.colorNode;
    material.userData.baseRoughnessNode = built.roughnessNode;
    material.userData.baseNormalNode = built.normalNode;
    material.needsUpdate = true;
    return true;
}

/**
 * Create a physically calibrated architectural glazing MeshPhysicalNodeMaterial
 * with crisp Fresnel reflections while preserving mutable `.color` for `tintGlazing()`.
 */
export function createPhysicalGlazingMaterial(spec = {}, options = {}) {
    const colorHex = options.colorHex || spec.colorHex || '#c9dce2';
    const mat = new MeshPhysicalNodeMaterial({
        name: options.name || spec.id || 'glazing_clear',
        color: new T.Color(colorHex),
        ior: options.ior ?? 1.5,
        roughness: options.roughness ?? 0.04,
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

    // Subtle grazing Fresnel opacity boost so glass stays crystal-clear head-on (0.18)
    // and catches crisp sky/courtyard reflections at grazing angles (0.58).
    const viewDir = positionView.negate().normalize();
    const ndv = clamp(abs(dot(normalView.normalize(), viewDir)), float(0.0), float(1.0));
    const fresnel = pow(float(1.0).sub(ndv), float(4.0));
    mat.opacityNode = mix(float(0.18), float(0.58), fresnel);

    return mat;
}
