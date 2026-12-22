// First-person movement, swept collision, guided itineraries, element picking,
// and physical sightline verification for Cantus (`cantus/architecture/2`).
// Pure ESM, zero external runtime dependencies. Coordinates in metres:
// +X East, +Y Up, -Z North, right-handed, Three.js 'YXZ' camera convention.

export const WALKER_DEFAULTS = Object.freeze({
    eyeHeight: 1.6,
    accessibleEyeHeight: 1.2,
    radius: 0.28,
    headroom: 2.1,
    strollSpeed: 1.25,
    fov: 60,
    pitchMin: -Math.PI * 0.44,
    pitchMax: Math.PI * 0.44,
    wallClearance: 0.55,
    accelTau: 0.11,
    decelTau: 0.09,
    maxSubstep: 0.05,
    maxStepDelta: 0.55,
    filletRadius: 1.15,
    defaultHoldSec: 1.8,
});

const EPS = 1e-6;
const FLOOR_SEAM_EPS = 1e-3;

// --- Math & Angle Utilities ---

export function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
}

export function wrapAngle(rad) {
    let a = (rad + Math.PI) % (2 * Math.PI);
    if (a < 0) a += 2 * Math.PI;
    return a - Math.PI;
}

export function lerpAngle(a, b, t) {
    const diff = wrapAngle(b - a);
    return wrapAngle(a + diff * clamp(t, 0, 1));
}

export function smoothstep(t) {
    const u = clamp(t, 0, 1);
    return u * u * (3 - 2 * u);
}

export function lookAtAngles(from, to) {
    const dx = to[0] - from[0];
    const dy = to[1] - from[1];
    const dz = to[2] - from[2];
    const horiz = Math.hypot(dx, dz);
    const yaw = horiz > EPS ? Math.atan2(-dx, -dz) : 0;
    const pitch = Math.atan2(dy, horiz || EPS);
    return { yaw: wrapAngle(yaw), pitch };
}

export function directionFromAngles(yaw, pitch) {
    const cp = Math.cos(pitch);
    return [-Math.sin(yaw) * cp, Math.sin(pitch), -Math.cos(yaw) * cp];
}

function normalize3(v) {
    const len = Math.hypot(v[0], v[1], v[2]);
    if (len < EPS) return [0, 0, -1];
    return [v[0] / len, v[1] / len, v[2] / len];
}

function sub3(a, b) {
    return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

function dot3(a, b) {
    return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function cross3(a, b) {
    return [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    ];
}

// --- Circulation Geometry Normalization ---

function extractPolygonXZ(floor) {
    const raw = Array.isArray(floor.polygonXZ)
        ? floor.polygonXZ
        : Array.isArray(floor.polygon)
          ? floor.polygon
          : null;
    if (raw && raw.length >= 3) {
        const pts = [];
        for (const p of raw) {
            const x = Array.isArray(p) ? p[0] : p?.x;
            const z = Array.isArray(p) ? (p.length === 3 ? p[2] : p[1]) : p?.z;
            if (!Number.isFinite(x) || !Number.isFinite(z)) return null;
            pts.push([x, z]);
        }
        return pts;
    }
    if (floor.bounds && typeof floor.bounds === 'object' && !Array.isArray(floor.bounds)) {
        const { low, high } = floor.bounds;
        if (Array.isArray(low) && Array.isArray(high)) {
            return [
                [low[0], low[2]],
                [high[0], low[2]],
                [high[0], high[2]],
                [low[0], high[2]],
            ];
        }
    }
    if (Array.isArray(floor.bounds) && floor.bounds.length === 4) {
        const [x0, x1, z0, z1] = floor.bounds;
        return [
            [x0, z0],
            [x1, z0],
            [x1, z1],
            [x0, z1],
        ];
    }
    return null;
}

function polygonBBox2D(poly) {
    let minX = Infinity,
        maxX = -Infinity,
        minZ = Infinity,
        maxZ = -Infinity;
    for (const [x, z] of poly) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (z < minZ) minZ = z;
        if (z > maxZ) maxZ = z;
    }
    return [minX, maxX, minZ, maxZ];
}

function closestPointOnSegment2D(px, pz, ax, az, bx, bz) {
    const dx = bx - ax;
    const dz = bz - az;
    const len2 = dx * dx + dz * dz;
    const t = len2 > 0 ? clamp(((px - ax) * dx + (pz - az) * dz) / len2, 0, 1) : 0;
    const cx = ax + t * dx;
    const cz = az + t * dz;
    return { x: cx, z: cz, t, dist: Math.hypot(px - cx, pz - cz) };
}

function pointInPolygonXZ(x, z, poly, tol = FLOOR_SEAM_EPS) {
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
        const [xi, zi] = poly[i];
        const [xj, zj] = poly[j];
        const cp = closestPointOnSegment2D(x, z, xi, zi, xj, zj);
        if (cp.dist <= tol) return true;
        const intersect = zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi;
        if (intersect) inside = !inside;
    }
    return inside;
}

function closestEdgeOfPolygonXZ(x, z, poly) {
    let best = null;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
        const [ax, az] = poly[j];
        const [bx, bz] = poly[i];
        const cp = closestPointOnSegment2D(x, z, ax, az, bx, bz);
        if (!best || cp.dist < best.dist) {
            const len = Math.hypot(bx - ax, bz - az) || 1;
            best = {
                ...cp,
                ax,
                az,
                bx,
                bz,
                tx: (bx - ax) / len,
                tz: (bz - az) / len,
            };
        }
    }
    return best;
}

export function evaluateFloorElevation(floor, x, z) {
    const fn = floor?.elevationFn;
    if (fn && typeof fn === 'object') {
        if (fn.kind === 'flat') {
            const y = Number.isFinite(fn.y) ? fn.y : 0;
            return { y, exactStepY: y, slope: 0 };
        }
        if (fn.kind === 'ramp' || fn.kind === 'stepped') {
            const dx = fn.x1 - fn.x0;
            const dz = fn.z1 - fn.z0;
            const len2 = dx * dx + dz * dz;
            const run = Math.sqrt(len2);
            const t = len2 > EPS ? clamp(((x - fn.x0) * dx + (z - fn.z0) * dz) / len2, 0, 1) : 0;
            const rise = fn.y1 - fn.y0;
            const smoothY = fn.y0 + rise * t;
            let exactStepY = smoothY;
            if (fn.kind === 'stepped' && Number.isFinite(fn.risers) && fn.risers > 0) {
                const steps = Math.max(1, Math.round(fn.risers));
                const k = clamp(Math.floor(t * steps + 0.5), 0, steps);
                exactStepY = fn.y0 + (rise * k) / steps;
            }
            return { y: smoothY, exactStepY, slope: run > EPS ? Math.abs(rise) / run : 0 };
        }
        if (fn.kind === 'radial') {
            const r = Math.hypot(x - (fn.cx ?? 0), z - (fn.cz ?? 0));
            const r0 = Number.isFinite(fn.r0) ? fn.r0 : 0;
            const r1 = Number.isFinite(fn.r1) ? fn.r1 : r0 + 1;
            const dr = r1 - r0;
            const t = Math.abs(dr) > EPS ? clamp((r - r0) / dr, 0, 1) : 0;
            const y0 = Number.isFinite(fn.y0) ? fn.y0 : 0;
            const y1 = Number.isFinite(fn.y1) ? fn.y1 : y0;
            const rise = y1 - y0;
            const smoothY = y0 + rise * t;
            let exactStepY = smoothY;
            if (Number.isFinite(fn.risers) && fn.risers > 0) {
                const steps = Math.max(1, Math.round(fn.risers));
                const k = clamp(Math.floor(t * steps + 0.5), 0, steps);
                exactStepY = y0 + (rise * k) / steps;
            }
            return { y: smoothY, exactStepY, slope: Math.abs(dr) > EPS ? Math.abs(rise) / Math.abs(dr) : 0 };
        }
    }
    const y = Number.isFinite(floor?.elevation)
        ? floor.elevation
        : Number.isFinite(floor?.y)
          ? floor.y
          : Number.isFinite(floor?.bounds?.low?.[1])
            ? floor.bounds.low[1]
            : 0;
    return { y, exactStepY: y, slope: 0 };
}

function normalizeFloors(model) {
    const rawFloors = Array.isArray(model?.circulation?.floors) ? model.circulation.floors : [];
    const out = [];
    for (const fl of rawFloors) {
        if (!fl || fl.walkable === false) continue;
        const poly = extractPolygonXZ(fl);
        if (!poly) continue;
        const bbox = polygonBBox2D(poly);
        out.push({
            raw: fl,
            rectangle: poly.length === 4 && poly.every(([x, z], i) => {
                const [nx, nz] = poly[(i + 1) % 4], [px, pz] = poly[(i + 3) % 4];
                return (x === nx && z === pz && x !== px && z !== nz) ||
                    (z === nz && x === px && z !== pz && x !== nx);
            }),
            id: fl.id || `floor-${out.length}`,
            roomId: fl.roomId || null,
            exterior: Boolean(fl.exterior),
            clearHeight: Number.isFinite(fl.clearHeight) ? fl.clearHeight : Infinity,
            poly,
            bbox,
        });
    }
    return out;
}

function normalizeObstacles(model) {
    const rawObs = Array.isArray(model?.circulation?.obstacles) ? model.circulation.obstacles : [];
    const out = [];
    for (const obs of rawObs) {
        if (!obs) continue;
        const id = obs.id || `obs-${out.length}`;
        const elementId = obs.elementId || null;
        if (obs.kind === 'segment' || (Array.isArray(obs.a) && Array.isArray(obs.b))) {
            const r = Number.isFinite(obs.r) ? obs.r : 0.045;
            out.push({
                id,
                elementId,
                kind: 'segment',
                ax: obs.a[0],
                az: obs.a[1],
                bx: obs.b[0],
                bz: obs.b[1],
                r,
                yMin: Number.isFinite(obs.yMin) ? obs.yMin : -Infinity,
                yMax: Number.isFinite(obs.yMax) ? obs.yMax : Infinity,
            });
            continue;
        }
        if (
            obs.bounds &&
            Array.isArray(obs.bounds.low) &&
            Array.isArray(obs.bounds.high)
        ) {
            out.push({
                id,
                elementId,
                kind: 'box',
                minX: obs.bounds.low[0],
                maxX: obs.bounds.high[0],
                minZ: obs.bounds.low[2],
                maxZ: obs.bounds.high[2],
                yMin: Number.isFinite(obs.yMin) ? obs.yMin : obs.bounds.low[1],
                yMax: Number.isFinite(obs.yMax) ? obs.yMax : obs.bounds.high[1],
            });
            continue;
        }
        if (
            obs.kind === 'circle' ||
            (Number.isFinite(obs.x) && Number.isFinite(obs.z) && Number.isFinite(obs.r) && !Number.isFinite(obs.w))
        ) {
            out.push({
                id,
                elementId,
                kind: 'circle',
                x: obs.x,
                z: obs.z,
                r: obs.r,
                yMin: Number.isFinite(obs.yMin) ? obs.yMin : -Infinity,
                yMax: Number.isFinite(obs.yMax) ? obs.yMax : Infinity,
            });
            continue;
        }
        if (
            Number.isFinite(obs.x) &&
            Number.isFinite(obs.z) &&
            Number.isFinite(obs.w) &&
            Number.isFinite(obs.d)
        ) {
            out.push({
                id,
                elementId,
                kind: 'box',
                minX: obs.x - obs.w / 2,
                maxX: obs.x + obs.w / 2,
                minZ: obs.z - obs.d / 2,
                maxZ: obs.z + obs.d / 2,
                yMin: Number.isFinite(obs.yMin) ? obs.yMin : -Infinity,
                yMax: Number.isFinite(obs.yMax) ? obs.yMax : Infinity,
            });
        }
    }
    return out;
}

function obstacleActiveAtFloor(obs, floorY, headroom) {
    return obs.yMax > floorY + 0.12 && obs.yMin < floorY + headroom;
}

// Signed distance from point (x, z) to obstacle surface (negative = inside obstacle).
function obstacleSignedDistance(x, z, obs) {
    if (obs.kind === 'box') {
        const cx = clamp(x, obs.minX, obs.maxX);
        const cz = clamp(z, obs.minZ, obs.maxZ);
        const dx = x - cx;
        const dz = z - cz;
        if (dx !== 0 || dz !== 0) {
            const dist = Math.hypot(dx, dz);
            return { dist, nx: dx / dist, nz: dz / dist };
        }
        // Inside box: find nearest exit face
        const dLeft = x - obs.minX;
        const dRight = obs.maxX - x;
        const dTop = z - obs.minZ;
        const dBottom = obs.maxZ - z;
        const m = Math.min(dLeft, dRight, dTop, dBottom);
        if (m === dLeft) return { dist: -dLeft, nx: -1, nz: 0 };
        if (m === dRight) return { dist: -dRight, nx: 1, nz: 0 };
        if (m === dTop) return { dist: -dTop, nx: 0, nz: -1 };
        return { dist: -dBottom, nx: 0, nz: 1 };
    }
    if (obs.kind === 'circle') {
        const dx = x - obs.x;
        const dz = z - obs.z;
        const d = Math.hypot(dx, dz);
        if (d > EPS) return { dist: d - obs.r, nx: dx / d, nz: dz / d };
        return { dist: -obs.r, nx: 1, nz: 0 };
    }
    if (obs.kind === 'segment') {
        const cp = closestPointOnSegment2D(x, z, obs.ax, obs.az, obs.bx, obs.bz);
        const dx = x - cp.x;
        const dz = z - cp.z;
        if (cp.dist > EPS) return { dist: cp.dist - obs.r, nx: dx / cp.dist, nz: dz / cp.dist };
        // On segment centerline: perpendicular normal
        const sdx = obs.bx - obs.ax;
        const sdz = obs.bz - obs.az;
        const slen = Math.hypot(sdx, sdz) || 1;
        return { dist: -obs.r, nx: -sdz / slen, nz: sdx / slen };
    }
    return { dist: Infinity, nx: 0, nz: 0 };
}

