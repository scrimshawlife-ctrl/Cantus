import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as T from 'three';
import * as realTSL from 'three/tsl';

import { generateBuildingModel, returningCourtExampleRecipe } from '../maker/proposals.mjs';
import { tessellateBuildingModel } from '../maker/craft.mjs';
import { createWorldView } from '../maker/world-view.mjs';
import {
    packLightmapUVs,
    harmonicPalette,
    resolveReflectingBasins,
    createGpuBakeSession,
} from '../maker/hybrid-light.mjs';
import {
    RADIOSITY_WORKGROUP_SIZE,
    RADIOSITY_MAX_REFLECTANCE,
    toLinearAlbedo,
    materialOpticalAlbedo,
    buildOpticalPatchBuffers,
    stepRadiosityBounce,
    solvePatchRadiosityReference,
    buildRadiosityComputePass,
    writeRadiosityToAtlas,
    createPatchRadiositySession,
} from '../maker/webgpu-radiosity.mjs';
import {
    CAUSTICS_RANGE_M,
    CAUSTICS_MAX_BASINS,
    normalizeCausticsColor,
    normalizeCausticsDirection,
    computeShorelineCausticsFactor,
    buildShorelineCausticsNode,
    createWaterSurface,
} from '../maker/water-surface.mjs';

function makeProposalModel(proposalId = 'returning-court', extraRules = {}) {
    const recipe = {
        ...returningCourtExampleRecipe(),
        proposalId,
        rules: { ...returningCourtExampleRecipe().rules, ...extraRules },
    };
    return generateBuildingModel(null, recipe);
}

/**
 * Create a strict mock TSL module that records every `uniform()`, `storage()`,
 * and `.compute(count, workgroupSize)` call to verify WGSL type safety.
 */
function createStrictMockTSL() {
    const uniformCalls = [];
    const storageCalls = [];
    const computeCalls = [];

    const makeNode = (kind, meta = {}) => {
        const node = {
            isNode: true,
            kind,
            ...meta,
            get x() { return makeNode('swizzle', { base: node, c: 'x' }); },
            get y() { return makeNode('swizzle', { base: node, c: 'y' }); },
            get z() { return makeNode('swizzle', { base: node, c: 'z' }); },
            get w() { return makeNode('swizzle', { base: node, c: 'w' }); },
            get r() { return makeNode('swizzle', { base: node, c: 'r' }); },
            get g() { return makeNode('swizzle', { base: node, c: 'g' }); },
            get b() { return makeNode('swizzle', { base: node, c: 'b' }); },
            get xz() { return makeNode('swizzle', { base: node, c: 'xz' }); },
            get xyz() { return makeNode('swizzle', { base: node, c: 'xyz' }); },
            add: (o) => makeNode('add', { a: node, b: o }),
            sub: (o) => makeNode('sub', { a: node, b: o }),
            mul: (o) => makeNode('mul', { a: node, b: o }),
            div: (o) => makeNode('div', { a: node, b: o }),
            negate: () => makeNode('negate', { a: node }),
            clamp: (lo, hi) => makeNode('clamp', { a: node, lo, hi }),
            lessThan: (o) => makeNode('lt', { a: node, b: o }),
            element: (idx) => makeNode('element', { base: node, idx }),
            toVar: () => makeNode('var', { base: node }),
            toReadOnly: () => makeNode('readonly', { base: node }),
            addAssign: (v) => makeNode('addAssign', { target: node, value: v }),
            assign: (v) => makeNode('assign', { target: node, value: v }),
            compute(count, workgroupSize) {
                computeCalls.push({ count, workgroupSize });
                return {
                    isComputeNode: true,
                    count,
                    workgroupSize: workgroupSize.length === 1 ? [workgroupSize[0], 1, 1] : workgroupSize,
                    dispose() {},
                };
            },
        };
        return node;
    };

    const tsl = {
        uniform(value, type) {
            uniformCalls.push({ value, type });
            return makeNode('uniform', { value, type });
        },
        storage(attr, type, count) {
            storageCalls.push({ attr, type, count });
            return makeNode('storage', { attr, type, count });
        },
        Fn(fn) {
            return () => {
                fn();
                return makeNode('fnResult');
            };
        },
        instanceIndex: makeNode('instanceIndex'),
        Loop(cfg, body) {
            body({ i: makeNode('loopIndex') });
            return makeNode('loop', { cfg });
        },
        If(cond, body) {
            body();
            return makeNode('if', { cond });
        },
        vec2: (...a) => makeNode('vec2', { a }),
        vec3: (...a) => makeNode('vec3', { a }),
        vec4: (...a) => makeNode('vec4', { a }),
        float: (v) => makeNode('float', { v }),
        uint: (v) => makeNode('uint', { v }),
        sin: (v) => makeNode('sin', { v }),
        cos: (v) => makeNode('cos', { v }),
        abs: (v) => makeNode('abs', { v }),
        min: (a, b) => makeNode('min', { a, b }),
        max: (a, b) => makeNode('max', { a, b }),
        clamp: (a, lo, hi) => makeNode('clamp', { a, lo, hi }),
        smoothstep: (a, b, x) => makeNode('smoothstep', { a, b, x }),
        length: (v) => makeNode('length', { v }),
        pow: (a, b) => makeNode('pow', { a, b }),
        time: makeNode('time'),
        positionWorld: makeNode('positionWorld'),
        normalWorld: makeNode('normalWorld'),
    };

    return { tsl, uniformCalls, storageCalls, computeCalls };
}

