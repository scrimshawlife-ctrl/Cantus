import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import {
    MATERIAL_PALETTE,
    MATERIAL_ALIASES,
    resolveMaterialKey,
    toLegacyMaterial,
    mapBuffersToLegacy,
    tessellateBuildingModel,
    verifyTessellation,
} from '../maker/craft.mjs';

function makeFixtureBuildingModel() {
    return {
        schema: 'cantus/architecture/2',
        revisionId: 'fixture-craft-v1',
        proposalId: 'returning-court',
        title: 'Fixture Returning Court Fragment',
        units: {
            length: 'm',
            axes: { east: '+X', up: '+Y', north: '-Z' },
            handedness: 'right',
        },
        recipe: {
            proposalId: 'returning-court',
            parameters: { materialMode: 'architectural' },
        },
        site: {
            extent: [-20, 20, -20, 20],
            compassNorth: [0, 0, -1],
            sun: { azimuthDeg: 102, altitudeDeg: 32, direction: [0.83, 0.53, 0.176] },
            groundProfile: { kind: 'plinth-level', datumY: -0.6, minY: -0.6, maxY: 0 },
            perimeterDrainage: [
                {
                    id: 'drain-south',
                    box: { origin: [0, -0.38, 15.8], size: [12, 0.24, 0.6] },
                    material: 'court_gravel',
                },
            ],
            horizonFeatures: [
                {
                    id: 'berm-north',
                    kind: 'berm',
                    box: { origin: [0, -0.6, -18], size: [16, 1.8, 4.0] },
                    material: 'court_earth',
                },
                {
                    id: 'garden-wall-east',
                    kind: 'garden-wall',
                    box: { origin: [14, -0.6, 0], size: [0.45, 0.9, 10] },
                    material: 'limestone_ashlar',
                },
                {
                    id: 'tree-court-1',
                    kind: 'tree',
                    box: { origin: [-4, -0.18, 2], size: [2.8, 4.6, 2.8] },
                    material: 'foliage',
                },
                {
                    id: 'service-nw',
                    kind: 'service-edge',
                    box: { origin: [-15, 0, -15.2], size: [1.2, 2.2, 0.12] },
                    material: 'bronze_patinated',
                },
            ],
        },
        rooms: [
            { id: 'rm-entry', name: 'Entry Vestibule', kind: 'interior', floorY: 0, ceilingY: 3.1 },
            { id: 'rm-lantern', name: 'West Lantern', kind: 'interior', floorY: 0, ceilingY: 11.5 },
        ],
        elements: [
            {
                id: 'el-floor-entry',
                roomId: 'rm-entry',
                kind: 'slab',
                material: 'limestone_honed',
                solid: { shape: 'box', origin: [0, -0.3, 12], size: [12, 0.3, 6] },
                structuralRole: 'primary-bearing',
                acousticRole: 'floor',
                collision: false,
            },
            {
                id: 'el-wall-south-carved',
                roomId: 'rm-entry',
                kind: 'wall',
                material: 'limestone_ashlar',
                solid: { shape: 'box', origin: [0, 0, 14.775], size: [12, 4.2, 0.45] },
                structuralRole: 'primary-bearing',
                acousticRole: 'wall',
                collision: true,
            },
            {
                id: 'el-pier-baffle',
                roomId: 'rm-lantern',
                kind: 'pier',
                material: 'limestone_ashlar',
                solid: { shape: 'box', origin: [-6, 0, 9], size: [1.2, 6.0, 0.9] },
                structuralRole: 'primary-bearing',
                acousticRole: 'column',
                collision: true,
            },
            {
                id: 'el-roof-soffit',
                roomId: 'rm-entry',
                kind: 'roof',
                material: 'timber_soffit',
                solid: { shape: 'box', origin: [0, 3.1, 12], size: [12, 0.35, 5.5] },
                structuralRole: 'primary-bearing',
                acousticRole: 'roof',
                collision: false,
            },
            {
                id: 'el-roof-lantern-sloped',
                roomId: 'rm-lantern',
                kind: 'roof',
                material: 'timber_soffit',
                solid: {
                    shape: 'wedge',
                    origin: [-6, 10.1, 0],
                    size: [5.1, 1.4, 9.0],
                    slopeY: [10.1, 11.5],
                    slopeAxis: 'x',
                },
                structuralRole: 'primary-bearing',
                acousticRole: 'roof',
                collision: false,
            },
            {
                id: 'el-slat-wall-north',
                roomId: 'rm-entry',
                kind: 'screen',
                material: 'timber_endgrain',
                solid: { shape: 'box', origin: [0, 0, 9.2], size: [4.5, 2.55, 0.2] },
                structuralRole: 'secondary',
                acousticRole: 'screen',
                collision: true,
                openFraction: 0.32,
            },
            {
                id: 'el-col-cyl',
                roomId: 'rm-lantern',
                kind: 'column',
                material: 'limestone_honed',
                solid: { shape: 'cylinder', origin: [5, 0, 9], size: [0.6, 3.1, 0.6] },
                structuralRole: 'primary-bearing',
                acousticRole: 'column',
                collision: true,
            },
            {
                id: 'el-plinth-poly',
                roomId: 'rm-entry',
                kind: 'slab',
                material: 'limestone_honed',
                solid: {
                    shape: 'extruded-poly',
                    origin: [0, -0.6, 0],
                    thickness: 0.3,
                    points: [
                        [-7, 15.5],
                        [7, 15.5],
                        [7, 8.5],
                        [2, 8.5],
                        [2, 11.0],
                        [-7, 11.0],
                    ],
                },
                structuralRole: 'primary-bearing',
                acousticRole: 'floor',
                collision: false,
            },
        ],
        openings: [
            {
                id: 'op-entry-door',
                hostElementId: 'el-wall-south-carved',
                kind: 'doorway',
                sealed: false,
                center: [-3.5, 1.325, 14.775],
                width: 1.8,
                height: 2.65,
                sillY: 0,
                revealDepth: 0.45,
                normal: [0, 0, 1],
                glazed: false,
                connectsRooms: ['rm-entry', 'exterior'],
            },
            {
                id: 'op-bay-a-glazed',
                hostElementId: 'el-wall-south-carved',
                kind: 'paired-aperture',
                sealed: false,
                center: [0.5, 1.625, 14.775],
                width: 1.8,
                height: 2.55,
                sillY: 0.35,
                revealDepth: 0.65,
                normal: [0, 0, 1],
                glazed: true,
                glazingInset: 0.24,
                connectsRooms: ['rm-entry', 'exterior'],
            },
            {
                id: 'op-bay-b-sealed',
                hostElementId: 'el-wall-south-carved',
                kind: 'sealed-reveal',
                sealed: true,
                center: [3.2, 1.625, 14.775],
                width: 0.925,
                height: 2.55,
                sillY: 0.35,
                revealDepth: 0.65,
                normal: [0, 0, 1],
                glazed: false,
                connectsRooms: ['rm-entry', 'exterior'],
            },
            {
                id: 'op-east-screen',
                hostElementId: 'el-wall-south-carved',
                kind: 'acoustic-screen',
                sealed: false,
                center: [5.0, 1.625, 14.775],
                width: 1.2,
                height: 2.55,
                sillY: 0.35,
                revealDepth: 0.45,
                normal: [0, 0, 1],
                glazed: false,
                openFraction: 0.34,
                connectsRooms: ['rm-entry', 'exterior'],
            },
            {
                id: 'op-sky-slot',
                hostElementId: 'el-roof-soffit',
                kind: 'sky-cut',
                sealed: false,
                center: [0, 3.45, 12],
                width: 1.8,
                height: 0.35,
                sillY: 3.45,
                revealDepth: 0.35,
                normal: [0, 1, 0],
                glazed: false,
                connectsRooms: ['rm-entry', 'exterior'],
            },
        ],
        joints: [
            {
                id: 'jt-01-threshold',
                code: 'J-01',
                name: 'Entry bronze threshold',
                elementIds: ['el-floor-entry', 'el-wall-south-carved'],
                position: [-3.5, 0, 14.78],
                orientation: [0, 0, 1],
                materials: ['bronze_patinated', 'limestone_honed'],
                dimensionsMm: { width: 1800, depth: 120, proud: 15 },
            },
            {
                id: 'jt-02-pier-seat',
                code: 'J-02',
                name: 'Timber soffit pier seat',
                elementIds: ['el-pier-baffle', 'el-roof-soffit'],
                position: [-6, 3.1, 9],
                orientation: [1, 0, 0],
                materials: ['timber_soffit', 'limestone_ashlar'],
                dimensionsMm: { width: 540, depth: 540 },
            },
            {
                id: 'jt-03-corner',
                code: 'J-03',
                name: 'Corner masonry miter',
                elementIds: ['el-wall-south-carved'],
                position: [6, 0, 14.775],
                orientation: [1, 0, 0],
                materials: ['limestone_ashlar', 'limestone_ashlar'],
                dimensionsMm: { thickness: 450, height: 3100 },
            },
            {
                id: 'jt-04-sill',
                code: 'J-04',
                name: 'Sill drain & glazing stop',
                elementIds: ['el-wall-south-carved'],
                position: [0.5, 0.35, 14.775],
                orientation: [0, 0, 1],
                materials: ['limestone_honed', 'bronze_patinated'],
                dimensionsMm: { width: 1800, depth: 650, overhang: 30 },
            },
            {
                id: 'jt-05-handrail',
                code: 'J-05',
                name: 'Handrail jamb termination',
                elementIds: ['el-wall-south-carved'],
                position: [-2.6, 0.92, 14.48],
                orientation: [0, 0, 1],
                materials: ['bronze_patinated', 'limestone_ashlar'],
                dimensionsMm: { length: 2400, diameter: 42, standoff: 70 },
            },
            {
                id: 'jt-06-scupper',
                code: 'J-06',
                name: 'Parapet coping & bronze scupper',
                elementIds: ['el-wall-south-carved'],
                position: [0, 4.2, 14.775],
                orientation: [0, 0, 1],
                materials: ['limestone_honed', 'bronze_patinated'],
                dimensionsMm: { copingWidth: 530, copingHeight: 120, scupperProjection: 350 },
            },
            {
                id: 'jt-07-step',
                code: 'J-07',
                name: 'Step tread nosing & shadow riser',
                elementIds: ['el-floor-entry'],
                position: [-3.5, -0.15, 15.6],
                orientation: [0, 0, 1],
                materials: ['limestone_honed', 'bronze_patinated'],
                dimensionsMm: { width: 2400, tread: 380, riser: 150, undercut: 30 },
            },
            {
                id: 'jt-08-knifeplate',
                code: 'J-08',
                name: 'Timber truss knife-plate connector',
                elementIds: ['el-pier-baffle', 'el-roof-soffit'],
                position: [-6, 6.0, 9],
                orientation: [0, 0, 1],
                materials: ['timber_soffit', 'bronze_patinated'],
                dimensionsMm: { shoeHeight: 350, plateThickness: 20 },
            },
        ],
    };
}