function buildNavContext(model, options = {}) {
    const floors = normalizeFloors(model);
    const obstacles = normalizeObstacles(model);
    const radius = Number.isFinite(options.radius)
        ? options.radius
        : WALKER_DEFAULTS.radius;
    const headroom = Number.isFinite(options.headroom)
        ? options.headroom
        : Number.isFinite(model?.circulation?.minHeadroom)
          ? model.circulation.minHeadroom
          : WALKER_DEFAULTS.headroom;
    return { model, floors, obstacles, radius, headroom };
}

export function sampleWalkableFloor(modelOrCtx, x, z, refY = null, maxStepDelta = Infinity) {
    if (!Number.isFinite(x) || !Number.isFinite(z)) return null;
    const ctx = modelOrCtx?.floors ? modelOrCtx : buildNavContext(modelOrCtx);
    let best = null;
    for (const fl of ctx.floors) {
        const [minX, maxX, minZ, maxZ] = fl.bbox;
        if (x < minX - FLOOR_SEAM_EPS || x > maxX + FLOOR_SEAM_EPS || z < minZ - FLOOR_SEAM_EPS || z > maxZ + FLOOR_SEAM_EPS) {
            continue;
        }
        if (!pointInPolygonXZ(x, z, fl.poly, FLOOR_SEAM_EPS)) continue;
        const ev = evaluateFloorElevation(fl.raw, x, z);
        if (!Number.isFinite(ev.y)) continue;
        if (refY !== null && Math.abs(ev.y - refY) > maxStepDelta) continue;
        const score = refY !== null ? Math.abs(ev.y - refY) : -ev.y * 1e-4;
        if (!best || score < best.score) {
            best = {
                onFloor: true,
                floor: fl.raw,
                floorId: fl.id,
                roomId: fl.roomId,
                exterior: fl.exterior,
                clearHeight: fl.clearHeight,
                y: ev.y,
                exactStepY: ev.exactStepY,
                slope: ev.slope,
                score,
                _norm: fl,
            };
        }
    }
    return best;
}

export function minObstacleClearance(modelOrCtx, x, z, floorY = 0, options = {}) {
    const ctx = modelOrCtx?.obstacles ? modelOrCtx : buildNavContext(modelOrCtx, options);
    const headroom = options.headroom ?? ctx.headroom;
    let minClear = Infinity;
    let nearestId = null;
    for (const obs of ctx.obstacles) {
        if (!obstacleActiveAtFloor(obs, floorY, headroom)) continue;
        const sd = obstacleSignedDistance(x, z, obs);
        if (sd.dist < minClear) {
            minClear = sd.dist;
            nearestId = obs.id;
        }
    }
    return { clearance: minClear, nearestObstacleId: nearestId };
}

export function isPositionValid(modelOrCtx, x, z, options = {}) {
    const ctx = modelOrCtx?.floors ? modelOrCtx : buildNavContext(modelOrCtx, options);
    const radius = options.radius ?? ctx.radius;
    const headroom = options.headroom ?? ctx.headroom;
    const refY = options.refY ?? null;
    const maxStepDelta = options.maxStepDelta ?? Infinity;

    const fl = sampleWalkableFloor(ctx, x, z, refY, maxStepDelta);
    if (!fl) return { valid: false, reason: 'off-floor', floor: null, clearance: -Infinity };
    if (fl.clearHeight < headroom) {
        return { valid: false, reason: 'low-headroom', floor: fl, clearance: -Infinity };
    }
    const { clearance, nearestObstacleId } = minObstacleClearance(ctx, x, z, fl.y, { headroom });
    if (clearance < radius - 1e-5) {
        return {
            valid: false,
            reason: 'obstacle-collision',
            floor: fl,
            clearance,
            nearestObstacleId,
        };
    }
    return { valid: true, reason: null, floor: fl, clearance, nearestObstacleId };
}

function resolveObstaclesAt(ctx, x, z, floorY, radius, headroom, from = null) {
    let cx = x;
    let cz = z;
    let collided = false;
    const hitObstacleIds = new Set();

    for (let iter = 0; iter < 8; iter++) {
        let pushed = false;
        for (const obs of ctx.obstacles) {
            if (!obstacleActiveAtFloor(obs, floorY, headroom)) continue;
            // During travel, slide on the supporting line at the last safe centre.
            // A normal at the destination can push the visitor through a thin wall.
            const sd = obstacleSignedDistance(from?.x ?? cx, from?.z ?? cz, obs);
            const advance = from ? (cx - from.x) * sd.nx + (cz - from.z) * sd.nz : 0;
            const pen = radius - sd.dist - advance;
            if (pen > 1e-7) {
                cx += sd.nx * (pen + 1e-6);
                cz += sd.nz * (pen + 1e-6);
                collided = true;
                pushed = true;
                hitObstacleIds.add(obs.id);
            }
        }
        if (!pushed) break;
    }
    return { x: cx, z: cz, collided, hitObstacleIds };
}

// Check the whole chord, including slides. Split at polygon edges so a narrow
// opening or a concave notch cannot disappear between two supported endpoints.
function segmentFits(ctx, x, z, start, nx, nz, end, radius, headroom, maxStepDelta, hits) {
    if (!start || !end || start.clearHeight < headroom || end.clearHeight < headroom) return false;
    if (Math.abs(end.y - start.y) > maxStepDelta) return false;
    const dx = nx - x, dz = nz - z;
    let low = Math.min(start.y, end.y), high = Math.max(start.y, end.y);
    if (start._norm !== end._norm || !start._norm.rectangle) {
        const cuts = [0, 1];
        for (const { poly } of ctx.floors) {
            for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
                const [ax, az] = poly[j], [bx, bz] = poly[i];
                const ex = bx - ax, ez = bz - az;
                const cross = dx * ez - dz * ex;
                if (!cross) continue;
                const t = ((ax - x) * ez - (az - z) * ex) / cross;
                const u = ((ax - x) * dz - (az - z) * dx) / cross;
                if (t > 0 && t < 1 && u >= 0 && u <= 1) cuts.push(t);
            }
        }
        cuts.sort((a, b) => a - b);
        let previous = start.y;
        for (let i = 1; i < cuts.length; i++) {
            const a = cuts[i - 1], b = cuts[i];
            if (a === b) continue;
            const mid = (a + b) / 2;
            const mx = x + mid * dx, mz = z + mid * dz;
            const fl = sampleWalkableFloor(ctx, mx, mz, previous, maxStepDelta);
            if (!fl || fl.clearHeight < headroom) return false;
            if (!pointInPolygonXZ(mx, mz, fl._norm.poly, 0)) {
                // A nearby vertex alone cannot bridge a void. The same edge's
                // convex seam band must contain both ends of this interval.
                const edge = closestEdgeOfPolygonXZ(mx, mz, fl._norm.poly);
                for (const t of [a, b]) {
                    const cp = closestPointOnSegment2D(x + t * dx, z + t * dz, edge.ax, edge.az, edge.bx, edge.bz);
                    if (cp.dist > FLOOR_SEAM_EPS) return false;
                }
            }
            // Clamped ramp and smooth stair heights are monotone on each chord.
            const y0 = evaluateFloorElevation(fl.floor, x + a * dx, z + a * dz).y;
            const y1 = evaluateFloorElevation(fl.floor, x + b * dx, z + b * dz).y;
            if (Math.abs(y0 - previous) > maxStepDelta || Math.abs(y1 - y0) > maxStepDelta) return false;
            low = Math.min(low, y0, y1);
            high = Math.max(high, y0, y1);
            previous = y1;
        }
        if (Math.abs(end.y - previous) > maxStepDelta) return false;
    }
    for (const obs of ctx.obstacles) {
        if (obs.yMax <= low + 0.12 || obs.yMin >= high + headroom) continue;
        const sd = obstacleSignedDistance(x, z, obs);
        // Every supported obstacle is convex. Its start normal bounds clearance
        // below by an affine function, whose minimum is at one of the endpoints.
        if (sd.dist + Math.min(0, dx * sd.nx + dz * sd.nz) < radius - 1e-5) {
            hits?.add(obs.id);
            return false;
        }
    }
    return true;
}

// Sub-stepped swept circle movement with tangential wall & ledge sliding.
export function sweepMove(modelOrCtx, startX, startZ, startFloorY, dx, dz, options = {}) {
    const ctx = modelOrCtx?.floors ? modelOrCtx : buildNavContext(modelOrCtx, options);
    const radius = options.radius ?? ctx.radius;
    const headroom = options.headroom ?? ctx.headroom;
    const maxSubstep = Math.min(options.maxSubstep ?? radius * 0.25, WALKER_DEFAULTS.maxSubstep);
    const maxStepDelta = options.maxStepDelta ?? WALKER_DEFAULTS.maxStepDelta;

    const totalDist = Math.hypot(dx, dz);
    const steps = Math.ceil(totalDist / Math.max(0.01, maxSubstep));
    // A malformed command must not spin the animation loop or bypass collisions.
    const rejected = !Number.isFinite(steps) || steps > 8192 || !(radius > 0) || !(headroom > 0);
    if (totalDist < 1e-9 || rejected) {
        const fl = sampleWalkableFloor(ctx, startX, startZ, startFloorY, maxStepDelta);
        return {
            x: startX,
            z: startZ,
            floorY: fl ? fl.y : startFloorY,
            exactStepY: fl ? fl.exactStepY : startFloorY,
            roomId: fl ? fl.roomId : null,
            floorId: fl ? fl.floorId : null,
            collided: rejected,
            slid: false,
            hitObstacleIds: [],
        };
    }

    const sx = dx / steps;
    const sz = dz / steps;

    let curX = startX;
    let curZ = startZ;
    let curFloor = sampleWalkableFloor(ctx, curX, curZ, startFloorY, maxStepDelta);
    let curY = curFloor ? curFloor.y : startFloorY;
    let anyCollided = false;
    let anySlid = false;
    const allHits = new Set();

    const tryCandidate = (candX, candZ) => {
        const res = resolveObstaclesAt(ctx, candX, candZ, curY, radius, headroom, { x: curX, z: curZ });
        const fl = sampleWalkableFloor(ctx, res.x, res.z, curY, maxStepDelta);
        if (!segmentFits(ctx, curX, curZ, curFloor, res.x, res.z, fl, radius, headroom, maxStepDelta, allHits)) return null;
        return { x: res.x, z: res.z, floor: fl, collided: res.collided, hits: res.hitObstacleIds };
    };

    for (let i = 0; i < steps; i++) {
        let accepted = tryCandidate(curX + sx, curZ + sz);

        if (!accepted) {
            anyCollided = true;
            // Slide along floor boundary edge if we hit a ledge or sealed room edge
            if (curFloor && curFloor._norm) {
                const edge = closestEdgeOfPolygonXZ(curX + sx, curZ + sz, curFloor._norm.poly);
                if (edge) {
                    const proj = sx * edge.tx + sz * edge.tz;
                    const slideX = curX + edge.tx * proj;
                    const slideZ = curZ + edge.tz * proj;
                    accepted = tryCandidate(slideX, slideZ);
                }
            }
            // Fallback axis-aligned slide
            if (!accepted && Math.abs(sx) > 1e-8) accepted = tryCandidate(curX + sx, curZ);
            if (!accepted && Math.abs(sz) > 1e-8) accepted = tryCandidate(curX, curZ + sz);
            if (accepted) anySlid = true;
        }

        if (accepted) {
            const moved = Math.hypot(accepted.x - curX, accepted.z - curZ);
            if (accepted.collided) {
                anyCollided = true;
                if (moved > 1e-6) anySlid = true;
                for (const h of accepted.hits) allHits.add(h);
            }
            curX = accepted.x;
            curZ = accepted.z;
            curFloor = accepted.floor;
            curY = curFloor.y;
        } else {
            // Completely wedged in corner: stay put for remaining substeps
            anyCollided = true;
            break;
        }
    }

    return {
        x: curX,
        z: curZ,
        floorY: curY,
        exactStepY: curFloor ? curFloor.exactStepY : curY,
        roomId: curFloor ? curFloor.roomId : null,
        floorId: curFloor ? curFloor.floorId : null,
        collided: anyCollided,
        slid: anySlid,
        hitObstacleIds: [...allHits],
    };
}

// --- Nearest Valid Floor Point & Post-Edit Recovery ---

