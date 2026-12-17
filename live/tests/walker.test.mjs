import test from 'node:test';
import assert from 'node:assert/strict';
import {
    WALKER_DEFAULTS,
    createWalker,
    createGuideTour,
    createReverseWalkRoute,
    evaluateFloorElevation,
    sampleWalkableFloor,
    minObstacleClearance,
    isPositionValid,
    sweepMove,
    recoverPoseAfterEdit,
    verifySightline,
    verifyModelSightlines,
    pickElementAtRay,
    findEarlierOccurrence,
    findActiveRoom,
    lookAtAngles,
    directionFromAngles,
} from '../maker/walker.mjs';
import { demonstrationForces } from '../audio.mjs';
import { analyzeEvents } from '../maker/analysis.mjs';
import { generateBuildingModel, returningCourtExampleRecipe } from '../maker/proposals.mjs';

// Build a canonical Returning Court test fixture matching docs/architecture/cantus-evolution-spec.md
function makeReturningCourtFixture() {
    return {
        schema: 'cantus/architecture/2',
        proposalId: 'returning-court',
        title: 'The Returning Court (Test Fixture)',
        units: { length: 'm', axes: { east: '+X', up: '+Y', north: '-Z' }, handedness: 'right' },
        bounds: { low: [-20, -1, -18], high: [20, 12.5, 28], size: [40, 13.5, 46] },
        rooms: [
            { id: 'rm-forecourt', name: 'South Approach Forecourt', kind: 'covered-exterior', floorY: -0.02, ceilingY: null },
            { id: 'rm-entry-south', name: 'Entry & South Gallery', kind: 'interior', floorY: 0, ceilingY: 3.1 },
            { id: 'rm-east', name: 'East Gallery', kind: 'interior', floorY: 0, ceilingY: 3.1 },
            { id: 'rm-north-bright', name: 'North Split Bright Gallery', kind: 'interior', floorY: 0, ceilingY: 4.4 },
            { id: 'rm-north-dark', name: 'North Split Shaded Passage', kind: 'interior', floorY: 0, ceilingY: 2.55 },
            { id: 'rm-lantern', name: 'West Lantern Chamber', kind: 'interior', floorY: 0, ceilingY: 11.5 },
            { id: 'rm-west-break', name: 'West Missing-Pair Bay', kind: 'interior', floorY: 0, ceilingY: 3.1 },
            { id: 'rm-return', name: 'Terminal Return Room', kind: 'interior', floorY: 0, ceilingY: 3.6 },
        ],
        elements: [
            // Entry bronze threshold bar (J-01)
            {
                id: 'el-threshold-entry',
                roomId: 'rm-entry-south',
                kind: 'sill',
                material: 'bronze_patinated',
                solid: { shape: 'box', origin: [-9.0, 0.0, 14.78], size: [1.8, 0.03, 0.12] },
                collision: false,
            },
            // Solid inner court wall concealing court from Entry before turning East
            {
                id: 'el-wall-entry-screen',
                roomId: 'rm-entry-south',
                kind: 'wall',
                material: 'limestone_ashlar',
                solid: { shape: 'box', origin: [-8.25, 0.0, 9.225], size: [7.5, 3.4, 0.45] },
                collision: true,
            },
            // South outer wall with entry doorway
            {
                id: 'el-wall-south-outer',
                roomId: 'rm-entry-south',
                kind: 'wall',
                material: 'limestone_ashlar',
                solid: { shape: 'box', origin: [0.0, 0.0, 14.775], size: [36.0, 4.2, 0.45] },
                collision: true,
            },
            // Paired South court wall (Bay 4)
            {
                id: 'el-wall-south-bay04',
                roomId: 'rm-entry-south',
                kind: 'wall',
                material: 'limestone_ashlar',
                solid: { shape: 'box', origin: [3.0, 0.0, 9.225], size: [3.0, 3.4, 0.65] },
                collision: true,
            },
            // North split solid core room
            {
                id: 'el-core-north',
                roomId: 'rm-north-bright',
                kind: 'wall',
                material: 'limestone_ashlar',
                solid: { shape: 'box', origin: [0.0, 0.0, -12.9], size: [12.0, 4.4, 2.6] },
                collision: true,
            },
            // West lantern low compression drop beam (Y = 2.65..4.20)
            {
                id: 'el-beam-lantern-drop',
                roomId: 'rm-lantern',
                kind: 'beam',
                material: 'limestone_ashlar',
                solid: { shape: 'box', origin: [-15.0, 2.65, -7.5], size: [5.1, 1.55, 0.6] },
                collision: true,
            },
            // West lantern thick East baffle pier (1.20 x 0.90 m, full height 11.5m)
            {
                id: 'el-pier-lantern-baffle',
                roomId: 'rm-lantern',
                kind: 'pier',
                material: 'limestone_ashlar',
                solid: { shape: 'box', origin: [-13.05, 0.0, -7.05], size: [1.2, 11.5, 0.9] },
                collision: true,
            },
            // West lantern far limestone wall receiving morning east sun
            {
                id: 'el-wall-lantern-west',
                roomId: 'rm-lantern',
                kind: 'wall',
                material: 'limestone_ashlar',
                solid: { shape: 'box', origin: [-17.775, 0.0, -3.0], size: [0.45, 11.5, 9.0] },
                collision: true,
            },
            // High East glazing in lantern aperture (must NOT block sightlines!)
            {
                id: 'el-glazing-lantern-east',
                roomId: 'rm-lantern',
                kind: 'glazing',
                material: 'glazing_clear',
                solid: { shape: 'box', origin: [-12.15, 7.4, -3.0], size: [0.06, 3.2, 6.0] },
                collision: false,
            },
            // Bay 33 wall with sealed second reveal
            {
                id: 'el-wall-bay33',
                roomId: 'rm-west-break',
                kind: 'wall',
                material: 'limestone_ashlar',
                solid: { shape: 'box', origin: [-12.225, 0.0, 7.5], size: [0.65, 3.4, 3.0] },
                collision: true,
            },
            // Thick Return Screen (0.90 m thick) separating Return Room from Entry Vestibule
            {
                id: 'el-screen-return',
                roomId: 'rm-return',
                kind: 'screen',
                material: 'limestone_ashlar',
                solid: { shape: 'box', origin: [-12.0, 0.0, 12.0], size: [0.9, 3.6, 5.1] },
                collision: true,
            },
        ],
        openings: [
            {
                id: 'op-entry-door',
                hostElementId: 'el-wall-south-outer',
                kind: 'doorway',
                sealed: false,
                center: [-9.0, 1.35, 14.775],
                width: 1.8,
                height: 2.7,
                sillY: 0.0,
                revealDepth: 0.45,
                normal: [0, 0, 1],
                glazed: false,
                connectsRooms: ['rm-forecourt', 'rm-entry-south'],
            },
            {
                id: 'op-bay-04-b',
                hostElementId: 'el-wall-south-bay04',
                kind: 'paired-aperture',
                bayIndex: 4,
                pairSlot: 'b',
                sealed: false,
                center: [3.75, 1.625, 9.225],
                width: 0.925,
                height: 2.55,
                sillY: 0.35,
                revealDepth: 0.65,
                normal: [0, 0, 1],
                glazed: true,
                connectsRooms: ['rm-entry-south', 'court'],
            },
            {
                id: 'op-lantern-east',
                hostElementId: 'el-glazing-lantern-east',
                kind: 'clerestory',
                sealed: false,
                center: [-12.15, 9.0, -3.0],
                width: 6.0,
                height: 3.2,
                sillY: 7.4,
                revealDepth: 0.65,
                normal: [1, 0, 0],
                glazed: true,
                connectsRooms: ['rm-lantern', 'court'],
            },
            {
                id: 'op-bay-33-b-sealed',
                hostElementId: 'el-wall-bay33',
                kind: 'sealed-reveal',
                bayIndex: 33,
                pairSlot: 'b',
                sealed: true,
                center: [-12.225, 1.625, 8.24],
                width: 0.925,
                height: 2.55,
                sillY: 0.35,
                revealDepth: 0.65,
                normal: [1, 0, 0],
                glazed: false,
                connectsRooms: ['rm-west-break', 'court'],
            },
            {
                id: 'op-return-cut',
                hostElementId: 'el-screen-return',
                kind: 'return-cut',
                sealed: false,
                center: [-12.0, 1.25, 12.6],
                width: 2.4,
                height: 1.2,
                sillY: 0.65,
                revealDepth: 0.9,
                normal: [1, 0, 0],
                glazed: false,
                connectsRooms: ['rm-return', 'rm-entry-south'],
            },
        ],
        circulation: {
            eyeHeight: 1.6,
            capsuleRadius: 0.24,
            minClearWidth: 0.9,
            minHeadroom: 2.1,
            floors: [
                // South approach ramp (1:20)
                {
                    id: 'fl-approach-ramp',
                    roomId: 'rm-forecourt',
                    polygonXZ: [[-10.6, 14.55], [-7.4, 14.55], [-7.4, 27.0], [-10.6, 27.0]],
                    elevationFn: { kind: 'ramp', x0: -9.0, z0: 27.0, y0: -0.6, x1: -9.0, z1: 14.55, y1: 0.0 },
                    walkable: true,
                    exterior: true,
                },
                // South gallery
                {
                    id: 'fl-south',
                    roomId: 'rm-entry-south',
                    polygonXZ: [[-11.55, 9.45], [17.55, 9.45], [17.55, 14.55], [-11.55, 14.55]],
                    elevationFn: { kind: 'flat', y: 0.0 },
                    walkable: true,
                    exterior: false,
                },
                // East gallery
                {
                    id: 'fl-east',
                    roomId: 'rm-east',
                    polygonXZ: [[12.45, -14.55], [17.55, -14.55], [17.55, 14.55], [12.45, 14.55]],
                    elevationFn: { kind: 'flat', y: 0.0 },
                    walkable: true,
                    exterior: false,
                },
                // North bright gallery
                {
                    id: 'fl-north-bright',
                    roomId: 'rm-north-bright',
                    polygonXZ: [[-17.55, -14.55], [17.55, -14.55], [17.55, -9.45], [-17.55, -9.45]],
                    elevationFn: { kind: 'flat', y: 0.0 },
                    walkable: true,
                    exterior: false,
                },
                // West lantern + settling gallery
                {
                    id: 'fl-west',
                    roomId: 'rm-lantern',
                    polygonXZ: [[-17.55, -14.55], [-12.45, -14.55], [-12.45, 9.45], [-17.55, 9.45]],
                    elevationFn: { kind: 'flat', y: 0.0 },
                    walkable: true,
                    exterior: false,
                },
                // Terminal return room
                {
                    id: 'fl-return',
                    roomId: 'rm-return',
                    polygonXZ: [[-17.55, 9.45], [-12.45, 9.45], [-12.45, 14.55], [-17.55, 14.55]],
                    elevationFn: { kind: 'flat', y: 0.0 },
                    walkable: true,
                    exterior: false,
                },
                // Sealed core room (non-walkable)
                {
                    id: 'fl-sealed-core',
                    roomId: 'rm-core-sealed',
                    polygonXZ: [[-5.5, -13.8], [5.5, -13.8], [5.5, -12.0], [-5.5, -12.0]],
                    elevationFn: { kind: 'flat', y: 0.0 },
                    walkable: false,
                    exterior: false,
                },
            ],
            obstacles: [
                // Outer South wall (left & right of entry door)
                { id: 'obs-s-outer-w', elementId: 'el-wall-south-outer', kind: 'box', x: -13.95, z: 14.775, w: 8.1, d: 0.45, yMin: 0, yMax: 4.2 },
                { id: 'obs-s-outer-e', elementId: 'el-wall-south-outer', kind: 'box', x: 4.95, z: 14.775, w: 26.1, d: 0.45, yMin: 0, yMax: 4.2 },
                // Inner court South wall
                { id: 'obs-s-inner', elementId: 'el-wall-entry-screen', kind: 'box', x: 0.0, z: 9.225, w: 24.9, d: 0.45, yMin: 0, yMax: 3.4 },
                // East outer wall
                { id: 'obs-e-outer', elementId: 'el-wall-east', kind: 'box', x: 17.775, z: 0.0, w: 0.45, d: 30.0, yMin: 0, yMax: 4.2 },
                // West outer wall
                { id: 'obs-w-outer', elementId: 'el-wall-lantern-west', kind: 'box', x: -17.775, z: 0.0, w: 0.45, d: 30.0, yMin: 0, yMax: 11.5 },
                // North outer wall
                { id: 'obs-n-outer', elementId: 'el-wall-north', kind: 'box', x: 0.0, z: -14.775, w: 36.0, d: 0.45, yMin: 0, yMax: 4.4 },
                // Lantern drop beam (overhead at Y = 2.65..4.20 -> must NOT block walking underneath!)
                { id: 'obs-lantern-beam', elementId: 'el-beam-lantern-drop', kind: 'box', x: -15.0, z: -7.5, w: 5.1, d: 0.6, yMin: 2.65, yMax: 4.2 },
                // Lantern baffle pier (full height -> MUST block walking!)
                { id: 'obs-lantern-pier', elementId: 'el-pier-lantern-baffle', kind: 'box', x: -13.05, z: -7.05, w: 1.2, d: 0.9, yMin: 0, yMax: 11.5 },
                // Return screen dividing return room & entry vestibule
                { id: 'obs-return-screen', elementId: 'el-screen-return', kind: 'box', x: -12.0, z: 12.0, w: 0.9, d: 5.1, yMin: 0, yMax: 3.6 },
                // Circular courtyard column pier inside South gallery for steering test
                { id: 'obs-south-pier', elementId: 'el-pier-south', kind: 'circle', x: 0.0, z: 12.0, r: 0.45, yMin: 0, yMax: 3.1 },
            ],
            routes: [
                {
                    id: 'route-primary',
                    kind: 'primary',
                    name: 'Primary Returning Court Walk',
                    totalLengthM: 102,
                    waypointIds: ['wp-01-entry', 'wp-02-east', 'wp-03-north', 'wp-04-lantern', 'wp-05-break', 'wp-06-return'],
                },
            ],
            waypoints: [
                { id: 'wp-01-entry', routeId: 'route-primary', name: 'Entry Threshold', beat: '01-entry', sMetres: 0, timeSec: 0, x: -9.0, y: 1.6, z: 12.0, yaw: -Math.PI / 2, pitch: 0.0, roomId: 'rm-entry-south', holdSec: 2.0 },
                { id: 'wp-02-east', routeId: 'route-primary', name: 'East Corner Parallax', beat: '02-pair', sMetres: 24, timeSec: 26, x: 15.0, y: 1.6, z: 12.0, yaw: 0.2, pitch: 0.0, roomId: 'rm-east', holdSec: 2.0 },
                { id: 'wp-03-north', routeId: 'route-primary', name: 'North Split Choice', beat: '03-split', sMetres: 48, timeSec: 52, x: 15.0, y: 1.6, z: -12.0, yaw: Math.PI / 2, pitch: 0.03, roomId: 'rm-north-bright', holdSec: 1.8 },
                { id: 'wp-04-lantern', routeId: 'route-primary', name: 'Lantern Reveal', beat: '04-lantern', sMetres: 84, timeSec: 91, x: -15.0, y: 1.6, z: -3.5, yaw: -2.08, pitch: 0.85, roomId: 'rm-lantern', holdSec: 2.5 },
                { id: 'wp-05-break', routeId: 'route-primary', name: 'Missing Pair Bay 33', beat: '05-break', sMetres: 96, timeSec: 104, x: -15.2, y: 1.6, z: 7.5, yaw: -Math.PI / 2, pitch: 0.0, roomId: 'rm-west-break', holdSec: 2.0 },
                { id: 'wp-06-return', routeId: 'route-primary', name: 'Return Look-Back', beat: '06-return', sMetres: 102, timeSec: 114, x: -15.0, y: 1.6, z: 12.4, yaw: -1.915, pitch: -0.07, roomId: 'rm-return', holdSec: 2.5 },
            ],
        },
        sightlines: [
            {
                id: 'SL-06-RETURN-BRONZE',
                name: 'Return Room low cut to Entry bronze threshold',
                from: [-15.0, 1.6, 12.4],
                to: [-9.0, 0.85, 14.55],
                fromRoomId: 'rm-return',
                targetElementId: 'el-threshold-entry',
                throughOpeningIds: ['op-return-cut'],
                mustBeUnobstructed: true,
            },
            {
                id: 'SL-04-LANTERN-REVEAL',
                name: 'Lantern East aperture occluded before baffle/beam, open inside',
                from: [-15.0, 1.6, -3.5],
                to: [-12.15, 9.0, -3.0],
                fromRoomId: 'rm-lantern',
                targetElementId: 'el-glazing-lantern-east',
                throughOpeningIds: ['op-lantern-east'],
                mustBeUnobstructed: true,
                mustBeOccludedBefore: {
                    observer: [-15.0, 1.6, -9.8],
                    occluderElementId: 'el-beam-lantern-drop',
                },
            },
        ],
        cameras: [
            { id: 'CAM-02-ENTRY-THRESHOLD', label: 'Entry Threshold', beat: '01-entry', position: [-9.0, 1.6, 16.8], lookAt: [-9.0, 1.35, 11.5], yaw: 0, pitch: -0.047, fov: 56, lens: 'walk' },
            { id: 'CAM-11-RETURN-SIGHTLINE', label: 'Return Sightline', beat: '06-return', position: [-15.0, 1.6, 12.4], lookAt: [-9.0, 1.15, 14.55], yaw: -1.915, pitch: -0.07, fov: 52, lens: 'walk' },
        ],
        provenance: [
            {
                id: 'prov-motifs-paired',
                rule: 'motifs',
                offSwitch: 'motifs',
                musicalFeature: 'cues.pairedMotifs',
                timeIntervalSec: [13.34, 51.31],
                groupRange: [4, 15],
                elementIds: ['el-wall-south-bay04'],
                openingIds: ['op-bay-04-b'],
                parameter: 'pairedAperture',
                baselineValue: 'single',
                computedValue: 'paired',
                delta: 'paired 0.925m',
                confidence: 0.95,
                reason: 'Paired half-bar motifs produce twin deep reveals along South and East galleries.',
            },
            {
                id: 'prov-motifs-break',
                rule: 'motifs',
                offSwitch: 'motifs',
                musicalFeature: 'cues.recurrenceBreak',
                timeIntervalSec: [103.49, 111.06],
                groupRange: [32, 33],
                elementIds: ['el-wall-bay33'],
                openingIds: ['op-bay-33-b-sealed'],
                parameter: 'sealed',
                baselineValue: false,
                computedValue: true,
                delta: 'sealed',
                confidence: 0.86,
                reason: 'Recurrence break seals the expected second reveal in Bay 33 with recessed limestone.',
            },
        ],
    };
}

