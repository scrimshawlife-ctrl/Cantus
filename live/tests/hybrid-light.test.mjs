import test from 'node:test';
import assert from 'node:assert/strict';
import { tessellateBuildingModel } from '../maker/craft.mjs';
import { generateBuildingModel, returningCourtExampleRecipe, PROPOSAL_IDS } from '../maker/proposals.mjs';
import { createWorldView } from '../maker/world-view.mjs';
import {
    inventoryBuild,
    harmonicPalette,
    resolveReflectingBasins,
    packLightmapUVs,
    bakeCpuIrradiance,
    bakeCacheKey,
    readBakeCache,
    sunShadowProfile,
    shaderFamily,
    lightMapIntensityFor,
    fillScaleWhenBaked,
} from '../maker/hybrid-light.mjs';
import {
    defaultRecipe,
    validateRecipe,
    validateBuildingModel,
    createDesignRevision,
    migrateProject,
    WATER_MODES,
    OPTIONAL_RULE_KEYS,
    RULE_KEYS,
} from '../maker/schema.mjs';
import { evaluateRoomAcoustics } from '../maker/acoustics.mjs';
import { buildModelDrawings, buildModelGLB, parseGLBBounds } from '../maker/exchange.mjs';
import { compareWithoutRule, renderInspectorPanelHTML, RULE_META } from '../maker/experience.mjs';
import { clerestoryVolume } from '../maker/daylight.mjs';

function modelFor(proposalId) {
    return generateBuildingModel(null, { ...returningCourtExampleRecipe(), proposalId });
}

test('hybrid inventory follows each proposal stone, timber, glazing, and court elements', () => {
    const court = inventoryBuild(modelFor('returning-court'));
    const hall = inventoryBuild(modelFor('branching-hall'));
    const terrace = inventoryBuild(modelFor('excavated-terrace'));

    assert.equal(court.hasStone, true);
    assert.equal(court.hasCourt, true);
    assert.ok(court.glazed.length >= 1);
    assert.ok(court.clerestory.length >= 1);

    assert.equal(hall.hasTimber, true);
    assert.equal(hall.hasGlazing, true);
    assert.ok(hall.courts.some((room) => room.id === 'rm-b-gap-court'));

    assert.equal(terrace.hasCourt, true);
    assert.ok(terrace.clerestory.length >= 1);
    assert.notEqual(harmonicPalette(modelFor('returning-court')).hash, harmonicPalette(modelFor('branching-hall')).hash);
});

test('reflecting basins appear for explicit water-basin elements and stay dry on Excavated Terrace under auto', () => {
    const courtModel = modelFor('returning-court');
    const courtBasins = resolveReflectingBasins(courtModel);
    assert.ok(courtBasins.length >= 1, 'Returning Court should host a semantic reflecting water basin');
    for (const basin of courtBasins) {
        assert.ok(basin.maxX - basin.minX >= 2.1);
        assert.ok(basin.maxZ - basin.minZ >= 2.1);
        assert.equal(basin.source, 'explicit');
        assert.ok(basin.floorY >= -0.05, `reflecting water must sit on the visible court surface, got ${basin.floorY}`);
    }
    const water = harmonicPalette(courtModel).water;
    assert.ok(water[2] > water[0] && water[1] > water[0], 'harmonic water stays cyan/teal rather than earth-toned');

    const dry = modelFor('excavated-terrace');
    const dryBasins = resolveReflectingBasins(dry);
    assert.equal(dryBasins.length, 0, 'excavated sky courts without a basin stay dry under auto');

    const wet = structuredClone(modelFor('excavated-terrace'));
    wet.elements.push({
        id: 'el-explicit-reflecting-pool',
        kind: 'basin',
        material: 'limestone_honed',
        roomId: 'rm-c-skycut-1',
        bounds: { low: [-2, 2.2, 3.2], high: [2, 2.45, 5.4] },
    });
    const explicit = resolveReflectingBasins(wet);
    assert.equal(explicit.length, 1);
    assert.equal(explicit[0].source, 'explicit');
});

