import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import { generateBuildingModel, returningCourtExampleRecipe, PROPOSAL_IDS } from '../maker/proposals.mjs';
import { tessellateBuildingModel, verifyTessellation } from '../maker/craft.mjs';
import { createMaterialLibrary, generateMaterialMaps } from '../maker/materials.mjs';
import { PROCEDURAL_MATERIAL_KEYS, createPhysicalGlazingMaterial } from '../maker/procedural-materials.mjs';
import { ARCHITECTURAL_LIGHTING_PRESETS } from '../maker/daylight.mjs';
import { createCascadedShadowRig, buildArchitecturalWashLights } from '../maker/csm-shadows.mjs';
import { packLightmapUVs, bakeCpuIrradiance } from '../maker/hybrid-light.mjs';
import { buildOpticalPatchBuffers, solvePatchRadiosityReference, writeRadiosityToAtlas } from '../maker/webgpu-radiosity.mjs';
import { extractLightPortals, validatePathTracerWgsl, PATH_TRACER_DEFAULT_BOUNCES } from '../maker/path-tracer.mjs';
import { validateDenoiserWgsl } from '../maker/path-tracer-denoise.mjs';
import { createInstancedFoliage, generateLeafSprigTexture } from '../maker/foliage-instanced.mjs';
import { createWorldView, LIGHTING_PRESETS } from '../maker/world-view.mjs';

test('Phase 1: procedural TSL materials, Sobel normal maps, and physical glazing', () => {
    assert.ok(PROCEDURAL_MATERIAL_KEYS.includes('limestone_ashlar'));
    assert.ok(PROCEDURAL_MATERIAL_KEYS.includes('limestone_honed'));
    assert.ok(PROCEDURAL_MATERIAL_KEYS.includes('timber_soffit'));
    assert.ok(PROCEDURAL_MATERIAL_KEYS.includes('bronze_patinated'));

    const maps = generateMaterialMaps('limestone_ashlar', 128);
    assert.ok(maps && maps.normal instanceof Uint8ClampedArray);
    assert.equal(maps.normal.length, 128 * 128 * 4);
    let hasSlope = false;
    for (let i = 0; i < maps.normal.length; i += 4) {
        if (Math.abs(maps.normal[i] - 128) > 4 || Math.abs(maps.normal[i + 1] - 128) > 4) {
            hasSlope = true;
            break;
        }
    }
    assert.equal(hasSlope, true, 'Sobel normal map should encode non-flat stone surface slopes');

    const glass = createPhysicalGlazingMaterial({ opacity: 0.22, envMapIntensity: 1.65 });
    assert.equal(glass.ior, 1.5);
    assert.equal(glass.transparent, true);
    glass.dispose();

    const lib = createMaterialLibrary({ quality: 'default', useTextures: true });
    assert.ok(lib.get('limestone_ashlar').normalMap, 'CPU material library should attach Sobel normalMap');
    lib.dispose();
});

test('Phase 1: Nishita default lighting presets, Golden/Twilight wash, and CSM gating', () => {
    for (const id of ['morning', 'golden', 'twilight', 'overcast']) {
        assert.ok(ARCHITECTURAL_LIGHTING_PRESETS[id], `missing preset ${id}`);
        assert.equal(LIGHTING_PRESETS[id], ARCHITECTURAL_LIGHTING_PRESETS[id]);
        assert.equal(ARCHITECTURAL_LIGHTING_PRESETS[id].nishita, true);
    }
    assert.equal(ARCHITECTURAL_LIGHTING_PRESETS.twilight.architecturalWash, true);
    assert.equal(ARCHITECTURAL_LIGHTING_PRESETS.morning.architecturalWash, false);

    const model = generateBuildingModel(null, returningCourtExampleRecipe());
    const view = createWorldView(null, { model, useTextures: false });
    try {
        view.setLightingMode('golden');
        assert.equal(view.getLightingMode(), 'golden');
        assert.equal(view.sunVolume.visible, true);
        assert.equal(view.getMetrics().washLights, 0);

        view.setLightingMode('twilight');
        assert.equal(view.getLightingMode(), 'twilight');
        assert.equal(view.sunVolume.visible, false);
        assert.ok(view.getMetrics().washLights >= 1 && view.getMetrics().washLights <= 6);

        const wash = buildArchitecturalWashLights(model, view.bounds, { enabled: true });
        assert.ok(wash.lights.length >= 1 && wash.lights.length <= 6);
        assert.equal(wash.isEnabled(), true);
        wash.setEnabled(false);
        assert.equal(wash.isEnabled(), false);
        wash.dispose();

        const sunLight = new T.DirectionalLight();
        const cam = new T.PerspectiveCamera();
        const rig = createCascadedShadowRig(sunLight, cam, view.bounds, { nativeWebGPU: false, quality: 'high' });
        assert.equal(rig.active, false);
        rig.dispose();
    } finally {
        view.dispose();
    }
});

