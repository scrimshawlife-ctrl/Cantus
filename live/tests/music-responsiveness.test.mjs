import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { demonstrationForces } from '../audio.mjs';
import { analyzeAudio, analyzeEvents } from '../maker/analysis.mjs';
import { defaults as plateDefaults } from '../maker/plate.mjs';
import {
    generateBuildingModel,
    returningCourtExampleRecipe,
} from '../maker/proposals.mjs';
import { tessellateBuildingModel } from '../maker/craft.mjs';
import {
    contentHash,
    createDesignRevision,
    defaultRecipe,
    validateBuildingModel,
} from '../maker/schema.mjs';
import { createWalker, isPositionValid } from '../maker/walker.mjs';

const NATIVE_PROPOSALS = [
    'returning-court',
    'branching-hall',
    'excavated-terrace',
    'adaptive-grammar',
];

function recipeFor(pid, overrides = {}) {
    const base = pid === 'returning-court'
        ? returningCourtExampleRecipe(overrides)
        : defaultRecipe(pid, {
              rules: { plateInfluence: 0, ...(overrides.rules || {}) },
              ...(overrides.parameters ? { parameters: overrides.parameters } : {}),
              ...(overrides.generatorVersion !== undefined ? { generatorVersion: overrides.generatorVersion } : {}),
          });
    if (overrides.generatorVersion !== undefined && pid === 'returning-court') {
        base.generatorVersion = overrides.generatorVersion;
    }
    return base;
}

// ============================================================================
// 12 CONTRASTING MUSICAL FIXTURES (+ Bach BWV 846, Bach +7st, Jittered Bach)
// ============================================================================

function makeDroneEvents() {
    return Array.from({ length: 8 }, (_, i) => ({
        hz: 220,
        start: i,
        end: i + 0.9,
        power: 0.5,
    }));
}

function makeFugueEvents() {
    // 4-voice imitative counterpoint (bass, tenor, alto, soprano) with clear subject entries & wide register split
    const subject = [293.66, 329.63, 349.23, 392.0, 349.23, 329.63, 293.66, 261.63];
    const events = [];
    const entries = [
        { voice: 'soprano', offset: 0, mult: 2.0, power: 0.72 },
        { voice: 'alto', offset: 4, mult: 1.5, power: 0.78 },
        { voice: 'tenor', offset: 8, mult: 1.0, power: 0.85 },
        { voice: 'bass', offset: 12, mult: 0.5, power: 0.96 },
    ];
    for (let rep = 0; rep < 3; rep++) {
        for (const ent of entries) {
            const baseT = rep * 18 + ent.offset;
            for (let i = 0; i < subject.length; i++) {
                const start = baseT + i * 0.45;
                events.push({
                    hz: subject[i] * ent.mult * (rep === 1 ? 1.12246 : 1),
                    voice: ent.voice,
                    start,
                    end: start + 0.40,
                    power: ent.power * (rep === 2 ? 1.08 : 1),
                });
            }
        }
    }
    return { events, duration: 60 };
}

function makeSectionPattern(pattern, { restGap = 0, segDur = 6.0, powerScale = 1.0 } = {}) {
    const palettes = {
        A: { hz: [261.63, 329.63, 392.0, 523.25], step: 0.375, power: 0.68 },
        B: { hz: [369.99, 440.0, 554.37, 739.99], step: 0.25, power: 0.92 },
        C: { hz: [196.0, 246.94, 293.66, 392.0], step: 0.50, power: 0.52 },
        D: { hz: [311.13, 392.0, 466.16, 622.25], step: 0.20, power: 0.86 },
        E: { hz: [220.0, 277.18, 329.63, 440.0], step: 0.30, power: 0.62 },
    };
    const events = [];
    let t = 0;
    for (let pIdx = 0; pIdx < pattern.length; pIdx++) {
        const pal = palettes[pattern[pIdx]] || palettes.A;
        const count = Math.round(segDur / pal.step);
        for (let i = 0; i < count; i++) {
            events.push({
                hz: pal.hz[i % pal.hz.length],
                start: t,
                end: t + pal.step * 0.85,
                power: pal.power * powerScale,
            });
            t += pal.step;
        }
        if (restGap > 0 && pIdx < pattern.length - 1) t += restGap;
    }
    return { events, duration: t };
}