test('MATERIAL_PALETTE defines all canonical materials with physically grounded PBR and legacy mappings', () => {
    const required = [
        'limestone_ashlar',
        'limestone_honed',
        'timber_soffit',
        'timber_endgrain',
        'bronze_patinated',
        'glazing_clear',
        'court_gravel',
        'court_earth',
        'foliage',
        'plain_plaster',
    ];
    for (const key of required) {
        const mat = MATERIAL_PALETTE[key];
        assert.ok(mat, `Missing MATERIAL_PALETTE.${key}`);
        assert.equal(typeof mat.roughness, 'number');
        assert.ok(mat.roughness > 0 && mat.roughness <= 1);
        assert.equal(typeof mat.metalness, 'number');
        assert.ok(mat.metalness >= 0 && mat.metalness <= 1);
        assert.equal(mat.emissive, 0x000000, `${key} must have zero emissive`);
        assert.equal(mat.acousticAlpha.length, 6);
        assert.ok(typeof toLegacyMaterial(key) === 'string');
    }

    // Glazing must be physically transparent and non-emissive
    assert.equal(MATERIAL_PALETTE.glazing_clear.transparent, true);
    assert.ok(MATERIAL_PALETTE.glazing_clear.opacity > 0 && MATERIAL_PALETTE.glazing_clear.opacity < 0.5);

    // Aliases resolve cleanly
    assert.equal(resolveMaterialKey('limestone'), 'limestone_ashlar');
    assert.equal(resolveMaterialKey('paving_stone'), 'limestone_honed');
    assert.equal(resolveMaterialKey('timber_frame'), 'timber_soffit');
    assert.equal(resolveMaterialKey('bronze'), 'bronze_patinated');
    assert.equal(resolveMaterialKey('glazing'), 'glazing_clear');
    assert.ok(MATERIAL_ALIASES.stone === 'limestone_ashlar');
});