test('optical albedo clamps strictly below 0.85 even under extreme white overrides', () => {
    const white = toLinearAlbedo([1.0, 1.0, 1.0]);
    for (const c of white) {
        assert.ok(c < 0.85, `Expected albedo < 0.85, got ${c}`);
        assert.ok(c <= RADIOSITY_MAX_REFLECTANCE);
    }
    const over = materialOpticalAlbedo('limestone_ashlar', {
        albedoOverrides: { limestone_ashlar: [0.99, 0.99, 0.99] },
        maxReflectance: 0.95,
    });
    for (const c of over) {
        assert.ok(c < 0.85, `Cap must enforce strict < 0.85 even when caller passes 0.95, got ${c}`);
    }
    const stone = materialOpticalAlbedo('limestone_honed');
    assert.ok(stone[0] > stone[2], 'Limestone honed optical albedo should be warmer (R > B)');
    const water = materialOpticalAlbedo('water_basin');
    assert.ok(water[2] > water[0], 'Water basin optical albedo should be cooler (B > R)');
});

test('patch radiosity conserves energy and converges monotonically within 6 bounces', () => {
    for (const proposalId of ['returning-court', 'branching-hall', 'excavated-terrace']) {
        const model = makeProposalModel(proposalId);
        const view = createWorldView(null, { quality: 'low', useTextures: false });
        try {
            view.setModel(model);
            const packed = packLightmapUVs(view._buildingMeshes, 256);
            const buffers = buildOpticalPatchBuffers(model, packed.charts, {
                sun: view.getState().sun.direction,
                sunColor: [1.0, 0.89, 0.74],
                sunIntensity: 2.85,
                hemiSky: [0.46, 0.68, 0.78],
                hemiGround: [0.58, 0.42, 0.25],
                hemiIntensity: 0.62,
                basins: resolveReflectingBasins(model, model.recipe),
                palette: harmonicPalette(model),
            });
            assert.ok(buffers.patchCount > 0, `${proposalId}: expected patches`);
            assert.ok(buffers.maxReflectance < 0.85, `${proposalId}: rho_max must be < 0.85, got ${buffers.maxReflectance}`);
            assert.ok(buffers.maxFormFactorRowSum <= 1.0 + 1e-5, `${proposalId}: form-factor row sum must be <= 1`);

            const result = solvePatchRadiosityReference(buffers, 6);
            assert.equal(result.allFinite, true, `${proposalId}: zero NaN/Inf`);
            assert.equal(result.monotonicallyDecaying, true, `${proposalId}: bounce power must decay monotonically`);
            assert.equal(result.energyConserved, true, `${proposalId}: total bounced radiosity must stay strictly bounded`);
            assert.ok(result.totalBounces <= 6, `${proposalId}: expected <= 6 bounces, got ${result.totalBounces}`);
            assert.ok(
                result.totalAccumPower <= result.theoreticalMaxTotal * (1 + 1e-4) + 1e-6,
                `${proposalId}: accumulated power exceeded geometric series bound`,
            );
            // Verify strict non-increasing sequence across every bounce step
            for (let i = 1; i < result.steps.length; i++) {
                assert.ok(
                    result.steps[i].bouncePower <= result.steps[i - 1].bouncePower * (1 + 1e-5) + 1e-9,
                    `${proposalId}: bounce ${i + 1} power rose above bounce ${i}`,
                );
            }
        } finally {
            view.dispose();
        }
    }
});