function makeSparseEvents() {
    const notes = [
        [220.0, 0.4, 2.0, 0.45],
        [329.63, 5.5, 7.2, 0.50],
        [261.63, 12.0, 13.8, 0.42],
        [392.0, 18.5, 20.4, 0.55],
        [220.0, 25.0, 27.0, 0.38],
        [440.0, 31.0, 32.8, 0.48],
    ];
    return {
        events: notes.map(([hz, start, end, power]) => ({ hz, start, end, power })),
        duration: 36,
    };
}

function makeDenseEvents() {
    const scale = [130.81, 164.81, 196.0, 261.63, 329.63, 392.0, 523.25, 659.25, 783.99, 1046.5];
    const events = [];
    const total = 24;
    for (let i = 0; i < 240; i++) {
        const start = i * 0.10;
        const p1 = scale[i % scale.length];
        const p2 = scale[(i * 3 + 2) % scale.length];
        const env = 0.55 + 0.45 * Math.sin((Math.PI * start) / total);
        events.push({ hz: p1, start, end: start + 0.085, power: env });
        events.push({ hz: p2, start, end: start + 0.085, power: env * 0.9 });
    }
    return { events, duration: total };
}

function makeRubatoEvents() {
    // Expressive accelerating & decelerating phrase with strong late peak
    const melody = [261.63, 293.66, 329.63, 349.23, 392.0, 440.0, 493.88, 523.25];
    const events = [];
    let t = 0;
    for (let phrase = 0; phrase < 4; phrase++) {
        for (let i = 0; i < 8; i++) {
            const stretch = 0.18 + 0.55 * (0.5 + 0.5 * Math.cos((i / 7) * Math.PI * 2 + phrase * 0.9));
            const peakBoost = phrase === 2 && i >= 4 ? 1.45 : 0.72;
            events.push({
                hz: melody[(i + phrase * 2) % melody.length] * (phrase === 1 ? 1.25 : 1.0),
                start: t,
                end: t + stretch * 0.88,
                power: 0.48 * peakBoost + 0.04 * (i % 3),
            });
            t += stretch;
        }
        t += 0.9;
    }
    return { events, duration: t };
}

function makePercussiveAnalysis(durationSec = 8.0, sampleRate = 8000) {
    const len = Math.round(durationSec * sampleRate);
    const samples = new Float32Array(len);
    const hits = [0.2, 0.75, 1.3, 1.55, 2.2, 2.8, 3.05, 3.3, 4.1, 4.6, 5.4, 6.2, 6.9, 7.5];
    let seed = 1337;
    for (let h = 0; h < hits.length; h++) {
        const s0 = Math.round(hits[h] * sampleRate);
        const burst = Math.round(0.06 * sampleRate);
        const amp = h === 8 ? 0.95 : 0.45 + (h % 3) * 0.12;
        for (let i = 0; i < burst && s0 + i < len; i++) {
            seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
            const noise = ((seed >>> 16) - 32768) / 32768;
            const env = Math.exp((-i / burst) * 6);
            samples[s0 + i] += noise * amp * env;
        }
    }
    return analyzeAudio(samples, sampleRate, { kind: 'Recording', info: 'Synthetic percussive bursts' });
}

function makeWideRegisterEvents() {
    const events = [];
    let t = 0;
    for (let bar = 0; bar < 16; bar++) {
        const lo = bar % 2 === 0 ? 65.41 : 82.41; // C2 / E2
        const hi = bar % 2 === 0 ? 1567.98 : 1760.0; // G6 / A6
        const pwr = bar >= 10 && bar <= 11 ? 1.0 : 0.65;
        events.push({ hz: lo, voice: 'bass', start: t, end: t + 0.9, power: pwr });
        events.push({ hz: hi, voice: 'soprano', start: t, end: t + 0.9, power: pwr });
        events.push({ hz: lo * 1.5, voice: 'bass', start: t + 0.95, end: t + 1.4, power: pwr * 0.85 });
        events.push({ hz: hi * 0.75, voice: 'soprano', start: t + 0.95, end: t + 1.4, power: pwr * 0.85 });
        t += 1.5;
    }
    return { events, duration: t };
}

