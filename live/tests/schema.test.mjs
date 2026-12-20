import test from 'node:test';
import assert from 'node:assert/strict';
import { zipSync, strToU8 } from 'three/addons/libs/fflate.module.js';
import {
    SCHEMA_V2,
    ANALYSIS_SCHEMA,
    LEGACY_SCHEMAS,
    PROPOSAL_IDS,
    PRECEDENT_IDS,
    RULE_KEYS,
    CANONICAL_UNITS,
    contentHash,
    defaultRecipe,
    validateRecipe,
    addCuratorOverride,
    removeCuratorOverride,
    validateMusicalAnalysis,
    validateBuildingModel,
    createDesignRevision,
    createRevisionTracker,
    inspectProjectZip,
    classifyProjectInput,
    migrateProject,
} from '../maker/schema.mjs';

function makeValidAnalysis() {
    return {
        schema: ANALYSIS_SCHEMA,
        source: {
            kind: 'Events',
            classification: 'pitched',
            duration: 115.804,
            sampleRate: null,
            info: 'BWV 846',
        },
        controls: { sourceInfluence: 1, plateInfluence: 0.35 },
        trace: {
            resolutionMs: 1,
            onsets: [{ t: 0.025, dur: 0.04, drive: 1, hz: 347, register: 0.42, sharpness: 0.1, voices: 1 }],
            envelopeStepSec: 0.25,
            envelope: [{ t: 0.125, drive: 0.5, register: 0.4, sharpness: 0.2, silence: 0 }],
        },
        groups: [
            {
                index: 0,
                start: 0,
                end: 3.38,
                duration: 3.38,
                drive: 0.62,
                driveRaw: 0.85,
                register: 0.48,
                registerSpread: 0.31,
                hzCentroid: 310.2,
                sharpness: 0.18,
                silenceRatio: 0,
                density: 0.85,
                accentOffset: 0.06,
                halfMatch: 1.0,
                voiceSplit: 0.22,
                chroma: new Array(12).fill(0.08),
                confidence: 0.94,
            },
        ],
        sections: [
            {
                id: 'sec-1',
                label: 'A',
                role: 'opening',
                start: 0,
                end: 13.5,
                duration: 13.5,
                groupRange: [0, 3],
                drive: 0.55,
                register: 0.52,
                sharpness: 0.15,
                silenceRatio: 0,
                density: 0.8,
                accentOffset: 0.06,
                halfMatch: 1.0,
                voiceSplit: 0.18,
                confidence: 0.92,
                locked: false,
                rejected: false,
                userModified: false,
                reason: 'Opening paired sequence',
            },
        ],
        similarity: { size: 1, matrix: [[1]], novelty: [0] },
        topology: {
            form: 'A-B-A',
            returnStrength: 0.78,
            contrastStrength: 0.42,
            confidence: 0.88,
            reason: 'Clear return after middle contrast',
        },
        cues: {
            recurrence: { detected: true, strength: 0.85, form: 'A-B-A', returnStrength: 0.78, confidence: 0.88, reason: 'Recurrence' },
            pairedMotifs: { detected: true, periodOnsets: 16, halfPeriod: 8, meanMatch: 0.94, matchedGroups: 32, totalGroups: 34, confidence: 0.96, reason: 'Paired halves' },
            recurrenceBreak: { detected: true, time: 103.489, groupIndex: 32, beforeMatch: 1, afterMatch: 0.25, confidence: 0.94, reason: 'Break at group 33' },
            energyPeak: { detected: true, time: 92.002, start: 90.427, end: 93.576, groupIndex: 28, drive: 1, prominence: 0.34, confidence: 0.95, reason: 'Peak in group 29' },
            voiceSplit: { detected: true, start: 51, end: 84, strength: 0.61, confidence: 0.74, reason: 'Register divergence' },
            sustainedCoda: { detected: true, start: 111.062, end: 115.804, duration: 4.742, confidence: 0.96, reason: 'Sustained final chord' },
            silenceCuts: [],
        },
        userEdits: [],
    };
}

