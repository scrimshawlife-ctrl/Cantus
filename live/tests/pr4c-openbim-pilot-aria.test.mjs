import assert from 'node:assert/strict';
import test from 'node:test';
import { unzipSync, strFromU8 } from 'three/addons/libs/fflate.module.js';

import { demonstrationForces } from '../audio.mjs';
import { analyzeEvents } from '../maker/analysis.mjs';
import { generateBuildingModel, returningCourtExampleRecipe } from '../maker/proposals.mjs';
import { tessellateBuildingModel } from '../maker/craft.mjs';
import {
    SCHEMA_V2,
    defaultRecipe,
    classifyProjectInput,
    migrateProject,
} from '../maker/schema.mjs';
import {
    buildModelGLB,
    parseGLBBounds,
    buildModelIFC,
    inspectIFC,
    deterministicIfcGuid,
    buildStudyModel,
    parseBinarySTL,
    buildModelExportPackage,
} from '../maker/exchange.mjs';
import {
    PILOT_SESSION_SCHEMA,
    isPilotMode,
    buildBlindPairs,
    createPilotSession,
    recordTask1Event,
    presentActivePair,
    recordTask2Answer,
    exportPilotSessionJSON,
} from '../maker/pilot.mjs';
import {
    formatRoomNarration,
    createAriaNarrator,
    createExperienceState,
    reduceExperienceState,
    renderHudHTML,
    renderViewLightingPanelHTML,
} from '../maker/experience.mjs';

function getBwv846Analysis() {
    const events = demonstrationForces();
    const duration = Math.max(...events.map((e) => e.end));
    return analyzeEvents(events, duration, { kind: 'BWV 846', name: 'BWV 846' });
}

function buildTestModel(proposalId, analysis) {
    const recipe =
        proposalId === 'returning-court'
            ? returningCourtExampleRecipe()
            : defaultRecipe(proposalId);
    const model = generateBuildingModel(analysis, recipe);
    const tess = tessellateBuildingModel(model);
    return { recipe, model, tess };
}

test('GLB embeds default semantic metadata in asset.extras.cantus and per-node extras', () => {
    const analysis = getBwv846Analysis();
    const { model, tess } = buildTestModel('returning-court', analysis);
    const firstRoomId = model.rooms[0].id;
    const glb = buildModelGLB(model, tess, {
        revisionId: 'rev-test-4c',
        daylightSummary: { [firstRoomId]: { meanDfPct: 68.4 } },
    });
    const parsed = parseGLBBounds(glb);

    assert.equal(parsed.triangleCount, tess.stats.totalTriangles);
    assert.equal(parsed.json.asset.version, '2.0');

    const cantus = parsed.json.asset.extras?.cantus;
    assert.ok(cantus, 'missing asset.extras.cantus');
    assert.equal(cantus.schema, SCHEMA_V2);
    assert.equal(cantus.revisionId, 'rev-test-4c');
    assert.equal(cantus.proposal, 'returning-court');
    assert.ok(Array.isArray(cantus.provenance) && cantus.provenance.length > 0, 'missing provenance[] summary');
    assert.ok(cantus.rooms && cantus.rooms[firstRoomId], 'missing per-room acoustic/daylight summary');
    assert.equal(cantus.rooms[firstRoomId].dfPct, 68.4);
    assert.ok(Number.isFinite(cantus.rooms[firstRoomId].t30Sec), 'expected finite room T30');
    assert.ok(Number.isFinite(cantus.rooms[firstRoomId].c80Db), 'expected finite room C80');

    // Per-node semantic extras
    const nodes = parsed.json.nodes || [];
    assert.ok(nodes.length >= 4);
    const limestone = nodes.find((n) => n.name === 'limestone_ashlar');
    assert.ok(limestone, 'missing limestone_ashlar node');
    assert.ok(Array.isArray(limestone.extras.elementIds) && limestone.extras.elementIds.length > 0);
    assert.ok(Array.isArray(limestone.extras.roomIds) && limestone.extras.roomIds.length > 0);
    assert.ok(Array.isArray(limestone.extras.acousticAlpha) && limestone.extras.acousticAlpha.length === 6);
    assert.ok(Number.isFinite(limestone.extras.scatter));
    assert.ok(Array.isArray(limestone.extras.provenance));
    assert.ok(limestone.extras.roomAcoustics && typeof limestone.extras.roomAcoustics === 'object');
});

