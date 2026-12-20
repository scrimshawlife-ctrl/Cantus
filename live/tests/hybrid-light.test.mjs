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

test('reflecting basins appear only for explicit water or acoustically suitable courts', () => {
    const courtBasins = resolveReflectingBasins(modelFor('returning-court'));
    assert.ok(courtBasins.length >= 1, 'recessed drained Returning Court should host a reflecting basin');
    for (const basin of courtBasins) {
        assert.ok(basin.maxX - basin.minX >= 2.1);
        assert.ok(basin.maxZ - basin.minZ >= 2.1);
        assert.equal(basin.source, 'acoustic-court');
        assert.ok(basin.floorY >= -0.05, `reflecting water must sit on the visible court surface, got ${basin.floorY}`);
    }
    const water = harmonicPalette(modelFor('returning-court')).water;
    assert.ok(water[2] > water[0] && water[1] > water[0], 'harmonic water stays cyan/teal rather than earth-toned');

    const dry = modelFor('excavated-terrace');
    const dryBasins = resolveReflectingBasins(dry);
    assert.equal(dryBasins.length, 0, 'excavated sky courts without a basin stay dry');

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