function findNearestValidPoint(ctx, targetX, targetZ, options = {}) {
    const radius = options.radius ?? ctx.radius;
    const headroom = options.headroom ?? ctx.headroom;
    const preferRoomId = options.preferRoomId ?? null;

    const candidates = [];
    const evalCandidate = (x, z, fl) => {
        if (fl.clearHeight < headroom) return;
        const ev = evaluateFloorElevation(fl.raw, x, z);
        const { clearance } = minObstacleClearance(ctx, x, z, ev.y, { headroom });
        if (clearance < radius - 1e-5) return;
        const dist = Math.hypot(x - targetX, z - targetZ);
        candidates.push({
            x,
            z,
            floorY: ev.y,
            roomId: fl.roomId,
            floorId: fl.id,
            dist,
            clearance,
        });
    };

    const floorsToScan = preferRoomId
        ? ctx.floors.filter((f) => f.roomId === preferRoomId)
        : ctx.floors;

    // 1. Check exact target projected onto each floor's bbox/polygon
    for (const fl of floorsToScan) {
        const [minX, maxX, minZ, maxZ] = fl.bbox;
        const cx = clamp(targetX, minX + radius, maxX - radius);
        const cz = clamp(targetZ, minZ + radius, maxZ - radius);
        if (pointInPolygonXZ(cx, cz, fl.poly)) {
            const res = resolveObstaclesAt(ctx, cx, cz, evaluateFloorElevation(fl.raw, cx, cz).y, radius, headroom);
            if (pointInPolygonXZ(res.x, res.z, fl.poly)) evalCandidate(res.x, res.z, fl);
        }

        // 2. Sample a grid inside each floor bounding box (coarser for huge floors)
        const w = maxX - minX;
        const d = maxZ - minZ;
        const span = Math.max(w, d);
        const step = Math.max(span / 64, clamp(span / 14, 0.35, 1.5));
        for (let ix = 0; ix <= Math.min(64, (w - radius + 1e-4) / step); ix++) {
            const gx = minX + radius * 0.5 + ix * step;
            for (let iz = 0; iz <= Math.min(64, (d - radius + 1e-4) / step); iz++) {
                const gz = minZ + radius * 0.5 + iz * step;
                if (pointInPolygonXZ(gx, gz, fl.poly)) evalCandidate(gx, gz, fl);
            }
        }
        // Centroid of polygon
        let sx = 0,
            sz = 0;
        for (const [px, pz] of fl.poly) {
            sx += px;
            sz += pz;
        }
        const mx = sx / fl.poly.length;
        const mz = sz / fl.poly.length;
        if (pointInPolygonXZ(mx, mz, fl.poly)) evalCandidate(mx, mz, fl);
    }

    // 3. Also check declared waypoints
    const waypoints = Array.isArray(ctx.model?.circulation?.waypoints)
        ? ctx.model.circulation.waypoints
        : [];
    for (const wp of waypoints) {
        if (preferRoomId && wp.roomId !== preferRoomId) continue;
        const pt = waypointXYZ(wp);
        if (!pt) continue;
        const fl = sampleWalkableFloor(ctx, pt[0], pt[2]);
        if (fl && (!preferRoomId || fl.roomId === preferRoomId)) {
            evalCandidate(pt[0], pt[2], fl._norm);
        }
    }

    if (candidates.length === 0) return null;
    candidates.sort((a, b) => a.dist - b.dist);
    return candidates[0];
}

export function recoverPoseAfterEdit(newModel, prevPose, options = {}) {
    const ctx = buildNavContext(newModel, options);
    const eyeHeight = Number.isFinite(options.eyeHeight)
        ? options.eyeHeight
        : Number.isFinite(prevPose?.eyeHeight)
          ? prevPose.eyeHeight
          : WALKER_DEFAULTS.eyeHeight;
    const yaw = Number.isFinite(prevPose?.yaw) ? prevPose.yaw : 0;
    const pitch = Number.isFinite(prevPose?.pitch) ? prevPose.pitch : 0;

    if (prevPose && Number.isFinite(prevPose.x) && Number.isFinite(prevPose.z)) {
        const refY = Number.isFinite(prevPose.y) ? prevPose.y - eyeHeight : null;
        const check = isPositionValid(ctx, prevPose.x, prevPose.z, { refY, maxStepDelta: 1.0 });
        if (check.valid) {
            const roomName = getRoomName(newModel, check.floor.roomId);
            return {
                pose: {
                    x: prevPose.x,
                    y: check.floor.y + eyeHeight,
                    z: prevPose.z,
                    floorY: check.floor.y,
                    yaw,
                    pitch,
                    eyeHeight,
                    roomId: check.floor.roomId,
                },
                moved: false,
                sameRoom: !prevPose.roomId || check.floor.roomId === prevPose.roomId,
                distanceMoved: 0,
                notice: `Position kept in ${roomName || 'current room'} after design update.`,
            };
        }

        // Try same room first
        if (prevPose.roomId) {
            const sameRoomHit = findNearestValidPoint(ctx, prevPose.x, prevPose.z, {
                preferRoomId: prevPose.roomId,
            });
            if (sameRoomHit) {
                const roomName = getRoomName(newModel, sameRoomHit.roomId);
                return {
                    pose: {
                        x: sameRoomHit.x,
                        y: sameRoomHit.floorY + eyeHeight,
                        z: sameRoomHit.z,
                        floorY: sameRoomHit.floorY,
                        yaw,
                        pitch,
                        eyeHeight,
                        roomId: sameRoomHit.roomId,
                    },
                    moved: true,
                    sameRoom: true,
                    distanceMoved: sameRoomHit.dist,
                    notice: `Moved ${sameRoomHit.dist.toFixed(1)} m within ${roomName || prevPose.roomId} to stay clear of updated walls.`,
                };
            }
        }

        // Nearest valid floor point anywhere in the updated model
        const anyHit = findNearestValidPoint(ctx, prevPose.x, prevPose.z);
        if (anyHit) {
            const roomName = getRoomName(newModel, anyHit.roomId);
            return {
                pose: {
                    x: anyHit.x,
                    y: anyHit.floorY + eyeHeight,
                    z: anyHit.z,
                    floorY: anyHit.floorY,
                    yaw,
                    pitch,
                    eyeHeight,
                    roomId: anyHit.roomId,
                },
                moved: true,
                sameRoom: Boolean(prevPose.roomId && anyHit.roomId === prevPose.roomId),
                distanceMoved: anyHit.dist,
                notice: `Previous spot was altered by the edit; stepped ${anyHit.dist.toFixed(1)} m to nearest clear floor in ${roomName || 'adjacent space'}.`,
            };
        }
    }

    // Final fallback: entrance pose
    const entry = getEntrancePose(newModel, eyeHeight);
    const dist =
        prevPose && Number.isFinite(prevPose.x) && Number.isFinite(prevPose.z)
            ? Math.hypot(entry.x - prevPose.x, entry.z - prevPose.z)
            : 0;
    return {
        pose: entry,
        moved: true,
        sameRoom: false,
        distanceMoved: dist,
        notice: 'Returned to the entrance after layout change.',
    };
}

function polygonArea2D(poly) {
    if (!Array.isArray(poly) || poly.length < 3) return 0;
    let sum = 0;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
        sum += poly[j][0] * poly[i][1] - poly[i][0] * poly[j][1];
    }
    return Math.abs(sum) * 0.5;
}

const INTERIOR_ROOM_KINDS = new Set(['interior', 'service']);

export function findActiveRoom(model, x, y = 1.6, z = 0) {
    if (!model || !Number.isFinite(x) || !Number.isFinite(z)) return null;
    const rooms = Array.isArray(model.rooms) ? model.rooms : [];
    const matches = [];

    for (const rm of rooms) {
        if (!rm) continue;
        const poly = extractPolygonXZ(rm);
        if (!poly) continue;
        if (!pointInPolygonXZ(x, z, poly, 0.02)) continue;

        if (Number.isFinite(y)) {
            if (Number.isFinite(rm.floorY) && y < rm.floorY - 0.35) continue;
            if (Number.isFinite(rm.ceilingY) && y > rm.ceilingY + 0.35) continue;
        }

        const area = polygonArea2D(poly);
        const height =
            Number.isFinite(rm.ceilingY) && Number.isFinite(rm.floorY)
                ? Math.max(0.5, rm.ceilingY - rm.floorY)
                : 20;
        const volume =
            Number.isFinite(rm.clearVolumeM3) && rm.clearVolumeM3 > 0
                ? rm.clearVolumeM3
                : area * height;
        const isInterior = INTERIOR_ROOM_KINDS.has(rm.kind);

        matches.push({ room: rm, isInterior, volume, area });
    }

    if (matches.length > 0) {
        matches.sort((a, b) => {
            if (a.isInterior !== b.isInterior) return a.isInterior ? -1 : 1;
            if (Math.abs(a.volume - b.volume) > 1e-3) return a.volume - b.volume;
            return a.area - b.area;
        });
        return matches[0].room;
    }

    // Fallback to walkable floor roomId only when the model defines no room polygons.
    // Otherwise a point outside every room polygon (e.g. exterior apron) must not
    // be mislabeled with an interior room name.
    if (!rooms.some((r) => Boolean(extractPolygonXZ(r)))) {
        const fl = sampleWalkableFloor(model, x, z, Number.isFinite(y) ? y - WALKER_DEFAULTS.eyeHeight : null);
        if (fl?.roomId) {
            return rooms.find((r) => r.id === fl.roomId) || { id: fl.roomId, name: fl.roomId, kind: fl.exterior ? 'covered-exterior' : 'interior' };
        }
    }
    return null;
}

function getRoomName(model, roomId) {
    if (!roomId || !Array.isArray(model?.rooms)) return null;
    const r = model.rooms.find((rm) => rm.id === roomId);
    return r?.name || roomId;
}

function waypointXYZ(wp) {
    if (!wp) return null;
    if (Array.isArray(wp.position) && wp.position.length === 3) return wp.position;
    if (Number.isFinite(wp.x) && Number.isFinite(wp.z)) {
        return [wp.x, Number.isFinite(wp.y) ? wp.y : WALKER_DEFAULTS.eyeHeight, wp.z];
    }
    return null;
}

export function getEntrancePose(model, eyeHeight = WALKER_DEFAULTS.eyeHeight) {
    const ctx = buildNavContext(model);
    const hasRoomPolys = Array.isArray(model?.rooms) && model.rooms.some((r) => Boolean(extractPolygonXZ(r)));
    const routes = Array.isArray(model?.circulation?.routes) ? model.circulation.routes : [];
    const waypoints = Array.isArray(model?.circulation?.waypoints) ? model.circulation.waypoints : [];
    const wpById = new Map(waypoints.map((w) => [w.id, w]));

    const primary = routes.find((r) => r.kind === 'primary' || r.id === 'route-primary') || routes[0];
    let wp = null;
    let nextWp = null;
    if (primary && Array.isArray(primary.waypointIds) && primary.waypointIds.length > 0) {
        wp = wpById.get(primary.waypointIds[0]) || null;
        if (primary.waypointIds.length > 1) {
            nextWp = wpById.get(primary.waypointIds[1]) || null;
        }
    }
    if (!wp && waypoints.length > 0) {
        wp = waypoints[0];
        if (waypoints.length > 1) nextWp = waypoints[1];
    }

    if (wp) {
        const pt = waypointXYZ(wp);
        if (pt) {
            let x = pt[0];
            let z = pt[2];
            const fl = sampleWalkableFloor(ctx, x, z);
            let floorY = fl ? fl.y : pt[1] - eyeHeight;
            if (!isPositionValid(ctx, x, z, { refY: floorY }).valid) {
                const safe = findNearestValidPoint(ctx, x, z, { preferRoomId: wp.roomId || null }) || findNearestValidPoint(ctx, x, z);
                if (safe) {
                    x = safe.x;
                    z = safe.z;
                    floorY = safe.floorY;
                }
            }
            const nextPt = nextWp ? waypointXYZ(nextWp) : null;
            let yaw = Number.isFinite(wp.yaw) ? wp.yaw : null;
            if (yaw === null) {
                yaw =
                    nextPt && Math.hypot(nextPt[0] - x, nextPt[2] - z) > EPS
                        ? lookAtAngles([x, floorY + eyeHeight, z], nextPt).yaw
                        : 0;
            }
            const y = floorY + eyeHeight;
            const activeRoom = findActiveRoom(model, x, y, z);
            const fallbackRoomId = hasRoomPolys ? null : wp.roomId || fl?.roomId || null;
            return {
                x,
                y,
                z,
                floorY,
                yaw: wrapAngle(yaw),
                pitch: Number.isFinite(wp.pitch) ? wp.pitch : 0,
                eyeHeight,
                roomId: activeRoom?.id || fallbackRoomId,
                roomName: activeRoom?.name || (fallbackRoomId ? getRoomName(model, fallbackRoomId) : null),
            };
        }
    }

    const walkCam = Array.isArray(model?.cameras)
        ? model.cameras.find((c) => c.lens === 'walk') || model.cameras[0]
        : null;
    if (walkCam && Array.isArray(walkCam.position)) {
        const [x, y, z] = walkCam.position;
        const fl = sampleWalkableFloor(ctx, x, z);
        const floorY = fl ? fl.y : y - eyeHeight;
        const eyeY = floorY + eyeHeight;
        const activeRoom = findActiveRoom(model, x, eyeY, z);
        const fallbackRoomId = hasRoomPolys ? null : fl?.roomId || null;
        return {
            x,
            y: eyeY,
            z,
            floorY,
            yaw: Number.isFinite(walkCam.yaw) ? walkCam.yaw : 0,
            pitch: Number.isFinite(walkCam.pitch) ? walkCam.pitch : 0,
            eyeHeight,
            roomId: activeRoom?.id || fallbackRoomId,
            roomName: activeRoom?.name || (fallbackRoomId ? getRoomName(model, fallbackRoomId) : null),
        };
    }

    if (ctx.floors.length > 0) {
        const fl = ctx.floors[0];
        let sx = 0,
            sz = 0;
        for (const [px, pz] of fl.poly) {
            sx += px;
            sz += pz;
        }
        const x = sx / fl.poly.length;
        const z = sz / fl.poly.length;
        const floorY = evaluateFloorElevation(fl.raw, x, z).y;
        const eyeY = floorY + eyeHeight;
        const activeRoom = findActiveRoom(model, x, eyeY, z);
        const fallbackRoomId = hasRoomPolys ? null : fl.roomId || null;
        return {
            x,
            y: eyeY,
            z,
            floorY,
            yaw: 0,
            pitch: 0,
            eyeHeight,
            roomId: activeRoom?.id || fallbackRoomId,
            roomName: activeRoom?.name || (fallbackRoomId ? getRoomName(model, fallbackRoomId) : null),
        };
    }

    return { x: 0, y: eyeHeight, z: 0, floorY: 0, yaw: 0, pitch: 0, eyeHeight, roomId: null, roomName: null };
}

// --- Guided Tour, Corner Filleting, Exact Arc-Length & Reverse Walk ---