test('legacy models lacking explicit water-basin elements retain acoustic-court heuristic fallback', () => {
    const legacyCourt = structuredClone(modelFor('returning-court'));
    legacyCourt.elements = legacyCourt.elements.filter(
        (el) => el.kind !== 'water-basin' && !String(el.id || '').includes('water-basin'),
    );
    delete legacyCourt.rules?.summary?.waterMode;
    delete legacyCourt.rules?.summary?.waterBasinActive;
    const basins = resolveReflectingBasins(legacyCourt);
    assert.ok(basins.length >= 1, 'legacy recessed drained Returning Court should still resolve via heuristic');
    for (const basin of basins) {
        assert.equal(basin.source, 'acoustic-court');
        assert.ok(basin.maxX - basin.minX >= 2.1);
        assert.ok(basin.maxZ - basin.minZ >= 2.1);
        assert.ok(basin.floorY >= -0.05);
    }
    assert.deepEqual(
        resolveReflectingBasins(legacyCourt, { rules: { water: 'off' } }),
        [],
        'water: "off" suppresses legacy acoustic-court fallback too',
    );
});

test('lightmap uv1 charts stay non-overlapping and leave export tessellation untouched', () => {
    const model = modelFor('returning-court');
    const tess = tessellateBuildingModel(model, { quality: 'low', clayMode: false });
    const uvSnapshot = Object.fromEntries(
        Object.entries(tess.uvs).map(([key, value]) => [key, Float32Array.from(value)]),
    );
    const view = createWorldView(null, { quality: 'default', useTextures: false });
    try {
        view.setModel(model, { tess });
        for (const [key, value] of Object.entries(uvSnapshot)) {
            assert.deepEqual(Array.from(tess.uvs[key]), Array.from(value), `${key} export UVs must stay unchanged`);
        }
        assert.equal(tess.uv1, undefined);
        const rects = [];
        for (const mesh of view._buildingMeshes) {
            const uv1 = mesh.geometry.getAttribute('uv1');
            assert.ok(uv1, `${mesh.name} missing uv1`);
            assert.equal(uv1.count, mesh.geometry.getAttribute('position').count);
            for (let i = 0; i < uv1.count; i++) {
                assert.ok(uv1.getX(i) >= 0 && uv1.getX(i) <= 1);
                assert.ok(uv1.getY(i) >= 0 && uv1.getY(i) <= 1);
            }
        }
        const packed = packLightmapUVs(view._buildingMeshes, 512);
        for (const chart of packed.charts) {
            for (const other of rects) {
                const overlap = chart.px < other.px + other.pw && chart.px + chart.pw > other.px
                    && chart.py < other.py + other.ph && chart.py + chart.ph > other.py;
                assert.equal(overlap, false, 'lightmap charts must not overlap');
            }
            rects.push(chart);
        }
        const key = bakeCacheKey(model, 'morning', 'default', view.getState().sun.direction, harmonicPalette(model));
        assert.ok(readBakeCache(key)?.texture, 'baked irradiance must be hash-cached');
        const pick = view.raycastScreen(0, 0);
        assert.equal(typeof pick.hit, 'boolean');
        assert.equal(view._buildingMeshes.some((mesh) => mesh.userData?.renderOnly), false);
        assert.ok(view.waterGroup.children.length >= 1);
    } finally {
        view.dispose();
    }
});

test('baked fill is dialled back and shader families stay specialized', () => {
    assert.deepEqual(fillScaleWhenBaked(true), { hemisphere: 0.40, bounce: 0.24 });
    assert.deepEqual(fillScaleWhenBaked(false), { hemisphere: 1, bounce: 1 });
    assert.equal(shaderFamily('limestone_ashlar'), 'dry-stone');
    assert.equal(shaderFamily('timber_soffit'), 'timber');
    assert.equal(shaderFamily('bronze_patinated'), 'metal');
    assert.equal(shaderFamily('glazing_clear'), 'glass');
    assert.equal(shaderFamily('court_gravel'), 'ground');
    assert.ok(lightMapIntensityFor('metal', true) < lightMapIntensityFor('dry-stone', true));
    assert.equal(lightMapIntensityFor('glass', false), 0);
    const low = sunShadowProfile('low', 0.2);
    const high = sunShadowProfile('high', 0.8);
    assert.ok(high.radius > low.radius);
    assert.ok(high.normalBias > low.normalBias);
});