test('color bleed physics: warm limestone court warms timber soffit; water basin boosts cool eave bounce', () => {
    const baseModel = {
        elements: [
            { id: 'court-floor', roomId: 'court', kind: 'slab', material: 'limestone_honed', bounds: { low: [-4, -0.2, -4], high: [4, 0, 4] } },
            { id: 'timber-soffit', roomId: 'court', kind: 'soffit', material: 'timber_soffit', bounds: { low: [-4, 3.0, -4], high: [4, 3.2, 4] } },
        ],
        acoustics: {
            faces: [
                { elementId: 'court-floor', m: 'limestone_honed', role: 'floor', center: [0, 0, 0], n: [0, 1, 0], area: 16 },
                { elementId: 'timber-soffit', m: 'timber_soffit', role: 'ceiling', center: [0, 3.0, 0], n: [0, -1, 0], area: 16 },
            ],
        },
    };
    const warmBuf = buildOpticalPatchBuffers(baseModel, [], {
        skipVisibility: true,
        sun: [0.3, 0.92, 0.2],
        sunColor: [1.0, 0.86, 0.64],
        sunIntensity: 3.0,
        hemiSky: [0.6, 0.72, 0.82],
        hemiGround: [0.5, 0.4, 0.3],
        hemiIntensity: 0.4,
    });
    const soffitIdx = warmBuf.elementIds.indexOf('timber-soffit');
    const preR = warmBuf.accumIrradiance[soffitIdx * 4];
    const preB = warmBuf.accumIrradiance[soffitIdx * 4 + 2];
    const warmRes = solvePatchRadiosityReference(warmBuf, 6);
    assert.equal(warmRes.energyConserved, true);
    const deltaWarmR = warmBuf.accumIrradiance[soffitIdx * 4] - preR;
    const deltaWarmB = warmBuf.accumIrradiance[soffitIdx * 4 + 2] - preB;
    assert.ok(deltaWarmR > 0.05, 'Sunlit limestone court must bounce irradiance onto shaded timber soffit');
    assert.ok(deltaWarmR > deltaWarmB * 1.15, `Expected warm ochre bleed (R=${deltaWarmR.toFixed(4)} > B=${deltaWarmB.toFixed(4)})`);

    // Compare identical eave with a reflecting water basin vs dry dark slab
    const waterModel = structuredClone(baseModel);
    waterModel.elements[0].material = 'water_basin';
    waterModel.elements[0].id = 'water-basin-main';
    waterModel.acoustics.faces[0].elementId = 'water-basin-main';
    waterModel.acoustics.faces[0].m = 'water_basin';
    const waterBuf = buildOpticalPatchBuffers(waterModel, [], {
        skipVisibility: true,
        sun: [0.3, 0.92, 0.2],
        sunColor: [0.95, 0.95, 0.95],
        sunIntensity: 1.5,
        hemiSky: [0.42, 0.72, 0.98],
        hemiGround: [0.25, 0.25, 0.25],
        hemiIntensity: 0.95,
        palette: { water: [0.14, 0.46, 0.72] },
    });
    const dryRefModel = structuredClone(waterModel);
    dryRefModel.elements[0].material = 'limestone_honed';
    dryRefModel.elements[0].id = 'dry-floor';
    dryRefModel.acoustics.faces[0].elementId = 'dry-floor';
    dryRefModel.acoustics.faces[0].m = 'limestone_honed';
    const dryBuf = buildOpticalPatchBuffers(dryRefModel, [], {
        skipVisibility: true,
        sun: [0.3, 0.92, 0.2],
        sunColor: [0.95, 0.95, 0.95],
        sunIntensity: 1.5,
        hemiSky: [0.42, 0.72, 0.98],
        hemiGround: [0.25, 0.25, 0.25],
        hemiIntensity: 0.95,
    });
    const wIdx = waterBuf.elementIds.indexOf('timber-soffit');
    const dIdx = dryBuf.elementIds.indexOf('timber-soffit');
    solvePatchRadiosityReference(waterBuf, 6);
    solvePatchRadiosityReference(dryBuf, 6);
    const waterRatio = waterBuf.accumIrradiance[wIdx * 4 + 2] / Math.max(1e-6, waterBuf.accumIrradiance[wIdx * 4]);
    const dryRatio = dryBuf.accumIrradiance[dIdx * 4 + 2] / Math.max(1e-6, dryBuf.accumIrradiance[dIdx * 4]);
    assert.ok(
        waterRatio > dryRatio,
        `Water basin must boost cool (B/R) bounce ratio onto adjacent eave (${waterRatio.toFixed(3)} > ${dryRatio.toFixed(3)})`,
    );
});