function makeNarrowRegisterEvents() {
    const pitches = [261.63, 277.18, 293.66, 277.18]; // C4-C#4-D4 cluster
    const events = [];
    let t = 0;
    for (let i = 0; i < 40; i++) {
        const pwr = i >= 16 && i <= 20 ? 0.88 : 0.52;
        events.push({ hz: pitches[i % pitches.length], start: t, end: t + 0.42, power: pwr });
        t += 0.5;
    }
    return { events, duration: t };
}

function makeVeryShortEvents() {
    return {
        events: [
            { hz: 329.63, start: 0.1, end: 0.6, power: 0.6 },
            { hz: 493.88, start: 0.8, end: 1.4, power: 0.9 },
        ],
        duration: 1.5,
    };
}

function makeLongEvents() {
    // Extended 140s multi-section rondo A-B-A-C-A-D-A with rest breaks and climax
    return makeSectionPattern(['A', 'B', 'A', 'C', 'A', 'D', 'A'], { restGap: 2.0, segDur: 18.0 });
}

function buildFixtures() {
    const bwvEvents = demonstrationForces();
    const bwvDur = Math.max(...bwvEvents.map((e) => e.end));
    const bwv = analyzeEvents(bwvEvents, bwvDur, { kind: 'BWV 846', info: 'Bach Prelude in C major' });
    const bwvPlus7 = analyzeEvents(
        bwvEvents.map((e) => ({ ...e, hz: e.hz * 2 ** (7 / 12) })),
        bwvDur,
        { kind: 'BWV 846', info: 'Bach Prelude transposed +7 semitones' },
    );
    // Deterministic ±5 ms onset jitter
    const bwvJitter = analyzeEvents(
        bwvEvents.map((e, i) => {
            const j = ((i * 2654435761) % 11 - 5) * 0.001; // [-0.005, +0.005] s
            const start = Math.max(0, e.start + j);
            const end = Math.max(start + 0.01, e.end + j);
            return { ...e, start, end };
        }),
        bwvDur,
        { kind: 'BWV 846', info: 'Bach Prelude ±5ms jitter' },
    );

    const droneRaw = makeDroneEvents();
    const fugueRaw = makeFugueEvents();
    const abaRaw = makeSectionPattern(['A', 'B', 'A']);
    const throughRaw = makeSectionPattern(['A', 'B', 'C', 'D', 'E']);
    const sparseRaw = makeSparseEvents();
    const denseRaw = makeDenseEvents();
    const rubatoRaw = makeRubatoEvents();
    const wideRaw = makeWideRegisterEvents();
    const narrowRaw = makeNarrowRegisterEvents();
    const shortRaw = makeVeryShortEvents();
    const longRaw = makeLongEvents();

    const twelve = [
        ['01-drone', analyzeEvents(droneRaw, 8, { kind: 'Recording' })],
        ['02-fugue', analyzeEvents(fugueRaw.events, fugueRaw.duration, { kind: 'Recording' })],
        ['03-aba', analyzeEvents(abaRaw.events, abaRaw.duration, { kind: 'Recording' })],
        ['04-through', analyzeEvents(throughRaw.events, throughRaw.duration, { kind: 'Recording' })],
        ['05-sparse', analyzeEvents(sparseRaw.events, sparseRaw.duration, { kind: 'Recording' })],
        ['06-dense', analyzeEvents(denseRaw.events, denseRaw.duration, { kind: 'Recording' })],
        ['07-rubato', analyzeEvents(rubatoRaw.events, rubatoRaw.duration, { kind: 'Recording' })],
        ['08-percussive', makePercussiveAnalysis()],
        ['09-wide-reg', analyzeEvents(wideRaw.events, wideRaw.duration, { kind: 'Recording' })],
        ['10-narrow-reg', analyzeEvents(narrowRaw.events, narrowRaw.duration, { kind: 'Recording' })],
        ['11-very-short', analyzeEvents(shortRaw.events, shortRaw.duration, { kind: 'Recording' })],
        ['12-long', analyzeEvents(longRaw.events, longRaw.duration, { kind: 'Recording' })],
    ];

    return { twelve, bwv, bwvPlus7, bwvJitter };
}

// ============================================================================
// STRUCTURAL ROOM-GRAPH SIGNATURE & METRICS
// ============================================================================