function enforceWallClearance(ctx, x, z, floorY, clearanceTarget) {
    let cx = x;
    let cz = z;
    for (let iter = 0; iter < 6; iter++) {
        let moved = false;
        for (const obs of ctx.obstacles) {
            if (!obstacleActiveAtFloor(obs, floorY, ctx.headroom)) continue;
            const sd = obstacleSignedDistance(cx, cz, obs);
            const pen = clearanceTarget - sd.dist;
            if (pen > 1e-4) {
                for (const frac of [1.0, 0.75, 0.5, 0.25]) {
                    const candX = cx + sd.nx * pen * frac;
                    const candZ = cz + sd.nz * pen * frac;
                    if (sampleWalkableFloor(ctx, candX, candZ, floorY, WALKER_DEFAULTS.maxStepDelta)) {
                        cx = candX;
                        cz = candZ;
                        moved = true;
                        break;
                    }
                }
            }
        }
        if (!moved) break;
    }
    return [cx, cz];
}

function filletPolylineXZ(points, filletRadius = WALKER_DEFAULTS.filletRadius, arcSubdivisions = 8) {
    if (points.length <= 2) return points.map((p) => ({ ...p }));
    const out = [{ ...points[0], waypointIndex: 0 }];

    for (let i = 1; i < points.length - 1; i++) {
        const prev = points[i - 1];
        const curr = points[i];
        const next = points[i + 1];

        const v1x = prev.x - curr.x;
        const v1z = prev.z - curr.z;
        const len1 = Math.hypot(v1x, v1z);
        const v2x = next.x - curr.x;
        const v2z = next.z - curr.z;
        const len2 = Math.hypot(v2x, v2z);

        if (len1 < 0.05 || len2 < 0.05) {
            out.push({ ...curr, waypointIndex: i });
            continue;
        }

        const u1x = v1x / len1,
            u1z = v1z / len1;
        const u2x = v2x / len2,
            u2z = v2z / len2;
        const dot = clamp(u1x * u2x + u1z * u2z, -1, 1);

        // Nearly straight (< 8 deg turn) -> no fillet needed
        if (dot < -0.99) {
            out.push({ ...curr, waypointIndex: i });
            continue;
        }

        const cut = Math.min(filletRadius, len1 * 0.35, len2 * 0.35);
        const p0x = curr.x + u1x * cut;
        const p0z = curr.z + u1z * cut;
        const p2x = curr.x + u2x * cut;
        const p2z = curr.z + u2z * cut;

        // Quadratic Bezier P0 -> curr -> P2
        for (let k = 0; k <= arcSubdivisions; k++) {
            const t = k / arcSubdivisions;
            const mt = 1 - t;
            const bx = mt * mt * p0x + 2 * mt * t * curr.x + t * t * p2x;
            const bz = mt * mt * p0z + 2 * mt * t * curr.z + t * t * p2z;
            out.push({
                ...curr,
                x: bx,
                z: bz,
                waypointIndex: k === Math.floor(arcSubdivisions / 2) ? i : null,
            });
        }
    }

    out.push({ ...points[points.length - 1], waypointIndex: points.length - 1 });
    return out;
}

export function createReverseWalkRoute(model, options = {}) {
    const routes = Array.isArray(model?.circulation?.routes) ? model.circulation.routes : [];
    const waypoints = Array.isArray(model?.circulation?.waypoints) ? model.circulation.waypoints : [];
    const wpById = new Map(waypoints.map((w) => [w.id, w]));

    const declared = routes.find((r) => r.kind === 'reverse' || r.id === 'route-reverse');
    if (declared && Array.isArray(declared.waypointIds) && declared.waypointIds.length >= 2) {
        const wps = declared.waypointIds.map((id) => wpById.get(id)).filter(Boolean);
        if (wps.length >= 2) {
            return {
                id: declared.id,
                kind: 'reverse',
                name: declared.name || 'Reverse Walk',
                waypoints: wps,
            };
        }
    }

    const primary = routes.find((r) => r.kind === 'primary' || r.id === 'route-primary') || routes[0];
    const sourceWps =
        primary && Array.isArray(primary.waypointIds)
            ? primary.waypointIds.map((id) => wpById.get(id)).filter(Boolean)
            : [...waypoints];

    const reversed = [...sourceWps].reverse();
    let cumS = 0;
    const revWaypoints = reversed.map((wp, idx) => {
        const pt = waypointXYZ(wp) || [0, WALKER_DEFAULTS.eyeHeight, 0];
        if (idx > 0) {
            const prevPt = waypointXYZ(reversed[idx - 1]) || pt;
            cumS += Math.hypot(pt[0] - prevPt[0], pt[2] - prevPt[2]);
        }
        // Compute forward/oblique yaw along reverse direction
        let yaw = wrapAngle((wp.yaw ?? 0) + Math.PI);
        if (idx < reversed.length - 1) {
            const nxtPt = waypointXYZ(reversed[idx + 1]);
            if (nxtPt && Math.hypot(nxtPt[0] - pt[0], nxtPt[2] - pt[2]) > 0.05) {
                yaw = lookAtAngles(pt, nxtPt).yaw;
            }
        } else if (idx > 0) {
            const prevPt = waypointXYZ(reversed[idx - 1]);
            if (prevPt && Math.hypot(pt[0] - prevPt[0], pt[2] - prevPt[2]) > 0.05) {
                yaw = lookAtAngles(prevPt, pt).yaw;
            }
        }
        return {
            ...wp,
            id: `${wp.id || `wp-${idx}`}-rev`,
            routeId: 'route-reverse',
            sMetres: cumS,
            x: pt[0],
            y: pt[1],
            z: pt[2],
            yaw,
            pitch: clamp(wp.pitch ?? 0, -0.25, 0.25),
        };
    });

    return {
        id: 'route-reverse',
        kind: 'reverse',
        name: options.name || 'Reverse Walk (Return to Entry)',
        waypoints: revWaypoints,
    };
}