test('lightmap atlas writeback respects per-element uvRect and gutter dilation with zero cross-chart bleed', () => {
    const atlasSize = 64;
    const charts = [
        { elementId: 'wall-warm', roomId: 'r1', normal: [0, 0, 1], px: 4, py: 4, pw: 12, ph: 12, uvRect: [4 / 64, 4 / 64, 16 / 64, 16 / 64] },
        { elementId: 'wall-cool', roomId: 'r2', normal: [0, 0, -1], px: 18, py: 4, pw: 12, ph: 12, uvRect: [18 / 64, 4 / 64, 30 / 64, 16 / 64] },
    ];
    const buffers = {
        patchCount: 2,
        elementIds: ['wall-warm', 'wall-cool'],
        roomIds: ['r1', 'r2'],
        areas: new Float32Array([10, 10]),
        normals: new Float32Array([0, 0, 1, 0, 0, 0, -1, 0]),
        accumIrradiance: new Float32Array([
            0.9, 0.2, 0.1, 1.0, // distinctly warm
            0.1, 0.3, 0.9, 1.0, // distinctly cool
        ]),
    };
    const out = writeRadiosityToAtlas(buffers, charts, null, atlasSize, { gutterPx: 2, exposure: 1.0 });
    const px = (x, y) => {
        const i = (y * atlasSize + x) * 4;
        return [out.data[i], out.data[i + 1], out.data[i + 2], out.data[i + 3]];
    };
    // Interiors match their own patch strictly
    const warmInterior = px(10, 10);
    const coolInterior = px(24, 10);
    assert.ok(warmInterior[0] > warmInterior[2] * 3, 'Warm chart interior must remain warm');
    assert.ok(coolInterior[2] > coolInterior[0] * 3, 'Cool chart interior must remain cool');
    // Boundary owned pixel of cool chart MUST NOT be overwritten by warm chart dilation
    const coolLeftEdge = px(18, 10);
    assert.deepEqual(coolLeftEdge, coolInterior, 'Adjacent owned chart pixel must never suffer cross-chart bleed');
    // Unowned outer gutter pixel (x=3, y=10) receives >= 1 px dilation from warm chart
    assert.deepEqual(px(3, 10), warmInterior, 'Unowned gutter pixel must be dilated cleanly');
    // Far unowned pixel remains untouched (alpha 0)
    assert.equal(px(55, 55)[3], 0);
});