// Build a sloped/stepped terrain model combining flat slabs, 1:14 ramp, 1:16 ramp, and stepped stair flight
function makeSlopedTerrainFixture() {
    return {
        schema: 'cantus/architecture/2',
        proposalId: 'excavated-terrace',
        rooms: [
            { id: 'rm-top', name: 'Upper Entry Ridge' },
            { id: 'rm-ramp-14', name: 'Branching Bridge Ramp 1:14' },
            { id: 'rm-mid', name: 'Mid Landing' },
            { id: 'rm-ramp-16', name: 'Terrace Ramp 1:16' },
            { id: 'rm-stairs', name: 'Monumental Stepped Flight' },
            { id: 'rm-low', name: 'Lower Chamber' },
        ],
        elements: [],
        openings: [],
        circulation: {
            eyeHeight: 1.6,
            floors: [
                // Flat top slab Y = 3.60 (Z in [20, 24])
                {
                    id: 'fl-top',
                    roomId: 'rm-top',
                    polygonXZ: [[-6, 20], [6, 20], [6, 24], [-6, 24]],
                    elevationFn: { kind: 'flat', y: 3.6 },
                    walkable: true,
                },
                // 1:14 ramp dropping 1.0 m over 14.0 m (Z: 20 -> 6, Y: 3.6 -> 2.6)
                {
                    id: 'fl-ramp-14',
                    roomId: 'rm-ramp-14',
                    polygonXZ: [[-6, 6], [0, 6], [0, 20], [-6, 20]],
                    elevationFn: { kind: 'ramp', x0: -3, z0: 20, y0: 3.6, x1: -3, z1: 6, y1: 2.6 },
                    walkable: true,
                },
                // Stepped stair flight dropping 1.0 m over 14.0 m alongside ramp (Z: 20 -> 6, 8 risers)
                {
                    id: 'fl-stairs',
                    roomId: 'rm-stairs',
                    polygonXZ: [[0, 6], [6, 6], [6, 20], [0, 20]],
                    elevationFn: { kind: 'stepped', x0: 3, z0: 20, y0: 3.6, x1: 3, z1: 6, y1: 2.6, risers: 8 },
                    walkable: true,
                },
                // Mid landing Y = 2.60 (Z in [2, 6])
                {
                    id: 'fl-mid',
                    roomId: 'rm-mid',
                    polygonXZ: [[-6, 2], [6, 2], [6, 6], [-6, 6]],
                    elevationFn: { kind: 'flat', y: 2.6 },
                    walkable: true,
                },
                // 1:16 ramp dropping 1.0 m over 16.0 m (Z: 2 -> -14, Y: 2.6 -> 1.6)
                {
                    id: 'fl-ramp-16',
                    roomId: 'rm-ramp-16',
                    polygonXZ: [[-6, -14], [6, -14], [6, 2], [-6, 2]],
                    elevationFn: { kind: 'ramp', x0: 0, z0: 2, y0: 2.6, x1: 0, z1: -14, y1: 1.6 },
                    walkable: true,
                },
                // Lower chamber Y = 1.60 (Z in [-18, -14])
                {
                    id: 'fl-low',
                    roomId: 'rm-low',
                    polygonXZ: [[-6, -18], [6, -18], [6, -14], [-6, -14]],
                    elevationFn: { kind: 'flat', y: 1.6 },
                    walkable: true,
                },
            ],
            obstacles: [],
            routes: [],
            waypoints: [
                { id: 'wp-top', name: 'Top', x: -3, y: 5.2, z: 22, yaw: 0, pitch: 0, roomId: 'rm-top' },
            ],
        },
    };
}