test('clerestory shafts keep the model sun direction after room clipping and harmonic tint', () => {
    for (const proposalId of PROPOSAL_IDS.filter((id) => ['returning-court', 'branching-hall', 'excavated-terrace'].includes(id))) {
        const model = modelFor(proposalId);
        const sun = model.site.sun.direction;
        const volume = clerestoryVolume(model, sun, harmonicPalette(model));
        const [slices, motes] = volume.children;
        const p = slices.geometry.getAttribute('position');
        assert.ok(p.array.every(Number.isFinite) && motes.geometry.attributes.position.array.every(Number.isFinite));
        const advance = p.getY(0) - p.getY(6);
        assert.ok(advance > 0);
        assert.ok(Math.abs((p.getX(0) - p.getX(6)) / advance - sun[0] / sun[1]) < 0.0001);
        assert.ok(Math.abs((p.getZ(0) - p.getZ(6)) / advance - sun[2] / sun[1]) < 0.0001);
        assert.equal(slices.material.vertexColors, true);
        volume.traverse((child) => {
            child.geometry?.dispose();
            child.material?.dispose();
        });
    }
});

test('CPU irradiance bake writes a uv1 lightmap without mutating source positions', () => {
    const model = modelFor('branching-hall');
    const view = createWorldView(null, { quality: 'low', useTextures: false });
    try {
        view.setModel(model);
        const mesh = view._buildingMeshes[0];
        const before = Float32Array.from(mesh.geometry.getAttribute('position').array);
        const packed = packLightmapUVs(view._buildingMeshes, 256);
        const baked = bakeCpuIrradiance(model, {
            charts: packed.charts,
            atlasSize: 256,
            sun: view.getState().sun.direction,
            palette: harmonicPalette(model),
            basins: resolveReflectingBasins(model),
            glazed: inventoryBuild(model).glazed,
        });
        assert.equal(baked.texture.channel, 1);
        assert.equal(baked.texture.image.width, 256);
        assert.deepEqual(Array.from(mesh.geometry.getAttribute('position').array), Array.from(before));
        baked.texture.dispose();
    } finally {
        view.dispose();
    }
});

test('lightPipeline normalizes array shaftTint into a TSL-compatible Vector3 uniform', async () => {
    const T = await import('three');
    const { lightPipeline } = await import('../maker/studio-light.mjs');
    const scene = new T.Scene();
    const camera = new T.PerspectiveCamera(50, 1, 0.1, 100);
    const sun = new T.DirectionalLight(0xffffff, 1);
    const pipe = lightPipeline({}, scene, camera, {
        ssgi: false,
        godrays: true,
        light: sun,
        quality: 'default',
        shaftTint: [0.95, 0.82, 0.61],
    });
    try {
        assert.equal(pipe.godrays, true);
        assert.equal(pipe.shaftTint.value?.isVector3, true);
        assert.ok(Math.abs(pipe.shaftTint.value.x - 0.95) < 1e-6);
        assert.ok(Math.abs(pipe.shaftTint.value.y - 0.82) < 1e-6);
        assert.ok(Math.abs(pipe.shaftTint.value.z - 0.61) < 1e-6);
    } finally {
        pipe.dispose();
    }
});

test('createGpuBakeSession chunks both direct and indirect bounce passes to avoid frame stalls', async () => {
    const T = await import('three');
    const { createGpuBakeSession } = await import('../maker/hybrid-light.mjs');
    const geo = new T.BoxGeometry(2, 2, 2);
    geo.setAttribute('uv1', geo.getAttribute('uv').clone());
    const mesh = new T.Mesh(geo, new T.MeshStandardMaterial());
    const scene = new T.Scene();
    scene.add(mesh);
    const fakeRenderer = { backend: { isWebGPUBackend: true } };
    const session = createGpuBakeSession(fakeRenderer, scene, [mesh], {
        bounds: { size: [12, 8, 12], center: [0, 4, 0], radius: 10 },
        quality: 'default',
        atlasSize: 128,
    });
    assert.ok(session && !session.failed, 'session must initialize');
    const calls = [];
    session.grid.bake = (_renderer, _scene, opts) => {
        calls.push({ ...opts });
    };
    session.mapper.update = (n) => {
        session.mapper.samples = (session.mapper.samples || 0) + n;
    };
    try {
        let guard = 0;
        while (!session.done && guard++ < 200) session.tick();
        assert.equal(session.done, true);
        assert.equal(session.failed, false);
        assert.ok(calls.length > 10, 'must chunk probes across many ticks');
        const seenPasses = new Set();
        for (const call of calls) {
            assert.ok(call.count > 0 && call.count <= 2, `default quality must chunk <=2 probes per tick (got ${call.count})`);
            assert.equal(call.bounces, 0);
            if (!seenPasses.has(call.pass)) {
                assert.equal(call.start, 0, `indirect pass ${call.pass} must start at probe 0`);
                seenPasses.add(call.pass);
            }
        }
        assert.deepEqual([...seenPasses].sort(), [0, 1, 2]);
    } finally {
        session.dispose();
        geo.dispose();
        mesh.material.dispose();
    }
});

