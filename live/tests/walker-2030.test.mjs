import test from 'node:test';
import assert from 'node:assert/strict';
import { demonstrationForces } from '../audio.mjs';
import { analyzeAudio, analyzeEvents } from '../maker/analysis.mjs';
import { PROPOSAL_IDS, generateBuildingModel, returningCourtExampleRecipe } from '../maker/proposals.mjs';
import { defaultRecipe } from '../maker/schema.mjs';
import {
    createWalker, evaluateFloorElevation, isPositionValid, sweepMove, WALKER_DEFAULTS,
} from '../maker/walker.mjs';

const radius = WALKER_DEFAULTS.radius;
const plane = { bounds: [-5, 5, -5, 5] };
const scene = (obstacles, floors = [plane]) => ({ circulation: { floors, obstacles } });
const seed = 0x2030cafe;
function randomSource() {
    let x = seed;
    return () => (x = (Math.imul(x, 1664525) + 1013904223) >>> 0) / 2 ** 32;
}

test('seed 0x2030cafe • grazing chords clear the pier between both endpoints', () => {
    const random = randomSource();
    for (let i = 0; i < 512; i++) {
        const angle = 2 * Math.PI * random(), r = 0.03 + 0.4 * random();
        const cos = Math.cos(angle), sin = Math.sin(angle);
        const model = scene([{ id: 'pier', kind: 'circle', x: 0, z: 0, r }]);
        const h = radius + r - 0.00034, half = 0.024;
        const x = h * cos + half * sin, z = h * sin - half * cos;
        const p = sweepMove(model, x, z, 0, -2 * half * sin, 2 * half * cos);
        // Independent closest point on the accepted chord, including interior minima.
        const dx = p.x - x, dz = p.z - z;
        const u = Math.max(0, Math.min(1, -(x * dx + z * dz) / (dx * dx + dz * dz || 1)));
        assert.ok(Math.hypot(x + u * dx, z + u * dz) >= radius + r - 1e-5, 'case ' + i);
        assert.ok(p.collided && p.slid && p.hitObstacleIds.includes('pier'), 'case ' + i);
    }
});

test('thin box and segment walls resist coarse commands and reject unbounded travel', () => {
    for (const obstacle of [
        { kind: 'box', x: 0, z: 0, w: 0.002, d: 6 },
        { kind: 'segment', a: [0, -3], b: [0, 3], r: 0.001 },
    ]) {
        const model = scene([obstacle]);
        for (const side of [-1, 1]) {
            const p = sweepMove(model, side, 0, 0, -side * 2, 0, { maxSubstep: 2 });
            assert.ok(p.collided && p.x * side >= radius + 0.001 - 1e-5);
        }
        for (const dx of [Infinity, -Infinity, NaN, Number.MAX_VALUE]) {
            const p = sweepMove(model, -1, 0, 0, dx, 0);
            assert.equal(p.x, -1);
            assert.equal(p.collided, true);
        }
    }
});

test('no skipping voids, low ceilings, unwalkable strips, tall steps or concave notches', () => {
    const left = { bounds: [-2, -0.01, -1, 1] };
    const right = { bounds: [0.01, 2, -1, 1] };
    const middle = { bounds: [-0.01, 0.01, -1, 1] };
    const notch = { polygonXZ: [[-2, -1], [2, -1], [2, 1], [0.01, 1],
        [0.01, -0.2], [-0.01, -0.2], [-0.01, 1], [-2, 1]] };
    for (const floors of [
        [left, right], [notch], [left, right, { ...middle, clearHeight: 2 }],
        [left, right, { polygonXZ: [[0, 0.0005], [-1, 1], [1, 1]] }],
        [left, right, { ...middle, walkable: false }], [left, right, { ...middle, elevation: 0.56 }],
    ]) {
        const p = sweepMove(scene([], floors), -0.025, 0, 0, 0.05, 0);
        assert.ok(p.collided && p.x < 0);
    }
    const seam = sweepMove(scene([], [left, right, middle]), -0.025, 0, 0, 0.05, 0);
    assert.equal(seam.x, 0.025);
    assert.equal(seam.collided, false);
});