test('zero wall penetration across 1,000 swept motion steps, corner slides, and 250ms lag spikes', () => {
    const model = makeReturningCourtFixture();
    const walker = createWalker(model, {
        initialPose: { x: -9.0, z: 12.0, yaw: -Math.PI / 2, pitch: 0 },
    });

    const R = WALKER_DEFAULTS.radius;
    assert.equal(walker.getPose().eyeHeight, 1.6);
    assert.equal(walker.getPose().fov, 60);

    // Deterministic pseudo-random walk with deliberate wall/corner grinding & 250ms lag spikes
    let seed = 1337;
    const rand = () => {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        return seed / 0x100000000;
    };

    let slidCount = 0;
    let collidedCount = 0;

    for (let i = 0; i < 1000; i++) {
        // Inject 250ms lag spikes every 25th step!
        const dt = i % 25 === 0 ? 0.25 : 1 / 60;
        // Periodically turn toward walls & corners
        const lookDeltaYaw = i % 40 === 0 ? (rand() - 0.5) * Math.PI : 0;
        const forward = i % 15 === 0 ? -1 : 1;
        const right = (i % 7 === 0 ? 1 : i % 11 === 0 ? -1 : 0);

        const res = walker.step(dt, { forward, right, lookDeltaYaw });
        const p = res.pose;

        if (res.collided) collidedCount++;
        if (res.slid) slidCount++;

        // 1. Strictly on walkable floor (never falls off ledges or enters sealed rooms)
        const fl = sampleWalkableFloor(model, p.x, p.z, p.floorY, 0.6);
        assert.ok(fl && fl.onFloor, `Step ${i}: walker left walkable floor at (${p.x}, ${p.z})`);

        // 2. Zero obstacle penetration
        const { clearance, nearestObstacleId } = minObstacleClearance(model, p.x, p.z, p.floorY);
        assert.ok(
            clearance >= R - 1e-4,
            `Step ${i}: penetrated obstacle ${nearestObstacleId} (clearance=${clearance.toFixed(5)} < R=${R})`,
        );

        // 3. Zero head-bob, zero FOV speed zoom, zero camera roll
        assert.ok(Math.abs(p.y - (p.floorY + p.eyeHeight)) < 1e-6, 'No head-bob allowed');
        assert.equal(p.fov, 60, 'FOV must never zoom with speed');
        assert.equal(p.roll, 0, 'Camera roll must remain 0');
    }

    assert.ok(collidedCount > 10, 'Test must actually exercise wall collisions');
    assert.ok(slidCount > 5, 'Test must exercise tangential wall sliding');
});