function makeValidBuildingModel() {
    return {
        schema: SCHEMA_V2,
        proposalId: 'returning-court',
        units: CANONICAL_UNITS,
        bounds: {
            low: [-3, 0, -27],
            high: [33, 11.5, 3],
            size: [36, 11.5, 30],
        },
        rooms: [
            { id: 'room-entry', name: 'South Entry Gallery' },
            { id: 'room-lantern', name: 'West Lantern Room' },
        ],
        elements: [
            { id: 'el-south-wall', kind: 'wall', material: 'limestone', size: [36, 3.1, 0.45] },
            { id: 'el-west-pier', kind: 'pier', material: 'limestone', size: [0.9, 11.5, 0.9] },
            { id: 'el-threshold', kind: 'sill', material: 'bronze', size: [2.4, 0.04, 0.35] },
        ],
        openings: [
            { id: 'op-entry-door', kind: 'doorway', elementId: 'el-south-wall', width: 1.8, height: 2.6 },
        ],
        joints: [
            { id: 'jt-threshold-seat', kind: 'bronze-to-stone', elementIds: ['el-south-wall', 'el-threshold'] },
        ],
        circulation: {
            floors: [
                {
                    id: 'fl-south',
                    elevation: 0,
                    bounds: { low: [0, 0, -3], high: [30, 0, 3] },
                    width: 6.0,
                    clearHeight: 3.1,
                    connects: ['fl-west'],
                },
                {
                    id: 'fl-west',
                    elevation: 0,
                    bounds: { low: [-3, 0, -24], high: [3, 0, 0] },
                    width: 6.0,
                    clearHeight: 11.5,
                    connects: ['fl-south'],
                },
            ],
            obstacles: [
                { id: 'obs-pier', x: 15, z: 2.5, r: 0.45 },
            ],
            waypoints: [
                { id: 'wp-01', position: [6, 1.6, 0], eyeHeight: 1.6 },
                { id: 'wp-02', position: [0, 1.6, -12], eyeHeight: 1.6 },
            ],
            routes: [
                { id: 'rt-primary', kind: 'primary', waypointIds: ['wp-01', 'wp-02'] },
            ],
        },
        sightlines: [
            { id: 'sl-return', from: [0, 1.6, -6], to: [6, 1.6, 0], targetId: 'el-threshold', unobstructed: true },
        ],
        cameras: [
            { id: 'cam-01', name: 'Entry Threshold', position: [6, 1.6, 2.5], target: [6, 1.6, -2] },
        ],
        acoustics: {
            cells: [{ id: 'cell-south', volume: 446 }],
            portals: [{ from: 'cell-south', to: 'cell-west', area: 14 }],
        },
        provenance: [
            {
                rule: 'paired-reveals',
                featureInterval: { start: 13, end: 51 },
                elementIds: ['el-south-wall', 'op-entry-door'],
                delta: { spacingM: 3.0 },
                confidence: 0.96,
                offSwitch: 'motifs',
            },
        ],
    };
}