export function roomGraphSignature(model) {
    const rooms = (model.rooms || []).map((r) => `${r.id}:${r.kind}`).sort();
    const cellToRoom = new Map();
    for (const c of model.acoustics?.cells || []) {
        cellToRoom.set(c.id, c.roomId);
    }
    const edgeSet = new Set();
    const addEdge = (a, b) => {
        if (!a || !b || a === b) return;
        const pair = a < b ? `${a}<->${b}` : `${b}<->${a}`;
        edgeSet.add(pair);
    };
    for (const pt of model.acoustics?.portals || []) {
        addEdge(cellToRoom.get(pt.cellA) || pt.cellA, cellToRoom.get(pt.cellB) || pt.cellB);
    }
    for (const op of model.openings || []) {
        if (Array.isArray(op.connectsRooms) && op.connectsRooms.length === 2) {
            addEdge(op.connectsRooms[0], op.connectsRooms[1]);
        }
    }
    const edges = [...edgeSet].sort();
    return `R[${rooms.join(',')}]|E[${edges.join(',')}]`;
}

function measureModel(model) {
    const sig = roomGraphSignature(model);
    const totalVolM3 = Math.round(
        (model.rooms || []).reduce((s, r) => s + (Number.isFinite(r.clearVolumeM3) ? r.clearVolumeM3 : 0), 0),
    );
    const maxHeightM = Number(
        Math.max(
            0,
            ...(model.rooms || []).map((r) => (r.ceilingY === null ? 0 : r.ceilingY - (r.floorY ?? 0))),
            ...(model.elements || []).map((e) => (e.kind === 'earth-mass' ? 0 : e.bounds?.high?.[1] ?? 0)),
        ).toFixed(2),
    );
    const primaryRoute = (model.circulation?.routes || []).find((r) => r.kind === 'primary');
    const routeLenM = Number((primaryRoute?.totalLengthM ?? 0).toFixed(2));
    const daylightOpeningsM2 = Number(
        (model.openings || [])
            .filter((o) => !o.sealed && o.kind !== 'doorway')
            .reduce((s, o) => s + (o.width || 0) * (o.height || 0), 0)
            .toFixed(2),
    );
    const openSkyM2 = Number(
        (model.acoustics?.cells || [])
            .reduce((s, c) => s + (c.openSkyAreaM2 || 0), 0)
            .toFixed(1),
    );
    const cellToRoom = new Map((model.acoustics?.cells || []).map((c) => [c.id, c.roomId]));
    const edgeSet = new Set();
    for (const pt of model.acoustics?.portals || []) {
        const a = cellToRoom.get(pt.cellA) || pt.cellA;
        const b = cellToRoom.get(pt.cellB) || pt.cellB;
        if (a && b && a !== b) edgeSet.add(a < b ? `${a}<->${b}` : `${b}<->${a}`);
    }
    for (const op of model.openings || []) {
        if (Array.isArray(op.connectsRooms) && op.connectsRooms.length === 2) {
            const [a, b] = op.connectsRooms;
            if (a && b && a !== b) edgeSet.add(a < b ? `${a}<->${b}` : `${b}<->${a}`);
        }
    }
    return {
        sig,
        rooms: (model.rooms || []).length,
        edges: edgeSet.size,
        elements: (model.elements || []).length,
        openings: (model.openings || []).length,
        totalVolM3,
        maxHeightM,
        routeLenM,
        daylightOpeningsM2,
        openSkyM2,
    };
}

function printTable(title, rows) {
    console.log(`\n=== ${title} ===`);
    console.log(
        'proposal           | input          | rm | ed | el  | op | vol    | hMax  | route  | dayM2  | skyM2 | graphHash',
    );
    console.log(
        '-------------------+----------------+----+----+-----+----+--------+-------+--------+--------+-------+----------',
    );
    for (const r of rows) {
        const gh = contentHash(r.sig).slice(0, 8);
        console.log(
            `${r.proposal.padEnd(18)} | ${r.input.padEnd(14)} | ${String(r.rooms).padStart(2)} | ${String(r.edges).padStart(2)} | ${String(r.elements).padStart(3)} | ${String(r.openings).padStart(2)} | ${String(r.totalVolM3).padStart(6)} | ${r.maxHeightM.toFixed(2).padStart(5)} | ${r.routeLenM.toFixed(2).padStart(6)} | ${r.daylightOpeningsM2.toFixed(2).padStart(6)} | ${r.openSkyM2.toFixed(1).padStart(5)} | ${gh}`,
        );
    }
}