test('IFC 4.3 writer produces valid STEP SPF with zero dangling refs across returning-court, adaptive-grammar, and cymatic-hall', () => {
    const analysis = getBwv846Analysis();
    const guidA = deterministicIfcGuid('cantus:test:1');
    const guidB = deterministicIfcGuid('cantus:test:1');
    const guidC = deterministicIfcGuid('cantus:test:2');
    assert.equal(guidA, guidB, 'IFC GUID must be deterministic');
    assert.notEqual(guidA, guidC);
    assert.equal(guidA.length, 22);
    assert.match(guidA, /^[0-9A-Za-z_$]{22}$/);

    for (const pid of ['returning-court', 'adaptive-grammar', 'cymatic-hall']) {
        const { model, tess } = buildTestModel(pid, analysis);
        const ifc = buildModelIFC(model, tess, { revisionId: `rev-${pid}` });
        const report = inspectIFC(ifc);

        assert.equal(report.ok, true, `${pid} IFC failed: dup=${report.duplicateIds}, dangling=${report.danglingRefs.slice(0, 5)}`);
        assert.equal(report.hasHeader, true);
        assert.equal(report.hasData, true);
        assert.equal(report.hasFooter, true);
        assert.equal(report.duplicateIds.length, 0);
        assert.equal(report.danglingRefs.length, 0);
        assert.ok(report.counts.IFCPROJECT === 1, `${pid}: expected 1 IfcProject`);
        assert.ok(report.counts.IFCSITE === 1, `${pid}: expected 1 IfcSite`);
        assert.ok(report.counts.IFCBUILDING === 1, `${pid}: expected 1 IfcBuilding`);
        assert.ok(report.counts.IFCBUILDINGSTOREY >= 1, `${pid}: expected >= 1 IfcBuildingStorey`);
        assert.ok(report.counts.IFCSPACE >= 1, `${pid}: expected >= 1 IfcSpace`);
        assert.ok(report.counts.IFCWALL >= 1, `${pid}: expected >= 1 IfcWall`);
        assert.ok(ifc.includes('Pset_CantusMusicalProvenance'), `${pid}: missing Pset_CantusMusicalProvenance`);
        assert.ok(ifc.includes('Pset_CantusAcoustics'), `${pid}: missing Pset_CantusAcoustics`);

        if (pid === 'cymatic-hall') {
            assert.ok(report.counts.IFCTRIANGULATEDFACESET >= 1, 'cymatic-hall must emit IfcTriangulatedFaceSet for shape:mesh');
        } else {
            assert.ok(report.counts.IFCEXTRUDEDAREASOLID >= 1, `${pid}: expected IfcExtrudedAreaSolid`);
        }
    }
});