test('radiosity compute pass validates workgroupSize(64), typed uniforms, storage buffers, and real three/tsl build', () => {
    const model = makeProposalModel('returning-court');
    const view = createWorldView(null, { quality: 'low', useTextures: false });
    try {
        view.setModel(model);
        const packed = packLightmapUVs(view._buildingMeshes, 256);
        const buffers = buildOpticalPatchBuffers(model, packed.charts, {
            sun: view.getState().sun.direction,
        });

        // 1. Strict mock TSL verification
        const mock = createStrictMockTSL();
        const pass = buildRadiosityComputePass(mock.tsl, buffers, { maxBounces: 6 });
        assert.equal(pass.workgroupSize, RADIOSITY_WORKGROUP_SIZE);
        assert.equal(mock.computeCalls.length, 2, 'Ping-pong builds computeAB and computeBA kernels');
        for (const call of mock.computeCalls) {
            assert.deepEqual(call.workgroupSize, [64], 'Compute kernel must declare workgroupSize [64]');
            assert.equal(call.count, buffers.patchCount);
        }
        // Every uniform is strictly typed (uint/float/vec3 node — zero raw hex or untyped arrays)
        for (const u of mock.uniformCalls) {
            assert.ok(!Array.isArray(u.value), `Untyped array passed to uniform(): ${u.value}`);
            if (typeof u.value === 'number') {
                assert.ok(Number.isFinite(u.value));
                assert.ok(u.type === 'uint' || u.type === 'float', `Numeric uniform must declare uint/float type, got ${u.type}`);
            }
        }
        assert.equal(mock.storageCalls.length, 7, 'Expected 7 WebGPU storage buffer bindings');
        const dispatched = [];
        const fakeRenderer = { compute(node) { dispatched.push(node); } };
        const n0 = pass.dispatchBounce(fakeRenderer);
        const n1 = pass.dispatchBounce(fakeRenderer);
        assert.equal(n0, pass.computeAB);
        assert.equal(n1, pass.computeBA);
        assert.equal(dispatched.length, 2);
        pass.dispose();

        // 2. Real three/tsl ComputeNode verification (zero mock)
        const realPass = buildRadiosityComputePass(realTSL, buffers, {
            maxBounces: 6,
            StorageBufferAttribute: realTSL.StorageBufferAttribute,
        });
        assert.equal(realPass.computeAB.isComputeNode, true);
        assert.equal(realPass.computeBA.isComputeNode, true);
        assert.deepEqual(realPass.computeAB.workgroupSize, [64, 1, 1]);
        assert.equal(realPass.uniforms.uPatchCount.nodeType, 'uint');
        assert.equal(realPass.uniforms.uSunDir.nodeType, 'vec3');
        assert.equal(realPass.uniforms.uSunColor.nodeType, 'vec3');
        realPass.dispose();
    } finally {
        view.dispose();
    }
});