test('Phase 2: spatially varying CPU & radiosity lightmaps eliminate flat single-color charts', () => {
    const model = generateBuildingModel(null, returningCourtExampleRecipe());
    const tess = tessellateBuildingModel(model, { quality: 'default', clayMode: false });
    const meshes = Object.entries(tess.buffers).map(([key, pos]) => {
        const geo = new T.BufferGeometry();
        geo.setAttribute('position', new T.BufferAttribute(pos, 3));
        geo.setAttribute('normal', new T.BufferAttribute(tess.normals[key], 3));
        const mesh = new T.Mesh(geo);
        mesh.name = key;
        mesh.userData = { materialKey: key, meshGroups: tess.meshGroups.filter((g) => g.material === key) };
        return mesh;
    });
    try {
        const packed = packLightmapUVs(meshes, 512);
        const baked = bakeCpuIrradiance(model, { charts: packed.charts, atlasSize: 512 });
        const data = baked.texture.image.data;

        let varyingLargeCharts = 0;
        for (const ch of packed.charts) {
            if (ch.pw < 8 || ch.ph < 8) continue;
            let lo = 255;
            let hi = 0;
            for (let y = ch.py; y < ch.py + ch.ph; y++) {
                for (let x = ch.px; x < ch.px + ch.pw; x++) {
                    const i = (y * 512 + x) * 4;
                    const luma = 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
                    if (luma < lo) lo = luma;
                    if (luma > hi) hi = luma;
                }
            }
            if (hi - lo >= 3) varyingLargeCharts++;
        }
        assert.ok(varyingLargeCharts >= 10, `expected spatially varying large charts, got ${varyingLargeCharts}`);

        const buffers = buildOpticalPatchBuffers(model, packed.charts, { maxPatches: 512 });
        const solved = solvePatchRadiosityReference(buffers, 4);
        assert.equal(solved.energyConserved, true);
        const atlas = writeRadiosityToAtlas(buffers, packed.charts, { atlasSize: 512 });
        assert.equal(atlas.data.length, 512 * 512 * 4);
        baked.texture.dispose();
    } finally {
        for (const m of meshes) m.geometry.dispose();
    }
});

test('Phase 2: procedural WGSL path tracer, light portals, denoiser validation, and Refine on Idle toggle', () => {
    assert.equal(PATH_TRACER_DEFAULT_BOUNCES, 5);
    assert.equal(validatePathTracerWgsl().ok, true);
    assert.equal(validateDenoiserWgsl().ok, true);

    for (const proposalId of PROPOSAL_IDS) {
        const model = generateBuildingModel(null, { ...returningCourtExampleRecipe(), proposalId });
        const portals = extractLightPortals(model);
        assert.ok(portals instanceof Float32Array);
        assert.equal(portals.length % 16, 0);
        assert.ok(portals.length / 16 <= 32);
    }

    const view = createWorldView(null, { useTextures: false });
    try {
        assert.equal(view.getRefineOnIdle(), false);
        view.setRefineOnIdle(true);
        assert.equal(view.getRefineOnIdle(), true);
        assert.equal(view.getMetrics().refineOnIdle, true);
        view.setRefineOnIdle(false);
        assert.equal(view.getRefineOnIdle(), false);
    } finally {
        view.dispose();
    }
});

test('Phase 3: beveled architectural craft, treeCanopies metadata, and instanced botanical foliage', () => {
    const model = generateBuildingModel(null, returningCourtExampleRecipe());
    const tess = tessellateBuildingModel(model, { quality: 'default', clayMode: false });
    const v = verifyTessellation(tess);
    assert.equal(v.ok, true);
    assert.ok(Array.isArray(tess.treeCanopies) && tess.treeCanopies.length >= 1, 'Returning Court must emit treeCanopies');

    const leafTex = generateLeafSprigTexture(128);
    assert.ok(leafTex);
    leafTex.dispose();

    const foliage = createInstancedFoliage(tess.treeCanopies, {
        quality: 'default',
        reducedMotion: false,
        useNodeMaterial: false,
    });
    assert.equal(foliage.treeCount, tess.treeCanopies.length);
    assert.ok(foliage.instanceCount >= tess.treeCanopies.length * 50);
    foliage.setClayMode(true);
    foliage.setReducedMotion(true);
    foliage.setSunDirection([0.7, 0.6, 0.3]);
    foliage.dispose();
});