test('Physical study model exports watertight 3MF/STL and 600x300 mm laser SVG at 1:100 and 1:200', () => {
    const analysis = getBwv846Analysis();

    for (const pid of ['returning-court', 'adaptive-grammar', 'cymatic-hall']) {
        const { model, tess } = buildTestModel(pid, analysis);
        for (const scale of /** @type {const} */ ([100, 200])) {
            const sm = buildStudyModel(model, tess, { scale });

            assert.equal(sm.scale, scale);
            assert.ok(sm.stats.minScaledWallMm >= 1.2, `${pid} 1:${scale}: min wall ${sm.stats.minScaledWallMm} < 1.2 mm`);
            assert.ok(sm.stats.baseplateThicknessMm >= 2.4, `${pid} 1:${scale}: baseplate too thin`);

            const bodyParsed = parseBinarySTL(sm.bodyStl);
            assert.ok(bodyParsed.triangleCount > 12, `${pid} 1:${scale}: body STL too sparse`);
            assert.equal(bodyParsed.nanCount, 0, `${pid} 1:${scale}: NaN in body STL`);
            assert.equal(bodyParsed.degenerateCount, 0, `${pid} 1:${scale}: degenerate tri in body STL`);
            assert.ok(bodyParsed.signedVolumeMm3 > 0, `${pid} 1:${scale}: body signed volume must be positive`);

            const roofParsed = parseBinarySTL(sm.roofLidStl);
            assert.ok(roofParsed.triangleCount > 0, `${pid} 1:${scale}: roof lid STL empty`);
            assert.equal(roofParsed.nanCount, 0, `${pid} 1:${scale}: NaN in roof lid STL`);
            assert.equal(roofParsed.degenerateCount, 0, `${pid} 1:${scale}: degenerate tri in roof lid STL`);
            assert.ok(roofParsed.signedVolumeMm3 > 0, `${pid} 1:${scale}: roof lid signed volume must be positive`);

            // Verify valid .3mf OPC ZIP archive
            const unzipped = unzipSync(sm.threeMfBytes);
            assert.ok(unzipped['[Content_Types].xml'], `${pid} 1:${scale}: 3MF missing [Content_Types].xml`);
            assert.ok(unzipped['_rels/.rels'], `${pid} 1:${scale}: 3MF missing _rels/.rels`);
            assert.ok(unzipped['3D/3dmodel.model'], `${pid} 1:${scale}: 3MF missing 3D/3dmodel.model`);
            const modelXml = strFromU8(unzipped['3D/3dmodel.model']);
            assert.ok(modelXml.includes('unit="millimeter"'));
            assert.ok(modelXml.includes('name="body-and-baseplate"'));
            assert.ok(modelXml.includes('name="roof-lid"'));

            // Verify laser-cut SVG sheet bounds and red/blue hairlines
            assert.ok(sm.laserSvg.includes('width="600mm"'), `${pid} 1:${scale}: SVG width must be 600mm`);
            assert.ok(sm.laserSvg.includes('height="300mm"'), `${pid} 1:${scale}: SVG height must be 300mm`);
            assert.ok(sm.laserSvg.includes('viewBox="0 0 600 300"'));
            assert.ok(sm.laserSvg.includes('stroke="#ff0000"'));
            assert.ok(sm.laserSvg.includes('stroke="#0000ff"'));
            assert.ok(sm.laserSvg.includes('stroke-width="0.1mm"'));
        }
    }
});

test('Save ZIP excludes IFC and study model by default and includes them when opted in', () => {
    const analysis = getBwv846Analysis();
    const { recipe, model, tess } = buildTestModel('returning-court', analysis);

    const defaultPkg = buildModelExportPackage({ model, analysis, recipe }, tess);
    const defaultNames = Object.keys(defaultPkg.files);
    assert.ok(!defaultNames.includes('Building.ifc'), 'default ZIP must exclude Building.ifc');
    assert.ok(!defaultNames.some((n) => n.endsWith('.3mf') || n.endsWith('.stl')), 'default ZIP must exclude 3MF/STL');

    const optedPkg = buildModelExportPackage({ model, analysis, recipe }, tess, {
        includeIfc: true,
        includeStudyModel: true,
        studyModelScale: 200,
    });
    const optedNames = Object.keys(optedPkg.files);
    assert.ok(optedNames.includes('Building.ifc'), 'opted-in ZIP must include Building.ifc');
    assert.ok(optedNames.includes('Study-Model-1-200.3mf'));
    assert.ok(optedNames.includes('Study-Model-1-200-Body.stl'));
    assert.ok(optedNames.includes('Study-Model-1-200-Roof-Lid.stl'));
    assert.ok(optedNames.includes('Study-Model-1-200-Laser.svg'));
    assert.equal(inspectIFC(strFromU8(optedPkg.files['Building.ifc'])).ok, true);

    // Still round-trips cleanly through schema.mjs
    const classified = classifyProjectInput(optedPkg.zipBytes, 'OptedIn.zip');
    assert.equal(classified.kind, 'zip-project');
    const migrated = migrateProject(optedPkg.zipBytes, 'OptedIn.zip');
    assert.equal(migrated.ok, true);
    assert.equal(migrated.project.revisionId, optedPkg.revision.revisionId);
});

