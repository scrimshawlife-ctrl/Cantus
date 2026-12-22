import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';

import { MATERIAL_PALETTE, tessellateBuildingModel } from '../maker/craft.mjs';
import {
    MATERIAL_KEYS,
    MATERIAL_SPECS,
    QUALITY_TEXTURE_SIZE,
    generateMaterialMaps,
    createMaterialLibrary,
} from '../maker/materials.mjs';
import {
    LIGHTING_PRESETS,
    QUALITY_PRESETS,
    computeSunVector,
    resolveModelSun,
    createWorldView,
} from '../maker/world-view.mjs';
import { generateBuildingModel, returningCourtExampleRecipe } from '../maker/proposals.mjs';

// --- 1. PBR Material System Tests ---

test('materials.mjs: covers every MATERIAL_PALETTE key with calibrated PBR values', () => {
    const paletteKeys = Object.keys(MATERIAL_PALETTE).sort();
    assert.deepEqual([...MATERIAL_KEYS].sort(), paletteKeys);

    const lib = createMaterialLibrary({ quality: 'low', textureSize: 32 });
    try {
        for (const key of paletteKeys) {
            assert.ok(lib.has(key), `Missing material "${key}"`);
            const mat = lib.get(key);
            assert.ok(mat.isMeshStandardMaterial, `${key} should be MeshStandardMaterial`);
            assert.equal(mat.emissiveIntensity, 0, `${key} must have zero emissive intensity`);
            assert.equal(mat.emissive.getHex(), 0x000000, `${key} must have zero emissive color`);
        }

        // Bronze patinated: metallic dark architectural bronze
        const bronze = lib.get('bronze_patinated');
        assert.ok(bronze.metalness >= 0.80 && bronze.metalness <= 0.88, 'bronze metalness');
        assert.equal(MATERIAL_SPECS.bronze_patinated.metalness, 0.84);
        assert.equal(MATERIAL_SPECS.bronze_patinated.roughness, 0.34);

        // Glazing clear: physically plausible transparent glass, zero textures, zero emissive
        const glass = lib.get('glazing_clear');
        assert.equal(glass.transparent, true);
        assert.ok(glass.opacity > 0.1 && glass.opacity < 0.4);
        assert.equal(glass.depthWrite, false);
        assert.equal(glass.map, null);
        assert.equal(glass.emissiveIntensity, 0);

        // Plain plaster: #e6e2da, roughness 0.90, zero textures
        const plaster = lib.get('plain_plaster');
        assert.equal(plaster.color.getHex(), 0xe6e2da);
        assert.equal(plaster.roughness, 0.90);
        assert.equal(plaster.metalness, 0.0);
        assert.equal(plaster.map, null);
        assert.equal(plaster.roughnessMap, null);
        assert.equal(plaster.bumpMap, null);

        // Textured materials: proper sRGB albedo, linear roughness/bump, RepeatWrapping, mipmaps, DoubleSide shadowSide
        const ashlar = lib.get('limestone_ashlar');
        assert.ok(ashlar.map, 'limestone_ashlar should have albedo map');
        assert.ok(ashlar.roughnessMap, 'limestone_ashlar should have roughness map');
        assert.ok(ashlar.bumpMap, 'limestone_ashlar should have bump map');
        assert.equal(ashlar.map.colorSpace, T.SRGBColorSpace);
        assert.equal(ashlar.roughnessMap.colorSpace, T.NoColorSpace);
        assert.equal(ashlar.bumpMap.colorSpace, T.NoColorSpace);
        assert.equal(ashlar.map.wrapS, T.RepeatWrapping);
        assert.equal(ashlar.map.wrapT, T.RepeatWrapping);
        assert.equal(ashlar.map.generateMipmaps, true);
        assert.equal(ashlar.roughness, 1.0, 'roughness multiplier should be 1.0 when roughnessMap is bound');
        assert.equal(ashlar.shadowSide, T.FrontSide, 'solid closed architectural walls/slabs use FrontSide shadowSide to prevent grazing shadow acne');

        // Clay mode resolution maps opaque materials to plain_plaster, preserves glazing
        assert.equal(lib.get('limestone_ashlar', { clayMode: true }), plaster);
        assert.equal(lib.get('timber_soffit', { clayMode: true }), plaster);
        assert.equal(lib.get('bronze_patinated', { clayMode: true }), plaster);
        assert.equal(lib.get('glazing_clear', { clayMode: true }), glass);

        assert.ok(lib.getTextureCount() > 0);
    } finally {
        lib.dispose();
        assert.equal(lib.isDisposed(), true);
        assert.equal(lib.getTextureCount(), 0);
    }
});

