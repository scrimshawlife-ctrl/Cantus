import test from 'node:test';
import assert from 'node:assert/strict';

import { demonstrationForces } from '../audio.mjs';
import { analyzeEvents } from '../maker/analysis.mjs';
import {
    PRECEDENT_IDS,
    SCHEMA_V2,
    defaultRecipe,
    normalizeProposalId,
    validateBuildingModel,
    createDesignRevision,
} from '../maker/schema.mjs';
import { PROPOSAL_IDS, generateBuildingModel } from '../maker/proposals.mjs';
import { tessellateBuildingModel, verifyTessellation } from '../maker/craft.mjs';
import { createWorldView } from '../maker/world-view.mjs';
import { packLightmapUVs } from '../maker/hybrid-light.mjs';
import { getEntrancePose, isPositionValid, evaluateFloorElevation } from '../maker/walker.mjs';
import { evaluateRoomAcoustics, synthesizeRoomIR } from '../maker/acoustics.mjs';
import { buildModelGLB, parseGLBBounds, buildModelDrawings } from '../maker/exchange.mjs';
import { defaults as plateDefaults } from '../maker/plate.mjs';

const UNIFIED_BRIDGED_IDS = ['cymatic-hall', ...PRECEDENT_IDS];

function getBwv846Analysis() {
    const events = demonstrationForces();
    const duration = Math.max(...events.map((e) => e.end));
    return analyzeEvents(events, duration, { kind: 'BWV 846', info: 'Bach BWV 846' });
}

function makeMinimalMeshModel(solid) {
    return {
        schema: SCHEMA_V2,
        revisionId: 'mdl-mesh-fixture',
        proposalId: 'cymatic-hall',
        title: 'Mesh Fixture',
        units: {
            length: 'm',
            axes: { east: '+X', up: '+Y', north: '-Z' },
            handedness: 'right',
        },
        bounds: { low: [0, 0, 0], high: [4, 3, 4], size: [4, 3, 4] },
        rooms: [
            {
                id: 'rm-1',
                name: 'Chamber',
                kind: 'interior',
                polygonXZ: [[0, 0], [4, 0], [4, 4], [0, 4]],
                floorY: 0,
                ceilingY: 3,
                clearVolumeM3: 48,
            },
        ],
        elements: [
            {
                id: 'el-mesh-1',
                roomId: 'rm-1',
                kind: 'roof',
                material: 'limestone_ashlar',
                solid,
                bounds: { low: [0, 0, 0], high: [4, 3, 4] },
                structuralRole: 'primary-bearing',
                acousticRole: 'roof',
                collision: false,
            },
        ],
        openings: [],
        joints: [],
        circulation: {
            eyeHeight: 1.6,
            floors: [
                {
                    id: 'fl-1',
                    roomId: 'rm-1',
                    polygon: [[0, 0], [4, 0], [4, 4], [0, 4]],
                    polygonXZ: [[0, 0], [4, 0], [4, 4], [0, 4]],
                    bounds: [0, 4, 0, 4],
                    elevation: 0,
                    elevationFn: { kind: 'flat', y: 0 },
                    connects: [],
                    clearHeight: 3,
                    walkable: true,
                },
            ],
            obstacles: [],
            waypoints: [{ id: 'wp-1', x: 2, y: 1.6, z: 2, roomId: 'rm-1' }],
            routes: [{ id: 'rt-1', kind: 'primary', name: 'Walk', waypointIds: ['wp-1'] }],
        },
        cameras: [{ id: 'cam-1', position: [2, 1.6, 2], lookAt: [2, 1.6, 0], yaw: 0, pitch: 0 }],
        acoustics: {
            cells: [{ id: 'c-1', roomId: 'rm-1', name: 'Chamber', volumeM3: 48, boundsXZ: [0, 4, 0, 4], floorY: 0, ceilingY: 3 }],
            portals: [],
            faces: [],
            sourceDefault: [1, 1.5, 1],
            listenerDefault: [3, 1.6, 3],
        },
        provenance: [],
    };
}