test('tessellateBuildingModel produces valid, watertight, outward-normal meshes for all primitives, openings, joints, and site features', () => {
    const model = makeFixtureBuildingModel();
    const tess = tessellateBuildingModel(model);
    const check = verifyTessellation(tess);

    assert.equal(check.ok, true, `verifyTessellation errors: ${check.errors.join('; ')}`);
    assert.equal(check.stats.degenerateTriangles, 0);
    assert.equal(check.stats.reversedNormals, 0);
    assert.equal(check.stats.nonUnitNormals, 0);
    assert.equal(check.stats.nonFiniteCount, 0);
    assert.equal(check.stats.withinBudget, true);

    // All 8 joints built
    assert.equal(tess.stats.jointsBuilt, 8);

    // Key architectural materials emitted
    for (const mat of [
        'limestone_ashlar',
        'limestone_honed',
        'timber_soffit',
        'timber_endgrain',
        'bronze_patinated',
        'glazing_clear',
        'court_gravel',
        'court_earth',
        'foliage',
    ]) {
        assert.ok(tess.buffers[mat] instanceof Float32Array && tess.buffers[mat].length > 0, `Expected geometry for material ${mat}`);
    }

    // Mesh groups cover elements, openings, and joints with valid bounds
    assert.ok(tess.meshGroups.length >= 20);
    const groupIds = new Set(tess.meshGroups.map((g) => g.elementId));
    assert.ok(groupIds.has('el-wall-south-carved'));
    assert.ok(groupIds.has('op-bay-a-glazed'));
    assert.ok(groupIds.has('op-bay-b-sealed'));
    assert.ok(groupIds.has('jt-01-threshold'));
    assert.ok(groupIds.has('jt-05-handrail'));
    assert.ok(groupIds.has('jt-08-knifeplate'));
    assert.ok(groupIds.has('tree-court-1'));

    // Structural members schedule populated for piers/columns
    assert.ok(tess.members.some((m) => m.id === 'el-pier-baffle'));
    assert.ok(tess.members.some((m) => m.id === 'el-col-cyl'));

    // Legacy buffer mapping merges cleanly without losing triangles
    const legacy = mapBuffersToLegacy(tess.buffers);
    const legacyTris = Object.values(legacy).reduce((s, a) => s + a.length / 9, 0);
    assert.equal(legacyTris, tess.stats.totalTriangles);
    assert.ok(legacy.stone && legacy.bronzeLeaf && legacy.glass && legacy.cedar);
});