export function createGuideTour(model, options = {}) {
    const ctx = buildNavContext(model, options);
    const eyeHeight = Number.isFinite(options.eyeHeight) ? options.eyeHeight : WALKER_DEFAULTS.eyeHeight;
    const wallClearance = Number.isFinite(options.wallClearance)
        ? options.wallClearance
        : WALKER_DEFAULTS.wallClearance;
    // Buffer for <= 0.15 m chord sagitta around curved/corner obstacles so interpolated points stay >= wallClearance.
    const sampleClearance = wallClearance + 0.006;
    const filletRadius = Number.isFinite(options.filletRadius)
        ? options.filletRadius
        : WALKER_DEFAULTS.filletRadius;
    const reverse = Boolean(options.reverse);

    let rawWaypoints = [];
    let routeId = options.routeId || (reverse ? 'route-reverse' : 'route-primary');
    let routeName = 'Guided Walk';

    if (reverse) {
        const rev = createReverseWalkRoute(model, options);
        rawWaypoints = rev.waypoints;
        routeId = rev.id;
        routeName = rev.name;
    } else {
        const routes = Array.isArray(model?.circulation?.routes) ? model.circulation.routes : [];
        const waypoints = Array.isArray(model?.circulation?.waypoints) ? model.circulation.waypoints : [];
        const wpById = new Map(waypoints.map((w) => [w.id, w]));
        const route =
            routes.find((r) => r.id === routeId) ||
            routes.find((r) => r.kind === 'primary') ||
            routes[0];
        if (route) {
            routeId = route.id;
            routeName = route.name || routeName;
            rawWaypoints = (route.waypointIds || []).map((id) => wpById.get(id)).filter(Boolean);
        } else {
            rawWaypoints = waypoints;
        }
    }

    if (rawWaypoints.length === 0) {
        const entry = getEntrancePose(model, eyeHeight);
        rawWaypoints = [{ id: 'wp-entry', name: 'Entry', ...entry, sMetres: 0, timeSec: 0 }];
    }

    // Normalize waypoint coordinates and enforce wall clearance
    const controlPts = rawWaypoints.map((wp, idx) => {
        const pt = waypointXYZ(wp) || [0, eyeHeight, 0];
        const fl = sampleWalkableFloor(ctx, pt[0], pt[2]);
        const floorY = fl ? fl.y : pt[1] - eyeHeight;
        const [cx, cz] = enforceWallClearance(ctx, pt[0], pt[2], floorY, sampleClearance);
        const flAfter = sampleWalkableFloor(ctx, cx, cz, floorY, WALKER_DEFAULTS.maxStepDelta) || fl;
        const fy = flAfter ? flAfter.y : floorY;
        return {
            id: wp.id || `wp-${idx}`,
            name: wp.name || `Station ${idx + 1}`,
            beat: wp.beat || null,
            x: cx,
            z: cz,
            floorY: fy,
            yaw: Number.isFinite(wp.yaw) ? wp.yaw : null,
            pitch: Number.isFinite(wp.pitch) ? wp.pitch : 0,
            timeSec: Number.isFinite(wp.timeSec) ? wp.timeSec : null,
            holdSec: Number.isFinite(wp.holdSec)
                ? wp.holdSec
                : Number.isFinite(wp.pauseSec)
                  ? wp.pauseSec
                  : wp.beat
                    ? WALKER_DEFAULTS.defaultHoldSec
                    : 0,
            roomId: wp.roomId || flAfter?.roomId || null,
        };
    });

    // Smooth corners with fillets, then enforce clearance on filleted points
    const filleted = filletPolylineXZ(controlPts, filletRadius, 8);
    const cleaned = [];
    for (let i = 0; i < filleted.length; i++) {
        const p = filleted[i];
        const prevY = cleaned.length > 0 ? cleaned[cleaned.length - 1].floorY : p.floorY;
        const fl = sampleWalkableFloor(ctx, p.x, p.z, prevY, WALKER_DEFAULTS.maxStepDelta);
        const fy = fl ? fl.y : prevY;
        const [cx, cz] = enforceWallClearance(ctx, p.x, p.z, fy, sampleClearance);
        const fl2 = sampleWalkableFloor(ctx, cx, cz, fy, WALKER_DEFAULTS.maxStepDelta) || fl;
        cleaned.push({
            ...p,
            x: cx,
            z: cz,
            floorY: fl2 ? fl2.y : fy,
            roomId: fl2?.roomId || p.roomId,
        });
    }

    // Densify to <= 0.15 m spacing, enforce wall clearance on EVERY sample
    // (including mid-segment obstacles), gently smooth detours, then compute
    // EXACT cumulative arc length AFTER smoothing & clearance!
    const rawSamples = [];
    for (let i = 0; i < cleaned.length; i++) {
        const curr = cleaned[i];
        if (i === 0) {
            rawSamples.push({
                x: curr.x,
                z: curr.z,
                floorY: curr.floorY,
                roomId: curr.roomId,
                waypointIndex: curr.waypointIndex ?? null,
            });
            continue;
        }
        const prev = cleaned[i - 1];
        const segLen = Math.hypot(curr.x - prev.x, curr.z - prev.z);
        const subs = Math.max(1, Math.ceil(segLen / 0.15));
        for (let k = 1; k <= subs; k++) {
            const t = k / subs;
            let sx = prev.x + (curr.x - prev.x) * t;
            let sz = prev.z + (curr.z - prev.z) * t;
            const prevS = rawSamples[rawSamples.length - 1];
            const fl0 = sampleWalkableFloor(ctx, sx, sz, prevS.floorY, WALKER_DEFAULTS.maxStepDelta);
            const fy0 = fl0 ? fl0.y : prev.floorY + (curr.floorY - prev.floorY) * t;
            [sx, sz] = enforceWallClearance(ctx, sx, sz, fy0, sampleClearance);
            const fl1 = sampleWalkableFloor(ctx, sx, sz, fy0, WALKER_DEFAULTS.maxStepDelta) || fl0;
            rawSamples.push({
                x: sx,
                z: sz,
                floorY: fl1 ? fl1.y : fy0,
                roomId: fl1?.roomId || curr.roomId,
                waypointIndex: k === subs ? (curr.waypointIndex ?? null) : null,
            });
        }
    }

    // Two gentle smoothing passes on interior samples while strictly preserving wall clearance
    for (let pass = 0; pass < 2; pass++) {
        for (let i = 1; i < rawSamples.length - 1; i++) {
            const p0 = rawSamples[i - 1];
            const p1 = rawSamples[i];
            const p2 = rawSamples[i + 1];
            let mx = p1.x * 0.5 + (p0.x + p2.x) * 0.25;
            let mz = p1.z * 0.5 + (p0.z + p2.z) * 0.25;
            [mx, mz] = enforceWallClearance(ctx, mx, mz, p1.floorY, sampleClearance);
            const fl = sampleWalkableFloor(ctx, mx, mz, p1.floorY, WALKER_DEFAULTS.maxStepDelta);
            if (fl) {
                p1.x = mx;
                p1.z = mz;
                p1.floorY = fl.y;
                p1.roomId = fl.roomId || p1.roomId;
            }
        }
    }

    // Final exact cumulative arc-length parameterization AFTER smoothing & clearance
    const samples = [];
    const stationArcPositions = new Map(); // waypointIndex -> s
    let cumS = 0;
    for (let i = 0; i < rawSamples.length; i++) {
        const cur = rawSamples[i];
        if (i > 0) {
            const prev = rawSamples[i - 1];
            cumS += Math.hypot(cur.x - prev.x, cur.z - prev.z);
        }
        samples.push({
            x: cur.x,
            z: cur.z,
            floorY: cur.floorY,
            s: cumS,
            roomId: cur.roomId,
        });
        if (cur.waypointIndex !== null && cur.waypointIndex !== undefined) {
            stationArcPositions.set(cur.waypointIndex, cumS);
        }
    }

    const totalLengthM = cumS;

    // Build station schedule with monotonic time-to-route mapping & held pauses
    const defaultDuration =
        Number.isFinite(options.durationSec) && options.durationSec > 0
            ? options.durationSec
            : Math.max(10, totalLengthM / WALKER_DEFAULTS.strollSpeed);

    const hasTimedWaypoints = controlPts.filter((p) => p.timeSec !== null).length >= 2 && !reverse;
    const totalDuration = hasTimedWaypoints
        ? Math.max(
              defaultDuration,
              ...controlPts.map((p) => p.timeSec ?? 0),
          )
        : defaultDuration;

    const stations = controlPts.map((pt, idx) => {
        const s = stationArcPositions.get(idx) ?? (totalLengthM * idx) / Math.max(1, controlPts.length - 1);
        const nominalTime = hasTimedWaypoints && pt.timeSec !== null
            ? pt.timeSec
            : totalLengthM > EPS
              ? (s / totalLengthM) * totalDuration
              : (idx / Math.max(1, controlPts.length - 1)) * totalDuration;
        return {
            index: idx,
            id: pt.id,
            name: pt.name,
            beat: pt.beat,
            s,
            nominalTime,
            holdSec: pt.holdSec,
            yaw: pt.yaw,
            pitch: pt.pitch,
            roomId: pt.roomId,
        };
    });

    // Construct monotonic keyframes: [tArrive, tDepart, s]
    const keyframes = [];
    for (let i = 0; i < stations.length; i++) {
        const st = stations[i];
        const prevDepart = i > 0 ? keyframes[i - 1].tDepart : 0;
        const nextNominal = i < stations.length - 1 ? stations[i + 1].nominalTime : totalDuration;

        let tArrive = i === 0 ? 0 : Math.max(prevDepart + 0.05, st.nominalTime);
        if (i === stations.length - 1) {
            tArrive = Math.max(prevDepart + 0.05, Math.min(st.nominalTime, totalDuration));
        }

        // Bound hold duration so we always leave positive transit time to next station
        const availableForHold =
            i < stations.length - 1
                ? Math.max(0, (nextNominal - tArrive) * 0.35)
                : Math.max(0, totalDuration - tArrive);
        const hold = Math.min(st.holdSec, availableForHold);
        const tDepart = tArrive + hold;

        keyframes.push({
            ...st,
            tArrive,
            tDepart,
            actualHoldSec: hold,
        });
    }

    const durationSec = Math.max(
        totalDuration,
        keyframes.length > 0 ? keyframes[keyframes.length - 1].tDepart : totalDuration,
    );

    // Binary search exact arc-length lookup
    function sampleAtDistance(sQuery, activeEyeHeight = eyeHeight) {
        if (samples.length === 0) {
            const e = getEntrancePose(model, activeEyeHeight);
            return { ...e, s: 0, tangentYaw: e.yaw };
        }
        const s = clamp(sQuery, 0, totalLengthM);
        let lo = 0;
        let hi = samples.length - 1;
        while (lo + 1 < hi) {
            const mid = (lo + hi) >> 1;
            if (samples[mid].s <= s) lo = mid;
            else hi = mid;
        }
        const a = samples[lo];
        const b = samples[hi];
        const span = b.s - a.s;
        const u = span > EPS ? clamp((s - a.s) / span, 0, 1) : 0;
        const x = a.x + (b.x - a.x) * u;
        const z = a.z + (b.z - a.z) * u;
        const refY = a.floorY + (b.floorY - a.floorY) * u;
        const floorY = sampleWalkableFloor(ctx, x, z, refY, WALKER_DEFAULTS.maxStepDelta)?.y ?? refY;

        // Forward lookahead tangent (0.8 m ahead for calm, non-twitchy yaw)
        const aheadS = Math.min(totalLengthM, s + 0.8);
        let alo = lo;
        let ahi = samples.length - 1;
        while (alo + 1 < ahi) {
            const mid = (alo + ahi) >> 1;
            if (samples[mid].s <= aheadS) alo = mid;
            else ahi = mid;
        }
        const aa = samples[alo];
        const ab = samples[ahi];
        const au = ab.s - aa.s > EPS ? clamp((aheadS - aa.s) / (ab.s - aa.s), 0, 1) : 0;
        const tx = aa.x + (ab.x - aa.x) * au;
        const tz = aa.z + (ab.z - aa.z) * au;

        let tangentYaw = 0;
        if (Math.hypot(tx - x, tz - z) > 0.02) {
            tangentYaw = lookAtAngles([x, floorY, z], [tx, floorY, tz]).yaw;
        } else if (samples.length >= 2) {
            const p0 = samples[Math.max(0, lo - 1)];
            const p1 = samples[Math.min(samples.length - 1, hi)];
            tangentYaw = lookAtAngles([p0.x, p0.floorY, p0.z], [p1.x, p1.floorY, p1.z]).yaw;
        }

        return {
            x,
            y: floorY + activeEyeHeight,
            z,
            floorY,
            s,
            tangentYaw,
            roomId: u < 0.5 ? a.roomId : b.roomId,
        };
    }

    function distanceAtTime(timeSec) {
        if (keyframes.length === 0) return { s: 0, holding: false, station: null };
        const t = clamp(timeSec, 0, durationSec);
        if (t <= keyframes[0].tDepart) {
            return {
                s: keyframes[0].s,
                holding: keyframes[0].actualHoldSec > 0 && t >= keyframes[0].tArrive,
                station: keyframes[0],
            };
        }
        for (let i = 0; i < keyframes.length - 1; i++) {
            const k0 = keyframes[i];
            const k1 = keyframes[i + 1];
            if (t >= k0.tDepart && t <= k1.tArrive) {
                const span = k1.tArrive - k0.tDepart;
                const u = span > EPS ? smoothstep((t - k0.tDepart) / span) : 1;
                return {
                    s: k0.s + (k1.s - k0.s) * u,
                    holding: false,
                    station: u < 0.5 ? k0 : k1,
                    fromStation: k0,
                    toStation: k1,
                    segmentProgress: u,
                };
            }
            if (t > k1.tArrive && t <= k1.tDepart) {
                return {
                    s: k1.s,
                    holding: true,
                    station: k1,
                };
            }
        }
        const last = keyframes[keyframes.length - 1];
        return { s: last.s, holding: true, station: last };
    }

    function sampleAtTime(timeSec, opts = {}) {
        const activeEyeHeight = opts.eyeHeight ?? eyeHeight;
        const levelHorizon = Boolean(opts.levelHorizon);
        const mapping = distanceAtTime(timeSec);
        const pt = sampleAtDistance(mapping.s, activeEyeHeight);

        let yaw = pt.tangentYaw;
        let pitch = 0;

        if (mapping.holding && mapping.station) {
            if (mapping.station.yaw !== null) yaw = mapping.station.yaw;
            pitch = mapping.station.pitch ?? 0;
        } else if (mapping.fromStation && mapping.toStation) {
            const u = mapping.segmentProgress;
            // Blend from departure station framing -> travel tangent -> arrival station framing
            const y0 = mapping.fromStation.yaw ?? pt.tangentYaw;
            const y1 = mapping.toStation.yaw ?? pt.tangentYaw;
            const p0 = mapping.fromStation.pitch ?? 0;
            const p1 = mapping.toStation.pitch ?? 0;
            if (u < 0.25) {
                const w = smoothstep(u / 0.25);
                yaw = lerpAngle(y0, pt.tangentYaw, w);
                pitch = p0 * (1 - w);
            } else if (u > 0.75) {
                const w = smoothstep((u - 0.75) / 0.25);
                yaw = lerpAngle(pt.tangentYaw, y1, w);
                pitch = p1 * w;
            } else {
                yaw = pt.tangentYaw;
                pitch = 0;
            }
        }

        if (levelHorizon === 'strict' || (levelHorizon && Math.abs(pitch) <= 0.22)) {
            pitch = 0;
        }

        const activeRoom = findActiveRoom(model, pt.x, pt.y, pt.z);

        return {
            x: pt.x,
            y: pt.y,
            z: pt.z,
            floorY: pt.floorY,
            yaw: wrapAngle(yaw),
            pitch: clamp(pitch, WALKER_DEFAULTS.pitchMin, WALKER_DEFAULTS.pitchMax),
            eyeHeight: activeEyeHeight,
            s: pt.s,
            timeSec: clamp(timeSec, 0, durationSec),
            holding: mapping.holding,
            station: mapping.station,
            roomId: activeRoom?.id || pt.roomId,
            roomName: activeRoom?.name || getRoomName(model, pt.roomId),
        };
    }

    function sampleAtProgress(progress, opts = {}) {
        const u = clamp(Number.isFinite(progress) ? progress : 0, 0, 1);
        return sampleAtTime(u * durationSec, opts);
    }

    return {
        routeId,
        name: routeName,
        reverse,
        totalLengthM,
        durationSec,
        wallClearance,
        samples,
        stations: keyframes,
        sampleAtDistance,
        distanceAtTime,
        sampleAtTime,
        sampleAtProgress,
    };
}

// --- Ray-Solid Intersection, Sightline Checker & Element Picking ---

function isGlazingElement(el) {
    if (!el) return false;
    return (
        el.kind === 'glazing' ||
        el.material === 'glazing_clear' ||
        el.material === 'glass' ||
        el.transparent === true
    );
}

function getElementAABB(el) {
    if (el?.bounds && Array.isArray(el.bounds.low) && Array.isArray(el.bounds.high)) {
        return { low: el.bounds.low, high: el.bounds.high };
    }
    const solid = el?.solid;
    if (solid && Array.isArray(solid.origin) && Array.isArray(solid.size)) {
        const [ox, oy, oz] = solid.origin;
        const [dx, dy, dz] = solid.size;
        return {
            low: [ox - dx / 2, oy, oz - dz / 2],
            high: [ox + dx / 2, oy + dy, oz + dz / 2],
        };
    }
    if (Array.isArray(el?.position) && Array.isArray(el?.size)) {
        const [ox, oy, oz] = el.position;
        const [dx, dy, dz] = el.size;
        return {
            low: [ox - dx / 2, oy, oz - dz / 2],
            high: [ox + dx / 2, oy + dy, oz + dz / 2],
        };
    }
    return null;
}

function rayIntersectsAABB(origin, dir, low, high, maxT) {
    let tmin = 0;
    let tmax = maxT;
    let hitAxis = -1;
    let hitSign = 0;

    for (let i = 0; i < 3; i++) {
        const d = dir[i];
        if (Math.abs(d) < 1e-10) {
            if (origin[i] < low[i] || origin[i] > high[i]) return null;
        } else {
            const invD = 1 / d;
            let t1 = (low[i] - origin[i]) * invD;
            let t2 = (high[i] - origin[i]) * invD;
            let sign = -1;
            if (t1 > t2) {
                const tmp = t1;
                t1 = t2;
                t2 = tmp;
                sign = 1;
            }
            if (t1 > tmin) {
                tmin = t1;
                hitAxis = i;
                hitSign = sign;
            }
            if (t2 < tmax) tmax = t2;
            if (tmin > tmax) return null;
        }
    }

    if (tmin <= 1e-5 || tmin >= maxT - 1e-5) return null;
    const normal = [0, 0, 0];
    if (hitAxis >= 0) normal[hitAxis] = hitSign;
    return {
        t: tmin,
        point: [
            origin[0] + dir[0] * tmin,
            origin[1] + dir[1] * tmin,
            origin[2] + dir[2] * tmin,
        ],
        normal,
    };
}

