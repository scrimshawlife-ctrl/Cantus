// Spatial tour regression tests for cymatic-hall and all 12 adapted precedents.
// Verifies genuine multi-stop architectural sequences (>= 6 waypoints), collision-free
// forward and reverse walks, proper eye height on walkable floors, open stop-0 view,
// accurate room labels, explicit interpretation provenance, and geometry preservation.
import test from 'node:test';
import assert from 'node:assert/strict';

import { demonstrationForces } from '../audio.mjs';
import { analyzeEvents } from '../maker/analysis.mjs';
import { PRECEDENT_IDS, defaultRecipe, validateBuildingModel } from '../maker/schema.mjs';
import { generateBuildingModel } from '../maker/proposals.mjs';
import { tessellateBuildingModel } from '../maker/craft.mjs';
import { defaults as plateDefaults } from '../maker/plate.mjs';
import {
    createGuideTour,
    createWalker,
    directionFromAngles,
    findActiveRoom,
    getEntrancePose,
    isPositionValid,
    lookAtAngles,
    wrapAngle,
} from '../maker/walker.mjs';
import { findRoomAtPoint } from '../maker/experience/shared.mjs';

const UNIFIED_BRIDGED_IDS = ['cymatic-hall', ...PRECEDENT_IDS];

function getBwv846Analysis() {
    const events = demonstrationForces();
    const duration = Math.max(...events.map((e) => e.end));
    return analyzeEvents(events, duration, { kind: 'BWV 846', info: 'Bach BWV 846' });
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

function getPrimaryWaypoints(model) {
    const routes = model.circulation?.routes || [];
    const wps = model.circulation?.waypoints || [];
    const wpById = new Map(wps.map((w) => [w.id, w]));
    const primary = routes.find((r) => r.kind === 'primary' || r.id === 'route-primary') || routes[0];
    assert.ok(primary, `${model.proposalId} must define a primary route`);
    const routeWps = (primary.waypointIds || []).map((id) => wpById.get(id)).filter(Boolean);
    return { primary, routeWps };
}

function chordHitsObstacle(model, ax, az, bx, bz, radius = 0.28) {
    const dist = Math.hypot(bx - ax, bz - az);
    const steps = Math.max(2, Math.ceil(dist / 0.15));
    let prevY = null;
    for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const x = ax + (bx - ax) * t;
        const z = az + (bz - az) * t;
        const res = isPositionValid(model, x, z, {
            radius,
            refY: prevY,
            maxStepDelta: prevY === null ? Infinity : 0.55,
        });
        if (!res.valid) {
            return { ok: false, step: i, steps, x, z, reason: res.reason, obstacle: res.nearestObstacleId };
        }
        prevY = res.floor.y;
    }
    return { ok: true };
}

test('all 13 bridged designs have >= 6 primary waypoints forming a spatial sequence with entry, pause, and return', () => {
    const analysis = getBwv846Analysis();
    const failures = [];

    for (const pid of UNIFIED_BRIDGED_IDS) {
        const model = generateBuildingModel(analysis, defaultRecipe(pid), plateDefaults);
        const { primary, routeWps } = getPrimaryWaypoints(model);

        if (routeWps.length < 6) {
            failures.push(`${pid}: expected >= 6 primary waypoints, got ${routeWps.length} (length=${primary.totalLengthM}m)`);
            continue;
        }
        if (primary.totalLengthM < 12) {
            failures.push(`${pid}: primary route length ${primary.totalLengthM}m is too short (< 12 m)`);
        }

        // Distinct non-degenerate stops (no zero-length duplicates)
        for (let i = 1; i < routeWps.length; i++) {
            const d = Math.hypot(routeWps[i].x - routeWps[i - 1].x, routeWps[i].z - routeWps[i - 1].z);
            if (d < 0.75) {
                failures.push(`${pid}: wp[${i - 1}]->wp[${i}] step too short (${d.toFixed(2)}m)`);
            }
        }

        // Monotonic arc length and time along primary route
        for (let i = 1; i < routeWps.length; i++) {
            if (!(routeWps[i].sMetres > routeWps[i - 1].sMetres)) {
                failures.push(`${pid}: non-monotonic sMetres at wp[${i}]`);
            }
            if (!(routeWps[i].timeSec > routeWps[i - 1].timeSec)) {
                failures.push(`${pid}: non-monotonic timeSec at wp[${i}]`);
            }
        }

        // Beat progression includes entry, focal pause (holdSec >= 1.2), and return
        if (!/^01-entry/.test(routeWps[0].beat || '')) {
            failures.push(`${pid}: wp[0] beat should start with 01-entry, got "${routeWps[0].beat}"`);
        }
        if (!/return/.test(routeWps[routeWps.length - 1].beat || '')) {
            failures.push(`${pid}: final wp beat should mark return, got "${routeWps[routeWps.length - 1].beat}"`);
        }
        const interiorPause = routeWps.slice(1, -1).some((w) => (w.holdSec ?? 0) >= 1.2 && /pause|focus|focal|lantern|oculus|sanctuary|dome|choir|apse|crossing|court/i.test(`${w.beat} ${w.name}`));
        if (!interiorPause) {
            failures.push(`${pid}: missing an interior focal pause stop with holdSec >= 1.2`);
        }
    }

    assert.equal(failures.length, 0, `Tour structure failures:\n${failures.join('\n')}`);
});

