// @ts-check
import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import { createCascadedShadowRig } from '../maker/csm-shadows.mjs';
import { lightPipeline } from '../maker/studio-light.mjs';
import { sunShadowProfile } from '../maker/hybrid-light.mjs';
import { createWorldView } from '../maker/world-view.mjs';
import { generateBuildingModel, returningCourtExampleRecipe } from '../maker/proposals.mjs';

test('GodraysNode is disabled when CSMShadowNode owns sunLight shadows (sunLight.shadow.map is null)', () => {
    const scene = new T.Scene();
    const camera = new T.PerspectiveCamera(50, 16 / 9, 0.1, 200);
    const sun = new T.DirectionalLight(0xfff0d8, 3);
    sun.castShadow = true;
    scene.add(sun, sun.target);

    const rig = createCascadedShadowRig(sun, camera, { low: [-20, 0, -20], high: [20, 12, 20] }, {
        nativeWebGPU: true,
        quality: 'default',
    });
    assert.equal(rig.active, true);
    assert.ok(sun.shadow.shadowNode, 'CSMShadowNode must be attached to sun.shadow.shadowNode');
    assert.equal(sun.shadow.map, null, 'CSM parent light has no shadow.map');

    const pipe = lightPipeline({}, scene, camera, {
        ssgi: false,
        ssr: false,
        bloom: false,
        contactShadows: false,
        fxaa: false,
        godrays: true,
        light: sun,
        quality: 'default',
    });
    try {
        assert.equal(pipe.godrays, false, 'lightPipeline must disable GodraysNode when CSMShadowNode is active');
    } finally {
        pipe.dispose();
        rig.dispose();
    }
});

test('sunShadowProfile keeps PCF Vogel-disk radius tight enough to prevent dotted stippling', () => {
    const low = sunShadowProfile('low', 0.45);
    const def = sunShadowProfile('default', 0.45);
    const high = sunShadowProfile('high', 0.45);
    assert.ok(high.radius > def.radius && def.radius > low.radius, 'radius must scale monotonically with quality');
    assert.ok(
        def.radius <= 1.5,
        `default PCFShadowMap radius (${def.radius}) is too wide for 5-tap IGN Vogel disk and produces dotted stippling`,
    );
    assert.ok(
        high.radius <= 2.0,
        `high PCFShadowMap radius (${high.radius}) is too wide for 5-tap IGN Vogel disk and produces dotted stippling`,
    );
});

test('createContactShadowNode does not stamp un-denoised interleavedGradientNoise stippling', async () => {
    const { readFile } = await import('node:fs/promises');
    const src = await readFile(new URL('../maker/studio-light.mjs', import.meta.url), 'utf8');
    const start = src.indexOf('function createContactShadowNode(');
    const end = src.indexOf('export function lightPipeline(');
    assert.ok(start > -1 && end > start);
    const fnBody = src.slice(start, end);
    assert.equal(
        fnBody.includes('interleavedGradientNoise('),
        false,
        'createContactShadowNode must not use un-denoised per-pixel interleavedGradientNoise jitter',
    );
});

test('WorldView software-GL fast path skips heavy environment, instanced foliage, and AgX overhead', () => {
    const model = generateBuildingModel(null, returningCourtExampleRecipe());
    const view = createWorldView(null, { model, quality: 'default', useTextures: false });
    try {
        // Simulate Apple CPU software renderer (Intel macOS Firefox)
        view._software = true;
        view._appleCPU = true;
        view.canvas = {}; // non-null sentinel so _rebuildFoliage would normally run
        view._rebuildFoliage();
        assert.equal(view._instancedFoliage, null, '_appleCPU must not create instanced botanical foliage');

        view.setModel(model);
        assert.equal(
            view.environmentGroup.visible,
            false,
            '_appleCPU must hide/skip heavy procedural environment meshes',
        );
        assert.equal(
            view.horizonGround.visible,
            true,
            '_appleCPU must fall back to lightweight horizonGround plane',
        );

        // Simulate generic software GL (SwiftShader / llvmpipe)
        view._appleCPU = false;
        view._software = true;
        view._rebuildFoliage();
        assert.equal(view._instancedFoliage, null, '_software GL must not run alpha-tested instanced foliage');
    } finally {
        view.canvas = null;
        view.dispose();
    }
});

test('WorldView disables GodraysNode when CSM rig is active', () => {
    const model = generateBuildingModel(null, returningCourtExampleRecipe());
    const view = createWorldView(null, { model, quality: 'default', useTextures: false });
    try {
        const fakeCsmRig = { active: true, updateBounds() {}, dispose() {} };
        view._csmRig = fakeCsmRig;
        view.sunLight.shadow.map = null;
        const canUseGodrays = view._canUseGodrays?.() ?? undefined;
        assert.equal(canUseGodrays, false, '_canUseGodrays() must return false when CSM rig is active or shadow.map is null');
    } finally {
        view._csmRig = null;
        view.dispose();
    }
});