function rayIntersectsElement(origin, dir, el, maxT) {
    const solid = el?.solid;
    const rotY = solid && Number.isFinite(solid.rotationY) ? solid.rotationY : 0;

    if (solid?.shape === 'cylinder' && Array.isArray(solid.origin)) {
        const [ox, oy, oz] = solid.origin;
        const r = Number.isFinite(solid.radius)
            ? solid.radius
            : Array.isArray(solid.size)
              ? Math.max(solid.size[0], solid.size[2]) * 0.5
              : 0.25;
        const h = Array.isArray(solid.size) ? solid.size[1] : 3.0;
        const rx = origin[0] - ox;
        const rz = origin[2] - oz;
        const a = dir[0] * dir[0] + dir[2] * dir[2];
        const b = 2 * (rx * dir[0] + rz * dir[2]);
        const c = rx * rx + rz * rz - r * r;
        const disc = b * b - 4 * a * c;
        if (disc < 0 || a < 1e-10) return null;
        const sq = Math.sqrt(disc);
        for (const t of [(-b - sq) / (2 * a), (-b + sq) / (2 * a)]) {
            if (t > 1e-5 && t < maxT - 1e-5) {
                const py = origin[1] + dir[1] * t;
                if (py >= oy && py <= oy + h) {
                    const px = origin[0] + dir[0] * t;
                    const pz = origin[2] + dir[2] * t;
                    const nl = Math.hypot(px - ox, pz - oz) || 1;
                    return { t, point: [px, py, pz], normal: [(px - ox) / nl, 0, (pz - oz) / nl] };
                }
            }
        }
        return null;
    }

    if (rotY !== 0 && solid && Array.isArray(solid.origin) && Array.isArray(solid.size)) {
        const [ox, oy, oz] = solid.origin;
        const [dx, dy, dz] = solid.size;
        const cos = Math.cos(-rotY);
        const sin = Math.sin(-rotY);
        const rel = [origin[0] - ox, origin[1] - oy, origin[2] - oz];
        const loOrigin = [rel[0] * cos - rel[2] * sin, rel[1], rel[0] * sin + rel[2] * cos];
        const loDir = [dir[0] * cos - dir[2] * sin, dir[1], dir[0] * sin + dir[2] * cos];
        const hit = rayIntersectsAABB(loOrigin, loDir, [-dx / 2, 0, -dz / 2], [dx / 2, dy, dz / 2], maxT);
        if (!hit) return null;
        const wCos = Math.cos(rotY);
        const wSin = Math.sin(rotY);
        const wn = [
            hit.normal[0] * wCos - hit.normal[2] * wSin,
            hit.normal[1],
            hit.normal[0] * wSin + hit.normal[2] * wCos,
        ];
        return {
            t: hit.t,
            point: [
                origin[0] + dir[0] * hit.t,
                origin[1] + dir[1] * hit.t,
                origin[2] + dir[2] * hit.t,
            ],
            normal: wn,
        };
    }

    const box = getElementAABB(el);
    if (!box) return null;
    const boxHit = rayIntersectsAABB(origin, dir, box.low, box.high, maxT);
    if (!boxHit) return null;

    if (solid?.shape === 'mesh' && solid.positions && solid.positions.length >= 9) {
        const pos = solid.positions;
        const idx = solid.indices && solid.indices.length >= 3 ? solid.indices : null;
        const triCount = idx ? Math.floor(idx.length / 3) : Math.floor(pos.length / 9);
        const vertCount = Math.floor(pos.length / 3);
        let bestT = maxT;
        let bestN = null;
        for (let t = 0; t < triCount; t++) {
            const i0 = idx ? idx[t * 3] : t * 3;
            const i1 = idx ? idx[t * 3 + 1] : t * 3 + 1;
            const i2 = idx ? idx[t * 3 + 2] : t * 3 + 2;
            if (i0 < 0 || i0 >= vertCount || i1 < 0 || i1 >= vertCount || i2 < 0 || i2 >= vertCount) continue;
            const o0 = i0 * 3, o1 = i1 * 3, o2 = i2 * 3;
            const ax = pos[o0], ay = pos[o0 + 1], az = pos[o0 + 2];
            const e1x = pos[o1] - ax, e1y = pos[o1 + 1] - ay, e1z = pos[o1 + 2] - az;
            const e2x = pos[o2] - ax, e2y = pos[o2 + 1] - ay, e2z = pos[o2 + 2] - az;
            const px = dir[1] * e2z - dir[2] * e2y;
            const py = dir[2] * e2x - dir[0] * e2z;
            const pz = dir[0] * e2y - dir[1] * e2x;
            const det = e1x * px + e1y * py + e1z * pz;
            if (Math.abs(det) < 1e-9) continue;
            const invDet = 1 / det;
            const tx = origin[0] - ax, ty = origin[1] - ay, tz = origin[2] - az;
            const u = (tx * px + ty * py + tz * pz) * invDet;
            if (u < -1e-6 || u > 1 + 1e-6) continue;
            const qx = ty * e1z - tz * e1y;
            const qy = tz * e1x - tx * e1z;
            const qz = tx * e1y - ty * e1x;
            const v = (dir[0] * qx + dir[1] * qy + dir[2] * qz) * invDet;
            if (v < -1e-6 || u + v > 1 + 1e-6) continue;
            const hitT = (e2x * qx + e2y * qy + e2z * qz) * invDet;
            if (hitT > 1e-4 && hitT < bestT) {
                bestT = hitT;
                bestN = normalize3([
                    e1y * e2z - e1z * e2y,
                    e1z * e2x - e1x * e2z,
                    e1x * e2y - e1y * e2x,
                ]);
            }
        }
        if (!bestN) return null;
        return {
            t: bestT,
            point: [
                origin[0] + dir[0] * bestT,
                origin[1] + dir[1] * bestT,
                origin[2] + dir[2] * bestT,
            ],
            normal: bestN,
        };
    }

    return boxHit;
}