test('materials.mjs: deterministic procedural maps stay in calibrated roughness & natural color ranges', () => {
    const a1 = generateMaterialMaps('limestone_ashlar', 32);
    const a2 = generateMaterialMaps('limestone_ashlar', 32);
    assert.ok(a1 && a2);
    assert.deepEqual(a1.albedo, a2.albedo, 'albedo map must be strictly deterministic');
    assert.deepEqual(a1.roughness, a2.roughness, 'roughness map must be strictly deterministic');
    assert.deepEqual(a1.bump, a2.bump, 'bump map must be strictly deterministic');

    // Limestone ashlar roughness in [0.82, 0.92]
    let rMin = 1;
    let rMax = 0;
    for (let i = 0; i < a1.roughness.length; i += 4) {
        const v = a1.roughness[i] / 255;
        if (v < rMin) rMin = v;
        if (v > rMax) rMax = v;
    }
    assert.ok(rMin >= 0.81 && rMax <= 0.93, `limestone_ashlar roughness [${rMin}, ${rMax}] out of [0.82, 0.92]`);
    assert.ok(rMax - rMin > 0.02, 'limestone_ashlar roughness should have subtle variation');

    // Timber soffit roughness in [0.55, 0.70]
    const timber = generateMaterialMaps('timber_soffit', 32);
    let tMin = 1;
    let tMax = 0;
    for (let i = 0; i < timber.roughness.length; i += 4) {
        const v = timber.roughness[i] / 255;
        if (v < tMin) tMin = v;
        if (v > tMax) tMax = v;
    }
    assert.ok(tMin >= 0.54 && tMax <= 0.71, `timber_soffit roughness [${tMin}, ${tMax}] out of [0.55, 0.70]`);

    // Foliage & court_earth: restrained natural tones (no neon green!)
    for (const key of ['foliage', 'court_earth']) {
        const maps = generateMaterialMaps(key, 32);
        let maxG = 0;
        let maxGreenExcess = 0;
        for (let i = 0; i < maps.albedo.length; i += 4) {
            const r = maps.albedo[i];
            const g = maps.albedo[i + 1];
            const b = maps.albedo[i + 2];
            if (g > maxG) maxG = g;
            const excess = g - Math.max(r, b);
            if (excess > maxGreenExcess) maxGreenExcess = excess;
        }
        assert.ok(maxG < 160, `${key} should be restrained muted green/earth (maxG=${maxG})`);
        assert.ok(maxGreenExcess < 40, `${key} should not be neon green (excess=${maxGreenExcess})`);
    }

    // Untextured materials return null maps
    assert.equal(generateMaterialMaps('plain_plaster', 32), null);
    assert.equal(generateMaterialMaps('glazing_clear', 32), null);
    assert.equal(QUALITY_TEXTURE_SIZE.low, 128);
    assert.equal(QUALITY_TEXTURE_SIZE.default, 256);
    assert.equal(QUALITY_TEXTURE_SIZE.high, 512);
});

// --- 2. Sun Vector & Sky Agreement Tests ---

test('world-view.mjs: computeSunVector matches ESE 102° / 32° spec and cardinal axes', () => {
    const ese = computeSunVector(102, 32);
    const len = Math.hypot(ese[0], ese[1], ese[2]);
    assert.ok(Math.abs(len - 1) < 1e-6, 'sun vector must be unit length');
    assert.ok(Math.abs(ese[0] - 0.830) < 0.002, `expected +0.830 East, got ${ese[0]}`);
    assert.ok(Math.abs(ese[1] - 0.530) < 0.002, `expected +0.530 Up, got ${ese[1]}`);
    assert.ok(Math.abs(ese[2] - 0.176) < 0.002, `expected +0.176 South, got ${ese[2]}`);

    // Cardinal azimuth checks at 45° elevation (cos(45) ≈ 0.7071)
    const north = computeSunVector(0, 45);
    assert.ok(Math.abs(north[0]) < 1e-6 && north[2] < -0.70);
    const east = computeSunVector(90, 45);
    assert.ok(east[0] > 0.70 && Math.abs(east[2]) < 1e-6);
    const south = computeSunVector(180, 45);
    assert.ok(Math.abs(south[0]) < 1e-6 && south[2] > 0.70);
    const west = computeSunVector(270, 45);
    assert.ok(west[0] < -0.70 && Math.abs(west[2]) < 1e-6);

    // Model sun resolution falls back cleanly to 102° / 32°
    const resolved = resolveModelSun(null);
    assert.equal(resolved.azimuthDeg, 102);
    assert.equal(resolved.altitudeDeg, 32);
});