test('real-world metre-scaled UVs align to stone courses and timber member axes', () => {
    const model = {
        elements: [
            {
                id: 'wall-ns',
                roomId: 'r1',
                kind: 'wall',
                material: 'limestone_ashlar',
                solid: { shape: 'box', origin: [0, 0, 0], size: [6.0, 3.0, 0.45] },
            },
            {
                id: 'beam-ew',
                roomId: 'r1',
                kind: 'beam',
                material: 'timber_soffit',
                solid: { shape: 'box', origin: [0, 3.0, 0], size: [8.0, 0.3, 0.25] },
            },
        ],
    };
    const tess = tessellateBuildingModel(model, { quality: 'low' });
    const wallUV = tess.uvs.limestone_ashlar;
    let minU = Infinity, maxU = -Infinity, minV = Infinity, maxV = -Infinity;
    for (let i = 0; i < wallUV.length; i += 2) {
        minU = Math.min(minU, wallUV[i]);
        maxU = Math.max(maxU, wallUV[i]);
        minV = Math.min(minV, wallUV[i + 1]);
        maxV = Math.max(maxV, wallUV[i + 1]);
    }
    // 6.0 m wide wall has U span of 6.0 m; 3.0 m tall has V span >= 3.0 m
    assert.ok(Math.abs(maxU - minU - 6.0) < 1e-3, `Expected wall U span 6.0 m, got ${maxU - minU}`);
    assert.ok(maxV - minV >= 2.99, `Expected wall V span >= 3.0 m, got ${maxV - minV}`);

    // Timber beam 8.0 m long along X has U span of 8.0 m (grain along member axis)
    const beamUV = tess.uvs.timber_soffit;
    let bMinU = Infinity, bMaxU = -Infinity;
    for (let i = 0; i < beamUV.length; i += 2) {
        bMinU = Math.min(bMinU, beamUV[i]);
        bMaxU = Math.max(bMaxU, beamUV[i]);
    }
    assert.ok(Math.abs(bMaxU - bMinU - 8.0) < 1e-3, `Expected beam grain U span 8.0 m, got ${bMaxU - bMinU}`);
});