test('WorldView detects paravirtual and fallback WebGPU adapters without disabling hardware GPUs', () => {
    const view = createWorldView(null, { quality: 'default', useTextures: false });
    try {
        assert.equal(
            view._detectConstrainedWebGPU({
                backend: { device: { adapterInfo: { vendor: 'apple', description: 'Apple Paravirtual device' } } },
            }),
            true,
        );
        assert.equal(
            view._detectConstrainedWebGPU({
                backend: { adapter: { isFallbackAdapter: true, info: {} } },
            }),
            true,
        );
        assert.equal(
            view._detectConstrainedWebGPU({
                backend: { device: { adapterInfo: { vendor: 'apple', architecture: 'metal-3', device: 'Apple M3 Pro' } } },
            }),
            false,
        );
        assert.equal(
            view._detectConstrainedWebGPU({
                backend: { device: { adapterInfo: { vendor: 'nvidia', description: 'NVIDIA GeForce RTX 4080' } } },
            }),
            false,
        );
    } finally {
        view.dispose();
    }
});

test('per-element uv1 lightmap packing isolates elements with >= 2 px gutter and full patch metadata', () => {
    const model = modelFor('returning-court');
    const view = createWorldView(null, { quality: 'default', useTextures: false });
    try {
        view.setModel(model);
        for (const atlasSize of [512, 1024]) {
            const packed = packLightmapUVs(view._buildingMeshes, atlasSize);
            assert.ok(packed.charts.length > 100, `expected per-element charts, got ${packed.charts.length}`);
            assert.ok(packed.gutterPx >= 2, `expected >= 2 px gutter at ${atlasSize}, got ${packed.gutterPx}`);

            const distinctElements = new Set();
            for (const c of packed.charts) {
                assert.equal(typeof c.elementId, 'string');
                assert.ok(c.elementId.length > 0);
                assert.equal(typeof c.roomId, 'string');
                assert.ok(Array.isArray(c.normal) && c.normal.length === 3);
                const nLen = Math.hypot(c.normal[0], c.normal[1], c.normal[2]);
                assert.ok(Math.abs(nLen - 1) < 1e-3, `chart normal must be unit length, got ${nLen}`);
                assert.ok(Number.isFinite(c.area) && c.area > 0);
                assert.ok(Array.isArray(c.uvRect) && c.uvRect.length === 4);
                const [u0, v0, u1, v1] = c.uvRect;
                assert.ok(u0 >= 0 && u1 <= 1 && u1 > u0, 'uvRect U bounds must lie in [0, 1]');
                assert.ok(v0 >= 0 && v1 <= 1 && v1 > v0, 'uvRect V bounds must lie in [0, 1]');
                assert.ok(c.px >= 0 && c.px + c.pw <= atlasSize);
                assert.ok(c.py >= 0 && c.py + c.ph <= atlasSize);
                distinctElements.add(c.elementId);
            }
            assert.ok(distinctElements.size > 40, `expected > 40 distinct element charts, got ${distinctElements.size}`);

            // Strict >= 2 px non-overlapping gutter check across every pair of charts
            const minGutter = 2;
            for (let i = 0; i < packed.charts.length; i++) {
                const a = packed.charts[i];
                for (let j = i + 1; j < packed.charts.length; j++) {
                    const b = packed.charts[j];
                    const sepX = Math.max(b.px - (a.px + a.pw), a.px - (b.px + b.pw));
                    const sepY = Math.max(b.py - (a.py + a.ph), a.py - (b.py + b.ph));
                    assert.ok(
                        sepX >= minGutter || sepY >= minGutter,
                        `charts ${a.elementId} and ${b.elementId} violate ${minGutter}px gutter (sepX=${sepX}, sepY=${sepY})`,
                    );
                }
            }
        }
    } finally {
        view.dispose();
    }
});

