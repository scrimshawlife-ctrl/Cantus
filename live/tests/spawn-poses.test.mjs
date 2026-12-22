// Pure unit tests for spawn poses and room-label agreement across all 17 designs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
    PROPOSAL_IDS,
    generateBuildingModel,
    returningCourtExampleRecipe,
} from '../maker/proposals.mjs';
import { defaultRecipe } from '../maker/schema.mjs';
import {
    createWalker,
    directionFromAngles,
    findActiveRoom,
    getEntrancePose,
    isPositionValid,
    lookAtAngles,
    wrapAngle,
} from '../maker/walker.mjs';
import { findRoomAtPoint } from '../maker/experience/shared.mjs';
import { tessellateBuildingModel } from '../maker/craft.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const MAIN_SRC = readFileSync(resolve(__dirname, '../main.mjs'), 'utf8');

function modelFor(proposalId) {
    const recipe =
        proposalId === 'returning-court'
            ? returningCourtExampleRecipe()
            : defaultRecipe(proposalId);
    return generateBuildingModel(null, recipe);
}

function rayTessDistance(tess, origin, dir, maxT = 60) {
    let bestT = maxT;
    let bestMat = null;
    for (const [mat, pos] of Object.entries(tess.buffers || {})) {
        if (!pos || mat === 'glazing_clear' || mat === 'water_basin') continue;
        for (let i = 0; i < pos.length; i += 9) {
            const ax = pos[i];
            const ay = pos[i + 1];
            const az = pos[i + 2];
            const e1x = pos[i + 3] - ax;
            const e1y = pos[i + 4] - ay;
            const e1z = pos[i + 5] - az;
            const e2x = pos[i + 6] - ax;
            const e2y = pos[i + 7] - ay;
            const e2z = pos[i + 8] - az;
            const px = dir[1] * e2z - dir[2] * e2y;
            const py = dir[2] * e2x - dir[0] * e2z;
            const pz = dir[0] * e2y - dir[1] * e2x;
            const det = e1x * px + e1y * py + e1z * pz;
            if (Math.abs(det) < 1e-9) continue;
            const inv = 1 / det;
            const tx = origin[0] - ax;
            const ty = origin[1] - ay;
            const tz = origin[2] - az;
            const u = (tx * px + ty * py + tz * pz) * inv;
            if (u < -1e-6 || u > 1 + 1e-6) continue;
            const qx = ty * e1z - tz * e1y;
            const qy = tz * e1x - tx * e1z;
            const qz = tx * e1y - ty * e1x;
            const v = (dir[0] * qx + dir[1] * qy + dir[2] * qz) * inv;
            if (v < -1e-6 || u + v > 1 + 1e-6) continue;
            const t = (e2x * qx + e2y * qy + e2z * qz) * inv;
            if (t > 1e-3 && t < bestT) {
                bestT = t;
                bestMat = mat;
            }
        }
    }
    return { distance: bestT, material: bestMat };
}

function primaryRouteWaypoints(model) {
    const routes = model.circulation?.routes || [];
    const wps = model.circulation?.waypoints || [];
    const wpById = new Map(wps.map((w) => [w.id, w]));
    const primary = routes.find((r) => r.kind === 'primary' || r.id === 'route-primary') || routes[0];
    const wp0 = primary?.waypointIds?.[0] ? wpById.get(primary.waypointIds[0]) : wps[0];
    const wp1 = primary?.waypointIds?.[1] ? wpById.get(primary.waypointIds[1]) : wps[1];
    return { wp0, wp1 };
}