function assertNoV2Overlaps(model, label) {
    const v2Rooms = new Set(
        (model.provenance || [])
            .filter((p) => p.parameter === 'perimeterRoom' || p.parameter === 'roomAddition' || p.parameter === 'excavatedRoom' || p.parameter === 'programAnnex')
            .map((p) => p.id.replace(/^prov-/, '')),
    );
    const v2Els = (model.elements || []).filter((e) => v2Rooms.has(e.roomId) && e.id.startsWith(`el-${e.roomId}-`));
    const all = (model.elements || []).filter((e) => e.kind !== 'earth-mass' && e.structuralRole !== 'site' && e.bounds?.low && e.bounds?.high);
    const ov = (a, b) => {
        const dx = Math.min(a.high[0], b.high[0]) - Math.max(a.low[0], b.low[0]);
        const dy = Math.min(a.high[1], b.high[1]) - Math.max(a.low[1], b.low[1]);
        const dz = Math.min(a.high[2], b.high[2]) - Math.max(a.low[2], b.low[2]);
        return dx > 0.02 && dy > 0.02 && dz > 0.02 ? [dx, dy, dz] : null;
    };
    for (const a of v2Els) {
        for (const b of all) {
            if (a.id === b.id) continue;
            // Ignore perpendicular butt joints within the exact same v2 room
            if (a.roomId === b.roomId && a.kind === 'wall' && b.kind === 'wall') continue;
            const hit = ov(a.bounds, b.bounds);
            assert.equal(
                hit,
                null,
                `${label}: 3D overlap ${a.id} x ${b.id} (${hit ? hit.map((v) => v.toFixed(2)).join('x') : ''})`,
            );
        }
    }
}

function assertV2RoomsReachable(model, label) {
    const v2RoomIds = new Set(
        (model.provenance || [])
            .filter((p) => p.parameter === 'perimeterRoom' || p.parameter === 'roomAddition' || p.parameter === 'excavatedRoom' || p.parameter === 'programAnnex')
            .map((p) => p.id.replace(/^prov-/, '')),
    );
    const floorsById = new Map((model.circulation?.floors || []).map((f) => [f.id, f]));
    const obstacles = model.circulation?.obstacles || [];
    const blocksSegment = (ax, az, bx, bz, refY) => {
        const steps = 20;
        for (let k = 0; k <= steps; k++) {
            const u = k / steps;
            const x = ax + (bx - ax) * u;
            const z = az + (bz - az) * u;
            for (const o of obstacles) {
                if (!o.bounds) continue;
                if (o.yMax <= refY + 0.12 || o.yMin >= refY + 1.95) continue;
                if (x > o.bounds.low[0] + 0.02 && x < o.bounds.high[0] - 0.02 && z > o.bounds.low[2] + 0.02 && z < o.bounds.high[2] - 0.02) {
                    return o.id;
                }
            }
        }
        return null;
    };
    const floors = model.circulation?.floors || [];
    for (const fl of floors) {
        if (!v2RoomIds.has(fl.roomId)) continue;
        // Must physically touch at least one connected floor (<= 0.05 m gap) AND allow walking across a shared doorway/opening!
        let foundWalkableLink = false;
        for (const pid of fl.connects || []) {
            const pFl = floorsById.get(pid);
            if (!pFl) continue;
            const [ax0, ax1, az0, az1] = fl.bounds;
            const [bx0, bx1, bz0, bz1] = pFl.bounds;
            const gapX = Math.max(0, Math.max(ax0 - bx1, bx0 - ax1));
            const gapZ = Math.max(0, Math.max(az0 - bz1, bz0 - az1));
            if (gapX > 0.05 || gapZ > 0.05) continue;
            const ovX0 = Math.max(ax0, bx0);
            const ovX1 = Math.min(ax1, bx1);
            const ovZ0 = Math.max(az0, bz0);
            const ovZ1 = Math.min(az1, bz1);
            const refY = fl.elevation ?? 0;
            // Sample crossing points along shared edge/overlap
            const samples = 9;
            for (let s = 1; s < samples; s++) {
                const u = s / samples;
                let tx, tz, px, pz, cx, cz;
                if (ovX1 - ovX0 > ovZ1 - ovZ0) {
                    tx = ovX0 + (ovX1 - ovX0) * u;
                    tz = 0.5 * (ovZ0 + ovZ1);
                    px = tx;
                    pz = pFl.bounds[2] < fl.bounds[2] ? Math.max(bz0 + 0.1, tz - 0.9) : Math.min(bz1 - 0.1, tz + 0.9);
                    cx = tx;
                    cz = fl.bounds[2] > pFl.bounds[2] ? Math.min(az1 - 0.1, tz + 0.9) : Math.max(az0 + 0.1, tz - 0.9);
                } else {
                    tz = ovZ0 + (ovZ1 - ovZ0) * u;
                    tx = 0.5 * (ovX0 + ovX1);
                    pz = tz;
                    px = pFl.bounds[0] < fl.bounds[0] ? Math.max(bx0 + 0.1, tx - 0.9) : Math.min(bx1 - 0.1, tx + 0.9);
                    cz = tz;
                    cx = fl.bounds[0] > pFl.bounds[0] ? Math.min(ax1 - 0.1, tx + 0.9) : Math.max(ax0 + 0.1, tx - 0.9);
                }
                if (!blocksSegment(px, pz, cx, cz, refY)) {
                    foundWalkableLink = true;
                    break;
                }
            }
            if (foundWalkableLink) break;
        }
        assert.equal(foundWalkableLink, true, `${label}: v2 room ${fl.roomId} has no physically walkable unblocked doorway from parent floor`);
    }
}