test('both guide clocks stop before an invalid chord even if destination is safe', () => {
    const model = scene([{ kind: 'box', x: 0, z: 0, w: 0.01, d: 6 }]);
    model.circulation.waypoints = [{ x: -1, z: 0 }, { x: 1, z: 0 }];
    const walker = createWalker(model);
    const tour = walker.getTour();
    assert.ok(tour.blockedAt > 0 && tour.blockedAt < tour.totalLengthM);
    const seek = walker.stepFollowWalk(1, { normalized: true });
    const frame = walker.step(0, { musicTimeSec: tour.durationSec });
    assert.ok(seek.blocked && seek.x <= -radius);
    assert.equal(frame.collided, true);
    assert.equal(frame.pose.x, seek.x);
});

test('an edit that seals the entrance cannot restore it through undo or home', () => {
    const w = createWalker(scene([]), { reducedMotion: true });
    assert.equal(w.setWalkTarget(2, 0).ok, true);
    assert.equal(w.setWalkTarget(0, 0).ok, true);
    const edited = scene([{ kind: 'circle', x: 0, z: 0, r: 0.5 }]);
    const recovery = w.applyModelUpdate(edited);
    assert.equal(recovery.moved, true);
    assert.equal(w.undoMove().pose.x, 2);
    for (const p of [recovery.pose, w.returnToEntrance().pose, createWalker(edited).getPose()]) {
        assert.ok(Math.hypot(p.x, p.z) >= radius + 0.5 - 1e-5);
    }
    assert.equal(w.setWalkTarget(NaN, 0).ok, false);
});

const bwv = analyzeEvents(demonstrationForces());
const silence = analyzeAudio(new Float32Array(32000), 8000);
for (const id of PROPOSAL_IDS) {
    test(id + ' • every authored route supports forward and backward seeks and seeded free motion', () => {
        const random = randomSource();
        for (const analysis of [bwv, silence]) {
            const recipe = id === 'returning-court' ? returningCourtExampleRecipe() : defaultRecipe(id);
            const model = generateBuildingModel(analysis, recipe);
            function check(p, label, minimum = radius - 1e-5) {
                const c = isPositionValid(model, p.x, p.z, { refY: p.floorY, maxStepDelta: 1e-6 });
                assert.ok(c.valid && c.clearance >= minimum, label + ' ' + (c.reason || c.nearestObstacleId));
                assert.ok([p.x, p.y, p.z, p.yaw, p.pitch, p.floorY].every(Number.isFinite), label);
                assert.equal(p.y, p.floorY + p.eyeHeight, label);
            }
            for (const { id: routeId } of model.circulation.routes) {
                const w = createWalker(model, { routeId, accessibleEyeHeightActive: analysis === silence });
                const tour = w.getTour();
                assert.equal(tour.routeId, routeId);
                assert.equal(tour.blockedAt, null, routeId);
                for (let i = 0; i <= 128; i++) {
                    const u = i < 2 ? i : random();
                    const pose = w.stepFollowWalk(u, { normalized: true });
                    const timed = w.step(0, { musicTimeSec: u * tour.durationSec }).pose;
                    assert.equal(pose.blocked, false);
                    check(pose, routeId + ' seek ' + i, 0.55 - 1e-5);
                    assert.deepEqual([pose.x, pose.y, pose.z], [timed.x, timed.y, timed.z]);
                }
                w.setMode('free');
                for (let i = 0; i < 128; i++) {
                    const dt = [1 / 60, 0.25, 1][i % 3];
                    const { pose } = w.step(dt, {
                        forward: 1, right: 2 * random() - 1, lookDeltaYaw: random() - 0.5,
                    });
                    check(pose, routeId + ' walk ' + i);
                }
            }
        }
    });
}

test('Terrace final flight agrees with tread tops and permits a complete round trip', () => {
    const m = generateBuildingModel(bwv, defaultRecipe('excavated-terrace'));
    const floor = m.circulation.floors.find(f => f.id === 'fl-c-ch3');
    const treads = m.elements.filter(el => el.id.startsWith('el-c-final-tread-'));
    assert.equal(treads.length, 4);
    for (const tread of treads) {
        const z = tread.solid.origin[2];
        assert.ok(Math.abs(evaluateFloorElevation(floor, 0, z).exactStepY - tread.bounds.high[1]) < 1e-6);
    }
    const down = sweepMove(m, 0, 13.5, 3.6, 0, -24);
    const up = sweepMove(m, down.x, down.z, down.floorY, 0, 24);
    assert.ok(Math.abs(down.z + 10.5) < 1e-6 && down.floorY === 0);
    assert.ok(Math.abs(up.z - 13.5) < 1e-6 && up.floorY === 3.6);
});