test('overhead 2.65m lantern drop beam allows walking underneath while baffle pier blocks', () => {
    const model = makeReturningCourtFixture();
    // Stand just north of the drop beam at (-15.0, -9.0) facing South (+Z, yaw = PI)
    const walker = createWalker(model, {
        initialPose: { x: -15.0, z: -9.0, yaw: Math.PI, pitch: 0 },
    });

    for (let i = 0; i < 180; i++) {
        walker.step(1 / 60, { forward: 1 });
    }
    const afterBeam = walker.getPose();
    assert.ok(afterBeam.z > -6.0, `Expected to pass beneath 2.65m drop beam (z=${afterBeam.z.toFixed(2)})`);

    // Now try walking directly into the full-height baffle pier at (-13.05, -7.05)
    const res = sweepMove(model, -14.5, -7.05, 0, 2.0, 0);
    assert.equal(res.collided, true);
    assert.ok(res.hitObstacleIds.includes('obs-lantern-pier'));
    assert.ok(res.x <= -13.65 - WALKER_DEFAULTS.radius + 1e-3, 'Must stop cleanly outside baffle pier');
});

test('diagonal movement is normalized so speed never exceeds strollSpeed', () => {
    const model = makeReturningCourtFixture();
    const walker = createWalker(model, {
        initialPose: { x: 4.0, z: 12.0, yaw: 0, pitch: 0 },
        reducedMotion: true, // instant velocity for clean measurement
    });

    const p0 = walker.getPose();
    const dt = 0.2;
    const res = walker.step(dt, { forward: 1, right: 1 });
    const dist = Math.hypot(res.pose.x - p0.x, res.pose.z - p0.z);
    const expectedMax = WALKER_DEFAULTS.strollSpeed * dt + 1e-4;
    assert.ok(dist <= expectedMax, `Diagonal step ${dist.toFixed(4)}m exceeded max ${expectedMax.toFixed(4)}m`);
});