test('all 17 designs spawn at a valid first-waypoint pose with matching room and >= 2 m open view', () => {
    assert.equal(PROPOSAL_IDS.length, 17);
    for (const id of PROPOSAL_IDS) {
        const model = modelFor(id);
        const tess = tessellateBuildingModel(model, { quality: 'default', clayMode: false });
        const entry = getEntrancePose(model);
        const { wp0, wp1 } = primaryRouteWaypoints(model);

        assert.ok(wp0, `${id} must have a primary route first waypoint`);
        assert.ok(Math.hypot(entry.x - wp0.x, entry.z - wp0.z) < 0.05, `${id} entry should match wp0`);

        const valid = isPositionValid(model, entry.x, entry.z, { refY: entry.floorY });
        assert.equal(valid.valid, true, `${id} entrance invalid: ${valid.reason}`);

        const activeRoom = findActiveRoom(model, entry.x, entry.y, entry.z);
        const shellRoom = findRoomAtPoint(model, entry.x, entry.z, entry.y);
        assert.ok(activeRoom, `${id} entrance must be inside a defined room`);
        assert.equal(entry.roomId, activeRoom.id, `${id} getEntrancePose().roomId must match findActiveRoom`);
        assert.equal(entry.roomName, activeRoom.name, `${id} getEntrancePose().roomName must match findActiveRoom`);
        assert.equal(shellRoom?.id, activeRoom.id, `${id} shell room must match findActiveRoom`);

        if (wp1) {
            const expectedYaw = lookAtAngles([wp0.x, wp0.y, wp0.z], [wp1.x, wp1.y, wp1.z]).yaw;
            const yawErr = Math.abs(wrapAngle(entry.yaw - expectedYaw));
            assert.ok(yawErr < 0.15, `${id} yaw (${entry.yaw}) should face along route (${expectedYaw})`);
        }

        const forward = directionFromAngles(entry.yaw, 0);
        const hit = rayTessDistance(tess, [entry.x, entry.y, entry.z], forward, 50);
        assert.ok(
            hit.distance >= 2.0,
            `${id} entrance open view must be >= 2.0 m, got ${hit.distance.toFixed(2)} m (${hit.material})`,
        );

        const walkerPose = createWalker(model).getPose();
        assert.equal(walkerPose.roomId, activeRoom.id, `${id} walker roomId must match`);
        assert.equal(walkerPose.roomName, activeRoom.name, `${id} walker roomName must match`);
    }
});

test('findActiveRoom returns null outside all defined room polygons instead of falling back to floor roomId', () => {
    const rome = modelFor('rome');
    // Coordinates observed in RC 14 after switching returning-court -> rome:
    // outside both Rotunda (z <= 10.097) and Portico (|x| <= 11.25, z >= 11.539),
    // yet still inside fl-main bounding box which carries roomId: 'rm-rome-1'.
    const outsideRoom = findActiveRoom(rome, -11.61, 1.6, 12.0);
    assert.equal(
        outsideRoom,
        null,
        `Outside Pantheon Rotunda & Portico must not claim ${outsideRoom?.name}`,
    );

    // Inside Rotunda still returns Rotunda
    const insideRoom = findActiveRoom(rome, 0, 1.6, 0);
    assert.equal(insideRoom?.id, 'rm-rome-1');
    assert.equal(insideRoom?.name, 'Rotunda');

    // Models without room polygons may still fall back to floor roomId
    const floorOnly = {
        rooms: [{ id: 'rm-a', name: 'Hall A', kind: 'interior' }],
        circulation: {
            floors: [
                {
                    id: 'fl-a',
                    roomId: 'rm-a',
                    polygonXZ: [[-5, -5], [5, -5], [5, 5], [-5, 5]],
                    elevationFn: { kind: 'flat', y: 0 },
                    walkable: true,
                },
            ],
            obstacles: [],
        },
    };
    assert.equal(findActiveRoom(floorOnly, 0, 1.6, 0)?.id, 'rm-a');
});