test('clayMode maps all opaque architectural surfaces to plain_plaster while preserving glazing and exact bounds', () => {
    const model = makeFixtureBuildingModel();
    const arch = tessellateBuildingModel(model, { clayMode: false });
    const clay = tessellateBuildingModel(model, { clayMode: true });
    const clayNoGlass = tessellateBuildingModel(model, { clayMode: true, omitGlazingInClay: true });

    const check = verifyTessellation(clay);
    assert.equal(check.ok, true, `Clay verifyTessellation errors: ${check.errors.join('; ')}`);

    const clayKeys = Object.keys(clay.buffers).sort();
    assert.deepEqual(clayKeys, ['glazing_clear', 'plain_plaster']);
    assert.deepEqual(Object.keys(clayNoGlass.buffers), ['plain_plaster']);

    // Identical outer silhouette bounds
    for (let i = 0; i < 3; i++) {
        assert.ok(Math.abs(arch.bounds.min[i] - clay.bounds.min[i]) < 1e-4);
        assert.ok(Math.abs(arch.bounds.max[i] - clay.bounds.max[i]) < 1e-4);
    }
    assert.equal(arch.stats.totalTriangles, clay.stats.totalTriangles);
});

test('quality tiers (low, default, high) preserve exact silhouette bounds while scaling detail density', () => {
    const model = makeFixtureBuildingModel();
    const low = tessellateBuildingModel(model, { quality: 'low' });
    const def = tessellateBuildingModel(model, { quality: 'default' });
    const high = tessellateBuildingModel(model, { quality: 'high' });

    for (const res of [low, def, high]) {
        const check = verifyTessellation(res);
        assert.equal(check.ok, true, `Quality ${res.stats.quality} failed: ${check.errors.join('; ')}`);
    }

    assert.ok(low.stats.totalTriangles < def.stats.totalTriangles, 'low should have fewer triangles than default');
    assert.ok(def.stats.totalTriangles <= high.stats.totalTriangles, 'default should have <= triangles than high');

    // Exact outer bounds preserved across all quality tiers
    for (let i = 0; i < 3; i++) {
        assert.ok(Math.abs(low.bounds.min[i] - def.bounds.min[i]) < 1e-3);
        assert.ok(Math.abs(low.bounds.max[i] - def.bounds.max[i]) < 1e-3);
        assert.ok(Math.abs(high.bounds.min[i] - def.bounds.min[i]) < 1e-3);
        assert.ok(Math.abs(high.bounds.max[i] - def.bounds.max[i]) < 1e-3);
    }
});

test('verifyTessellation catches degenerate triangles, NaN vertices, and reversed normals', () => {
    const bad = {
        buffers: {
            limestone_ashlar: new Float32Array([
                0, 0, 0, 1, 0, 0, 0, 1, 0, // +Z geometric normal
                0, 0, 0, 0, 0, 0, 1, 0, 0, // degenerate area 0
            ]),
        },
        normals: {
            limestone_ashlar: new Float32Array([
                0, 0, -1, 0, 0, -1, 0, 0, -1, // reversed normal!
                0, 1, 0, 0, 1, 0, 0, 1, 0,
            ]),
        },
        uvs: {
            limestone_ashlar: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 1, 0]),
        },
        bounds: { min: [0, 0, 0], max: [1, 1, 0], size: [1, 1, 0] },
    };
    const res = verifyTessellation(bad);
    assert.equal(res.ok, false);
    assert.ok(res.stats.degenerateTriangles >= 1);
    assert.ok(res.stats.reversedNormals >= 1);
});