function assertWalkable(model, label) {
    const v = validateBuildingModel(model);
    assert.equal(v.ok, true, `${label}: validateBuildingModel errors: ${JSON.stringify(v.errors)}`);
    assert.equal(v.stats.floorComponents, 1, `${label}: expected 1 connected floor component, got ${v.stats.floorComponents}`);
    assertNoV2Overlaps(model, label);
    assertV2RoomsReachable(model, label);
    for (const rt of model.circulation.routes || []) {
        const walker = createWalker(model, { routeId: rt.id });
        const tour = walker.getTour();
        assert.equal(tour.blockedAt, null, `${label} [${rt.id}]: tour blocked at ${tour.blockedAt}`);
        for (let k = 0; k <= 16; k++) {
            const pose = walker.stepFollowWalk(k / 16, { normalized: true });
            assert.equal(pose.blocked, false, `${label} [${rt.id}] u=${k / 16}: pose blocked`);
            const valid = isPositionValid(model, pose.x, pose.z, { refY: pose.floorY, maxStepDelta: 1e-6 });
            assert.equal(valid.valid, true, `${label} [${rt.id}] u=${k / 16}: invalid pose (${valid.reason})`);
        }
    }
}

// Measure register-driven geometry difference between two models
function registerSignature(model) {
    return JSON.stringify({
        rooms: model.rooms.map((r) => [r.id, r.floorY, r.ceilingY, r.clearVolumeM3]),
        bounds: model.bounds.size,
        elements: model.elements.map((e) => [e.id, e.size, e.bounds.low, e.bounds.high]),
    });
}

// ============================================================================
// OPTIONAL BASELINE TABLE REPORTER (set MUSIC_REPORT=v1 or v2)
// ============================================================================