test('legacy Design.json without rules.water preserves bit-identical revisionId and never injects water key', () => {
    assert.deepEqual([...WATER_MODES], ['auto', 'on', 'off']);
    assert.deepEqual([...OPTIONAL_RULE_KEYS], ['water']);
    assert.ok(RULE_KEYS.includes('water'));

    const legacyRecipe = defaultRecipe('returning-court');
    assert.equal('water' in legacyRecipe.rules, false, 'defaultRecipe().rules must not inject water key');
    assert.equal(validateRecipe(legacyRecipe).ok, true);

    const rev1 = createDesignRevision({ recipe: legacyRecipe });
    const serialized = JSON.stringify({
        schema: rev1.schema,
        revisionId: rev1.revisionId,
        recipe: legacyRecipe,
    });
    const restored = migrateProject(serialized, 'Design.json');
    assert.equal(restored.ok, true);
    assert.equal(restored.project.revisionId, rev1.revisionId, 'legacy Design.json revisionId must remain bit-identical');
    assert.equal('water' in restored.project.recipe.rules, false, 'migrated legacy Design.json must not inject water key');
    assert.equal(
        restored.warnings.some((w) => w.code === 'REVISION_ID_RECOMPUTED'),
        false,
        'legacy Design.json must not trigger REVISION_ID_RECOMPUTED',
    );

    // Invalid water mode rejected; valid modes accepted
    const badRecipe = structuredClone(legacyRecipe);
    badRecipe.rules.water = 'tidal';
    assert.equal(validateRecipe(badRecipe).ok, false);
    for (const mode of WATER_MODES) {
        const okRecipe = structuredClone(legacyRecipe);
        okRecipe.rules.water = mode;
        assert.equal(validateRecipe(okRecipe).ok, true, `water: "${mode}" must validate`);
    }
});