test('schema.mjs & craft.mjs: solid.shape === "mesh" validates, tessellates indexed & non-indexed meshes, preserves clayMode, and packs non-overlapping uv1 charts', () => {
    // 1. Non-indexed curved vault patch + indexed pyramid mesh
    const nonIndexed = {
        shape: 'mesh',
        positions: [
            0, 0, 0, 4, 0, 0, 4, 0, 4,
            0, 0, 0, 4, 0, 4, 0, 0, 4,
            0, 3, 0, 4, 3, 4, 4, 3, 0,
        ],
    };
    const vOk = validateBuildingModel(makeMinimalMeshModel(nonIndexed));
    assert.equal(vOk.ok, true, `Valid non-indexed mesh failed: ${JSON.stringify(vOk.errors)}`);

    const indexed = {
        shape: 'mesh',
        positions: [
            0, 0, 0,
            4, 0, 0,
            4, 0, 4,
            0, 0, 4,
            2, 3, 2,
        ],
        normals: [
            0, 1, 0,
            0, 1, 0,
            0, 1, 0,
            0, 1, 0,
            0, 1, 0,
        ],
        indices: [
            0, 2, 1,
            0, 3, 2,
            0, 1, 4,
            1, 2, 4,
            2, 3, 4,
            3, 0, 4,
        ],
    };
    const modelIndexed = makeMinimalMeshModel(indexed);
    // Add a second distinct mesh element on timber_soffit to test multi-element uv1 isolation
    modelIndexed.elements.push({
        id: 'el-mesh-2',
        roomId: 'rm-1',
        kind: 'wall',
        material: 'timber_soffit',
        solid: {
            shape: 'mesh',
            positions: [0, 0, 0, 0, 3, 0, 0, 3, 4, 0, 0, 0, 0, 3, 4, 0, 0, 4],
        },
        bounds: { low: [0, 0, 0], high: [0, 3, 4] },
        structuralRole: 'enclosure',
        acousticRole: 'wall',
        collision: false,
    });
    assert.equal(validateBuildingModel(modelIndexed).ok, true);

    // Invalid mesh rejections
    assert.equal(
        validateBuildingModel(makeMinimalMeshModel({ shape: 'mesh', positions: [0, 0, 0, 1, 0, 0] })).ok,
        false,
        'Should reject non-indexed mesh with < 9 positions',
    );
    assert.equal(
        validateBuildingModel(makeMinimalMeshModel({ shape: 'mesh', positions: [0, 0, 0, 1, 0, 0, 0, 1, 0], indices: [0, 1, 9] })).ok,
        false,
        'Should reject out-of-range mesh index',
    );
    assert.equal(
        validateBuildingModel(makeMinimalMeshModel({ shape: 'mesh', positions: [0, 0, 0, 1, 0, 0, 0, 1, 0], normals: [0, 1, 0] })).ok,
        false,
        'Should reject mismatched mesh normals length',
    );
    assert.equal(
        validateBuildingModel(makeMinimalMeshModel({ shape: 'mesh', positions: [0, NaN, 0, 1, 0, 0, 0, 1, 0] })).ok,
        false,
        'Should reject non-finite mesh coordinates',
    );

    // Tessellation, verifyTessellation, clayMode parity, and uv1 zero-overlap packing
    const tess = tessellateBuildingModel(modelIndexed);
    const check = verifyTessellation(tess);
    assert.equal(check.ok, true, `Mesh verifyTessellation failed: ${check.errors.join('; ')}`);
    assert.equal(tess.stats.totalTriangles, 8, 'Expected 6 indexed + 2 non-indexed triangles');
    assert.ok(tess.meshGroups.some((g) => g.elementId === 'el-mesh-1' && g.triCount === 6));
    assert.ok(tess.meshGroups.some((g) => g.elementId === 'el-mesh-2' && g.triCount === 2));

    const clay = tessellateBuildingModel(modelIndexed, { clayMode: true });
    assert.equal(clay.stats.totalTriangles, tess.stats.totalTriangles, 'clayMode must preserve exact mesh triangle count');
    assert.deepEqual(Object.keys(clay.buffers), ['plain_plaster']);

    const view = createWorldView(null, { quality: 'default', useTextures: false });
    try {
        view.setModel(modelIndexed, { tess });
        const metrics = view.renderFrame();
        assert.equal(metrics.triangles, tess.stats.totalTriangles);

        const packed = packLightmapUVs(view._buildingMeshes, 512);
        assert.ok(packed.charts.length >= 2, 'Should produce isolated per-element lightmap charts');
        const rects = [];
        for (const chart of packed.charts) {
            for (const other of rects) {
                const overlap =
                    chart.px < other.px + other.pw &&
                    chart.px + chart.pw > other.px &&
                    chart.py < other.py + other.ph &&
                    chart.py + chart.ph > other.py;
                assert.equal(overlap, false, 'Packed uv1 lightmap charts for mesh elements must not overlap');
            }
            rects.push(chart);
        }
        for (const mesh of view._buildingMeshes) {
            const uv1 = mesh.geometry.getAttribute('uv1');
            assert.ok(uv1, `${mesh.name} missing uv1 attribute`);
            assert.equal(uv1.count, mesh.geometry.getAttribute('position').count);
            for (let i = 0; i < uv1.count; i++) {
                assert.ok(uv1.getX(i) >= 0 && uv1.getX(i) <= 1);
                assert.ok(uv1.getY(i) >= 0 && uv1.getY(i) <= 1);
            }
        }
    } finally {
        view.dispose();
    }
});