test('measurement table report and generatorVersion=2 responsiveness checks', () => {
    const { twelve, bwv, bwvPlus7, bwvJitter } = buildFixtures();
    const allInputs = [...twelve, ['13-bwv846', bwv], ['14-bwv+7st', bwvPlus7]];
    const gv = process.env.MUSIC_REPORT === 'v1' ? 1 : 2;
    const rows = [];
    const byProposal = new Map();

    for (const pid of NATIVE_PROPOSALS) {
        const map = new Map();
        byProposal.set(pid, map);
        for (const [name, analysis] of allInputs) {
            const rec = recipeFor(pid, gv === 2 ? { generatorVersion: 2 } : {});
            const model = generateBuildingModel(analysis, rec, null);
            const m = measureModel(model);
            rows.push({ proposal: pid, input: name, ...m });
            map.set(name, { model, m });
        }
    }

    if (process.env.MUSIC_REPORT) {
        printTable(`generatorVersion=${gv}`, rows);
    }

    if (process.env.MUSIC_REPORT === 'v1') {
        return; // Print baseline table only when explicitly asked for v1 report
    }

    // Print AFTER summary table concisely
    if (!process.env.MUSIC_REPORT) {
        printTable('generatorVersion=2', rows);
    }

    for (const pid of NATIVE_PROPOSALS) {
        const map = byProposal.get(pid);

        // 1. Drone and Bach differ in room graph
        const droneEntry = map.get('01-drone');
        const bwvEntry = map.get('13-bwv846');
        assert.notEqual(
            droneEntry.m.sig,
            bwvEntry.m.sig,
            `${pid} (v2): drone and Bach BWV 846 must differ in room graph`,
        );

        // 2. At least 8 of 12 contrasting inputs give distinct room graphs
        const distinctGraphs = new Set(twelve.map(([name]) => map.get(name).m.sig));
        assert.ok(
            distinctGraphs.size >= 8,
            `${pid} (v2): expected >= 8/12 distinct room graphs, got ${distinctGraphs.size}/12`,
        );

        // 3. Transposing Bach +7 semitones changes a register-driven dimension while form topology stays stable
        const plus7Entry = map.get('14-bwv+7st');
        assert.equal(
            plus7Entry.m.sig,
            bwvEntry.m.sig,
            `${pid} (v2): transposing Bach +7st must keep form-driven room graph stable`,
        );
        assert.notEqual(
            registerSignature(plus7Entry.model),
            registerSignature(bwvEntry.model),
            `${pid} (v2): transposing Bach +7st must change a register-driven dimension`,
        );

        // 4. ±5 ms onset jitter does NOT change the room graph
        const recV2 = recipeFor(pid, { generatorVersion: 2 });
        const jitterModel = generateBuildingModel(bwvJitter, recV2, null);
        assert.equal(
            roomGraphSignature(jitterModel),
            bwvEntry.m.sig,
            `${pid} (v2): ±5 ms onset jitter must NOT change room graph`,
        );

        // 5. sourceInfluence = 0 stays neutral (identical across contrasting inputs)
        const neutralRec = recipeFor(pid, {
            generatorVersion: 2,
            rules: { sourceInfluence: 0, plateInfluence: 0 },
        });
        const neutralDrone = generateBuildingModel(twelve[0][1], neutralRec, null);
        const neutralFugue = generateBuildingModel(twelve[1][1], neutralRec, null);
        const neutralBwv = generateBuildingModel(bwv, neutralRec, null);
        assert.equal(neutralDrone.revisionId, neutralFugue.revisionId, `${pid} (v2): neutral drone vs fugue`);
        assert.equal(neutralDrone.revisionId, neutralBwv.revisionId, `${pid} (v2): neutral drone vs Bach`);
        assert.equal(contentHash(neutralDrone), contentHash(neutralBwv), `${pid} (v2): neutral full model hash`);

        // 6. Every result passes validateBuildingModel and is walkable with 0 collisions
        for (const [name] of allInputs) {
            assertWalkable(map.get(name).model, `${pid} ${name} (v2)`);
        }

        // 7. Plain-language musical reason visible in provenance[] ("Why here?")
        for (const [name] of twelve) {
            const prov = map.get(name).model.provenance || [];
            assert.ok(prov.length > 0, `${pid} ${name} (v2): must emit provenance[]`);
            for (const p of prov) {
                assert.ok(typeof p.reason === 'string' && p.reason.trim().length > 10, `${pid} ${name}: provenance ${p.id} missing plain-language reason`);
            }
        }
    }
});