test('T-01/T-05/T-06: open doorways have no mullions/glazing, J-01 spawns no vertical poles, trees are organic faceted foliage, and tessellation is deterministic', () => {
    const model = makeFixtureBuildingModel();
    // Simulate proposals.mjs J-01 passing bar depth (120 mm) as width
    model.joints[0].dimensionsMm = { width: 120, proudHeight: 15 };
    const tessA = tessellateBuildingModel(model);
    const tessB = tessellateBuildingModel(model);

    // Deterministic mesh parity (WorldView === Building.glb)
    assert.equal(tessA.stats.totalTriangles, tessB.stats.totalTriangles);
    assert.deepEqual(Object.keys(tessA.buffers), Object.keys(tessB.buffers));
    for (const k of Object.keys(tessA.buffers)) {
        assert.deepEqual(tessA.buffers[k], tessB.buffers[k]);
    }

    // Open doorway op-entry-door must have ZERO glazing groups
    const doorGroups = tessA.meshGroups.filter((g) => g.elementId === 'op-entry-door');
    assert.ok(doorGroups.length > 0);
    assert.equal(doorGroups.some((g) => g.material === 'glazing_clear'), false);

    // J-01 threshold bar must remain low (< 0.20 m tall), never spawning 2.45 m vertical rods
    const j01Groups = tessA.meshGroups.filter((g) => g.elementId === 'jt-01-threshold');
    assert.ok(j01Groups.length > 0);
    for (const g of j01Groups) {
        assert.ok(g.bounds.max[1] < 0.2, `J-01 threshold should stay low (< 0.20 m), got maxY=${g.bounds.max[1]}`);
    }

    // Courtyard tree canopy must be sculptural faceted foliage (>= 60 tris, never a 12-tri cube)
    const treeFoliage = tessA.meshGroups.filter(
        (g) => g.elementId === 'tree-court-1' && g.material === 'foliage',
    );
    assert.ok(treeFoliage.length > 0);
    const canopyTris = treeFoliage.reduce((s, g) => s + g.triCount, 0);
    assert.ok(canopyTris >= 60, `Expected sculptural faceted tree canopy (>= 60 tris), got ${canopyTris}`);
});

const here = path.dirname(fileURLToPath(import.meta.url));
const proposalsPath = path.resolve(here, '../maker/proposals.mjs');

test('live proposals.mjs integration (when available)', async (t) => {
    if (!existsSync(proposalsPath)) {
        t.skip('live/maker/proposals.mjs not yet present');
        return;
    }
    const { PROPOSAL_IDS, generateBuildingModel } = await import('../maker/proposals.mjs');
    const { defaultRecipe } = await import('../maker/schema.mjs');
    const { analyzeEvents } = await import('../maker/analysis.mjs');
    const { demonstrationForces } = await import('../audio.mjs');

    const analysis = analyzeEvents(demonstrationForces());
    for (const proposalId of PROPOSAL_IDS) {
        const recipe = defaultRecipe(proposalId);
        const model = generateBuildingModel(analysis, recipe, null);
        const tess = tessellateBuildingModel(model);
        const check = verifyTessellation(tess);
        assert.equal(check.ok, true, `${proposalId} tessellation failed: ${check.errors.join('; ')}`);
        assert.equal(check.stats.withinBudget, true, `${proposalId} exceeded triangle budget: ${check.stats.totalTriangles}`);
        assert.ok(tess.stats.totalTriangles > 100, `${proposalId} emitted too few triangles`);
        for (let i = 0; i < 3; i++) {
            assert.ok(Math.abs(tess.bounds.min[i] - model.bounds.low[i]) < 0.005, `${proposalId} min[${i}] mismatch`);
            assert.ok(Math.abs(tess.bounds.max[i] - model.bounds.high[i]) < 0.005, `${proposalId} max[${i}] mismatch`);
        }
    }
});