test('smooth stair and ramp elevation tracking on flat, 1:14 ramp, 1:16 ramp, and stepped flights', () => {
    const model = makeSlopedTerrainFixture();

    // 1. Walk straight down 1:14 ramp -> mid landing -> 1:16 ramp -> lower chamber
    const walker = createWalker(model, {
        initialPose: { x: -3.0, z: 22.0, yaw: 0, pitch: 0 },
    });

    const elevations = [walker.getPose().floorY];
    let maxStepJump = 0;

    for (let i = 0; i < 1800; i++) {
        const prevY = walker.getPose().floorY;
        const { pose } = walker.step(1 / 60, { forward: 1 });
        const jump = Math.abs(pose.floorY - prevY);
        if (jump > maxStepJump) maxStepJump = jump;
        elevations.push(pose.floorY);
        assert.ok(pose.floorY <= prevY + 1e-5, `Elevation should descend monotonically (${prevY} -> ${pose.floorY})`);
        if (pose.z <= -15.5) break;
    }

    assert.ok(Math.abs(elevations[0] - 3.6) < 1e-4, 'Starts at upper ridge Y=3.60m');
    assert.ok(Math.abs(walker.getPose().floorY - 1.6) < 1e-3, 'Arrives at lower chamber Y=1.60m');
    assert.ok(maxStepJump < 0.02, `Elevation tracking must be smooth (max jump ${maxStepJump.toFixed(4)}m)`);

    // 2. Verify stepped stair flight produces smooth eye elevation AND discrete riser steps
    const stairFloor = model.circulation.floors.find((f) => f.id === 'fl-stairs');
    const evStart = evaluateFloorElevation(stairFloor, 3, 20);
    const evMid = evaluateFloorElevation(stairFloor, 3, 13);
    const evEnd = evaluateFloorElevation(stairFloor, 3, 6);
    assert.ok(Math.abs(evStart.y - 3.6) < 1e-4);
    assert.ok(Math.abs(evMid.y - 3.1) < 1e-4);
    assert.ok(Math.abs(evEnd.y - 2.6) < 1e-4);
    assert.ok(Math.abs(evMid.exactStepY - 3.1) < 1e-4);
});