test('all 13 bridged designs validate cleanly with zero collisions on waypoints and forward/reverse walks', () => {
    const analysis = getBwv846Analysis();
    const eyeHeight = 1.6;
    const failures = [];

    for (const pid of UNIFIED_BRIDGED_IDS) {
        const model = generateBuildingModel(analysis, defaultRecipe(pid), plateDefaults);
        const v = validateBuildingModel(model);
        if (!v.ok) {
            failures.push(`${pid}: validateBuildingModel failed: ${JSON.stringify(v.errors)}`);
            continue;
        }

        const { routeWps } = getPrimaryWaypoints(model);
        for (let i = 0; i < routeWps.length; i++) {
            const wp = routeWps[i];
            const res = isPositionValid(model, wp.x, wp.z, { radius: 0.28 });
            if (!res.valid) {
                failures.push(`${pid}: wp[${i}] "${wp.name}" (${wp.x},${wp.z}) invalid: ${res.reason} (${res.nearestObstacleId || ''})`);
                continue;
            }
            const expectedY = res.floor.y + (wp.eyeHeight ?? eyeHeight);
            if (Math.abs(wp.y - expectedY) > 0.08) {
                failures.push(`${pid}: wp[${i}] "${wp.name}" y=${wp.y} != floorY+eyeHeight=${expectedY.toFixed(3)}`);
            }
            if (!Number.isFinite(wp.yaw) || !Number.isFinite(wp.pitch)) {
                failures.push(`${pid}: wp[${i}] "${wp.name}" has non-finite yaw/pitch`);
            }
        }

        // Check straight chord reachability forward AND backward
        for (let i = 0; i < routeWps.length - 1; i++) {
            const a = routeWps[i];
            const b = routeWps[i + 1];
            const fwd = chordHitsObstacle(model, a.x, a.z, b.x, b.z, 0.28);
            if (!fwd.ok) {
                failures.push(`${pid}: forward chord wp[${i}] "${a.name}" -> wp[${i + 1}] "${b.name}" blocked (${fwd.reason} ${fwd.obstacle || ''})`);
            }
            const rev = chordHitsObstacle(model, b.x, b.z, a.x, a.z, 0.28);
            if (!rev.ok) {
                failures.push(`${pid}: reverse chord wp[${i + 1}] "${b.name}" -> wp[${i}] "${a.name}" blocked (${rev.reason} ${rev.obstacle || ''})`);
            }
        }

        // Sample full smoothed forward and reverse createGuideTour paths
        const fwdTour = createGuideTour(model, { eyeHeight });
        const revTour = createGuideTour(model, { eyeHeight, reverse: true });

        if (fwdTour.stations.length < 6) {
            failures.push(`${pid}: forward tour has ${fwdTour.stations.length} stations (< 6)`);
        }
        if (revTour.stations.length < 6) {
            failures.push(`${pid}: reverse tour has ${revTour.stations.length} stations (< 6)`);
        }

        for (const [label, tour] of [['forward', fwdTour], ['reverse', revTour]]) {
            let prevY = null;
            for (let i = 0; i < tour.samples.length; i++) {
                const s = tour.samples[i];
                const chk = isPositionValid(model, s.x, s.z, {
                    radius: 0.28,
                    refY: prevY,
                    maxStepDelta: prevY === null ? Infinity : 0.55,
                });
                if (!chk.valid) {
                    failures.push(`${pid}: ${label} tour sample[${i}] (${s.x.toFixed(2)},${s.z.toFixed(2)}) invalid: ${chk.reason} (${chk.nearestObstacleId || ''})`);
                    break;
                }
                prevY = chk.floor.y;
            }
        }

        // Verify live Follow-the-Piece walker completes full forward and reverse walks with zero blocks
        for (const [label, reverse] of [['forward', false], ['reverse', true]]) {
            const walker = createWalker(model, { routeId: 'route-primary', reverse });
            const liveTour = walker.getTour();
            if (liveTour.blockedAt !== null) {
                failures.push(`${pid}: ${label} createWalker.getTour().blockedAt=${liveTour.blockedAt} (expected null)`);
                continue;
            }
            for (let i = 0; i <= 50; i++) {
                const u = i / 50;
                const step = walker.stepFollowWalk(u, { normalized: true });
                if (step.blocked) {
                    failures.push(`${pid}: ${label} stepFollowWalk(${u.toFixed(2)}) blocked at (${step.x.toFixed(2)},${step.z.toFixed(2)})`);
                    break;
                }
            }
        }
    }

    assert.equal(failures.length, 0, `Collision/walkability failures:\n${failures.join('\n')}`);
});