// --- 3. WorldView State Transitions, Raycasting & Headless Lifecycle ---

test('world-view.mjs: clay/overcast/quality/still/highlight modes and sky-sun agreement on Returning Court', () => {
    const model = generateBuildingModel(null, returningCourtExampleRecipe());
    const tess = tessellateBuildingModel(model, { quality: 'low', clayMode: false });

    const view = createWorldView(null, {
        quality: 'default',
        lightingMode: 'morning',
        useTextures: true,
    });

    try {
        view.setModel(model, { tess });
        const metrics = view.renderFrame();

        assert.equal(metrics.renderer, 'headless');
        assert.ok(metrics.triangles > 1000, 'should load tessellated building triangles');
        assert.equal(metrics.triangles, tess.stats.totalTriangles, 'WorldView triangle count must match canonical BuildingModel tessellation 1:1');
        assert.ok(metrics.drawCalls > 0 && metrics.drawCalls <= 12, `lean draw calls expected, got ${metrics.drawCalls}`);

        // Zero camera-attached lights, zero localized PointLight blobs, shadowless directional bounce present
        assert.equal(view.camera.children.length, 0, 'camera must have zero attached lights');
        assert.equal(view.bounceGroup.children.length, 0, 'localized PointLight blobs must be removed');
        assert.ok(view.bounceLight.isDirectionalLight && !view.bounceLight.castShadow, 'upward warm directional bounce light must be active and shadowless');

        // Tight building shadow frustum & 2048 default shadow map (zero grazing acne, zero leaks)
        assert.equal(view.sunLight.shadow.mapSize.x, 2048, 'default shadow map must be 2048px');
        assert.ok(view.sunLight.shadow.bias < -0.0004 && view.sunLight.shadow.bias > -0.0008);
        assert.ok(view.sunLight.shadow.normalBias >= 0.034 && view.sunLight.shadow.normalBias <= 0.07);
        // Three.js 0.187 PCFShadowFilter rotates 5 Vogel-disk taps per pixel by IGN; radius 3.5 produced halftone stippling.
        assert.equal(view.sunLight.shadow.radius, 1.05);
        assert.equal(view.getMetrics().bakedGi, true);
        assert.ok(view.getMetrics().lightmapCharts > 0);
        for (const mesh of view._buildingMeshes) {
            assert.ok(mesh.geometry.getAttribute('uv1'), `${mesh.name} needs non-destructive lightmap uv1`);
        }
        assert.ok(view.sunLight.shadow.camera.right < 35, `shadow frustum should be tightly fitted to building, got ${view.sunLight.shadow.camera.right}`);

        // Strict sky dome & directional sun agreement
        const sunDir = new T.Vector3()
            .subVectors(view.sunLight.position, view.sunLight.target.position)
            .normalize();
        const skySunDir = view._skyUniforms.uSunDir.value.clone().normalize();
        assert.ok(sunDir.dot(skySunDir) > 0.9999, 'sky dome sun vector must strictly match directional light');

        // Clay mode swaps all opaque meshes to plain_plaster without shifting camera
        const poseBeforeClay = view.getCameraPose();
        view.setClayMode(true);
        assert.equal(view.getClayMode(), true);
        const plasterMat = view.materials.get('plain_plaster');
        for (const mesh of view._buildingMeshes) {
            if (mesh.userData.materialKey === 'glazing_clear') {
                assert.equal(mesh.material, view.materials.get('glazing_clear'));
            } else {
                assert.equal(mesh.material, plasterMat, `${mesh.name} should use plain_plaster in clay mode`);
            }
        }
        assert.deepEqual(view.getCameraPose(), poseBeforeClay, 'clay mode must not shift camera');

        view.setClayMode(false);
        assert.equal(view.getClayMode(), false);
        for (const mesh of view._buildingMeshes) {
            assert.equal(mesh.material, view.materials.get(mesh.userData.materialKey));
        }

        // Lighting mode transitions: morning <-> overcast
        assert.equal(view.getLightingMode(), 'morning');
        const morningSunIntensity = view.sunLight.intensity;
        const morningHemiIntensity = view.hemisphereLight.intensity;
        assert.equal(LIGHTING_PRESETS.morning.exposure, 1.08);
        assert.equal(LIGHTING_PRESETS.overcast.exposure, 1.14);

        view.setLightingMode('overcast');
        assert.equal(view.getLightingMode(), 'overcast');
        assert.ok(view.sunLight.intensity < morningSunIntensity * 0.4, 'overcast should minimize directional sun');
        assert.ok(view.hemisphereLight.intensity > morningHemiIntensity, 'overcast should increase diffuse sky fill');
        assert.throws(() => view.setLightingMode('neon-sunset'));

        view.setLightingMode('morning');
        assert.equal(view.sunLight.intensity, morningSunIntensity);

        // Quality transitions: low (512), default (1024), high (2048)
        for (const q of ['low', 'default', 'high']) {
            view.setQuality(q);
            assert.equal(view.getQuality(), q);
            assert.equal(view.sunLight.shadow.mapSize.x, QUALITY_PRESETS[q].shadowMapSize);
            assert.equal(view.sunLight.shadow.mapSize.y, QUALITY_PRESETS[q].shadowMapSize);
            assert.equal(view.getMetrics().shadowMapSize, QUALITY_PRESETS[q].shadowMapSize);
        }
        assert.throws(() => view.setQuality('ultra'));

        // Camera navigation & Architectural Still Mode (pitch = 0, but explicit non-zero pitch overrides preserved!)
        const camRes = view.goToCamera('CAM-08-LANTERN-APPROACH');
        assert.equal(camRes.ok, true);
        assert.ok(Math.abs(camRes.pose.pitch) > 0.05, 'CAM-08 looks upward toward lantern wall');

        view.setArchitecturalStillMode(true);
        assert.equal(view.getArchitecturalStillMode(), true);
        assert.equal(view.getCameraPose().pitch, 0, 'architectural still mode must level pitch to 0');

        // Explicit upward reveal pitch (CAM-09 / CRITIC-02/03) MUST NOT be zeroed even when still mode is enabled
        const cam09 = view.goToCamera('CAM-09-LANTERN-REVEAL');
        assert.equal(cam09.ok, true);
        assert.ok(cam09.pose.pitch > 1.0, `CAM-09 upward reveal pitch must be preserved (> 1.0 rad), got ${cam09.pose.pitch}`);
        const explicitPitch = view.setCameraPose({ pitch: 0.48 });
        assert.ok(Math.abs(explicitPitch.pitch - 0.48) < 1e-4, 'explicit setCameraPose pitch must be preserved');
        view.setArchitecturalStillMode(false);

        // Screen raycast picking returns real elementId, roomId, worldPoint
        view.goToCamera('CAM-02-ENTRY-THRESHOLD');
        const pick = view.raycastScreen(0, 0);
        assert.equal(pick.hit, true, 'center screen ray from CAM-02 should hit building geometry');
        assert.ok(Array.isArray(pick.worldPoint) && pick.worldPoint.length === 3);
        assert.ok(typeof pick.elementId === 'string' && pick.elementId.length > 0);

        // Highlight element & related IDs
        const otherEl = model.elements.find((e) => e.id !== pick.elementId)?.id;
        view.setHighlightElement(pick.elementId, otherEl ? [otherEl] : []);
        const hl = view.getHighlightState();
        assert.equal(hl.elementId, pick.elementId);
        assert.ok(hl.overlayCount >= 1);

        view.setHighlightElement(null);
        assert.equal(view.getHighlightState().overlayCount, 0);
    } finally {
        view.dispose();
        assert.equal(view.getState().disposed, true);
        assert.equal(view.materials.isDisposed(), true);
    }
});

test('world-view.mjs: clean headless lifecycle across 50 enter/edit/leave cycles without leaks', () => {
    const model = generateBuildingModel(null, returningCourtExampleRecipe());
    const tess = tessellateBuildingModel(model, { quality: 'low', clayMode: false });

    for (let i = 0; i < 50; i++) {
        const view = createWorldView(null, { quality: 'low', useTextures: false });
        view.setModel(model, { tess });
        view.setClayMode(i % 2 === 1);
        view.setLightingMode(i % 2 === 0 ? 'morning' : 'overcast');
        view.tick(0.016, { forward: 0.5 });
        view.renderFrame();
        view.dispose();
        assert.equal(view.getState().disposed, true);
        assert.equal(view._buildingMeshes.length, 0);
        assert.equal(view.highlightGroup.children.length, 0);
        assert.equal(view.bounceGroup.children.length, 0);
    }
});