test('Offline ?pilot harness creates deterministic 5-pair blind A/B study and exports local JSON', () => {
    assert.equal(isPilotMode('?pilot'), true);
    assert.equal(isPilotMode('?pilot=1'), true);
    assert.equal(isPilotMode('?studies=1'), false);
    assert.equal(isPilotMode(''), false);

    const pairsA = buildBlindPairs(12345);
    const pairsB = buildBlindPairs(12345);
    const pairsC = buildBlindPairs(99999);
    assert.equal(pairsA.length, 5);
    assert.deepEqual(pairsA, pairsB, 'pairs must be deterministic for a seed');
    assert.notDeepEqual(
        pairsA.map((p) => p.pairId + p.correctSide),
        pairsC.map((p) => p.pairId + p.correctSide),
    );

    let session = createPilotSession({ seed: 12345, nowMs: 1000, sessionId: 'pilot-test0001' });
    session = recordTask1Event(session, 'music-upload', 6500);
    session = recordTask1Event(session, 'walk-start', 15000);
    session = recordTask1Event(session, 'rule-toggle', 29000);
    assert.equal(session.task1.timeToUploadMs, 5500);
    assert.equal(session.task1.timeToWalkMs, 14000);
    assert.equal(session.task1.timeToRuleToggleMs, 28000);
    assert.equal(session.task1.completedFirstMinute, true);

    for (let i = 0; i < 5; i++) {
        session = presentActivePair(session, 30000 + i * 5000);
        const side = i < 4 ? session.task2.pairs[i].correctSide : (session.task2.pairs[i].correctSide === 'A' ? 'B' : 'A');
        session = recordTask2Answer(session, i, side, 32000 + i * 5000);
    }
    assert.equal(session.task2.completed, true);
    assert.equal(session.task2.correctCount, 4);
    assert.equal(session.task2.accuracy, 0.8);

    const jsonText = exportPilotSessionJSON(session);
    const exported = JSON.parse(jsonText);
    assert.equal(exported.schema, PILOT_SESSION_SCHEMA);
    assert.equal(exported.sessionId, 'pilot-test0001');
    assert.equal(exported.offline, true);
    assert.equal(exported.networkCalls, 0);
    assert.equal(exported.task2.responses.length, 5);
    assert.equal(exported.task2.correctCount, 4);
});

test('ARIA spatial narration announces room crossings deterministically without frame spam and respects mute', () => {
    const analysis = getBwv846Analysis();
    const { model } = buildTestModel('returning-court', analysis);
    const roomA = model.rooms[0];
    const roomB = model.rooms[1];

    const line = formatRoomNarration(model, roomA.id, {
        metrics: { t30Sec: 1.24 },
        daylight: { [roomA.id]: { meanDfPct: 68 } },
        lighting: 'overcast-sky',
    });
    assert.ok(line.includes(`Entering ${roomA.name}`));
    assert.ok(line.includes('T30 1.24 s'));
    assert.ok(line.includes('DF 68%'));
    assert.ok(line.includes('overcast'));

    const narrator = createAriaNarrator({ debounceMs: 250 });
    const first = narrator.update({ model, roomId: roomA.id, metrics: { t30Sec: 1.24 }, nowMs: 1000 });
    assert.equal(first.announced, true);
    // Same room repeated frames -> NEVER spams
    assert.equal(narrator.update({ model, roomId: roomA.id, nowMs: 1016 }).announced, false);
    assert.equal(narrator.update({ model, roomId: roomA.id, nowMs: 2000 }).announced, false);
    // Rapid crossing inside debounce window -> suppressed
    assert.equal(narrator.update({ model, roomId: roomB.id, nowMs: 1050 }).announced, false);
    // Crossing after debounce window -> announced
    const second = narrator.update({ model, roomId: roomB.id, metrics: { t30Sec: 1.62 }, nowMs: 2500 });
    assert.equal(second.announced, true);
    assert.ok(second.text.includes(`Entering ${roomB.name}`));
    assert.equal(narrator.getHistory().length, 2);

    // Mute silences announcements
    narrator.setMuted(true);
    assert.equal(narrator.isMuted(), true);
    assert.equal(narrator.update({ model, roomId: roomA.id, nowMs: 5000 }).announced, false);

    // UI render checks for opt-in export controls & ARIA toggle
    let state = createExperienceState({ model, analysis });
    const hud = renderHudHTML(state, []);
    assert.ok(hud.includes('data-cx-export="includeIfc"'));
    assert.ok(hud.includes('data-cx-export="includeStudyModel"'));
    assert.ok(hud.includes('data-cx-export="studyModelScale"'));
    state = reduceExperienceState(state, { type: 'SET_EXPORT_OPTS', patch: { includeIfc: true, studyModelScale: 200 } });
    assert.equal(state.exportOpts.includeIfc, true);
    assert.equal(state.exportOpts.studyModelScale, 200);

    const viewPanel = renderViewLightingPanelHTML(state);
    assert.ok(viewPanel.includes('data-cx-check="aria-narration"'));
    assert.ok(viewPanel.includes('Room Narration (ARIA)'));
});