test('proposals.mjs exposes all 17 unified Create proposals and normalizes legacy "hall" alias', () => {
    assert.equal(PROPOSAL_IDS.length, 17);
    assert.equal(normalizeProposalId('hall'), 'cymatic-hall');
    for (const id of ['returning-court', 'branching-hall', 'excavated-terrace', 'adaptive-grammar', ...UNIFIED_BRIDGED_IDS]) {
        assert.ok(PROPOSAL_IDS.includes(id), `PROPOSAL_IDS missing ${id}`);
    }
    const an = getBwv846Analysis();
    const fromAlias = generateBuildingModel(an, { ...defaultRecipe('hall'), proposalId: 'hall' }, plateDefaults);
    const fromCanonical = generateBuildingModel(an, defaultRecipe('cymatic-hall'), plateDefaults);
    assert.equal(fromAlias.proposalId, 'cymatic-hall');
    assert.equal(fromAlias.revisionId, fromCanonical.revisionId);
});

test('All 13 unified proposals (cymatic-hall + 12 Adapted Precedents) validate, walk in WorldView, compute acoustic IR, and export GLB/DXF/SVG cleanly', () => {
    const analysis = getBwv846Analysis();
    const view = createWorldView(null, { quality: 'low', useTextures: false });

    try {
        for (const pid of UNIFIED_BRIDGED_IDS) {
            const recipe = defaultRecipe(pid);
            const model = generateBuildingModel(analysis, recipe, plateDefaults);

            // 1. Schema validation & immutable revision round-trip
            const v = validateBuildingModel(model);
            assert.equal(v.ok, true, `${pid} failed validateBuildingModel: ${JSON.stringify(v.errors)}`);
            assert.equal(v.errors.length, 0);
            assert.equal(v.stats.floorComponents, 1, `${pid} must have 1 connected walkable floor component`);
            assert.ok(model.elements.some((e) => e.solid?.shape === 'mesh'), `${pid} should emit shape: 'mesh' elements`);

            const rev = createDesignRevision({ analysis, recipe, plate: plateDefaults, model });
            assert.ok(rev.revisionId.startsWith('rev-'));

            // 2. Walkable entrance & camera start strictly inside floor bounds and unobstructed
            const entrance = getEntrancePose(model);
            const entCheck = isPositionValid(model, entrance.x, entrance.z, { refY: entrance.floorY });
            assert.equal(entCheck.valid, true, `${pid} entrance invalid: ${entCheck.reason}`);
            assert.ok(model.cameras.length >= 1, `${pid} missing cameras`);
            const cam0 = model.cameras[0];
            const camCheck = isPositionValid(model, cam0.position[0], cam0.position[2]);
            assert.equal(camCheck.valid, true, `${pid} primary camera invalid: ${camCheck.reason}`);

            // 3. Tessellation, WorldView 1:1 triangle parity, clayMode parity, and non-overlapping uv1
            const tess = tessellateBuildingModel(model, { quality: 'default', clayMode: false });
            const tv = verifyTessellation(tess);
            assert.equal(tv.ok, true, `${pid} verifyTessellation failed: ${tv.errors.join('; ')}`);
            assert.ok(tess.stats.totalTriangles > 100, `${pid} expected > 100 triangles`);

            view.setModel(model, { tess });
            const mArch = view.renderFrame();
            assert.equal(mArch.triangles, tess.stats.totalTriangles, `${pid} WorldView triangle count must match tess 1:1`);
            assert.ok(mArch.drawCalls > 0, `${pid} must have non-empty WorldView draw calls`);
            assert.ok(mArch.lightmapCharts > 0, `${pid} must pack uv1 lightmap charts`);

            view.setClayMode(true);
            const mClay = view.renderFrame();
            assert.equal(mClay.triangles, tess.stats.totalTriangles, `${pid} clayMode must preserve triangle count`);
            view.setClayMode(false);

            // 4. Coupled room acoustics & live spatial IR
            const ac = evaluateRoomAcoustics(model);
            assert.equal(ac.passiveEnergyConserved, true, `${pid} passive energy conservation failed`);
            assert.ok(Number.isFinite(ac.metrics.t30Sec) && ac.metrics.t30Sec > 0, `${pid} T30 must be finite > 0, got ${ac.metrics.t30Sec}`);
            assert.ok(Number.isFinite(ac.metrics.earlyToLateDb), `${pid} C80 (earlyToLateDb) must be finite, got ${ac.metrics.earlyToLateDb}`);
            const ir = synthesizeRoomIR(ac, 16000);
            assert.ok(ir.left.length > 0 && ir.right.length === ir.left.length, `${pid} IR channels empty`);
            assert.ok(ir.left.every(Number.isFinite) && ir.right.every(Number.isFinite), `${pid} IR has non-finite samples`);
            const peak = ir.left.reduce((m, x) => Math.max(m, Math.abs(x)), 0);
            assert.ok(peak > 1e-4, `${pid} IR peak too quiet (${peak})`);

            // 5. Clean GLB, DXF, and Blueprint SVG exports
            const glb = buildModelGLB(model, tess);
            const parsed = parseGLBBounds(glb);
            assert.equal(parsed.triangleCount, tess.stats.totalTriangles, `${pid} GLB triangle mismatch`);
            for (let axis = 0; axis < 3; axis++) {
                assert.ok(Math.abs(parsed.bounds.low[axis] - tess.bounds.low[axis]) < 0.001, `${pid} GLB low[${axis}]`);
                assert.ok(Math.abs(parsed.bounds.high[axis] - tess.bounds.high[axis]) < 0.001, `${pid} GLB high[${axis}]`);
            }

            const drawings = buildModelDrawings(model, tess, analysis);
            for (const [label, dxfText] of [
                ['Plan.dxf', drawings.planDxf],
                ['Section-A.dxf', drawings.sectionADxf],
                ['Section-B.dxf', drawings.sectionBDxf],
                ['Developed-Section.dxf', drawings.developedSectionDxf],
            ]) {
                assert.ok(dxfText.includes('$INSUNITS'), `${pid} ${label} missing $INSUNITS`);
                assert.ok(!/NaN|Infinity/.test(dxfText), `${pid} ${label} contains NaN/Infinity`);
            }
            assert.ok(drawings.blueprintSvg.includes('594mm'), `${pid} Blueprint.svg missing A2 width`);
            assert.ok(!/NaN|Infinity|undefined/.test(drawings.blueprintSvg), `${pid} Blueprint.svg invalid tokens`);
        }
    } finally {
        view.dispose();
    }
});