test('TSL shoreline caustics enforce strict uniform types, 4.5 m range, orientation, time animation, and clay/off gates', () => {
    const basins = [{ id: 'basin-1', minX: -2, maxX: 2, minZ: -2, maxZ: 2, floorY: 0.0 }];
    const sunDir = [0.83, 0.53, 0.176];

    // Normalization converts raw hex safely into linear RGB floats and unit directions
    const col = normalizeCausticsColor(0xffe4bc);
    assert.ok(col.every((c) => Number.isFinite(c) && c >= 0 && c <= 1));
    const dir = normalizeCausticsDirection([0, 3, 4]);
    assert.ok(Math.abs(Math.hypot(dir[0], dir[1], dir[2]) - 1) < 1e-6);

    // Pure-JS mirror physics
    const floorHit = computeShorelineCausticsFactor([0, 0, 0], [0, 1, 0], basins, sunDir, { timeSec: 0, sunColor: 0xffe4bc });
    const curbHit = computeShorelineCausticsFactor([2.4, 0.2, 0], [1, 0, 0], basins, sunDir, { timeSec: 0, sunColor: 0xffe4bc });
    const soffitHit = computeShorelineCausticsFactor([2.2, 1.8, 0], [0, -1, 0], basins, sunDir, { timeSec: 0, sunColor: 0xffe4bc });
    const farMiss = computeShorelineCausticsFactor([2 + CAUSTICS_RANGE_M + 0.5, 0, 0], [0, 1, 0], basins, sunDir, { timeSec: 0 });
    const nightZero = computeShorelineCausticsFactor([0, 0, 0], [0, 1, 0], basins, [1, 0, 0], { timeSec: 0 });
    const clayZero = computeShorelineCausticsFactor([0, 0, 0], [0, 1, 0], basins, sunDir, { clayMode: true });
    const offZero = computeShorelineCausticsFactor([0, 0, 0], [0, 1, 0], basins, sunDir, { enabled: false });
    const floorLater = computeShorelineCausticsFactor([0.4, 0, 0.3], [0, 1, 0], basins, sunDir, { timeSec: 1.7, sunColor: 0xffe4bc });
    const floorEarly = computeShorelineCausticsFactor([0.4, 0, 0.3], [0, 1, 0], basins, sunDir, { timeSec: 0.0, sunColor: 0xffe4bc });

    assert.ok(floorHit[2] > 0, 'Basin floor inside edge receives positive caustics');
    assert.ok(curbHit[2] > 0, 'Adjacent stone curb within 4.5 m receives positive caustics');
    assert.ok(soffitHit[2] > 0, 'Underside soffit within 4.5 m receives positive caustics');
    assert.deepEqual(farMiss, [0, 0, 0], 'Caustics must drop to 0 beyond 4.5 m from basin edge');
    assert.deepEqual(nightZero, [0, 0, 0], 'Zero sun elevation must yield zero caustics');
    assert.deepEqual(clayZero, [0, 0, 0], 'clayMode must zero caustics');
    assert.deepEqual(offZero, [0, 0, 0], 'enabled=false must zero caustics');
    assert.notDeepEqual(floorEarly, floorLater, 'Caustics must animate over time');

    // Mock TSL uniform type safety
    const mock = createStrictMockTSL();
    const caustics = buildShorelineCausticsNode(mock.tsl, basins, {
        sunDirection: sunDir,
        sunColor: 0xffe4bc, // raw hex MUST be normalized to THREE.Color before uniform()
    });
    assert.equal(caustics.maxBasins, CAUSTICS_MAX_BASINS);
    assert.equal(caustics.active, true);
    for (const u of mock.uniformCalls) {
        const v = u.value;
        const okType = typeof v === 'number' || v?.isColor || v?.isVector3 || v?.isVector4;
        assert.equal(okType, true, `Shoreline caustics uniform must be typed number/Color/Vector3/Vector4, got ${typeof v}`);
        if (typeof v === 'number') assert.ok(Math.abs(v) < 1000, `Raw hex number leaked into uniform(): ${v}`);
    }
    caustics.update({ clayMode: true });
    assert.equal(caustics.active, false);
    caustics.update({ enabled: false, clayMode: false });
    assert.equal(caustics.active, false);
    caustics.dispose();

    // Real three/tsl node verification
    const realCaustics = buildShorelineCausticsNode(realTSL, basins, {
        sunDirection: sunDir,
        sunColor: 0xffe4bc,
    });
    assert.equal(realCaustics.uniforms.uCausticsSunDir.nodeType, 'vec3');
    assert.equal(realCaustics.uniforms.uCausticsSunColor.nodeType, 'color');
    assert.equal(realCaustics.uniforms.uBasinBounds[0].nodeType, 'vec4');
    assert.equal(realCaustics.node.isNode, true);
    realCaustics.dispose();
});