test('follow-the-piece tour: wall clearance >= 0.55m, exact monotonic arc-length, held stations, and zero-jump interrupt', () => {
    const model = makeReturningCourtFixture();
    const tour = createGuideTour(model, { wallClearance: 0.55 });

    assert.ok(tour.totalLengthM > 80, `Expected full court tour length > 80m, got ${tour.totalLengthM.toFixed(1)}m`);
    assert.ok(tour.stations.length === 6);

    // 1. Every sampled tour point respects >= 0.55m wall clearance
    for (const pt of tour.samples) {
        const { clearance, nearestObstacleId } = minObstacleClearance(model, pt.x, pt.z, pt.floorY);
        assert.ok(
            clearance >= 0.55 - 0.02,
            `Tour sample at (${pt.x.toFixed(2)}, ${pt.z.toFixed(2)}) too close to ${nearestObstacleId} (${clearance.toFixed(3)}m)`,
        );
    }

    // 2. Exact arc-length parameterization & strict monotonicity over time
    let prevS = -1;
    let holdSamples = 0;
    const N = 400;
    for (let i = 0; i <= N; i++) {
        const t = (tour.durationSec * i) / N;
        const s = tour.sampleAtTime(t);
        assert.ok(s.s >= prevS - 1e-6, `Tour arc length must be monotonic (${prevS} -> ${s.s})`);
        if (s.holding) holdSamples++;
        prevS = s.s;
    }
    assert.ok(holdSamples > 15, 'Tour must pause/hold at architectural beat stations');

    // 3. Zero-jump interrupt into Free Walk on ANY user movement or drag input
    const walker = createWalker(model, { mode: 'follow' });
    walker.step(0, { musicTimeSec: 32.0 });
    const poseBeforeInterrupt = walker.getPose();
    assert.equal(poseBeforeInterrupt.mode, 'follow');
    assert.equal(poseBeforeInterrupt.playbackCoupled, true);

    const interrupted = walker.step(1 / 60, { forward: 1 });
    assert.equal(interrupted.interruptedFollow, true);
    assert.equal(interrupted.pose.mode, 'free');
    assert.equal(interrupted.pose.playbackCoupled, false);
    assert.equal(interrupted.pose.x, poseBeforeInterrupt.x);
    assert.equal(interrupted.pose.y, poseBeforeInterrupt.y);
    assert.equal(interrupted.pose.z, poseBeforeInterrupt.z);
    assert.equal(interrupted.pose.yaw, poseBeforeInterrupt.yaw);
    assert.equal(interrupted.pose.pitch, poseBeforeInterrupt.pitch);

    // 4. Reverse walk route generation (Return -> Entry)
    const revRoute = createReverseWalkRoute(model);
    assert.equal(revRoute.kind, 'reverse');
    assert.equal(revRoute.waypoints.length, 6);
    assert.ok(revRoute.waypoints[0].name.includes('Return'));
    assert.ok(revRoute.waypoints[revRoute.waypoints.length - 1].name.includes('Entry'));

    const revTour = createGuideTour(model, { reverse: true });
    assert.equal(revTour.reverse, true);
    const revStart = revTour.sampleAtTime(0);
    const revEnd = revTour.sampleAtTime(revTour.durationSec);
    assert.ok(Math.hypot(revStart.x - -15.0, revStart.z - 12.4) < 0.6);
    assert.ok(Math.hypot(revEnd.x - -9.0, revEnd.z - 12.0) < 0.6);
});