test('Stepped and sloped heightfields (Epidaurus curved koilon & Hampi south steps) preserve vertical elevation tracking', () => {
    const analysis = getBwv846Analysis();

    const epi = generateBuildingModel(analysis, defaultRecipe('epidaurus'), plateDefaults);
    const koilon = epi.circulation.floors.find((f) => f.id === 'fl-koilon');
    assert.ok(koilon && koilon.elevationFn?.kind === 'radial', 'Epidaurus should use radial stepped heightfield');
    const yInner = evaluateFloorElevation(koilon, koilon.elevationFn.cx, koilon.elevationFn.cz - koilon.elevationFn.r0).y;
    const yOuter = evaluateFloorElevation(koilon, koilon.elevationFn.cx, koilon.elevationFn.cz - koilon.elevationFn.r1).y;
    assert.ok(yOuter > yInner + 1.0, `Epidaurus seating should rise outward (${yInner} -> ${yOuter})`);

    const hampi = generateBuildingModel(analysis, defaultRecipe('hampi'), plateDefaults);
    const steps = hampi.circulation.floors.find((f) => f.id === 'fl-steps-south');
    assert.ok(steps && steps.elevationFn?.kind === 'ramp', 'Hampi should include sloped/stepped south approach floor');
    const yTop = evaluateFloorElevation(steps, steps.elevationFn.x0, steps.elevationFn.z0).y;
    const yBot = evaluateFloorElevation(steps, steps.elevationFn.x1, steps.elevationFn.z1).y;
    assert.ok(yTop > yBot, `Hampi south steps should descend outward (${yTop} -> ${yBot})`);
});