test('Recipe supports all proposals, precedents, rule toggles, curator overrides, and section edits', () => {
    assert.ok(PROPOSAL_IDS.includes('returning-court'));
    assert.ok(PROPOSAL_IDS.includes('branching-hall'));
    assert.ok(PROPOSAL_IDS.includes('excavated-terrace'));
    assert.ok(PROPOSAL_IDS.includes('adaptive-grammar'));
    assert.ok(PROPOSAL_IDS.includes('cymatic-hall'));
    assert.equal(PRECEDENT_IDS.length, 12);

    const legacyHall = defaultRecipe('hall');
    assert.equal(legacyHall.proposalId, 'cymatic-hall');

    const base = defaultRecipe('returning-court', {
        rules: { motifs: false, rhythm: false, plateInfluence: 0, sourceInfluence: 0.5 },
        sectionEdits: [{ id: 'ed-1', op: 'rename', sectionId: 'sec-1', payload: { label: 'Entry' }, enabled: true }],
    });
    assert.equal(validateRecipe(base).ok, true);
    assert.equal(base.rules.motifs, false);
    assert.equal(base.rules.plateInfluence, 0);

    const withOverride = addCuratorOverride(base, {
        id: 'ov-lantern-height',
        targetId: 'room-lantern',
        property: 'height',
        value: 11.5,
        reason: 'Tune lantern daylight bounce for morning azimuth',
    });
    assert.equal(withOverride.curatorOverrides.length, 1);
    assert.equal(withOverride.curatorOverrides[0].removable, true);

    const removed = removeCuratorOverride(withOverride, 'ov-lantern-height');
    assert.equal(removed.curatorOverrides.length, 0);

    // Non-removable curator override must be rejected
    const bad = structuredClone(withOverride);
    bad.curatorOverrides[0].removable = false;
    const badCheck = validateRecipe(bad);
    assert.equal(badCheck.ok, false);
    assert.ok(badCheck.errors.some((e) => e.code === 'NON_REMOVABLE_OVERRIDE'));
});

test('createDesignRevision produces deterministic content-addressed revisionId and freezes envelope', () => {
    const recipe = defaultRecipe('returning-court');
    const analysis = makeValidAnalysis();
    const model = makeValidBuildingModel();

    const revA = createDesignRevision({ analysis, recipe, model });
    // Reorder object keys in recipe to verify canonical hashing
    const reorderedRecipe = {
        sectionEdits: recipe.sectionEdits,
        curatorOverrides: recipe.curatorOverrides,
        parameters: { target: 'quiet', bays: 7, span: 36, eyeHeight: 1.6 },
        rules: Object.fromEntries(Object.entries(recipe.rules).reverse()),
        proposalId: recipe.proposalId,
    };
    const revB = createDesignRevision({ analysis, recipe: reorderedRecipe, model });
    assert.equal(revA.revisionId, revB.revisionId);
    assert.match(revA.revisionId, /^rev-[0-9a-f]{16}$/);
    assert.equal(Object.isFrozen(revA), true);
    assert.equal(Object.isFrozen(revA.recipe), true);

    const modifiedRecipe = defaultRecipe('returning-court', { rules: { energy: false } });
    const revC = createDesignRevision({
        analysis,
        recipe: modifiedRecipe,
        model,
        parentRevisionId: revA.revisionId,
    });
    assert.notEqual(revC.revisionId, revA.revisionId);
    assert.equal(revC.parentRevisionId, revA.revisionId);
});

test('createRevisionTracker rejects stale worker and async task results', () => {
    const tracker = createRevisionTracker('rev-1111111111111111');
    const tGeo1 = tracker.begin('rev-1111111111111111', 'geometry');
    const tAcoust1 = tracker.begin('rev-1111111111111111', 'acoustics');
    assert.equal(tracker.isCurrent(tGeo1), true);
    assert.equal(tracker.isCurrent(tAcoust1), true);

    // Newer geometry request supersedes earlier geometry request, but not acoustics
    const tGeo2 = tracker.begin('rev-1111111111111111', 'geometry');
    assert.equal(tracker.isCurrent(tGeo1), false);
    assert.equal(tracker.isCurrent(tGeo2), true);
    assert.equal(tracker.isCurrent(tAcoust1), true);

    // Committing a new revision invalidates all prior tickets
    tracker.commit('rev-2222222222222222');
    assert.equal(tracker.isCurrent(tGeo2), false);
    assert.equal(tracker.isCurrent(tAcoust1), false);
});