function pointInsideOpening(pt, op) {
    if (!op || op.sealed === true) return false;
    if (!Array.isArray(op.center) || !Number.isFinite(op.width) || !Number.isFinite(op.height)) {
        return false;
    }
    const [cx, cy, cz] = op.center;
    const halfW = op.width * 0.5 + 0.02;
    const halfH = op.height * 0.5 + 0.02;
    const halfD = Math.max(0.6, (op.revealDepth || 0.6) * 0.65);

    const n = Array.isArray(op.normal) ? normalize3(op.normal) : [0, 0, 1];
    // Build orthonormal basis (u, v, n) for the opening plane
    const up = Math.abs(n[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
    const u = normalize3(cross3(up, n));
    const v = normalize3(cross3(n, u));
    const rel = sub3(pt, [cx, cy, cz]);

    const du = Math.abs(dot3(rel, u));
    const dv = Math.abs(dot3(rel, v));
    const dn = Math.abs(dot3(rel, n));

    return du <= halfW && dv <= halfH && dn <= halfD;
}

function findMatchingOpening(pt, el, openings) {
    if (!Array.isArray(openings) || openings.length === 0) return null;
    for (const op of openings) {
        if (op.sealed === true) continue;
        const host = op.hostElementId || op.elementId;
        if (host && el && host !== el.id) continue;
        if (pointInsideOpening(pt, op)) return op;
    }
    return null;
}

export function verifySightline(model, from, to, options = {}) {
    const delta = sub3(to, from);
    const totalDistance = Math.hypot(delta[0], delta[1], delta[2]);
    if (totalDistance < EPS) {
        return {
            clear: true,
            blockedBy: null,
            hitDistance: null,
            totalDistance: 0,
            hitPoint: null,
            traversedOpeningIds: [],
            hits: [],
        };
    }

    const dir = [delta[0] / totalDistance, delta[1] / totalDistance, delta[2] / totalDistance];
    const elements = Array.isArray(model?.elements) ? model.elements : [];
    const openings = Array.isArray(model?.openings) ? model.openings : [];
    const ignoreSet = new Set(options.ignoreElementIds || []);
    if (options.targetElementId) ignoreSet.add(options.targetElementId);
    const excludeGlazing = options.excludeGlazing !== false;
    const passThroughAcousticScreens = Boolean(options.passThroughAcousticScreens);

    const rawHits = [];
    for (const el of elements) {
        if (!el || ignoreSet.has(el.id)) continue;
        if (excludeGlazing && isGlazingElement(el)) continue;
        if (passThroughAcousticScreens && el.kind === 'screen' && (el.openFraction ?? 0) > 0) continue;

        const hit = rayIntersectsElement(from, dir, el, totalDistance);
        if (!hit) continue;

        const op = findMatchingOpening(hit.point, el, openings);
        rawHits.push({
            elementId: el.id,
            distance: hit.t,
            point: hit.point,
            normal: hit.normal,
            openingId: op ? op.id : null,
        });
    }

    rawHits.sort((a, b) => a.distance - b.distance);

    const traversedOpeningIds = [];
    let firstBlocker = null;

    for (const h of rawHits) {
        if (h.openingId) {
            if (!traversedOpeningIds.includes(h.openingId)) traversedOpeningIds.push(h.openingId);
            continue;
        }
        firstBlocker = h;
        break;
    }

    // Also detect any standalone openings the ray passes through (even if host wall was split into jamb pieces)
    for (const op of openings) {
        if (op.sealed === true || !Array.isArray(op.center)) continue;
        const tProj = dot3(sub3(op.center, from), dir);
        if (tProj > 1e-4 && tProj < totalDistance - 1e-4) {
            if (firstBlocker && tProj > firstBlocker.distance) continue;
            const ptOnRay = [
                from[0] + dir[0] * tProj,
                from[1] + dir[1] * tProj,
                from[2] + dir[2] * tProj,
            ];
            if (pointInsideOpening(ptOnRay, op) && !traversedOpeningIds.includes(op.id)) {
                traversedOpeningIds.push(op.id);
            }
        }
    }

    return {
        clear: !firstBlocker,
        blockedBy: firstBlocker ? firstBlocker.elementId : null,
        hitDistance: firstBlocker ? firstBlocker.distance : null,
        totalDistance,
        hitPoint: firstBlocker ? firstBlocker.point : null,
        traversedOpeningIds,
        hits: rawHits,
    };
}

export function verifyModelSightlines(model) {
    const sightlines = Array.isArray(model?.sightlines) ? model.sightlines : [];
    const results = sightlines.map((sl) => {
        const primary = verifySightline(model, sl.from, sl.to, {
            targetElementId: sl.targetElementId,
        });
        let ok = sl.mustBeUnobstructed ? primary.clear : true;
        let occlusionCheck = null;

        if (sl.mustBeOccludedBefore && Array.isArray(sl.mustBeOccludedBefore.observer)) {
            const occ = verifySightline(model, sl.mustBeOccludedBefore.observer, sl.to, {
                targetElementId: sl.targetElementId,
            });
            const occluded = !occ.clear;
            const byExpected =
                !sl.mustBeOccludedBefore.occluderElementId ||
                occ.blockedBy === sl.mustBeOccludedBefore.occluderElementId;
            occlusionCheck = {
                occluded,
                blockedBy: occ.blockedBy,
                expectedOccluder: sl.mustBeOccludedBefore.occluderElementId || null,
                ok: occluded && byExpected,
            };
            if (!occlusionCheck.ok) ok = false;
        }

        return {
            id: sl.id,
            name: sl.name,
            ok,
            primary,
            occlusionCheck,
        };
    });

    return {
        ok: results.every((r) => r.ok),
        results,
    };
}

export function pickElementAtRay(model, origin, dir, options = {}) {
    const unitDir = normalize3(dir);
    const maxDistance = Number.isFinite(options.maxDistance) ? options.maxDistance : 120;
    const includeGlazing = options.includeGlazing !== false;
    const elements = Array.isArray(model?.elements) ? model.elements : [];
    const openings = Array.isArray(model?.openings) ? model.openings : [];
    const provenanceList = Array.isArray(model?.provenance) ? model.provenance : [];

    let best = null;
    for (const el of elements) {
        if (!el) continue;
        if (!includeGlazing && isGlazingElement(el)) continue;
        const hit = rayIntersectsElement(origin, unitDir, el, maxDistance);
        if (!hit) continue;

        const op = findMatchingOpening(hit.point, el, openings);
        // If we hit a host wall inside an open aperture, let the ray pass through to what's behind it
        if (op && !op.sealed && options.stopAtOpenings !== true) {
            continue;
        }

        if (!best || hit.t < best.distance) {
            best = {
                elementId: el.id,
                roomId: el.roomId || null,
                openingId: op ? op.id : null,
                kind: el.kind || null,
                material: el.material || null,
                distance: hit.t,
                point: hit.point,
                normal: hit.normal,
            };
        }
    }

    if (!best) return null;

    // Also attach openingId if the picked point sits on a sealed reveal or doorway jamb
    if (!best.openingId) {
        for (const op of openings) {
            const host = op.hostElementId || op.elementId;
            if (host === best.elementId && Array.isArray(op.center)) {
                const d = Math.hypot(
                    best.point[0] - op.center[0],
                    best.point[1] - op.center[1],
                    best.point[2] - op.center[2],
                );
                if (d <= Math.max(op.width || 1, op.height || 1) * 0.75) {
                    best.openingId = op.id;
                    break;
                }
            }
        }
    }

    const provenance = provenanceList.filter((pr) => {
        const matchEl = Array.isArray(pr.elementIds) && pr.elementIds.includes(best.elementId);
        const matchOp =
            best.openingId && Array.isArray(pr.openingIds) && pr.openingIds.includes(best.openingId);
        return matchEl || matchOp;
    });

    return {
        ...best,
        provenance,
    };
}

export function findEarlierOccurrence(model, elementId) {
    const elements = Array.isArray(model?.elements) ? model.elements : [];
    const openings = Array.isArray(model?.openings) ? model.openings : [];
    const provenanceList = Array.isArray(model?.provenance) ? model.provenance : [];
    const waypoints = Array.isArray(model?.circulation?.waypoints) ? model.circulation.waypoints : [];
    const cameras = Array.isArray(model?.cameras) ? model.cameras : [];

    const targetEl = elements.find((e) => e.id === elementId);
    const targetOp = openings.find((o) => o.id === elementId || o.hostElementId === elementId);

    const wpOrder = new Map();
    waypoints.forEach((wp, idx) => {
        if (wp.roomId && !wpOrder.has(wp.roomId)) {
            wpOrder.set(wp.roomId, Number.isFinite(wp.sMetres) ? wp.sMetres : idx * 3);
        }
    });
    const orderOfRoom = (roomId) => (wpOrder.has(roomId) ? wpOrder.get(roomId) : Infinity);

    const targetRoomOrder = targetEl ? orderOfRoom(targetEl.roomId) : Infinity;

    // 1. Check provenance entries touching this element/opening for earlier groupRange / timeIntervalSec
    const relatedProv = provenanceList.filter(
        (pr) =>
            (Array.isArray(pr.elementIds) && pr.elementIds.includes(elementId)) ||
            (Array.isArray(pr.openingIds) && pr.openingIds.includes(elementId)),
    );

    for (const pr of relatedProv) {
        const targetStart = Array.isArray(pr.timeIntervalSec) ? pr.timeIntervalSec[0] : Infinity;
        const earlierProv = provenanceList
            .filter(
                (other) =>
                    other !== pr &&
                    other.rule === pr.rule &&
                    Array.isArray(other.timeIntervalSec) &&
                    other.timeIntervalSec[0] < targetStart,
            )
            .sort((a, b) => a.timeIntervalSec[0] - b.timeIntervalSec[0])[0];

        if (earlierProv) {
            const earlierElementId = earlierProv.elementIds?.[0] || null;
            const earlierOpeningId = earlierProv.openingIds?.[0] || null;
            const earlierEl = elements.find((e) => e.id === earlierElementId);
            const earlierRoomId = earlierEl?.roomId || null;
            const earlierWaypoint =
                waypoints.find((w) => w.roomId === earlierRoomId) || waypoints[0] || null;
            const earlierCamera =
                cameras.find((c) => earlierWaypoint && c.beat === earlierWaypoint.beat) || null;
            return {
                found: true,
                earlierElementId,
                earlierOpeningId,
                earlierRoomId,
                earlierWaypoint,
                earlierCamera,
                rule: earlierProv.rule,
                reason: earlierProv.reason || `Earlier occurrence of ${earlierProv.rule} rule.`,
            };
        }
    }

    // 2. Check openings with earlier bayIndex (e.g., Bay 33 sealed reveal -> earlier paired reveal)
    if (targetOp && Number.isFinite(targetOp.bayIndex)) {
        const earlierOp = openings
            .filter(
                (o) =>
                    o.id !== targetOp.id &&
                    Number.isFinite(o.bayIndex) &&
                    o.bayIndex < targetOp.bayIndex &&
                    !o.sealed,
            )
            .sort((a, b) => a.bayIndex - b.bayIndex)[0];
        if (earlierOp) {
            const hostEl = elements.find((e) => e.id === (earlierOp.hostElementId || earlierOp.elementId));
            const earlierRoomId = hostEl?.roomId || earlierOp.connectsRooms?.[0] || null;
            const earlierWaypoint = waypoints.find((w) => w.roomId === earlierRoomId) || waypoints[0] || null;
            return {
                found: true,
                earlierElementId: hostEl?.id || null,
                earlierOpeningId: earlierOp.id,
                earlierRoomId,
                earlierWaypoint,
                earlierCamera: null,
                rule: 'motifs',
                reason: `Earlier paired opening at bay ${earlierOp.bayIndex}.`,
            };
        }
    }

    // 3. Fallback: earliest element of the same kind in an earlier room along the route
    if (targetEl) {
        const earlierEl = elements
            .filter(
                (e) =>
                    e.id !== targetEl.id &&
                    e.kind === targetEl.kind &&
                    orderOfRoom(e.roomId) < targetRoomOrder,
            )
            .sort((a, b) => orderOfRoom(a.roomId) - orderOfRoom(b.roomId))[0];
        if (earlierEl) {
            const earlierWaypoint = waypoints.find((w) => w.roomId === earlierEl.roomId) || null;
            return {
                found: true,
                earlierElementId: earlierEl.id,
                earlierOpeningId: null,
                earlierRoomId: earlierEl.roomId,
                earlierWaypoint,
                earlierCamera: null,
                rule: null,
                reason: `Earlier ${earlierEl.kind} along the route in ${getRoomName(model, earlierEl.roomId) || earlierEl.roomId}.`,
            };
        }
    }

    return {
        found: false,
        earlierElementId: null,
        earlierOpeningId: null,
        earlierRoomId: null,
        earlierWaypoint: null,
        earlierCamera: null,
        rule: null,
        reason: 'No earlier occurrence found along the route.',
    };
}

// --- Stateful First-Person Walker Controller (`createWalker`) ---

export function createWalker(model, options = {}) {
    let ctx = buildNavContext(model, options);

    const cfg = {
        eyeHeight: Number.isFinite(options.eyeHeight) ? options.eyeHeight : WALKER_DEFAULTS.eyeHeight,
        accessibleEyeHeight: Number.isFinite(options.accessibleEyeHeight)
            ? options.accessibleEyeHeight
            : WALKER_DEFAULTS.accessibleEyeHeight,
        radius: ctx.radius,
        headroom: ctx.headroom,
        strollSpeed: Number.isFinite(options.strollSpeed) ? options.strollSpeed : WALKER_DEFAULTS.strollSpeed,
        fov: Number.isFinite(options.fov) ? options.fov : WALKER_DEFAULTS.fov,
        pitchMin: Number.isFinite(options.pitchMin) ? options.pitchMin : WALKER_DEFAULTS.pitchMin,
        pitchMax: Number.isFinite(options.pitchMax) ? options.pitchMax : WALKER_DEFAULTS.pitchMax,
        accelTau: Number.isFinite(options.accelTau) ? options.accelTau : WALKER_DEFAULTS.accelTau,
        decelTau: Number.isFinite(options.decelTau) ? options.decelTau : WALKER_DEFAULTS.decelTau,
    };

    let accessibleHeightActive = Boolean(options.accessibleEyeHeightActive);
    let levelHorizon = Boolean(options.levelHorizon);
    let reducedMotion = Boolean(options.reducedMotion);
    let mode = options.mode === 'follow' || options.mode === 'inspect' ? options.mode : 'free';

    function safeEntry(entry) {
        const check = isPositionValid(ctx, entry.x, entry.z, { refY: entry.floorY });
        if (check.valid) return { ...entry, floorY: check.floor.y };
        const target = findNearestValidPoint(ctx, entry.x, entry.z);
        return target ? { ...entry, ...target } : null;
    }

    const requestedPose = options.initialPose
        ? {
              ...getEntrancePose(model, accessibleHeightActive ? cfg.accessibleEyeHeight : cfg.eyeHeight),
              ...options.initialPose,
          }
        : getEntrancePose(model, accessibleHeightActive ? cfg.accessibleEyeHeight : cfg.eyeHeight);

    const startPose = safeEntry(requestedPose) ?? requestedPose;
    const startFloor = sampleWalkableFloor(ctx, startPose.x, startPose.z, startPose.floorY);
    const activeEyeHeight = () => (accessibleHeightActive ? cfg.accessibleEyeHeight : cfg.eyeHeight);

    const pose = {
        x: startPose.x,
        y: (startFloor ? startFloor.y : startPose.floorY ?? 0) + activeEyeHeight(),
        z: startPose.z,
        floorY: startFloor ? startFloor.y : startPose.floorY ?? 0,
        yaw: wrapAngle(startPose.yaw ?? 0),
        pitch: levelHorizon ? 0 : clamp(startPose.pitch ?? 0, cfg.pitchMin, cfg.pitchMax),
        roll: 0,
        eyeHeight: activeEyeHeight(),
        fov: cfg.fov,
        roomId: startFloor?.roomId ?? startPose.roomId ?? null,
    };

    // Velocity in world XZ (m/s)
    let vx = 0;
    let vz = 0;
    let currentEyeHeight = activeEyeHeight();
    let currentFov = cfg.fov;

    // Click-to-walk target state
    let walkTarget = null;
    let stuckTimer = 0;

    // Undo stack (bounded)
    const undoStack = [];
    const pushUndo = (label = 'move') => {
        undoStack.push({
            label,
            x: pose.x,
            y: pose.y,
            z: pose.z,
            floorY: pose.floorY,
            yaw: pose.yaw,
            pitch: pose.pitch,
            roomId: pose.roomId,
        });
        if (undoStack.length > 32) undoStack.shift();
    };

    // Guided tour state (for 'follow' mode)
    // Preserve the authored itinerary for inspection. Guided travel, including
    // seeks, stops before the first unsupported or obstructed segment.
    function checkedTour(opts) {
        const route = createGuideTour(ctx.model, { ...opts, eyeHeight: activeEyeHeight() });
        const { samples } = route;
        let previous;
        for (let i = 0; i < samples.length; i++) {
            const a = samples[Math.max(0, i - 1)], b = samples[i];
            const floor = sampleWalkableFloor(ctx, b.x, b.z, b.floorY, WALKER_DEFAULTS.maxStepDelta);
            if (!segmentFits(ctx, a.x, a.z, previous ?? floor, b.x, b.z, floor,
                cfg.radius, cfg.headroom, WALKER_DEFAULTS.maxStepDelta)) {
                return { ...route, blockedAt: i === 0 ? 0 : a.s, invalidStart: i === 0 };
            }
            previous = floor;
        }
        return { ...route, blockedAt: null };
    }
    let tour = checkedTour({ routeId: options.routeId, reverse: Boolean(options.reverse) });
    let tourTimeSec = 0;
    let lastNotice = null;

    function effectivePitch(rawPitch) {
        const clamped = clamp(rawPitch, cfg.pitchMin, cfg.pitchMax);
        if (levelHorizon === 'strict') return 0;
        if (levelHorizon && Math.abs(clamped) <= 0.22) return 0;
        return clamped;
    }

    function snapshotPose() {
        const hasRoomPolys =
            Array.isArray(ctx.model?.rooms) && ctx.model.rooms.some((r) => Boolean(extractPolygonXZ(r)));
        const activeRoom = findActiveRoom(ctx.model, pose.x, pose.y, pose.z);
        const roomId = activeRoom?.id ?? (hasRoomPolys ? null : pose.roomId || null);
        const roomName = activeRoom?.name ?? (roomId ? getRoomName(ctx.model, roomId) : null);
        return {
            x: pose.x,
            y: pose.y,
            z: pose.z,
            floorY: pose.floorY,
            yaw: pose.yaw,
            pitch: effectivePitch(pose.pitch),
            roll: 0,
            eyeHeight: currentEyeHeight,
            fov: currentFov, // Never zooms with speed
            roomId,
            roomName,
            mode,
            levelHorizon,
            reducedMotion,
            accessibleEyeHeight: accessibleHeightActive,
            playbackCoupled: mode === 'follow',
        };
    }

    function setMode(nextMode, opts = {}) {
        if (!['free', 'follow', 'inspect'].includes(nextMode)) {
            throw Error(`Unsupported visit mode "${nextMode}".`);
        }
        if (nextMode === mode && !opts.restartTour && !opts.routeId && opts.reverse === undefined &&
            opts.timeSec === undefined && opts.durationSec === undefined) return snapshotPose();
        if (nextMode === 'inspect') {
            // Exact pose preserved, zero velocity drift
            vx = 0;
            vz = 0;
            walkTarget = null;
        } else if (nextMode === 'follow') {
            vx = 0;
            vz = 0;
            walkTarget = null;
            if (opts.routeId || opts.reverse !== undefined || opts.durationSec !== undefined) {
                tour = checkedTour({
                    routeId: opts.routeId,
                    reverse: opts.reverse,
                    durationSec: opts.durationSec,
                });
            }
            if (Number.isFinite(opts.timeSec)) tourTimeSec = opts.timeSec;
            else if (opts.restartTour) tourTimeSec = 0;
        }
        mode = nextMode;
        return snapshotPose();
    }

    function interruptFollow() {
        if (mode !== 'follow') return false;
        // Zero-jump handoff: exact current pose becomes the free-walk pose
        mode = 'free';
        vx = 0;
        vz = 0;
        walkTarget = null;
        return true;
    }

    function setAccessibleEyeHeight(enabled) {
        accessibleHeightActive = Boolean(enabled);
        const target = activeEyeHeight();
        if (reducedMotion) {
            currentEyeHeight = target;
            pose.eyeHeight = target;
            pose.y = pose.floorY + target;
        }
        return snapshotPose();
    }

    function setLevelHorizon(enabled) {
        levelHorizon = enabled === 'strict' ? 'strict' : Boolean(enabled);
        pose.pitch = effectivePitch(pose.pitch);
        return snapshotPose();
    }

    function setReducedMotion(enabled) {
        reducedMotion = Boolean(enabled);
        if (reducedMotion) {
            currentEyeHeight = activeEyeHeight();
            pose.eyeHeight = currentEyeHeight;
            pose.y = pose.floorY + currentEyeHeight;
        }
        return snapshotPose();
    }

    function setWalkTarget(x, z) {
        if (!Number.isFinite(x) || !Number.isFinite(z)) return { ok: false, target: null, reason: 'Invalid target.' };
        if (mode === 'follow') interruptFollow();
        if (mode === 'inspect') mode = 'free';

        let targetPt = null;
        const direct = isPositionValid(ctx, x, z, { refY: pose.floorY });
        if (direct.valid) {
            targetPt = { x, z, floorY: direct.floor.y, roomId: direct.floor.roomId };
        } else {
            const nearest = findNearestValidPoint(ctx, x, z);
            if (nearest) {
                targetPt = { x: nearest.x, z: nearest.z, floorY: nearest.floorY, roomId: nearest.roomId };
            }
        }
        if (!targetPt) return { ok: false, target: null, reason: 'No walkable floor near target.' };

        pushUndo('click-to-walk');
        stuckTimer = 0;

        const markerPose = {
            x: targetPt.x,
            y: targetPt.floorY + 0.02,
            z: targetPt.z,
            roomId: targetPt.roomId,
        };

        if (reducedMotion) {
            // Move instantly without camera travel.
            const yaw =
                Math.hypot(targetPt.x - pose.x, targetPt.z - pose.z) > 0.05
                    ? lookAtAngles([pose.x, pose.floorY, pose.z], [targetPt.x, targetPt.floorY, targetPt.z]).yaw
                    : pose.yaw;
            pose.x = targetPt.x;
            pose.z = targetPt.z;
            pose.floorY = targetPt.floorY;
            pose.y = targetPt.floorY + currentEyeHeight;
            pose.yaw = yaw;
            pose.roomId = targetPt.roomId;
            vx = 0;
            vz = 0;
            walkTarget = null;
            return { ok: true, arrived: true, target: { ...targetPt, markerPose }, pose: snapshotPose() };
        }

        walkTarget = {
            ...targetPt,
            markerPose,
            active: true,
        };
        return { ok: true, arrived: false, target: walkTarget, pose: snapshotPose() };
    }

    function clearWalkTarget() {
        walkTarget = null;
    }

    function undoMove() {
        if (undoStack.length === 0) {
            return { ok: false, pose: snapshotPose(), notice: 'No earlier position to undo.' };
        }
        const prev = undoStack.pop();
        if (mode === 'follow') interruptFollow();
        pose.x = prev.x;
        pose.z = prev.z;
        pose.floorY = prev.floorY;
        pose.y = prev.floorY + currentEyeHeight;
        pose.yaw = prev.yaw;
        pose.pitch = levelHorizon ? 0 : prev.pitch;
        pose.roomId = prev.roomId;
        vx = 0;
        vz = 0;
        walkTarget = null;
        lastNotice = 'Returned to previous position.';
        return { ok: true, pose: snapshotPose(), notice: lastNotice };
    }

    function returnToEntrance() {
        const entry = safeEntry(getEntrancePose(ctx.model, activeEyeHeight()));
        if (!entry) return { ok: false, pose: snapshotPose(), notice: 'No clear entrance.' };
        pushUndo('return-to-entrance');
        mode = 'free';
        pose.x = entry.x;
        pose.z = entry.z;
        pose.floorY = entry.floorY;
        currentEyeHeight = activeEyeHeight();
        currentFov = cfg.fov;
        pose.eyeHeight = currentEyeHeight;
        pose.y = entry.floorY + currentEyeHeight;
        pose.yaw = entry.yaw;
        pose.pitch = levelHorizon ? 0 : entry.pitch;
        pose.roomId = entry.roomId;
        vx = 0;
        vz = 0;
        walkTarget = null;
        lastNotice = 'Returned to entrance.';
        return { ok: true, pose: snapshotPose(), notice: lastNotice };
    }

    function applyModelUpdate(newModel, opts = {}) {
        const prev = snapshotPose();
        pushUndo('edit-recovery');
        const recovery = recoverPoseAfterEdit(newModel, prev, {
            eyeHeight: activeEyeHeight(),
            radius: cfg.radius,
            headroom: cfg.headroom,
        });
        ctx = buildNavContext(newModel, { radius: cfg.radius, headroom: cfg.headroom });
        // Retain undo history only where the updated floor still supports it.
        for (let i = undoStack.length - 1; i >= 0; i--) {
            const p = undoStack[i];
            if (!isPositionValid(ctx, p.x, p.z, { refY: p.floorY, maxStepDelta: EPS }).valid) {
                undoStack.splice(i, 1);
            }
        }
        pose.x = recovery.pose.x;
        pose.z = recovery.pose.z;
        pose.floorY = recovery.pose.floorY;
        pose.y = recovery.pose.floorY + currentEyeHeight;
        pose.roomId = recovery.pose.roomId;
        vx = 0;
        vz = 0;
        walkTarget = null;
        tour = checkedTour({
            routeId: opts.routeId || tour.routeId,
            reverse: opts.reverse ?? tour.reverse,
        });
        lastNotice = recovery.notice;
        return { ...recovery, pose: snapshotPose() };
    }

    function jumpToCamera(cameraIdOrPose) {
        let cam = null;
        if (typeof cameraIdOrPose === 'string') {
            cam = Array.isArray(ctx.model?.cameras)
                ? ctx.model.cameras.find((c) => c.id === cameraIdOrPose)
                : null;
        } else if (cameraIdOrPose && typeof cameraIdOrPose === 'object') {
            const pos = cameraIdOrPose.position;
            const px = Array.isArray(pos) ? pos[0] : cameraIdOrPose.x;
            const py = Array.isArray(pos) ? pos[1] : cameraIdOrPose.y;
            const pz = Array.isArray(pos) ? pos[2] : cameraIdOrPose.z;
            if (Number.isFinite(px) && Number.isFinite(py) && Number.isFinite(pz)) {
                cam = {
                    id: cameraIdOrPose.id || 'custom-pose',
                    position: [px, py, pz],
                    yaw: Number.isFinite(cameraIdOrPose.yaw) ? cameraIdOrPose.yaw : pose.yaw,
                    pitch: Number.isFinite(cameraIdOrPose.pitch) ? cameraIdOrPose.pitch : pose.pitch,
                    fov: Number.isFinite(cameraIdOrPose.fov) ? cameraIdOrPose.fov : undefined,
                };
            }
        }
        if (!cam) return { ok: false, pose: snapshotPose() };
        pushUndo(`camera:${cam.id}`);
        if (mode === 'follow') interruptFollow();
        const [x, y, z] = cam.position;
        const fl = sampleWalkableFloor(ctx, x, z);
        const activeRoom = findActiveRoom(ctx.model, x, y, z);
        pose.x = x;
        pose.z = z;
        pose.floorY = fl ? fl.y : y - currentEyeHeight;
        pose.y = y;
        pose.yaw = wrapAngle(cam.yaw ?? 0);
        pose.pitch = effectivePitch(cam.pitch ?? 0);
        currentFov = Number.isFinite(cam.fov) && cam.fov > 10 && cam.fov < 140 ? cam.fov : cfg.fov;
        pose.fov = currentFov;
        const hasRoomPolys =
            Array.isArray(ctx.model?.rooms) && ctx.model.rooms.some((r) => Boolean(extractPolygonXZ(r)));
        pose.roomId = activeRoom?.id ?? (hasRoomPolys ? null : fl?.roomId || null);
        vx = 0;
        vz = 0;
        walkTarget = null;
        return { ok: true, pose: snapshotPose() };
    }

    function followSample(timeSec) {
        const sample = tour.sampleAtTime(timeSec, { eyeHeight: currentEyeHeight, levelHorizon });
        if (tour.blockedAt !== null && (tour.invalidStart || sample.s > tour.blockedAt)) {
            const safe = tour.invalidStart ? snapshotPose() : tour.sampleAtDistance(tour.blockedAt, currentEyeHeight);
            Object.assign(sample, safe, { s: tour.blockedAt, blocked: true });
        }
        // An overlapping floor may win the height lookup between route knots.
        if (!isPositionValid(ctx, sample.x, sample.z, { refY: sample.floorY, maxStepDelta: EPS }).valid) {
            Object.assign(sample, snapshotPose(), { blocked: true });
        }
        if (sample.blocked) {
            sample.holding = true;
            sample.station = null;
            sample.roomName = getRoomName(ctx.model, sample.roomId);
            lastNotice = 'Guided walk stopped at a blocked path.';
        }
        pose.x = sample.x;
        pose.z = sample.z;
        pose.floorY = sample.floorY;
        pose.y = pose.floorY + currentEyeHeight;
        pose.yaw = sample.yaw;
        pose.pitch = effectivePitch(sample.pitch);
        pose.roomId = sample.roomId;
        vx = 0;
        vz = 0;
        return sample;
    }

    function stepFollowWalk(timeOrProgress, opts = {}) {
        const t = opts.normalized
            ? clamp(Number.isFinite(timeOrProgress) ? timeOrProgress : 0, 0, 1) * tour.durationSec
            : clamp(Number.isFinite(timeOrProgress) ? timeOrProgress : 0, 0, tour.durationSec);
        tourTimeSec = t;
        mode = 'follow';
        const sample = followSample(t);
        return {
            ...snapshotPose(),
            blocked: Boolean(sample.blocked),
            s: sample.s,
            timeSec: sample.timeSec,
            holding: sample.holding,
            station: sample.station,
        };
    }

    function step(dtRaw, input = {}) {
        const dt = Number.isFinite(dtRaw) && dtRaw > 0 ? Math.min(dtRaw, 1.0) : 0;

        // Ease eye height unless reduced motion is active.
        const targetEye = activeEyeHeight();
        if (reducedMotion || dt === 0) {
            currentEyeHeight = targetEye;
        } else {
            const alphaEye = 1 - Math.exp(-dt / 0.12);
            currentEyeHeight += (targetEye - currentEyeHeight) * alphaEye;
        }
        pose.eyeHeight = currentEyeHeight;

        const fwdInput = Number.isFinite(input.forward) ? input.forward : 0;
        const rightInput = Number.isFinite(input.right) ? input.right : 0;
        const yawDelta = Number.isFinite(input.lookDeltaYaw)
            ? input.lookDeltaYaw
            : Number.isFinite(input.lookDeltaX)
              ? input.lookDeltaX
              : 0;
        const pitchDelta = Number.isFinite(input.lookDeltaPitch)
            ? input.lookDeltaPitch
            : Number.isFinite(input.lookDeltaY)
              ? input.lookDeltaY
              : 0;

        const hasUserMoveInput = Math.abs(fwdInput) > 1e-4 || Math.abs(rightInput) > 1e-4;
        const hasUserLookInput = Math.abs(yawDelta) > 1e-5 || Math.abs(pitchDelta) > 1e-5;

        // Inspect mode: camera stays completely frozen
        if (mode === 'inspect') {
            pose.y = pose.floorY + currentEyeHeight;
            pose.pitch = levelHorizon ? 0 : pose.pitch;
            return { pose: snapshotPose(), collided: false, interruptedFollow: false };
        }

        // Follow mode: instant zero-jump interrupt on ANY user movement or drag input
        if (mode === 'follow') {
            if (hasUserMoveInput || hasUserLookInput) {
                interruptFollow();
                // Do not apply a teleport jump; return exact interrupted pose (plus look delta if any)
                if (hasUserLookInput) {
                    pose.yaw = wrapAngle(pose.yaw + yawDelta);
                    pose.pitch = levelHorizon ? 0 : clamp(pose.pitch + pitchDelta, cfg.pitchMin, cfg.pitchMax);
                }
                return { pose: snapshotPose(), collided: false, interruptedFollow: true };
            }

            if (Number.isFinite(input.musicTimeSec)) {
                tourTimeSec = clamp(input.musicTimeSec, 0, tour.durationSec);
            } else {
                tourTimeSec = clamp(tourTimeSec + dt, 0, tour.durationSec);
            }

            const sample = followSample(tourTimeSec);
            return {
                pose: snapshotPose(),
                collided: Boolean(sample.blocked),
                interruptedFollow: false,
                tourSample: sample,
            };
        }

        // Free mode: visitor completely owns movement & pace
        if (hasUserLookInput) {
            pose.yaw = wrapAngle(pose.yaw + yawDelta);
            pose.pitch = levelHorizon ? 0 : clamp(pose.pitch + pitchDelta, cfg.pitchMin, cfg.pitchMax);
        }

        if (hasUserMoveInput) {
            walkTarget = null;
        }

        const speed = Number.isFinite(input.speed) ? input.speed : cfg.strollSpeed;
        let desiredVx = 0;
        let desiredVz = 0;

        if (hasUserMoveInput) {
            // Normalize diagonal movement so diagonal speed never exceeds strollSpeed
            let f = fwdInput;
            let r = rightInput;
            const mag = Math.hypot(f, r);
            if (mag > 1) {
                f /= mag;
                r /= mag;
            }
            const fwdX = -Math.sin(pose.yaw);
            const fwdZ = -Math.cos(pose.yaw);
            const rgtX = Math.cos(pose.yaw);
            const rgtZ = -Math.sin(pose.yaw);
            desiredVx = (fwdX * f + rgtX * r) * speed;
            desiredVz = (fwdZ * f + rgtZ * r) * speed;
        } else if (walkTarget && walkTarget.active) {
            const dx = walkTarget.x - pose.x;
            const dz = walkTarget.z - pose.z;
            const dist = Math.hypot(dx, dz);
            if (dist <= 0.08) {
                walkTarget = null;
            } else {
                // Obstacle-aware steering toward walkTarget
                const baseAngle = Math.atan2(dz, dx);
                let chosenX = dx / dist;
                let chosenZ = dz / dist;
                const probeDist = Math.min(0.65, dist);
                const probeAngles = [0, 0.45, -0.45, 0.9, -0.9, 1.35, -1.35];
                for (const ang of probeAngles) {
                    const a = baseAngle + ang;
                    const px = pose.x + Math.cos(a) * probeDist;
                    const pz = pose.z + Math.sin(a) * probeDist;
                    if (isPositionValid(ctx, px, pz, { refY: pose.floorY, maxStepDelta: WALKER_DEFAULTS.maxStepDelta }).valid) {
                        chosenX = Math.cos(a);
                        chosenZ = Math.sin(a);
                        break;
                    }
                }
                const targetSpeed = Math.min(speed, dist / Math.max(dt, 0.12));
                desiredVx = chosenX * targetSpeed;
                desiredVz = chosenZ * targetSpeed;
            }
        }

        // Smooth exponential acceleration / deceleration (instant in reducedMotion)
        if (reducedMotion || dt === 0) {
            vx = desiredVx;
            vz = desiredVz;
        } else {
            const accelerating = Math.hypot(desiredVx, desiredVz) > Math.hypot(vx, vz);
            const tau = accelerating ? cfg.accelTau : cfg.decelTau;
            const alpha = 1 - Math.exp(-dt / Math.max(0.01, tau));
            vx += (desiredVx - vx) * alpha;
            vz += (desiredVz - vz) * alpha;
            if (Math.hypot(vx, vz) < 1e-4 && Math.hypot(desiredVx, desiredVz) === 0) {
                vx = 0;
                vz = 0;
            }
        }

        const stepDx = vx * dt;
        const stepDz = vz * dt;
        const prevX = pose.x;
        const prevZ = pose.z;

        const moveRes = sweepMove(ctx, pose.x, pose.z, pose.floorY, stepDx, stepDz, {
            radius: cfg.radius,
            headroom: cfg.headroom,
        });

        pose.x = moveRes.x;
        pose.z = moveRes.z;
        pose.floorY = moveRes.floorY;
        pose.y = moveRes.floorY + currentEyeHeight; // Zero head-bob, zero camera shake
        pose.roomId = moveRes.roomId;

        if (moveRes.collided && !moveRes.slid) {
            vx = 0;
            vz = 0;
        }

        // Cancel click-to-walk if blocked with no progress
        if (walkTarget && walkTarget.active) {
            const progressed = Math.hypot(pose.x - prevX, pose.z - prevZ);
            if (progressed < 0.002 * Math.max(1, dt * 60)) {
                stuckTimer += dt;
                if (stuckTimer > 0.6) walkTarget = null;
            } else {
                stuckTimer = 0;
            }
        }

        return {
            pose: snapshotPose(),
            collided: moveRes.collided,
            slid: moveRes.slid,
            hitObstacleIds: moveRes.hitObstacleIds,
            interruptedFollow: false,
            walkTarget: walkTarget ? { ...walkTarget } : null,
        };
    }

    return {
        getPose: snapshotPose,
        getMode: () => mode,
        getTour: () => tour,
        getWalkTarget: () => (walkTarget ? { ...walkTarget } : null),
        getLastNotice: () => lastNotice,
        setMode,
        interruptFollow,
        setAccessibleEyeHeight,
        setLevelHorizon,
        setReducedMotion,
        setWalkTarget,
        clearWalkTarget,
        undoMove,
        returnToEntrance,
        applyModelUpdate,
        jumpToCamera,
        stepFollowWalk,
        step,
        pickElementAtRay: (origin, dir, opts) => pickElementAtRay(ctx.model, origin, dir, opts),
        findEarlierOccurrence: (elementId) => findEarlierOccurrence(ctx.model, elementId),
        verifySightline: (from, to, opts) => verifySightline(ctx.model, from, to, opts),
    };
}