test('building.mjs preserves spatial metadata (cells, ports, blocks, stations, faces, ground, worldRows) across all 13 families without altering legacy buffers', async () => {
    const { families, designDefaults, generate } = await import('../maker/building.mjs');
    const { response, laboratory } = await import('../maker/plate.mjs');
    const r = response(plateDefaults, laboratory(235));

    assert.equal(families.length, 13);
    for (const { id } of families) {
        const m = generate(r, { ...designDefaults, id });
        assert.ok(m.buffers && Object.keys(m.buffers).length > 0, `${id} missing buffers`);
        assert.equal(typeof m.ground, 'function', `${id} missing ground(x, z)`);
        assert.ok(Number.isFinite(m.ground(0, 0)), `${id} ground(0, 0) must be finite`);
        assert.ok(Array.isArray(m.faces) && m.faces.length > 0, `${id} missing transformed faces`);
        assert.ok(Array.isArray(m.blocks), `${id} missing transformed blocks`);
        if (id === 'hall') {
            assert.ok(Array.isArray(m.worldRows) && m.worldRows.length === designDefaults.bays + 1);
            assert.ok(Array.isArray(m.spaces) && m.spaces.length >= 1);
        } else {
            assert.ok(Array.isArray(m.cells) && m.cells.length >= 2, `${id} missing transformed cells`);
            assert.ok(Array.isArray(m.ports) && m.ports.length >= 1, `${id} missing transformed ports`);
            assert.ok(Array.isArray(m.stations) && m.stations.length === 3, `${id} missing transformed stations`);
        }
    }
});

test('Routing unification: designer.mjs and main.mjs route cymatic-hall & 12 precedents directly to WorldView while leaving Library/Studio intact', async () => {
    const { readFile } = await import('node:fs/promises');
    const path = await import('node:path');
    const { fileURLToPath } = await import('node:url');
    const here = path.dirname(fileURLToPath(import.meta.url));
    const designerSrc = await readFile(path.resolve(here, '../maker/designer.mjs'), 'utf8');
    const mainSrc = await readFile(path.resolve(here, '../main.mjs'), 'utf8');

    // designer.mjs action('walk') must normalize this.design.id instead of hardcoding returning-court
    const walkBlock = designerSrc.slice(designerSrc.indexOf("if (key === 'walk')"), designerSrc.indexOf("if (key === 'zoom')"));
    assert.ok(walkBlock.includes('normalizeProposalId(this.design.id)'), 'designer.mjs Walk must resolve selected design.id');
    assert.ok(!walkBlock.includes("defaultRecipe('returning-court'"), 'designer.mjs Walk must not silently substitute returning-court');

    // main.mjs onProposalChange must not redirect cymatic-hall or precedents to legacy studio.choose
    const propBlock = mainSrc.slice(mainSrc.indexOf('onProposalChange:'), mainSrc.indexOf('onRecipeChange:'));
    assert.ok(propBlock.includes('V2_PROPOSAL_IDS.includes(pid)'), 'main.mjs onProposalChange must check normalized pid in V2_PROPOSAL_IDS');
    assert.ok(!propBlock.includes('studio.choose'), 'main.mjs onProposalChange must not redirect precedents to legacy Studio');
    // Library route (onExploreLibrary) remains untouched
    assert.ok(mainSrc.includes('onExploreLibrary: () => {') && mainSrc.includes('studio?.activate();'));
});