test('validateBuildingModel validates valid model and catches errors & geometry/reachability warnings', () => {
    const valid = makeValidBuildingModel();
    const res = validateBuildingModel(valid);
    assert.equal(res.ok, true, JSON.stringify(res.errors));
    assert.equal(res.errors.length, 0);
    assert.equal(res.warnings.length, 0);
    assert.equal(res.stats.floorComponents, 1);

    // Non-finite coordinate -> error
    const infModel = structuredClone(valid);
    infModel.cameras[0].position[1] = Infinity;
    assert.equal(validateBuildingModel(infModel).ok, false);

    // Duplicate ID -> error
    const dupModel = structuredClone(valid);
    dupModel.elements.push({ id: 'el-south-wall', kind: 'wall', material: 'limestone', size: [4, 3, 0.4] });
    assert.ok(validateBuildingModel(dupModel).errors.some((e) => e.code === 'DUPLICATE_ID'));

    // Dangling provenance ref & bad offSwitch -> errors
    const badProv = structuredClone(valid);
    badProv.provenance[0].elementIds.push('does-not-exist');
    badProv.provenance[0].offSwitch = 'madeUpRule';
    const provRes = validateBuildingModel(badProv);
    assert.equal(provRes.ok, false);
    assert.ok(provRes.errors.some((e) => e.code === 'DANGLING_REF'));
    assert.ok(provRes.errors.some((e) => e.code === 'INVALID_OFF_SWITCH'));

    // Waypoint off floor & waypoint in obstacle -> errors
    const badWp = structuredClone(valid);
    badWp.circulation.waypoints.push({ id: 'wp-bad-off', position: [100, 1.6, 100] });
    badWp.circulation.waypoints.push({ id: 'wp-bad-obs', position: [15, 1.6, 2.5] });
    const wpRes = validateBuildingModel(badWp);
    assert.equal(wpRes.ok, false);
    assert.ok(wpRes.errors.some((e) => e.code === 'WAYPOINT_OFF_FLOOR'));
    assert.ok(wpRes.errors.some((e) => e.code === 'WAYPOINT_IN_OBSTACLE'));

    // Zero-thickness geometry, disconnected floors, narrow clearance -> warnings (not fatal)
    const warnModel = structuredClone(valid);
    warnModel.elements.push({ id: 'el-paper-thin', kind: 'wall', material: 'limestone', size: [5, 3, 0] });
    warnModel.circulation.floors.push({
        id: 'fl-island',
        elevation: 0,
        bounds: { low: [50, 0, 50], high: [55, 0, 55] },
        width: 0.7,
        clearHeight: 1.9,
    });
    const warnRes = validateBuildingModel(warnModel);
    assert.equal(warnRes.ok, true);
    assert.ok(warnRes.warnings.some((w) => w.code === 'DEGENERATE_GEOMETRY'));
    assert.ok(warnRes.warnings.some((w) => w.code === 'DISCONNECTED_FLOORS'));
    assert.ok(warnRes.warnings.some((w) => w.code === 'INSUFFICIENT_CLEARANCE'));
});