test('click-to-walk, undo move, return to entrance, lower eye height, level horizon, reduced motion, and edit recovery', () => {
    const model = makeReturningCourtFixture();
    const walker = createWalker(model, {
        initialPose: { x: -4.0, z: 12.0, yaw: -Math.PI / 2, pitch: 0.15 },
    });

    // Level horizon zeroes pitch for clean architectural verticals
    walker.setLevelHorizon(true);
    assert.equal(walker.getPose().pitch, 0);
    walker.setLevelHorizon(false);

    // Accessible lower eye height (1.20 m)
    walker.setReducedMotion(true);
    walker.setAccessibleEyeHeight(true);
    assert.equal(walker.getPose().eyeHeight, 1.2);
    assert.ok(Math.abs(walker.getPose().y - 1.2) < 1e-6);
    walker.setAccessibleEyeHeight(false);
    assert.equal(walker.getPose().eyeHeight, 1.6);

    // Click-to-walk with obstacle-aware steering (around circular pier at (0, 12))
    walker.setReducedMotion(false);
    const targetRes = walker.setWalkTarget(4.0, 12.0);
    assert.equal(targetRes.ok, true);
    assert.ok(targetRes.target.markerPose, 'Click-to-walk must expose visible landing marker pose');

    for (let i = 0; i < 600; i++) {
        walker.step(1 / 60);
        if (!walker.getWalkTarget()) break;
    }
    const arrived = walker.getPose();
    assert.ok(Math.hypot(arrived.x - 4.0, arrived.z - 12.0) < 0.2, `Expected arrival near (4,12), got (${arrived.x.toFixed(2)}, ${arrived.z.toFixed(2)})`);

    // Undo move restores exact prior position (-4, 12)
    const undone = walker.undoMove();
    assert.equal(undone.ok, true);
    assert.ok(Math.hypot(undone.pose.x - -4.0, undone.pose.z - 12.0) < 1e-4);

    // Return to entrance
    const ret = walker.returnToEntrance();
    assert.equal(ret.ok, true);
    assert.ok(Math.hypot(ret.pose.x - -9.0, ret.pose.z - 12.0) < 1e-4);

    // Edit recovery: place a new solid pier right on top of the visitor at (-9, 12)
    const editedModel = structuredClone(model);
    editedModel.circulation.obstacles.push({
        id: 'obs-new-edit-pier',
        elementId: 'el-new-pier',
        kind: 'box',
        x: -9.0,
        z: 12.0,
        w: 1.4,
        d: 1.4,
        yMin: 0,
        yMax: 3.1,
    });

    const recovery = walker.applyModelUpdate(editedModel);
    assert.equal(recovery.moved, true);
    assert.equal(recovery.sameRoom, true, 'Edit recovery should keep visitor inside the same room when possible');
    assert.ok(recovery.distanceMoved > 0.5 && recovery.distanceMoved < 3.0);
    assert.ok(typeof recovery.notice === 'string' && recovery.notice.length > 10);
    assert.equal(isPositionValid(editedModel, recovery.pose.x, recovery.pose.z).valid, true);

    // Unchanged spot preserves exact pose
    const unchanged = recoverPoseAfterEdit(model, { x: 6.0, y: 1.6, z: 12.0, yaw: 0, pitch: 0, roomId: 'rm-entry-south' });
    assert.equal(unchanged.moved, false);
    assert.equal(unchanged.distanceMoved, 0);
});

test('inspect mode preserves pose, picks elements/provenance at ray, and finds earlier occurrences', () => {
    const model = makeReturningCourtFixture();
    const walker = createWalker(model, {
        initialPose: { x: -15.2, z: 8.24, yaw: -Math.PI / 2, pitch: 0.0 },
    });

    walker.setMode('inspect');
    const frozen = walker.getPose();
    walker.step(0.1, { forward: 1, right: 1, lookDeltaYaw: 0.5 });
    const after = walker.getPose();
    assert.deepEqual([after.x, after.y, after.z, after.yaw, after.pitch], [frozen.x, frozen.y, frozen.z, frozen.yaw, frozen.pitch]);

    // Cast ray East (+X) from (-15.2, 1.6, 8.24) into Bay 33 sealed reveal
    const dir = directionFromAngles(frozen.yaw, frozen.pitch);
    const pick = pickElementAtRay(model, [frozen.x, frozen.y, frozen.z], dir);
    assert.ok(pick, 'Expected ray to pick Bay 33 wall');
    assert.equal(pick.elementId, 'el-wall-bay33');
    assert.equal(pick.openingId, 'op-bay-33-b-sealed');
    assert.equal(pick.roomId, 'rm-west-break');
    assert.ok(pick.provenance.length >= 1);
    assert.equal(pick.provenance[0].rule, 'motifs');

    // Ask "Show the earlier occurrence" for Bay 33 sealed reveal
    const earlier = findEarlierOccurrence(model, 'el-wall-bay33');
    assert.equal(earlier.found, true);
    assert.equal(earlier.earlierElementId, 'el-wall-south-bay04');
    assert.equal(earlier.earlierOpeningId, 'op-bay-04-b');
});

test('physical sightline raychecker proves Entry concealment, Return low cut, and Lantern baffle occlusion', () => {
    const model = makeReturningCourtFixture();

    // 1. Entry conceals the court before turning
    const entryToCourt = verifySightline(model, [-9.0, 1.6, 16.8], [-5.0, 1.2, 4.0]);
    assert.equal(entryToCourt.clear, false, 'Entry must conceal the planted court before turning');
    assert.equal(entryToCourt.blockedBy, 'el-wall-entry-screen');

    // 2. Return Room low cut has unobstructed line of sight to reverse side of Entry bronze threshold 6m East
    const returnLowCut = verifySightline(model, [-15.0, 1.6, 12.4], [-9.0, 0.85, 14.55], {
        targetElementId: 'el-threshold-entry',
    });
    assert.equal(returnLowCut.clear, true, `Return low cut must be unobstructed (blockedBy=${returnLowCut.blockedBy})`);
    assert.ok(returnLowCut.traversedOpeningIds.includes('op-return-cut'));

    // Higher ray hitting the solid upper return screen above Y=1.85m must be blocked
    const returnBlockedHigh = verifySightline(model, [-15.0, 2.6, 12.4], [-9.0, 2.6, 14.55]);
    assert.equal(returnBlockedHigh.clear, false);
    assert.equal(returnBlockedHigh.blockedBy, 'el-screen-return');

    // 3. Lantern high east aperture illuminates West wall (glazing excluded), while drop beam/baffle occludes approach
    const sunToWestWall = verifySightline(model, [-11.5, 9.0, -3.0], [-17.55, 5.5, -4.1], {
        targetElementId: 'el-wall-lantern-west',
    });
    assert.equal(sunToWestWall.clear, true, 'East lantern shaft must illuminate far West wall unobstructed');

    const approachToSky = verifySightline(model, [-15.0, 1.6, -9.8], [-12.15, 9.0, -3.0]);
    assert.equal(approachToSky.clear, false, 'Approach station must NOT see sky opening before passing drop beam/baffle');

    const revealToSky = verifySightline(model, [-15.0, 1.6, -3.5], [-12.15, 9.0, -3.0]);
    assert.equal(revealToSky.clear, true, 'Inside lantern chamber past baffle, sky opening must be clearly visible');

    // Batch verifyModelSightlines check
    const all = verifyModelSightlines(model);
    assert.equal(all.ok, true, 'All declared model sightlines must pass');
    assert.equal(all.results.length, 2);
});