test('gating: WebGL2, constrained WebGPU, and water=off disable compute radiosity and caustics', async () => {
    const radiositySrc = await readFile(new URL('../maker/webgpu-radiosity.mjs', import.meta.url), 'utf8');
    const waterSrc = await readFile(new URL('../maker/water-surface.mjs', import.meta.url), 'utf8');
    assert.equal(/^\s*import\s+.*['"]three\/(webgpu|tsl)['"]/m.test(radiositySrc), false, 'webgpu-radiosity.mjs must have zero top-level three/webgpu or three/tsl imports');
    assert.equal(/^\s*import\s+.*['"]three\/(webgpu|tsl)['"]/m.test(waterSrc), false, 'water-surface.mjs must have zero top-level three/webgpu or three/tsl imports');

    const model = makeProposalModel('returning-court');
    const tess = tessellateBuildingModel(model, { quality: 'default', clayMode: false });
    const view = createWorldView(null, { quality: 'default', useTextures: false });
    try {
        view.setModel(model, { tess });
        const packed = packLightmapUVs(view._buildingMeshes, 256);

        // WebGL2 renderer must return null
        const webglRenderer = { isWebGPURenderer: true, backend: { isWebGPUBackend: false } };
        assert.equal(createPatchRadiositySession(webglRenderer, model, packed.charts, { tsl: realTSL }), null);
        assert.equal(createGpuBakeSession(webglRenderer, view.scene, view._buildingMeshes, { model, charts: packed.charts, tsl: realTSL }), null);

        // Constrained WebGPU (e.g. macos-15 Apple Paravirtual) must return null
        const constrainedRenderer = { isWebGPURenderer: true, backend: { isWebGPUBackend: true }, compute() {} };
        assert.equal(createPatchRadiositySession(constrainedRenderer, model, packed.charts, { constrainedWebGPU: true, tsl: realTSL }), null);
        assert.equal(createGpuBakeSession(constrainedRenderer, view.scene, view._buildingMeshes, { constrainedWebGPU: true, model, charts: packed.charts, tsl: realTSL }), null);

        // Native non-constrained WebGPU activates progressive patch radiosity (1 bounce per tick)
        let computeDispatches = 0;
        const nativeRenderer = {
            isWebGPURenderer: true,
            backend: { isWebGPUBackend: true },
            compute() { computeDispatches += 1; },
        };
        const session = createGpuBakeSession(nativeRenderer, view.scene, view._buildingMeshes, {
            model,
            charts: packed.charts,
            atlasSize: 256,
            maxBounces: 6,
            basins: resolveReflectingBasins(model, model.recipe),
            palette: harmonicPalette(model),
            tsl: realTSL,
            THREE: T,
        });
        assert.ok(session);
        assert.equal(session.mode, 'patch-radiosity');
        assert.equal(session.workgroupSize, 64);
        assert.ok(session.maxReflectance < 0.85);
        for (let i = 0; i < 6 && !session.done; i++) session.tick();
        assert.equal(session.done, true);
        assert.ok(computeDispatches >= 1 && computeDispatches <= 6);
        assert.ok(session.texture?.image?.data?.some((v, idx) => idx % 4 === 3 && v === 255));
        session.dispose();

        // Metrics invariant preserved
        assert.equal(view.getMetrics().triangles, tess.stats.totalTriangles);
        assert.equal(view.getMetrics().radiosityMode, 'cpu');
        assert.equal(view.getMetrics().causticsActive, false);

        // water: 'off' removes basins and disables caustics completely
        const dryModel = makeProposalModel('returning-court', { water: 'off' });
        view.setModel(dryModel);
        assert.equal(view.getMetrics().waterBasins, 0);
        assert.equal(view.getMetrics().causticsActive, false);
        const drySurface = createWaterSurface([], { webgpu: true, tsl: realTSL });
        assert.equal(drySurface.caustics, null);
        drySurface.dispose();

        // clayMode disables caustics even with native WebGPU + active basins
        const wetBasins = resolveReflectingBasins(model, model.recipe);
        const claySurface = createWaterSurface(wetBasins, { webgpu: true, clayMode: true, tsl: realTSL });
        assert.equal(claySurface.caustics?.active, false);
        claySurface.dispose();
    } finally {
        view.dispose();
    }
});

test('studio-light.mjs normalizes all color and direction uniforms without raw hex leaks', async () => {
    const src = await readFile(new URL('../maker/studio-light.mjs', import.meta.url), 'utf8');
    assert.ok(src.includes('toTintVector(options.shaftTint)'));
    assert.ok(src.includes('toTintVector(options.causticsSunColor'));
    assert.ok(src.includes('toUnitDirection(options.causticsSunDir)'));
    assert.equal(/uniform\s*\(\s*0x[0-9a-fA-F]+/.test(src), false, 'studio-light.mjs must never pass raw hex numbers to uniform()');
});