test('Unified opener classifies and migrates cantus/architecture/2, cantus-plate-1, cantus/architecture/1, cantus/1, and ZIP', () => {
    // 1. v2 round-trip (JSON & ZIP)
    const rev = createDesignRevision({
        analysis: makeValidAnalysis(),
        recipe: defaultRecipe('returning-court'),
        model: makeValidBuildingModel(),
    });
    const v2Migrated = migrateProject(JSON.stringify(rev), 'returning-court.json');
    assert.equal(v2Migrated.ok, true);
    assert.equal(v2Migrated.workspace, 'creator');
    assert.equal(v2Migrated.partial, false);
    assert.equal(v2Migrated.project.revisionId, rev.revisionId);

    const v2Zip = zipSync({
        'Design.json': strToU8(JSON.stringify(rev)),
        'Read me.txt': strToU8('Cantus project'),
    });
    const zipRes = migrateProject(v2Zip, 'returning-court-Project.zip');
    assert.equal(zipRes.ok, true);
    assert.equal(zipRes.fromZip, true);
    assert.equal(zipRes.project.revisionId, rev.revisionId);

    // 2. Legacy cantus-plate-1 (partial restore, never fabricates analysis)
    const plateV1 = {
        schema: LEGACY_SCHEMAS.PLATE_V1,
        drive: { kind: 'BWV 846', entries: [{ hz: 261.63, weight: 1 }], info: 'BWV 846' },
        plate: { metal: 'brass', mm: 2, a: 0.6, b: 0.6, eta: 0.01, u: 0.5, v: 0.5 },
        design: { id: 'hall', strength: 0.85, target: 'quiet', span: 24, bays: 7 },
    };
    const p1 = migrateProject(plateV1, 'hall-Design.json');
    assert.equal(p1.ok, true);
    assert.equal(p1.workspace, 'creator');
    assert.equal(p1.partial, true);
    assert.equal(p1.project.recipe.proposalId, 'cymatic-hall');
    assert.equal(p1.project.analysis, null);
    assert.ok(p1.project.provenance.missing.includes('high-res-analysis'));

    // 3. Legacy cantus/architecture/1 (partial restore, never fabricates fit)
    const archV1 = {
        format: LEGACY_SCHEMAS.ARCHITECTURE_V1,
        name: 'Mosque–Cathedral of Córdoba',
        c: { id: 'cordoba', mode: 'reference', station: 0 },
        pose: { x: 1, y: 1.6, z: -2, yaw: 0.2, pitch: 0.05 },
        fit: null,
        mode: 'walk',
    };
    const a1 = migrateProject(archV1, 'cordoba-project.json');
    assert.equal(a1.ok, true);
    assert.equal(a1.workspace, 'world');
    assert.equal(a1.partial, true);
    assert.equal(a1.project.recipe.proposalId, 'cordoba');
    assert.equal(a1.project.legacyFit ?? null, null);
    assert.ok(a1.project.provenance.missing.includes('room-fit'));

    // 4. Legacy cantus/1 study session
    const sessionV1 = {
        format: LEGACY_SCHEMAS.SESSION_V1,
        demo: 1,
        ticks: 120,
        changes: [],
        initial: { source: 'score', quiet: false },
        frames: [],
    };
    const s1 = migrateProject(sessionV1, 'Cantus-study.json');
    assert.equal(s1.ok, true);
    assert.equal(s1.workspace, 'studies');
    assert.equal(s1.partial, false);
});

test('Unified opener rejects malformed, corrupt, infinite, unsafe ZIP, and fabricated-timeline inputs', () => {
    assert.throws(() => classifyProjectInput(''), /Empty project/);
    assert.throws(() => classifyProjectInput('{not json'), /Malformed JSON/);
    assert.throws(() => classifyProjectInput({ schema: 'unknown/99' }), /Unsupported Cantus project schema/);
    assert.throws(() => classifyProjectInput({ schema: SCHEMA_V2, bad: Infinity }), /Non-finite/);

    // Missing recorded frames in cantus/1 must fail, never fabricate
    assert.throws(
        () =>
            migrateProject({
                format: LEGACY_SCHEMAS.SESSION_V1,
                demo: 1,
                ticks: 300,
                changes: [],
                initial: { source: 'file', quiet: false },
                frames: [],
            }),
        /missing recorded timeline frames/i,
    );

    // Corrupt ZIP
    assert.throws(() => inspectProjectZip(new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0xff, 0x00])), /Corrupt/);

    // ZIP missing Design.json
    const noDesignZip = zipSync({ 'Notes.txt': strToU8('hello') });
    assert.throws(() => inspectProjectZip(noDesignZip), /does not contain Design\.json/);

    // ZIP path traversal
    const traversalZip = zipSync({ '../Design.json': strToU8('{}') });
    assert.throws(() => inspectProjectZip(traversalZip), /Unsafe path/);

    // ZIP exceeding max entries
    const many = {};
    for (let i = 0; i < 70; i++) many[`f${i}.txt`] = strToU8('x');
    many['Design.json'] = strToU8('{}');
    const bombZip = zipSync(many);
    assert.throws(() => inspectProjectZip(bombZip), /maximum of 64 entries/);

    // contentHash rejects circular / NaN
    assert.throws(() => contentHash({ a: NaN }), /non-finite/i);
    assert.equal(validateMusicalAnalysis({ schema: 'wrong' }).ok, false);
});