test('getEntrancePose derives yaw from route direction when wp0.yaw is omitted', () => {
    const model = {
        rooms: [
            {
                id: 'rm-test',
                name: 'Test Room',
                kind: 'interior',
                polygonXZ: [[-10, -10], [10, -10], [10, 10], [-10, 10]],
                floorY: 0,
                ceilingY: 5,
            },
        ],
        circulation: {
            floors: [
                {
                    id: 'fl-test',
                    roomId: 'rm-test',
                    polygonXZ: [[-10, -10], [10, -10], [10, 10], [-10, 10]],
                    elevationFn: { kind: 'flat', y: 0 },
                    walkable: true,
                },
            ],
            obstacles: [],
            routes: [{ id: 'route-primary', kind: 'primary', name: 'Main', waypointIds: ['w0', 'w1'] }],
            waypoints: [
                { id: 'w0', x: 0, y: 1.6, z: 5, roomId: 'rm-stale' },
                { id: 'w1', x: 5, y: 1.6, z: 5, roomId: 'rm-test' },
            ],
        },
    };
    const entry = getEntrancePose(model);
    assert.equal(entry.roomId, 'rm-test');
    assert.equal(entry.roomName, 'Test Room');
    // Facing +X (East) in Three.js YXZ convention is yaw = -PI/2
    assert.ok(Math.abs(wrapAngle(entry.yaw - (-Math.PI / 2))) < 1e-6, `Expected -PI/2, got ${entry.yaw}`);
});

test('jumpToCamera preserves explicit fov and resets to default when omitted', () => {
    const model = modelFor('rome');
    const walker = createWalker(model);
    assert.equal(walker.getPose().fov, 60);
    const saved = walker.jumpToCamera({ x: 2.35, y: 1.6, z: -1.45, yaw: -1.12, pitch: 0.24, fov: 54 });
    assert.equal(saved.ok, true);
    assert.equal(saved.pose.fov, 54);
    assert.equal(walker.getPose().fov, 54);
    const entry = getEntrancePose(model);
    walker.jumpToCamera(entry);
    assert.equal(walker.getPose().fov, 60);
});

test('jumpToCamera and snapshotPose return null room outside all room polygons instead of stale or floor room', () => {
    const rome = modelFor('rome');
    const walker = createWalker(rome);
    // Exterior apron point outside both Rotunda and Portico polygons
    const jumped = walker.jumpToCamera({ x: -11.61, y: 1.6, z: 12.0, yaw: 0, pitch: 0 });
    assert.equal(jumped.ok, true);
    assert.equal(jumped.pose.roomId, null, 'jumpToCamera outside all room polygons must have roomId=null');
    assert.equal(jumped.pose.roomName, null, 'jumpToCamera outside all room polygons must have roomName=null');
    const snap = walker.getPose();
    assert.equal(snap.roomId, null, 'snapshotPose outside all room polygons must not retain stale roomId');
    assert.equal(snap.roomName, null, 'snapshotPose outside all room polygons must not retain stale roomName');
});

test('shortcuts reducer labels exterior pose as Exterior instead of keeping stale room name', async () => {
    const { createExperienceState, reduceExperienceState } = await import('../maker/experience/shortcuts.mjs');
    const rome = modelFor('rome');
    const s0 = createExperienceState({ model: rome });
    assert.equal(s0.currentRoomName, 'Rotunda');

    const sExt = reduceExperienceState(s0, { type: 'SET_POSE', pose: { x: -11.61, y: 1.6, z: 12.0, yaw: 0, pitch: 0 } }, { model: rome });
    assert.equal(sExt.currentRoomId, null);
    assert.equal(sExt.currentRoomName, 'Exterior');

    const sSync = reduceExperienceState(
        s0,
        { type: 'SYNC_PROJECT', model: rome, pose: { x: -11.61, y: 1.6, z: 12.0, yaw: 0, pitch: 0 } },
        { model: rome },
    );
    assert.equal(sSync.currentRoomId, null);
    assert.equal(sSync.currentRoomName, 'Exterior');
});

test('live/main.mjs does not special-case returning-court when initializing a design without a saved pose', () => {
    assert.ok(
        !MAIN_SRC.includes("else if (revision.model.proposalId === 'returning-court')"),
        'live/main.mjs must not only reset camera pose for returning-court',
    );
});