test('toggling recipe.rules.water removes/adds water-basin, WaterSurface, acoustics delta, GLB node, DXF/SVG A-WATER, and UI rule', () => {
    const baseRecipe = returningCourtExampleRecipe();
    const offRecipe = structuredClone(baseRecipe);
    offRecipe.rules.water = 'off';

    const onModel = generateBuildingModel(null, baseRecipe);
    const offModel = generateBuildingModel(null, offRecipe);
    assert.equal(validateBuildingModel(onModel).ok, true);
    assert.equal(validateBuildingModel(offModel).ok, true);

    const onBasinEls = onModel.elements.filter((e) => e.kind === 'water-basin');
    const offBasinEls = offModel.elements.filter((e) => e.kind === 'water-basin');
    assert.equal(onBasinEls.length, 1, 'Returning Court auto/on should emit 1 water-basin element');
    assert.equal(offBasinEls.length, 0, 'water: "off" must omit water-basin elements');
    assert.ok(onModel.provenance.some((p) => p.rule === 'water' && p.offSwitch === 'water'));
    assert.equal(offModel.provenance.some((p) => p.rule === 'water'), false);

    // Excavated Terrace: dry on auto/off, active on 'on'
    const terAuto = generateBuildingModel(null, defaultRecipe('excavated-terrace'));
    const terOn = generateBuildingModel(null, defaultRecipe('excavated-terrace', { rules: { water: 'on' } }));
    assert.equal(terAuto.elements.filter((e) => e.kind === 'water-basin').length, 0);
    assert.equal(terOn.elements.filter((e) => e.kind === 'water-basin').length, 1);
    assert.equal(resolveReflectingBasins(terOn, { rules: { water: 'on' } }).length, 1);

    // Branching Hall: active on 'on', dry on 'off'
    const hallOn = generateBuildingModel(null, defaultRecipe('branching-hall', { rules: { water: 'on' } }));
    const hallOff = generateBuildingModel(null, defaultRecipe('branching-hall', { rules: { water: 'off' } }));
    assert.equal(hallOn.elements.filter((e) => e.kind === 'water-basin').length, 1);
    assert.equal(hallOff.elements.filter((e) => e.kind === 'water-basin').length, 0);

    // WorldView binds WaterSurface proud by +0.015 m when active, removes/hides when water: 'off'
    const view = createWorldView(null, { quality: 'low', useTextures: false });
    try {
        view.setModel(onModel);
        assert.equal(view.waterGroup.visible, true);
        assert.ok(view._hybrid.water && view._hybrid.water.meshes.length === 1);
        const wsMesh = view._hybrid.water.meshes[0];
        const basinTop = onBasinEls[0].bounds.high[1];
        assert.ok(
            Math.abs(wsMesh.position.y - (basinTop + 0.015)) < 1e-4,
            `WaterSurface should sit 1.5 cm proud (${basinTop + 0.015}), got ${wsMesh.position.y}`,
        );

        view.setModel(offModel);
        assert.equal(view.waterGroup.visible, false);
        assert.equal(view.waterGroup.children.length, 0);
        assert.equal(view._hybrid.water, null);
    } finally {
        view.dispose();
    }

    // Acoustics: specular water basin alters court T30 and early-reflection energy
    const acOn = evaluateRoomAcoustics(onModel, {
        sourcePos: [-2.2, 1.5, -4.8],
        listenerPos: [2.2, 1.6, -4.8],
    });
    const acOff = evaluateRoomAcoustics(offModel, {
        sourcePos: [-2.2, 1.5, -4.8],
        listenerPos: [2.2, 1.6, -4.8],
    });
    assert.ok(
        acOn.earlyReflections.some((r) => r.material === 'water_basin'),
        'early reflections across the basin must include specular water_basin reflection',
    );
    assert.equal(
        acOff.earlyReflections.some((r) => r.material === 'water_basin'),
        false,
    );
    const earlyEnergyOn = acOn.earlyReflections.reduce((s, r) => s + r.energy, 0);
    const earlyEnergyOff = acOff.earlyReflections.reduce((s, r) => s + r.energy, 0);
    assert.ok(
        earlyEnergyOn > earlyEnergyOff,
        `water basin should increase specular early reflection energy (${earlyEnergyOn} vs ${earlyEnergyOff})`,
    );
    assert.notEqual(
        acOn.metrics.t30Sec,
        acOff.metrics.t30Sec,
        `water basin should alter court T30 (${acOn.metrics.t30Sec} vs ${acOff.metrics.t30Sec})`,
    );

    // CAD DXF & Blueprint SVG: include A-WATER when active, omit completely when water: 'off'
    const drawOn = buildModelDrawings(onModel);
    const drawOff = buildModelDrawings(offModel);
    assert.ok(drawOn.planDxf.includes('A-WATER'), 'Plan DXF must include A-WATER layer when basin active');
    assert.equal(drawOff.planDxf.includes('A-WATER'), false, 'Plan DXF must omit A-WATER layer when water: "off"');
    assert.ok(drawOn.blueprintSvg.includes('data-layer="A-WATER"'), 'Blueprint SVG must include A-WATER when basin active');
    assert.equal(drawOff.blueprintSvg.includes('data-layer="A-WATER"'), false, 'Blueprint SVG must omit A-WATER when water: "off"');

    // GLB export: includes water_basin node/material when active, omits when off
    const glbOn = parseGLBBounds(buildModelGLB(onModel));
    const glbOff = parseGLBBounds(buildModelGLB(offModel));
    assert.ok(glbOn.materials.includes('water_basin'));
    assert.equal(glbOff.materials.includes('water_basin'), false);

    // Experience UI: RULE_META.water, Rules drawer select, and compareWithoutRule('water')
    assert.ok(RULE_META.water && RULE_META.water.key === 'water');
    const html = renderInspectorPanelHTML(null, null, baseRecipe, { technicalExpanded: true });
    assert.ok(html.includes('data-cx-rule="water"'), 'Rules drawer must render Water selector');
    const cmp = compareWithoutRule(null, baseRecipe, null, 'water');
    assert.equal(cmp.offRecipe.rules.water, 'off');
    assert.equal(cmp.delta.changed, true);
    assert.ok(cmp.delta.elementCountDelta < 0);
});