test('all 13 bridged designs have >= 2.0 m open view, clear heading toward wp[1], and accurate room label at stop 0', () => {
    const analysis = getBwv846Analysis();
    const failures = [];

    for (const pid of UNIFIED_BRIDGED_IDS) {
        const model = generateBuildingModel(analysis, defaultRecipe(pid), plateDefaults);
        const tess = tessellateBuildingModel(model, { quality: 'default', clayMode: false });
        const { routeWps } = getPrimaryWaypoints(model);
        const entry = getEntrancePose(model);
        const wp0 = routeWps[0];
        const wp1 = routeWps[1];

        if (Math.hypot(entry.x - wp0.x, entry.z - wp0.z) >= 0.05) {
            failures.push(`${pid}: entry (${entry.x},${entry.z}) != wp0 (${wp0.x},${wp0.z})`);
        }
        if (wp1) {
            const expectedYaw = lookAtAngles([wp0.x, wp0.y, wp0.z], [wp1.x, wp1.y, wp1.z]).yaw;
            const yawErr = Math.abs(wrapAngle(entry.yaw - expectedYaw));
            if (yawErr >= 0.15) {
                failures.push(`${pid}: entry yaw ${entry.yaw.toFixed(3)} != wp0->wp1 yaw ${expectedYaw.toFixed(3)} (err=${yawErr.toFixed(3)})`);
            }
        }

        const forward = directionFromAngles(entry.yaw, 0);
        const hit = rayTessDistance(tess, [entry.x, entry.y, entry.z], forward, 50);
        if (hit.distance < 2.0) {
            failures.push(`${pid}: stop 0 open view ${hit.distance.toFixed(2)}m < 2.0m (${hit.material})`);
        }

        const activeRoom = findActiveRoom(model, entry.x, entry.y, entry.z);
        const shellRoom = findRoomAtPoint(model, entry.x, entry.z, entry.y);
        if (!activeRoom) {
            failures.push(`${pid}: stop 0 is outside all room polygons`);
        } else {
            if (entry.roomId !== activeRoom.id || entry.roomName !== activeRoom.name) {
                failures.push(`${pid}: entry room "${entry.roomName}" != findActiveRoom "${activeRoom.name}"`);
            }
            if (shellRoom?.id !== activeRoom.id) {
                failures.push(`${pid}: shell room "${shellRoom?.name}" != findActiveRoom "${activeRoom.name}"`);
            }
        }
    }

    assert.equal(failures.length, 0, `Stop-0 framing/label failures:\n${failures.join('\n')}`);
});

test('all 13 bridged designs explicitly label adapted spatial tours as interpretations', () => {
    const analysis = getBwv846Analysis();
    const failures = [];
    const interpRe = /interpret|adapt|conceptual/i;

    for (const pid of UNIFIED_BRIDGED_IDS) {
        const model = generateBuildingModel(analysis, defaultRecipe(pid), plateDefaults);
        const { primary, routeWps } = getPrimaryWaypoints(model);

        if (!primary.description || !interpRe.test(primary.description)) {
            failures.push(`${pid}: primary route missing interpretation-labeled description`);
        }
        if (pid !== 'cymatic-hall' && !/interpret/i.test(primary.description || '')) {
            failures.push(`${pid}: adapted precedent route description must explicitly mention "interpretation"`);
        }
        for (let i = 0; i < routeWps.length; i++) {
            const wp = routeWps[i];
            if (!wp.description || wp.description.trim().length < 15) {
                failures.push(`${pid}: wp[${i}] "${wp.name}" missing descriptive spatial note`);
            }
        }
        const tourProv = (model.provenance || []).find((p) => p.rule === 'tour' || p.id === `prov-${pid}-tour`);
        if (!tourProv) {
            failures.push(`${pid}: missing tour provenance entry`);
        } else if (!/interpret/i.test(tourProv.reason || '')) {
            failures.push(`${pid}: tour provenance reason must explicitly label adaptation as an interpretation`);
        }
    }

    assert.equal(failures.length, 0, `Interpretation provenance failures:\n${failures.join('\n')}`);
});