test('legacy / omitted generatorVersion preserves RC 14 flagship revisionId and golden hashes', () => {
    const bwvEvents = demonstrationForces();
    const bwvDur = Math.max(...bwvEvents.map((e) => e.end));
    const bwv = analyzeEvents(bwvEvents, bwvDur, {
        kind: 'BWV 846',
        info: 'Bach · Prelude in C major (1866 Bach-Gesellschaft)',
    });

    // Exact reproduce-study.mjs flagship check: rev-e58ab19be234faad, 15,896 tris
    const rcRecipe = returningCourtExampleRecipe();
    assert.equal(rcRecipe.generatorVersion, undefined, 'default recipe must omit generatorVersion');
    const rcModel = generateBuildingModel(bwv, rcRecipe, plateDefaults);
    const cleanModel = { ...rcModel };
    delete cleanModel.buffers;
    delete cleanModel.normals;
    delete cleanModel.uvs;
    const rev = createDesignRevision({
        analysis: bwv,
        recipe: rcRecipe,
        plate: { ...plateDefaults },
        model: cleanModel,
    });
    const tess = tessellateBuildingModel(rcModel);
    assert.equal(rev.revisionId, 'rev-e58ab19be234faad');
    assert.equal(tess.stats.totalTriangles, 15896);

    // Explicit generatorVersion: 2 forwarding on returningCourtExampleRecipe
    assert.equal(returningCourtExampleRecipe({ generatorVersion: 2 }).generatorVersion, 2);

    // Explicit mutual-exclusion stress test: short paired-motif fixture (<= 3.5s + pairedActive) must have 0 overlaps
    const shortPairedEvents = [];
    for (let i = 0; i < 16; i++) {
        const hz = [261.63, 329.63, 392.0, 523.25][i % 4];
        shortPairedEvents.push({ hz, start: i * 0.18, end: i * 0.18 + 0.15, power: i === 8 ? 1.0 : 0.65 });
    }
    const shortPaired = analyzeEvents(shortPairedEvents, 3.0, { kind: 'Recording' });
    for (const pid of NATIVE_PROPOSALS) {
        const m = generateBuildingModel(shortPaired, recipeFor(pid, { generatorVersion: 2 }), null);
        assertWalkable(m, `${pid} short-paired stress`);
    }

    // Explicit generatorVersion: 1 matches omitted generatorVersion identically
    const rcV1 = generateBuildingModel(bwv, returningCourtExampleRecipe(), null);
    const bhV1 = generateBuildingModel(bwv, defaultRecipe('branching-hall'), null);
    const etV1 = generateBuildingModel(bwv, defaultRecipe('excavated-terrace'), null);
    assert.equal(rcV1.revisionId, 'mdl-78121c5cb3a9c056');
    assert.equal(bhV1.revisionId, 'mdl-66139f6ac68c74e5');
    assert.equal(etV1.revisionId, 'mdl-2553b6bf71ca4294');
});

test('adaptive-grammar user-visible text avoids internal "certified" claims while preserving certified boolean key', () => {
    const src = readFileSync(new URL('../maker/proposals/adaptive-grammar.mjs', import.meta.url), 'utf8');
    assert.equal(/certified spans/i.test(src), false, 'action string must not say "certified spans"');
    assert.equal(/certified circulation/i.test(src), false, 'rulesSummary description must not say "certified circulation"');
    assert.equal(/stricter certified bounds/i.test(src), false, 'comment must not say "certified bounds"');
    assert.equal(/into a certified `cantus/i.test(src), false, 'doc comment must not say "certified"');
    assert.equal(/Emit certified layout/i.test(src), false, 'comment must not say "certified layout"');
    assert.ok(src.includes('certified: true'), 'boolean property key `certified` must be preserved for existing test contract');
});

test('new Create creations default to generatorVersion: 2 while openExample stays v1 and switches preserve version', () => {
    const designerSrc = readFileSync(new URL('../maker/designer.mjs', import.meta.url), 'utf8');
    const mainSrc = readFileSync(new URL('../main.mjs', import.meta.url), 'utf8');
    const gvMatches = designerSrc.match(/generatorVersion:\s*this\.v2Recipe\?\.generatorVersion\s*\?\?\s*2/g) || [];
    assert.ok(gvMatches.length >= 2, 'designer.mjs must default new v2 recipes to generatorVersion: 2');
    const preserveMatches = mainSrc.match(/generatorVersion:\s*(?:p\.)?recipe(?:\?)?\.generatorVersion/g) || [];
    assert.ok(preserveMatches.length >= 4, 'main.mjs must preserve generatorVersion on proposal switch, preset jump, ghost compare, and migrate');
    assert.ok(
        mainSrc.includes("proposalId === 'returning-court'\n                ? returningCourtExampleRecipe()") ||
            mainSrc.includes('? returningCourtExampleRecipe()'),
        'openExample must remain on v1 returningCourtExampleRecipe()',
    );
});