test('T-02 & T-08: live Returning Court stepFollowWalk traverses all 6 beats, preserves upward lantern pitch, and resolves smallest interior room', () => {
    const analysis = analyzeEvents(demonstrationForces());
    const model = generateBuildingModel(analysis, returningCourtExampleRecipe());
    const walker = createWalker(model, { levelHorizon: true });

    // 1. stepFollowWalk across full duration [0..durationSec] visits all 6 beats without jamming
    const tour = walker.getTour();
    const visitedRooms = new Set();
    const positions = [];
    let maxLanternPitch = 0;

    for (let i = 0; i <= 24; i++) {
        const t = (tour.durationSec * i) / 24;
        const pose = walker.stepFollowWalk(t);
        positions.push([pose.x, pose.z]);
        if (pose.roomId) visitedRooms.add(pose.roomId);
        if (pose.roomId === 'rm-west-lantern' && pose.pitch > maxLanternPitch) {
            maxLanternPitch = pose.pitch;
        }
        const cl = minObstacleClearance(model, pose.x, pose.z, pose.floorY);
        assert.ok(
            cl.clearance >= WALKER_DEFAULTS.radius - 1e-3,
            `stepFollowWalk at t=${t.toFixed(1)}s collided with ${cl.nearestObstacleId} (clear=${cl.clearance.toFixed(3)}m)`,
        );
    }

    // Verify full-loop traversal (not frozen at entry)
    let pathLen = 0;
    for (let i = 1; i < positions.length; i++) {
        pathLen += Math.hypot(positions[i][0] - positions[i - 1][0], positions[i][1] - positions[i - 1][1]);
    }
    assert.ok(pathLen > 85, `Expected full loop traversal > 85m, got ${pathLen.toFixed(1)}m`);
    assert.ok(visitedRooms.has('rm-entry-south'), 'Must visit Entry/South gallery');
    assert.ok(visitedRooms.has('rm-east-gallery'), 'Must visit East gallery');
    assert.ok(visitedRooms.has('rm-north-bright'), 'Must visit North split');
    assert.ok(visitedRooms.has('rm-west-lantern'), 'Must visit West Lantern');
    assert.ok(visitedRooms.has('rm-return'), 'Must visit Return room');

    // 2. sampleAtProgress(0..1) maps cleanly across the full tour
    const pStart = tour.sampleAtProgress(0);
    const pMid = tour.sampleAtProgress(0.5);
    const pEnd = tour.sampleAtProgress(1);
    assert.ok(pMid.s > pStart.s + 30, 'Mid-progress must advance along route');
    assert.ok(pEnd.s > pMid.s + 30, 'End-progress must reach Return Room');

    // 3. levelHorizon preserves intentional upward architectural reveal pitches (CAM-09)
    const cam09 = walker.jumpToCamera('CAM-09-LANTERN-REVEAL');
    assert.equal(cam09.ok, true);
    assert.ok(cam09.pose.pitch > 0.8, `CAM-09 upward reveal pitch must not be zeroed (got ${cam09.pose.pitch})`);
    assert.equal(cam09.pose.roomId, 'rm-west-lantern');

    // 4. findActiveRoom prioritizes smallest-volume interior room over larger outer/exterior rooms
    const nestedModel = {
        rooms: [
            { id: 'rm-outer-site', name: 'Outer Forecourt', kind: 'covered-exterior', polygonXZ: [[-20, -20], [20, -20], [20, 20], [-20, 20]], floorY: 0, ceilingY: null, clearVolumeM3: 5000 },
            { id: 'rm-large-hall', name: 'Large Hall', kind: 'interior', polygonXZ: [[-10, -10], [10, -10], [10, 10], [-10, 10]], floorY: 0, ceilingY: 6, clearVolumeM3: 2400 },
            { id: 'rm-quiet-alcove', name: 'Quiet Side Alcove', kind: 'interior', polygonXZ: [[-2, -2], [2, -2], [2, 2], [-2, 2]], floorY: 0, ceilingY: 2.55, clearVolumeM3: 40.8 },
        ],
        circulation: { floors: [], obstacles: [] },
    };
    const found = findActiveRoom(nestedModel, 0, 1.6, 0);
    assert.equal(found?.id, 'rm-quiet-alcove');

    // 5. jumpToCamera accepts direct pose objects (for reverse walk & arbitrary critic cameras)
    const customJump = walker.jumpToCamera({ position: [3.5, 1.42, 2.5], yaw: 1.25, pitch: 0.28 });
    assert.equal(customJump.ok, true);
    assert.ok(Math.abs(customJump.pose.x - 3.5) < 1e-6);
    assert.ok(Math.abs(customJump.pose.y - 1.42) < 1e-6);
    assert.ok(Math.abs(customJump.pose.z - 2.5) < 1e-6);
    assert.ok(Math.abs(customJump.pose.pitch - 0.28) < 1e-4);
});
